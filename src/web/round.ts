import type {
  PlayerCommand,
  RolloutCommand,
  RolloutHost,
  Scenario,
} from '../contracts';
import { resilience, type ResilienceResult } from '../search';
import { buildSplitRiverWarmStart } from '../scenarios/split-river';
import { defaultPolicyController } from './controller-registry';
import type { RunLogRecord } from './replay-core';

export const ROUND_TICKS = 1800;
export const ROUND_INTERVENTIONS = 3;
export const ROUND_WINDOW_TICKS = 100;

export interface CommitsByOrigin {
  model: number;
  mutation: number;
  heuristic?: number;
}

export interface RoundSummary {
  percent: number;
  worstStretchPercent: number;
  withoutRewritesPercent: number | null;
  withoutRewritesWorstStretchPercent: number | null;
  commits: number;
  fixedInterventions: number;
  interventionCount: number;
  medianTimeToFirstFixSeconds: number | null;
  interventions: string[];
  normalShipments: number;
  unchangedShipments: number | null;
  actualShipments: number;
  commitsByOrigin: CommitsByOrigin;
  firstRewriteSeconds: number | null;
}

export async function runRoundReference(
  rolloutHost: RolloutHost,
  scenario: Scenario,
  seed = 1,
): Promise<number[]> {
  const outcome = await rolloutHost.evaluate({
    snapshot: buildSplitRiverWarmStart(seed),
    controller: defaultPolicyController(scenario),
    horizon: ROUND_TICKS,
  });
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.summary.exportsByWindow.slice(0, ROUND_TICKS / ROUND_WINDOW_TICKS);
}

export async function runRoundCounterfactual(
  rolloutHost: RolloutHost,
  scenario: Scenario,
  commands: RolloutCommand[],
  seed = 1,
): Promise<number[]> {
  const outcome = await rolloutHost.evaluate({
    snapshot: buildSplitRiverWarmStart(seed),
    controller: defaultPolicyController(scenario),
    horizon: ROUND_TICKS,
    commands,
  });
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.summary.exportsByWindow.slice(0, ROUND_TICKS / ROUND_WINDOW_TICKS);
}

export function roundSecondsLeft(tick: number, endTick: number): number {
  return Math.max(0, Math.ceil((endTick - tick) / 10));
}

export function roundInterventionsLeft(used: number): number {
  return Math.max(0, ROUND_INTERVENTIONS - used);
}

export function formatRoundHeadline(summary: RoundSummary): string {
  return `The factory held ${summary.percent.toFixed(1)}% of normal output.`;
}

export interface RoundCardBar {
  key: 'unchanged' | 'withRewrites' | 'normal';
  label: string;
  value: number;
  widthPercent: number;
}

export interface RoundCardModel {
  line1: string;
  line2: string;
  bars: RoundCardBar[];
  firstRewrite: string;
  rewritesDeployed: string;
  smallLine: string;
}

export interface RoundCardWording {
  line1: string;
  line2: string;
}

export function roundCardWording(
  normal: number,
  unchanged: number,
  actual: number,
): RoundCardWording {
  if (normal - unchanged <= 0) {
    return {
      line1: 'Your attack did not hurt the unchanged factory.',
      line2: 'Try a different target.',
    };
  }
  const line1 =
    actual >= normal ? 'The factory lost nothing.' : `You destroyed ${normal - actual} shipments.`;
  let line2: string;
  if (actual > unchanged) {
    line2 = `The rewrites won back ${actual - unchanged} of the ${normal - unchanged} shipments your attack would have cost.`;
  } else if (actual === unchanged) {
    line2 = 'The rewrites made no difference this round.';
  } else {
    line2 = `The rewrites cost ${unchanged - actual} more shipments than leaving the code alone.`;
  }
  return { line1, line2 };
}

export function roundCardModel(summary: RoundSummary): RoundCardModel {
  const normal = summary.normalShipments;
  const unchanged = summary.unchangedShipments ?? 0;
  const actual = summary.actualShipments;
  const wording = roundCardWording(normal, unchanged, actual);
  const max = Math.max(1, normal, unchanged, actual);
  const modelCount = summary.commitsByOrigin.model ?? 0;
  const mutationCount = summary.commitsByOrigin.mutation ?? 0;
  const total = summary.commits;
  return {
    line1: wording.line1,
    line2: wording.line2,
    bars: [
      {
        key: 'unchanged',
        label: 'Unchanged controller',
        value: unchanged,
        widthPercent: Math.round((unchanged / max) * 100),
      },
      {
        key: 'withRewrites',
        label: 'With rewrites',
        value: actual,
        widthPercent: Math.round((actual / max) * 100),
      },
      {
        key: 'normal',
        label: 'Normal',
        value: normal,
        widthPercent: Math.round((normal / max) * 100),
      },
    ],
    firstRewrite:
      summary.firstRewriteSeconds === null
        ? 'No rewrite was deployed'
        : `First rewrite after ${summary.firstRewriteSeconds.toFixed(1)} s`,
    rewritesDeployed: `${total} rewrite${total === 1 ? '' : 's'} deployed: ${modelCount} written by the model, ${mutationCount} from mutation search`,
    smallLine: `Disruptions used: ${
      summary.interventions.length === 0 ? 'None' : summary.interventions.join(' · ')
    } · worst 600 ticks ${summary.worstStretchPercent.toFixed(1)}%`,
  };
}

export function liveRoundShipments(
  records: RunLogRecord[],
  startTick: number,
  referenceByWindow: number[],
  unchangedByWindow: number[] | null,
  currentTick: number,
): { actual: number; unchanged: number; normal: number; completedWindows: number } {
  const completed = Math.max(
    0,
    Math.min(
      referenceByWindow.length,
      Math.floor((currentTick - startTick) / ROUND_WINDOW_TICKS),
    ),
  );
  const endTick = startTick + completed * ROUND_WINDOW_TICKS;
  const actualWindows = actualByWindowFromCheckpoints(records, startTick, endTick);
  const unchangedSource = unchangedByWindow ?? referenceByWindow;
  let actual = 0;
  let unchanged = 0;
  let normal = 0;
  for (let i = 0; i < completed; i++) {
    normal += referenceByWindow[i] ?? 0;
    unchanged += unchangedSource[i] ?? 0;
    actual += actualWindows[i] ?? 0;
  }
  return { actual, unchanged, normal, completedWindows: completed };
}

function checkpointExports(records: RunLogRecord[]): Map<number, number> {
  const byTick = new Map<number, number>();
  for (let i = 0; i < records.length; i++) {
    const record = records[i]!;
    if (record.type !== 'checkpoint') continue;
    if (typeof record.tick !== 'number' || typeof record.exports !== 'number') continue;
    byTick.set(record.tick, record.exports);
  }
  return byTick;
}

export function actualByWindowFromCheckpoints(
  records: RunLogRecord[],
  startTick: number,
  endTick: number,
): number[] {
  if (endTick <= startTick) return [];
  const byTick = checkpointExports(records);
  const startExports = byTick.get(startTick);
  if (startExports === undefined) return [];
  const windows: number[] = [];
  let previous = startExports;
  for (
    let tick = startTick + ROUND_WINDOW_TICKS;
    tick <= endTick;
    tick += ROUND_WINDOW_TICKS
  ) {
    const current = byTick.get(tick);
    if (current === undefined) break;
    windows.push(Math.max(0, current - previous));
    previous = current;
  }
  return windows;
}

export function liveRoundResilience(
  records: RunLogRecord[],
  startTick: number,
  referenceByWindow: number[],
  currentTick: number,
): ResilienceResult {
  const completed = Math.max(
    0,
    Math.floor((currentTick - startTick) / ROUND_WINDOW_TICKS),
  );
  const endTick = startTick + completed * ROUND_WINDOW_TICKS;
  const actual = actualByWindowFromCheckpoints(records, startTick, endTick);
  if (actual.length === 0) {
    return { percent: 100, worstStretchPercent: 100, scoredWindows: 0, skippedWindows: 0 };
  }
  const reference = referenceByWindow.slice(0, actual.length);
  return resilience(actual, reference);
}

function medianOneDecimal(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[middle]!
      : (sorted[middle - 1]! + sorted[middle]!) / 2;
  return Math.round(median * 10) / 10;
}

export function summarizeRoundFromLog(records: RunLogRecord[]): RoundSummary | null {
  let roundStartIndex = -1;
  for (let i = records.length - 1; i >= 0; i--) {
    if (records[i]!.type === 'round.start') {
      roundStartIndex = i;
      break;
    }
  }
  if (roundStartIndex < 0) return null;
  const start = records[roundStartIndex]!;
  if (
    typeof start.tick !== 'number' ||
    typeof start.endTick !== 'number' ||
    !Array.isArray(start.referenceByWindow)
  ) {
    return null;
  }
  const startTick = start.tick;
  const endTick = start.endTick;
  const referenceByWindow = start.referenceByWindow.filter(
    (value): value is number => typeof value === 'number',
  );
  const actual = actualByWindowFromCheckpoints(records, startTick, endTick);
  const score = resilience(actual, referenceByWindow);
  let commits = 0;
  const firstFixByIntervention = new Map<string, number>();
  const interventions: string[] = [];
  const interventionIds = new Set<string>();
  let withoutRewritesPercent: number | null = null;
  let withoutRewritesWorstStretchPercent: number | null = null;
  let unchangedShipments: number | null = null;
  const commitsByOrigin: CommitsByOrigin = { model: 0, mutation: 0 };
  const interventionOrder: string[] = [];
  for (let i = roundStartIndex + 1; i < records.length; i++) {
    const record = records[i]!;
    if (record.type === 'round.end') {
      if (typeof record.withoutRewritesPercent === 'number') {
        withoutRewritesPercent = record.withoutRewritesPercent;
      }
      if (typeof record.withoutRewritesWorstStretchPercent === 'number') {
        withoutRewritesWorstStretchPercent = record.withoutRewritesWorstStretchPercent;
      }
      if (typeof record.unchangedShipments === 'number') {
        unchangedShipments = record.unchangedShipments;
      }
      break;
    }
    if (record.type === 'controller.commit') {
      commits += 1;
      const origin =
        typeof record.origin === 'string'
          ? record.origin
          : typeof record.candidateId === 'string' && record.candidateId.includes('-mut-')
            ? 'mutation'
            : 'model';
      if (origin === 'mutation') commitsByOrigin.mutation += 1;
      else if (origin === 'heuristic') commitsByOrigin.heuristic = (commitsByOrigin.heuristic ?? 0) + 1;
      else commitsByOrigin.model += 1;
      if (
        typeof record.timeToFirstFixSeconds === 'number' &&
        Number.isFinite(record.timeToFirstFixSeconds) &&
        typeof record.interventionId === 'string'
      ) {
        if (!firstFixByIntervention.has(record.interventionId)) {
          firstFixByIntervention.set(record.interventionId, record.timeToFirstFixSeconds);
        }
      }
    } else if (record.type === 'round.intervention') {
      if (typeof record.id === 'string') {
        interventionIds.add(record.id);
        interventionOrder.push(record.id);
      }
      if (typeof record.label === 'string') interventions.push(record.label);
    }
  }
  const fixedTimes: number[] = [];
  for (const [id, seconds] of firstFixByIntervention) {
    if (interventionIds.has(id)) fixedTimes.push(seconds);
  }
  const interventionCount = Math.min(interventions.length, ROUND_INTERVENTIONS);
  const firstInterventionId = interventionOrder[0] ?? null;
  const firstRewriteSeconds =
    firstInterventionId === null
      ? null
      : firstFixByIntervention.get(firstInterventionId) ?? null;
  const normalShipments = referenceByWindow.reduce((sum, value) => sum + value, 0);
  const actualShipments = actual.reduce((sum, value) => sum + value, 0);
  return {
    percent: score.percent,
    worstStretchPercent: score.worstStretchPercent,
    withoutRewritesPercent,
    withoutRewritesWorstStretchPercent,
    commits,
    fixedInterventions: fixedTimes.length,
    interventionCount,
    medianTimeToFirstFixSeconds: medianOneDecimal(fixedTimes),
    interventions: interventions.slice(0, ROUND_INTERVENTIONS),
    normalShipments,
    unchangedShipments,
    actualShipments,
    commitsByOrigin,
    firstRewriteSeconds,
  };
}

export interface RoundInterventionRecord {
  id: string;
  tick: number;
  effectiveTick: number;
  label: string;
  command: PlayerCommand;
}
