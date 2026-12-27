import { pendingEvents } from "./commerce/orders.js";
import { randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "./generated/prisma/client.js";
import type { MenuRepository } from "./repository.js";
import type { Identity, AuthService } from "./auth/service.js";
import { authenticate, checkCsrf, checkOrigin, rateLimit, requireIdentity } from "./auth/http.js";
import { HttpError } from "./http/middleware.js";
import { checkDish } from "./policy.js";
import { estimateEtaMinutes, resolveDestination } from "./services/delivery.js";
import { restaurantId, type Dish, type Restaurant } from "./catalogue.js";
import { dishId, tighten, type Constraints } from "./commerce/rules.js";
import type { CommerceService } from "./commerce/service.js";
import { labCase, runLab } from "./lab.js";

type Profile = Identity["user"]["profile"];
export async function browse(repo: MenuRepository, profile: Profile) {
  const { restaurants, dishes } = await repo.getMenu(profile.city);
  const { point } = resolveDestination(restaurants, profile.city, profile.coordinates ?? undefined);
  return restaurants
    .filter((r) => r.city === profile.city)
    .map(({ id, name, rating, is_open, cuisine, lat, lng }) => ({
      id,
      name,
      rating,
      open: is_open,
      cuisine,
      dishes: dishes
        .filter((d) => d.restaurant_id === id && d.price <= profile.budget && checkDish(d, profile).allowed)
        .map((dish) => ({
          id: dish.id,
          name: dish.name,
          price: dish.price,
          spice: dish.spice_level,
          allergens: dish.allergens,
          rating: dish.rating,
          eta: estimateEtaMinutes(dish, { lat, lng }, point),
          diet: dish.veg_type,
          jain: dish.jain_friendly,
        }))
        .sort((a, b) => a.eta - b.eta || a.price - b.price),
    }))
    .sort((a, b) => Number(b.open) - Number(a.open) || b.rating - a.rating);
}
export type Kitchens = Awaited<ReturnType<typeof browse>>;
const code = z.string().regex(/^[a-f0-9]{24}$/);
const alias = z.string().trim().min(1).max(24);
const command = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("create"), alias, title: z.string().trim().min(1).max(48), restaurantId }),
  z.strictObject({ kind: z.literal("join"), alias, code }),
  z.strictObject({
    kind: z.literal("pick"),
    code,
    dishId: dishId.nullable(),
    quantity: z.int().min(1).max(10),
  }),
  z.strictObject({ kind: z.literal("transfer"), code, version: z.int().nonnegative(), split: z.enum(["equal","picks"]).optional() }),
  z.strictObject({ kind: z.enum(["read", "leave"]), code }),
]);
function rules(p: Pick<Profile, "city" | "diet" | "allergens" | "budget">) {
  return { city: p.city, diet: p.diet, allergens: p.allergens, budget: p.budget };
}
type Member = { alias: string; rules: ReturnType<typeof rules>; pick: { dish: Dish; quantity: number } | null };
type Room = {
  code: string;
  title: string;
  venue: Restaurant;
  expires: number;
  host: string;
  members: Map<string, Member>;
  version: number;
  dishes: Dish[];
  transferred?: number;
  split?: "equal" | "picks";
  outcome?: string;
  status: "open" | "busy" | "sent";
};
function fail(message: string): never {
  throw new HttpError(409, "GROUP", message);
}
function present(room: Room, user: string) {
  const members = Array.from(room.members, ([id, m]) => ({
    alias: m.alias,
    host: id === room.host,
    me: id === user,
    item: m.pick
      ? { id: m.pick.dish.id, name: m.pick.dish.name, price: m.pick.dish.price, quantity: m.pick.quantity }
      : null,
  }));
  return {
    members,
    version: room.version,
    code: room.code,
    title: room.title,
    restaurant: room.venue.name,
    restaurantId: room.venue.id,
    expires: room.expires,
    split: room.split,
    transferredVersion: room.host === user ? room.transferred : undefined,
    outcome: room.outcome ?? "REVIEW",
    eligible: room.dishes
      .filter((d) =>
        [...room.members.values()].every(
          (m) => m.rules.city === room.venue.city && checkDish(d, m.rules).allowed,
        ),
      )
      .map((d) => d.id),
    status: room.status,
    host: room.host === user,
    total: members.reduce((sum, m) => sum + (m.item ? m.item.quantity * m.item.price : 0), 0),
    limit: room.members.get(room.host)!.rules.budget,
  };
}
export type Group = ReturnType<typeof present>;

function validate(room: Room) {
  const people = [...room.members.values()];
  let constraints: Constraints = {};
  for (const m of people)
    constraints = tighten(constraints, { diet: m.rules.diet, allergens: m.rules.allergens });
  const combined = new Map<string, { dishId: string; quantity: number; price: number }>();
  let total = 0;
  for (const { pick, rules } of people) {
    if (!pick) continue;
    const { dish, quantity } = pick;
    if (people.some((m) => !checkDish(dish, m.rules).allowed))
      fail("This selection conflicts with a group restriction. Try another dish or room.");
    if (quantity * dish.price > rules.budget) fail("Your share exceeds your budget.");
    total += quantity * dish.price;
    const amount = (combined.get(dish.id)?.quantity ?? 0) + quantity;
    if (amount > 20) fail("Choose up to 20 portions per dish across the group.");
    combined.set(dish.id, { dishId: dish.id, quantity: amount, price: dish.price });
  }
  if (total > room.members.get(room.host)!.rules.budget) fail("This exceeds the host’s cart budget.");
  return {
    constraints,
    lines: [...combined.values()],
    profiles: people.map((m) => m.rules),
    ids: [...room.members.keys()],
  };
}

// Only the host cart revision that received these picks can report an outcome.
// Do not publish the host's account, private orders, delivery details or checkout credentials.
async function refreshRoom(db: PrismaClient, room: Room) {
  if (room.status === "sent" && room.transferred !== undefined) {
    const cart = await db.cart.findUnique({
      where: { userId: room.host },
      select: { id: true, version: true },
    });
    if (!cart) return;
    const order = await db.order.findUnique({
      where: { cartId_cartVersion: { cartId: cart.id, cartVersion: room.transferred } },
      select: {
        createdAt: true,
        timings: true,
        events: {
          orderBy: [{ occurredAt: "asc" }, { status: "asc" }],
          select: { status: true, occurredAt: true },
        },
      },
    });
    room.outcome = order
      ? (pendingEvents(order.createdAt, order.timings, order.events, new Date()).at(-1) ?? order.events.at(-1))!
          .status
      : cart.version === room.transferred
        ? "REVIEW"
        : "CHANGED";
    return;
  }
  if (room.status !== "open") return;
  const version = room.version;
  const profiles = await db.userProfile.findMany({
    where: { userId: { in: [...room.members.keys()] } },
    select: { userId: true, city: true, diet: true, allergens: true, budget: true },
  });
  if (room.version !== version || room.status !== "open") return;
  let updated = false;
  for (const profile of profiles) {
    const member = room.members.get(profile.userId)!;
    const current = rules(profile);
    if (JSON.stringify(current) !== JSON.stringify(member.rules)) {
      member.rules = current;
      updated = true;
    }
  }
  if (!updated) return;
  const people = [...room.members.values()];
  // A stricter preference can invalidate an existing pick. Release only unsafe picks.
  for (const m of people) {
    const pick = m.pick;
    if (
      pick &&
      (pick.dish.price * pick.quantity > m.rules.budget ||
        people.some((p) => p.rules.city !== room.venue.city || !checkDish(pick.dish, p.rules).allowed))
    )
      m.pick = null;
  }
  room.version++;
}

export function diningRoutes(
  repo: MenuRepository,
  auth: AuthService,
  service: CommerceService,
  origins: string[],
  db: PrismaClient | undefined,
) {
  const router = Router();
  const rooms = new Map<string, Room>();
  router.use(checkOrigin(origins), authenticate(auth), checkCsrf);
  router.get("/browse", async (_req, res) =>
    res.json({ data: await browse(repo, requireIdentity(res).user.profile) }),
  );

  let running = 0;
  router.post("/lab", rateLimit(24), async (req, res) => {
    const { key } = z.strictObject({ key: labCase }).parse(req.body);
    if (!db) throw new HttpError(503, "LAB_OFFLINE", "The lab requires PostgreSQL.");
    if (running >= 2) throw new HttpError(429, "LAB_BUSY", "The lab is busy. Try again shortly.");
    running++;
    try {
      res.json({ data: await runLab(db, key) });
    } finally {
      running--;
    }
  });
  router.post("/groups", async (req, res) => {
    const identity = requireIdentity(res);
    const { id, profile } = identity.user;
    const action = command.parse(req.body);
    const expire = () => {
      for (const [key, row] of rooms) if (row.expires <= Date.now() && row.status !== "busy") rooms.delete(key);
    };
    expire();
    if (action.kind === "create") {
      const venue = await repo.findRestaurant(action.restaurantId);
      if (!venue?.is_open || venue.city !== profile.city) fail("Choose an open kitchen in your city.");
      if (
        rooms.size >= 500 ||
        [...rooms.values()].filter((r) => r.host === id && r.status === "open").length >= 4
      )
        fail("Close an existing room before creating another.");
      const key = randomBytes(12).toString("hex");
      const room: Room = {
        dishes: await repo.listDishes(venue.id),
        code: key,
        venue,
        title: action.title,
        host: id,
        expires: Date.now() + 3600000,
        version: 0,
        status: "open",
        members: new Map([[id, { alias: action.alias, rules: rules(profile), pick: null }]]),
      };
      rooms.set(key, room);
      // Stop retaining inactive invites even when the service receives no new requests.
      const cleanup = () => {
        if (rooms.get(key)?.status === "busy") setTimeout(cleanup, 30000).unref();
        else rooms.delete(key);
      };
      setTimeout(cleanup, 3600000).unref();
      return res.json({ data: present(room, id) });
    }
    const room = rooms.get(action.code);
    if (!room) fail("Room closed or expired. Ask the host for a fresh invite.");
    if (!room.members.has(id) && action.kind !== "join") fail("Join the room first.");
    if (db && (action.kind === "read" || action.kind === "pick" || action.kind === "join")) {
      await refreshRoom(db, room);
      if (rooms.get(room.code) !== room) fail("Room closed. Ask for a fresh invite.");
    }
    const member = room.members.get(id);
    if (!member && action.kind !== "join") fail("Join the room first.");
    if (action.kind === "read") return res.json({ data: present(room, id) });
    const writable = () => {
      if (room.status !== "open" || rooms.get(room.code) !== room || room.expires <= Date.now())
        fail("Room is no longer open.");
    };
    writable();
    if (action.kind === "leave") {
      if (room.host === id) rooms.delete(room.code);
      else {
        room.members.delete(id);
        room.version++;
      }
      return res.json({ data: null });
    }
    if (profile.city !== room.venue.city)
      fail("Choose " + room.venue.city + " in your profile before joining.");
    if (action.kind === "transfer") {
      if (room.host !== id) fail("Only the host can move the group order.");
      if (action.version !== room.version)
        fail(
          "Someone changed the group order. Wait for the picks to refresh, then review the total and try again.",
        );
      if ([...room.members.values()].some((m) => !m.pick)) fail("Wait for everyone to select a dish.");
      const selection = validate(room);
      room.status = "busy";
      try {
        const moved = await service.cart(identity, { kind: "group", ...selection });
        room.transferred = moved.cartVersion;
        if (action.split && room.members.size>1) room.split=action.split;
        room.status = "sent";
        room.version++;
      } catch (error) {
        room.status = "open";
        throw error;
      }
    } else if (action.kind === "join" || action.kind === "pick") {
      let pick = member?.pick ?? null;
      if (action.kind === "pick") {
        const found = action.dishId
          ? (await repo.listDishes(room.venue.id)).find((d) => d.id === action.dishId)
          : null;
        if (action.dishId && !found) fail("Choose a dish from the group kitchen.");
        pick = found ? { dish: found, quantity: action.quantity } : null;
        writable();
        if (room.members.get(id) !== member) fail("Your selection changed. Refresh the room.");
      }
      if (!member && room.members.size >= 12) fail("Room is full.");
      const next = new Map(room.members);
      next.set(id, {
        alias: action.kind === "join" ? action.alias : member!.alias,
        rules: rules(profile),
        pick,
      });
      if (pick || action.kind === "join") validate({ ...room, members: next });
      room.members = next;
      room.version++;
    }
    return res.json({ data: present(room, id) });
  });
  return router;
}
