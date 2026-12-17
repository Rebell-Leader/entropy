import { readFileSync } from 'node:fs';
import type { Briefing, Proposal, ProposeResult, Provider } from '../../src/contracts';

const CONTROLLER_DIR = new URL('./controllers/', import.meta.url);

export interface FixtureProviderOptions {
  delayMs?: number;
  fixtures?: string[];
}

/**
 * Fixture provider: serves the bundled controller fixtures after a
 * configurable delay (docs/03 §5, docs/08 §6). Under a bridge closure it
 * offers `congestion.js` first so the hand-written recovery baseline wins
 * against the default incumbent.
 */
export class FixtureProvider implements Provider {
  readonly id = 'fixture';
  private readonly delayMs: number;
  private readonly fixtures: string[];

  constructor(options: FixtureProviderOptions = {}) {
    this.delayMs = Math.max(0, Math.floor(options.delayMs ?? 0));
    this.fixtures = options.fixtures ?? ['default', 'congestion', 'backup_guard'];
  }

  async propose(briefing: Briefing, n: number, signal: AbortSignal): Promise<ProposeResult> {
    await delay(this.delayMs, signal);
    const closed = briefing.activeEffects.some((effect) => effect.kind === 'close_crossing');
    const order = closed
      ? [
          ...this.fixtures.filter((name) => name === 'congestion'),
          ...this.fixtures.filter((name) => name !== 'congestion'),
        ]
      : this.fixtures;
    const proposals: Proposal[] = [];
    const count = Math.max(0, Math.min(n, order.length));
    for (let i = 0; i < count; i++) {
      proposals.push(loadProposal(order[i]!));
    }
    return {
      proposals,
      provider: this.id,
      model: 'fixture',
      ttftMs: this.delayMs,
      latencyMs: this.delayMs,
      usage: { prompt: 0, cached: 0, completion: 0 },
    };
  }
}

function loadProposal(name: string): Proposal {
  const code = readFileSync(new URL(`${name}.js`, CONTROLLER_DIR), 'utf8');
  const diagnosis = matchHeader(code, 'DIAGNOSIS') ?? `fixture ${name}`;
  const expect = matchHeader(code, 'EXPECT') ?? `fixture ${name} output`;
  return {
    code,
    diagnosis: diagnosis.slice(0, 200),
    expect: expect.slice(0, 120),
  };
}

function matchHeader(source: string, key: string): string | null {
  const pattern = new RegExp(`^//\\s*${key}:\\s*(.*)$`, 'm');
  const match = source.match(pattern);
  return match === null ? null : match[1]!.trim();
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new Error('aborted'));
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      cleanup();
      reject(new Error('aborted'));
    };
    const cleanup = (): void => {
      signal.removeEventListener('abort', onAbort);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
