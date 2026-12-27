import { EventEmitter } from "node:events";
import { newToken, tokenDigest } from "../auth/credentials.js";
import type { Identity } from "../auth/service.js";
import { commerceConfig } from "../config.js";
import type { PrismaClient, Prisma, UserProfile } from "../generated/prisma/client.js";
import { HttpError } from "../http/middleware.js";
import { changeCart, evaluateCart, readCart, saveCart, type Change } from "./cart.js";
import { orderDetails, presentOrder, readOrders } from "./orders.js";
import { constraints, tighten, type Constraints } from "./rules.js";

type Tx = Prisma.TransactionClient;
type Quote = Awaited<ReturnType<typeof changeCart>>;
type Binding = ReturnType<typeof binding>;

function binding(profile: UserProfile, result: Quote) {
  const { restaurant, payable, cartVersion } = result.summary;
  return {
    userId: profile.userId, cartId: result.cart.id, cartVersion, restaurantId: restaurant!.id, payable,
    profileHash: tokenDigest(JSON.stringify(profile)),
    contentsHash: tokenDigest(JSON.stringify([result.summary, result.point, result.dishes])),
  };
}

export function needsSecondConfirmation(payable: number) {
  return payable > 2000;
}

export class CommerceService {
  private readonly changes = new EventEmitter();

  onCartChange(identity: Identity, notify: (version: number) => void) {
    const owner = identity.user.id;
    this.changes.on(owner, notify);
    return () => this.changes.off(owner, notify);
  }

  async activeLimits(identity: Identity) {
    const row = await this.db.cart.findUnique({
      where: { userId: identity.user.id }, select: { constraints: true },
    });
    return constraints.parse(row?.constraints ?? {});
  }

  async cartVersion(identity: Identity) {
    const row = await this.db.cart.findUnique({ where: { userId: identity.user.id }, select: { version: true } });
    return row?.version ?? 0;
  }

  constructor(private readonly db: PrismaClient | Tx, private readonly config = commerceConfig(),
    private readonly clock = () => new Date()) {}

  // Serialize this owner's operations, including first-cart creation. Other owners can proceed.
  private async run<T>(identity: Identity, work: (tx: Tx, profile: UserProfile,
    changed: (version: number) => void) => Promise<T>) {
    let version: number | undefined;
    const execute = async (tx: Tx) => {
      const userId = identity.user.id;
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const [profile] = await tx.$queryRaw<UserProfile[]>`
        SELECT id, "userId", address, city, lat, lng, diet, allergens::text[] AS allergens,
               budget, "createdAt", "updatedAt"
        FROM user_profiles WHERE "userId" = ${userId}::uuid FOR SHARE`;
      const [credential] = await tx.$queryRaw<{ expiresAt: Date }[]>`
        SELECT "expiresAt" FROM access_tokens WHERE id = ${identity.tokenId}::uuid
          AND "userId" = ${userId}::uuid AND "revokedAt" IS NULL FOR SHARE`;
      if (!profile || !credential || credential.expiresAt <= this.clock()) {
        throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
      }
      return work(tx, profile, next => { version = next; });
    };
    // A caller already inside a Prisma transaction owns its commit or rollback.
    if (!("$transaction" in this.db)) return execute(this.db);
    const result = await this.db.$transaction(execute, { maxWait: 10_000, timeout: 20_000 });
    // Never signal a rolled-back write, or expose any cart contents to subscribers.
    if (version !== undefined) this.changes.emit(identity.user.id, version);
    return result;
  }

  cart(identity: Identity, change: Change) {
    return this.run(identity, async (tx, profile, changed) => {
      const { cart, summary } = await changeCart(tx, profile, change, this.clock());
      if (summary.cartVersion !== cart.version) changed(summary.cartVersion);
      return summary;
    });
  }

  private async issue(tx: Tx, snapshot: Binding, stage: 1 | 2) {
    const { raw, digest } = newToken();
    const expiresAt = new Date(+this.clock() + this.config.ttlSeconds * 1000);
    await tx.orderConfirmation.create({ data: { ...snapshot, digest, stage, expiresAt } });
    return { confirmationId: raw, expiresAt, stage };
  }

  async preview(identity: Identity, limits?: Constraints) {
    const outcome = await this.run(identity, async (tx, profile, changed) => {
      const cart = await readCart(tx, profile.userId);
      const result = await evaluateCart(tx, profile, cart, { kind: "preview", constraints: limits });
      // Commit a tighter spending cap even when the existing items cannot be quoted.
      // Return the business error across the transaction boundary. Unexpected failures still roll back.
      const active = result.error ? tighten(cart.constraints, {
        budget: limits?.budget, maxPrice: limits?.maxPrice, priceBelow: limits?.priceBelow,
      }) : result.active;
      const cartVersion = await saveCart(tx, cart, cart.items, active, this.clock());
      if (cartVersion !== cart.version) changed(cartVersion);
      if (result.error) return result.error;
      const summary = { ...result.summary, cartVersion };
      const confirmation = await this.issue(tx, binding(profile, { ...result, summary, cart }), 1);
      return { ...summary, ...confirmation, requiresSecondConfirmation: needsSecondConfirmation(summary.payable) };
    });
    if (outcome instanceof HttpError) throw outcome;
    return outcome;
  }

  place(identity: Identity, confirmationId: string) {
    return this.run(identity, async (tx, profile, changed) => {
      const digest = tokenDigest(confirmationId);
      const userId = profile.userId;
      const record = await tx.orderConfirmation.findUnique({ where: { digest, userId } });
      if (!record) throw new HttpError(409, "INVALID_CONFIRMATION", "Obtain a new order preview.");
      if (record.consumedAt) throw new HttpError(409, "CONFIRMATION_ALREADY_USED", "This confirmation was already used.");
      const cart = await readCart(tx, userId);
      if (record.revokedAt || record.cartId !== cart.id || record.cartVersion !== cart.version) {
        throw new HttpError(409, "CART_CHANGED", "Your cart changed. Preview it again.");
      }
      const expired = new HttpError(409, "CONFIRMATION_EXPIRED", "Confirmation expired. Preview again.");
      if (record.expiresAt <= this.clock()) throw expired;

      const result = await evaluateCart(tx, profile, cart, { kind: "view" });
      const summary = { ...result.summary, cartVersion: cart.version };
      if (record.payable !== summary.payable) throw new HttpError(409, "PRICE_CHANGED", "Prices changed. Preview again.");
      if (result.error) throw result.error;
      const snapshot = binding(profile, { ...result, summary, cart });
      if (record.profileHash !== snapshot.profileHash) {
        throw new HttpError(409, "PROFILE_CHANGED", "Your profile changed. Review the order again.");
      }
      if (record.restaurantId !== snapshot.restaurantId || record.contentsHash !== snapshot.contentsHash) {
        throw new HttpError(409, "CART_CHANGED", "Menu or delivery details changed. Preview again.");
      }

      const now = this.clock();
      const consumed = await tx.orderConfirmation.updateMany({
        where: { digest, userId, consumedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (!consumed.count) throw expired;
      if (record.stage === 1 && needsSecondConfirmation(snapshot.payable)) {
        const next = await this.issue(tx, snapshot, 2);
        // A slow write could cross the deadline. Throwing here rolls back both IDs.
        if (record.expiresAt <= this.clock()) throw expired;
        return { code: "SECOND_CONFIRMATION_REQUIRED" as const, ...next, payable: snapshot.payable,
          message: `Please confirm the exact total of ₹${snapshot.payable} again.`,
          action: "Ask for a separate approval before submitting the second confirmation." };
      }

      const order = await tx.order.create({
        data: {
          userId, cartId: cart.id, cartVersion: cart.version, createdAt: now,
          restaurantId: snapshot.restaurantId, restaurantName: summary.restaurant!.name,
          city: profile.city, address: profile.address, ...result.point,
          locationSource: summary.delivery.locationSource, etaMinutes: summary.delivery.etaMinutes,
          payable: snapshot.payable, timings: this.config.timings,
          items: { create: summary.items },
          events: { create: { status: "PLACED", occurredAt: now } },
        },
        include: orderDetails,
      });
      changed(await saveCart(tx, cart, [], {}, now));
      if (record.expiresAt <= this.clock()) throw expired;
      return presentOrder(order);
    });
  }

  async orders(identity: Identity, options: Parameters<typeof readOrders>[3]) {
    const result = await this.run(identity, (tx, profile) => readOrders(tx, profile.userId, this.clock(), options));
    // A late cancellation is rejected, but the elapsed timeline still commits.
    if (result instanceof HttpError) throw result;
    return result;
  }
}
