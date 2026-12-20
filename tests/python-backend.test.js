import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("local Python backend accepts the same server-issued session-token protocol", async () => {
  const source = await readFile(new URL("../my_ultimate_portal.py", import.meta.url), "utf8");
  assert.ok(source.includes('"session_tokens": {"p1": None, "p2": None}'));
  assert.ok(source.includes('data.get("session_token"'));
  assert.ok(source.includes('GOMOKU["session_tokens"][slot] == token'));
  assert.ok(!source.includes('role = data.get("role")'));
});

test("local Python backend serves Cloudflare public assets and the new site entry", async () => {
  const source = await readFile(new URL("../my_ultimate_portal.py", import.meta.url), "utf8");
  assert.ok(source.includes("public_root = os.path.realpath"));
  assert.ok(source.includes("mimetypes.guess_type(candidate)"));
  assert.ok(source.includes("public', 'avatar.svg"));
});

test("local Python backend allows the opponent to answer a pending game request", async () => {
  const source = await readFile(new URL("../my_ultimate_portal.py", import.meta.url), "utf8");
  const pending = source.indexOf('if action in ["agree", "reject"]');
  const turn = source.indexOf('if my_role != ("black" if GOMOKU["current_player"] == 1 else "white")');
  assert.ok(pending > 0 && turn > pending);
  assert.ok(source.includes('GOMOKU["last_move"] = None'));
});
