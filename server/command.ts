import { z } from 'zod';
import type { PlayerCommand } from '../src/contracts';
import { PlayerCommandSchema } from '../src/contracts';
import { splitRiverScenario } from '../src/contracts/scenario-data';

export const MAX_COMMAND_TEXT = 500;
export const MAX_TOKENS = 1200;
const ENDPOINT = 'https://api.fireworks.ai/inference/v1/chat/completions';

const SelectedEntitySchema = z.strictObject({
  kind: z.enum(['crossing', 'machine']),
  id: z.string().min(1).max(80),
});

const ValidTargetsSchema = z.strictObject({
  crossings: z.array(z.string().min(1).max(80)).max(32),
  machines: z.array(z.string().min(1).max(80)).max(32),
});

export const CommandRequestSchema = z.strictObject({
  text: z.string().trim().min(1).max(MAX_COMMAND_TEXT),
  selectedEntity: SelectedEntitySchema.nullable(),
  validTargets: ValidTargetsSchema,
});

export type CommandRequest = z.infer<typeof CommandRequestSchema>;

const CommandModelResponseSchema = z.union([
  z.strictObject({ command: PlayerCommandSchema }),
  z.strictObject({
    clarify: z.string().min(1).max(300),
    options: z.array(PlayerCommandSchema).min(1).max(4),
  }),
]);

export type CommandResponse =
  | { command: PlayerCommand }
  | { clarify: string; options: PlayerCommand[] };

export interface LiveCommandResult {
  response: CommandResponse;
  usage: { prompt: number; completion: number };
  attempts: number;
}

const CROSSING_ALIASES: Record<string, string> = {
  central: 'bridge_central',
  'central bridge': 'bridge_central',
  bridge_central: 'bridge_central',
  south: 'bridge_south',
  'south bridge': 'bridge_south',
  bridge_south: 'bridge_south',
};

const MACHINE_ALIASES: Record<string, string> = {
  'iron mine': 'mine_iron',
  mine_iron: 'mine_iron',
  smelter: 'smelter',
  'copper mine': 'mine_copper',
  mine_copper: 'mine_copper',
  refinery: 'refinery',
  'parts mill': 'mill',
  mill: 'mill',
  assembly: 'assembly',
  'export dock': 'dock',
  dock: 'dock',
  'backup mine': 'mine_backup',
  mine_backup: 'mine_backup',
};

function isAllowedCommand(command: PlayerCommand, request: CommandRequest): boolean {
  if (!PlayerCommandSchema.safeParse(command).success) return false;
  if (command.kind === 'close_crossing') {
    return request.validTargets.crossings.includes(command.target);
  }
  if (command.kind === 'slow_machine') {
    return request.validTargets.machines.includes(command.target);
  }
  return true;
}

export function clarifyOptions(request: CommandRequest): PlayerCommand[] {
  const crossings = request.validTargets.crossings;
  const machines = request.validTargets.machines;
  const selected = request.selectedEntity ?? null;
  const options: PlayerCommand[] = [];
  if (selected !== null && selected.kind === 'crossing' && crossings.includes(selected.id)) {
    options.push(
      { kind: 'close_crossing', target: selected.id, durationTicks: 600 },
      { kind: 'close_crossing', target: selected.id, durationTicks: 1800 },
      { kind: 'add_units', count: 2 },
    );
  } else if (selected !== null && selected.kind === 'machine' && machines.includes(selected.id)) {
    options.push(
      { kind: 'slow_machine', target: selected.id, factor: 2, durationTicks: 300 },
      { kind: 'slow_machine', target: selected.id, factor: 4, durationTicks: 300 },
      { kind: 'add_units', count: 2 },
    );
  } else {
    if (crossings.length > 0) {
      options.push({ kind: 'close_crossing', target: crossings[0]!, durationTicks: 600 });
    }
    if (machines.length > 0) {
      options.push({ kind: 'slow_machine', target: machines[0]!, factor: 2, durationTicks: 300 });
    }
    options.push({ kind: 'slow_loaded_units', factor: 2, durationTicks: 600 });
    options.push({ kind: 'add_units', count: 2 });
  }
  return options.filter((command) => isAllowedCommand(command, request)).slice(0, 4);
}

function clarifyResponse(request: CommandRequest, message: string): CommandResponse {
  return {
    clarify: message,
    options: clarifyOptions(request),
  };
}

function parseDurationTicks(lower: string, defaultTicks: number): number {
  const seconds = lower.match(/(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/);
  if (seconds !== null) return Math.round(Number.parseFloat(seconds[1]!) * 10);
  const minutes = lower.match(/(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)\b/);
  if (minutes !== null) return Math.round(Number.parseFloat(minutes[1]!) * 60 * 10);
  if (/\bhalf\s+(?:a\s+)?minute\b/.test(lower)) return 300;
  if (/\b(?:a|one)\s+minute\b/.test(lower)) return 600;
  if (/\b(?:two|2)\s+minutes?\b/.test(lower)) return 1200;
  if (/\b(?:three|3)\s+minutes?\b/.test(lower)) return 1800;
  if (/\b(?:a|one)\s+second\b/.test(lower)) return 10;
  return defaultTicks;
}

function parseFactor(lower: string): number | null {
  if (/\bhalf\s+as\s+fast\b|\bhalf\s+speed\b|\bhalf[- ]speed\b|\bslow\b.*\bby\s+half\b/.test(lower)) {
    return 2;
  }
  if (/\b(?:one\s+)?third\s+as\s+fast\b|\bthird\s+speed\b/.test(lower)) return 3;
  if (/\bquarter\s+as\s+fast\b|\bquarter\s+speed\b|\bfourth\s+as\s+fast\b/.test(lower)) return 4;
  if (/\btwice\s+as\s+slow\b/.test(lower)) return 2;
  const match = lower.match(/\b(?:factor|x)\s*([234])\b|\b([234])\s*x\b/);
  if (match !== null) return Number.parseInt(match[1] ?? match[2] ?? '', 10);
  return null;
}

function parseCount(lower: string): number {
  const digits = lower.match(/\b([1-6])\b/);
  if (digits !== null) return Number.parseInt(digits[1]!, 10);
  if (/\b(?:a|one)\b/.test(lower)) return 1;
  if (/\b(?:two|pair)\b/.test(lower)) return 2;
  if (/\bthree\b/.test(lower)) return 3;
  if (/\bfour\b/.test(lower)) return 4;
  if (/\bfive\b/.test(lower)) return 5;
  if (/\bsix\b/.test(lower)) return 6;
  return 2;
}

function parsePercent(lower: string): number {
  const match = lower.match(/(\d+(?:\.\d+)?)\s*(?:%|percent\b|per\s+cent\b)/);
  if (match !== null) return Math.round(Number.parseFloat(match[1]!));
  if (/\bhalf\b/.test(lower)) return 50;
  if (/\bquarter\b/.test(lower)) return 25;
  if (/\b(?:full|all)\b/.test(lower)) return 100;
  return 50;
}

function resolveCrossingTarget(lower: string, request: CommandRequest): string | null {
  const crossings = request.validTargets.crossings;
  for (const [alias, id] of Object.entries(CROSSING_ALIASES)) {
    if (crossings.includes(id) && new RegExp(`\\b${alias.replace(/_/g, '[ _]')}\\b`).test(lower)) {
      return id;
    }
  }
  for (const id of crossings) {
    if (lower.includes(id.toLowerCase())) return id;
  }
  if (/\b(east|west|north)\b/.test(lower)) return null;
  const selected = request.selectedEntity;
  if (selected !== undefined && selected !== null && selected.kind === 'crossing') {
    if (crossings.includes(selected.id)) return selected.id;
  }
  if (crossings.length === 1 && /\bbridge\b|\bcrossing\b/.test(lower)) return crossings[0]!;
  return null;
}

function resolveMachineTarget(lower: string, request: CommandRequest): string | null {
  const machines = request.validTargets.machines;
  for (const [alias, id] of Object.entries(MACHINE_ALIASES)) {
    if (machines.includes(id) && new RegExp(`\\b${alias.replace(/_/g, '[ _]')}\\b`).test(lower)) {
      return id;
    }
  }
  for (const id of machines) {
    if (lower.includes(id.toLowerCase())) return id;
  }
  const selected = request.selectedEntity;
  if (selected !== undefined && selected !== null && selected.kind === 'machine') {
    if (machines.includes(selected.id)) return selected.id;
  }
  return null;
}

export function parseFixtureCommand(request: CommandRequest): CommandResponse {
  const lower = request.text.toLowerCase().replace(/\s+/g, ' ').trim();

  if (/\b(close|shut)\b/.test(lower)) {
    const target = resolveCrossingTarget(lower, request);
    if (target === null) return clarifyResponse(request, 'Which crossing should I close?');
    const durationTicks = parseDurationTicks(lower, 600);
    const command: PlayerCommand = { kind: 'close_crossing', target, durationTicks };
    if (!isAllowedCommand(command, request)) {
      return clarifyResponse(request, 'That closure is outside the allowed range.');
    }
    return { command };
  }

  const mentionsLoaded =
    /\bloaded\b/.test(lower) &&
    /\b(robot|robots|hauler|haulers|unit|units|truck|trucks|vehicle|vehicles)\b/.test(lower);
  const mentionsSpeed =
    /\b(slow|fast|speed|half|quarter|third|factor|x\s*[234]|[234]\s*x)\b/.test(lower);
  if (mentionsLoaded && mentionsSpeed) {
    const factor = parseFactor(lower) ?? 2;
    const durationTicks = parseDurationTicks(lower, 600);
    const command: PlayerCommand = { kind: 'slow_loaded_units', factor, durationTicks };
    if (!isAllowedCommand(command, request)) {
      return clarifyResponse(request, 'That speed change is outside the allowed range.');
    }
    return { command };
  }

  if (/\b(slow|slowdown|slow down)\b/.test(lower) || parseFactor(lower) !== null) {
    const target = resolveMachineTarget(lower, request);
    if (target !== null) {
      const factor = parseFactor(lower) ?? 2;
      const durationTicks = parseDurationTicks(lower, 300);
      const command: PlayerCommand = { kind: 'slow_machine', target, factor, durationTicks };
      if (!isAllowedCommand(command, request)) {
        return clarifyResponse(request, 'That machine slowdown is outside the allowed range.');
      }
      return { command };
    }
  }

  if (
    /\b(cut|reduce|drop|blackout|outage)\b/.test(lower) &&
    /\b(power|electric|electricity|firm|solar|grid)\b/.test(lower)
  ) {
    const source = /\bsolar\b/.test(lower) ? 'solar' : 'firm';
    const pct = parsePercent(lower);
    const durationTicks = parseDurationTicks(lower, 600);
    const command: PlayerCommand = { kind: 'cut_power', source, pct, durationTicks };
    if (!isAllowedCommand(command, request)) {
      return clarifyResponse(request, 'That power cut is outside the allowed range.');
    }
    return { command };
  }

  if (
    /\b(add|send|deploy|extra)\b/.test(lower) &&
    /\b(hauler|haulers|robot|robots|unit|units|truck|trucks|vehicle|vehicles)\b/.test(lower)
  ) {
    const count = parseCount(lower);
    const command: PlayerCommand = { kind: 'add_units', count };
    if (!isAllowedCommand(command, request)) {
      return clarifyResponse(request, 'That number of haulers is outside the allowed range.');
    }
    return { command };
  }

  return clarifyResponse(
    request,
    'I could not map that to a valid command. Pick one of these:',
  );
}

function buildCommandPrompt(request: CommandRequest, previousError: string | null): {
  system: string;
  user: string;
} {
  const scenario = splitRiverScenario;
  const system = [
    'You translate a player text command into one ENTROPY factory command.',
    'Return only a bare JSON object, no markdown or prose.',
    'If the text is ambiguous or nonsense, return {"clarify":"short question","options":[valid commands]} with 1-4 options.',
    'Otherwise return {"command":<command>} with exactly one of these shapes:',
    '{"kind":"close_crossing","target":"<crossing id>","durationTicks":100..1800}',
    '{"kind":"cut_power","source":"solar"|"firm","pct":10..100,"durationTicks":>=1}',
    '{"kind":"slow_machine","target":"<machine id>","factor":2..4,"durationTicks":>=1}',
    '{"kind":"slow_loaded_units","factor":2..4,"durationTicks":>=1}',
    '{"kind":"add_units","count":1..6}',
    `10 ticks = 1 second. Scenario: ${scenario.id}.`,
    `Valid crossings: ${request.validTargets.crossings.join(', ') || '(none)'}.`,
    `Valid machines: ${request.validTargets.machines.join(', ') || '(none)'}.`,
  ].join('\n');
  const user = [
    `Player text: ${JSON.stringify(request.text)}`,
    `Selected entity: ${JSON.stringify(request.selectedEntity ?? null)}`,
    `Valid targets: ${JSON.stringify(request.validTargets)}`,
    previousError === null ? '' : `Previous answer was rejected: ${previousError}`,
  ]
    .filter((line) => line.length > 0)
    .join('\n');
  return { system, user };
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fence !== null ? fence[1]!.trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

function validateModelResponse(raw: unknown, request: CommandRequest): CommandResponse | string {
  if (raw !== null && typeof raw === 'object' && 'kind' in raw) {
    const parsed = PlayerCommandSchema.safeParse(raw);
    if (parsed.success && isAllowedCommand(parsed.data, request)) {
      return { command: parsed.data };
    }
    return 'command is invalid or uses an unknown target';
  }
  const parsed = CommandModelResponseSchema.safeParse(raw);
  if (!parsed.success) return 'response does not match the command schema';
  if ('command' in parsed.data) {
    if (!isAllowedCommand(parsed.data.command, request)) {
      return 'command uses an unknown target';
    }
    return { command: parsed.data.command };
  }
  const options = parsed.data.options.filter((option) => isAllowedCommand(option, request));
  if (options.length === 0) return 'clarify options are invalid';
  return { clarify: parsed.data.clarify, options };
}

export async function callLiveCommand(
  env: { FIREWORKS_API_KEY?: string; MODEL_RUNTIME?: string; REASONING_EFFORT?: string },
  request: CommandRequest,
  signal: AbortSignal,
): Promise<LiveCommandResult> {
  const key = (env.FIREWORKS_API_KEY ?? '').trim();
  if (key.length === 0) throw new Error('FIREWORKS_API_KEY is not set');
  const model = (env.MODEL_RUNTIME ?? 'auto').trim() || 'auto';
  const reasoningEffort = (env.REASONING_EFFORT ?? 'none').trim();
  const usage = { prompt: 0, completion: 0 };
  let previousError: string | null = null;
  let attempts = 0;

  for (let attempt = 1; attempt <= 2; attempt++) {
    attempts = attempt;
    const { system, user } = buildCommandPrompt(request, previousError);
    const body: Record<string, unknown> = {
      model,
      stream: false,
      temperature: 0,
      max_tokens: MAX_TOKENS,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    };
    if (reasoningEffort.length > 0) body.reasoning_effort = reasoningEffort;
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        signal,
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        previousError = `model status ${response.status}`;
        continue;
      }
      const json = (await response.json()) as {
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      usage.prompt += json.usage?.prompt_tokens ?? 0;
      usage.completion += json.usage?.completion_tokens ?? 0;
      const content = json.choices?.[0]?.message?.content ?? '';
      const raw = extractJsonObject(content);
      if (raw === null) {
        previousError = 'response was not valid JSON';
        continue;
      }
      const validated = validateModelResponse(raw, request);
      if (typeof validated === 'string') {
        previousError = validated;
        continue;
      }
      return { response: validated, usage, attempts };
    } catch (error) {
      previousError = error instanceof Error ? error.message : String(error);
    }
  }
  return {
    response: clarifyResponse(
      request,
      'I could not parse a valid command. Pick one of these:',
    ),
    usage,
    attempts,
  };
}
