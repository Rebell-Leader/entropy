import { z } from 'zod';

const IdSchema = z.string().min(1);

const LaneSettingSchema = z.strictObject({
  lane: IdSchema,
  weight: z.int().min(0).max(10),
  minUnits: z.int().min(0),
});

const BackupSchema = z.strictObject({
  enabled: z.boolean(),
  minBatteryPct: z.int().min(0).max(100),
});

const RoutingSchema = z.enum(['shortest', 'least_congested']);

export const SettingsSchema = z.strictObject({
  lanes: z.array(LaneSettingSchema),
  powerOrder: z.array(IdSchema),
  backup: BackupSchema,
  routing: RoutingSchema,
  avoid: z.array(IdSchema),
});

export const PartialSettingsSchema = z.strictObject({
  lanes: z.array(LaneSettingSchema).optional(),
  powerOrder: z.array(IdSchema).optional(),
  backup: BackupSchema.optional(),
  routing: RoutingSchema.optional(),
  avoid: z.array(IdSchema).optional(),
});

const CondSchema = z.strictObject({
  sensor: IdSchema,
  op: z.enum(['<', '<=', '>', '>=', '==']),
  value: z.int(),
});

const RuleSchema = z.strictObject({
  note: z.string().max(80),
  when: z.array(CondSchema).min(1).max(3),
  set: PartialSettingsSchema,
});

export const PolicySchema = z.strictObject({
  v: z.literal(1),
  name: z.string().max(40),
  base: SettingsSchema,
  rules: z.array(RuleSchema).max(6),
});

const CloseCrossingCommandSchema = z.strictObject({
  kind: z.literal('close_crossing'),
  target: IdSchema,
  durationTicks: z.int().min(100).max(1800),
});

const CutPowerCommandSchema = z.strictObject({
  kind: z.literal('cut_power'),
  source: z.enum(['solar', 'firm']),
  pct: z.int().min(10).max(100),
  durationTicks: z.int().min(1),
});

const SlowMachineCommandSchema = z.strictObject({
  kind: z.literal('slow_machine'),
  target: IdSchema,
  factor: z.int().min(2).max(4),
  durationTicks: z.int().min(1),
});

const SlowLoadedUnitsCommandSchema = z.strictObject({
  kind: z.literal('slow_loaded_units'),
  factor: z.int().min(2).max(4),
  durationTicks: z.int().min(1),
});

const AddUnitsCommandSchema = z.strictObject({
  kind: z.literal('add_units'),
  count: z.int().min(1).max(6),
});

export const PlayerCommandSchema = z.discriminatedUnion('kind', [
  CloseCrossingCommandSchema,
  CutPowerCommandSchema,
  SlowMachineCommandSchema,
  SlowLoadedUnitsCommandSchema,
  AddUnitsCommandSchema,
]);

const SystemCommandSchema = z.strictObject({
  kind: z.literal('set_controller'),
  controllerId: IdSchema,
  candidateId: IdSchema,
});

export const EnvelopeSchema = z.strictObject({
  id: IdSchema,
  expectedRevision: z.int().min(0).nullable(),
  cmd: z.discriminatedUnion('kind', [
    CloseCrossingCommandSchema,
    CutPowerCommandSchema,
    SlowMachineCommandSchema,
    SlowLoadedUnitsCommandSchema,
    AddUnitsCommandSchema,
    SystemCommandSchema,
  ]),
});

export const ControllerSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('policy'), policy: PolicySchema }),
  z.strictObject({ kind: z.literal('code'), code: z.string() }),
]);

export const ProposalSchema = z.strictObject({
  code: z.string(),
  diagnosis: z.string().max(200),
  expect: z.string().max(120),
});
