import { randomUUID } from "node:crypto";
import type { Action, Call, Emit, Review } from "./contracts.js";
import { Rejection } from "./client.js";

// A revision identifies a displayed card. The actual purchase capability never leaves this module.
export class Checkout {
  private pending: { view: Review; secret: string } | undefined;

  discard() { this.pending = undefined; }

  current(version: number) {
    const view = this.pending?.view;
    if (!view || view.cart.cartVersion !== version || Date.parse(view.expiresAt) <= Date.now()) this.discard();
    return this.pending?.view ?? null;
  }

  async preview(call: Call, emit: Emit) {
    const { confirmationId, expiresAt, stage, requiresSecondConfirmation, ...cart } = await call("preview_order", {});
    const view = { cart, expiresAt, stage, requiresSecondConfirmation, revision: randomUUID() };
    this.pending = { secret: confirmationId, view };
    emit({ type: "cart", cart });
    emit({ type: "review", review: view });
  }

  async approve(input: Extract<Action, { kind: "approve" }>, call: Call, emit: Emit) {
    const pending = this.pending;
    this.discard(); // Consume locally before the first await. PostgreSQL enforces single use across clients.
    if (!pending || pending.view.revision !== input.revision || pending.view.stage !== input.stage ||
      pending.view.cart.payable !== input.amount || Date.parse(pending.view.expiresAt) <= Date.now()) {
      throw new Rejection("STALE_APPROVAL", "This review is no longer valid. Review your cart again.");
    }
    const result = await call("place_order", { confirmationId: pending.secret });
    if (result.status === "SECOND_CONFIRMATION_REQUIRED") {
      const view: Review = { ...pending.view, revision: randomUUID(), stage: 2, expiresAt: result.expiresAt! };
      this.pending = { secret: result.confirmationId!, view };
      emit({ type: "review", review: view });
      emit({ type: "reply", code: result.status, text: "One more decision. Confirm ₹" + result.payable + " separately." });
      return;
    }
    emit({ type: "order", order: result.order! });
    emit({ type: "reply", code: "PLACED", text: "Simulated order placed. Follow its progress below." });
    return result.orderId!;
  }
}
