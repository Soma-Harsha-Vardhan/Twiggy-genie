import type { OrderStatus, Prisma } from "../generated/prisma/client.js";
import { HttpError } from "../http/middleware.js";

export const orderDetails = {
  items: { orderBy: { dishId: "asc" }, select: {
    dishId: true, name: true, quantity: true, unitPrice: true, lineTotal: true,
  } },
  events: { orderBy: [{ occurredAt: "asc" as const }, { status: "asc" as const }],
    select: { status: true, occurredAt: true } },
} satisfies Prisma.OrderInclude;
type Purchase = Prisma.OrderGetPayload<{ include: typeof orderDetails }>;
type Event = { status: OrderStatus; occurredAt: Date };
const stages = ["ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

export function pendingEvents(createdAt: Date, timings: number[], events: Event[], now: Date): Event[] {
  const seen = new Set(events.map((event) => event.status));
  if (seen.has("CANCELLED") || seen.has("DELIVERED")) return [];
  const pending: Event[] = [];
  for (const [index, status] of stages.entries()) {
    const occurredAt = new Date(createdAt.getTime() + timings[index]! * 1000);
    if (occurredAt > now) break;
    if (!seen.has(status)) pending.push({ status, occurredAt });
  }
  return pending;
}

export function canCancel(status: OrderStatus) {
  return status === "PLACED" || status === "ACCEPTED";
}

export function presentOrder(order: Purchase) {
  const last = order.events.at(-1)!;
  return {
    id: order.id, createdAt: order.createdAt, status: last.status, lastStatusChange: last.occurredAt,
    // The original ETA and the accelerated simulator use different clocks.
    simulationDueAt: new Date(+order.createdAt + order.timings[3]! * 1000).toISOString(),
    restaurant: { id: order.restaurantId, name: order.restaurantName, city: order.city },
    delivery: { city: order.city, locationSource: order.locationSource, etaMinutes: order.etaMinutes },
    items: order.items, subtotal: order.payable, payable: order.payable,
    timeline: order.events, canCancel: canCancel(last.status),
  };
}

// Called under the same account lock for tracking, cancellation and history.
// Persist all elapsed transitions in one batch, even after a long inactive period.
export async function readOrders(tx: Prisma.TransactionClient, userId: string, now: Date,
  options: { id: string; cancel: boolean } | { page: number; limit: number }) {
  const single = "id" in options;
  const rows = await tx.order.findMany({
    where: single ? { userId, id: options.id } : { userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: orderDetails,
    ...(single ? {} : { skip: (options.page - 1) * options.limit, take: options.limit }),
  });
  if (single && !rows.length) throw new HttpError(404, "ORDER_NOT_FOUND", "Order not found.");
  const additions: Prisma.OrderEventCreateManyInput[] = [];
  let denial: HttpError | undefined;
  for (const row of rows) {
    const due = pendingEvents(row.createdAt, row.timings, row.events, now);
    const latest = due.at(-1) ?? row.events.at(-1)!;
    if (single && options.cancel) {
      if (latest.status === "CANCELLED") throw new HttpError(409, "ORDER_ALREADY_CANCELLED", "Order already cancelled.");
      if (!canCancel(latest.status)) {
        denial = new HttpError(409, "CANCELLATION_NOT_ALLOWED", "Cancellation ends when preparation starts.",
          { status: latest.status }, "Track the order for updates.");
      } else {
        due.push({ status: "CANCELLED", occurredAt: new Date(Math.max(+now, +latest.occurredAt)) });
      }
    }
    row.events.push(...due);
    additions.push(...due.map((event) => ({ ...event, orderId: row.id })));
  }
  if (additions.length) await tx.orderEvent.createMany({ data: additions });
  if (denial) return denial;
  if (single) return { data: presentOrder(rows[0]!) };
  const total = await tx.order.count({ where: { userId } });
  return { data: rows.map(presentOrder), pagination: { ...options, total, totalPages: Math.ceil(total / options.limit) } };
}
