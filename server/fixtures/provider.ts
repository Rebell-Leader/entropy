import { readFileSync } from 'node:fs';
import type { Briefing, Proposal, ProposeResult, Provider } from '../../src/contracts';

const PROPOSAL_DIR = new URL('./proposals/', import.meta.url);

export interface FixtureProviderOptions {
  delayMs?: number;
  proposals?: string[];
}

/**
 * Fixture provider: serves bundled proposal controllers after a configurable
 * delay (docs/03 §5, docs/08 §6). Each parallel call receives the next
 * proposal in deterministic order.
 */
export class FixtureProvider implements Provider {
  readonly id = 'fixture';
  private readonly delayMs: number;
  private readonly proposalNames: string[];
  private cursor = 0;

  constructor(options: FixtureProviderOptions = {}) {
    this.delayMs = Math.max(0, Math.floor(options.delayMs ?? 0));
    this.proposalNames = options.proposals ?? ['backup-first', 'south-meter', 'night-power'];
  }

  async propose(briefing: Briefing, n: number, signal: AbortSignal): Promise<ProposeResult> {
    const count = Math.max(0, Math.min(n, this.proposalNames.length));
    const start = this.cursor;
    this.cursor = (this.cursor + Math.max(1, count)) % this.proposalNames.length;
    await delay(this.delayMs, signal);
    const proposals: Proposal[] = [];
    for (let i = 0; i < count; i++) {
      proposals.push(loadProposal(this.proposalNames[(start + i) % this.proposalNames.length]!));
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
  const code = readProposalSource(name);
  const diagnosis = matchHeader(code, 'DIAGNOSIS') ?? `fixture ${name}`;
  const expect = matchHeader(code, 'EXPECT') ?? `fixture ${name} output`;
  return {
    code,
    diagnosis: diagnosis.slice(0, 200),
    expect: expect.slice(0, 120),
  };
}

function readProposalSource(name: string): string {
  const bundled = new URL(`${name}.js`, PROPOSAL_DIR);
  try {
    return readFileSync(bundled, 'utf8');
  } catch {
    try {
      return readFileSync(
        new URL(`../server/fixtures/proposals/${name}.js`, import.meta.url),
        'utf8',
      );
    } catch {
      return readFileSync(`${process.cwd()}/server/fixtures/proposals/${name}.js`, 'utf8');
    }
  }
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
