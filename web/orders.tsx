import { useEffect, useState } from "react";
import { api, orderPage, type User } from "./api.js";
import type { Kitchens } from "../src/dining.js";
import { NextMeal, type HistoryRow } from "./nextmeal.js";
import type { Cart } from "../src/chat/contracts.js";
const events = [
  "Dish unavailable",
  "Kitchen delay",
  "Rider reassigned",
  "Deadline missed",
  "Restaurant rejected",
];
function Rescue() {
  const [menu, setMenu] = useState<Kitchens>();
  const [incident, setIncident] = useState(0);
  const [chosen, setChosen] = useState("");
  const [log, setLog] = useState("");
  const [limit, setLimit] = useState(40);
  const [error, setError] = useState(false);
  useEffect(() => {
    api<Kitchens>("dining/browse")
      .then(setMenu)
      .catch(() => setError(true));
  }, []);
  const dishes =
    menu
      ?.filter((k) => k.open)
      .flatMap((k) => k.dishes.map((d) => ({ ...d, venue: k.name })))
      .sort((a, b) => a.eta - b.eta) ?? [];
  const original = dishes.find((d) => d.id === chosen) ?? dishes[0];
  if (!original)
    return <p className="sheet">{error ? "Menu unavailable." : menu ? "No eligible dishes." : "Loading…"}</p>;
  const delay = [0, 12, 5, Math.max(1, limit - original.eta + 8), 0][incident]!;
  const eta = original.eta + delay;
  const replacements = dishes
    .filter(
      (d) =>
        d.id !== original.id &&
        d.eta <= limit &&
        d.price <= original.price &&
        (incident === 0 ? d.venue === original.venue : d.venue !== original.venue),
    )
    .slice(0, 3);
  return (
    <div className="sheet">
      <h2>Genie Rescue</h2>
      <p>
        Practice on one sample order using today’s menu. This exercise stays in this tab and never edits a saved
        order.
      </p>
      <label>
        Sample dish
        <select
          value={original.id}
          onChange={(e) => {
            setChosen(e.target.value);
            setLog("");
          }}
        >
          {dishes.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} · {d.venue} · ₹{d.price} · {d.eta} min
            </option>
          ))}
        </select>
      </label>
      <div className="pair">
        <label>
          Incident
          <select
            value={incident}
            onChange={(e) => {
              setIncident(+e.target.value);
              setLog("");
            }}
          >
            {events.map((name, i) => (
              <option key={i} value={i}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Deadline (min)
          <input
            type="number"
            min={1}
            max={180}
            value={limit}
            onChange={(e) => {
              setLimit(Math.min(180, Math.max(1, +e.target.value)));
              setLog("");
            }}
          />
        </label>
      </div>
      <div className="notice">
        {events[incident]} ·{" "}
        {delay
          ? original.eta +
            " → " +
            eta +
            " min · " +
            (eta > limit ? "Outside your deadline" : "Within your deadline")
          : "Original dish cannot be fulfilled"}
      </div>
      {log ? (
        <>
          <strong role="status">{log}</strong>
          <button onClick={() => setLog("")}>Reset simulation</button>
        </>
      ) : (
        <>
          {delay > 0 && (
            <button
              className="quiet"
              onClick={() => setLog("Accepted the updated " + eta + " minute estimate in this simulation.")}
            >
              Accept updated ETA
            </button>
          )}
          <p>
            {incident === 0 ? "Same kitchen" : "Other kitchens"} · within {limit} min and ₹{original.price} ·
            your profile restrictions apply
          </p>
          {!replacements.length && <p>No eligible replacement. Your limits have been preserved.</p>}
          {replacements.map((d) => (
            <div className="row strip wrap" key={d.id}>
              <div>
                <b>{d.name}</b>
                <p>
                  {d.venue} · ₹{d.price} · {d.eta} min
                </p>
                <small>Listed allergens · {d.allergens.join(", ") || "None listed"}</small>
              </div>
              <button
                className="quiet"
                onClick={() =>
                  setLog(
                    "Simulated replacement approved · " +
                      d.name +
                      " · " +
                      d.venue +
                      " · ₹" +
                      d.price +
                      " · " +
                      d.eta +
                      " min",
                  )
                }
              >
                Approve swap
              </button>
            </div>
          ))}
          <button onClick={() => setLog("Sample order cancelled.")}>Cancel sample order</button>
        </>
      )}
    </div>
  );
}
export function Orders({
  track,
  user,
  cart,
  added,
  explore,
}: {
  track: (id: string) => void;
  user: User;
  cart: Cart | undefined;
  added: () => void;
  explore: () => void;
}) {
  const [list, setList] = useState<HistoryRow[]>();
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [rescue, setRescue] = useState(false);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [picked, pick] = useState("");
  useEffect(() => {
    if (rescue) return;
    let alive = true,
      reading = false;
    setError(false);
    setList(undefined);
    pick("");
    async function load() {
      if (reading || !alive) return;
      reading = true;
      try {
        const result = await orderPage<HistoryRow>(page);
        if (alive) {
          setList(result.data);
          setTotal(result.pagination.total);
          setPages(result.pagination.totalPages);
          setError(false);
        }
      } catch {
        if (alive) setError(true);
      } finally {
        reading = false;
      }
    }
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 15000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [page, rescue, refresh]);
  return (
    <section className="page">
      <div className="row wrap">
        <h1>
          Your <i>orders</i>
        </h1>
        <div className="tabs">
          <button
            aria-pressed={!rescue}
            onClick={() => {
              setRescue(false);
              setRefresh(refresh + 1);
            }}
          >
            History
          </button>
          <button aria-pressed={rescue} onClick={() => setRescue(true)}>
            Rescue simulator
          </button>
        </div>
      </div>
      {rescue ? (
        <Rescue />
      ) : (
        <>
          <div className="row wrap">
            <h2>Previous orders {list ? "· " + total : ""}</h2>
            <button className="quiet" onClick={explore}>
              Try something new
            </button>
          </div>
          <p>
            {user.accountType === "evaluation"
              ? "Quick demo only shows this session. Sign in to the same registered account to see past visits."
              : "All cities · Orders placed by this account, including cancellations."}{" "}
            Group purchases appear under the host.
          </p>
          {error && <button onClick={() => setRefresh(refresh + 1)}>History unavailable · Retry</button>}
          {!list ? (
            !error && <p>Loading…</p>
          ) : !list.length ? (
            <div className="sheet">
              <h2>No confirmed orders yet</h2>
              <p>A preview alone does not place an order. Check that you’re using the same account and site.</p>
            </div>
          ) : (
            list.map((order) => (
              <article className="sheet saved-order" key={order.id}>
                <div className="row wrap">
                  <h2>{order.restaurant.name}</h2>
                  <strong>{order.status.replaceAll("_", " ")}</strong>
                </div>
                <small>
                  {order.restaurant.city} ·{" "}
                  {new Date(order.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST · #
                  {order.id.slice(0, 8)}
                </small>
                {order.items.map((d) => (
                  <div className="row" key={d.dishId}>
                    <span>
                      {d.quantity} × {d.name}
                    </span>
                    <b>₹{d.lineTotal}</b>
                  </div>
                ))}
                <details>
                  <summary>Receipt & timeline · ₹{order.payable}</summary>
                  <small>Original delivery estimate · {order.delivery.etaMinutes} min</small>
                  {order.timeline.map((row) => (
                    <div className="row" key={row.status}>
                      <small>{row.status.replaceAll("_", " ")}</small>
                      <small>
                        {new Date(row.occurredAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                      </small>
                    </div>
                  ))}
                </details>
                <div className="row wrap">
                  <button className="quiet" onClick={() => pick(picked === order.id ? "" : order.id)}>
                    Check today’s price
                  </button>
                  {!["DELIVERED", "CANCELLED"].includes(order.status) && (
                    <button onClick={() => track(order.id)}>Track live →</button>
                  )}
                </div>
                {picked === order.id && (
                  <NextMeal old={order} cart={cart} added={added} close={() => pick("")} />
                )}
              </article>
            ))
          )}
          <div className="row">
            {page > 1 && <button onClick={() => setPage(page - 1)}>← Previous</button>}
            {page < pages && <button onClick={() => setPage(page + 1)}>Next →</button>}
          </div>
        </>
      )}
    </section>
  );
}
