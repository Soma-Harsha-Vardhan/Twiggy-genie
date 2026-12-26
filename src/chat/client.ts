import { savingsSchema } from "../commerce/savings.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import type { AuthService, Identity } from "../auth/service.js";
import { outputs, type Call, type Emit, type Output, type Tool } from "./contracts.js";

export class Rejection extends Error {
  constructor(readonly code: string, message: string, readonly suggestion?: { savings: z.infer<typeof savingsSchema>; version: number }) { super(message); }
}
const receipt = z.object({ error: z.object({
  code: z.string().regex(/^[A-Z_]+$/), message: z.string().max(220), action: z.string().max(200).optional(),
  details: z.object({ payable: z.int(), budget: z.int(), exceeded: z.int(), savings: savingsSchema, cartVersion: z.int() }).partial().optional(),
}) });

// Only bounded numbers and enums. Never echo free text, order IDs or approval arguments.
function traceInputs(args: Record<string, unknown>) {
  const parts: string[] = [];
  for (const key of ["quantity", "priceBelow", "maxPrice", "maxEtaMinutes", "minSpiceLevel", "maxSpiceLevel", "page"]) {
    if (typeof args[key] === "number") parts.push(key + "=" + args[key]);
  }
  if (typeof args.operation === "string" && ["add", "set", "remove", "replace", "clear", "applySavings"].includes(args.operation)) {
    parts.push(args.operation);
  }
  return parts.join(" · ");
}

export async function withTools(auth: AuthService, identity: Identity, port: number, signal: AbortSignal,
  emit: Emit, run: (call: Call) => Promise<void>) {
  const client = new Client({ name: "twiggy-web", version: "1.0.0" });
  const grant = auth.delegate(identity);
  let steps = 0;
  try {
    const endpoint = new URL("http://127.0.0.1:" + port + "/mcp");
    await client.connect(new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { Authorization: "Bearer " + grant.raw }, redirect: "error", signal },
    }), { signal, timeout: 6000 });
    async function call<T extends Tool>(name: T, args: Record<string, unknown>): Promise<Output<T>> {
      signal.throwIfAborted();
      if (++steps > 6) throw new Error("Step limit");
      const start = performance.now();
      const inputs = traceInputs(args);
      emit({ type: "tool", phase: "start", name, inputs });
      let outcome = "UNAVAILABLE";
      let summary = "Result unavailable. Refresh before trying again.";
      try {
        const result = await client.callTool({ name, arguments: args }, undefined, { signal, timeout: 8000 });
        if (result.isError) {
          const first = Array.isArray(result.content) && result.content[0];
          if (first?.type !== "text") throw new Error("Unexpected error format");
          const { error } = receipt.parse(JSON.parse(first.text));
          outcome = error.code;
          const d = error.details;
          summary = error.message + (error.action ? " " + error.action : "");
          if (error.code === "BUDGET_EXCEEDED" && d?.payable !== undefined && d.budget !== undefined && d.exceeded !== undefined) {
            const requested = typeof args.quantity === "number" ? "Requested quantity: " + args.quantity + ". " : "";
            summary = requested + `That would total ₹${d.payable}, which is ₹${d.exceeded} over your ₹${d.budget} limit. ` +
              "Your cart is unchanged. Keep it or look for something cheaper.";
          }
          throw new Rejection(error.code, summary, d?.savings && d.cartVersion !== undefined
            ? { savings: d.savings, version: d.cartVersion } : undefined);
        }
        const data = outputs[name].parse(result.structuredContent);
        outcome = "status" in data ? data.status : "OK";
        if ("restaurants" in data) summary = data.pagination.total + " matching restaurants" +
          (data.emptyReason ? " · " + data.emptyReason + ". Try a different dish." : "");
        else if ("dishes" in data) summary = data.pagination.total + " menu items";
        else if ("status" in data) summary = data.status.replaceAll("_", " ") + " · ₹" + data.payable;
        else summary = data.items.length + " cart lines · ₹" + data.payable + " payable";
        return data as Output<T>;
      } finally {
        emit({ type: "tool", name, phase: "finish", outcome, summary, inputs, duration: Math.round(performance.now() - start) });
      }
    }
    await run(call);
  } finally {
    grant.revoke();
    await client.close().catch(() => {});
  }
}
