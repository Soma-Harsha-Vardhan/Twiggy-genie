import assert from "node:assert/strict";
import { test } from "node:test";
import request from "supertest";
import { createApp } from "../src/app.js";
import { createJsonRepository } from "../src/repository.js";

const repository = createJsonRepository();
const quiet = { log: () => {} };

test("JSON readiness succeeds with a validated menu", async () => {
  const api = request(createApp(repository, quiet));
  await api.get("/health/ready").expect(200, { data: { status: "ready" } });
  await api.get("/health/ready?extra=true").expect(400);
});

test("unavailable and incomplete catalogues fail readiness without leaking errors", async () => {
  for (const isReady of [async () => false, async () => { throw new Error("private failure"); }]) {
    const api = request(createApp({ ...repository, isReady }, quiet));
    await api.get("/health").expect(200, { data: { status: "ok" } });
    const response = await api.get("/health/ready").expect(503);
    assert.deepEqual(response.body, { error: { code: "NOT_READY", message: "Catalogue unavailable" } });
  }
});
