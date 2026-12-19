import type {
  Controller,
  RolloutCommand,
  RolloutHost,
  RolloutOutcome,
  Scenario,
  WorldState,
} from '../contracts';
import { getScenario } from '../scenarios';
import type { WorkerLike, WorkerMessageEvent } from './worker-like';

const DEFAULT_TIMEOUT_MS = 3000;

interface WorkerRolloutHostOptions {
  timeoutMs?: number;
  workerFactory?: () => WorkerLike;
}

interface RolloutRequest {
  id: number;
  scenario: Scenario;
  snapshot: WorldState;
  controller: Controller;
  horizon: number;
  commands?: RolloutCommand[];
}

interface QueuedRequest {
  request: RolloutRequest;
  resolve: (outcome: RolloutOutcome) => void;
}

interface ActiveRequest extends QueuedRequest {
  timer: ReturnType<typeof setTimeout>;
  worker: WorkerLike;
}

export class WorkerRolloutHost implements RolloutHost {
  private scenario: Scenario | null;
  private readonly timeoutMs: number;
  private readonly workerFactory: () => WorkerLike;
  private worker: WorkerLike | null = null;
  private nextId = 1;
  private readonly queue: QueuedRequest[] = [];
  private active: ActiveRequest | null = null;
  private disposed = false;

  constructor(scenario: Scenario | string, options: WorkerRolloutHostOptions = {}) {
    if (typeof scenario === 'string') {
      const found = getScenario(scenario);
      if (found === null) throw new Error(`unknown scenario: ${scenario}`);
      this.scenario = found;
    } else {
      this.scenario = scenario;
    }
    const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.timeoutMs = Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_MS;
    this.workerFactory =
      options.workerFactory ??
      (() =>
        new Worker(new URL('./WorkerRolloutHost.worker.ts', import.meta.url), {
          type: 'module',
        }) as unknown as WorkerLike);
  }

  async evaluate(req: {
    snapshot: WorldState;
    controller: Controller;
    horizon: number;
    commands?: RolloutCommand[];
  }): Promise<RolloutOutcome> {
    if (this.disposed || this.scenario === null) {
      return { ok: false, reason: 'disposed' };
    }
    if (!Number.isInteger(req.horizon) || req.horizon <= 0) {
      return { ok: false, reason: 'invalid_horizon' };
    }
    const request: RolloutRequest = {
      id: this.nextId,
      scenario: this.scenario,
      snapshot: req.snapshot,
      controller: req.controller,
      horizon: req.horizon,
      commands: req.commands,
    };
    this.nextId += 1;
    return await new Promise<RolloutOutcome>((resolve) => {
      this.queue.push({ request, resolve });
      this.pump();
    });
  }

  dispose(): void {
    this.disposed = true;
    this.scenario = null;
    if (this.active !== null) {
      const active = this.active;
      this.active = null;
      clearTimeout(active.timer);
      active.resolve({ ok: false, reason: 'disposed' });
    }
    while (this.queue.length > 0) {
      const queued = this.queue.shift()!;
      queued.resolve({ ok: false, reason: 'disposed' });
    }
    this.resetWorker();
  }

  private pump(): void {
    if (this.disposed || this.active !== null) return;
    const next = this.queue.shift();
    if (next === undefined) return;
    const worker = this.ensureWorker();
    const timer = setTimeout(() => {
      if (this.active === null || this.active.request.id !== next.request.id) return;
      const active = this.active;
      this.active = null;
      clearTimeout(active.timer);
      active.resolve({ ok: false, reason: 'timeout' });
      if (this.worker === active.worker) this.resetWorker();
      this.pump();
    }, this.timeoutMs);
    this.active = { ...next, timer, worker };
    worker.postMessage(next.request);
  }

  private ensureWorker(): WorkerLike {
    if (this.worker !== null) return this.worker;
    const worker = this.workerFactory();
    worker.addEventListener('message', (event: WorkerMessageEvent) => {
      if (this.worker !== worker) return;
      const message = event.data as { id?: unknown; outcome?: RolloutOutcome };
      if (this.active === null || message.id !== this.active.request.id) return;
      const active = this.active;
      this.active = null;
      clearTimeout(active.timer);
      active.resolve(message.outcome as RolloutOutcome);
      this.pump();
    });
    worker.addEventListener('error', () => {
      if (this.worker !== worker) return;
      this.failActive('worker_error');
    });
    this.worker = worker;
    return worker;
  }

  private failActive(reason: string): void {
    if (this.active !== null) {
      const active = this.active;
      this.active = null;
      clearTimeout(active.timer);
      active.resolve({ ok: false, reason });
    }
    this.resetWorker();
    this.pump();
  }

  private resetWorker(): void {
    if (this.worker === null) return;
    const worker = this.worker;
    this.worker = null;
    worker.terminate();
  }
}
