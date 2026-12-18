import type { PlayerCommand, Scenario } from '../contracts';
import { PlayerCommandSchema } from '../contracts';
import type { SelectedEntity } from './interventions';

export type CommandApiResponse =
  | { command: PlayerCommand }
  | { clarify: string; options: PlayerCommand[] };

function parseCommand(value: unknown): PlayerCommand {
  const parsed = PlayerCommandSchema.safeParse(value);
  if (!parsed.success) throw new Error('invalid command response');
  return parsed.data;
}

function parseCommandResponse(value: unknown): CommandApiResponse {
  if (value === null || typeof value !== 'object') {
    throw new Error('invalid command response');
  }
  const record = value as Record<string, unknown>;
  if ('command' in record) {
    return { command: parseCommand(record.command) };
  }
  if (
    typeof record.clarify === 'string' &&
    Array.isArray(record.options) &&
    record.options.length > 0
  ) {
    const options: PlayerCommand[] = [];
    for (let i = 0; i < record.options.length; i++) {
      options.push(parseCommand(record.options[i]));
    }
    return { clarify: record.clarify, options };
  }
  throw new Error('invalid command response');
}

export async function requestCommand(
  text: string,
  selectedEntity: SelectedEntity | null,
  scenario: Scenario,
): Promise<CommandApiResponse> {
  const response = await fetch('/api/command', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      selectedEntity,
      validTargets: {
        crossings: scenario.crossings.map((crossing) => crossing.id),
        machines: scenario.machines.map((machine) => machine.id),
      },
    }),
  });
  if (!response.ok) throw new Error(`command failed: ${response.status}`);
  const json = (await response.json()) as unknown;
  return parseCommandResponse(json);
}

export async function transcribeAudio(audio: Blob): Promise<string> {
  const response = await fetch('/api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': audio.type || 'audio/webm' },
    body: audio,
  });
  const json = (await response.json().catch(() => ({}))) as {
    text?: unknown;
    error?: unknown;
  };
  if (!response.ok) {
    const reason = typeof json.error === 'string' ? json.error : `status ${response.status}`;
    throw new Error(`transcription failed: ${reason}`);
  }
  if (typeof json.text !== 'string') throw new Error('invalid transcription response');
  return json.text;
}
