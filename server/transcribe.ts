export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
export const AUDIO_MODEL = 'whisper-v3-turbo';
export const DEFAULT_AUDIO_BASE_URL = 'https://audio-turbo.us-virginia-1.direct.fireworks.ai';

export interface TranscribeEnv {
  FIREWORKS_API_KEY?: string;
  AUDIO_BASE_URL?: string;
  AUDIO_MODEL?: string;
}

function baseAudioType(contentType: string): string {
  return (contentType.split(';')[0] ?? '').trim().toLowerCase();
}

export function isSupportedAudioType(contentType: string | null | undefined): boolean {
  if (typeof contentType !== 'string') return false;
  const type = baseAudioType(contentType);
  return (
    type === 'audio/webm' ||
    type === 'audio/wav' ||
    type === 'audio/x-wav' ||
    type === 'audio/wave' ||
    type === 'audio/ogg'
  );
}

function extensionFor(type: string): string {
  if (type === 'audio/webm') return 'webm';
  if (type === 'audio/ogg') return 'ogg';
  return 'wav';
}

export async function callLiveTranscribe(
  env: TranscribeEnv,
  audio: Uint8Array,
  contentType: string,
  signal: AbortSignal,
): Promise<string> {
  const key = (env.FIREWORKS_API_KEY ?? '').trim();
  if (key.length === 0) throw new Error('FIREWORKS_API_KEY is not set');
  const base = (env.AUDIO_BASE_URL ?? DEFAULT_AUDIO_BASE_URL).replace(/\/+$/, '');
  const endpoint = base.endsWith('/v1')
    ? `${base}/audio/transcriptions`
    : `${base}/v1/audio/transcriptions`;
  const type = baseAudioType(contentType);
  const form = new FormData();
  form.append(
    'file',
    new Blob([audio.slice().buffer], { type }),
    `command.${extensionFor(type)}`,
  );
  form.append('model', env.AUDIO_MODEL ?? AUDIO_MODEL);
  const response = await fetch(endpoint, {
    method: 'POST',
    signal,
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  if (!response.ok) throw new Error(`audio status ${response.status}`);
  const json = (await response.json()) as { text?: unknown };
  if (typeof json.text !== 'string') throw new Error('audio response missing text');
  return json.text.trim();
}
