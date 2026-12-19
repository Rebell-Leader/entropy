import { readFileSync } from 'node:fs';
import type { Briefing, Scenario } from '../src/contracts';

export const VARIANT_LINES = [
  'Improve the parent for the current disruption.',
  'Fix the single worst bottleneck in the diagnostics.',
  'Try a different approach from the parent; write an assign function as well.',
] as const;

export type PromptVariant = 1 | 2 | 3;

const CONTROLLER_DIR = new URL('./fixtures/controllers/', import.meta.url);

const BANNED_WORDS = [
  'eval',
  'Function',
  'constructor',
  'prototype',
  '__proto__',
  'import',
  'require',
  'globalThis',
  'self',
  'window',
  'document',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'Worker',
  'postMessage',
  'setTimeout',
  'setInterval',
  'Date',
  'performance',
  'crypto',
  'random',
  'async',
  'await',
  'while',
  'do',
  'new',
  'this',
];

const FACTORY_RULES = [
  'Return one plain JS top-level function decide(obs) { ... }; no imports, classes or other top-level statements.',
  'Pure function of obs: same obs in, same result out; no hidden state.',
  'Called every 10 ticks; returned Settings/partial stays in force until the next call.',
  'Only Settings may be chosen: lanes, powerOrder, backup, routing, avoid.',
  'Throw or invalid result = fault; previous settings stay and controllerFaults increases.',
  'lanes: integer weight 0-10; minUnits >= 0; sum(minUnits) <= fleet.',
  'backup runs iff enabled and batteryPct >= minBatteryPct (0-100); it draws extra power.',
  'powerOrder: earlier machines powered first; missing machines appended in scenario order.',
  'routing: "shortest" or "least_congested"; avoid lists crossing ids to add route cost.',
  'Controller cannot move units, create items, change time or edit state.',
  'Source <= 8000 chars; no backticks/template literals.',
  'Banned words below are rejected as whole words after stripping comments/strings.',
  'Output exactly one ```js block; first two lines are // DIAGNOSIS: ... and // EXPECT: ....',
  'DIAGNOSIS <= 200 chars, EXPECT <= 120 chars; anything outside the first block is ignored.',
  'Keep reasoning brief; return the fenced js block. No block is rejected as no_code.',
  'Optional second top-level function assign(unit, options, obs) picks one eligible lane id or returns null for the built-in rule; called for each idle hauler with frozen arguments.',
];

export function buildSystemPrompt(scenario: Scenario): string {
  const machines = scenario.machines
    .map((machine) => {
      const inputs =
        machine.inputs.length === 0
          ? '-'
          : machine.inputs.map((input) => `${input.qty} ${input.item}`).join(' + ');
      const outputs =
        machine.outputs.length === 0
          ? '-'
          : machine.outputs.map((output) => `${output.qty} ${output.item}`).join(' + ');
      return `| ${machine.id} | ${machine.kind} | ${machine.node} | ${machine.cycleTicks} | ${inputs} -> ${outputs} | ${machine.draw} | ${machine.bufferCap} | ${machine.serviceTicks} | ${machine.startsEnabled ? 'yes' : 'no'} |`;
    })
    .join('\n');

  const lanes = scenario.lanes
    .map((lane) => {
      const from = scenario.machines.find((machine) => machine.id === lane.from);
      const to = scenario.machines.find((machine) => machine.id === lane.to);
      const travel =
        from !== undefined && to !== undefined
          ? String(shortestTravelTicks(scenario, from.node, to.node))
          : '-';
      return `| ${lane.id} | ${lane.item} | ${lane.from} -> ${lane.to} | ${travel} |`;
    })
    .join('\n');

  const crossings = scenario.crossings
    .map(
      (crossing) =>
        `| ${crossing.id} | ${crossing.edges.join(', ')} |`,
    )
    .join('\n');

  const sensors = scenarioSensors(scenario).join(', ');

  const defaultExample = fixtureSource('default.js');
  const congestionExample = fixtureSource('congestion.js');
  const backupExample = fixtureSource('backup_guard.js');
  const dispatchExample = fixtureSource('dispatch_example.js');

  return [
    'You are writing one controller function for the ENTROPY factory simulation. Respond with only the required fenced js block and keep internal reasoning brief.',
    '',
    'Factory rules:',
    ...FACTORY_RULES.map((rule, index) => `${index + 1}. ${rule}`),
    '',
    `Scenario: ${scenario.id} (version ${scenario.version})`,
    `Fleet: ${scenario.fleet.haulers} haulers, cargoCap ${scenario.fleet.cargoCap}, startNode ${scenario.fleet.startNode}`,
    `Power (tenths per tick / tenths): firm ${scenario.power.firm}, solar ${scenario.power.solar}, batteryCap ${scenario.power.batteryCap}`,
    `Day: lengthTicks ${scenario.day.lengthTicks}, lightTicks ${scenario.day.lightTicks} (10 ticks = 1 second)`,
    `Limits: maxRules ${scenario.limits.maxRules}, maxConds ${scenario.limits.maxConds}, cooldownTicks ${scenario.limits.cooldownTicks}`,
    '',
    'Recipe table (per cycle; draw is tenths per tick while running):',
    '| machine | kind | node | cycle | inputs -> outputs | draw | buffer | service | starts |',
    '|---|---|---|---|---|---|---|---|---|',
    machines,
    '',
    'Lane table (travelTicks is the plain shortest route between machine nodes):',
    '| lane | item | from -> to | travelTicks |',
    '|---|---|---|---|',
    lanes,
    '',
    'Crossings:',
    '| crossing | edges |',
    '|---|---|',
    crossings,
    '',
    `Sensors available in obs: ${sensors}`,
    '',
    'Obs type (built by observe; deep-frozen; keys in scenario order):',
    'type Obs = {',
    '  tick: number; isDay: boolean; ticksToDusk: number; ticksToDawn: number;',
    '  batteryPct: number; fleet: number; idleUnits: number;',
    '  crossings: Record<string, { open: boolean; queue: number; reopensIn: number }>;',
    '  machines: Record<string, { status: string; enabled: boolean; in: Record<string, number>; out: Record<string, number> }>;',
    '  lanes: Record<string, { units: number; ready: number; travelTicks: number }>;',
    '  effects: { kind: string; target: string | null; remainingTicks: number }[];',
    '  last: Settings;',
    '};',
    '',
    'Settings type (full; partial objects are allowed and merged over scenario defaults):',
    'type Settings = {',
    '  lanes: { lane: string; weight: number; minUnits: number }[];',
    '  powerOrder: string[];',
    '  backup: { enabled: boolean; minBatteryPct: number };',
    '  routing: "shortest" | "least_congested";',
    '  avoid: string[];',
    '};',
    '',
    'Optional dispatch function (second top-level function):',
    'type AssignUnit = { id: number; node: string };',
    'type AssignOption = { lane: string; qty: number; toSourceTicks: number; tripTicks: number; sourceStock: number; destFree: number; unitsOnLane: number };',
    'function assign(unit, options, obs) { return options.length > 0 ? options[0].lane : null; }',
    'options contains only lanes eligible for this unit right now, in scenario order. Return one option lane id or null to use the built-in rule. Frozen arguments; throw or invalid result counts a controller fault and falls back to the built-in rule.',
    '',
    `Banned words (whole words after stripping comments and strings): ${BANNED_WORDS.join(' ')}`,
    'Backticks/template literals are rejected.',
    '',
    'Required output format: one ```js fenced block. Inside it, the first two lines must be:',
    '// DIAGNOSIS: <at most 200 characters>',
    '// EXPECT: <at most 120 characters>',
    'Then the function decide(obs), and optionally assign(unit, options, obs). Anything outside the first fenced block is ignored; no block is rejected as no_code.',
    '',
    'Example controller: default.js',
    '```js',
    defaultExample,
    '```',
    '',
    'Example controller: congestion.js',
    '```js',
    congestionExample,
    '```',
    '',
    'Example controller: backup_guard.js',
    '```js',
    backupExample,
    '```',
    '',
    'Example controller with assign: dispatch_example.js',
    '```js',
    dispatchExample,
    '```',
  ].join('\n');
}

export function buildUserPrompt(options: {
  briefing: Briefing;
  parentSource: string | null;
  variant: PromptVariant;
}): string {
  const parent = options.parentSource === null || options.parentSource.trim().length === 0
    ? '(no parent controller yet)'
    : options.parentSource.trim();
  const rejected =
    options.briefing.rejected.length === 0
      ? '(none)'
      : options.briefing.rejected
          .map((entry) => `- ${entry.name}: ${entry.reason}`)
          .join('\n');
  return [
    'Briefing:',
    JSON.stringify(options.briefing),
    '',
    'Parent controller source:',
    '```js',
    parent,
    '```',
    '',
    'Rejected candidates:',
    rejected,
    '',
    VARIANT_LINES[options.variant - 1],
  ].join('\n');
}

function fixtureSource(name: string): string {
  try {
    return readFileSync(new URL(name, CONTROLLER_DIR), 'utf8').trim();
  } catch {
    try {
      return readFileSync(
        new URL(`../server/fixtures/controllers/${name}`, import.meta.url),
        'utf8',
      ).trim();
    } catch {
      return readFileSync(`${process.cwd()}/server/fixtures/controllers/${name}`, 'utf8').trim();
    }
  }
}

function scenarioSensors(scenario: Scenario): string[] {
  const sensors = ['battery_pct', 'is_day', 'idle_units'];
  for (let c = 0; c < scenario.crossings.length; c++) {
    const id = scenario.crossings[c]!.id;
    sensors.push(`open.${id}`, `queue.${id}`);
  }
  for (let m = 0; m < scenario.machines.length; m++) {
    const machine = scenario.machines[m]!;
    for (let i = 0; i < machine.inputs.length; i++) {
      sensors.push(`in.${machine.id}.${machine.inputs[i]!.item}`);
    }
    for (let i = 0; i < machine.outputs.length; i++) {
      sensors.push(`out.${machine.id}.${machine.outputs[i]!.item}`);
    }
  }
  return sensors;
}

function shortestTravelTicks(scenario: Scenario, from: string, to: string): number {
  const nodeIds = scenario.nodes.map((node) => node.id);
  const start = nodeIds.indexOf(from);
  const target = nodeIds.indexOf(to);
  if (start < 0 || target < 0) return -1;
  const dist = nodeIds.map(() => Number.MAX_SAFE_INTEGER);
  const visited = nodeIds.map(() => false);
  dist[start] = 0;
  for (let step = 0; step < nodeIds.length; step++) {
    let current = -1;
    let best = Number.MAX_SAFE_INTEGER;
    for (let i = 0; i < nodeIds.length; i++) {
      if (!visited[i] && dist[i]! < best) {
        best = dist[i]!;
        current = i;
      }
    }
    if (current < 0) break;
    visited[current] = true;
    const nodeId = nodeIds[current]!;
    for (let e = 0; e < scenario.edges.length; e++) {
      const edge = scenario.edges[e]!;
      if (edge.from !== nodeId) continue;
      const next = nodeIds.indexOf(edge.to);
      if (next < 0 || visited[next]) continue;
      const candidate = dist[current]! + edge.lengthTicks;
      if (candidate < dist[next]!) dist[next] = candidate;
    }
  }
  return dist[target] === Number.MAX_SAFE_INTEGER ? -1 : dist[target]!;
}
