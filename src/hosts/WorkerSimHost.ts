import type {
  CommandResult,
  Controller,
  Envelope,
  Scenario,
  Settings,
  SimHost,
  WorldState,
} from '../contracts';
import { ControllerSchema } from '../contracts';
import { getScenario } from '../scenarios';
import { fork } from '../sim';
import type { ControllerChangeLog, ControllerRevertedLog, SimHostLog } from './sim-host-log';
import type { WorkerLike, WorkerMessageEvent } from './worker-like';

const DEFAULT_WATCHDOG_MS = 1000;

export type { ControllerRevertedLog } from './sim-host-log';

interface WorkerSimHostOptions {
  watchdogMs?: number;
  workerFactory?: () => WorkerLike;
  onLog?: (record: SimHostLog) => void;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
}

type Speed = 0 | 1 | 2 | 4;

export class WorkerSimHost implements SimHost {
  readonly logs: SimHostLog[] = [];
  private scenario: Scenario | null = null;
  private seed = 1;
  private worker: WorkerLike | null = null;
  private readonly controllers = new Map<string, Controller>();
  private listeners: ((state: WorldState) => void)[] = [];
  private lastState: WorldState | null = null;
  private lastSeenControllerId: string | null = null;
  private previousControllerId: string | null = null;
  private pendingControllerId: string | null = null;
  private speed: Speed = 1;
  private readonly watchdogMs: number;
  private readonly workerFactory: () => WorkerLike;
  private readonly onLog?: (record: SimHostLog) => void;
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private startResolve: (() => void) | null = null;
  private requestId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private disposed = false;

  constructor(options: WorkerSimHostOptions = {}) {
    const watchdog = options.watchdogMs ?? DEFAULT_WATCHDOG_MS;
    this.watchdogMs = Number.isFinite(watchdog) && watchdog > 0 ? watchdog : DEFAULT_WATCHDOG_MS;
    this.onLog = options.onLog;
    this.workerFactory =
      options.workerFactory ??
      (() =>
        new Worker(new URL('./WorkerSimHost.worker.ts', import.meta.url), {
          type: 'module',
        }) as unknown as WorkerLike);
  }

  async start(init: {
    scenarioId: string;
    seed: number;
    snapshot: WorldState | null;
  }): Promise<void> {
    const scenario = getScenario(init.scenarioId);
    if (scenario === null) throw new Error(`unknown scenario: ${init.scenarioId}`);
    this.disposed = false;
    this.scenario = scenario;
    this.seed = init.seed;
    this.lastState = null;
    this.lastSeenControllerId = null;
    this.previousControllerId = null;
    this.pendingControllerId = null;
    this.clearWatchdog();
    this.terminateWorker();
    const worker = this.createWorker();
    this.worker = worker;
    const started = new Promise<void>((resolve) => {
      this.startResolve = resolve;
    });
    worker.postMessage({
      type: 'start',
      scenario,
      seed: init.seed,
      snapshot: init.snapshot,
      controllers: Array.from(this.controllers.entries()).map(([id, controller]) => ({
        id,
        controller,
      })),
      speed: this.speed,
    });
    await started;
  }

  async register(
    id: string,
    controller: Controller,
  ): Promise<{ ok: boolean; reason: string | null }> {
    if (this.disposed || this.worker === null) {
      return { ok: false, reason: 'disposed' };
    }
    const parsed = ControllerSchema.safeParse(controller);
    if (!parsed.success) return { ok: false, reason: 'invalid_controller' };
    const requestId = this.requestId++;
    const response = await this.sendRequest<{ ok: boolean; reason: string | null }>({
      type: 'register',
      requestId,
      id,
      controller,
    });
    if (response === null) return { ok: false, reason: 'worker_error' };
    if (response.ok) this.controllers.set(id, controller);
    return { ok: response.ok, reason: response.reason };
  }

  async command(env: Envelope): Promise<CommandResult> {
    if (this.disposed || this.worker === null) {
      return { ok: false, reason: 'invalid_target' };
    }
    if (env.cmd.kind === 'set_controller' && !this.controllers.has(env.cmd.controllerId)) {
      return { ok: false, reason: 'invalid_target' };
    }
    const requestId = this.requestId++;
    const response = await this.sendRequest<{ result: CommandResult }>({
      type: 'command',
      requestId,
      envelope: env,
    });
    if (response === null) return { ok: false, reason: 'invalid_target' };
    if (response.result.ok && env.cmd.kind === 'set_controller') {
      this.pendingControllerId = env.cmd.controllerId;
    }
    return response.result;
  }

  onState(cb: (state: WorldState) => void): () => void {
    this.listeners.push(cb);
    return () => {
      const index = this.listeners.indexOf(cb);
      if (index >= 0) this.listeners.splice(index, 1);
    };
  }

  async snapshot(): Promise<WorldState> {
    if (this.disposed || this.lastState === null) {
      throw new Error('WorkerSimHost not started');
    }
    return fork(this.lastState);
  }

  setSpeed(x: Speed): void {
    if (x !== 0 && x !== 1 && x !== 2 && x !== 4) return;
    this.speed = x;
    this.worker?.postMessage({ type: 'set_speed', speed: x });
    if (x === 0) this.clearWatchdog();
    else this.armWatchdog();
  }

  dispose(): void {
    this.disposed = true;
    this.clearWatchdog();
    this.terminateWorker();
    this.listeners = [];
    this.controllers.clear();
    this.scenario = null;
    this.lastState = null;
    this.startResolve = null;
  }

  private createWorker(): WorkerLike {
    const worker = this.workerFactory();
    worker.addEventListener('message', (event: WorkerMessageEvent) => {
      this.handleMessage(event.data);
    });
    worker.addEventListener('error', () => {
      if (this.startResolve !== null) {
        const resolve = this.startResolve;
        this.startResolve = null;
        resolve();
      }
    });
    return worker;
  }

  private handleMessage(raw: unknown): void {
    if (raw === null || typeof raw !== 'object') return;
    const message = raw as {
      type?: string;
      state?: WorldState;
      requestId?: number;
      tick?: number;
      before?: Settings;
      after?: Settings;
    };
    if (message.type === 'state' && message.state !== undefined) {
      const state = message.state;
      const controllerId = state.controllerId;
      if (this.lastSeenControllerId === null) {
        this.lastSeenControllerId = controllerId;
      } else if (controllerId !== this.lastSeenControllerId) {
        this.previousControllerId = this.lastSeenControllerId;
        this.lastSeenControllerId = controllerId;
      }
      if (this.pendingControllerId === controllerId) this.pendingControllerId = null;
      this.lastState = fork(state);
      this.armWatchdog();
      for (const listener of this.listeners) listener(fork(this.lastState));
      if (this.startResolve !== null) {
        const resolve = this.startResolve;
        this.startResolve = null;
        resolve();
      }
      return;
    }
    if (
      message.type === 'controller.change' &&
      typeof message.tick === 'number' &&
      message.before !== undefined &&
      message.after !== undefined
    ) {
      const record: ControllerChangeLog = {
        type: 'controller.change',
        tick: message.tick,
        before: message.before,
        after: message.after,
      };
      this.logs.push(record);
      this.onLog?.(record);
      return;
    }
    if (message.type === 'register_result' || message.type === 'command_result') {
      if (message.requestId === undefined) return;
      const pending = this.pending.get(message.requestId);
      if (pending === undefined) return;
      this.pending.delete(message.requestId);
      pending.resolve(message);
    }
  }

  private sendRequest<T>(message: Record<string, unknown>): Promise<T | null> {
    const worker = this.worker;
    if (worker === null) return Promise.resolve(null);
    const requestId = message.requestId as number;
    return new Promise<T | null>((resolve) => {
      this.pending.set(requestId, { resolve: (value) => resolve(value as T) });
      worker.postMessage(message);
    });
  }

  private armWatchdog(): void {
    this.clearWatchdog();
    if (this.disposed || this.speed === 0 || this.lastState === null) return;
    this.watchdogTimer = setTimeout(() => this.handleWatchdog(), this.watchdogMs);
  }

  private clearWatchdog(): void {
    if (this.watchdogTimer !== null) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private handleWatchdog(): void {
    this.watchdogTimer = null;
    if (this.disposed || this.lastState === null || this.scenario === null) return;
    const fromId =
      this.pendingControllerId ??
      this.lastSeenControllerId ??
      this.lastState.controllerId;
    const toId =
      this.pendingControllerId !== null
        ? this.lastState.controllerId
        : (this.previousControllerId ?? this.lastState.controllerId);
    const record: ControllerRevertedLog = {
      type: 'controller.reverted',
      tick: this.lastState.tick,
      fromId,
      toId,
      reason: 'watchdog_timeout',
    };
    this.logs.push(record);
    this.onLog?.(record);

    const restored = fork(this.lastState);
    restored.controllerId = toId;
    this.lastState = restored;
    this.lastSeenControllerId = toId;
    this.previousControllerId = null;
    this.pendingControllerId = null;
    this.terminateWorker();
    const worker = this.createWorker();
    this.worker = worker;
    worker.postMessage({
      type: 'start',
      scenario: this.scenario,
      seed: this.seed,
      snapshot: restored,
      controllers: Array.from(this.controllers.entries()).map(([id, controller]) => ({
        id,
        controller,
      })),
      speed: this.speed,
    });
    for (const listener of this.listeners) listener(fork(restored));
    this.armWatchdog();
  }

  private terminateWorker(): void {
    if (this.worker !== null) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const pending of this.pending.values()) pending.resolve(null);
    this.pending.clear();
  }
}
