import { useEffect, useState } from "react";
import { api, type User } from "./api.js";
import type { Kitchens } from "../src/dining.js";
type HistoryRow = {
  id: string;
  restaurant: { name: string };
  createdAt: string;
  payable: number;
  items: { name: string; quantity: number }[];
  status: string;
  delivery: { etaMinutes: number };
};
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
            {incident === 0 ? "Same kitchen" : "Other kitchens"} · within {limit} min and ₹{original.price} · your
            profile restrictions apply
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
export function Orders({ track, user }: { track: (id: string) => void; user: User }) {
  const [list, setList] = useState<HistoryRow[]>();
  const [page, setPage] = useState(1);
  const [rescue, setRescue] = useState(false);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let alive = true;
    setError(false);
    setList(undefined);
    const load = () =>
      api<HistoryRow[]>("orders?page=" + page + "&limit=10")
        .then((data) => {
          if (alive) {
            setList(data);
            setError(false);
          }
        })
        .catch(() => {
          if (alive) setError(true);
        });
    if (!rescue) void load();
    const timer = setInterval(() => {
      if (!document.hidden && !rescue) void load();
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
          <p>
            Simulated orders · {user.accountType === "evaluation" ? "Current demo" : "Your account"} · Updates
            every 15 seconds
          </p>
          {error ? (
            <button onClick={() => setRefresh(refresh + 1)}>History unavailable · Retry</button>
          ) : !list ? (
            <p>Loading…</p>
          ) : !list.length ? (
            <div className="sheet">
              <h2>{page === 1 ? "No orders yet" : "End of history"}</h2>
              <p>Confirmed checkouts appear here.</p>
            </div>
          ) : (
            list.map((order) => (
              <div className="sheet" key={order.id}>
                <div className="row wrap">
                  <h2>{order.restaurant.name}</h2>
                  <strong>{order.status.replaceAll("_", " ")}</strong>
                </div>
                <div>{order.items.map((d) => d.quantity + " × " + d.name).join(" · ")}</div>
                <p>
                  {new Date(order.createdAt).toLocaleString()} · Original ETA {order.delivery.etaMinutes} min
                </p>
                <div className="row">
                  <b>₹{order.payable}</b>
                  <button className="quiet" onClick={() => track(order.id)}>
                    View timeline →
                  </button>
                </div>
              </div>
            ))
          )}
          <div className="row">
            {page > 1 && <button onClick={() => setPage(page - 1)}>← Previous</button>}
            {list?.length === 10 && <button onClick={() => setPage(page + 1)}>Next →</button>}
          </div>
        </>
      )}
    </section>
  );
}
