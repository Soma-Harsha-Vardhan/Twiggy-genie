import type { Cart, Event, Tool } from "../src/chat/contracts.js";

export type Trace = Extract<Event, { type: "tool" }>;
const labels: Record<Tool, string> = {
  search_restaurants: "Finding matches", get_menu: "Checking menu", add_to_cart: "Updating cart",
  view_cart: "Checking cart", preview_order: "Reviewing totals", place_order: "Checking approval",
  track_order: "Tracking order", cancel_order: "Checking cancellation",
};
export type Planning = Extract<Event, { type: "planning" }>["receipt"];
const names = { gemini: "Gemini", groq: "Groq", rules: "Local rules", clarification: "Local rules" };

export function PlanDetails({ plan }: { plan: Planning }) {
  return <details className="plan">
    <summary>{names[plan.route]} · {plan.duration} ms</summary>
    <div>{plan.attempts} provider {plan.attempts === 1 ? "attempt" : "attempts"} · {plan.tokens ?? "unknown"} tokens</div>
    {plan.providers.length > 0 && <div>Attempted {plan.providers.map(v => names[v]).join(" → ")}</div>}
    {plan.reason && <div>Reason · {plan.reason.replaceAll("_", " ")}</div>}
  </details>;
}

export function Activity({ trace, busy, planning, background }: {
  trace: Trace[]; busy: boolean; planning: Planning | undefined; background: number;
}) {
  const last = trace.at(-1);
  return <details className="trace"><summary>{planning && names[planning.route] + " · "}Tool activity{last && " · " + labels[last.name]}
    {busy ? <span className="loading" role="status"> · Working…</span> :
      last?.phase === "finish" && " · " + last.duration + " ms"}</summary>
    <ol>{trace.slice().reverse().map((t,i) =>
      <li key={i}><b>{labels[t.name]}</b> <code>{t.name}</code>
        <div>{t.inputs}</div>
        {t.phase === "start" ? "Started" : <><small>{t.outcome} · {t.duration} ms</small><div>{t.summary}</div></>}
      </li>)}
      <li>Background sync and tracking · {background} MCP {background === 1 ? "call" : "calls"}</li></ol>
  </details>;
}

export function Budget({ cart, saved }: { cart: Cart | undefined; saved: number }) {
  const active = cart?.constraints;
  const limits = [active?.priceBelow && "Under ₹" + active.priceBelow, active?.maxPrice && "Up to ₹" + active.maxPrice,
    active?.budget && "₹" + active.budget].filter(Boolean);
  const effective = cart?.budget ?? saved;
  return <div className="budget">
    <div className="row">Profile budget <b>₹{saved}</b></div>
    <div className="row">Request limit <b>{limits.join(" · ") || "None"}</b></div>
    <div className="row">Effective cart limit <b>₹{effective}</b></div>
    <div className="row">Cart total <b>₹{cart?.payable ?? 0}</b></div>
    <div className="row"><strong>Remaining</strong><strong>₹{cart?.remaining ?? saved} of ₹{effective}</strong></div>
    <progress aria-label="Remaining budget" max={Math.max(1, effective)} value={cart?.remaining ?? saved}/>
  </div>;
}
