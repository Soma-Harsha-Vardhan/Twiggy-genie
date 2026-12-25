import type { Order } from "../src/chat/contracts.js";

const stages = [
  ["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Preparing"],
  ["OUT_FOR_DELIVERY", "Out for delivery"], ["DELIVERED", "Delivered"],
] as const;

// Future stages have no timestamp. Cancellation truncates the flow at the last recorded milestone.
export function stageRows(order: Order) {
  const events = new Map(order.timeline.map(event => [event.status, event.occurredAt]));
  const rows: [Order["status"], string][] = stages.map(([id, label]) => [id, label]);
  if (order.status === "CANCELLED") rows.push(["CANCELLED", "Cancelled"]);
  return rows.filter(([id]) => order.status !== "CANCELLED" || events.has(id)).map(([id, label]) => ({
    id, label, at: events.get(id), current: id === order.status && events.has(id) && id !== "DELIVERED",
    complete: events.has(id) && (id !== order.status || id === "DELIVERED"),
  }));
}

export function deliveryClock(order: Order, now: number) {
  if (order.status === "CANCELLED" || order.status === "DELIVERED" || !order.simulationDueAt) return null;
  return Math.max(0, Math.ceil((Date.parse(order.simulationDueAt) - now) / 1000));
}

export function latestOrder(previous: Order | undefined, next: Order) {
  if (!previous || previous.orderId !== next.orderId) return next;
  if (previous.status === "CANCELLED" || previous.status === "DELIVERED") return previous;
  return next.timeline.length < previous.timeline.length ? previous : next;
}
