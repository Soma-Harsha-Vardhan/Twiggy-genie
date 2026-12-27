import { Router, raw } from "express";
import type { AuthService } from "./auth/service.js";
import { authenticate, checkCsrf, checkOrigin, rateLimit } from "./auth/http.js";
import { HttpError } from "./http/middleware.js";

export type Transcribe = (pcm: Buffer) => Promise<string>;

// Only accept 16 kHz mono signed PCM. Rebuild the header so duration is bounded by length.
export function wave(pcm: Buffer) {
  if (pcm.length < 16000 || pcm.length > 480000 || pcm.length % 2)
    throw new HttpError(400, "VOICE_LENGTH", "Record between half a second and 15 seconds.");
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function voiceProvider(env: NodeJS.ProcessEnv, send = fetch): Transcribe | undefined {
  const key = env.GROQ_API_KEY?.trim();
  if (!key || env.LLM_ENABLED !== "true" || env.VOICE_ENABLED === "false") return;
  return async (pcm) => {
    const body = new FormData();
    body.set("file", new Blob([new Uint8Array(wave(pcm))], { type: "audio/wav" }), "request.wav");
    body.set("model", "whisper-large-v3-turbo");
    body.set("response_format", "json");
    try {
      const response = await send("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: "Bearer " + key },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      });
      if (response.ok) {
        const data = (await response.json()) as { text?: unknown };
        if (typeof data.text === "string" && data.text.trim() && data.text.length <= 400)
          return data.text.trim();
        throw new HttpError(422, "NO_TRANSCRIPT", "Try a shorter, clearer recording.");
      }
      if (response.status === 429)
        throw new HttpError(429, "VOICE_LIMIT", "Voice limit reached. Try keyboard dictation.");
    } catch (error) {
      if (error instanceof HttpError) throw error;
    }
    throw new HttpError(
      503,
      "VOICE_OFFLINE",
      "Transcription unavailable. Use keyboard dictation or try again.",
    );
  };
}

export function voiceRoutes(auth: AuthService, origins: string[], transcribe?: Transcribe) {
  const router = Router();
  router.use(checkOrigin(origins), authenticate(auth), checkCsrf);
  router.get("/", (_req, res) => {
    res.json({ data: { enabled: !!transcribe } });
  });
  let active = 0,
    used = 0,
    reset = 0;
  router.post(
    "/",
    rateLimit(6),
    raw({ type: "application/octet-stream", limit: 480000, inflate: false }),
    async (req, res) => {
      if (!transcribe) throw new HttpError(503, "VOICE_OFFLINE", "Server transcription is disabled.");
      if (!Buffer.isBuffer(req.body) || req.body.length < 16000 || req.body.length % 2)
        throw new HttpError(400, "VOICE_INPUT", "Record at least half a second.");
      if (Date.now() >= reset) {
        reset = Date.now() + 86400000;
        used = 0;
      }
      if (active >= 2 || used >= 100)
        throw new HttpError(429, "VOICE_LIMIT", "Voice limit reached. Use keyboard dictation.");
      active++;
      used++;
      try {
        const text = await transcribe(req.body);
        res.json({ data: { text } });
      } finally {
        active--;
      }
    },
  );
  return router;
}
