import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { AUDIO_MODEL, MAX_AUDIO_BYTES } from '../server/transcribe';

async function postAudio(
  app: ReturnType<typeof createApp>,
  body: BodyInit | null,
  contentType: string,
): Promise<Response> {
  return await app.request('/api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body,
  });
}

describe('POST /api/transcribe (WP6 step 3)', () => {
  it('returns voice_unavailable in fixture mode without a key', async () => {
    const app = createApp({ env: {} });
    const response = await postAudio(app, new Uint8Array([1, 2, 3]), 'audio/webm');
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'voice_unavailable' });
  });

  it('validates audio type, empty bodies and size cap', async () => {
    const app = createApp({ env: {} });
    expect((await postAudio(app, 'hello', 'text/plain')).status).toBe(415);
    expect((await postAudio(app, new Uint8Array(), 'audio/wav')).status).toBe(400);
    const huge = new Uint8Array(MAX_AUDIO_BYTES + 1);
    expect((await postAudio(app, huge, 'audio/wav')).status).toBe(413);
  });

  it('calls the Fireworks audio endpoint with the model and returns text', async () => {
    const originalFetch = globalThis.fetch;
    let capturedUrl = '';
    let capturedModel = '';
    let capturedAuth = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get('Authorization') ?? '';
      const form = init?.body as FormData;
      capturedModel = String(form.get('model') ?? '');
      expect(form.get('file')).toBeTruthy();
      return new Response(JSON.stringify({ text: ' close the central bridge for a minute ' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;
    try {
      const app = createApp({
        env: {
          FIREWORKS_API_KEY: 'test-key',
          PROVIDER_DEFAULT: 'live',
          AUDIO_BASE_URL: 'http://audio.test',
        },
      });
      const response = await postAudio(app, new Uint8Array([1, 2, 3]), 'audio/webm;codecs=opus');
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        text: 'close the central bridge for a minute',
      });
      expect(capturedUrl).toBe('http://audio.test/v1/audio/transcriptions');
      expect(capturedModel).toBe(AUDIO_MODEL);
      expect(capturedAuth).toBe('Bearer test-key');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns transcription_failed without leaking the key on upstream failure', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response('upstream down', { status: 503 })) as typeof fetch;
    try {
      const app = createApp({
        env: { FIREWORKS_API_KEY: 'super-secret-test-key', PROVIDER_DEFAULT: 'live' },
      });
      const response = await postAudio(app, new Uint8Array([1, 2, 3]), 'audio/wav');
      expect(response.status).toBe(502);
      const text = await response.text();
      expect(text).toContain('transcription_failed');
      expect(text).not.toContain('super-secret-test-key');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
