import type {
  CompiledController,
  Controller,
  Decide,
  Envelope,
} from '../contracts';
import { ControllerSchema } from '../contracts';
import { getScenario } from '../scenarios';
import { buildSplitRiverWarmStart } from '../scenarios/split-river';
import {
  applyCommand,
  createWorld,
  defaultSettings,
  hash,
  policyController,
  tick,
} from '../sim';

export type RunLogRecord = { type: string; [key: string]: unknown };

export interface ReplayCheckpoint {
  tick: number;
  hash: string;
}

export interface ReplayMismatch {
  tick: number;
  expected: string;
  actual: string;
}

export interface ReplayResult {
  ok: boolean;
  checked: number;
  mismatches: ReplayMismatch[];
  message: string;
}

interface ScheduledCommand {
  applyTick: number;
  envelope: Envelope;
  order: number;
}

const PHYSICS = { aetherite: null };

export function replayRunLog(
  records: RunLogRecord[],
  compileCode?: (source: string) => CompiledController | Decide,
): ReplayResult {
  const start = records.find((record) => record.type === 'run.start');
  if (start === undefined) return fail('missing run.start record');
  const scenarioId = typeof start.scenarioId === 'string' ? start.scenarioId : '';
  const scenario = getScenario(scenarioId);
  if (scenario === null) return fail(`unknown scenario ${scenarioId}`);
  const seed = typeof start.seed === 'number' ? start.seed : 1;

  const checkpoints: ReplayCheckpoint[] = [];
  for (const record of records) {
    if (record.type !== 'checkpoint') continue;
    if (typeof record.tick !== 'number' || typeof record.hash !== 'string') continue;
    checkpoints.push({ tick: record.tick, hash: record.hash });
  }
  if (checkpoints.length === 0) return fail('no checkpoints in run log');
  checkpoints.sort((a, b) => a.tick - b.tick);

  const controllers = new Map<string, Controller>();
  controllers.set('default', {
    kind: 'policy',
    policy: {
      v: 1,
      name: 'default',
      base: defaultSettings(scenario),
      rules: [],
    },
  });
  for (const record of records) {
    if (record.type !== 'controller.register') continue;
    if (typeof record.id !== 'string') continue;
    const parsed = ControllerSchema.safeParse(record.controller);
    if (parsed.success) controllers.set(record.id, parsed.data);
  }

  const decides = new Map<string, CompiledController>();
  for (const [id, controller] of controllers) {
    if (controller.kind === 'policy') {
      decides.set(id, { decide: policyController(controller.policy) });
    } else {
      if (compileCode === undefined) {
        return fail(`replay needs a worker compiler for code controller ${id}`);
      }
      try {
        const compiled = compileCode(controller.code);
        if (typeof compiled === 'function') {
          decides.set(id, { decide: compiled });
        } else {
          decides.set(id, compiled);
        }
      } catch (error) {
        return fail(
          `compile failed for ${id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  const scheduled: ScheduledCommand[] = [];
  let order = 0;
  for (const record of records) {
    if (record.type !== 'command') continue;
    const result = record.result as { ok?: boolean; effectiveTick?: number } | undefined;
    if (result?.ok !== true || typeof result.effectiveTick !== 'number') continue;
    const envelope = record.envelope as Envelope | undefined;
    if (envelope === undefined || envelope === null) continue;
    scheduled.push({
      applyTick: result.effectiveTick - 1,
      envelope,
      order,
    });
    order += 1;
  }
  scheduled.sort((a, b) =>
    a.applyTick !== b.applyTick ? a.applyTick - b.applyTick : a.order - b.order,
  );

  let state =
    scenarioId === 'split-river'
      ? buildSplitRiverWarmStart(seed)
      : createWorld(scenario, seed);
  const maxTick = checkpoints[checkpoints.length - 1]!.tick;
  const checkpointByTick = new Map<number, string>();
  for (const checkpoint of checkpoints) {
    if (!checkpointByTick.has(checkpoint.tick)) {
      checkpointByTick.set(checkpoint.tick, checkpoint.hash);
    }
  }

  let checked = 0;
  const mismatches: ReplayMismatch[] = [];
  let commandCursor = 0;
  const verifyCheckpoint = (): void => {
    const expected = checkpointByTick.get(state.tick);
    if (expected === undefined) return;
    const actual = hash(state);
    checked += 1;
    if (actual !== expected) {
      mismatches.push({ tick: state.tick, expected, actual });
    }
  };

  verifyCheckpoint();
  while (state.tick < maxTick) {
    while (
      commandCursor < scheduled.length &&
      scheduled[commandCursor]!.applyTick <= state.tick
    ) {
      const command = scheduled[commandCursor]!;
      commandCursor += 1;
      const result = applyCommand(scenario, state, command.envelope);
      if (!result.ok) {
        return fail(`command ${command.envelope.id} rejected at tick ${state.tick}: ${result.reason}`);
      }
    }
    const compiled = decides.get(state.controllerId);
    const decide = compiled?.decide ?? (() => ({}));
    tick(scenario, state, PHYSICS, decide, compiled?.assign);
    verifyCheckpoint();
  }

  if (mismatches.length > 0) {
    return {
      ok: false,
      checked,
      mismatches,
      message: `${mismatches.length} checkpoint mismatch${mismatches.length === 1 ? '' : 'es'}`,
    };
  }
  return {
    ok: true,
    checked,
    mismatches: [],
    message: `verified ${checked} checkpoint${checked === 1 ? '' : 's'}`,
  };
}

function fail(message: string): ReplayResult {
  return { ok: false, checked: 0, mismatches: [], message };
}
