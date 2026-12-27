import { useState } from "react";
import { shares } from "./daypart.js";
import type { Group } from "../src/dining.js";

export type Seat = { name: string; amount: number };
export type Bill = { version: number; total: number; count: number; seats: Seat[] };
export const groupSeats = (room: Group) =>
  [...room.members]
    .sort((a, b) => Number(b.host) - Number(a.host))
    .map((m) => ({
      name: m.alias,
      amount: m.item ? m.item.price * m.item.quantity : 0,
    }));
export function amounts(bill: Bill) {
  if (bill.count === 0) return bill.seats;
  return shares(bill.total, bill.count).map((amount, i) => ({
    amount,
    name: bill.seats.length === bill.count ? bill.seats[i]!.name : i ? "Friend " + i : "You",
  }));
}
export function validBill(bill: Bill | undefined, version: number, total: number) {
  return bill &&
    bill.total === total &&
    bill.version === version &&
    total > 0 &&
    (bill.count === 0 ? bill.seats.length >= 2 : bill.count >= 2 && bill.count <= 12) &&
    amounts(bill).reduce((sum, row) => sum + row.amount, 0) === total
    ? bill
    : undefined;
}
export function ShareSummary({ bill }: { bill: Bill }) {
  const rows = amounts(bill);
  const mine = rows[0]!.amount;
  return (
    <div className="share-summary">
      <div className="row">
        <b>Your share</b>
        <strong>₹{mine}</strong>
      </div>
      <div className="row">
        Others’ share <b>₹{bill.total - mine}</b>
      </div>
      <small>
        {rows.length} people · {bill.count ? "Split equally" : "By dish"} · Full order counts toward your
        budget.
      </small>
    </div>
  );
}
export function BillEditor({
  total,
  version,
  seats = [],
  group = false,
  applied,
  onChange,
}: {
  total: number;
  version: number;
  seats?: Seat[];
  group?: boolean;
  applied: Bill | undefined;
  onChange: (bill: Bill | undefined) => void;
}) {
  const [count, setCount] = useState(applied?.count ?? (seats.length >= 2 ? 0 : 2));
  const [copied, copy] = useState("");
  if (!total) return <small className="split empty">Split bill · Add an item to calculate shares</small>;
  const bill = { total, version, count, seats };
  const rows = amounts(bill);
  const same = applied?.count === count;
  const note = [
    "Twiggy Genie · ₹" + total + " · " + (count ? "Equal shares" : "By dish"),
    ...rows.map((row) => row.name + " — ₹" + row.amount),
    "Simulated order · No payments",
  ].join("\n");
  function change(n: number) {
    setCount(n);
    copy("");
  }
  return (
    <>
      {applied && !group && <ShareSummary bill={applied} />}
      <details className="split">
        <summary>
          {group ? "Split group bill" : applied ? "Edit split" : "Split bill"} · ₹{total} · {rows.length} people
        </summary>
        {seats.length >= 2 && (
          <div className="row">
            <button type="button" aria-pressed={!count} onClick={() => change(0)}>
              By dish
            </button>
            <button type="button" aria-pressed={!!count} onClick={() => change(seats.length)}>
              Equally
            </button>
          </div>
        )}
        {count > 0 && (!group || seats.length < 2) && (
          <div className="row">
            <button
              type="button"
              aria-label="One less person"
              disabled={count <= 2}
              onClick={() => change(count - 1)}
            >
              −
            </button>
            <b>{count} people</b>
            <button
              type="button"
              aria-label="One more person"
              disabled={count >= 12}
              onClick={() => change(count + 1)}
            >
              +
            </button>
          </div>
        )}
        <div className="seat-list">
          {rows.map((row, i) => (
            <div className="row" key={i}>
              <span>{row.name}</span>
              <strong>₹{row.amount}</strong>
            </div>
          ))}
        </div>
        <small>
          {group
            ? "The host can carry this split into the cart."
            : "Confirm the full order total. Shares are for tracking only."}
        </small>
        <div className="row wrap">
          <button type="button" className="primary" disabled={same} onClick={() => onChange(bill)}>
            {same ? "Split applied ✓" : group ? "Use on transfer" : "Apply split"}
          </button>
          {applied && (
            <button type="button" onClick={() => onChange(undefined)}>
              Remove split
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(note);
                copy("Copied");
              } catch {
                copy("manual");
              }
            }}
          >
            {copied === "Copied" ? "Copied ✓" : "Copy breakdown"}
          </button>
        </div>
        {copied === "manual" && (
          <textarea aria-label="Bill breakdown" readOnly value={note} onFocus={(e) => e.target.select()} />
        )}
      </details>
    </>
  );
}
