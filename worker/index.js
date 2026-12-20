const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const DEFAULT_PROFILE = { nickname: "芊茗静语", motto: "欢迎来到我的个人空间", exp: "", hrt: "", bilibili: "", twitter: "", google: "", other: "" };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
const bad = (message, status = 400) => json({ error: message }, status);
const safeName = (s) => String(s || "").replace(/[^\p{L}\p{N}._()\[\] -]/gu, "_").slice(0, 120);
async function isAdmin(request, env) {
  const email = request.headers.get("Cf-Access-Authenticated-User-Email");
  return !!(email && env.ADMIN_EMAIL && email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase());
}
async function requireAdmin(request, env) {
  if (!(await isAdmin(request, env))) return json({ error: "需要通过 Cloudflare Access 管理员验证" }, 403);
  return null;
}
async function readJson(request, max = 256_000) {
  const len = Number(request.headers.get("content-length") || 0);
  if (len > max) throw new Error("请求内容过大");
  const text = await request.text();
  if (text.length > max) throw new Error("请求内容过大");
  return JSON.parse(text);
}
async function profileGet(env) {
  const row = await env.DB.prepare("SELECT data FROM profile WHERE id=1").first();
  return row ? JSON.parse(row.data) : DEFAULT_PROFILE;
}
async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" } });

  if (method === "GET" && path === "/health") return json({ status: "ok", service: "qmjy-portal-worker" });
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
    const { results } = await env.DB.prepare("SELECT content, strftime('%m月%d日 %H:%M', created_at) AS time FROM forum_posts ORDER BY id DESC LIMIT 100").all();
    return json(results || []);
  }
  if (method === "POST" && path === "/forum/post") {
    try {
      const data = await readJson(request, 8_000);
      const content = String(data.content || "").trim();
      if (!content || content.length > 2000) return bad("帖子内容须为 1–2000 字");
      await env.DB.prepare("INSERT INTO forum_posts(content) VALUES(?)").bind(content).run();
      return json({ status: "ok" });
    } catch (e) { return bad(e.message); }
  }
  if (method === "GET" && path === "/stats/get") {
    const row = await env.DB.prepare("SELECT COUNT(*) AS posts FROM forum_posts").first();
    const media = await env.MEDIA.list({ limit: 1000 });
    return json({ days: 0, songs: (media.objects || []).filter(o => /\.(mp3|wav|ogg|m4a)$/i.test(o.key)).length, posts: row?.posts || 0 });
  }
  if (method === "GET" && path === "/avatar") {
    const obj = await env.MEDIA.get("avatar.png");
    if (obj) return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType || "image/png", "cache-control": "public, max-age=300" } });
    return env.ASSETS.fetch(new Request(new URL("/avatar.svg", request.url)));
  }
  if (method === "POST" && path === "/upload_avatar") {
    const denied = await requireAdmin(request, env); if (denied) return denied;
    try {
      const raw = await request.text();
      const match = raw.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return bad("仅支持 PNG、JPEG、WebP 图片");
      const binary = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
      if (binary.byteLength > 5_000_000) return bad("头像不能超过 5 MB");
      const type = match[1] === "jpeg" ? "image/jpeg" : match[1] === "webp" ? "image/webp" : "image/png";
      await env.MEDIA.put("avatar.png", binary, { httpMetadata: { contentType: type } });
      return json({ status: "ok" });
    } catch (e) { return bad(e.message); }
  }
  if (method === "GET" && path === "/music/list") {
    const listed = await env.MEDIA.list({ prefix: "music/", limit: 1000 });
    return json((listed.objects || []).filter(o => /\.(mp3|wav|ogg|m4a)$/i.test(o.key)).map(o => {
      const parts = o.key.split("/");
      return { name: parts.at(-1), file: o.key.slice(6), category: parts[1] || "未分类" };
    }));
  }
  if (method === "GET" && path.startsWith("/music/file/")) {
    const key = "music/" + decodeURIComponent(path.slice("/music/file/".length));
    if (key.includes("..") || key.includes("\\")) return bad("文件路径无效");
    const rangeHeader = request.headers.get("range");
    let obj, status = 200, extra = {};
    if (rangeHeader) {
      const match = /^bytes=(\\d+)-(\\d*)$/.exec(rangeHeader.trim());
      if (match) {
        const offset = Number(match[1]);
        const end = match[2] ? Number(match[2]) : undefined;
        if (Number.isSafeInteger(offset) && (end === undefined || (Number.isSafeInteger(end) && end >= offset))) {
          obj = await env.MEDIA.get(key, { range: { offset, ...(end === undefined ? {} : { length: end - offset + 1 }) } });
          if (obj && obj.range) {
            status = 206;
            extra["content-range"] = `bytes ${obj.range.offset}-${obj.range.offset + obj.range.length - 1}/${obj.size}`;
            extra["content-length"] = String(obj.range.length);
          }
        }
      }
    }
    if (!obj) obj = await env.MEDIA.get(key);
    if (!obj) return new Response(null, { status: 404 });
    const ext = key.split(".").pop().toLowerCase();
    const type = ({ mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4" })[ext] || "application/octet-stream";
    return new Response(obj.body, { status, headers: { "content-type": type, "accept-ranges": "bytes", "cache-control": "public, max-age=3600", ...extra } });
  }
  if (method === "POST" && path === "/music/upload") {
    const denied = await requireAdmin(request, env); if (denied) return denied;
    try {
      const data = await readJson(request, 15_000_000);
      const name = safeName(data.name);
      const ext = name.split(".").pop().toLowerCase();
      if (!name || !["mp3","wav","ogg","m4a"].includes(ext)) return bad("音乐格式不支持");
      const category = safeName(data.category || "未分类") || "未分类";
      const match = String(data.data || "").match(/^data:audio\/[a-zA-Z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return bad("音频数据格式无效");
      const bytes = Uint8Array.from(atob(match[1]), c => c.charCodeAt(0));
      if (bytes.byteLength > 10_000_000) return bad("单个音乐文件不能超过 10 MB");
      await env.MEDIA.put("music/" + category + "/" + name, bytes);
      return json({ status: "ok" });
    } catch (e) { return bad(e.message); }
  }
  if (method === "POST" && path === "/ai/start") return json({ status: "cloud_ready" });
  if (method === "POST" && path === "/chat") {
    if (!env.DEEPSEEK_API_KEY) return json({ reply: "AI 服务尚未配置，请稍后再试。" }, 503);
    try {
      const data = await readJson(request, 16_000);
      const message = String(data.message || "").trim();
      if (!message || message.length > 6000) return bad("消息长度须为 1–6000 字");
      const payload = { model: env.DEEPSEEK_MODEL || "deepseek-chat", messages: [
        { role: "system", content: "你是一个客观、友好、简洁的中文 AI 助手。不要声称拥有未提供的个人记忆。" },
        { role: "user", content: message }
      ], temperature: 0.7, max_tokens: 512 };
      const upstream = await fetch("https://api.deepseek.com/chat/completions", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + env.DEEPSEEK_API_KEY }, body: JSON.stringify(payload), signal: AbortSignal.timeout(25000) });
      const result = await upstream.json();
      if (!upstream.ok) return json({ reply: "AI 服务暂时不可用。" }, 502);
      return json({ reply: result.choices?.[0]?.message?.content || "暂时没有收到回复。" });
    } catch { return json({ reply: "AI 请求失败，请稍后重试。" }, 502); }
  }
  if (["/api/state","/api/join","/api/action"].includes(path)) return json({ error: "五子棋云端状态迁移尚未完成，暂不可用。" }, 503);
  if (path.startsWith("/api/")) return bad("API 不存在", 404);
  return env.ASSETS.fetch(request);
}
export default { fetch: handle };
