import type { Offer, Receipt } from "../src/chat/contracts.js";
import type { Send } from "./cards.js";

type Props<T> = { data: T; active: boolean; send: Send };
export function DecisionPanel({ data, active, send }: Props<Receipt>) {
  const { counts: c, tradeoffs, revision, minutes, cap } = data;
  const rows: [string, number][] = [
    ["City menu", c.city], ["Open restaurants", c.open], ["Requested menu & ratings", c.target],
    ["Diet", c.diet], ["Allergen exclusions", c.exclusions], ["Spice preference", c.spice],
    ["Up to ₹" + cap + " for " + data.quantity, c.price],
    [minutes === undefined ? "All delivery times" : "Within " + minutes + " min", c.time],
  ];
  return <div className="decision">
    {tradeoffs.length > 0 && <>
      <small>Search only · Your cart limits stay in place</small>
      <div className="trade-grid">{tradeoffs.map((option, index) =>
        <article key={index}>
          <b>{[option.extraMinutes && "+" + option.extraMinutes + " min",
            option.extraRupees && "+₹" + option.extraRupees + " to cap"].filter(Boolean).join(" · ")}</b>
          <strong>{option.name}</strong>
          <small>{option.restaurant}</small>
          <span>₹{option.price} · {option.minutes} min · ★ {option.rating}</span>
          <small>{data.quantity} {data.quantity === 1 ? "portion" : "portions"} · Spice {option.spice}/5</small>
          <button disabled={!active} onClick={() => send({ kind: "adjust", revision, index })}>
            {active ? "Search with this change →" : "Previous search"}</button>
        </article>)}</div>
    </>}
    <details>
      <summary>Decision receipt · {c.time} of {c.city} dishes</summary>
      <small>Dishes remaining after each filter</small>
      <ol>{rows.map(([label, n]) => <li key={label}>
        <span>{label}</span><meter min="0" max={c.city || 1} value={n} aria-label={label}/><b>{n}</b>
      </li>)}</ol>
      <details>
        <summary>Which restaurants matched?</summary>
        <small>First filter that removed the last eligible dish</small>
        {data.venues.map(v => <div key={v.name} className="row"><span>{v.name}</span><b>{v.outcome}</b></div>)}
      </details>
      {active && <div className="chips">
        {data.canRaise && <button onClick={() => send({ kind: "message", text: "What if I increase my budget by ₹50?" })}>
          Try ₹50 more within profile</button>}
        {minutes !== undefined && <button onClick={() => send({ kind: "message", text: "What if I can wait another 10 minutes?" })}>
          Try 10 more minutes</button>}
      </div>}
    </details>
  </div>;
}

export function SavingsPanel({ data, active, send }: Props<Offer>) {
  return <section className="decision savings">
    <div className="row"><strong>₹{data.before} → ₹{data.after}</strong><b>{data.minutes} min ETA</b></div>
    <small>Same restaurant, dish names, portions, spice and dietary labels.</small>
    {data.changes.map(({ name, quantity, from, to }, i) => <article key={i}>
      <strong>{quantity} × {name}</strong>
      <div className="row"><span>Price each</span><b>₹{from.price} → ₹{to.price}</b></div>
      <div className="row"><span>Rating</span><span>★ {from.rating} → {to.rating}</span></div>
      <div className="row"><span>Prep time</span><span>{from.prep} → {to.prep} min</span></div>
      <small>Listing {from.id} → {to.id}</small>
    </article>)}
    {active ? <div className="chips">
      <button onClick={() => send({ kind: "applySavings", revision: data.revision })}>{data.includesAddition ? "Add with savings" : "Apply savings"} · Save ₹{data.before - data.after}</button>
      <button onClick={() => send({ kind: "decline" })}>Keep original</button>
    </div> : <small>Previous offer · Check again for current savings</small>}
  </section>;
}
