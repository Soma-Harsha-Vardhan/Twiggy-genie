import type { Action, Event } from "../src/chat/contracts.js";
import type { Identity } from "../src/auth/service.js";
export type User = Identity["user"];

// Trial credentials never enter URLs, persistent storage or cross-tab messages.
let trial = "";
export const isTrial = () => Boolean(trial);
function headers(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-Genie-CSRF": "1",
    ...(trial ? { Authorization: "Bearer " + trial } : {}),
  };
}
export async function tryDemo(profile: object) {
  const response = await fetch("/api/eval/token", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(profile),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Demo unavailable. Check preferences and retry.");
  trial = (await response.json()).token;
  try {
    return await api<User>("auth/me");
  } catch (error) {
    trial = "";
    throw error;
  }
}
export async function api<T>(path: string, body?: object, method = body ? "POST" : "GET"): Promise<T> {
  const res = await fetch("/api/" + path, {
    method,
    headers: headers(),
    body: body ? JSON.stringify(body) : null,
    signal: AbortSignal.timeout(15000),
  });
  if (path === "auth/logout" && res.ok) trial = "";
  if (res.status === 204) return undefined as T;
  const value = await res.json();
  if (!res.ok) throw new Error(value.error?.message || "Request failed");
  return value.data;
}

export async function stream(
  conversation: string,
  action: Action,
  signal: AbortSignal,
  receive: (e: Event) => void,
) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ conversation, action }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(32000)]),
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

export async function transcribe(pcm:Int16Array,signal:AbortSignal){
 const res=await fetch("/api/voice",{method:"POST",headers:{...headers(),"Content-Type":"application/octet-stream"},
 body:new Uint8Array(pcm.buffer as ArrayBuffer,pcm.byteOffset,pcm.byteLength),signal:AbortSignal.any([signal,AbortSignal.timeout(16000)])});
 const body=await res.json();
 if(!res.ok)throw new Error(body.error?.message??"Try again.");
 return body.data.text as string;
}

export async function orderPage<T>(page:number){
 const path=page===1?"/api/orders":"/api/orders?page="+page+"&limit=20";
 const res=await fetch(path,{headers:headers(),cache:"no-store",signal:AbortSignal.timeout(18000)});
 if(!res.ok)throw new Error("Order history unavailable");
 return await res.json() as {data:T[];pagination:{total:number;totalPages:number}};
}
