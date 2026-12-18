import type { Settings } from '../contracts';
import { crossingDisplayName, machineDisplayName } from './scene-utils';

const LANE_NAMES: Record<string, string> = {
  cu: 'copper lane',
  pl: 'plate lane',
  wi: 'wire lane',
  ge: 'gear lane',
  mo: 'module lane',
  bk: 'backup copper lane',
};

function laneName(lane: string): string {
  return LANE_NAMES[lane] ?? `${lane} lane`;
}

function laneSetting(settings: Settings, lane: string): { weight: number; minUnits: number } | null {
  for (let i = 0; i < settings.lanes.length; i++) {
    if (settings.lanes[i]!.lane === lane) return settings.lanes[i]!;
  }
  return null;
}

function routingWord(routing: Settings['routing']): string {
  return routing === 'least_congested' ? 'least congested' : 'shortest';
}

function powerOrderWords(settings: Settings): string {
  if (settings.powerOrder.length === 0) return 'none';
  return settings.powerOrder.map((machine) => machineDisplayName(machine)).join(', ');
}

function avoidWords(settings: Settings): string {
  if (settings.avoid.length === 0) return 'none';
  return settings.avoid.map((crossing) => crossingDisplayName(crossing)).join(', ');
}

/** Plain-word differences between the settings in force before and after a commit. */
export function settingsChangeLines(before: Settings, after: Settings): string[] {
  const changes: string[] = [];

  if (before.backup.enabled !== after.backup.enabled) {
    changes.push(
      `backup mine ${before.backup.enabled ? 'on' : 'off'} → ${
        after.backup.enabled ? 'on' : 'off'
      }`,
    );
  }

  const laneIds: string[] = [];
  for (let i = 0; i < before.lanes.length; i++) {
    if (laneIds.indexOf(before.lanes[i]!.lane) < 0) laneIds.push(before.lanes[i]!.lane);
  }
  for (let i = 0; i < after.lanes.length; i++) {
    if (laneIds.indexOf(after.lanes[i]!.lane) < 0) laneIds.push(after.lanes[i]!.lane);
  }
  for (const lane of laneIds) {
    const beforeLane = laneSetting(before, lane);
    const afterLane = laneSetting(after, lane);
    if (beforeLane === null || afterLane === null) continue;
    if (beforeLane.weight !== afterLane.weight) {
      changes.push(
        `${laneName(lane)} weight ${beforeLane.weight} → ${afterLane.weight}`,
      );
    }
  }

  if (before.routing !== after.routing) {
    changes.push(`routing ${routingWord(before.routing)} → ${routingWord(after.routing)}`);
  }

  for (const lane of laneIds) {
    const beforeLane = laneSetting(before, lane);
    const afterLane = laneSetting(after, lane);
    if (beforeLane === null || afterLane === null) continue;
    if (beforeLane.minUnits !== afterLane.minUnits) {
      changes.push(
        `${laneName(lane)} haulers ${beforeLane.minUnits} → ${afterLane.minUnits}`,
      );
    }
  }

  if (before.backup.minBatteryPct !== after.backup.minBatteryPct) {
    changes.push(
      `backup battery guard ${before.backup.minBatteryPct}% → ${after.backup.minBatteryPct}%`,
    );
  }

  if (before.powerOrder.join('|') !== after.powerOrder.join('|')) {
    changes.push(`power order ${powerOrderWords(before)} → ${powerOrderWords(after)}`);
  }

  if (before.avoid.join('|') !== after.avoid.join('|')) {
    changes.push(`avoid ${avoidWords(before)} → ${avoidWords(after)}`);
  }

  return changes;
}

/** One line with up to three differences, or null when nothing changed. */
export function settingsChangeSummary(before: Settings, after: Settings): string | null {
  const changes = settingsChangeLines(before, after);
  if (changes.length === 0) return null;
  return changes.slice(0, 3).join(' · ');
}
