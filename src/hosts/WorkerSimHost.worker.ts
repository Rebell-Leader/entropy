import type {
  Controller,
  Decide,
  Envelope,
  Scenario,
  Settings,
  WorldState,
} from '../contracts';
import { ControllerSchema } from '../contracts';
import { applyCommand, createWorld, fork, policyController, tick } from '../sim';
import { staticCheck } from '../search';
import { compileController } from './compile';

interface WorkerScope {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

interface StartMessage {
  type: 'start';
  scenario: Scenario;
  seed: number;
  snapshot: WorldState | null;
  controllers: { id: string; controller: Controller }[];
  speed: number;
}

interface RegisterMessage {
  type: 'register';
  requestId: number;
  id: string;
  controller: Controller;
}

interface CommandMessage {
  type: 'command';
  requestId: number;
  envelope: Envelope;
}

interface SetSpeedMessage {
  type: 'set_speed';
  speed: number;
}

type IncomingMessage = StartMessage | RegisterMessage | CommandMessage | SetSpeedMessage;

const scope = globalThis as unknown as WorkerScope;
const PHYSICS = { aetherite: null };
const TICK_MS = 100;

let scenario: Scenario | null = null;
let world: WorldState | null = null;
let controllers = new Map<string, Decide>();
let speed = 1;
let timer: ReturnType<typeof setInterval> | null = null;
let pendingChange: { before: Settings | null; controllerId: string; effectiveTick: number } | null = null;

function makeDecide(controller: Controller): { ok: true; decide: Decide } | { ok: false; reason: string } {
  const parsed = ControllerSchema.safeParse(controller);
  if (!parsed.success) return { ok: false, reason: 'invalid_controller' };
  if (parsed.data.kind === 'code') {
    const check = staticCheck(parsed.data.code);
    if (!check.ok) return { ok: false, reason: check.reason };
    try {
      return { ok: true, decide: compileController(parsed.data.code) };
    } catch (error) {
      return {
        ok: false,
        reason: `compile: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
  return { ok: true, decide: policyController(parsed.data.policy) };
}

function postState(): void {
  if (world !== null) scope.postMessage({ type: 'state', state: fork(world) });
}

function stepOnce(): void {
  if (scenario === null || world === null) return;
  const decisionTick = world.tick;
  if (
    pendingChange !== null &&
    pendingChange.before === null &&
    decisionTick >= pendingChange.effectiveTick
  ) {
    pendingChange.before = structuredClone(world.settings);
  }
  const decide = controllers.get(world.controllerId) ?? (() => ({}));
  tick(scenario, world, PHYSICS, decide);
  if (
    pendingChange !== null &&
    pendingChange.before !== null &&
    decisionTick % 10 === 0 &&
    world.controllerId === pendingChange.controllerId
  ) {
    const change = pendingChange;
    pendingChange = null;
    scope.postMessage({
      type: 'controller.change',
      tick: decisionTick,
      before: change.before!,
      after: structuredClone(world.settings),
    });
  }
  postState();
}

function stopTimer(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

function startTimer(): void {
  stopTimer();
  if (speed <= 0) return;
  timer = setInterval(() => {
    for (let i = 0; i < speed; i++) stepOnce();
  }, TICK_MS);
}

scope.onmessage = (event) => {
  const message = event.data as IncomingMessage;
  if (message.type === 'start') {
    stopTimer();
    scenario = message.scenario;
    world = message.snapshot === null ? createWorld(scenario, message.seed) : fork(message.snapshot);
    controllers = new Map<string, Decide>();
    pendingChange = null;
    for (const entry of message.controllers) {
      const compiled = makeDecide(entry.controller);
      if (compiled.ok) controllers.set(entry.id, compiled.decide);
    }
    speed = message.speed;
    postState();
    startTimer();
    return;
  }
  if (message.type === 'register') {
    if (controllers.has(message.id)) {
      scope.postMessage({
        type: 'register_result',
        requestId: message.requestId,
        ok: false,
        reason: 'duplicate_controller_id',
      });
      return;
    }
    const compiled = makeDecide(message.controller);
    if (compiled.ok) {
      controllers.set(message.id, compiled.decide);
      scope.postMessage({ type: 'register_result', requestId: message.requestId, ok: true, reason: null });
    } else {
      scope.postMessage({
        type: 'register_result',
        requestId: message.requestId,
        ok: false,
        reason: compiled.reason,
      });
    }
    return;
  }
  if (message.type === 'command') {
    if (scenario === null || world === null) {
      scope.postMessage({
        type: 'command_result',
        requestId: message.requestId,
        result: { ok: false, reason: 'invalid_target' },
      });
      return;
    }
    const result = applyCommand(scenario, world, message.envelope);
    if (result.ok && message.envelope.cmd.kind === 'set_controller') {
      pendingChange = {
        before: null,
        controllerId: message.envelope.cmd.controllerId,
        effectiveTick: result.effectiveTick,
      };
    }
    postState();
    scope.postMessage({ type: 'command_result', requestId: message.requestId, result });
    return;
  }
  if (message.type === 'set_speed') {
    speed = message.speed;
    if (speed <= 0) stopTimer();
    else startTimer();
  }
};
