import type { WorldState } from '../contracts';

/**
 * `hash(state)` per docs/03 §2: FNV-1a 32-bit over the stringified state,
 * logged at every checkpoint. The stringification is canonical — object keys
 * sorted — so the hash never depends on key insertion order (AGENTS rule).
 */
export function hash(state: WorldState): string {
  return fnv1a32(canonicalJson(state)).toString(16).padStart(8, '0');
}

function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const body = Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',');
    return `{${body}}`;
  }
  return JSON.stringify(value);
}

function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
