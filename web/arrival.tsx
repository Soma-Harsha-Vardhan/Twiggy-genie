import { useEffect, useState } from "react";

const ist = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
export function deliveryWindow(now: number, minutes: number, deadline: string) {
  const day = 86400000,
    offset = 330 * 60000;
  const eta = now + minutes * 60000;
  const nextDay = (v: number) => Math.floor((v + offset) / day) > Math.floor((now + offset) / day);
  const format = (v: number) => ist.format(v) + (nextDay(v) ? " tomorrow" : "");
  if (!deadline) return { eta: format(eta) };
  const [h, m] = deadline.split(":").map(Number);
  let target = Math.floor((now + offset) / day) * day - offset + (h! * 60 + m!) * 60000;
  if (target < now - 60000) target += day;
  return {
    eta: format(eta),
    slack: Math.floor((target - eta) / 60000),
    latest: format(target - minutes * 60000),
    tomorrow: nextDay(target),
  };
}

export function Arrival({ minutes }: { minutes: number }) {
  const [when, by] = useState("");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);
  const result = deliveryWindow(now, minutes, when);
  return (
    <section className="arrive">
      <b>Order now · ETA {result.eta} IST</b>
      <details>
        <summary>Will it arrive in time?</summary>
        <label>
          Need it by (IST)
          <input
            aria-label="Need it by (IST)"
            type="time"
            value={when}
            onChange={(e) => {
              setNow(Date.now());
              by(e.target.value);
            }}
          />
        </label>
        {result.slack !== undefined && (
          <p role="status" className={result.slack < 0 ? "late" : ""}>
            {result.tomorrow ? "Tomorrow · " : ""}
            {result.slack < 0
              ? "About " + -result.slack + " min late. Try a faster dish."
              : result.slack + " min to spare. Order by " + result.latest + "."}
          </p>
        )}
        <small>Estimate only. Checkout limits stay unchanged.</small>
      </details>
    </section>
  );
}
