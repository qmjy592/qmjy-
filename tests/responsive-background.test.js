import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";

test("desktop background resolves to the shipped repository image", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const image = await stat(new URL("../public/bg.png", import.meta.url));
  assert.ok(image.size > 0, "public/bg.png must exist and be non-empty");
  const block = html.match(/<style id="DESKTOP_BACKGROUND_FINAL_OVERRIDE_20261220">([\s\S]*?)<\/style>/);
  assert.ok(block, "final responsive background override must exist");
  assert.match(block[1], /@media screen and \(min-width: 769px\)/);
  assert.match(block[1], /url\(["']\/bg\.png["']\)/);
  assert.match(block[1], /@media screen and \(max-width: 768px\)/);
  assert.match(block[1], /#5BCEFA[\s\S]*?#F5A9B8/);
  assert.match(block[1], /body\.dark[\s\S]*?#2d0a3e/);
});

test("Cloudflare's published entry includes the single-screen desktop layout only above mobile width", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const config = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");
  const block = html.match(/<style id="DESKTOP_SINGLE_SCREEN_DASHBOARD_20261220">([\s\S]*?)<\/style>/);
  assert.ok(block, "the desktop dashboard rules must be present in the published asset");
  assert.match(block[1], /@media \(min-width: 769px\)/);
  assert.match(block[1], /grid-template-areas:[\s\S]*"experience hrt social"/);
  assert.match(block[1], /margin: 112px auto 0/);
  assert.match(block[1], /overflow: hidden/);
  assert.doesNotMatch(block[1], /max-width: 768px/);
  assert.match(config, /directory = "\.\/public"/);
});
