import type { Action, Event } from "../src/chat/contracts.js";
import type { Identity } from "../src/auth/service.js";
export type User = Identity["user"];

export async function api<T>(path: string, body?: object, method = body ? "POST" : "GET"): Promise<T> {
  const res = await fetch("/api/" + path, {
    method, headers: { "Content-Type": "application/json", "X-Genie-CSRF": "1" },
    body: body ? JSON.stringify(body) : null, signal: AbortSignal.timeout(15000),
  });
  if (res.status === 204) return undefined as T;
  const value = await res.json();
  if (!res.ok) throw new Error(value.error?.message || "Request failed");
  return value.data;
}

export async function stream(conversation: string, action: Action, signal: AbortSignal, receive: (e: Event) => void) {
  const res = await fetch("/api/chat", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Genie-CSRF": "1" },
    body: JSON.stringify({ conversation, action }), signal: AbortSignal.any([signal, AbortSignal.timeout(32000)]),
  });
  if (!res.ok || !res.body) throw new Error("Chat unavailable");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let complete = false;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += chunk.value;
      const frames = buffer.split("\n\n");
      buffer = frames.pop()!;
      for (const frame of frames) {
        if (!frame.startsWith("data: ")) continue;
        const event: Event = JSON.parse(frame.slice(6));
        if (event.type === "done") complete = true;
        receive(event);
      }
    }
    if (!complete) throw new Error("Connection interrupted");
  } finally {
    await reader.cancel();
  }
}
