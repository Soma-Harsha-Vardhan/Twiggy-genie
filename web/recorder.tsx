import { Icon } from "./icons.js";
import { useEffect, useRef, useState } from "react";
import { api, transcribe } from "./api.js";

export function Recorder({ write, disabled }: { write: (text: string) => void; disabled: boolean }) {
  const panel = useRef<HTMLDialogElement>(null);
  const dispose = useRef(() => {});
  const run = useRef(0);
  const audio = useRef<Int16Array>(new Int16Array(0));
  const [state, set] = useState<"idle" | "asking" | "recording" | "ready" | "sending">("idle");
  const [level, meter] = useState(0);
  const [seconds, time] = useState(0);
  const [enabled, available] = useState<boolean>();
  const [note, say] = useState("");
  function release() {
    run.current++;
    dispose.current();
    dispose.current = () => {};
  }
  function clear() {
    release();
    audio.current = new Int16Array(0);
    set("idle");
    meter(0);
    time(0);
    say("");
  }
  useEffect(
    () => () => {
      release();
      audio.current = new Int16Array(0);
    },
    [],
  );
  function open() {
    clear();
    panel.current?.showModal();
    available(undefined);
    void api<{ enabled: boolean }>("voice")
      .then((r) => available(r.enabled))
      .catch(() => available(false));
  }
  async function record() {
    clear();
    window.speechSynthesis?.cancel();
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode)
      return say("Use a recent browser over HTTPS, or try keyboard dictation.");
    const id = run.current;
    const buffer = new Int16Array(240000);
    let n = 0,
      peak = 0;
    let context: AudioContext | undefined, stream: MediaStream | undefined, timer: number | undefined;
    dispose.current = () => {
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      void context?.close();
    };
    const finish = () => {
      if (id !== run.current) return;
      release();
      meter(0);
      if (n < 8000 || peak < 60) {
        set("idle");
        say(
          n < 8000
            ? "Try a longer recording."
            : "No input detected. Check the selected mic and its mute switch.",
        );
        return;
      }
      audio.current = buffer.slice(0, n);
      set("ready");
      say("Recorded on this device. Listen before sharing.");
    };
    set("asking");
    say("Allow microphone access in your browser.");
    try {
      context = new AudioContext({ sampleRate: 16000 });
      const resume = context.resume();
      await Promise.all([resume, context.audioWorklet.addModule("/genie-capture.js")]);
      if (run.current !== id) return;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true },
      });
      if (run.current !== id) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const node = new AudioWorkletNode(context, "genie-capture");
      node.port.onmessage = ({ data }: { data: Int16Array }) => {
        if (id !== run.current) return;
        let chunkPeak = 0;
        for (const x of data) chunkPeak = Math.max(chunkPeak, Math.abs(x));
        peak = Math.max(peak, chunkPeak);
        buffer.set(data.subarray(0, buffer.length - n), n);
        n = Math.min(n + data.length, buffer.length);
        time(Math.floor(n / 1600) / 10);
        meter(Math.min(100, Math.round(chunkPeak / 100)));
        if (n >= buffer.length) finish();
      };
      context.createMediaStreamSource(stream).connect(node).connect(context.destination);
      timer = window.setTimeout(finish, 15500);
      stopNow.current = finish;
      set("recording");
      say("Speak now. The bar moves when your mic picks up sound.");
    } catch (e) {
      if (run.current !== id) return;
      clear();
      say(
        e instanceof Error && e.name === "NotAllowedError"
          ? "Mic blocked. Allow the microphone in site settings and Windows privacy settings, then retry."
          : e instanceof Error && e.name === "NotFoundError"
            ? "No microphone found. Connect one and retry."
            : "Couldn’t open the mic. Check your input device or try keyboard dictation.",
      );
    }
  }
  const stopNow = useRef(() => {});
  async function listen() {
    release();
    const id = run.current;
    try {
      const ctx = new AudioContext();
      dispose.current = () => {
        void ctx.close();
      };
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, audio.current.length, 16000);
      src.buffer.copyToChannel(
        Float32Array.from(audio.current, (v) => v / 32768),
        0,
      );
      src.connect(ctx.destination);
      src.onended = () => {
        if (id === run.current) release();
      };
      await ctx.resume();
      if (run.current === id) src.start();
    } catch {
      if (run.current === id) say("Check your audio output and retry.");
    }
  }
  async function submit() {
    release();
    const id = run.current;
    const request = new AbortController();
    dispose.current = () => request.abort();
    set("sending");
    say("Transcribing…");
    try {
      const text = await transcribe(audio.current, request.signal);
      if (id !== run.current) return;
      write(text);
      panel.current?.close();
      clear();
      document.querySelector<HTMLInputElement>('[aria-label="Message Genie"]')?.focus();
    } catch (e) {
      if (id === run.current) {
        set("ready");
        say(e instanceof Error ? e.message : "Try again.");
      }
    }
  }
  return (
    <>
      <button type="button" className="recorder" title="Record voice" disabled={disabled} onClick={open}>
        <Icon name="Mic"/>Record voice
      </button>
      <dialog ref={panel} aria-label="Record voice" className="record-panel" onCancel={clear} onClose={clear}>
        <div className="row">
          <h2>Voice note</h2>
          <button
            type="button"
            onClick={() => {
              panel.current?.close();
              clear();
            }}
          >
            Close
          </button>
        </div>
        <p>Test your microphone here. You can record up to 15 seconds and listen back.</p>
        <div className="row">
          <progress aria-label="Microphone level" max={100} value={level} />
          <b>{seconds.toFixed(1)} s</b>
        </div>
        <p role="status">{note}</p>
        <div className="row wrap">
          {state === "recording" ? (
            <button className="primary" onClick={() => stopNow.current()}>
              Stop recording
            </button>
          ) : (
            <button className="quiet" disabled={state === "sending" || state === "asking"} onClick={record}>
              {state === "ready" ? "Record again" : "Start recording"}
            </button>
          )}
          {state === "ready" && (
            <button className="quiet" onClick={listen}>
              Play back
            </button>
          )}
        </div>
        <p>
          {enabled === false
            ? "Server transcription is off. You can still test the microphone."
            : "Only “Transcribe with Groq” sends the audio to Groq. Review the text before sending it to Genie."}
        </p>
        {state === "ready" && enabled && (
          <button className="primary" disabled={disabled} onClick={submit}>
            Transcribe with Groq
          </button>
        )}
        <small>Close to discard. On Windows, you can also click the message box and press Windows + H.</small>
      </dialog>
    </>
  );
}
