import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import type {
  Controller,
  Envelope,
  PlayerCommand,
  Policy,
  Provider,
  RolloutHost,
  Scenario,
  SimHost,
  WorldState,
} from '../src/contracts';
import { HttpProvider, LocalRolloutHost, NodeRolloutHost } from '../src/hosts';
import { mutatePolicy, runSearchLoop } from '../src/search';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { applyCommand, defaultSettings, fork, tick } from '../src/sim';
import { createApp, type ServerEnv } from '../server/app';

const HORIZON = 2400;
const PHYSICS = { aetherite: null };
const MODEL_RUNS = 3;

export interface SuiteDisruption {
  id: string;
  label: string;
  commands: PlayerCommand[];
}

export const SUITE_DISRUPTIONS: SuiteDisruption[] = [
  {
    id: 'central_closed_600',
    label: 'central bridge closed 600',
    commands: [
      { kind: 'close_crossing', target: 'bridge_central', durationTicks: 600 },
    ],
  },
  {
    id: 'south_closed_600',
    label: 'south bridge closed 600',
    commands: [{ kind: 'close_crossing', target: 'bridge_south', durationTicks: 600 }],
  },
  {
    id: 'both_closed_300',
    label: 'both bridges closed 300',
    commands: [
      { kind: 'close_crossing', target: 'bridge_central', durationTicks: 300 },
      { kind: 'close_crossing', target: 'bridge_south', durationTicks: 300 },
    ],
  },
  {
    id: 'cut_power_firm_50_1200',
    label: 'cut_power firm 50% for 1200',
    commands: [{ kind: 'cut_power', source: 'firm', pct: 50, durationTicks: 1200 }],
  },
  {
    id: 'slow_loaded_units_3_900',
    label: 'slow_loaded_units factor 3 for 900',
    commands: [{ kind: 'slow_loaded_units', factor: 3, durationTicks: 900 }],
  },
  {
    id: 'slow_machine_refinery_3_900',
    label: 'slow_machine refinery factor 3 for 900',
    commands: [{ kind: 'slow_machine', target: 'refinery', factor: 3, durationTicks: 900 }],
  },
];

export interface ModelRunRecord {
  run: number;
  forecastExports: number;
  secondsToFirstCommit: number | null;
  secondsToBestCommit: number | null;
  wallSeconds: number;
  calls: number;
  completionTokens: number;
  promptTokens: number;
  servedModels: string[];
  status: string;
  commits: number;
  heuristicReferenceExports: number | null;
}

export interface DisruptionResult {
  id: string;
  label: string;
  commands: PlayerCommand[];
  defaultExports: number;
  congestionExports: number;
  mutationBudgetSeconds: number;
  mutationExports: number;
  mutationEvaluated: number;
  modelRuns: ModelRunRecord[];
}

export interface SuiteResult {
  generatedAt: string;
  horizon: number;
  modelRunsPerDisruption: number;
  disruptions: DisruptionResult[];
}

class HeadlessSimHost implements SimHost {
  readonly controllers = new Map<string, Controller>();
  private listeners: ((state: WorldState) => void)[] = [];

  constructor(
    private readonly scenario: Scenario,
    public world: WorldState,
  ) {}

  async start(): Promise<void> {}
  async register(
    id: string,
    controller: Controller,
  ): Promise<{ ok: boolean; reason: string | null }> {
    this.controllers.set(id, controller);
    return { ok: true, reason: null };
  }
  async command(env: Envelope) {
    const result = applyCommand(this.scenario, this.world, env);
    if (env.cmd.kind !== 'set_controller') this.emit();
    return result;
  }
  onState(cb: (state: WorldState) => void): () => void {
    this.listeners.push(cb);
    return () => {
      const index = this.listeners.indexOf(cb);
      if (index >= 0) this.listeners.splice(index, 1);
    };
  }
  async snapshot(): Promise<WorldState> {
    return fork(this.world);
  }
  setSpeed(): void {}
  dispose(): void {
    this.listeners = [];
  }
  emit(): void {
    for (const listener of this.listeners) listener(fork(this.world));
  }
}

class CountingProvider implements Provider {
  readonly id = 'http';
  calls = 0;
  completionTokens = 0;
  promptTokens = 0;
  readonly models = new Set<string>();

  constructor(private readonly inner: Provider) {}

  async propose(
    briefing: Parameters<Provider['propose']>[0],
    n: number,
    signal: AbortSignal,
  ) {
    this.calls += 1;
    const result = await this.inner.propose(briefing, n, signal);
    this.completionTokens += result.usage.completion;
    this.promptTokens += result.usage.prompt;
    if (result.model.length > 0) this.models.add(result.model);
    return result;
  }
}

function loadEnv(): ServerEnv {
  if (existsSync('.env') && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile('.env');
  }
  return {
    ...process.env,
    PROVIDER_DEFAULT: 'live',
    DAILY_TOKEN_BUDGET: process.env.DAILY_TOKEN_BUDGET ?? '3191400',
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

function disruptionSnapshot(
  scenario: Scenario,
  warm: WorldState,
  disruption: SuiteDisruption,
): WorldState {
  const world = fork(warm);
  world.lastPlayerCommandTick = -1000;
  for (let i = 0; i < disruption.commands.length; i++) {
    world.lastPlayerCommandTick = -1000;
    const command = disruption.commands[i]!;
    const result = applyCommand(scenario, world, {
      id: `suite-${disruption.id}-${i}`,
      expectedRevision: null,
      cmd: command,
    });
    if (!result.ok) {
      throw new Error(`suite disruption ${disruption.id} rejected: ${result.reason}`);
    }
  }
  tick(scenario, world, PHYSICS, () => ({}));
  tick(scenario, world, PHYSICS, () => ({}));
  world.lastPlayerCommandTick = -1000;
  return world;
}

async function runModelOnce(
  scenario: Scenario,
  snapshot: WorldState,
  disruptionId: string,
  runIndex: number,
  env: ServerEnv,
  heuristic: Controller,
  incumbent: Controller,
): Promise<ModelRunRecord> {
  const app = createApp({ env });
  let server: ReturnType<typeof serve> | null = null;
  const port = await new Promise<number>((resolve) => {
    server = serve({ fetch: app.fetch, port: 0 }, (info) => resolve(info.port));
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const provider = new CountingProvider(new HttpProvider({ baseUrl, id: 'http' }));
  const host = new HeadlessSimHost(scenario, fork(snapshot));
  const rolloutHost: RolloutHost = new NodeRolloutHost(scenario);
  const commits: { seconds: number; exports: number }[] = [];
  const start = performance.now();
  try {
    const result = await runSearchLoop({
      scenario,
      simHost: host,
      rolloutHost,
      provider,
      heuristic,
      heuristicMode: 'reference',
      incumbent,
      horizon: HORIZON,
      maxGenerations: 5,
      providerCalls: 3,
      mutations: 8,
      onLog: (record) => {
        if (record.type === 'controller.commit') {
          commits.push({
            seconds: (performance.now() - start) / 1000,
            exports: record.forecastExports,
          });
        }
      },
    });
    const wallSeconds = (performance.now() - start) / 1000;
    const firstCommit = commits.length > 0 ? commits[0]! : null;
    let bestCommit: { seconds: number; exports: number } | null = null;
    for (const commit of commits) {
      if (bestCommit === null || commit.exports > bestCommit.exports) bestCommit = commit;
    }
    const finalCommit = result.commits.length > 0 ? result.commits[result.commits.length - 1]! : null;
    const forecastExports =
      finalCommit !== null
        ? finalCommit.confirm.winner.exports
        : result.incumbent?.rollout.exports ?? 0;
    console.log(
      `  ${disruptionId} model ${runIndex}/${MODEL_RUNS}: exports=${forecastExports} commits=${result.commits.length} wall=${wallSeconds.toFixed(2)}s calls=${provider.calls} tokens=${provider.completionTokens}`,
    );
    return {
      run: runIndex,
      forecastExports,
      secondsToFirstCommit: firstCommit?.seconds ?? null,
      secondsToBestCommit: bestCommit?.seconds ?? null,
      wallSeconds,
      calls: provider.calls,
      completionTokens: provider.completionTokens,
      promptTokens: provider.promptTokens,
      servedModels: Array.from(provider.models).sort(),
      status: result.status,
      commits: result.commits.length,
      heuristicReferenceExports: result.heuristicExports,
    };
  } finally {
    rolloutHost.dispose();
    host.dispose();
    if (server !== null) (server as { close: () => void }).close();
  }
}

async function runMutationOnly(
  scenario: Scenario,
  snapshot: WorldState,
  incumbentPolicy: Policy,
  initialExports: number,
  budgetMs: number,
): Promise<{ exports: number; evaluated: number; wallSeconds: number }> {
  const rolloutHost = new LocalRolloutHost(scenario);
  let bestPolicy = structuredClone(incumbentPolicy);
  let bestExports = initialExports;
  let evaluated = 0;
  let seed = 1;
  const start = performance.now();
  try {
    while (performance.now() - start < budgetMs) {
      const policy = mutatePolicy(bestPolicy, scenario, seed++);
      const outcome = await rolloutHost.evaluate({
        snapshot: fork(snapshot),
        controller: { kind: 'policy', policy },
        horizon: HORIZON,
      });
      evaluated += 1;
      if (outcome.ok && outcome.summary.exports > bestExports) {
        bestExports = outcome.summary.exports;
        bestPolicy = policy;
      }
    }
  } finally {
    rolloutHost.dispose();
  }
  return {
    exports: bestExports,
    evaluated,
    wallSeconds: (performance.now() - start) / 1000,
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function formatSeconds(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(2)}s`;
}

export function renderSuiteMarkdown(result: SuiteResult): string {
  const lines: string[] = [];
  lines.push('| Disruption | Default | congestion.js | Mutation-only (equal wall) | Model + mutations (3 runs) |');
  lines.push('|---|---:|---:|---:|---|');
  for (const entry of result.disruptions) {
    const modelExports = entry.modelRuns.map((run) => run.forecastExports);
    lines.push(
      `| ${entry.label} | ${entry.defaultExports} | ${entry.congestionExports} | ${entry.mutationExports} (${entry.mutationBudgetSeconds.toFixed(1)}s) | ${modelExports.join(' / ')} |`,
    );
  }
  lines.push('');
  lines.push('Model arm details (seconds from search start; calls and completion tokens per run):');
  lines.push('');
  lines.push('| Disruption | Run | Forecast | First commit | Best commit | Wall | Calls | Completion tokens | Served models |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---|');
  for (const entry of result.disruptions) {
    for (const run of entry.modelRuns) {
      lines.push(
        `| ${entry.label} | ${run.run} | ${run.forecastExports} | ${formatSeconds(run.secondsToFirstCommit)} | ${formatSeconds(run.secondsToBestCommit)} | ${run.wallSeconds.toFixed(2)}s | ${run.calls} | ${run.completionTokens} | ${run.servedModels.join(', ') || '—'} |`,
      );
    }
  }
  lines.push('');
  lines.push('Medians:');
  lines.push('');
  lines.push('| Disruption | Model median forecast | Model median first commit | Model median best commit | Model median completion tokens | Mutation-only forecast |');
  lines.push('|---|---:|---:|---:|---:|---:|');
  for (const entry of result.disruptions) {
    const firstCommits = entry.modelRuns
      .map((run) => run.secondsToFirstCommit)
      .filter((value): value is number => value !== null);
    const bestCommits = entry.modelRuns
      .map((run) => run.secondsToBestCommit)
      .filter((value): value is number => value !== null);
    lines.push(
      `| ${entry.label} | ${median(entry.modelRuns.map((run) => run.forecastExports))} | ${firstCommits.length > 0 ? `${median(firstCommits).toFixed(2)}s` : '—'} | ${bestCommits.length > 0 ? `${median(bestCommits).toFixed(2)}s` : '—'} | ${median(entry.modelRuns.map((run) => run.completionTokens))} | ${entry.mutationExports} |`,
    );
  }
  return lines.join('\n');
}

export async function runSuite(): Promise<SuiteResult> {
  const env = loadEnv();
  const scenario = splitRiverScenario;
  const warm = fork(buildSplitRiverWarmStart(1));
  const incumbent = defaultPolicy(scenario);
  const incumbentPolicy = (incumbent as { kind: 'policy'; policy: Policy }).policy;
  const congestionSource = readFileSync(
    new URL('../server/fixtures/controllers/congestion.js', import.meta.url),
    'utf8',
  );
  const heuristic: Controller = { kind: 'code', code: congestionSource };
  const baselineRollout = new NodeRolloutHost(scenario);
  const disruptions: DisruptionResult[] = [];

  try {
    for (const disruption of SUITE_DISRUPTIONS) {
      console.log(`suite disruption: ${disruption.label}`);
      const snapshot = disruptionSnapshot(scenario, warm, disruption);
      const defaultOutcome = await baselineRollout.evaluate({
        snapshot: fork(snapshot),
        controller: incumbent,
        horizon: HORIZON,
      });
      if (!defaultOutcome.ok) throw new Error(`default rejected: ${defaultOutcome.reason}`);
      const congestionOutcome = await baselineRollout.evaluate({
        snapshot: fork(snapshot),
        controller: heuristic,
        horizon: HORIZON,
      });
      if (!congestionOutcome.ok) {
        throw new Error(`congestion rejected: ${congestionOutcome.reason}`);
      }
      const modelRuns: ModelRunRecord[] = [];
      for (let run = 1; run <= MODEL_RUNS; run++) {
        modelRuns.push(
          await runModelOnce(
            scenario,
            snapshot,
            disruption.id,
            run,
            env,
            heuristic,
            incumbent,
          ),
        );
      }
      const budgetSeconds =
        modelRuns.reduce((sum, run) => sum + run.wallSeconds, 0) / Math.max(1, modelRuns.length);
      const mutation = await runMutationOnly(
        scenario,
        snapshot,
        incumbentPolicy,
        defaultOutcome.summary.exports,
        budgetSeconds * 1000,
      );
      console.log(
        `  ${disruption.id}: default=${defaultOutcome.summary.exports} congestion=${congestionOutcome.summary.exports} mutation=${mutation.exports} (${mutation.wallSeconds.toFixed(2)}s, ${mutation.evaluated} evaluated)`,
      );
      disruptions.push({
        id: disruption.id,
        label: disruption.label,
        commands: disruption.commands,
        defaultExports: defaultOutcome.summary.exports,
        congestionExports: congestionOutcome.summary.exports,
        mutationBudgetSeconds: budgetSeconds,
        mutationExports: mutation.exports,
        mutationEvaluated: mutation.evaluated,
        modelRuns,
      });
    }
  } finally {
    baselineRollout.dispose();
  }

  const result: SuiteResult = {
    generatedAt: new Date().toISOString(),
    horizon: HORIZON,
    modelRunsPerDisruption: MODEL_RUNS,
    disruptions,
  };
  const outDir = 'experiments/out';
  mkdirSync(outDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const jsonPath = `${outDir}/${timestamp}-suite.json`;
  const markdownPath = `${outDir}/${timestamp}-suite.md`;
  const markdown = renderSuiteMarkdown(result);
  appendFileSync(jsonPath, JSON.stringify(result, null, 2) + '\n', 'utf8');
  appendFileSync(markdownPath, markdown + '\n', 'utf8');
  console.log('');
  console.log(`suite json: ${jsonPath}`);
  console.log(`suite markdown: ${markdownPath}`);
  console.log('');
  console.log(markdown);
  return result;
}
