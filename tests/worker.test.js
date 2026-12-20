import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

const env = {
  ASSETS: { fetch: async () => new Response("asset", { status: 200 }) }
};

test("health endpoint reports worker status without requiring cloud bindings", async () => {
  const response = await worker.fetch(new Request("https://portal.example/health"), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok", service: "qmjy-portal-worker" });
});

test("unknown API paths return JSON 404 instead of the SPA document", async () => {
  const response = await worker.fetch(new Request("https://portal.example/api/not-real"), env);
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "API 不存在");
});

test("static routes are delegated to the Cloudflare assets binding", async () => {
  const response = await worker.fetch(new Request("https://portal.example/"), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "asset");
});

test("AI endpoint fails closed when the server secret is not configured", async () => {
  const response = await worker.fetch(new Request("https://portal.example/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "test" })
  }), env);
  assert.equal(response.status, 503);
});
