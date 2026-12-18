import type { PlayerCommand, Scenario, WorldState } from '../contracts';
import { LocalRolloutHost } from '../hosts/LocalRolloutHost';
import { applyCommand, defaultSettings, fork } from '../sim';
import { entityDisplayName } from './scene-utils';

export const FORECAST_HORIZON = 2400;

export interface SelectedEntity {
  kind: 'crossing' | 'machine';
  id: string;
}

export interface InterventionPreset {
  id: string;
  label: string;
  description: string;
  command: PlayerCommand;
}

export function presetsFor(scenario: Scenario, selected: SelectedEntity): InterventionPreset[] {
  if (selected.kind === 'crossing') {
    const crossing = scenario.crossings.find((candidate) => candidate.id === selected.id);
    const id = crossing?.id ?? selected.id;
    const name = entityDisplayName('crossing', id);
    return [
      {
        id: 'close-600',
        label: `Close ${name} · 60 s`,
        description: 'Close this crossing for 600 ticks and watch the queue and forecast.',
        command: { kind: 'close_crossing', target: id, durationTicks: 600 },
      },
      {
        id: 'close-1800',
        label: `Close ${name} · 3 min`,
        description: 'Long closure: 1,800 ticks.',
        command: { kind: 'close_crossing', target: id, durationTicks: 1800 },
      },
      {
        id: 'add-2',
        label: 'Add 2 haulers',
        description: 'Constructive sibling: add two permanent haulers.',
        command: { kind: 'add_units', count: 2 },
      },
    ];
  }
  const machine = scenario.machines.find((candidate) => candidate.id === selected.id);
  const id = machine?.id ?? selected.id;
  const name = entityDisplayName('machine', id);
  return [
    {
      id: 'slow-2',
      label: `Slow ${name} · x2 · 30 s`,
      description: 'Halve this machine speed for 300 ticks.',
      command: { kind: 'slow_machine', target: id, factor: 2, durationTicks: 300 },
    },
    {
      id: 'slow-4',
      label: `Slow ${name} · x4 · 30 s`,
      description: 'Quarter this machine speed for 300 ticks.',
      command: { kind: 'slow_machine', target: id, factor: 4, durationTicks: 300 },
    },
    {
      id: 'add-2',
      label: 'Add 2 haulers',
      description: 'Constructive sibling: add two permanent haulers.',
      command: { kind: 'add_units', count: 2 },
    },
  ];
}

function durationLabel(ticks: number): string {
  const seconds = ticks / 10;
  if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60} min`;
  return `${seconds} s`;
}

export function describeCommand(command: PlayerCommand): string {
  switch (command.kind) {
    case 'close_crossing':
      return `Close ${entityDisplayName('crossing', command.target)} · ${durationLabel(command.durationTicks)}`;
    case 'cut_power':
      return `Cut ${command.source} power ${command.pct}% · ${durationLabel(command.durationTicks)}`;
    case 'slow_machine':
      return `Slow ${entityDisplayName('machine', command.target)} · x${command.factor} · ${durationLabel(command.durationTicks)}`;
    case 'slow_loaded_units':
      return `Slow loaded haulers · x${command.factor} · ${durationLabel(command.durationTicks)}`;
    case 'add_units':
      return `Add ${command.count} hauler${command.count === 1 ? '' : 's'}`;
  }
}

export function crossingQueueCount(
  scenario: Scenario,
  state: WorldState,
  crossingId: string,
): number {
  const crossing = scenario.crossings.find((candidate) => candidate.id === crossingId);
  if (crossing === undefined) return 0;
  let queue = 0;
  for (const unit of state.units) {
    if (unit.at.kind !== 'node' || unit.job === null || unit.job.path.length === 0) continue;
    if (crossing.edges.indexOf(unit.job.path[0]!) >= 0) queue += 1;
  }
  return queue;
}

export async function forecastExports(
  scenario: Scenario,
  snapshot: WorldState,
  command?: PlayerCommand,
): Promise<number> {
  const state = fork(snapshot);
  if (command !== undefined) {
    state.lastPlayerCommandTick = -1_000_000;
    applyCommand(scenario, state, {
      id: 'web-preview-command',
      expectedRevision: null,
      cmd: command,
    });
  }
  const rolloutHost = new LocalRolloutHost(scenario);
  try {
    const outcome = await rolloutHost.evaluate({
      snapshot: state,
      controller: {
        kind: 'policy',
        policy: {
          v: 1,
          name: 'default',
          base: defaultSettings(scenario),
          rules: [],
        },
      },
      horizon: FORECAST_HORIZON,
    });
    if (!outcome.ok) throw new Error(outcome.reason);
    return outcome.summary.exports;
  } finally {
    rolloutHost.dispose();
  }
}
