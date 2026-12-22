import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = file => readFile(path.join(root, file), "utf8");

test("Pages entry point loads the static adapter", async () => {
  const html = await read("public/index.html");
  const adapter = await read("public/github-pages.js");
  assert.match(html, /src=["']\.\/github-pages\.js["']/);
  assert.match(adapter, /https:\/\/qmjy-portal\.qmjy\.workers\.dev/);
  assert.match(adapter, /window\.checkPassword/);
  assert.match(adapter, /forum\/post/);
  assert.match(adapter, /upload_avatar/);
  assert.match(adapter, /qmjy-pages-avatar/);
  assert.match(adapter, /qmjy-pages-profile/);
  assert.match(adapter, /syncLegacyAvatar/);
  assert.doesNotThrow(() => new vm.Script(adapter), "Pages adapter must be valid JavaScript");
});

test("static profile and forum snapshots are valid JSON", async () => {
  const profile = JSON.parse(await read("public/data/profile.json"));
  const forum = JSON.parse(await read("public/data/forum.json"));
  assert.equal(typeof profile, "object");
  assert.ok(!Array.isArray(profile));
  assert.ok(Array.isArray(forum));
});

test("Worker excludes the single oversized audio asset without deleting the Pages copy", async () => {
  const ignore = await read("public/.assetsignore");
  const htmlAudio = "music/二次元/反乌托邦听完本期全版本你一定会发出天才的感叹-哔哩哔哩.m4a";
  assert.ok(ignore.split(/\r?\n/).includes(htmlAudio));
  await read("public/" + htmlAudio);
});

test("music manifest points to included static audio files", async () => {
  const tracks = JSON.parse(await read("public/data/music.json"));
  assert.ok(Array.isArray(tracks));
  assert.ok(tracks.length > 0);
  for (const track of tracks) {
    assert.ok(typeof track.name === "string" && track.name.length > 0);
    assert.ok(typeof track.file === "string" && !track.file.startsWith("/") && !track.file.includes(".."));
    await read("public/music/" + track.file);
  }
});


test("Worker preserves the original forum snapshot alongside new posts", async () => {
  const worker = await read("worker/index.js");
  assert.match(worker, /const snapshot = await readStaticJson\(env, "\/data\/forum\.json", \[\]\);[\s\S]*?return json\(\[\.\.\.\(results \|\| \[\]\), \.\.\.\(Array\.isArray\(snapshot\) \? snapshot : \[\]\)\]/);
});

test("Worker statistics are derived from preserved forum and music data", async () => {
  const worker = await read("worker/index.js");
  assert.match(worker, /const tracks = await readStaticJson\(env, "\/data\/music\.json", \[\]\);/);
  assert.match(worker, /songs, posts: databasePosts \+ snapshotPosts/);
  assert.doesNotMatch(worker, /songs: 5, posts: row\?\.posts \|\| 0/);
});


test("music catalog builder includes common Android and Apple browser audio containers", async () => {
  const builder = await read("tools/build-music-manifest.mjs");
  for (const ext of [".mp3", ".m4a", ".aac", ".wav", ".flac", ".ogg", ".opus", ".aiff", ".caf", ".3gp", ".amr", ".weba"]) {
    assert.ok(builder.includes(JSON.stringify(ext)), "missing music extension " + ext);
  }
  const adapter = await read("public/github-pages.js");
  assert.match(adapter, /canPlayType\(mime\)/);
  assert.match(adapter, /下载原文件/);
});


test("music upload UI sends files to the public persistent upload API", async () => {
  const adapter = await read("public/github-pages.js");
  assert.match(adapter, /window\.fetch\("\/music\/upload\?/);
  assert.match(adapter, /body: file/);
  assert.match(adapter, /musicCache = null/);
  const worker = await read("worker/index.js");
  assert.match(worker, /INSERT INTO community_music/);
  assert.doesNotMatch(worker.slice(worker.indexOf('if (method === "POST" && path === "\/music\/upload")'), worker.indexOf('if (method === "POST" && path === "\/ai\/owner-login")')), /requireAdmin/);
});
