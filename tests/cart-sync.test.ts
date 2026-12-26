import { test } from "node:test";
import assert from "node:assert/strict";
import { cartUpdates } from "../web/cart-sync.js";

function fixture() {
  const state = { version: -1, busy: false, calls: 0, closed: 0 };
  const channels: EventSource[] = [];
  const updates = cartUpdates(() => {
    const channel = { close() { state.closed++; } } as EventSource;
    channels.push(channel);
    return channel;
  }, () => state.version, () => state.busy, () => {
    assert.equal(state.busy, false);
    state.busy = true;
    state.calls++;
  });
  return {
    state, channels, updates,
    notify(version: number) {
      channels.at(-1)!.onmessage!(new MessageEvent("message", { data: String(version) }));
    },
    finish(version: number) {
      state.version = version;
      state.busy = false;
      updates.flush();
    },
  };
}

test("one bootstrap, no healthy idle poll and no callbacks after closing", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { state, updates, notify, finish, channels } = fixture();
  notify(0);
  finish(0);
  t.mock.timers.tick(60_000);
  notify(0);
  assert.equal(state.calls, 1);
  updates.close();
  notify(1);
  channels[0]!.onerror!(new Event("error"));
  t.mock.timers.tick(120_000);
  assert.equal(state.calls, 1);
  assert.equal(state.closed, 1);
  assert.equal(channels.length, 1);
});

test("coalesce duplicate versions, own writes and changes during a slow refresh", () => {
  const { state, updates, notify, finish } = fixture();
  notify(1);
  notify(1);
  notify(2);
  notify(3);
  assert.equal(state.calls, 1);
  finish(2);
  assert.equal(state.calls, 2);
  finish(3);
  state.busy = true;
  notify(4);
  finish(4);
  notify(3);
  assert.equal(state.calls, 2);
  updates.close();
});

test("disconnect backoff bounds fallback cart reads and cleanup cancels retries", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { state, updates, channels, finish } = fixture();
  channels[0]!.onerror!(new Event("error"));
  assert.equal(state.calls, 1);
  finish(0);
  t.mock.timers.tick(5000);
  assert.equal(channels.length, 2);
  channels[1]!.onerror!(new Event("error"));
  assert.equal(state.calls, 1);
  updates.close();
  t.mock.timers.tick(120_000);
  assert.equal(channels.length, 2);
});
