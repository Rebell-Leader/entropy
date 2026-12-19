import type { PlayerCommand, RolloutHost, Scenario } from '../contracts';
import { resilience, type ResilienceResult } from '../search';
import { buildSplitRiverWarmStart } from '../scenarios/split-river';
import { defaultPolicyController } from './controller-registry';
import type { RunLogRecord } from './replay-core';

export const ROUND_TICKS = 1800;
export const ROUND_INTERVENTIONS = 3;
export const ROUND_WINDOW_TICKS = 100;

export interface RoundSummary {
  percent: number;
  worstStretchPercent: number;
  commits: number;
  medianTimeToFixSeconds: number | null;
  interventions: string[];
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

export function roundSecondsLeft(tick: number, endTick: number): number {
  return Math.max(0, Math.ceil((endTick - tick) / 10));
}

export function roundInterventionsLeft(used: number): number {
  return Math.max(0, ROUND_INTERVENTIONS - used);
}

export function formatRoundHeadline(summary: RoundSummary): string {
  return `The factory held ${summary.percent.toFixed(1)}% of normal output.`;
}

export interface RoundCardModel {
  headline: string;
  percent: string;
  worstStretch: string;
  commits: string;
  medianTimeToFix: string;
  interventions: string[];
}

export function roundCardModel(summary: RoundSummary): RoundCardModel {
  return {
    headline: formatRoundHeadline(summary),
    percent: `${summary.percent.toFixed(1)}%`,
    worstStretch: `${summary.worstStretchPercent.toFixed(1)}%`,
    commits: String(summary.commits),
    medianTimeToFix:
      summary.medianTimeToFixSeconds === null
        ? '—'
        : `${summary.medianTimeToFixSeconds.toFixed(1)}s`,
    interventions: summary.interventions.slice(),
  };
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
  const fixTimes: number[] = [];
  const interventions: string[] = [];
  for (let i = roundStartIndex + 1; i < records.length; i++) {
    const record = records[i]!;
    if (record.type === 'round.end') break;
    if (record.type === 'controller.commit') {
      commits += 1;
      if (typeof record.timeToFixSeconds === 'number' && Number.isFinite(record.timeToFixSeconds)) {
        fixTimes.push(record.timeToFixSeconds);
      }
    } else if (record.type === 'round.intervention') {
      if (typeof record.label === 'string') interventions.push(record.label);
    }
  }
  return {
    percent: score.percent,
    worstStretchPercent: score.worstStretchPercent,
    commits,
    medianTimeToFixSeconds: medianOneDecimal(fixTimes),
    interventions: interventions.slice(0, ROUND_INTERVENTIONS),
  };
}

export interface RoundInterventionRecord {
  tick: number;
  label: string;
  command: PlayerCommand;
}
