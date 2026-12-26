import { optimise } from "./savings.js";
import { tokenDigest } from "../auth/credentials.js";
import { isDeepStrictEqual } from "node:util";
import { Prisma, type Dish, type UserProfile } from "../generated/prisma/client.js";
import { HttpError } from "../http/middleware.js";
import { checkQuantity, constraints, quote, tighten, type Constraints, type Line, type Venue } from "./rules.js";

type Tx = Prisma.TransactionClient;
export type Change =
  | { kind: "group"; lines: (Line & {price:number})[]; constraints: Constraints;
      profiles: Pick<UserProfile,"city"|"diet"|"allergens"|"budget">[]; ids: string[] }
  | { kind: "view" | "clear" }
  | { kind: "savings" }
  | { kind: "applySavings"; key: string; proposedAdd?: { dishId: string; quantity: number; constraints?: Constraints | undefined } | undefined }
  | { kind: "remove"; dishId: string }
  | { kind: "add" | "set"; dishId: string; quantity: number; constraints?: Constraints | undefined }
  | { kind: "replace"; dishId: string; replacementDishId: string; quantity?: number | undefined;
      constraints?: Constraints | undefined }
  | { kind: "preview"; constraints?: Constraints | undefined };

export async function readCart(tx: Tx, userId: string) {
  const cart = await tx.cart.upsert({
    where: { userId }, create: { userId }, update: {},
    include: { items: { orderBy: { dishId: "asc" }, select: { dishId: true, quantity: true } } },
  });
  return { ...cart, constraints: constraints.parse(cart.constraints) };
}
export type Basket = Awaited<ReturnType<typeof readCart>>;

function edit(items: Line[], change: Change): Line[] {
  if (change.kind === "group") {
    if (items.length) throw new HttpError(409, "CART_NOT_EMPTY", "Finish or clear your own cart before importing.");
    return change.lines.map(({dishId,quantity}) => ({dishId,quantity}));
  }
  if (change.kind === "clear") return [];
  if (!("dishId" in change)) return items;
  const quantities = new Map(items.map((line) => [line.dishId, line.quantity]));
  const old = quantities.get(change.dishId);
  if (!old && change.kind !== "add") throw new HttpError(404, "ITEM_NOT_FOUND", "Dish is not in your cart.");
  if (change.kind === "remove") quantities.delete(change.dishId);
  if (change.kind === "replace") {
    quantities.delete(change.dishId);
    const id = change.replacementDishId;
    quantities.set(id, (quantities.get(id) ?? 0) + (change.quantity ?? old!));
  }
  if (change.kind === "add") quantities.set(change.dishId, (old ?? 0) + change.quantity);
  if (change.kind === "set") quantities.set(change.dishId, change.quantity);
  return [...quantities].sort(([a], [b]) => a.localeCompare(b)).map(([dishId, quantity]) => ({ dishId, quantity }));
}

export async function saveCart(tx: Tx, cart: Basket, items: Line[], active: Constraints, now: Date) {
  if (isDeepStrictEqual(cart.items, items) && isDeepStrictEqual(cart.constraints, active)) return cart.version;
  // The official menu has at most 25 distinct lines per restaurant. Replace them in two bulk writes.
  if (!isDeepStrictEqual(cart.items, items)) {
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    if (items.length) await tx.cartItem.createMany({ data: items.map((item) => ({ cartId: cart.id, ...item })) });
  }
  await tx.orderConfirmation.updateMany({
    where: { cartId: cart.id, cartVersion: cart.version, consumedAt: null, revokedAt: null },
    data: { revokedAt: now },
  });
  const updated = await tx.cart.update({
    where: { id: cart.id, version: cart.version },
    data: { version: { increment: 1 }, constraints: active },
  });
  return updated.version;
}

export async function evaluateCart(tx: Tx, profile: UserProfile, cart: Basket, change: Change) {
  if ("quantity" in change && change.quantity !== undefined) checkQuantity(change.quantity);
  const items = edit(cart.items, change);
  const active = change.kind === "clear" ? {} :
    tighten(cart.constraints, "constraints" in change ? change.constraints : undefined);
  // Lock the current catalogue rows until the entire mutation or purchase commits.
  // Raw pg queries need text[] for custom enum arrays to decode as JavaScript arrays.
  const dishes = items.length ? await tx.$queryRaw<Dish[]>`
    SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level,
           allergens::text[] AS allergens, price, prep_minutes, rating
    FROM dishes WHERE id IN (${Prisma.join(items.map((line) => line.dishId))})
    ORDER BY id FOR SHARE` : [];
  const venues = await tx.$queryRaw<Venue[]>`
    SELECT id, name, city, lat, lng, is_open
    FROM restaurants WHERE city = ${profile.city}::"City" OR id = ${dishes[0]?.restaurant_id ?? ""}
    ORDER BY id FOR SHARE`;
  if (change.kind === "group") {
    const members = await tx.$queryRaw<UserProfile[]>`
      SELECT "userId", city, diet, allergens::text[] AS allergens, budget FROM user_profiles
      WHERE "userId"::text IN (${Prisma.join(change.ids)}) ORDER BY "userId" FOR SHARE`;
    if (change.ids.some((id, i) => {
      const current = members.find(m => m.userId === id);
      const snapshot = change.profiles[i]!;
      return !current || current.city !== snapshot.city || current.budget !== snapshot.budget ||
        current.diet !== snapshot.diet || !isDeepStrictEqual(current.allergens, snapshot.allergens);
    }) || change.lines.some(line => dishes.find(d => d.id === line.dishId)?.price !== line.price)) {
      throw new HttpError(409, "GROUP_CHANGED", "A profile or price changed. Refresh and select again.");
    }
  }
  const result = quote(profile, active, items, dishes, venues);
  return { ...result, items, active, dishes, venues };
}

export async function changeCart(tx: Tx, profile: UserProfile, change: Change, now: Date) {
  const cart = await readCart(tx, profile.userId);
  // An over-budget addition is quoted in memory only. Never save an invalid interim cart.
  const requested = change.kind === "applySavings" && change.proposedAdd
    ? { kind: "add" as const, ...change.proposedAdd } : change;
  const result = await evaluateCart(tx, profile, cart, requested);
  const blockedAdd = requested.kind === "add" && result.error?.code === "BUDGET_EXCEEDED";
  if (change.kind === "savings" || change.kind === "applySavings" || blockedAdd) {
    const { summary, venues, items, active } = result;
    const unchanged = { ...summary, cartVersion: cart.version };
    if ((!result.error || blockedAdd) && summary.restaurant) {
      const menu = await tx.$queryRaw<Dish[]>`
        SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level,
               allergens::text[] AS allergens, price, prep_minutes, rating
        FROM dishes WHERE restaurant_id = ${summary.restaurant.id} ORDER BY id FOR SHARE`;
      const plan = optimise(items, menu);
      if (plan) {
        const chosen = menu.filter(d => plan.items.some(i => i.dishId === d.id));
        const next = quote(profile, active, plan.items, chosen, venues);
        if (!next.error && next.summary.payable < summary.payable &&
          next.summary.delivery.etaMinutes <= summary.delivery.etaMinutes) {
          const proposal = { before: summary.payable, after: next.summary.payable,
            minutes: next.summary.delivery.etaMinutes, changes: plan.changes };
          const key = tokenDigest(JSON.stringify([profile, cart.id, cart.version, unchanged, proposal, chosen,
            requested.kind === "add" ? [requested.dishId, requested.quantity] : null]));
          if (change.kind === "add" && result.error) {
            const { status, code, message, details, action } = result.error;
            throw new HttpError(status, code, message, { ...details, cartVersion: cart.version,
              savings: { ...proposal, key } }, action);
          }
          if (change.kind === "savings") {
            return { ...result, cart, summary: { ...unchanged, savings: { ...proposal, key } } };
          }
          if (change.kind === "applySavings" && change.key === key) {
            const cartVersion = await saveCart(tx, cart, plan.items, active, now);
            return { ...next, items: plan.items, active, dishes: chosen, venues, cart,
              summary: { ...next.summary, cartVersion } };
          }
        }
      }
    }
    if (change.kind === "add" && result.error) throw result.error;
    if (change.kind === "applySavings") {
      throw new HttpError(409, "CART_CHANGED", "The savings offer changed. Check your cart for a fresh offer.");
    }
    return { ...result, cart, summary: unchanged };
  }
  if (result.error && !["view", "remove", "clear"].includes(change.kind)) throw result.error;
  const cartVersion = await saveCart(tx, cart, result.items, result.active, now);
  return { ...result, cart, summary: { ...result.summary, cartVersion } };
}
