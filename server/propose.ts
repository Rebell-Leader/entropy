import { z } from 'zod';
import type { Briefing, Proposal, ProposeResult, Scenario } from '../src/contracts';
import { splitRiverScenario } from '../src/contracts/scenario-data';
import { staticCheck } from '../src/contracts/static-check';
import { extractProposal } from './extract';
import { buildSystemPrompt, buildUserPrompt, type PromptVariant } from './prompt';

export const MAX_BODY_BYTES = 16 * 1024;
export const MAX_TOKENS = 8000;
const TEMPERATURE = 0.8;
const ENDPOINT = 'https://api.fireworks.ai/inference/v1/chat/completions';

const ActiveEffectSchema = z.strictObject({
  kind: z.string(),
  target: z.string().nullable(),
  remainingTicks: z.int().min(0),
});

const BriefingRequestSchema = z.strictObject({
  scenarioId: z.string().min(1),
  tick: z.int().min(0),
  horizonTicks: z.int().min(1),
  activeEffects: z.array(ActiveEffectSchema),
  sensors: z.record(z.string(), z.number()),
  referenceExports: z.number(),
  incumbent: z.strictObject({
    controller: z.unknown(),
    rollout: z.unknown(),
  }),
  best: z.union([
    z.strictObject({
      controller: z.unknown(),
      rollout: z.unknown(),
    }),
    z.null(),
  ]),
  rejected: z
    .array(
      z.strictObject({
        name: z.string().max(200),
        reason: z.string().max(200),
      }),
    )
    .max(3),
});

export const ProposeRequestSchema = z.strictObject({
  briefing: BriefingRequestSchema,
  parentSource: z
    .union([
      z
        .string()
        .max(8000)
        .refine((code) => staticCheck(code).ok, { message: 'invalid parentSource' }),
      z.null(),
    ])
    .optional(),
  variant: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  n: z.int().min(1).max(3).optional(),
});

export type ProposeRequest = z.infer<typeof ProposeRequestSchema>;

export interface ProposeResponse extends ProposeResult {
  rejected: { rejected: string }[];
  fallback: 'rate_limit' | 'budget' | null;
}

export function filterProposalsByStaticCheck(result: ProposeResult): {
  result: ProposeResult;
  rejected: { rejected: string }[];
} {
  const proposals: Proposal[] = [];
  const rejected: { rejected: string }[] = [];
  for (const proposal of result.proposals) {
    const check = staticCheck(proposal.code);
    if (check.ok) proposals.push(proposal);
    else rejected.push({ rejected: check.reason });
  }
  return { result: { ...result, proposals }, rejected };
}

interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
}

interface ChatChunk {
  model?: string;
  choices?: { delta?: { content?: string; reasoning_content?: string } }[];
  usage?: Usage;
  error?: { message?: string };
}

export function scenarioFor(id: string): Scenario | null {
  return id === splitRiverScenario.id ? splitRiverScenario : null;
}

export async function callLivePropose(
  env: { FIREWORKS_API_KEY?: string; MODEL_RUNTIME?: string; REASONING_EFFORT?: string },
  request: ProposeRequest,
  signal: AbortSignal,
): Promise<ProposeResult> {
  const key = (env.FIREWORKS_API_KEY ?? '').trim();
  if (key.length === 0) throw new Error('FIREWORKS_API_KEY is not set');
  const briefing = request.briefing as unknown as Briefing;
  const scenario = scenarioFor(briefing.scenarioId);
  if (scenario === null) throw new Error('unknown scenario');
  const system = buildSystemPrompt(scenario);
  const parentSource =
    request.parentSource !== undefined
      ? request.parentSource
      : deriveParentSource(briefing);
  const n = request.n ?? 1;
  const baseVariant = request.variant ?? 1;
  const model = (env.MODEL_RUNTIME ?? 'auto').trim() || 'auto';
  const reasoningEffort = (env.REASONING_EFFORT ?? 'none').trim();

  const calls: Promise<LiveCall>[] = [];
  for (let i = 0; i < n; i++) {
    const variant = (((baseVariant - 1 + i) % 3) + 1) as PromptVariant;
    const user = buildUserPrompt({ briefing, parentSource, variant });
    calls.push(callModelStream(key, model, system, user, reasoningEffort, signal));
  }
  const results = await Promise.all(calls);

  const proposals: Proposal[] = [];
  let servedModel = model;
  let ttftMs = Number.POSITIVE_INFINITY;
  let latencyMs = 0;
  const usage = { prompt: 0, cached: 0, completion: 0 };
  for (const result of results) {
    if (result.model !== '' && result.model !== 'auto') servedModel = result.model;
    if (result.ttftMs < ttftMs) ttftMs = result.ttftMs;
    if (result.latencyMs > latencyMs) latencyMs = result.latencyMs;
    usage.prompt += result.usage.prompt;
    usage.cached += result.usage.cached;
    usage.completion += result.usage.completion;
    const extracted = extractProposal(result.text);
    if (extracted.ok) proposals.push(extracted.proposal);
  }
  return {
    proposals,
    provider: 'live',
    model: servedModel,
    ttftMs: Number.isFinite(ttftMs) ? ttftMs : 0,
    latencyMs,
    usage,
  };
}

function deriveParentSource(briefing: Briefing): string | null {
  if (briefing.best?.controller.kind === 'code') return briefing.best.controller.code;
  if (briefing.incumbent.controller.kind === 'code') {
    return briefing.incumbent.controller.code;
  }
  return null;
}

interface LiveCall {
  text: string;
  model: string;
  ttftMs: number;
  latencyMs: number;
  usage: { prompt: number; cached: number; completion: number };
}

async function callModelStream(
  key: string,
  model: string,
  system: string,
  user: string,
  reasoningEffort: string,
  signal: AbortSignal,
): Promise<LiveCall> {
  const started = performance.now();
  const requestBody: Record<string, unknown> = {
    model,
    stream: true,
    stream_options: { include_usage: true },
    temperature: TEMPERATURE,
    max_tokens: MAX_TOKENS,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };
  if (reasoningEffort.length > 0) requestBody.reasoning_effort = reasoningEffort;
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    signal,
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(requestBody),
  });
  if (!response.ok) throw new Error(`model status ${response.status}`);
  const reader = response.body?.getReader();
  if (reader === undefined) throw new Error('model response has no body');

  let servedModel = model;
  let ttftMs: number | null = null;
  let text = '';
  const usageBox: { value: Usage | null } = { value: null };
  const decoder = new TextDecoder();
  let buffer = '';

  const handleLine = (rawLine: string): void => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (payload === '[DONE]' || payload.length === 0) return;
    let chunk: ChatChunk;
    try {
      chunk = JSON.parse(payload) as ChatChunk;
    } catch {
      return;
    }
    if (chunk.error?.message) throw new Error(chunk.error.message);
    if (chunk.model && chunk.model !== 'auto') servedModel = chunk.model;
    const delta = chunk.choices?.[0]?.delta;
    const content = typeof delta?.content === 'string' ? delta.content : '';
    const reasoning =
      typeof delta?.reasoning_content === 'string' ? delta.reasoning_content : '';
    if (ttftMs === null && (content.length > 0 || reasoning.length > 0)) {
      ttftMs = performance.now() - started;
    }
    if (content.length > 0) text += content;
    if (chunk.usage) usageBox.value = chunk.usage;
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      handleLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
  }
  buffer += decoder.decode();
  if (buffer.length > 0) handleLine(buffer);

  const latencyMs = performance.now() - started;
  const usage = usageBox.value;
  return {
    text,
    model: servedModel,
    ttftMs: ttftMs ?? latencyMs,
    latencyMs,
    usage: {
      prompt: usage?.prompt_tokens ?? 0,
      cached: usage?.prompt_tokens_details?.cached_tokens ?? 0,
      completion: usage?.completion_tokens ?? 0,
    },
  };
}
