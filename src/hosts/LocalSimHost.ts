import type {
  CommandResult,
  Controller,
  Decide,
  Envelope,
  Physics,
  Scenario,
  Settings,
  SimHost,
  WorldState,
} from '../contracts';
import { ControllerSchema } from '../contracts';
import { applyCommand, createWorld, fork, policyController, tick } from '../sim';
import { getScenario } from '../scenarios';
import type { ControllerChangeLog, SimHostLog } from './sim-host-log';

const TICK_MS = 100;
const physics: Physics = { aetherite: null };

type Speed = 0 | 1 | 2 | 4;
type StateListener = (state: WorldState) => void;

/**
 * Same-thread live world host (docs/08 §4). Runs policy controllers only;
 * generated code is never compiled here. The simulation advances on a fixed
 * 100 ms timestep, scaled by `setSpeed`, and `step()` advances one tick
 * synchronously for tests.
 */
export interface LocalSimHostOptions {
  onLog?: (record: SimHostLog) => void;
}

export class LocalSimHost implements SimHost {
  readonly logs: SimHostLog[] = [];
  private readonly onLog?: (record: SimHostLog) => void;
  private pendingChange: { before: Settings | null; controllerId: string; effectiveTick: number } | null = null;
  private scenario: Scenario | null = null;
  private world: WorldState | null = null;
  private readonly controllers = new Map<string, Decide>();
  private listeners: StateListener[] = [];
  private speed: Speed = 1;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: LocalSimHostOptions = {}) {
    this.onLog = options.onLog;
  }

  async start(init: {
    scenarioId: string;
    seed: number;
    snapshot: WorldState | null;
  }): Promise<void> {
    const scenario = getScenario(init.scenarioId);
    if (scenario === null) throw new Error(`unknown scenario: ${init.scenarioId}`);

    this.stopTimer();
    this.scenario = scenario;
    this.world =
      init.snapshot === null
        ? createWorld(scenario, init.seed)
        : fork(init.snapshot);
    this.pendingChange = null;
    this.startTimer();
  }

  async register(
    id: string,
    controller: Controller,
  ): Promise<{ ok: boolean; reason: string | null }> {
    if (this.controllers.has(id)) {
      return { ok: false, reason: 'duplicate_controller_id' };
    }
    const parsed = ControllerSchema.safeParse(controller);
    if (!parsed.success) return { ok: false, reason: 'invalid_controller' };
    if (parsed.data.kind === 'code') {
      return { ok: false, reason: 'code_not_supported' };
    }
    this.controllers.set(id, policyController(parsed.data.policy));
    return { ok: true, reason: null };
  }

  async command(env: Envelope): Promise<CommandResult> {
    if (this.scenario === null || this.world === null) {
      return { ok: false, reason: 'invalid_target' };
    }
    if (env.cmd.kind === 'set_controller' && !this.controllers.has(env.cmd.controllerId)) {
      return { ok: false, reason: 'invalid_target' };
    }
    const result = applyCommand(this.scenario, this.world, env);
    if (result.ok && env.cmd.kind === 'set_controller') {
      this.pendingChange = {
        before: null,
        controllerId: env.cmd.controllerId,
        effectiveTick: result.effectiveTick,
      };
    }
    return result;
  }

  onState(cb: StateListener): () => void {
    this.listeners.push(cb);
    return () => {
      const index = this.listeners.indexOf(cb);
      if (index >= 0) this.listeners.splice(index, 1);
    };
  }

  async snapshot(): Promise<WorldState> {
    if (this.world === null) throw new Error('LocalSimHost not started');
    return fork(this.world);
  }

  setSpeed(x: Speed): void {
    if (x !== 0 && x !== 1 && x !== 2 && x !== 4) return;
    this.speed = x;
    if (x === 0) {
      this.stopTimer();
    } else if (this.world !== null && this.timer === null) {
      this.startTimer();
    }
  }

  /** Manual single tick for tests (bypasses the timer, not the current speed). */
  step(): void {
    if (this.scenario === null || this.world === null) return;
    const decisionTick = this.world.tick;
    if (
      this.pendingChange !== null &&
      this.pendingChange.before === null &&
      decisionTick >= this.pendingChange.effectiveTick
    ) {
      this.pendingChange.before = structuredClone(this.world.settings);
    }
    const decide = this.decideFor(this.world.controllerId);
    tick(this.scenario, this.world, physics, decide);
    if (
      this.pendingChange !== null &&
      this.pendingChange.before !== null &&
      decisionTick % 10 === 0 &&
      this.world.controllerId === this.pendingChange.controllerId
    ) {
      const change = this.pendingChange;
      this.pendingChange = null;
      const record: ControllerChangeLog = {
        type: 'controller.change',
        tick: decisionTick,
        before: change.before!,
        after: structuredClone(this.world.settings),
      };
      this.logs.push(record);
      this.onLog?.(record);
    }
    for (let i = 0; i < this.listeners.length; i++) {
      this.listeners[i]!(fork(this.world));
    }
  }

  dispose(): void {
    this.stopTimer();
    this.listeners = [];
    this.controllers.clear();
    this.pendingChange = null;
    this.scenario = null;
    this.world = null;
  }

  private decideFor(controllerId: string): Decide {
    return this.controllers.get(controllerId) ?? (() => ({}));
  }

  private startTimer(): void {
    if (this.timer !== null || this.world === null || this.speed === 0) return;
    const handle = setInterval(() => {
      const steps = this.speed;
      for (let i = 0; i < steps; i++) this.step();
    }, TICK_MS);
    const maybeUnref = handle as unknown as { unref?: () => void };
    if (typeof maybeUnref.unref === 'function') maybeUnref.unref();
    this.timer = handle;
  }

  private stopTimer(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
  }
}

