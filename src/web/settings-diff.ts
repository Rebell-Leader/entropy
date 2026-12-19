import type { Scenario, Settings } from '../contracts';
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


function laneWeight(settings: Settings, lane: string): number {
  return laneSetting(settings, lane)?.weight ?? 0;
}

function laneTotalWeight(settings: Settings): number {
  let total = 0;
  for (let i = 0; i < settings.lanes.length; i++) total += settings.lanes[i]!.weight;
  return total;
}

/** Plain-language phrases for a live controller change, in priority order (max 3). */
export function describeSettingsChange(
  before: Settings,
  after: Settings,
  scenario: Scenario,
): string[] {
  const phrases: string[] = [];
  const add = (phrase: string): void => {
    if (phrases.length < 3) phrases.push(phrase);
  };

  if (before.backup.enabled !== after.backup.enabled) {
    add(after.backup.enabled ? 'switched the backup mine on' : 'switched the backup mine off');
  }

  for (let i = 0; i < scenario.crossings.length; i++) {
    const id = scenario.crossings[i]!.id;
    if (before.avoid.indexOf(id) < 0 && after.avoid.indexOf(id) >= 0) {
      add(`trucks now avoid the ${crossingDisplayName(id)}`);
    }
  }
  for (let i = 0; i < scenario.crossings.length; i++) {
    const id = scenario.crossings[i]!.id;
    if (before.avoid.indexOf(id) >= 0 && after.avoid.indexOf(id) < 0) {
      add(`trucks use the ${crossingDisplayName(id)} again`);
    }
  }

  if (before.routing !== after.routing) {
    add(
      after.routing === 'least_congested'
        ? 'trucks take the least crowded route'
        : 'trucks take the shortest route',
    );
  }

  const beforeTotal = laneTotalWeight(before);
  const afterTotal = laneTotalWeight(after);
  let increaseLane: string | null = null;
  let increaseDelta = 0;
  let decreaseLane: string | null = null;
  let decreaseDelta = 0;
  for (let i = 0; i < scenario.lanes.length; i++) {
    const lane = scenario.lanes[i]!;
    const beforeShare =
      beforeTotal > 0 ? (laneWeight(before, lane.id) * 100) / beforeTotal : 0;
    const afterShare =
      afterTotal > 0 ? (laneWeight(after, lane.id) * 100) / afterTotal : 0;
    const delta = afterShare - beforeShare;
    if (delta > increaseDelta) {
      increaseDelta = delta;
      increaseLane = lane.id;
    }
    if (delta < decreaseDelta) {
      decreaseDelta = delta;
      decreaseLane = lane.id;
    }
  }
  if (increaseLane !== null && increaseDelta >= 5 - 1e-9) {
    const lane = scenario.lanes.find((entry) => entry.id === increaseLane);
    if (lane !== undefined) {
      add(`more trucks on ${machineDisplayName(lane.from)} → ${machineDisplayName(lane.to)}`);
    }
  }
  if (decreaseLane !== null && -decreaseDelta >= 5 - 1e-9) {
    const lane = scenario.lanes.find((entry) => entry.id === decreaseLane);
    if (lane !== undefined) {
      add(`fewer trucks on ${machineDisplayName(lane.from)} → ${machineDisplayName(lane.to)}`);
    }
  }

  const beforeFirst = before.powerOrder[0];
  const afterFirst = after.powerOrder[0];
  if (afterFirst !== undefined && afterFirst !== beforeFirst) {
    add(`${machineDisplayName(afterFirst)} gets power first`);
  }

  if (phrases.length === 0) {
    return ['same settings right now; the new code reacts differently later'];
  }
  return phrases;
}
