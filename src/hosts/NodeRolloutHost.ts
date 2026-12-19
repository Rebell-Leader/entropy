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

interface NodeRolloutHostOptions {
  timeoutMs?: number;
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
  private active: Worker | null = null;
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
    const worker = new Worker(WORKER_URL, {
      workerData: {
        scenario,
        snapshot: req.snapshot,
        controller: req.controller,
        horizon: req.horizon,
        commands: req.commands,
      },
      execArgv: ['--import', 'tsx'],
    });
    this.active = worker;

    return await new Promise<RolloutOutcome>((resolve) => {
      let settled = false;
      const finish = (outcome: RolloutOutcome): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.active === worker) this.active = null;
        void worker.terminate().catch(() => undefined);
        resolve(outcome);
      };

      const timer: ReturnType<typeof setTimeout> = setTimeout(
        () => finish({ ok: false, reason: 'timeout' }),
        this.timeoutMs,
      );

      worker.on('message', (message: RolloutOutcome) => finish(message));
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
      void this.active.terminate().catch(() => undefined);
      this.active = null;
    }
  }
}
