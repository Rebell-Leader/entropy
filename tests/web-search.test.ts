import { describe, expect, it } from 'vitest';
import type { Candidate } from '../src/contracts';
import {
  candidateForecastLabel,
  candidateModelLabel,
  candidateReasonLabel,
} from '../src/web/candidate-utils';
import { congestionSource } from '../src/web/fixtures';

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
});
