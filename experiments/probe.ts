import { existsSync } from 'node:fs';

const ENDPOINT = 'https://api.fireworks.ai/inference/v1/chat/completions';
const MODEL = 'auto';
const CODE_PROMPT =
  'Write a plain JavaScript function named makeCounter that returns a 60-line implementation with comments. Return only the code.';

interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

interface ChatResponse {
  model?: string;
  usage?: Usage;
  error?: { message?: string };
}

interface ChatChunk {
  model?: string;
  choices?: { delta?: { content?: string; reasoning_content?: string } }[];
  usage?: Usage;
  error?: { message?: string };
}

interface ProbeRow {
  label: string;
  status: number;
  model: string;
  ttftMs: number | null;
  latencyMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  tokensPerSecond: number | null;
  error: string | null;
}

function loadKey(): string {
  if (existsSync('.env') && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile('.env');
  }
  const key = (process.env.FIREWORKS_API_KEY ?? '').trim();
  if (key.length === 0) throw new Error('FIREWORKS_API_KEY is not set');
  return key;
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as ChatResponse;
    if (body.error?.message) return body.error.message;
  } catch {
    // Fall through to the status text.
  }
  return response.statusText || `HTTP ${response.status}`;
}

async function probeSimple(key: string): Promise<ProbeRow> {
  const started = performance.now();
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: 'user', content: 'Say pong in one word.' }],
    }),
  });
  const latencyMs = performance.now() - started;
  if (!response.ok) {
    return {
      label: 'B2 simple',
      status: response.status,
      model: '-',
      ttftMs: null,
      latencyMs,
      promptTokens: null,
      completionTokens: null,
      tokensPerSecond: null,
      error: await errorMessage(response),
    };
  }
  const body = (await response.json()) as ChatResponse;
  const promptTokens = body.usage?.prompt_tokens ?? null;
  const completionTokens = body.usage?.completion_tokens ?? null;
  const tokensPerSecond =
    completionTokens !== null && latencyMs > 0
      ? completionTokens / (latencyMs / 1000)
      : null;
  return {
    label: 'B2 simple',
    status: response.status,
    model: body.model && body.model !== MODEL ? body.model : 'auto',
    ttftMs: null,
    latencyMs,
    promptTokens,
    completionTokens,
    tokensPerSecond,
    error: null,
  };
}

async function probeStream(key: string, label: string): Promise<ProbeRow> {
  const started = performance.now();
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: 4000,
      messages: [{ role: 'user', content: CODE_PROMPT }],
    }),
  });
  if (!response.ok) {
    return {
      label,
      status: response.status,
      model: '-',
      ttftMs: null,
      latencyMs: performance.now() - started,
      promptTokens: null,
      completionTokens: null,
      tokensPerSecond: null,
      error: await errorMessage(response),
    };
  }

  let model = 'auto';
  let ttftMs: number | null = null;
  const usageBox: { value: Usage | null } = { value: null };
  let content = '';
  let streamError: string | null = null;
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  if (reader === undefined) {
    return {
      label,
      status: response.status,
      model: '-',
      ttftMs: null,
      latencyMs: performance.now() - started,
      promptTokens: null,
      completionTokens: null,
      tokensPerSecond: null,
      error: 'response has no body',
    };
  }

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
    if (chunk.error?.message) {
      streamError = chunk.error.message;
      return;
    }
    if (chunk.model && chunk.model !== MODEL) model = chunk.model;
    const delta = chunk.choices?.[0]?.delta;
    const text = typeof delta?.content === 'string' ? delta.content : '';
    const reasoning =
      typeof delta?.reasoning_content === 'string' ? delta.reasoning_content : '';
    if (ttftMs === null && (text.length > 0 || reasoning.length > 0)) {
      ttftMs = performance.now() - started;
    }
    if (text.length > 0) content += text;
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
  const promptTokens = usage?.prompt_tokens ?? null;
  const completionTokens = usage?.completion_tokens ?? null;
  const decodeMs = latencyMs - (ttftMs ?? 0);
  const tokensPerSecond =
    completionTokens !== null && decodeMs > 0
      ? completionTokens / (decodeMs / 1000)
      : completionTokens !== null && latencyMs > 0
        ? completionTokens / (latencyMs / 1000)
        : null;

  return {
    label,
    status: response.status,
    model,
    ttftMs,
    latencyMs,
    promptTokens,
    completionTokens,
    tokensPerSecond,
    error: streamError ?? (content.length === 0 ? 'no content' : null),
  };
}

function formatNumber(value: number | null, digits: number): string {
  return value === null ? '-' : value.toFixed(digits);
}

function printRows(rows: ProbeRow[]): void {
  console.log(
    'task             status model ttft_ms latency_ms prompt_tok out_tok tok_per_s note',
  );
  console.log('-'.repeat(92));
  for (const row of rows) {
    console.log(
      [
        row.label.padEnd(16),
        String(row.status).padStart(6),
        row.model.padEnd(5),
        formatNumber(row.ttftMs, 0).padStart(7),
        formatNumber(row.latencyMs, 0).padStart(10),
        row.promptTokens === null ? '-' : String(row.promptTokens),
        row.completionTokens === null ? '-' : String(row.completionTokens),
        formatNumber(row.tokensPerSecond, 1).padStart(9),
        row.error === null ? '' : ` ${row.error}`,
      ].join(' '),
    );
  }
}

async function main(): Promise<void> {
  const key = loadKey();
  console.log('probe: Fireworks Nexus Auto runtime (key loaded, never printed)');
  const simple = await probeSimple(key);
  const stream = await probeStream(key, 'B3 stream 60-line');
  const parallel = await Promise.all([
    probeStream(key, 'B4 parallel #1'),
    probeStream(key, 'B4 parallel #2'),
    probeStream(key, 'B4 parallel #3'),
  ]);
  const rows = [simple, stream, ...parallel];
  printRows(rows);
  const maxLatency = Math.max(...parallel.map((row) => row.latencyMs));
  const throttled = parallel.filter((row) => row.status === 429).length;
  console.log(
    `B4 summary: max_latency_ms=${maxLatency.toFixed(0)} throttled_429=${throttled}`,
  );
}

await main();
