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

interface PendingRequest {
  resolve: (outcome: RolloutOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class WorkerRolloutHost implements RolloutHost {
  private scenario: Scenario | null;
  private readonly timeoutMs: number;
  private readonly workerFactory: () => WorkerLike;
  private worker: WorkerLike | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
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
    const worker = this.ensureWorker();
    const id = this.nextId;
    this.nextId += 1;
    return await new Promise<RolloutOutcome>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.resetWorker('timeout');
        resolve({ ok: false, reason: 'timeout' });
      }, this.timeoutMs);
      this.pending.set(id, { resolve, timer });
      worker.postMessage({
        id,
        scenario: this.scenario,
        snapshot: req.snapshot,
        controller: req.controller,
        horizon: req.horizon,
        commands: req.commands,
      });
    });
  }

  dispose(): void {
    this.disposed = true;
    this.scenario = null;
    this.resetWorker('disposed');
  }

  private ensureWorker(): WorkerLike {
    if (this.worker !== null) return this.worker;
    const worker = this.workerFactory();
    worker.addEventListener('message', (event: WorkerMessageEvent) => {
      const message = event.data as { id: number; outcome: RolloutOutcome };
      const pending = this.pending.get(message.id);
      if (pending === undefined) return;
      clearTimeout(pending.timer);
      this.pending.delete(message.id);
      pending.resolve(message.outcome);
    });
    worker.addEventListener('error', () => {
      this.resetWorker('worker_error');
    });
    this.worker = worker;
    return worker;
  }

  private resetWorker(reason: string): void {
    if (this.worker !== null) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.resolve({ ok: false, reason });
    }
    this.pending.clear();
  }
}
