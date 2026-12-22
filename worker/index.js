import { createInitialGomokuState, publicGomokuState, applyGomokuAction, expireGomokuTurn } from "./gomoku.js";

// Recovery paths read the preserved public data snapshots when D1 records are absent.
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const DEFAULT_PROFILE = { nickname: "芊茗静语", motto: "欢迎来到我的个人空间", exp: "", hrt: "", bilibili: "", twitter: "", google: "", other: "" };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
const bad = (message, status = 400) => json({ error: message }, status);
const safeName = (s) => String(s || "").replace(/[^\p{L}\p{N}._()\[\] -]/gu, "_").slice(0, 120);
let accessJwksCache = null;
let accessJwksExpiresAt = 0;
function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), ch => ch.charCodeAt(0));
}
async function isAccessAdmin(request, env) {
  let domain = String(env.ACCESS_TEAM_DOMAIN || "").replace("https://", "").replace("http://", "");
  if (domain.endsWith("/")) domain = domain.slice(0, -1);
  const audience = String(env.ACCESS_AUD || "");
  const expectedEmail = String(env.ADMIN_EMAIL || "").toLowerCase();
  const token = request.headers.get("Cf-Access-Jwt-Assertion") || "";
  if (!domain || !audience || !expectedEmail || !token || token.length > 16_384) return false;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
    const now = Math.floor(Date.now() / 1000);
    if (header.alg !== "RS256" || !header.kid || claims.iss !== "https://" + domain) return false;
    if (!Array.isArray(claims.aud) || !claims.aud.includes(audience)) return false;
    if (!claims.email || String(claims.email).toLowerCase() !== expectedEmail) return false;
    if (!Number.isFinite(claims.exp) || !Number.isFinite(claims.iat) || claims.iat > now + 30 || claims.exp <= now || (claims.nbf && claims.nbf > now + 30)) return false;
    if (accessJwksExpiresAt < Date.now() || !accessJwksCache) {
      const response = await fetch("https://" + domain + "/cdn-cgi/access/certs", { signal: AbortSignal.timeout(5000) });
      if (!response.ok) return false;
      accessJwksCache = await response.json();
      accessJwksExpiresAt = Date.now() + 10 * 60 * 1000;
    }
    const jwk = accessJwksCache.keys?.find(key => key.kid === header.kid && key.kty === "RSA");
    if (!jwk) return false;
    const publicKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const signature = decodeBase64Url(parts[2]);
    const signingInput = new TextEncoder().encode(parts[0] + "." + parts[1]);
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, signature, signingInput);
  } catch { return false; }
}
async function isAdmin(request, env) {
  if (await isAccessAdmin(request, env)) return true;
  const token = request.headers.get("X-Admin-Token") || "";
  if (!token || token.length > 128) return false;
  try {
    const hash = await tokenHash(token);
    const row = await env.DB.prepare("SELECT expires_at FROM admin_sessions WHERE token_hash=?").bind(hash).first();
    if (!row) return false;
    if (Number(row.expires_at) <= Math.floor(Date.now() / 1000)) {
      await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash=?").bind(hash).run();
      return false;
    }
    return true;
  } catch { return false; }
}
async function requireAdmin(request, env) {
  if (!(await isAdmin(request, env))) return json({ error: "需要管理员登录" }, 403);
  return null;
}
async function readJson(request, max = 256_000) {
  const len = Number(request.headers.get("content-length") || 0);
  if (len > max) throw new Error("请求内容过大");
  const text = await request.text();
  if (text.length > max) throw new Error("请求内容过大");
  return JSON.parse(text);
}
async function readStaticJson(env, path, fallback) {
  try {
    const response = await env.ASSETS.fetch(new Request("https://assets.local" + path));
    if (!response.ok) return fallback;
    return await response.json();
  } catch { return fallback; }
}
async function profileGet(env) {
  const fallback = await readStaticJson(env, "/data/profile.json", DEFAULT_PROFILE);
  const row = await env.DB.prepare("SELECT data FROM profile WHERE id=1").first();
  if (!row) return fallback;
  let stored;
  try { stored = JSON.parse(row.data); } catch { stored = {}; }
  // Keep stored values, but recover fields that were lost or left blank during migration.
  const merged = { ...fallback };
  for (const [key, value] of Object.entries(stored || {})) {
    if (value !== null && value !== undefined && value !== "") merged[key] = value;
  }
  return merged;
}
async function checkRateLimit(env, request, scope, limit, windowSeconds) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const input = new TextEncoder().encode(scope + ":" + ip);
  const digest = await crypto.subtle.digest("SHA-256", input);
  const key = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  const now = Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(now / windowSeconds) * windowSeconds;
  await env.DB.prepare("INSERT INTO rate_limits(bucket,window_start,count) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN rate_limits.window_start<>excluded.window_start THEN 1 ELSE rate_limits.count+1 END, window_start=excluded.window_start")
    .bind(key, windowStart).run();
  const row = await env.DB.prepare("SELECT count FROM rate_limits WHERE bucket=?").bind(key).first();
  return Number(row?.count || 0) <= limit;
}

async function tokenHash(token) {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
async function verifyOwnerSession(env, token) {
  if (!token || typeof token !== "string" || token.length > 128) return false;
  const hash = await tokenHash(token);
  const row = await env.DB.prepare("SELECT expires_at FROM ai_owner_sessions WHERE token_hash=?").bind(hash).first();
  if (!row) return false;
  if (Number(row.expires_at) <= Math.floor(Date.now() / 1000)) {
    await env.DB.prepare("DELETE FROM ai_owner_sessions WHERE token_hash=?").bind(hash).run();
    return false;
  }
  return true;
}
function constantTimeTextEqual(left, right) {
  const a = new TextEncoder().encode(String(left));
  const b = new TextEncoder().encode(String(right));
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
async function updateGame(env, mutate) {
  for (let attempt = 0; attempt < 6; attempt++) {
    let row = await env.DB.prepare("SELECT state, version FROM gomoku_state WHERE id=1").first();
    if (!row) {
      await env.DB.prepare("INSERT OR IGNORE INTO gomoku_state(id,state,version) VALUES(1,?,0)").bind(JSON.stringify(createInitialGomokuState())).run();
      continue;
    }
    let state;
    try { state = JSON.parse(row.state); } catch { state = createInitialGomokuState(); }
    const result = await mutate(state);
    if (!result.changed) return result.response;
    const saved = await env.DB.prepare("UPDATE gomoku_state SET state=?, version=version+1, updated_at=CURRENT_TIMESTAMP WHERE id=1 AND version=?")
      .bind(JSON.stringify(state), Number(row.version || 0)).run();
    if (saved.meta?.changes === 1) return result.response;
  }
  return json({ error: "游戏状态正在被其他玩家更新，请重试。" }, 409);
}
async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" } });

  if (method === "GET" && path === "/health") {
    try { await env.DB.prepare("SELECT 1 AS ok").first(); return json({ status: "ok", service: "qmjy-portal-worker", database: "ok", media: "static_assets" }); }
    catch { return json({ status: "degraded", service: "qmjy-portal-worker", database: "unavailable_or_unconfigured", media: "static_assets" }, 503); }
  }
  if (method === "GET" && path === "/admin/check") {
    const denied = await requireAdmin(request, env);
    return denied || json({ status: "ok" });
  }
  if (method === "POST" && path === "/admin/login") {
    if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 16) return json({ error: "管理员密码尚未配置。" }, 503);
    try {
      const data = await readJson(request, 4_000);
      if (!data || typeof data !== "object" || Array.isArray(data)) return bad("请求格式无效");
      if (!(await checkRateLimit(env, request, "admin-login", 5, 600))) return bad("登录尝试过于频繁，请 10 分钟后再试。", 429);
      const password = typeof data.password === "string" ? data.password : "";
      if (!password || password.length > 256 || !constantTimeTextEqual(password, env.ADMIN_PASSWORD)) return bad("管理员密码错误。", 401);
      const adminToken = newToken();
      const expiresAt = Math.floor(Date.now() / 1000) + 43_200;
      await env.DB.prepare("DELETE FROM admin_sessions WHERE expires_at<=?").bind(Math.floor(Date.now() / 1000)).run();
      await env.DB.prepare("INSERT INTO admin_sessions(token_hash,expires_at) VALUES(?,?)").bind(await tokenHash(adminToken), expiresAt).run();
      return json({ status: "ok", admin_token: adminToken, expires_at: expiresAt });
    } catch (e) { return e instanceof SyntaxError ? bad("请求格式无效") : bad("管理员登录服务暂不可用", 503); }
  }
  if (method === "GET" && path === "/profile/get") return json(await profileGet(env));
  if (method === "POST" && path === "/profile/update") {
    const denied = await requireAdmin(request, env); if (denied) return denied;
    try {
      const data = await readJson(request, 32_000);
      if (!data || typeof data !== "object" || Array.isArray(data)) return bad("资料格式无效");
      const clean = Object.fromEntries(Object.entries(data).filter(([k,v]) => /^[a-zA-Z_]{1,40}$/.test(k) && ["string","number","boolean"].includes(typeof v)).map(([k,v]) => [k, String(v).slice(0, 2000)]));
      await env.DB.prepare("INSERT INTO profile(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated_at=CURRENT_TIMESTAMP").bind(JSON.stringify(clean)).run();
      return json({ status: "ok" });
    } catch (e) { return bad(e.message); }
  }
  if (method === "GET" && path === "/forum/get") {
    const { results } = await env.DB.prepare("SELECT content, COALESCE(legacy_time, strftime('%m月%d日 %H:%M', created_at)) AS time FROM forum_posts ORDER BY id DESC LIMIT 100").all();
    const snapshot = await readStaticJson(env, "/data/forum.json", []);
    // Keep the preserved posts visible after the first new D1 post is published.
    return json([...(results || []), ...(Array.isArray(snapshot) ? snapshot : [])].slice(0, 100));
  }
  if (method === "POST" && path === "/forum/post") {
    try {
      if (!(await checkRateLimit(env, request, "forum-post", 5, 600))) return bad("发布过于频繁，请 10 分钟后再试。", 429);
      const data = await readJson(request, 8_000);
      const content = String(data.content || "").trim();
      if (!content || content.length > 2000) return bad("帖子内容须为 1–2000 字");
      await env.DB.prepare("INSERT INTO forum_posts(content) VALUES(?)").bind(content).run();
      return json({ status: "ok" });
    } catch (e) { return bad(e.message); }
  }
  if (method === "GET" && path === "/stats/get") {
    const row = await env.DB.prepare("SELECT COUNT(*) AS posts FROM forum_posts").first();
    const snapshot = await readStaticJson(env, "/data/forum.json", []);
    const tracks = await readStaticJson(env, "/data/music.json", []);
    const snapshotPosts = Array.isArray(snapshot) ? snapshot.length : 0;
    const databasePosts = Number(row?.posts || 0);
    const songs = Array.isArray(tracks) ? tracks.length : 0;
    return json({ days: 0, songs, posts: databasePosts + snapshotPosts });
  }
  if (method === "GET" && path === "/avatar") {
    try {
      const row = await env.DB.prepare("SELECT content_type, data FROM site_assets WHERE asset_key='avatar'").first();
      if (row?.data) return new Response(row.data, { headers: {
        "content-type": row.content_type || "image/png",
        "cache-control": "public, max-age=60"
      }});
    } catch {}
    return env.ASSETS.fetch(new Request(new URL("/avatar.png", request.url)));
  }
  if (method === "POST" && path === "/upload_avatar") {
    const denied = await requireAdmin(request, env); if (denied) return denied;
    try {
      const contentLength = Number(request.headers.get("content-length") || 0);
      if (contentLength > 2_100_000) return bad("头像不能超过 1.5 MB");
      const raw = await request.text();
      if (raw.length > 2_100_000) return bad("头像不能超过 1.5 MB");
      const match = raw.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return bad("仅支持 PNG、JPEG、WebP 图片");
      const binary = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
      if (!binary.byteLength || binary.byteLength > 1_500_000) return bad("头像不能超过 1.5 MB");
      const type = match[1] === "jpeg" ? "image/jpeg" : match[1] === "webp" ? "image/webp" : "image/png";
      await env.DB.prepare("INSERT INTO site_assets(asset_key,content_type,data) VALUES('avatar',?,?) ON CONFLICT(asset_key) DO UPDATE SET content_type=excluded.content_type,data=excluded.data,updated_at=CURRENT_TIMESTAMP")
        .bind(type, binary).run();
      return json({ status: "ok" });
    } catch (e) { return bad(e.message || "头像保存失败", 503); }
  }
  if (method === "GET" && path === "/music/list") {
    const snapshot = await readStaticJson(env, "/data/music.json", []);
    try {
      const { results } = await env.DB.prepare("SELECT name, file, category, mime, created_at FROM community_music ORDER BY id DESC LIMIT 200").all();
      return json([...(Array.isArray(results) ? results : []), ...(Array.isArray(snapshot) ? snapshot : [])]);
    } catch { return json(Array.isArray(snapshot) ? snapshot : []); }
  }
  if (method === "GET" && path.startsWith("/music/file/")) {
    let decoded;
    try { decoded = decodeURIComponent(path.slice("/music/file/".length)); } catch { return bad("文件路径无效"); }
    const segments = decoded.split("/");
    if (!segments.length || segments.length > 3 || segments.some(part => !part || part === "." || part === ".." || /[\\\\]/.test(part))) return bad("文件路径无效");
    const filename = segments[segments.length - 1];
    const ext = filename.split(".").pop().toLowerCase();
    if (!["mp3", "m4a", "mp4", "aac", "wav", "wave", "flac", "ogg", "oga", "opus", "aif", "aiff", "caf", "3gp", "amr", "weba", "webm"].includes(ext)) return bad("音乐格式不支持");
    const encodedPath = segments.map(encodeURIComponent).join("/");
    const headers = new Headers();
    const range = request.headers.get("range");
    if (range) headers.set("range", range);
    const asset = await env.ASSETS.fetch(new Request(new URL("/music/" + encodedPath, request.url), { headers }));
    const assetType = asset.headers.get("content-type") || "";
    // Oversized tracks are excluded from Workers Static Assets at deploy time.
    // Fetch only a missing/SPA-fallback track from this repository's raw file URL.
    const media = !asset.ok || assetType.includes("text/html")
      ? await fetch(new Request("https://raw.githubusercontent.com/qmjy1/qmjy1.github.io/main/public/music/" + encodedPath, { headers }))
      : asset;
    if (!media.ok) return media;
    const contentTypes = { mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", aac: "audio/aac", wav: "audio/wav", wave: "audio/wav", flac: "audio/flac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg; codecs=opus", aif: "audio/aiff", aiff: "audio/aiff", caf: "audio/x-caf", "3gp": "audio/3gpp", amr: "audio/amr", weba: "audio/webm", webm: "audio/webm" };
    const contentType = contentTypes[ext] || "application/octet-stream";
    const responseHeaders = new Headers(media.headers);
    responseHeaders.set("content-type", contentType);
    responseHeaders.set("cache-control", "public, max-age=3600");
    return new Response(media.body, { status: media.status, headers: responseHeaders });
  }
  if (method === "POST" && path === "/music/upload") {
    try {
      if (!env.GITHUB_TOKEN) return json({ error: "在线音乐存储尚未配置，请稍后再试。" }, 503);
      if (!(await checkRateLimit(env, request, "music-upload", 3, 3600))) return bad("每个网络地址每小时最多上传 3 首音乐。", 429);
      const url = new URL(request.url);
      const rawName = safeName(url.searchParams.get("name") || "");
      const ext = rawName.split(".").pop().toLowerCase();
      const mimeTypes = { mp3:"audio/mpeg", m4a:"audio/mp4", mp4:"audio/mp4", aac:"audio/aac", wav:"audio/wav", wave:"audio/wav", flac:"audio/flac", ogg:"audio/ogg", oga:"audio/ogg", opus:"audio/ogg; codecs=opus", aif:"audio/aiff", aiff:"audio/aiff", caf:"audio/x-caf", "3gp":"audio/3gpp", amr:"audio/amr", weba:"audio/webm", webm:"audio/webm" };
      if (!rawName || !mimeTypes[ext]) return bad("音乐格式不支持");
      const declaredLength = Number(request.headers.get("content-length") || 0);
      if (declaredLength > 8_000_000) return bad("单个音乐文件不能超过 8 MB", 413);
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (!bytes.length || bytes.byteLength > 8_000_000) return bad("音乐文件为空或超过 8 MB", 413);
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
      const duplicate = await env.DB.prepare("SELECT id FROM community_music WHERE sha256=?").bind(hash).first();
      if (duplicate) return bad("这首音乐已经存在，无需重复上传。", 409);
      const category = safeName(url.searchParams.get("category") || "未分类").slice(0, 40) || "未分类";
      const id = crypto.randomUUID();
      const file = "community/" + id + "." + ext;
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
      }
      const githubResponse = await fetch("https://api.github.com/repos/qmjy1/qmjy1.github.io/contents/public/music/" + file, {
        method: "PUT",
        headers: { "Authorization": "Bearer " + env.GITHUB_TOKEN, "Accept": "application/vnd.github+json", "Content-Type": "application/json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "qmjy-portal-music-uploader" },
        body: JSON.stringify({ message: "Add community music: " + rawName, content: btoa(binary), branch: "main" }),
        signal: AbortSignal.timeout(25000)
      });
      if (!githubResponse.ok) return json({ error: "音乐文件保存失败，请稍后重试。" }, 502);
      const displayName = rawName.slice(0, Math.max(1, rawName.length - ext.length - 1));
      await env.DB.prepare("INSERT INTO community_music(name,file,category,mime,sha256) VALUES(?,?,?,?,?)")
        .bind(displayName, file, category, mimeTypes[ext], hash).run();
      return json({ status: "ok", name: displayName, file, category, mime: mimeTypes[ext] }, 201);
    } catch (e) { return bad(e.message || "音乐上传失败", 503); }
  }
  if (method === "POST" && path === "/ai/owner-login") {
    if (!env.OWNER_MODE_PASSWORD || env.OWNER_MODE_PASSWORD.length < 16) return json({ error: "主人模式尚未配置或密码强度不足。" }, 503);
    try {
      const data = await readJson(request, 4_000);
      if (!data || typeof data !== "object" || Array.isArray(data)) return bad("请求格式无效");
      if (!(await checkRateLimit(env, request, "ai-owner-login", 5, 600))) return bad("登录尝试过于频繁，请 10 分钟后再试。", 429);
      const password = typeof data.password === "string" ? data.password : "";
      if (!password || password.length > 256 || !constantTimeTextEqual(password, env.OWNER_MODE_PASSWORD)) return bad("密码错误。", 401);
      const ownerToken = newToken();
      const expiresAt = Math.floor(Date.now() / 1000) + 43_200;
      await env.DB.prepare("DELETE FROM ai_owner_sessions WHERE expires_at<=?").bind(Math.floor(Date.now() / 1000)).run();
      await env.DB.prepare("INSERT INTO ai_owner_sessions(token_hash,expires_at) VALUES(?,?)").bind(await tokenHash(ownerToken), expiresAt).run();
      return json({ status: "ok", owner_token: ownerToken, expires_at: expiresAt });
    } catch (e) { return e instanceof SyntaxError ? bad("请求格式无效") : bad("主人模式服务暂不可用", 503); }
  }
  if (method === "POST" && path === "/ai/start") return env.DEEPSEEK_API_KEY
    ? json({ status: "cloud_ready" })
    : json({ status: "unavailable", message: "AI 服务尚未配置。" }, 503);
  if (method === "POST" && path === "/chat") {
    if (!env.DEEPSEEK_API_KEY) return json({ reply: "AI 服务尚未配置，请稍后再试。" }, 503);
    try {
      if (!(await checkRateLimit(env, request, "ai-chat", 12, 600))) return json({ reply: "请求过于频繁，请 10 分钟后再试。" }, 429);
      const data = await readJson(request, 16_000);
      if (!data || typeof data !== "object" || Array.isArray(data)) return bad("请求格式无效");
      const message = String(data.message || "").trim();
      if (!message || message.length > 6000) return bad("消息长度须为 1–6000 字");
      const ownerToken = typeof data.owner_token === "string" ? data.owner_token : "";
      const isOwner = ownerToken ? await verifyOwnerSession(env, ownerToken) : false;
      if (ownerToken && !isOwner) return json({ reply: "主人模式会话已过期，请重新登录。" }, 401);
      const systemPrompt = isOwner
        ? "你是站点主人的专属 AI 伙伴。请保持温柔、真诚、简洁；只依据本轮对话中提供的信息回答，不要声称拥有未提供的长期记忆。"
        : "你是一个客观、友好、简洁的中文 AI 助手。不要声称拥有未提供的个人记忆。";
      const payload = { model: env.DEEPSEEK_MODEL || "deepseek-chat", messages: [{ role: "system", content: systemPrompt }, { role: "user", content: message }], temperature: 0.7, max_tokens: 512 };
      const upstream = await fetch("https://api.deepseek.com/chat/completions", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + env.DEEPSEEK_API_KEY }, body: JSON.stringify(payload), signal: AbortSignal.timeout(25000) });
      const result = await upstream.json();
      if (!upstream.ok) return json({ reply: "AI 服务暂时不可用。" }, 502);
      return json({ reply: result.choices?.[0]?.message?.content || "暂时没有收到回复。" });
    } catch { return json({ reply: "AI 请求失败，请稍后重试。" }, 502); }
  }
  if (path === "/api/join" && method === "POST") {
    try {
      if (!(await checkRateLimit(env, request, "gomoku-join", 10, 600))) return bad("加入游戏过于频繁，请稍后重试。", 429);
      const data = await readJson(request, 4_000);
      if (!data || typeof data !== "object" || Array.isArray(data)) return bad("请求格式无效");
      const supplied = typeof data.session_token === "string" ? data.session_token : "";
      const token = supplied || newToken(), hash = await tokenHash(token), now = Date.now();
      return updateGame(env, state => {
        state.auth ||= { p1: null, p2: null };
        state.players ||= { p1: false, p2: false };
        state.last_seen ||= { p1: 0, p2: 0 };
        state.queue ||= [];
        // Release abandoned player seats and stale queue entries after 45 seconds.
        for (const slot of ["p1", "p2"]) {
          if (state.auth[slot] && now - Number(state.last_seen[slot] || 0) > 45_000) {
            state.auth[slot] = null; state.players[slot] = false; state.last_seen[slot] = 0;
          }
        }
        state.queue = state.queue.filter(entry => now - Number(entry.last_seen || 0) <= 45_000);
        for (const slot of ["p1", "p2"]) if (state.auth[slot] === hash) {
          state.last_seen[slot] = now;
          return { changed: true, response: json({ role: slot, status: state.status, session_token: token, queue_position: 0 }) };
        }
        const queued = state.queue.find(entry => entry.hash === hash);
        if (queued) {
          queued.last_seen = now;
          return { changed: true, response: json({ role: "queued", status: state.status, session_token: token, queue_position: state.queue.indexOf(queued) + 1 }) };
        }
        // Promote waiting users before assigning a new seat.
        for (const slot of ["p1", "p2"]) {
          if (!state.auth[slot] && state.queue.length) {
            const next = state.queue.shift();
            state.auth[slot] = next.hash; state.players[slot] = true; state.last_seen[slot] = next.last_seen;
          }
        }
        let role = !state.auth.p1 ? "p1" : !state.auth.p2 ? "p2" : "queued";
        if (role === "queued") state.queue.push({ hash, last_seen: now });
        else {
          state.auth[role] = hash; state.players[role] = true; state.last_seen[role] = now;
        }
        if (state.players.p1 && state.players.p2 && state.status === "waiting") {
          state.status = "ready_match"; state.last_action_msg = "两位玩家已入场，请双方准备开始！";
        }
        return { changed: true, response: json({ role, status: state.status, session_token: token, queue_position: role === "queued" ? state.queue.length : 0 }) };
      });
    } catch (e) { return e instanceof SyntaxError ? bad("请求格式无效") : bad("游戏服务暂不可用", 503); }
  }
  if (path === "/api/heartbeat" && method === "POST") {
    try {
      const data = await readJson(request, 4_000);
      const token = typeof data.session_token === "string" ? data.session_token : "";
      if (!token || token.length > 128) return bad("玩家会话无效", 401);
      const hash = await tokenHash(token), now = Date.now();
      return updateGame(env, state => {
        state.auth ||= { p1: null, p2: null }; state.last_seen ||= { p1: 0, p2: 0 }; state.queue ||= [];
        let expired = false;
        for (const slot of ["p1", "p2"]) if (state.auth[slot] && now - Number(state.last_seen[slot] || 0) > 45_000) {
          state.auth[slot] = null; state.players[slot] = false; state.last_seen[slot] = 0; expired = true;
        }
        state.queue = state.queue.filter(item => now - Number(item.last_seen || 0) <= 45_000);
        if (expired) {
          const queue = state.queue;
          Object.assign(state, createInitialGomokuState());
          state.auth = { p1: null, p2: null }; state.players = { p1: false, p2: false };
          state.last_seen = { p1: 0, p2: 0 }; state.queue = queue;
        }
        for (const slot of ["p1", "p2"]) if (state.auth[slot] === hash) {
          state.last_seen[slot] = now;
          return { changed: true, response: json({ role: slot, status: state.status, queue_position: 0 }) };
        }
        const entry = state.queue.find(item => item.hash === hash);
        if (entry) {
          entry.last_seen = now;
          for (const slot of ["p1", "p2"]) if (!state.auth[slot]) {
            state.auth[slot] = hash; state.players[slot] = true; state.last_seen[slot] = now;
            state.queue = state.queue.filter(item => item.hash !== hash);
            if (state.players.p1 && state.players.p2 && state.status === "waiting") {
              state.status = "ready_match"; state.last_action_msg = "两位玩家已入场，请双方准备开始！";
            }
            return { changed: true, response: json({ role: slot, status: state.status, queue_position: 0 }) };
          }
          return { changed: true, response: json({ role: "queued", status: state.status, queue_position: state.queue.indexOf(entry) + 1 }) };
        }
        return { changed: false, response: json({ error: "会话已失效，请重新加入。" }, 401) };
      });
    } catch { return bad("心跳请求无效"); }
  }
  if (path === "/api/leave" && method === "POST") {
    try {
      const data = await readJson(request, 4_000);
      const token = typeof data.session_token === "string" ? data.session_token : "";
      if (!token || token.length > 128) return bad("玩家会话无效", 401);
      const hash = await tokenHash(token);
      return updateGame(env, state => {
        state.auth ||= { p1: null, p2: null }; state.players ||= { p1: false, p2: false }; state.last_seen ||= { p1: 0, p2: 0 }; state.queue ||= [];
        state.queue = state.queue.filter(item => item.hash !== hash);
        const slot = ["p1", "p2"].find(key => state.auth[key] === hash);
        if (slot) {
          state.auth[slot] = null; state.players[slot] = false; state.last_seen[slot] = 0;
          state.status = "waiting"; state.roles = { p1: null, p2: null };
          state.match_ready = { p1: false, p2: false }; state.play_ready = { p1: false, p2: false };
          state.pending_action = null; state.requester = null;
          // Reset an interrupted match, then promote the oldest still-connected waiter.
          const waitingQueue = state.queue || [];
          Object.assign(state, createInitialGomokuState());
          state.auth = { p1: null, p2: null }; state.players = { p1: false, p2: false };
          state.last_seen = { p1: 0, p2: 0 }; state.queue = waitingQueue;
          const next = state.queue.shift();
          if (next) {
            state.auth.p1 = next.hash; state.players.p1 = true; state.last_seen.p1 = next.last_seen;
            state.last_action_msg = "等待队列中的玩家已入场，等待第二位玩家加入...";
          }
          return { changed: true, response: json({ status: "left" }) };
        }
        return { changed: true, response: json({ status: "left" }) };
      });
    } catch { return bad("离场请求无效"); }
  }
  if (path === "/api/state" && method === "GET") {
    return updateGame(env, state => {
      const changed = expireGomokuTurn(state, Date.now());
      return { changed, response: json(publicGomokuState(state, Date.now())) };
    });
  }
  if (path === "/api/action" && method === "POST") {
    try {
      const data = await readJson(request, 4_000);
      if (!data || typeof data !== "object" || Array.isArray(data)) return bad("请求格式无效");
      const token = typeof data.session_token === "string" ? data.session_token : "";
      if (!token || token.length > 128) return bad("玩家会话无效，请重新加入游戏。", 401);
      if (!(await checkRateLimit(env, request, "gomoku-action", 60, 60))) return bad("操作过于频繁，请稍后重试。", 429);
      const hash = await tokenHash(token);
      return updateGame(env, state => {
        const role = state.auth?.p1 === hash ? "p1" : state.auth?.p2 === hash ? "p2" : null;
        if (!role) return { changed: false, response: json({ error: "玩家会话已失效，请重新加入游戏。" }, 401) };
        const result = applyGomokuAction(state, role, data, Date.now());
        return { changed: result.changed, response: json(result.body, result.status || 200) };
      });
    } catch (e) { return e instanceof SyntaxError ? bad("请求格式无效") : bad("游戏服务暂不可用", 503); }
  }
  if (path.startsWith("/api/")) return bad("API 不存在", 404);
  return env.ASSETS.fetch(request);
}
const SITE_ORIGIN = "https://qmjy1.github.io";
function addCors(request, response) {
  const headers = new Headers(response.headers);
  if (request.headers.get("Origin") === SITE_ORIGIN) {
    headers.set("access-control-allow-origin", SITE_ORIGIN);
    headers.append("vary", "Origin");
  }
  headers.set("access-control-allow-methods", "GET,POST,OPTIONS");
  headers.set("access-control-allow-headers", "content-type,x-admin-token");
  headers.set("access-control-max-age", "86400");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
export default {
  async fetch(request, env, ctx) {
    const response = await handle(request, env, ctx);
    return addCors(request, response);
  }
};
