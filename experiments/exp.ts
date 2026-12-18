import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import type { Briefing, Controller, Policy, Proposal, Scenario, WorldState } from '../src/contracts';
import { HttpProvider, NodeRolloutHost } from '../src/hosts';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { applyCommand, defaultSettings, fork, observe, tick } from '../src/sim';
import { createApp, type ServerEnv } from '../server/app';

const HORIZON = 2400;
const TOTAL_PROPOSALS = 20;
const PHYSICS = { aetherite: null };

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

async function main(): Promise<void> {
  const env = loadEnv();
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
    snapshot,
    controller: incumbentController,
    horizon: HORIZON,
  });
  if (!incumbentOutcome.ok) throw new Error(`incumbent rejected: ${incumbentOutcome.reason}`);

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

  interface Slot {
    model: string;
    proposal: Proposal | null;
    error: string | null;
  }
  const slots: Slot[] = [];
  const signal = new AbortController().signal;
  for (let start = 0; start < TOTAL_PROPOSALS; start += 3) {
    const batchSize = Math.min(3, TOTAL_PROPOSALS - start);
    const calls = await Promise.all(
      Array.from({ length: batchSize }, async () => {
        try {
          const result = await provider.propose(briefing, 1, signal);
          return { result, error: null as string | null };
        } catch (error) {
          return { result: null, error: error instanceof Error ? error.message : String(error) };
        }
      }),
    );
    for (const call of calls) {
      if (call.result === null) {
        slots.push({ model: 'error', proposal: null, error: `http_error: ${call.error}` });
        continue;
      }
      const proposals = call.result.proposals;
      if (proposals.length === 0) {
        slots.push({ model: call.result.model, proposal: null, error: 'no_code' });
      } else {
        for (const proposal of proposals) {
          slots.push({ model: call.result.model, proposal, error: null });
        }
      }
    }
  }
  while (slots.length < TOTAL_PROPOSALS) {
    slots.push({ model: 'missing', proposal: null, error: 'no_code' });
  }
  const evaluatedSlots = slots.slice(0, TOTAL_PROPOSALS);

  const failures: { index: number; rule: string; reason: string }[] = [];
  const modelCounts: Record<string, number> = {};
  const ruleFailures: Record<string, number> = {
    X2: 0,
    X3: 0,
    X4: 0,
    X5: 0,
    X6: 0,
    X7: 0,
    X8: 0,
    no_code: 0,
    'http/worker': 0,
    other: 0,
  };
  let passed = 0;
  for (let i = 0; i < evaluatedSlots.length; i++) {
    const slot = evaluatedSlots[i]!;
    modelCounts[slot.model] = (modelCounts[slot.model] ?? 0) + 1;
    if (slot.proposal === null) {
      const reason = slot.error ?? 'no_code';
      const rule = classifyReason(reason);
      ruleFailures[rule] = (ruleFailures[rule] ?? 0) + 1;
      failures.push({ index: i + 1, rule, reason });
      continue;
    }
    const outcome = await rolloutHost.evaluate({
      snapshot: fork(snapshot),
      controller: { kind: 'code', code: slot.proposal.code },
      horizon: HORIZON,
    });
    if (outcome.ok) {
      passed += 1;
    } else {
      const rule = classifyReason(outcome.reason);
      ruleFailures[rule] = (ruleFailures[rule] ?? 0) + 1;
      failures.push({ index: i + 1, rule, reason: outcome.reason });
    }
  }

  console.log(`WP4 live proposal gate: ${TOTAL_PROPOSALS} proposals, horizon ${HORIZON}`);
  console.log(
    `passed X2-X8: ${passed}/${TOTAL_PROPOSALS} (${((passed / TOTAL_PROPOSALS) * 100).toFixed(1)}%)`,
  );
  console.log('rejections by rule:');
  for (const rule of Object.keys(ruleFailures)) {
    console.log(`  ${rule.padEnd(11)} ${ruleFailures[rule]}`);
  }
  console.log('served models:');
  for (const model of Object.keys(modelCounts).sort()) {
    console.log(`  ${model}: ${modelCounts[model]}`);
  }
  if (failures.length > 0) {
    console.log('failed proposals:');
    for (const failure of failures) {
      console.log(`  #${failure.index} [${failure.rule}] ${failure.reason}`);
    }
  }

  rolloutHost.dispose();
  if (server !== null) server.close();
}

await main();
