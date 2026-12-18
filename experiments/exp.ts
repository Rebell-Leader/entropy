import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import type { Briefing, Controller, Policy, Proposal, ProposeResult, Scenario, WorldState } from '../src/contracts';
import { HttpProvider, LocalRolloutHost, NodeRolloutHost } from '../src/hosts';
import { mutatePolicy } from '../src/search';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { applyCommand, defaultSettings, fork, observe, tick } from '../src/sim';
import { createApp, type ServerEnv } from '../server/app';
import { runSuite } from './suite';

const HORIZON = 2400;
const PHYSICS = { aetherite: null };

type ProposeResponse = ProposeResult & {
  rejected?: { rejected: string }[];
  fallback?: string | null;
};

interface ProposalRecord {
  index: number;
  model: string;
  variant: number;
  ttftMs: number;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  valid: boolean;
  rule: string | null;
  reason: string | null;
  exports: number | null;
}

function loadEnv(): ServerEnv {
  if (existsSync('.env') && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile('.env');
  }
  return {
    ...process.env,
    PROVIDER_DEFAULT: 'live',
    DAILY_TOKEN_BUDGET: process.env.DAILY_TOKEN_BUDGET ?? '1000000',
  } as ServerEnv;
}

function defaultPolicy(scenario: Scenario): Controller {
  const policy: Policy = {
    v: 1,
    name: 'default',
    base: defaultSettings(scenario),
    rules: [],
  };
  return { kind: 'policy', policy };
}

function buildSensors(scenario: Scenario, state: WorldState): Record<string, number> {
  const obs = observe(scenario, state);
  const sensors: Record<string, number> = {
    battery_pct: obs.batteryPct,
    is_day: obs.isDay ? 1 : 0,
    idle_units: obs.idleUnits,
  };
  for (let c = 0; c < scenario.crossings.length; c++) {
    const id = scenario.crossings[c]!.id;
    const crossing = obs.crossings[id];
    sensors[`open.${id}`] = crossing?.open ? 1 : 0;
    sensors[`queue.${id}`] = crossing?.queue ?? 0;
  }
  for (let m = 0; m < scenario.machines.length; m++) {
    const machine = scenario.machines[m]!;
    const observed = obs.machines[machine.id];
    for (let i = 0; i < machine.inputs.length; i++) {
      const item = machine.inputs[i]!.item;
      sensors[`in.${machine.id}.${item}`] = observed?.in[item] ?? 0;
    }
    for (let i = 0; i < machine.outputs.length; i++) {
      const item = machine.outputs[i]!.item;
      sensors[`out.${machine.id}.${item}`] = observed?.out[item] ?? 0;
    }
  }
  return sensors;
}

function classifyReason(reason: string): string {
  if (reason === 'no_code') return 'no_code';
  if (reason.startsWith('http_error') || reason.startsWith('worker error')) return 'http/worker';
  if (reason.includes('banned') || reason.includes('template literal')) return 'X3';
  if (
    reason.includes('expected exactly one') ||
    reason.includes('source exceeds') ||
    reason.includes('unexpected top-level') ||
    reason.includes('function decide') ||
    reason.includes('unterminated')
  ) {
    return 'X2';
  }
  if (reason.startsWith('compile:')) return 'X4';
  if (reason.includes('smoke test')) return 'X5';
  if (reason.includes('determinism')) return 'X6';
  if (reason.includes('timeout')) return 'X7';
  if (reason.includes('fault budget')) return 'X8';
  if (reason.includes('invalid_controller') || reason.includes('invalid_horizon')) return 'X2';
  return 'other';
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function p90(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.9) - 1));
  return sorted[index]!;
}

function formatExports(records: ProposalRecord[]): string {
  const values = records.filter((record) => record.exports !== null).map((record) => record.exports!);
  if (values.length === 0) return 'min=- median=- max=-';
  return `min=${Math.min(...values)} median=${median(values)} max=${Math.max(...values)}`;
}

function summaryLine(
  label: string,
  records: ProposalRecord[],
  incumbentExports: number,
  heuristicExports: number,
): string {
  const valid = records.filter((record) => record.valid);
  const exports = valid.map((record) => record.exports!);
  const beat = exports.filter((value) => value > incumbentExports).length;
  const reach = exports.filter((value) => value >= heuristicExports).length;
  const exceed = exports.filter((value) => value > heuristicExports).length;
  return [
    `${label}:`,
    `  total=${records.length} passed=${valid.length} (${((valid.length / Math.max(1, records.length)) * 100).toFixed(1)}%)`,
    `  exports ${formatExports(valid)}`,
    `  beat incumbent(>${incumbentExports})=${beat} reach heuristic(>=${heuristicExports})=${reach} exceed(>${heuristicExports})=${exceed}`,
    `  latency_ms median=${median(records.map((record) => record.latencyMs))} p90=${p90(records.map((record) => record.latencyMs))}`,
    `  completion_tokens median=${median(records.map((record) => record.completionTokens))}`,
  ].join('\n');
}

async function main(): Promise<void> {
  if (process.argv.includes('--suite')) {
    await runSuite();
    return;
  }
  const env = loadEnv();
  const envCount = Number.parseInt(process.env.EXP_PROPOSALS ?? '', 10);
  const totalProposals =
    Number.isInteger(envCount) && envCount > 0 ? envCount : 20;
  const skipMutation = process.env.EXP_SKIP_MUTATION === '1';
  const app = createApp({ env });
  let server: ReturnType<typeof serve> | null = null;
  const port = await new Promise<number>((resolve) => {
    server = serve({ fetch: app.fetch, port: 0 }, (info) => resolve(info.port));
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const provider = new HttpProvider({ baseUrl, id: 'http' });
  const rolloutHost = new NodeRolloutHost(splitRiverScenario);

  const scenario = splitRiverScenario;
  const warm = fork(buildSplitRiverWarmStart(1));
  const incumbentController = defaultPolicy(scenario);
  const referenceOutcome = await rolloutHost.evaluate({
    snapshot: warm,
    controller: incumbentController,
    horizon: HORIZON,
  });
  if (!referenceOutcome.ok) throw new Error(`reference rejected: ${referenceOutcome.reason}`);

  const closed = fork(warm);
  const closeResult = applyCommand(scenario, closed, {
    id: 'gate-close-central',
    expectedRevision: null,
    cmd: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 600 },
  });
  if (!closeResult.ok) throw new Error(`close rejected: ${closeResult.reason}`);
  tick(scenario, closed, PHYSICS, () => ({}));
  tick(scenario, closed, PHYSICS, () => ({}));
  const snapshot = fork(closed);

  const incumbentOutcome = await rolloutHost.evaluate({
    snapshot: fork(snapshot),
    controller: incumbentController,
    horizon: HORIZON,
  });
  if (!incumbentOutcome.ok) throw new Error(`incumbent rejected: ${incumbentOutcome.reason}`);
  const incumbentExports = incumbentOutcome.summary.exports;

  const congestionSource = readFileSync(
    new URL('../server/fixtures/controllers/congestion.js', import.meta.url),
    'utf8',
  );
  const heuristicOutcome = await rolloutHost.evaluate({
    snapshot: fork(snapshot),
    controller: { kind: 'code', code: congestionSource },
    horizon: HORIZON,
  });
  if (!heuristicOutcome.ok) throw new Error(`heuristic rejected: ${heuristicOutcome.reason}`);
  const heuristicExports = heuristicOutcome.summary.exports;

  const briefing: Briefing = {
    scenarioId: scenario.id,
    tick: snapshot.tick,
    horizonTicks: HORIZON,
    activeEffects: snapshot.effects.map((effect) => ({
      kind: effect.kind,
      target: effect.target,
      remainingTicks: Math.max(0, effect.untilTick - snapshot.tick),
    })),
    sensors: buildSensors(scenario, snapshot),
    referenceExports: referenceOutcome.summary.exports,
    incumbent: { controller: incumbentController, rollout: incumbentOutcome.summary },
    best: null,
    rejected: [],
  };

  interface CallResult {
    index: number;
    variant: number;
    result: ProposeResponse | null;
    error: string | null;
  }
  const calls: CallResult[] = [];
  const signal = new AbortController().signal;
  for (let start = 0; start < totalProposals; start += 3) {
    const batchSize = Math.min(3, totalProposals - start);
    const batch = await Promise.all(
      Array.from({ length: batchSize }, async (_, offset) => {
        const index = start + offset;
        const variant = ((index % 3) + 1) as 1 | 2 | 3;
        try {
          const result = (await provider.propose(briefing, 1, signal)) as ProposeResponse;
          return { index, variant, result, error: null as string | null };
        } catch (error) {
          return {
            index,
            variant,
            result: null,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );
    calls.push(...batch);
  }

  const records: ProposalRecord[] = [];
  let proposalIndex = 0;
  const failures: { index: number; rule: string; reason: string }[] = [];

  const pushRecord = (record: ProposalRecord): void => {
    records.push(record);
    if (!record.valid) {
      failures.push({
        index: record.index,
        rule: record.rule ?? 'other',
        reason: record.reason ?? 'unknown',
      });
    }
  };

  for (const call of calls) {
    if (call.result === null) {
      proposalIndex += 1;
      pushRecord({
        index: proposalIndex,
        model: 'error',
        variant: call.variant,
        ttftMs: 0,
        latencyMs: 0,
        promptTokens: 0,
        completionTokens: 0,
        cachedTokens: 0,
        valid: false,
        rule: 'http/worker',
        reason: `http_error: ${call.error}`,
        exports: null,
      });
      continue;
    }
    const result = call.result;
    const rejected = result.rejected ?? [];
    if (result.proposals.length === 0 && rejected.length === 0) {
      proposalIndex += 1;
      pushRecord({
        index: proposalIndex,
        model: result.model,
        variant: call.variant,
        ttftMs: result.ttftMs,
        latencyMs: result.latencyMs,
        promptTokens: result.usage.prompt,
        completionTokens: result.usage.completion,
        cachedTokens: result.usage.cached,
        valid: false,
        rule: 'no_code',
        reason: 'no_code',
        exports: null,
      });
      continue;
    }
    for (const rejectedEntry of rejected) {
      proposalIndex += 1;
      const rule = classifyReason(rejectedEntry.rejected);
      pushRecord({
        index: proposalIndex,
        model: result.model,
        variant: call.variant,
        ttftMs: result.ttftMs,
        latencyMs: result.latencyMs,
        promptTokens: result.usage.prompt,
        completionTokens: result.usage.completion,
        cachedTokens: result.usage.cached,
        valid: false,
        rule,
        reason: rejectedEntry.rejected,
        exports: null,
      });
    }
    for (const proposal of result.proposals as Proposal[]) {
      proposalIndex += 1;
      const outcome = await rolloutHost.evaluate({
        snapshot: fork(snapshot),
        controller: { kind: 'code', code: proposal.code },
        horizon: HORIZON,
      });
      if (outcome.ok) {
        pushRecord({
          index: proposalIndex,
          model: result.model,
          variant: call.variant,
          ttftMs: result.ttftMs,
          latencyMs: result.latencyMs,
          promptTokens: result.usage.prompt,
          completionTokens: result.usage.completion,
          cachedTokens: result.usage.cached,
          valid: true,
          rule: null,
          reason: null,
          exports: outcome.summary.exports,
        });
      } else {
        const rule = classifyReason(outcome.reason);
        pushRecord({
          index: proposalIndex,
          model: result.model,
          variant: call.variant,
          ttftMs: result.ttftMs,
          latencyMs: result.latencyMs,
          promptTokens: result.usage.prompt,
          completionTokens: result.usage.completion,
          cachedTokens: result.usage.cached,
          valid: false,
          rule,
          reason: outcome.reason,
          exports: null,
        });
      }
    }
  }

  const outDir = 'experiments/out';
  mkdirSync(outDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const jsonlPath = `${outDir}/${timestamp}-proposals.jsonl`;
  for (const record of records) {
    appendFileSync(jsonlPath, JSON.stringify(record) + '\n', 'utf8');
  }

  console.log(`WP4 live quality run: ${totalProposals} proposals, horizon ${HORIZON}`);
  console.log(`snapshot tick=${snapshot.tick} incumbent=${incumbentExports} heuristic=${heuristicExports}`);
  console.log(`jsonl: ${jsonlPath}`);
  console.log(summaryLine('overall', records, incumbentExports, heuristicExports));
  const ruleFailures: Record<string, number> = {};
  for (const failure of failures) {
    ruleFailures[failure.rule] = (ruleFailures[failure.rule] ?? 0) + 1;
  }
  console.log('rejections by rule:');
  for (const rule of Object.keys(ruleFailures).sort()) {
    console.log(`  ${rule.padEnd(11)} ${ruleFailures[rule]}`);
  }
  const models = Array.from(new Set(records.map((record) => record.model))).sort();
  for (const model of models) {
    console.log(
      summaryLine(
        `model ${model}`,
        records.filter((record) => record.model === model),
        incumbentExports,
        heuristicExports,
      ),
    );
  }
  if (failures.length > 0) {
    console.log('failed proposals:');
    for (const failure of failures) {
      console.log(`  #${failure.index} [${failure.rule}] ${failure.reason}`);
    }
  }

  if (!skipMutation) {
    const medianLatencyMs = median(records.map((record) => record.latencyMs));
    const mutationBudgetMs = medianLatencyMs * 3;
    const localRollout = new LocalRolloutHost(scenario);
    const incumbentPolicy = (incumbentController as { kind: 'policy'; policy: Policy }).policy;
    let bestPolicy = structuredClone(incumbentPolicy);
    let bestExports = incumbentExports;
    let evaluatedMutations = 0;
    let seed = 1;
    const mutationStart = performance.now();
    while (performance.now() - mutationStart < mutationBudgetMs) {
      const policy = mutatePolicy(bestPolicy, scenario, seed++);
      const outcome = await localRollout.evaluate({
        snapshot: fork(snapshot),
        controller: { kind: 'policy', policy },
        horizon: HORIZON,
      });
      evaluatedMutations += 1;
      if (outcome.ok && outcome.summary.exports > bestExports) {
        bestExports = outcome.summary.exports;
        bestPolicy = policy;
      }
    }
    localRollout.dispose();
    console.log(
      `mutation-only baseline: wall_ms=${Math.round(mutationBudgetMs)} evaluated=${evaluatedMutations} best_exports=${bestExports}`,
    );
  }

  rolloutHost.dispose();
  if (server !== null) server.close();
}

await main();
