import type { Briefing, Provider, ProposeResult } from '../contracts';

export interface HttpProviderOptions {
  baseUrl?: string;
  id?: string;
  fetchImpl?: typeof fetch;
}

/** HTTP Provider: forwards Briefing requests to POST /api/propose. */
export class HttpProvider implements Provider {
  readonly id: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private callCount = 0;

  constructor(options: HttpProviderOptions = {}) {
    this.baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
    this.id = options.id ?? 'http';
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async propose(briefing: Briefing, n: number, signal: AbortSignal): Promise<ProposeResult> {
    const variant = ((this.callCount % 3) + 1) as 1 | 2 | 3;
    this.callCount += 1;
    const response = await this.fetchImpl(`${this.baseUrl}/api/propose`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        briefing,
        parentSource: deriveParentSource(briefing),
        variant,
        n,
      }),
    });
    if (!response.ok) {
      throw new Error(`propose failed: ${response.status}`);
    }
    return (await response.json()) as ProposeResult;
  }
}

function deriveParentSource(briefing: Briefing): string | null {
  if (briefing.best?.controller.kind === 'code') return briefing.best.controller.code;
  if (briefing.incumbent.controller.kind === 'code') {
    return briefing.incumbent.controller.code;
  }
  return null;
}
