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

test("Cloudflare API responds to Pages CORS preflight requests", async () => {
  const response = await worker.fetch(new Request("https://portal.example/forum/post", {
    method: "OPTIONS",
    headers: { Origin: "https://qmjy1.github.io", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" }
  }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://qmjy1.github.io");
  assert.match(response.headers.get("access-control-allow-headers") || "", /x-admin-token/i);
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

test("oversized music tracks fall back to the repository and preserve byte ranges", async (t) => {
  let upstreamUrl = "";
  let upstreamRange = "";
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    upstreamUrl = String(input instanceof Request ? input.url : input);
    upstreamRange = new Headers(input instanceof Request ? input.headers : init.headers).get("range") || "";
    return new Response("audio-range", {
      status: 206,
      headers: { "content-type": "audio/mp4", "content-range": "bytes 0-10/100" }
    });
  });
  const assets = {
    fetch: async () => new Response("<!doctype html><title>SPA</title>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" }
    })
  };
  const path = "/music/file/" + encodeURIComponent("二次元/反乌托邦听完本期全版本你一定会发出天才的感叹-哔哩哔哩.m4a");
  const response = await worker.fetch(new Request("https://portal.example" + path, {
    headers: { range: "bytes=0-10" }
  }), { ...env, ASSETS: assets });
  assert.equal(response.status, 206);
  assert.equal(await response.text(), "audio-range");
  assert.equal(upstreamRange, "bytes=0-10");
  assert.ok(upstreamUrl.includes("raw.githubusercontent.com/qmjy1/qmjy1.github.io/main/public/music/"));
});


test("music file endpoint accepts mobile-browser audio formats and returns their MIME types", async () => {
  const cases = [["track.flac", "audio/flac"], ["track.aac", "audio/aac"], ["track.opus", "audio/ogg; codecs=opus"], ["track.aiff", "audio/aiff"], ["track.caf", "audio/x-caf"], ["track.amr", "audio/amr"]];
  for (const [file, expectedType] of cases) {
    const response = await worker.fetch(new Request("https://portal.example/music/file/" + file), {
      ...env,
      ASSETS: { fetch: async () => new Response("audio-bytes", { headers: { "content-type": "application/octet-stream" } }) }
    });
    assert.equal(response.status, 200, file);
    assert.equal(response.headers.get("content-type"), expectedType, file);
  }
});


test("community music uploads are public and persist files through the server-side GitHub token", async (t) => {
  let githubUrl = "";
  let githubPayload;
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    githubUrl = String(input instanceof Request ? input.url : input);
    githubPayload = JSON.parse(init.body || "{}");
    return new Response(JSON.stringify({ content: { path: "public/music/community/test.mp3" } }), { status: 201 });
  });
  const statements = [];
  const db = {
    prepare(sql) {
      const statement = { sql, args: [],
        bind(...args) { this.args = args; return this; },
        async run() { statements.push({ sql: this.sql, args: this.args }); return {}; },
        async first() {
          if (this.sql.includes("SELECT count")) return { count: 1 };
          return null;
        },
        async all() { return { results: [] }; }
      };
      return statement;
    }
  };
  const response = await worker.fetch(new Request("https://portal.example/music/upload?name=public-song.mp3&category=独立音乐", {
    method: "POST",
    headers: { "content-type": "audio/mpeg", "content-length": "4" },
    body: new Uint8Array([1, 2, 3, 4])
  }), { ...env, DB: db, GITHUB_TOKEN: "server-only-token" });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).status, "ok");
  assert.match(githubUrl, /api.github.com\/repos\/qmjy1\/qmjy1\.github\.io\/contents\/public\/music\/community\//);
  assert.equal(githubPayload.branch, "main");
  assert.ok(githubPayload.content);
  assert.ok(statements.some(item => item.sql.includes("INSERT INTO community_music")));
});

test("community music upload fails safely when server-side storage is not configured", async () => {
  const response = await worker.fetch(new Request("https://portal.example/music/upload?name=test.mp3", {
    method: "POST", headers: { "content-type": "audio/mpeg" }, body: new Uint8Array([1])
  }), env);
  assert.equal(response.status, 503);
});
