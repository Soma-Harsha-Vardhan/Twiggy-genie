import { isDeepStrictEqual } from "node:util";
import { Prisma, type Dish, type UserProfile } from "../generated/prisma/client.js";
import { HttpError } from "../http/middleware.js";
import { checkQuantity, constraints, quote, tighten, type Constraints, type Line, type Venue } from "./rules.js";

type Tx = Prisma.TransactionClient;
export type Change =
  | { kind: "view" | "clear" }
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
  const result = quote(profile, active, items, dishes, venues);
  return { ...result, items, active, dishes };
}

export async function changeCart(tx: Tx, profile: UserProfile, change: Change, now: Date) {
  const cart = await readCart(tx, profile.userId);
  const result = await evaluateCart(tx, profile, cart, change);
  if (result.error && !["view", "remove", "clear"].includes(change.kind)) throw result.error;
  const cartVersion = await saveCart(tx, cart, result.items, result.active, now);
  return { ...result, cart, summary: { ...result.summary, cartVersion } };
}
