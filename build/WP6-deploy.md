# WP6 · Deploy, text commands, voice box

| Step | Do | Acceptance |
|---|---|---|
| 1 | Deploy the single Node process behind HTTPS. Worker scripts served with `Content-Security-Policy: connect-src 'none'` (X11). Spend cap set in env and in the Fireworks account. | Public URL works in a private window with no key on the client |
| 2 | `POST /api/command` per `08` §6: text + selected entity + valid targets → `Command` JSON, Zod-parsed, one retry, else `{clarify, options}`. UI: text box, preview, confirm. | "close the central bridge for a minute" and "make loaded robots half as fast for 90 seconds" give valid previews; nonsense gives choices |
| 3 | Voice, 2-hour box, desktop only: push-to-talk, `POST /api/transcribe` to Whisper v3 turbo (`03` §5), text goes into step 2's path. | Works in Chrome on desktop, or is cut |
