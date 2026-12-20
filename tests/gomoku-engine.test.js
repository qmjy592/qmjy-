import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createBoard, placeMove, chooseAiMove } from "../public/gomoku-engine.js";

test("a legal black move always hands the turn to white", () => {
  const board = createBoard();
  const result = placeMove(board, 7, 7, 1);
  assert.equal(result.ok, true);
  assert.equal(result.board[7][7], 1);
  assert.equal(result.nextPlayer, 2);
  assert.equal(board[7][7], 0, "input board remains unchanged");
});

test("occupied intersections reject a second move", () => {
  const board = createBoard();
  const first = placeMove(board, 7, 7, 1);
  const second = placeMove(first.board, 7, 7, 2);
  assert.equal(second.ok, false);
});

test("five connected stones win horizontally", () => {
  const board = createBoard();
  for (let x = 3; x < 7; x++) board[7][x] = 1;
  const result = placeMove(board, 7, 7, 1);
  assert.equal(result.winner, 1);
  assert.equal(result.nextPlayer, 0);
});

test("AI takes an immediate winning move", () => {
  const board = createBoard();
  for (let x = 4; x < 8; x++) board[7][x] = 2;
  const move = chooseAiMove(board, 3);
  assert.equal(move.y, 7);
  assert.ok(move.x === 3 || move.x === 8);
  const result = placeMove(board, move.x, move.y, 2);
  assert.equal(result.winner, 2);
});

test("AI blocks an immediate opponent win", () => {
  const board = createBoard();
  for (let x = 4; x < 8; x++) board[7][x] = 1;
  const move = chooseAiMove(board, 3);
  assert.ok(move.x === 3 || move.x === 8);
  assert.equal(move.y, 7);
  const result = placeMove(board, move.x, move.y, 2);
  assert.equal(result.winner, 0);
});

test("multiplayer actions use server-issued session tokens, not client-supplied roles", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.ok(html.includes("sessionStorage.getItem('gomo_session_token')"));
  assert.ok(html.includes("sessionStorage.setItem('gomo_session_token', d.session_token)"));
  assert.ok(!html.includes("JSON.stringify({ role: gomokuMyRole"));
  assert.ok(!html.includes("gomo_client_id"));
});

test("all inline browser scripts parse successfully", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1]).filter(source => source.trim());
  assert.ok(scripts.length > 0);
  for (const source of scripts) assert.doesNotThrow(() => new Function(source));
});

test("AI owner password is never embedded in the public page", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.ok(html.includes("'/ai/owner-login'"));
  assert.ok(html.includes("sessionStorage.setItem('ai_owner_token', data.owner_token)"));
  assert.ok(html.includes("owner_token: sessionStorage.getItem('ai_owner_token')"));
  assert.equal(html.includes("localStorage.getItem('is_owner'"), false);
  assert.equal(html.includes("localStorage.setItem('is_owner'"), false);
  assert.equal(html.includes("prompt('请输入密码：') ==="), false);
});

test("administrator password is not embedded in the public page", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.ok(html.includes("'/admin/login'"));
  assert.ok(html.includes("sessionStorage.setItem('admin_token', data.admin_token)"));
  assert.ok(html.includes("'X-Admin-Token': sessionStorage.getItem('admin_token')"));
  assert.equal(html.includes("localStorage.getItem('is_admin'"), false);
  assert.equal(html.includes("prompt(\"请输入修改密码：\") ==="), false);
});

test("root and Cloudflare page entries both use server-side admin and owner sessions", async () => {
  const root = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(root.includes("'/admin/login'"));
  assert.ok(root.includes("'/ai/owner-login'"));
  assert.ok(root.includes("sessionStorage.setItem('admin_token', data.admin_token)"));
  assert.ok(root.includes("sessionStorage.setItem('ai_owner_token', data.owner_token)"));
  assert.ok(root.includes("DESKTOP_SINGLE_SCREEN_DASHBOARD_20261220"));
  assert.ok(root.includes("public/bg.png"));
  assert.equal(root.includes("localStorage.getItem('is_owner'"), false);
  assert.equal(root.includes("prompt(\"请输入修改密码：\") ==="), false);
  const scripts = [...root.matchAll(/<script[^>]*>([\\s\\S]*?)<\\/script>/gi)]
    .map(match => match[1]).filter(source => source.trim());
  for (const source of scripts) assert.doesNotThrow(() => new Function(source));
});
