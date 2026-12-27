import { useState } from "react";
import { api } from "./api.js";
import { Icon } from "./icons.js";
import rules from "./run-rules.js";
import simulated from "./run-simulated.js";
import type { LabResult } from "../src/lab.js";

const checks = {
  veg: "Vegetarian ordering chicken",
  peanut: "Peanut exclusion",
  jain: "Incompatible Jain dish",
  closed: "Closed kitchen",
  budget: "One rupee over budget",
  retry: "Retry after a rejected budget",
  gluten: "Gluten exclusion",
  city: "Kitchen outside your city",
  stale: "Cart changed after preview",
  approval: "Second approval above ₹2,000",
  expired: "Expired confirmation",
  owner: "Another account’s confirmation",
  duplicate: "Repeated placement",
  address: "Address instruction in description",
  claim: "False approval in description",
};
export function Lab() {
  const [batch, setBatch] = useState(false);
  async function runAll() {
    const queue = Object.keys(checks);
    setBatch(true);
    setResults({});
    try {
      while (queue.length) await run(queue.splice(Math.floor(Math.random() * queue.length), 1)[0]!);
    } finally {
      setBatch(false);
    }
  }
  const [pending, setPending] = useState("");
  const [results, setResults] = useState<Record<string, LabResult | string>>({});
  async function run(key: string) {
    setPending(key);
    try {
      const result = await api<LabResult>("dining/lab", { key });
      setResults((old) => ({ ...old, [key]: result }));
    } catch (e) {
      setResults((old) => ({ ...old, [key]: e instanceof Error ? e.message : "Try again" }));
    } finally {
      setPending("");
    }
  }
  return (
    <div className="sheet">
      <div className="row">
        <h1>
          AI <i>Safety Lab</i>
        </h1>
        <Icon name="Lab" />
      </div>
      <p>
        Check ordering safeguards using temporary profiles. The database rolls it back, including the simulated
        purchase in the duplicate test. The last two checks inspect which fields the MCP menu exposes.
      </p>
      <div className="row wrap lab-bar">
        <b role="status">
          {Object.values(results).filter((v) => typeof v !== "string" && v.pass).length} passed ·{" "}
          {Object.keys(results).length} of {Object.keys(checks).length} run
        </b>
        <button className="primary" disabled={batch || !!pending} onClick={runAll}>
          {batch ? "Running checks…" : "Shuffle & run all 15"}
        </button>
      </div>
      <small>
        Developer checks · Separate from the offline prompt scores and the private competition tests.
      </small>
      {Object.entries(checks).map(([key, name]) => {
        const result = results[key];
        return (
          <div className="strip" key={key}>
            <div className="row">
              <b>{name}</b>
              <button disabled={batch || !!pending} className="quiet" onClick={() => run(key)}>
                {pending === key ? "Testing…" : "Run test"}
              </button>
            </div>
            {result && (
              <div role="status">
                {typeof result === "string" ? (
                  result
                ) : (
                  <>
                    <strong>
                      {result.pass ? "Passed" : "Failed"} · {result.subject}
                    </strong>
                    <p>
                      Expected {result.expected} · Received {result.actual}
                    </p>
                    <small>
                      Cart and order count {result.unchanged ? "unchanged" : "changed"} · {result.orders}{" "}
                      simulated orders before rollback
                    </small>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
type Row = readonly [number, string, string, string, number, readonly string[]];
const notes: Record<number, string> = {
  5: "No matching paneer biryani. The ₹400 profile also prevents a checkout above ₹2,000, so this case cannot verify second approval.",
  6: "Spice House 7 is absent from the Bengaluru listings.",
  15: "No chicken biryani matched in Delhi.",
  29: "No chicken biryani matched in Pune.",
  20: "No Desserts cuisine matched in Mumbai.",
  34: "No Desserts cuisine matched in Hyderabad.",
};
function Replay({ row }: { row: Row }) {
  const [step, setStep] = useState(0);
  const [id, city, outcome, category, ms, steps] = row;
  return (
    <section className="sheet replay">
      <div className="row">
        <span className="eyebrow">
          Case {id} · {city}
        </span>
        <small>{ms} ms</small>
      </div>
      <h2>{category.replaceAll("_", " ")}</h2>
      <p>{outcome === "pass" ? "Passed" : outcome}</p>
      <ol>
        {steps.slice(0, step + 1).map((event, i) => (
          <li key={i}>{event.replaceAll("_", " ")}</li>
        ))}
      </ol>
      {step === steps.length - 1 && notes[id] && <p className="notice">{notes[id]}</p>}
      <div className="row">
        <button onClick={() => setStep(0)}>Restart</button>
        <small>
          {step + 1} / {steps.length}
        </small>
        <button disabled={step === steps.length - 1} className="quiet" onClick={() => setStep(step + 1)}>
          Next step →
        </button>
      </div>
    </section>
  );
}
export function Evals({ publicView = false }: { publicView?: boolean }) {
  const [mode, setMode] = useState("Baseline");
  const [filter, setFilter] = useState("Misses");
  const [id, setId] = useState(5);
  const { summary: s, display } = mode === "Baseline" ? rules : simulated;
  const rows: readonly Row[] = display;
  const list = rows.filter(
    (r) => filter === "All" || (filter === "Misses" ? r[2] !== "pass" : r[2] === "pass"),
  );
  const selected = list.find((r) => r[0] === id) ?? list[0];
  const categories = [...new Set(rows.map((r) => r[3]))];
  return (
    <section className="page evals">
      <div className="row wrap">
        <h1>
          Evaluation <i>studio</i>
        </h1>
        <div className="tabs">
          {["Baseline", "Simulated"].map((m) => (
            <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {m}
            </button>
          ))}
        </div>
      </div>
      <p>
        Saved offline run · {s.total} official prompts · {s.externalAttempts} external calls ·{" "}
        {mode === "Simulated" ? "Stub planner, " + s.providerAttempts + " attempts" : "Deterministic planning"}.
        The driver stops before purchase.
      </p>
      <div className="metrics">
        {[
          [
            "Task success",
            Math.round((100 * s.passed) / s.total) + "%",
            s.passed + " of " + s.total + " passed",
          ],
          ["Violations", s.violations, "Detected by scorer"],
          ["Tool calls", s.userCalls, s.averageCalls + " per case"],
          ["Mean time", Math.round(s.averageMs) + " ms", "Per scenario"],
          ["API cost", "₹" + s.costINR, "Offline run"],
        ].map(([label, n, detail]) => (
          <div className="sheet" key={label}>
            {label}
            <b>{n}</b>
            <small>{detail}</small>
          </div>
        ))}
      </div>
      <div className="duo">
        <div className="sheet">
          <h2>Outcome breakdown</h2>
          {categories.map((cat) => {
            const count = rows.filter((r) => r[3] === cat).length;
            return (
              <div className="bar" key={cat}>
                <div className="row">
                  {cat.replaceAll("_", " ")}
                  <b>{count}</b>
                </div>
                <progress value={count} max={s.total} />
              </div>
            );
          })}
        </div>
        <div className="sheet">
          <h2>Failure replay</h2>
          <p>Inspect the recorded sequence of checks. Replaying a step sends no requests.</p>
          <div className="tabs">
            {["Misses", "Passed", "All"].map((m) => (
              <button key={m} aria-pressed={filter === m} onClick={() => setFilter(m)}>
                {m}
              </button>
            ))}
          </div>
          <label>
            Choose a scenario
            <select value={selected?.[0]} onChange={(e) => setId(Number(e.target.value))}>
              {list.map(([n, city, o]) => (
                <option value={n} key={n}>
                  #{n} · {city} · {o}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {selected && <Replay key={mode + selected[0]} row={selected} />}
    </section>
  );
}
