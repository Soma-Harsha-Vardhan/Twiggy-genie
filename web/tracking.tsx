import { useEffect, useState } from "react";
import type { Order } from "../src/chat/contracts.js";
import type { Send } from "./cards.js";
import { deliveryClock, stageRows } from "./timeline.js";
import "./tracking.css";

const icons = {
  PLACED: "M6 5H4v16h16V5h-2M9 3h6v4H9zM8 12h8M8 16h5",
  ACCEPTED: "M3 10v11h18V10M2 10l3-7h14l3 7q-2 4-5 0q-2 4-5 0q-3 4-5 0q-3 4-5 0M9 16l2 2 4-4",
  PREPARING: "M3 12h18l-1 9H4zM1 14h2m18 0h2M7 9C3 6 10 5 7 2m5 7c-4-3 3-4 0-7m5 7c-4-3 3-4 0-7",
  OUT_FOR_DELIVERY: "M2 5h12v12H8m6-9h5l3 5v4h-1m-7 0h1M3 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0m12 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M1 9h7m-6 3h4",
  DELIVERED: "M2 11l10-9 10 9M5 9v12h14V9m-11 5 3 3 5-6",
  CANCELLED: "M4 4l16 16M4 20 20 4",
};
const updates = {
  PLACED: "Your order is in. Waiting for the restaurant to accept it.",
  ACCEPTED: "The restaurant has accepted your order. Preparation is next.",
  PREPARING: "Your food is being prepared. Cancellation has closed.",
  OUT_FOR_DELIVERY: "Your order is out for delivery. I’ll let you know when it arrives.",
  DELIVERED: "Your simulated delivery is complete. Enjoy your meal!",
  CANCELLED: "Your order was cancelled. There will be no further delivery updates.",
};
const clock = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", second: "2-digit",
});
function time(iso: string | number) { return clock.format(new Date(iso)); }

function Countdown({ order, offset }: { order: Order; offset: number }) {
  // Advance the displayed clock only. A timer must never change the order state.
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = deliveryClock(order, Date.now() + offset);
  if (seconds === null) return <b>Waiting for an update</b>;
  return <b>{seconds === 0 ? "Checking status…" :
    Math.floor(seconds / 60) + "m " + String(seconds % 60).padStart(2, "0") + "s left"}</b>;
}

export function Tracking({ order, send, paused, offset }: { order: Order; send: Send; paused: boolean; offset: number }) {
  const { status, delivery, items, restaurant, payable } = order;
  const finished = status === "CANCELLED" || status === "DELIVERED";
  const original = Date.parse(order.createdAt) + delivery.etaMinutes * 60000;
  const portions = items.reduce((n, item) => n + item.quantity, 0);
  return <article className="tracking" aria-label="Order tracking">
    <div className="tracking-head">
      <div className="row">
        <small>Simulated order · {order.orderId.slice(0, 8)}</small>
        <span className={"state " + (status === "CANCELLED" ? "cancelled" : "")}>{status.replaceAll("_", " ")}</span>
      </div>
      <h2>{restaurant.name}</h2>
      <p role="status">{updates[status]}</p>
    </div>
    <div className="clocks">
      <div><small>Original delivery estimate</small><b>{delivery.etaMinutes} min</b><span>By {time(original)} IST</span></div>
      <div><small>Accelerated simulation</small>
        {finished ? <b>{status === "DELIVERED" ? "Delivered" : "Cancelled"}</b> : <Countdown order={order} offset={offset}/>}
        <span>{finished ? "At " + time(order.lastStatusChange) : order.simulationDueAt ? "Due " + time(order.simulationDueAt) : "Awaiting schedule"} IST</span>
      </div>
    </div>
    <ol className="timeline" aria-label="Order events in Indian Standard Time">
      {stageRows(order).map(({ id, label, at, current, complete }) =>
        <li key={id} className={complete ? "done" : current ? "now" : "future"} aria-current={current ? "step" : undefined}>
          <span className="milestone">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d={icons[id]}/></svg>
            {complete && <span className="check" aria-label="Completed">✓</span>}
          </span>
          <b>{label}</b>{at ? <time dateTime={at}>{time(at)}</time> : <small>Pending</small>}
        </li>)}
    </ol>
    <details className="receipt"><summary>{portions} {portions === 1 ? "portion" : "portions"} · ₹{payable} · Order summary</summary>
      {items.map(i => <div key={i.dishId} className="row"><span>{i.quantity} × {i.name} · ₹{i.unitPrice} each</span><b>₹{i.lineTotal}</b></div>)}
      <div className="row"><b>Order total</b><strong>₹{payable}</strong></div>
    </details>
    <div className="tracking-foot">
      <small>{paused && !finished ? "Updates paused. Refresh for current eligibility." : order.canCancel ?
        "You can cancel until preparation starts." : finished ? "This order is closed." : "Cancellation closed when preparation started."}</small>
      {!finished && <div className="row">
        <button onClick={() => send({ kind: "track", orderId: order.orderId })}>Refresh status</button>
        {order.canCancel && !paused && <button onClick={() => send({ kind: "cancel", orderId: order.orderId })}>Cancel order</button>}
      </div>}
    </div>
  </article>;
}
