import { describe, expect, it } from 'vitest';
import {
  ControllerSchema,
  EnvelopeSchema,
  PlayerCommandSchema,
  PolicySchema,
  ProposalSchema,
  SettingsSchema,
} from '../src/contracts';

const validSettings = {
  lanes: [
    { lane: 'cu', weight: 5, minUnits: 2 },
    { lane: 'pl', weight: 0, minUnits: 0 },
  ],
  powerOrder: ['mine_iron', 'smelter', 'dock'],
  backup: { enabled: true, minBatteryPct: 35 },
  routing: 'least_congested' as const,
  avoid: ['bridge_south'],
};

const validPolicy = {
  v: 1 as const,
  name: 'default',
  base: validSettings,
  rules: [
    {
      note: 'save power at night',
      when: [
        { sensor: 'is_day', op: '==' as const, value: 0 },
        { sensor: 'battery_pct', op: '<' as const, value: 40 },
      ],
      set: {
        backup: { enabled: false, minBatteryPct: 40 },
        lanes: [{ lane: 'cu', weight: 2, minUnits: 0 }],
      },
    },
  ],
};

describe('SettingsSchema', () => {
  it('accepts a valid settings object', () => {
    const result = SettingsSchema.safeParse(validSettings);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(validSettings);
  });

  it.each([
    ['weight above 10', { ...validSettings, lanes: [{ lane: 'cu', weight: 11, minUnits: 0 }] }],
    ['negative weight', { ...validSettings, lanes: [{ lane: 'cu', weight: -1, minUnits: 0 }] }],
    ['non-integer weight', { ...validSettings, lanes: [{ lane: 'cu', weight: 5.5, minUnits: 0 }] }],
    ['negative minUnits', { ...validSettings, lanes: [{ lane: 'cu', weight: 5, minUnits: -1 }] }],
    ['minBatteryPct above 100', { ...validSettings, backup: { enabled: true, minBatteryPct: 101 } }],
    ['minBatteryPct below 0', { ...validSettings, backup: { enabled: true, minBatteryPct: -1 } }],
    ['unknown routing', { ...validSettings, routing: 'fastest' }],
    ['unknown key', { ...validSettings, extra: true }],
    ['missing backup', { lanes: [], powerOrder: [], routing: 'shortest', avoid: [] }],
  ])('rejects %s', (_label, sample) => {
    expect(SettingsSchema.safeParse(sample).success).toBe(false);
  });
});

describe('PolicySchema', () => {
  it('accepts a valid policy', () => {
    const result = PolicySchema.safeParse(validPolicy);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(validPolicy);
  });

  it('accepts a policy with no rules and an empty partial set', () => {
    expect(PolicySchema.safeParse({ ...validPolicy, rules: [] }).success).toBe(true);
    expect(
      PolicySchema.safeParse({
        ...validPolicy,
        rules: [{ note: '', when: [{ sensor: 'is_day', op: '==', value: 1 }], set: {} }],
      }).success,
    ).toBe(true);
  });

  it.each([
    ['wrong version', { ...validPolicy, v: 2 }],
    ['name too long', { ...validPolicy, name: 'x'.repeat(41) }],
    ['too many rules', { ...validPolicy, rules: Array.from({ length: 7 }, () => validPolicy.rules[0]) }],
    ['empty when', { ...validPolicy, rules: [{ ...validPolicy.rules[0], when: [] }] }],
    [
      'too many conditions',
      {
        ...validPolicy,
        rules: [
          {
            ...validPolicy.rules[0],
            when: Array.from({ length: 4 }, () => ({ sensor: 'is_day', op: '==', value: 1 })),
          },
        ],
      },
    ],
    ['note too long', { ...validPolicy, rules: [{ ...validPolicy.rules[0], note: 'x'.repeat(81) }] }],
    [
      'unknown condition operator',
      { ...validPolicy, rules: [{ ...validPolicy.rules[0], when: [{ sensor: 'is_day', op: '!=', value: 1 }] }] },
    ],
    [
      'unknown key in set',
      { ...validPolicy, rules: [{ ...validPolicy.rules[0], set: { extra: true } }] },
    ],
    ['unknown top-level key', { ...validPolicy, extra: true }],
    ['missing base', { v: 1, name: 'x', rules: [] }],
  ])('rejects %s', (_label, sample) => {
    expect(PolicySchema.safeParse(sample).success).toBe(false);
  });
});

describe('PlayerCommandSchema', () => {
  it.each([
    ['close_crossing', { kind: 'close_crossing', target: 'bridge_central', durationTicks: 100 }],
    ['cut_power', { kind: 'cut_power', source: 'solar', pct: 10, durationTicks: 100 }],
    ['slow_machine', { kind: 'slow_machine', target: 'mine_iron', factor: 2, durationTicks: 100 }],
    ['slow_loaded_units', { kind: 'slow_loaded_units', factor: 4, durationTicks: 100 }],
    ['add_units', { kind: 'add_units', count: 1 }],
  ])('accepts %s', (_label, sample) => {
    const result = PlayerCommandSchema.safeParse(sample);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(sample);
  });

  it.each([
    ['close_crossing too short', { kind: 'close_crossing', target: 'bridge_central', durationTicks: 99 }],
    ['close_crossing too long', { kind: 'close_crossing', target: 'bridge_central', durationTicks: 1801 }],
    ['cut_power pct too low', { kind: 'cut_power', source: 'solar', pct: 9, durationTicks: 100 }],
    ['cut_power pct too high', { kind: 'cut_power', source: 'firm', pct: 101, durationTicks: 100 }],
    ['cut_power bad source', { kind: 'cut_power', source: 'wind', pct: 50, durationTicks: 100 }],
    ['cut_power zero duration', { kind: 'cut_power', source: 'solar', pct: 50, durationTicks: 0 }],
    ['slow_machine factor too low', { kind: 'slow_machine', target: 'mine_iron', factor: 1, durationTicks: 100 }],
    ['slow_machine factor too high', { kind: 'slow_machine', target: 'mine_iron', factor: 5, durationTicks: 100 }],
    ['slow_loaded_units factor too low', { kind: 'slow_loaded_units', factor: 1, durationTicks: 100 }],
    ['add_units count too low', { kind: 'add_units', count: 0 }],
    ['add_units count too high', { kind: 'add_units', count: 7 }],
    ['non-integer duration', { kind: 'add_units', count: 2, durationTicks: 1.5 }],
    ['unknown kind', { kind: 'open_crossing', target: 'bridge_central' }],
    ['unknown key', { kind: 'add_units', count: 1, extra: true }],
    ['missing target', { kind: 'close_crossing', durationTicks: 200 }],
  ])('rejects %s', (_label, sample) => {
    expect(PlayerCommandSchema.safeParse(sample).success).toBe(false);
  });
});

describe('EnvelopeSchema', () => {
  it('accepts a player envelope with null and numeric revision', () => {
    const player = {
      id: 'cmd-1',
      expectedRevision: null,
      cmd: { kind: 'close_crossing', target: 'bridge_central', durationTicks: 200 },
    };
    expect(EnvelopeSchema.safeParse(player).success).toBe(true);
    expect(EnvelopeSchema.safeParse({ ...player, expectedRevision: 3 }).success).toBe(true);
  });

  it('accepts a set_controller system envelope', () => {
    const sample = {
      id: 'sys-1',
      expectedRevision: 4,
      cmd: { kind: 'set_controller', controllerId: 'c1', candidateId: 'cand-1' },
    };
    const result = EnvelopeSchema.safeParse(sample);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(sample);
  });

  it.each([
    ['missing id', { expectedRevision: null, cmd: { kind: 'add_units', count: 1 } }],
    ['empty id', { id: '', expectedRevision: null, cmd: { kind: 'add_units', count: 1 } }],
    ['negative revision', { id: 'e1', expectedRevision: -1, cmd: { kind: 'add_units', count: 1 } }],
    ['non-integer revision', { id: 'e1', expectedRevision: 1.5, cmd: { kind: 'add_units', count: 1 } }],
    ['missing revision', { id: 'e1', cmd: { kind: 'add_units', count: 1 } }],
    ['bad command', { id: 'e1', expectedRevision: null, cmd: { kind: 'add_units', count: 9 } }],
    ['missing candidateId', { id: 'e1', expectedRevision: 1, cmd: { kind: 'set_controller', controllerId: 'c1' } }],
    ['unknown key', { id: 'e1', expectedRevision: null, cmd: { kind: 'add_units', count: 1 }, extra: 1 }],
  ])('rejects %s', (_label, sample) => {
    expect(EnvelopeSchema.safeParse(sample).success).toBe(false);
  });
});

describe('ControllerSchema', () => {
  it('accepts a policy controller and a code controller', () => {
    const policyController = { kind: 'policy', policy: validPolicy };
    expect(ControllerSchema.safeParse(policyController).success).toBe(true);
    const codeController = { kind: 'code', code: 'function decide(obs) { return {}; }' };
    expect(ControllerSchema.safeParse(codeController).success).toBe(true);
  });

  it.each([
    ['unknown kind', { kind: 'script', code: 'x' }],
    ['policy missing policy', { kind: 'policy' }],
    ['invalid policy', { kind: 'policy', policy: { ...validPolicy, v: 2 } }],
    ['code not a string', { kind: 'code', code: 42 }],
    ['unknown key', { kind: 'code', code: 'x', extra: true }],
  ])('rejects %s', (_label, sample) => {
    expect(ControllerSchema.safeParse(sample).success).toBe(false);
  });
});

describe('ProposalSchema', () => {
  it('accepts a valid proposal', () => {
    const sample = {
      code: 'function decide(obs) { return {}; }',
      diagnosis: 'copper lane starved',
      expect: 'exports rise',
    };
    const result = ProposalSchema.safeParse(sample);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(sample);
  });

  it.each([
    ['diagnosis too long', { code: 'x', diagnosis: 'd'.repeat(201), expect: 'e' }],
    ['expect too long', { code: 'x', diagnosis: 'd', expect: 'e'.repeat(121) }],
    ['missing code', { diagnosis: 'd', expect: 'e' }],
    ['code not a string', { code: 1, diagnosis: 'd', expect: 'e' }],
    ['unknown key', { code: 'x', diagnosis: 'd', expect: 'e', extra: true }],
  ])('rejects %s', (_label, sample) => {
    expect(ProposalSchema.safeParse(sample).success).toBe(false);
  });
});
