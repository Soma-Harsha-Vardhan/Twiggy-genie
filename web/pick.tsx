import { useEffect, useState } from "react";
import { decide, belongs, families, type Mood, typeOfDish } from "../src/chat/pick.js";
import type { Cart } from "../src/chat/contracts.js";
import type { Kitchens } from "../src/dining.js";
import { api } from "./api.js";
import { pickerOptions } from "./daypart.js";
import { FoodArt } from "./results.js";

export function Pick({
  cart,
  imported,
  busy,
  skip,
  setSkip,
}: {
  cart: Cart | undefined;
  imported: () => void;
  busy: boolean;
  skip: string[];
  setSkip: (x: string[]) => void;
}) {
  const [menu, load] = useState<Kitchens>(),
    [request, retry] = useState(0);
  const [mood, setMood] = useState<Mood>("balanced"),
    [wait, setWait] = useState(10),
    [qty, setQty] = useState(1),
    [priceFirst, save] = useState(false);
  const [pending, lock] = useState(false),
    [notice, say] = useState("");
  useEffect(() => {
    let here = true;
    load(undefined);
    say("");
    void api<Kitchens>("dining/browse")
      .then((m) => {
        if (here) load(m);
      })
      .catch(() => {
        if (here) say("The menu didn’t load.");
      });
    return () => {
      here = false;
    };
  }, [request]);
  if (!menu || !cart)
    return (
      <section className="page">
        <p>{notice || "Checking today’s menu…"}</p>
        {notice && <button onClick={() => retry(request + 1)}>Retry</button>}
      </section>
    );
  const { preview, dishes } = pickerOptions(menu, cart, qty);
  const all = dishes.map((d) => ({ ...d, etaMinutes: d.eta, totalPrice: d.total }));
  const keys = [...new Set([...skip, ...families.filter((f) => all.some((d) => belongs(d.name, f)))])];
  const result = decide(all, mood, skip, wait, priceFirst);
  const d = result?.winner;
  const toggle = (key: string) => {
    setSkip(skip.includes(key) ? skip.filter((k) => k !== key) : [...skip, key]);
    say("");
  };
  async function clearOldCart() {
    if (!preview || busy || pending || !cart?.restaurant) return;
    if (
      !window.confirm(
        "Clear the ₹" +
          cart.payable +
          " cart from " +
          cart.restaurant.name +
          " and reset its request limits? Your profile stays the same. No dish will be added.",
      )
    )
      return;
    lock(true);
    try {
      await api("cart", undefined, "DELETE");
      say("Previous cart cleared. Check the updated pick before adding.");
      imported();
    } catch (e) {
      say(e instanceof Error ? e.message : "Could not clear the cart. Please refresh it.");
    } finally {
      lock(false);
    }
  }
  async function add() {
    if (preview || !d || pending || busy) return;
    lock(true);
    say("");
    try {
      await api("cart/items", { dishId: d.id, quantity: qty });
      say("Added " + qty + " × " + d.name + " to your cart.");
      imported();
    } catch (e) {
      say(e instanceof Error ? e.message : "Could not add this pick. Check your cart.");
    } finally {
      lock(false);
    }
  }
  return (
    <section className="page pick-page">
      <div className="eyebrow">One dish · Your call</div>
      <h1>
        Pick <i>for me</i>
      </h1>
      <p>How long would you wait for a better match? Slide to compare with the fastest dish.</p>
      {preview && cart.restaurant && (
        <div className="pick-city">
          <div>
            <b>
              Previewing {cart.delivery.city} picks up to ₹{cart.budget}
            </b>
            <p>
              Your ₹{cart.payable} cart is from {cart.restaurant.name} in {cart.restaurant.city}. Switch back in
              your profile to keep ordering there, or clear that cart to add a local dish. Clearing also resets
              its request limits.
            </p>
          </div>
          <button disabled={pending || busy} onClick={clearOldCart}>
            Clear {cart.restaurant.city} cart
          </button>
        </div>
      )}
      <fieldset disabled={busy || pending} className="pick-grid">
        <div className="pick-form">
          <h3>What sounds good?</h3>
          <div className="pick-switch">
            {(["balanced", "comfort", "filling"] as const).map((m, i) => (
              <button key={m} aria-pressed={mood === m} onClick={() => setMood(m)}>
                {["Anything", "Comfort", "Hearty"][i]}
              </button>
            ))}
          </div>
          <div className="row">
            <label>
              Priority
              <select value={priceFirst ? "save" : "stars"} onChange={(e) => save(e.target.value === "save")}>
                <option value="stars">Best rating</option>
                <option value="save">Lowest price</option>
              </select>
            </label>
            <label>
              Portions
              <select value={qty} onChange={(e) => setQty(Number(e.target.value))}>
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="patience">
            <span className="row">
              Extra wait <b>{wait ? "Up to " + wait + " min" : "Fastest only"}</b>
            </span>
            <input
              aria-label="Extra wait in minutes"
              type="range"
              min="0"
              step="5"
              max="30"
              value={wait}
              onChange={(e) => setWait(+e.target.value)}
            />
          </label>
          <div className="row">
            <h3>Skip today</h3>
            {skip.length > 0 && <button onClick={() => setSkip([])}>Reset skips</button>}
          </div>
          <div className="pick-skip">
            {keys.map((k) => (
              <button key={k} onClick={() => toggle(k)} aria-pressed={skip.includes(k)}>
                {skip.includes(k) ? "× " : ""}
                {k}
              </button>
            ))}
          </div>
          <small>
            Skips match dish names in this picker. Set allergies in your profile. Mood is estimated from dish
            names.
          </small>
        </div>
        <div aria-live="polite" className="pick-decision">
          {result && d ? (
            <>
              <div className="pick-top">
                <div>
                  <div className="eyebrow">Genie’s pick</div>
                  <h2>{d.name}</h2>
                  <p>{d.venue}</p>
                </div>
                <FoodArt name={d.name} />
              </div>
              <div className="pick-stats">
                <div>
                  For {qty}
                  <b>₹{d.total}</b>
                </div>
                <div>
                  Delivery<b>{d.eta} min</b>
                </div>
                <div>
                  Rating<b>★ {d.rating}</b>
                </div>
              </div>
              <div className="pick-reason">
                <b>Why this one?</b>
                <p>{result.reason}</p>
                <small>
                  {result.considered} of {result.eligible} eligible listings within your window ·{" "}
                  {result.fastest.eta}–{result.fastest.eta + wait} min
                </small>
                {result.trade && <p>{result.trade}</p>}
              </div>
              <small>
                {d.diet} · Spice {d.spice}/5 · Listed allergens ·{" "}
                {d.allergens.join(", ").replaceAll("_", " ") || "None listed"}
              </small>
              {preview ? (
                <b>Preview only · {cart.delivery.city}</b>
              ) : (
                <button className="primary" onClick={add}>
                  {pending ? "Adding…" : "+ Add " + qty + " · ₹" + d.total}
                </button>
              )}
              <button className="pass" onClick={() => toggle(typeOfDish(d.name))}>
                Skip {typeOfDish(d.name)} and pick again →
              </button>
            </>
          ) : (
            <>
              <h2>No match yet</h2>
              <p>
                {!preview && cart.restaurant && (
                  <>
                    Your cart is limited to {cart.restaurant.name} with ₹{cart.remaining} remaining.{" "}
                  </>
                )}
                {all.length
                  ? "Try another mood or remove a skip."
                  : qty > 1
                    ? "Try fewer portions."
                    : "No dish fits the current budget and restrictions."}
              </p>
              {(qty > 1 || mood !== "balanced" || skip.length > 0) && (
                <button
                  className="primary"
                  onClick={() => {
                    setQty(1);
                    setMood("balanced");
                    setSkip([]);
                  }}
                >
                  Reset portions, mood and skips
                </button>
              )}
            </>
          )}
        </div>
      </fieldset>
      {notice && (
        <p className="pick-note" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
