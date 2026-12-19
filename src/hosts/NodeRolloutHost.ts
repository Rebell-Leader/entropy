import { Worker } from 'node:worker_threads';
import type {
  Controller,
  RolloutCommand,
  RolloutHost,
  RolloutOutcome,
  Scenario,
  WorldState,
} from '../contracts';
import { getScenario } from '../scenarios';

const WORKER_URL = new URL('./NodeRolloutHost.worker.ts', import.meta.url);
const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_STARTUP_TIMEOUT_MS = 20_000;

interface NodeWorkerLike {
  on(event: string, listener: (...args: any[]) => void): void;
  terminate(): Promise<void>;
}

interface NodeRolloutHostOptions {
  timeoutMs?: number;
  startupTimeoutMs?: number;
  workerFactory?: () => NodeWorkerLike;
}

/**
 * `worker_threads` rollout host (docs/08 §4). Controller source is compiled
 * only inside `NodeRolloutHost.worker.ts`, never on the main thread and never
 * on the server. Each evaluation runs one worker so a watchdog timeout can
 * terminate the worker without affecting later evaluations.
 */
export class NodeRolloutHost implements RolloutHost {
  private scenario: Scenario | null;
  private readonly timeoutMs: number;
  private readonly startupTimeoutMs: number;
  private readonly workerFactory: (scenario: Scenario, req: {
    snapshot: WorldState;
    controller: Controller;
    horizon: number;
    commands?: RolloutCommand[];
  }) => NodeWorkerLike;
  private active: NodeWorkerLike | null = null;
  private disposed = false;

  constructor(scenario: Scenario | string, options: NodeRolloutHostOptions = {}) {
    if (typeof scenario === 'string') {
      const found = getScenario(scenario);
      if (found === null) throw new Error(`unknown scenario: ${scenario}`);
      this.scenario = found;
    } else {
      this.scenario = scenario;
    }
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.timeoutMs =
      Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
    const startupTimeoutMs = options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
    this.startupTimeoutMs =
      Number.isFinite(startupTimeoutMs) && startupTimeoutMs > 0
        ? startupTimeoutMs
        : DEFAULT_STARTUP_TIMEOUT_MS;
    this.workerFactory =
      options.workerFactory ??
      ((scenario, req) =>
        new Worker(WORKER_URL, {
          workerData: {
            scenario,
            snapshot: req.snapshot,
            controller: req.controller,
            horizon: req.horizon,
            commands: req.commands,
          },
          execArgv: ['--import', 'tsx'],
        }) as unknown as NodeWorkerLike);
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
    const scenario = this.scenario;
    const worker = this.workerFactory(scenario, req);
    this.active = worker;

    return await new Promise<RolloutOutcome>((resolve) => {
      let settled = false;
      let startupTimer: ReturnType<typeof setTimeout> | null = null;
      let runTimer: ReturnType<typeof setTimeout> | null = null;
      const clearTimers = (): void => {
        if (startupTimer !== null) {
          clearTimeout(startupTimer);
          startupTimer = null;
        }
        if (runTimer !== null) {
          clearTimeout(runTimer);
          runTimer = null;
        }
      };
      const finish = (outcome: RolloutOutcome): void => {
        if (settled) return;
        settled = true;
        clearTimers();
        if (this.active === worker) this.active = null;
        void worker.terminate().catch(() => undefined);
        resolve(outcome);
      };

      startupTimer = setTimeout(
        () => finish({ ok: false, reason: 'timeout' }),
        this.startupTimeoutMs,
      );

      worker.on('message', (message: unknown) => {
        if (
          message !== null &&
          typeof message === 'object' &&
          (message as { type?: unknown }).type === 'started'
        ) {
          if (settled || runTimer !== null) return;
          if (startupTimer !== null) {
            clearTimeout(startupTimer);
            startupTimer = null;
          }
          runTimer = setTimeout(
            () => finish({ ok: false, reason: 'timeout' }),
            this.timeoutMs,
          );
          return;
        }
        finish(message as RolloutOutcome);
      });
      worker.on('error', (error: Error) =>
        finish({ ok: false, reason: `worker error: ${error.message}` }),
      );
      worker.on('exit', (code: number) => {
        if (code !== 0 && !settled) {
          finish({ ok: false, reason: `worker exited with code ${code}` });
        }
      });
    });
  }

  dispose(): void {
    this.disposed = true;
    this.scenario = null;
    if (this.active !== null) {
      const active = this.active;
      this.active = null;
      void active.terminate().catch(() => undefined);
    }
  }
}
