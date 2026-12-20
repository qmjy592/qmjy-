import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

const env = {
  ASSETS: { fetch: async () => new Response("asset", { status: 200 }) }
};

test("health endpoint reports degraded status when D1 and R2 are not configured", async () => {
  const response = await worker.fetch(new Request("https://portal.example/health"), env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).status, "degraded");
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

test("forged Access email headers cannot authorize profile writes without a signed JWT", async () => {
  const response = await worker.fetch(new Request("https://portal.example/profile/update", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "Cf-Access-Authenticated-User-Email": "admin@example.com"
    },
    body: JSON.stringify({ nickname: "forged" })
  }), { ...env, ADMIN_EMAIL: "admin@example.com" });
  assert.equal(response.status, 403);
});
test("multiplayer actions reject missing session tokens before touching D1", async () => {
  const response = await worker.fetch(new Request("https://portal.example/api/action", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ role: "p1", action: "reset" })
  }), env);
  assert.equal(response.status, 401);
});

test("AI readiness does not claim success when the server secret is absent", async () => {
  const response = await worker.fetch(new Request("https://portal.example/ai/start", { method: "POST" }), env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).status, "unavailable");
});

test("AI owner mode is disabled when no server-side password secret is configured", async () => {
  const response = await worker.fetch(new Request("https://portal.example/ai/owner-login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "any-input" })
  }), env);
  assert.equal(response.status, 503);
});

test("administrator login fails closed when ADMIN_PASSWORD is not configured", async () => {
  const response = await worker.fetch(new Request("https://portal.example/admin/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "test-password" })
  }), env);
  assert.equal(response.status, 503);
});
