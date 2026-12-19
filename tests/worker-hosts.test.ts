/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import type {
  Controller,
  Envelope,
  RolloutCommand,
  RolloutOutcome,
  Scenario,
  WorldState,
} from '../src/contracts';
import { WorkerRolloutHost, WorkerSimHost } from '../src/hosts';
import { evaluateRolloutCore } from '../src/hosts/rollout-core';
import type { WorkerLike, WorkerMessageEvent } from '../src/hosts/worker-like';
import { splitRiverScenario } from '../src/scenarios/split-river';
import { createWorld, defaultSettings, fork, policyController, tick } from '../src/sim';
import { applyCommand } from '../src/sim';

const fixtureSources = import.meta.glob('../server/fixtures/controllers/*.js', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const hangsSource = fixtureSources['../server/fixtures/controllers/hangs.js'];
if (hangsSource === undefined) throw new Error('missing hangs.js');
const congestionSource = fixtureSources['../server/fixtures/controllers/congestion.js'];
if (congestionSource === undefined) throw new Error('missing congestion.js');

const PHYSICS = { aetherite: null };

class FakeWorker implements WorkerLike {
  terminated = false;
  messageListeners: ((event: WorkerMessageEvent) => void)[] = [];
  errorListeners: ((event: unknown) => void)[] = [];
  onPost: (message: unknown) => void = () => {};

  postMessage(message: unknown): void {
    if (this.terminated) return;
    this.onPost(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  addEventListener(type: 'message', listener: (event: WorkerMessageEvent) => void): void;
  addEventListener(type: 'error', listener: (event: unknown) => void): void;
  addEventListener(
    type: 'message' | 'error',
    listener: ((event: WorkerMessageEvent) => void) | ((event: unknown) => void),
  ): void {
    if (type === 'message') this.messageListeners.push(listener as (event: WorkerMessageEvent) => void);
    else this.errorListeners.push(listener as (event: unknown) => void);
  }
  emitMessage(data: unknown): void {
    for (const listener of this.messageListeners) listener({ data });
  }
}

function fakeSummary(exports: number) {
  return {
    exports,
    exportsByWindow: [exports],
    minBatteryPct: 50,
    stalledUnitTicks: 0,
    energyPerExport: 1,
    machines: [],
    lanes: [],
    crossings: [],
    finalHash: '00000000',
  };
}

class FakeSimWorker extends FakeWorker {
  scenario: Scenario | null = null;
  state: WorldState | null = null;
  controllers = new Map<string, Controller>();
  speed = 1;
  hanging = false;
  timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    super();
    this.onPost = (message) => this.handle(message as Record<string, unknown>);
  }

  private handle(message: Record<string, unknown>): void {
    if (message.type === 'start') {
      this.stopTimer();
      this.scenario = message.scenario as Scenario;
      this.state =
        message.snapshot === null
          ? createWorld(this.scenario, message.seed as number)
          : fork(message.snapshot as WorldState);
      this.controllers.clear();
      for (const entry of message.controllers as { id: string; controller: Controller }[]) {
        this.controllers.set(entry.id, entry.controller);
      }
      this.speed = message.speed as number;
      this.hanging = false;
      this.postState();
      this.startTimer();
      return;
    }
    if (message.type === 'register') {
      this.controllers.set(message.id as string, message.controller as Controller);
      this.emitMessage({
        type: 'register_result',
        requestId: message.requestId,
        ok: true,
        reason: null,
      });
      return;
    }
    if (message.type === 'command') {
      if (this.scenario === null || this.state === null) return;
      const envelope = message.envelope as Envelope;
      const result = applyCommand(this.scenario, this.state, envelope);
      if (result.ok && envelope.cmd.kind === 'set_controller') {
        const controller = this.controllers.get(envelope.cmd.controllerId);
        if (controller?.kind === 'code' && controller.code.includes('for (;;)')) {
          this.hanging = true;
          this.emitMessage({ type: 'command_result', requestId: message.requestId, result });
          return;
        }
      }
      this.postState();
      this.emitMessage({ type: 'command_result', requestId: message.requestId, result });
      return;
    }
    if (message.type === 'set_speed') {
      this.speed = message.speed as number;
      if (this.speed <= 0) this.stopTimer();
      else this.startTimer();
    }
  }

  private postState(): void {
    if (this.state !== null) this.emitMessage({ type: 'state', state: fork(this.state) });
  }

  private startTimer(): void {
    this.stopTimer();
    if (this.speed <= 0) return;
    this.timer = setInterval(() => {
      if (this.hanging || this.scenario === null || this.state === null) return;
      const controller = this.controllers.get(this.state.controllerId);
      const decide =
        controller !== undefined && controller.kind === 'policy'
          ? policyController(controller.policy)
          : () => ({});
      tick(this.scenario, this.state, PHYSICS, decide);
      this.postState();
    }, 20);
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  override terminate(): void {
    this.stopTimer();
    super.terminate();
  }
}

describe('WorkerRolloutHost (WP5 step 4, X7)', () => {
  it('times out a hung evaluation, terminates the worker and respawns on the next call', async () => {
    const workers: FakeWorker[] = [];
    let created = 0;
    const host = new WorkerRolloutHost(splitRiverScenario, {
      timeoutMs: 30,
      workerFactory: () => {
        created += 1;
        const worker = new FakeWorker();
        workers.push(worker);
        if (created > 1) {
          worker.onPost = (message) => {
            const request = message as { id: number };
            const outcome: RolloutOutcome = {
              ok: true,
              summary: fakeSummary(12),
              faults: 0,
            };
            setTimeout(() => worker.emitMessage({ id: request.id, outcome }), 0);
          };
        }
        return worker;
      },
    });
    const snapshot = createWorld(splitRiverScenario, 1);
    const controller: Controller = {
      kind: 'policy',
      policy: { v: 1, name: 'default', base: defaultSettings(splitRiverScenario), rules: [] },
    };

    const first = await host.evaluate({ snapshot, controller, horizon: 100 });
    expect(first).toEqual({ ok: false, reason: 'timeout' });
    expect(workers[0]!.terminated).toBe(true);
    expect(created).toBe(1);

    const second = await host.evaluate({ snapshot, controller, horizon: 100 });
    expect(second.ok).toBe(true);
    expect(created).toBe(2);
    host.dispose();
  }, 20_000);

  it('queues evaluations and keeps the rest of the batch after one times out', async () => {
    const workers: FakeWorker[] = [];
    let maxConcurrent = 0;
    let concurrent = 0;
    const host = new WorkerRolloutHost(splitRiverScenario, {
      timeoutMs: 100,
      workerFactory: () => {
        const worker = new FakeWorker();
        workers.push(worker);
        worker.onPost = (message) => {
          const request = message as {
            id: number;
            scenario: Scenario;
            snapshot: WorldState;
            controller: Controller;
            horizon: number;
            commands?: RolloutCommand[];
          };
          if (
            request.controller.kind === 'code' &&
            request.controller.code.includes('for (;;)')
          ) {
            return;
          }
          concurrent += 1;
          maxConcurrent = Math.max(maxConcurrent, concurrent);
          setTimeout(() => {
            const outcome = evaluateRolloutCore(
              request.scenario,
              request.snapshot,
              request.controller,
              request.horizon,
              () => () => ({}),
              request.commands,
            );
            concurrent -= 1;
            worker.emitMessage({ id: request.id, outcome });
          }, 5);
        };
        return worker;
      },
    });
    const snapshot = createWorld(splitRiverScenario, 1);
    const defaultController: Controller = {
      kind: 'policy',
      policy: { v: 1, name: 'default', base: defaultSettings(splitRiverScenario), rules: [] },
    };
    const results = await Promise.all([
      host.evaluate({ snapshot, controller: { kind: 'code', code: hangsSource }, horizon: 100 }),
      host.evaluate({ snapshot, controller: { kind: 'code', code: congestionSource }, horizon: 100 }),
      host.evaluate({ snapshot, controller: defaultController, horizon: 100 }),
    ]);
    expect(results[0]).toEqual({ ok: false, reason: 'timeout' });
    expect(results[1].ok).toBe(true);
    expect(results[2].ok).toBe(true);
    if (results[1].ok) expect(results[1].summary.finalHash).toMatch(/^[0-9a-f]{8}$/);
    if (results[2].ok) expect(results[2].summary.finalHash).toMatch(/^[0-9a-f]{8}$/);
    expect(maxConcurrent).toBe(1);
    expect(workers).toHaveLength(2);
    expect(workers[0]!.terminated).toBe(true);
    expect(workers[1]!.terminated).toBe(false);
    host.dispose();
    expect(workers[1]!.terminated).toBe(true);
  }, 20_000);
});

describe('WorkerSimHost (WP5 step 4, X9)', () => {
  it('reverts a committed hangs.js controller within 2 s and logs controller.reverted', async () => {
    const logs: unknown[] = [];
    const host = new WorkerSimHost({
      watchdogMs: 120,
      workerFactory: () => new FakeSimWorker(),
      onLog: (record) => logs.push(record),
    });
    await host.start({ scenarioId: 'split-river', seed: 1, snapshot: null });
    const defaultController: Controller = {
      kind: 'policy',
      policy: { v: 1, name: 'default', base: defaultSettings(splitRiverScenario), rules: [] },
    };
    expect(await host.register('default', defaultController)).toEqual({ ok: true, reason: null });
    expect(await host.register('hang', { kind: 'code', code: hangsSource })).toEqual({
      ok: true,
      reason: null,
    });

    const before = await host.snapshot();
    const started = performance.now();
    const result = await host.command({
      id: 'commit-hangs',
      expectedRevision: before.revision,
      cmd: { kind: 'set_controller', controllerId: 'hang', candidateId: 'cand-hang' },
    });
    expect(result.ok).toBe(true);

    const deadline = started + 2000;
    while (host.logs.length === 0 && performance.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(2000);
    expect(host.logs).toHaveLength(1);
    expect(host.logs[0]).toMatchObject({
      type: 'controller.reverted',
      fromId: 'hang',
      toId: 'default',
      reason: 'watchdog_timeout',
    });
    expect(logs).toEqual(host.logs);
    expect((await host.snapshot()).controllerId).toBe('default');
    host.dispose();
  }, 20_000);
});

describe('WorkerSimHost.worker controller registration (U1)', () => {
  it('refuses a duplicate controller id and keeps the existing entry', async () => {
    const messages: unknown[] = [];
    const scope = globalThis as unknown as {
      postMessage: ((message: unknown) => void) | undefined;
      onmessage: ((event: { data: unknown }) => void) | null;
    };
    const previousPost = scope.postMessage;
    const previousOn = scope.onmessage;
    scope.postMessage = (message: unknown) => messages.push(message);
    try {
      await import('../src/hosts/WorkerSimHost.worker');
      const controller = {
        kind: 'policy' as const,
        policy: {
          v: 1 as const,
          name: 'active',
          base: defaultSettings(splitRiverScenario),
          rules: [],
        },
      };
      scope.onmessage!({
        data: {
          type: 'start',
          scenario: splitRiverScenario,
          seed: 1,
          snapshot: null,
          controllers: [{ id: 'default', controller }],
          speed: 0,
        },
      });
      messages.length = 0;
      scope.onmessage!({
        data: {
          type: 'register',
          requestId: 77,
          id: 'default',
          controller: {
            kind: 'policy',
            policy: {
              v: 1,
              name: 'replacement',
              base: { ...defaultSettings(splitRiverScenario), backup: { enabled: true, minBatteryPct: 0 } },
              rules: [],
            },
          },
        },
      });
      expect(messages).toContainEqual({
        type: 'register_result',
        requestId: 77,
        ok: false,
        reason: 'duplicate_controller_id',
      });
    } finally {
      scope.postMessage = previousPost;
      scope.onmessage = previousOn;
    }
  });
});
