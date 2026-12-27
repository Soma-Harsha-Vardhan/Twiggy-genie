import type { Cart, Event, Tool } from "../src/chat/contracts.js";

export type Trace = Extract<Event, { type: "tool" }>;
const labels: Record<Tool, string> = {
  search_restaurants: "Finding matches",
  get_menu: "Checking menu",
  add_to_cart: "Updating cart",
  view_cart: "Checking cart",
  preview_order: "Reviewing totals",
  place_order: "Checking approval",
  track_order: "Tracking order",
  cancel_order: "Checking cancellation",
};
export type Planning = Extract<Event, { type: "planning" }>["receipt"];
const names = { gemini: "Gemini", groq: "Groq", rules: "Server checks", clarification: "Server checks" };

export function PlanDetails({ plan }: { plan: Planning }) {
  return (
    <details className="plan">
      <summary>
        {names[plan.route]} · {plan.duration} ms
      </summary>
      <div>
        {plan.attempts} provider {plan.attempts === 1 ? "attempt" : "attempts"} · {plan.tokens ?? "unknown"}{" "}
        tokens
      </div>
      {plan.providers.length > 0 && <div>Attempted {plan.providers.map((v) => names[v]).join(" → ")}</div>}
      {plan.reason && <div>Reason · {plan.reason.replaceAll("_", " ")}</div>}
    </details>
  );
}

export function Activity({
  trace,
  busy,
  planning,
  background,
}: {
  trace: Trace[];
  busy: boolean;
  planning: Planning | undefined;
  background: number;
}) {
  if (!trace.length && !planning && !busy) return null;
  return (
    <details className="trace">
      <summary>
        {busy ? "Genie" : "Behind this answer"}
        {busy ? (
          <span className="loading" role="status">
            {" "}
            · Working…
          </span>
        ) : (
          planning && (["gemini", "groq"].includes(planning.route)
            ? " · " + names[planning.route] : planning.attempts ? " · AI fallback" : " · Server")
        )}
      </summary>
      {planning && <p>{planning.attempts
        ? "AI interprets questions. Genie checks menu and order data with tools."
        : "No model was called. Greetings, order controls and some searches stay on the server."}</p>}
      {planning && <PlanDetails plan={planning} />}
      <ol>
        {trace
          .slice()
          .reverse()
          .map((t, i) => (
            <li key={i}>
              <b>{labels[t.name]}</b> <code>{t.name}</code>
              <div>{t.inputs}</div>
              {t.phase === "start" ? (
                "Started"
              ) : (
                <>
                  <small>
                    {t.outcome} · {t.duration} ms
                  </small>
                  <div>{t.summary}</div>
                </>
              )}
            </li>
          ))}
        <li>
          Background sync and tracking · {background} MCP {background === 1 ? "call" : "calls"}
        </li>
      </ol>
    </details>
  );
}

export function Budget({ cart, saved }: { cart: Cart | undefined; saved: number }) {
  const active = cart?.constraints;
  const limits = [
    active?.priceBelow && "Under ₹" + active.priceBelow,
    active?.maxPrice && "Up to ₹" + active.maxPrice,
    active?.budget && "₹" + active.budget,
  ].filter(Boolean);
  const effective = cart?.budget ?? saved;
  return (
    <div className="budget">
      <div className="row">
        Profile budget <b>₹{saved}</b>
      </div>
      <div className="row">
        Request limit <b>{limits.join(" · ") || "None"}</b>
      </div>
      <div className="row">
        Effective cart limit <b>₹{effective}</b>
      </div>
      <div className="row">
        Cart total <b>₹{cart?.payable ?? 0}</b>
      </div>
      <div className="row">
        <strong>Remaining</strong>
        <strong>
          ₹{cart?.remaining ?? saved} of ₹{effective}
        </strong>
      </div>
      <progress aria-label="Remaining budget" max={Math.max(1, effective)} value={cart?.remaining ?? saved} />
    </div>
  );
}
