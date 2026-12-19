import { describe, expect, it } from 'vitest';
import { buildSplitRiverWarmStart, splitRiverScenario } from '../src/scenarios/split-river';
import { defaultSettings } from '../src/sim';
import { LocalSimHost } from '../src/hosts/LocalSimHost';
import { useUiStore } from '../src/web/store';
import { describeSettingsChange } from '../src/web/settings-diff';

function beforeSettings() {
  return defaultSettings(splitRiverScenario);
}

describe('WP11 task 4 describeSettingsChange', () => {
  it('describes backup mine on and off', () => {
    const before = beforeSettings();
    const on = structuredClone(before);
    on.backup.enabled = true;
    expect(describeSettingsChange(before, on, splitRiverScenario)).toEqual([
      'switched the backup mine on',
    ]);
    expect(describeSettingsChange(on, before, splitRiverScenario)).toEqual([
      'switched the backup mine off',
    ]);
  });

  it('describes avoiding and reusing a crossing', () => {
    const before = beforeSettings();
    const avoided = structuredClone(before);
    avoided.avoid = ['bridge_central'];
    expect(describeSettingsChange(before, avoided, splitRiverScenario)).toEqual([
      'trucks now avoid the Central bridge',
    ]);
    expect(describeSettingsChange(avoided, before, splitRiverScenario)).toEqual([
      'trucks use the Central bridge again',
    ]);
  });

  it('describes routing changes', () => {
    const before = beforeSettings();
    const crowded = structuredClone(before);
    crowded.routing = 'least_congested';
    expect(describeSettingsChange(before, crowded, splitRiverScenario)).toEqual([
      'trucks take the least crowded route',
    ]);
    expect(describeSettingsChange(crowded, before, splitRiverScenario)).toEqual([
      'trucks take the shortest route',
    ]);
  });

  it('describes lane share changes of five points or more', () => {
    const before = beforeSettings();
    const moreCopper = structuredClone(before);
    const copper = moreCopper.lanes.find((lane) => lane.lane === 'cu')!;
    copper.weight = 10;
    expect(describeSettingsChange(before, moreCopper, splitRiverScenario)).toEqual([
      'more trucks on Copper mine → Refinery',
    ]);
    expect(describeSettingsChange(moreCopper, before, splitRiverScenario)).toEqual([
      'fewer trucks on Copper mine → Refinery',
    ]);
  });

  it('describes a changed first power entry', () => {
    const before = beforeSettings();
    const reordered = structuredClone(before);
    reordered.powerOrder = [
      'assembly',
      ...reordered.powerOrder.filter((machine) => machine !== 'assembly'),
    ];
    expect(describeSettingsChange(before, reordered, splitRiverScenario)).toEqual([
      'Assembly gets power first',
    ]);
  });

  it('falls back when no listed change occurred and keeps at most three phrases in priority order', () => {
    const before = beforeSettings();
    expect(describeSettingsChange(before, structuredClone(before), splitRiverScenario)).toEqual([
      'same settings right now; the new code reacts differently later',
    ]);
    const after = structuredClone(before);
    after.backup.enabled = true;
    after.avoid = ['bridge_central'];
    after.routing = 'least_congested';
    after.lanes.find((lane) => lane.lane === 'cu')!.weight = 10;
    after.powerOrder = ['assembly', ...after.powerOrder.filter((machine) => machine !== 'assembly')];
    expect(describeSettingsChange(before, after, splitRiverScenario)).toEqual([
      'switched the backup mine on',
      'trucks now avoid the Central bridge',
      'trucks take the least crowded route',
    ]);
  });
});

describe('WP11 task 4 live LocalSimHost controller.change', () => {
  it('emits before and after settings after the new controller first decides', async () => {
    const host = new LocalSimHost();
    host.setSpeed(0);
    await host.start({
      scenarioId: 'split-river',
      seed: 1,
      snapshot: buildSplitRiverWarmStart(1),
    });
    await host.register('default', {
      kind: 'policy',
      policy: { v: 1, name: 'default', base: defaultSettings(splitRiverScenario), rules: [] },
    });
    const guard = {
      v: 1 as const,
      name: 'guard',
      base: { ...defaultSettings(splitRiverScenario), backup: { enabled: true, minBatteryPct: 0 } },
      rules: [],
    };
    await host.register('guard', { kind: 'policy', policy: guard });
    const result = await host.command({
      id: 'commit-guard',
      expectedRevision: 0,
      cmd: { kind: 'set_controller', controllerId: 'guard', candidateId: 'cand-guard' },
    });
    expect(result.ok).toBe(true);
    for (let i = 0; i < 20 && host.logs.length === 0; i++) host.step();
    const change = host.logs.find((record) => record.type === 'controller.change');
    expect(change).toBeDefined();
    if (change?.type === 'controller.change') {
      expect(change.before.backup.enabled).toBe(false);
      expect(change.after.backup.enabled).toBe(true);
    }
    host.dispose();
  });
});


describe('WP11 task 4 rewrite list and banner state', () => {
  it('queues a commit and applies its controller.change phrases', () => {
    useUiStore.getState().reset();
    const store = useUiStore.getState();
    store.queueRewrite({
      candidateId: 'g1-model-0-0',
      controllerId: 'ctrl_1_2400_1_1_g1-model-0-0',
      origin: 'model',
      diagnosis: 'turn the backup mine on',
      providerLabel: 'fixture',
      committedAt: 1000,
      secondsAfterMove: 2.4,
      tick: 2420,
    });
    expect(useUiStore.getState().pendingRewrites).toHaveLength(1);
    expect(useUiStore.getState().pendingRewrites[0]!.number).toBe(1);
    useUiStore.getState().applyRewriteChange(['switched the backup mine on'], 2420);
    const state = useUiStore.getState();
    expect(state.pendingRewrites).toHaveLength(0);
    expect(state.rewrites).toHaveLength(1);
    expect(state.rewrites[0]).toMatchObject({
      number: 1,
      candidateId: 'g1-model-0-0',
      secondsAfterMove: 2.4,
      phrases: ['switched the backup mine on'],
    });
    expect(state.candidateChanges['g1-model-0-0']).toEqual(['switched the backup mine on']);
    expect(state.commitBanner).toMatchObject({
      rewriteNumber: 1,
      secondsAfterMove: 2.4,
      phrases: ['switched the backup mine on'],
    });
    useUiStore.getState().reset();
    expect(useUiStore.getState().rewrites).toEqual([]);
    expect(useUiStore.getState().candidateChanges).toEqual({});
  });
});
