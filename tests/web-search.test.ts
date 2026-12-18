import { describe, expect, it } from 'vitest';
import type { Candidate } from '../src/contracts';
import {
  candidateForecastLabel,
  candidateModelLabel,
  candidateReasonLabel,
  candidateSource,
  controllerSource,
} from '../src/web/candidate-utils';
import { congestionSource } from '../src/web/fixtures';
import { useUiStore } from '../src/web/store';

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: 'c1',
    generation: 1,
    origin: 'model',
    parentId: null,
    controller: { kind: 'code', code: 'function decide(obs) { return {}; }' },
    faults: 0,
    status: 'evaluated',
    invalidReason: null,
    rollout: {
      exports: 53,
      exportsByWindow: [53],
      minBatteryPct: 40,
      stalledUnitTicks: 0,
      energyPerExport: 1,
      machines: [],
      lanes: [],
      crossings: [],
      finalHash: '00000000',
    },
    diagnosis: 'fix copper lane',
    expect: 'more exports',
    call: {
      model: 'test-model',
      ttftMs: 10,
      latencyMs: 20,
      promptTokens: 100,
      cachedTokens: 0,
      completionTokens: 200,
    },
    ...overrides,
  };
}

describe('candidate tray helpers (WP5 step 5)', () => {
  it('labels served model, forecast delta and rejection reasons', () => {
    expect(candidateModelLabel(candidate())).toBe('test-model');
    expect(
      candidateModelLabel(candidate({ origin: 'heuristic', call: null })),
    ).toBe('congestion.js');
    expect(candidateModelLabel(candidate({ origin: 'mutation', call: null }))).toBe(
      'policy mutation',
    );
    expect(candidateForecastLabel(candidate(), 45)).toBe('53 (+8 vs 45)');
    expect(candidateForecastLabel(candidate({ rollout: null }), 45)).toBe('—');
    expect(candidateReasonLabel(candidate({ status: 'invalid', invalidReason: 'banned word: fetch' }))).toBe(
      'banned word: fetch',
    );
    expect(candidateReasonLabel(candidate({ status: 'stale' }))).toContain('duplicate');
  });

  it('bundles the congestion heuristic source for the browser loop', () => {
    expect(congestionSource).toContain('function decide(obs)');
    expect(congestionSource).toContain('bridge_central');
  });

  it('formats candidate source with headers and policy JSON for parent view', () => {
    const withHeaders = candidateSource(
      candidate({ controller: { kind: 'code', code: '// DIAGNOSIS: x\nfunction decide(obs) { return {}; }' } }),
    );
    expect(withHeaders).toContain('// DIAGNOSIS: x');
    const synthetic = candidateSource(
      candidate({ controller: { kind: 'code', code: 'function decide(obs) { return {}; }' } }),
    );
    expect(synthetic).toContain('// DIAGNOSIS: fix copper lane');
    expect(synthetic).toContain('// EXPECT: more exports');
    expect(
      controllerSource({
        kind: 'policy',
        policy: { v: 1, name: 'p', base: { lanes: [], powerOrder: [], backup: { enabled: false, minBatteryPct: 0 }, routing: 'shortest', avoid: [] }, rules: [] },
      }),
    ).toContain('"name": "p"');
  });

  it('replaces forecast with actual after the horizon and tracks time-to-fix', () => {
    useUiStore.getState().reset();
    const store = useUiStore.getState();
    store.markCommandAccepted(1000);
    expect(useUiStore.getState().timeToFixSeconds).toBeNull();
    store.setTimeToFix(2.5);
    expect(useUiStore.getState().timeToFixSeconds).toBe(2.5);
    store.setCommitForecast({
      candidateId: 'c1',
      forecastExports: 54,
      startTick: 100,
      startExports: 10,
      horizon: 2400,
      actualExports: null,
    });
    store.updateForecastActual(2000, 40);
    expect(useUiStore.getState().commitForecast?.actualExports).toBeNull();
    store.updateForecastActual(2500, 70);
    expect(useUiStore.getState().commitForecast?.actualExports).toBe(60);
    useUiStore.getState().reset();
  });
});
