import { Router } from "express";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import { authenticate, checkCsrf, checkOrigin, requireIdentity } from "../auth/http.js";
import type { AuthService } from "../auth/service.js";
import { tokenDigest } from "../auth/credentials.js";
import { HttpError } from "../http/middleware.js";
import { Conversation } from "./agent.js";
import { Rejection, withTools } from "./client.js";
import { requestSchema, type Emit } from "./contracts.js";
import { Router as PlannerRouter } from "./router.js";

interface Entry {
  state: Conversation;
  profile: string;
  busy: boolean;
  expires: number;
}

export function chatRoutes(auth: AuthService, origins: string[], planner = new PlannerRouter()) {
  const router = Router();
  const sessions = new Map<string, Entry>();
  router.post("/", checkOrigin(origins), authenticate(auth), checkCsrf, async (req, res) => {
    const identity = requireIdentity(res);
    const port = req.socket.localPort;
    if (!port) throw new HttpError(503, "UNAVAILABLE", "Chat unavailable");
    const { conversation } = z.object({ conversation: z.uuid() }).parse(req.body);
    const key = identity.tokenId + ":" + conversation;
    const request = requestSchema.safeParse(req.body);
    if (!request.success || Object.keys(req.query).length) {
      const state = sessions.get(key)?.state;
      state?.checkout.discard();
      if (state) state.list = state.offer = state.decision = undefined;
      throw new HttpError(400, "INVALID_REQUEST", "Invalid chat action");
    }
    const { action } = request.data;
    const profile = tokenDigest(JSON.stringify(identity.user.profile));
    const now = Date.now();
    for (const [id, item] of sessions) {
      if (!item.busy && item.expires <= now) sessions.delete(id);
    }
    const watch = action.kind === "watch";
    let entry = sessions.get(key);
    if (entry?.busy && !watch) throw new HttpError(409, "BUSY", "Wait for the current action.");
    if (!entry || (entry.profile !== profile && !watch)) {
      if (sessions.size >= 2000) throw new HttpError(429, "BUSY", "Try again later.");
      const { diet, allergens, budget } = identity.user.profile;
      entry = { state: new Conversation({ diet, allergens, budget }), busy: false, expires: now, profile };
      sessions.set(key, entry);
    }
    const { state } = entry;
    if (!watch) entry.busy = true;
    entry.expires = now + 30 * 60_000;
    res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" });
    const closed = new AbortController();
    res.once("close", () => closed.abort());
    const signal = AbortSignal.any([closed.signal, AbortSignal.timeout(25_000)]);
    const emit: Emit = event => {
      if (event.type === "order") event.observedAt = Date.now();
      if (!res.destroyed && !res.writableEnded) res.write("data: " + JSON.stringify(event) + "\n\n");
    };
    emit({ type: "start", provider: planner.enabled ? "router" : "rules", cost: planner.enabled ? null : 0 });
    try {
      await withTools(auth, identity, port, signal, emit, async call => {
        if (action.kind !== "watch") {
          if (action.kind === "message") {
            state.checkout.discard();
            const result = await planner.choose(action.text, identity.user.id, Boolean(state.list), signal, action.preferAI,
              identity.user.profile.address && action.text.toLowerCase().includes(identity.user.profile.address.toLowerCase()) ? "local" : action.mode);
            signal.throwIfAborted();
            emit({ type: "planning", receipt: result.receipt });
            return state.turn(action, call, emit, result.intent);
          }
          return state.turn(action, call, emit);
        }
        // Short bounded subscriptions. Each poll goes through the same authenticated MCP tool.
        let previous = "";
        for (let i = 0; i < 5; i++) {
          const order = await call("track_order", { orderId: action.orderId });
          if (order.status !== previous) emit({ type: "order", order });
          if (order.status === "CANCELLED" || order.status === "DELIVERED") break;
          previous = order.status;
          if (i < 4) await wait(4000, undefined, { signal });
        }
      });
    } catch (error) {
      if (!watch) {
        state.checkout.discard();
        if (action.kind !== "sync") state.list = state.offer = state.decision = undefined;
        emit({ type: "review", review: null });
      }
      const failure = error instanceof Rejection ? error : new Rejection("UNAVAILABLE",
        "I couldn't verify the result. Check your cart and orders before trying again.");
      emit({ type: "reply", code: failure.code, text: failure.message });
    } finally {
      if (!watch) {
        entry.busy = false;
        if (signal.aborted) {
          state.checkout.discard();
          if (action.kind !== "sync") state.list = state.offer = state.decision = undefined;
        }
      }
      emit({ type: "done", clearChoices: !watch && !state.list });
      res.end();
    }
  });
  return router;
}
