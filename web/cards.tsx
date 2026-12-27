import {Arrival} from "./arrival.js";
import {ShareSummary,type Bill} from "./bill.js";
import type { Action, Cart, Review } from "../src/chat/contracts.js";

export type Send = (a: Action) => void;
export function Basket({ cart, send }: { cart: Cart | undefined; send: Send }) {
  if (!cart) return <p>Waiting for your cart…</p>;
  const c = cart.constraints;
  const labels = [
    c.diet, c.allergens?.length ? "No " + c.allergens.join(", ") : "",
    c.minSpiceLevel !== undefined ? "Spice ≥ " + c.minSpiceLevel : "",
    c.maxSpiceLevel !== undefined ? "Spice ≤ " + c.maxSpiceLevel : "",
    c.maxEtaMinutes !== undefined ? "Within " + c.maxEtaMinutes + " min" : "",
  ].filter(Boolean);
  const limits = Object.keys(c).length > 0 && <div className="cart-request">
    <strong>Active request · ₹{cart.budget} max</strong>
    {labels.length > 0 && <div>{labels.join(" · ")}</div>}
    {!cart.items.length && <button onClick={() => send({ kind: "clear" })}>Clear cart limits</button>}
  </div>;
  if (!cart.items.length) return <>{limits}<div className="empty">
    <svg width="82" height="70" viewBox="0 0 88 74" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
      <path d="M15 25L9 65Q45 74 79 65L73 25Z" fill="#ffebd1" strokeLinejoin="round"/>
      <path d="M29 32V20C29-2 59-2 59 20V32M35 46Q44 56 53 46" strokeLinecap="round"/>
    </svg>
    <h3>Ready when you are</h3><p>Ask Genie or browse a menu to add a dish.</p></div></>;
  return <>
    {limits}
    <h3>{cart.restaurant?.name}</h3>
    {cart.items.map(({ dishId, quantity, name, lineTotal }, i) =>
      <article key={dishId} className="line">
        <div className="row"><b>{i + 1}. {name}</b><strong>₹{lineTotal}</strong></div>
        <div className="row"><div className="step">
          <button aria-label={(quantity === 1 ? "Remove last portion of " : "Decrease ") + name}
            title={quantity === 1 ? "Remove this dish" : "Decrease quantity"}
            onClick={() => send(quantity === 1 ? { kind: "remove", dishId } : { kind: "set", dishId, quantity: quantity - 1 })}>−</button>
          {quantity}
          <button aria-label={"Increase " + name} disabled={quantity >= 20} onClick={() => send({ kind: "set", dishId, quantity: quantity + 1 })}>+</button></div>
          <button onClick={() => send({ kind: "remove", dishId })}>Remove</button></div>
        <div className="row">{(["cheaper", "milder"] as const).map(mode =>
          <button key={mode} onClick={() => send({ kind: "swap", mode, dishId })}>Find {mode}</button>)}</div>
      </article>)}
    <button onClick={() => send({ kind: "clear" })}>Clear cart</button>
    {cart.restaurant && cart.restaurant.city !== cart.delivery.city
      ? <div role="alert">This cart is from {cart.restaurant.city}. Delivery to {cart.delivery.city} is unavailable.</div>
      : <div className="row">Delivery estimate <b>{cart.delivery.etaMinutes} min</b></div>}
    {!cart.safety.allowed && cart.safety.code !== "CITY_MISMATCH" && <p role="alert">{cart.safety.message}</p>}
  </>;
}

export function Quote({ view, send, bill }: { view: Review; send: Send; bill:Bill|undefined }) {
  const { cart, stage, revision, expiresAt } = view;
  return <article className="quote">
    <small>{stage === 2 ? "Second approval required" : view.requiresSecondConfirmation ? "Review · 1 of 2 approvals" : "Review simulated order"}</small>
    <h3>{cart.restaurant?.name}</h3>
    {cart.items.map(l => <div key={l.dishId} className="row">{l.quantity} × {l.name}<b>₹{l.lineTotal}</b></div>)}
    <div className="row total"><b>Payable ₹{cart.payable}</b>{cart.delivery.etaMinutes} min</div>
    <Arrival minutes={cart.delivery.etaMinutes}/>
    {bill&&<ShareSummary bill={bill}/>}
    <p>Expires at {new Date(expiresAt).toLocaleTimeString()}. No real payment.</p>
    <div className="row"><button onClick={() => send({ kind: "decline" })}>Decline</button>
      <button className="primary" onClick={() => send({ kind: "approve", revision, stage, amount: cart.payable })}>
        {stage === 2 ? "Confirm again" : "Confirm"} ₹{cart.payable}</button></div>
  </article>;
}
