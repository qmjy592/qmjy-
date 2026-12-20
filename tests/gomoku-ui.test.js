import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("all inline browser scripts parse", () => {
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length > 0, "expected inline script blocks");
  for (const [index, match] of scripts.entries()) {
    assert.doesNotThrow(() => new Function(match[1]), \`inline script \${index + 1} should parse\`);
  }
});

test("Gomoku exposes online, offline two-player, and AI modes", () => {
  for (const id of ["gomoku-mode-online", "gomoku-mode-local", "gomoku-mode-ai"]) {
    assert.match(html, new RegExp(\`id=["']\${id}["']\`));
  }
  assert.match(html, /function setGomokuMode\(mode\)/);
  assert.match(html, /function localGomokuInput\(x,y\)/);
  assert.match(html, /function chooseGomokuAiMove\(board,level\)/);
});

test("AI difficulty selector contains four levels", () => {
  for (const value of ["1", "2", "3", "4"]) {
    assert.match(html, new RegExp(\`<option value=["']\${value}["']\`));
  }
});
