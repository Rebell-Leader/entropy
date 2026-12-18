import type { Effect, WorldState } from '../contracts';

export function expiredEffects(previous: WorldState, latest: WorldState): Effect[] {
  const expired: Effect[] = [];
  for (let i = 0; i < previous.effects.length; i++) {
    const effect = previous.effects[i]!;
    let present = false;
    for (let j = 0; j < latest.effects.length; j++) {
      const candidate = latest.effects[j]!;
      if (
        candidate.id === effect.id &&
        candidate.kind === effect.kind &&
        candidate.target === effect.target &&
        candidate.untilTick === effect.untilTick
      ) {
        present = true;
        break;
      }
    }
    if (!present) expired.push(effect);
  }
  return expired;
}

export function effectsExpired(previous: WorldState, latest: WorldState): boolean {
  return expiredEffects(previous, latest).length > 0;
}
