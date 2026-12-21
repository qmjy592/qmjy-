(() => {
  "use strict";
  const REPO = "qmjy592/qmjy-";
  const API = "https://api.github.com/repos/" + REPO;
  const nativeFetch = window.fetch.bind(window);
  let profileCache, forumCache, musicCache;

  const json = (value, status = 200) => new Response(JSON.stringify(value), {
    status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
  async function readJson(path, fallback) {
    try {
      const response = await nativeFetch(new URL(path, document.baseURI), { cache: "no-cache" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      return await response.json();
    } catch (_) { return fallback; }
  }
  async function getProfile() {
    if (!profileCache) profileCache = await readJson("./data/profile.json", {});
    let local = {};
    try { local = JSON.parse(localStorage.getItem("qmjy-pages-profile") || "{}"); } catch (_) {}
    return Object.assign({}, profileCache || {}, local || {});
  }
  async function getForum() {
    if (!forumCache) forumCache = await readJson("./data/forum.json", []);
    return forumCache || [];
  }
  async function getMusic() {
    if (!musicCache) musicCache = await readJson("./data/music.json", []);
    return musicCache || [];
  }
  window.fetch = async function(input, init = {}) {
    let url;
    try { url = new URL(input instanceof Request ? input.url : String(input), location.href); }
    catch (_) { return nativeFetch(input, init); }
    if (url.origin !== location.origin) return nativeFetch(input, init);
    const method = String(init.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (method === "GET" && path.endsWith("/profile/get")) return json(await getProfile());
    if (method === "GET" && path.endsWith("/forum/get")) return json(await getForum());
    if (method === "GET" && path.endsWith("/music/list")) return json(await getMusic());
    if (method === "GET" && path.endsWith("/stats/get")) {
      const [posts, music] = await Promise.all([getForum(), getMusic()]);
      return json({ posts: posts.length, songs: music.length, mode: "static" });
    }
    if (method === "GET" && path.endsWith("/avatar")) {
      const local = localStorage.getItem("qmjy-pages-avatar");
      if (local) return nativeFetch(local);
      return nativeFetch(new URL("./avatar.png", document.baseURI));
    }
    if (path.endsWith("/profile/update") || path.endsWith("/upload_avatar") ||
        path.endsWith("/music/upload") || path.endsWith("/forum/post") ||
        path.endsWith("/chat") || path.includes("/admin/") ||
        path.includes("/ai/") || path.includes("/api/")) {
      return json({ error: "GitHub Pages 静态托管不提供后端服务。", mode: "github-pages" }, 501);
    }
    return nativeFetch(input, init);
  };

  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value == null ? "" : String(value);
  };
  function addSocial(container, label, icon, value, href) {
    const card = document.createElement(href ? "a" : "div");
    card.className = "social-item";
    if (href) { card.href = href; card.target = "_blank"; card.rel = "noopener noreferrer"; }
    const mark = document.createElement("div"); mark.className = "icon"; mark.textContent = icon;
    const info = document.createElement("div"); info.className = "info";
    const title = document.createElement("span"); title.textContent = label;
    const detail = document.createElement("span"); detail.textContent = value || "未添加";
    info.append(title, detail); card.append(mark, info); container.append(card);
  }

  window.loadProfile = async function() {
    const p = await getProfile();
    setText("p-name", p.nickname || "芊茗静语");
    setText("p-jp", p.jp_name || "せんめいせいご");
    setText("p-motto", '"' + (p.motto || "我们活着，就是对恶意最大的反抗！") + '"');
    setText("p-details", "中文名：" + (p.cn_name || "卢清茗") + " · 现居地：" + (p.location || "未填写"));
    setText("p-exp", p.exp || "暂无记录...");
    const fields = {
      "edit-nickname": p.nickname, "edit-cn": p.cn_name, "edit-jp": p.jp_name,
      "edit-birth": p.birth, "edit-mbti": p.mbti, "edit-location": p.location,
      "edit-motto": p.motto, "edit-exp": p.exp, "edit-hrt": p.hrt,
      "edit-gender": p.gender, "edit-gender-custom": p.gender_custom,
      "edit-bilibili": p.bilibili, "edit-twitter": p.twitter,
      "edit-google": p.google, "edit-other": p.other
    };
    for (const [id, value] of Object.entries(fields)) {
      const el = document.getElementById(id);
      if (el && value != null) el.value = String(value);
    }
    if (typeof toggleCustomGender === "function") toggleCustomGender();
    const avatar = document.getElementById("home-avatar-img");
    if (avatar) avatar.src = localStorage.getItem("qmjy-pages-avatar") || new URL("./avatar.png", document.baseURI).href;
    const grid = document.getElementById("social-links");
    if (grid) {
      grid.replaceChildren();
      const bilibili = String(p.bilibili || "").trim();
      const twitter = String(p.twitter || "").trim().replace(/^@/, "");
      const email = String(p.google || "").trim();
      const other = String(p.other || "").trim();
      addSocial(grid, "哔哩哔哩", "📺", bilibili, bilibili ? "https://space.bilibili.com/" + encodeURIComponent(bilibili) : "");
      addSocial(grid, "Twitter / X", "𝕏", twitter, twitter ? "https://twitter.com/" + encodeURIComponent(twitter) : "");
      addSocial(grid, "邮箱", "✉️", email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? "mailto:" + email : "");
      addSocial(grid, "其他", "🔗", other, /^https?:\/\//i.test(other) ? other : "");
      addSocial(grid, "QQ 邮箱与 QQ 号", "✉️", "2114006874 / 2114006874@qq.com", "");
      addSocial(grid, "QQ 小号", "📱", "2271705989 / 2271705989@qq.com", "");
    }
    if (typeof cloneMediaToHome === "function") cloneMediaToHome();
  };

  function collectProfile() {
    const fields = {
      nickname: "edit-nickname", cn_name: "edit-cn", jp_name: "edit-jp",
      birth: "edit-birth", mbti: "edit-mbti", location: "edit-location",
      motto: "edit-motto", exp: "edit-exp", hrt: "edit-hrt",
      gender: "edit-gender", gender_custom: "edit-gender-custom"
    };
    const result = {};
    for (const [key, id] of Object.entries(fields)) {
      const el = document.getElementById(id); result[key] = el ? el.value : "";
    }
    return result;
  }
  window.checkPassword = async () => true;
  window.openProfileModal = async function() {
    await loadProfile();
    document.getElementById("profile-modal").style.display = "flex";
    showToast("此修改只保存在当前浏览器，不会同步给其他访客。");
  };
  window.closeProfileModal = () => { document.getElementById("profile-modal").style.display = "none"; };
  window.saveProfile = async function() {
    try {
      const current = await getProfile();
      const updated = Object.assign({}, current, collectProfile());
      localStorage.setItem("qmjy-pages-profile", JSON.stringify(updated));
      await loadProfile(); closeProfileModal();
      showToast("资料已保存在当前设备。公开资料需更新 public/data/profile.json。");
    } catch (_) { showToast("本地保存失败，浏览器存储空间可能不足。"); }
  };
  window.openAccountsModal = async function() {
    await loadProfile(); document.getElementById("accounts-modal").style.display = "flex";
    showToast("媒体账号修改只保存在当前浏览器。");
  };
  window.closeAccountsModal = () => { document.getElementById("accounts-modal").style.display = "none"; };
  window.saveAccounts = async function() {
    try {
      const p = await getProfile();
      for (const key of ["bilibili", "twitter", "google", "other"]) {
        const el = document.getElementById("edit-" + key); p[key] = el ? el.value : "";
      }
      localStorage.setItem("qmjy-pages-profile", JSON.stringify(p));
      await loadProfile(); closeAccountsModal(); showToast("媒体账号已保存在当前设备。");
    } catch (_) { showToast("本地保存失败，请检查浏览器存储空间。"); }
  };
  window.requestEditAvatar = () => document.getElementById("avatar-input")?.click();
  window.uploadAvatar = function(event) {
    const file = event?.target?.files?.[0]; if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 1800000) {
      showToast("请选择 1.8 MB 以内的图片。"); event.target.value = ""; return;
    }
    const reader = new FileReader();
    reader.onload = async e => {
      try { localStorage.setItem("qmjy-pages-avatar", String(e.target.result)); await loadProfile(); showToast("头像已保存在当前设备。"); }
      catch (_) { showToast("头像保存失败，请换用更小的图片。"); }
    };
    reader.readAsDataURL(file); event.target.value = "";
  };

  window.loadMusicList = async function() {
    currentPlaylist = await getMusic();
    const list = document.getElementById("music-list"); if (!list) return;
    list.replaceChildren();
    currentPlaylist.forEach((track, index) => {
      const row = document.createElement("div"); row.className = "song-item";
      const title = document.createElement("strong"); title.textContent = "🎵 " + track.name;
      const button = document.createElement("button"); button.textContent = "播放";
      button.addEventListener("click", () => playMusicByIndex(index));
      row.append(title, button); list.append(row);
    });
    setText("stat-songs", currentPlaylist.length);
  };
  window.playMusicByIndex = function(index) {
    if (index < 0 || index >= currentPlaylist.length) return;
    currentSongIndex = index;
    const track = currentPlaylist[index], audio = document.getElementById("global-audio");
    if (!audio || !track.file) return;
    const file = track.file.split("/").map(encodeURIComponent).join("/");
    audio.pause(); audio.src = new URL("./music/" + file, document.baseURI).href; audio.load();
    setText("player-song-name", track.name); setText("play-btn", "⏸");
    document.getElementById("player-bar")?.classList.remove("hidden", "collapsed");
    setText("toggle-collapse-btn", "➖");
    audio.play().catch(() => showToast("请再次点击播放。"));
    if (document.getElementById("playlist-modal")?.classList.contains("show")) renderPlaylist();
  };
  window.requestMusicUpload = () => {
    window.open("https://github.com/" + REPO + "/tree/main/public/music", "_blank", "noopener,noreferrer");
    showToast("请将歌曲提交到仓库 public/music/，合并后曲库自动更新。");
  };
  window.uploadMusic = () => requestMusicUpload();

  async function liveForum() {
    try {
      const response = await nativeFetch(API + "/issues?state=open&per_page=100&sort=created&direction=desc", {
        headers: { Accept: "application/vnd.github+json" }, cache: "no-store"
      });
      if (!response.ok) return [];
      const issues = await response.json();
      return issues.filter(item => !item.pull_request && String(item.title || "").startsWith("[论坛]"))
        .map(item => ({ content: item.body || "", time: new Date(item.created_at).toLocaleString("zh-CN"), url: item.html_url }));
    } catch (_) { return []; }
  }
  window.loadPosts = async function() {
    const list = document.getElementById("post-list"); if (!list) return;
    const [history, live] = await Promise.all([getForum(), liveForum()]);
    list.replaceChildren();
    const note = document.createElement("p"); note.style.cssText = "color:var(--muted);font-size:.82rem;margin-bottom:12px;";
    note.textContent = "新帖子通过 GitHub Issues 发布，需要 GitHub 账号；历史帖子继续保留。";
    list.append(note);
    for (const post of live.concat(history)) {
      const card = document.createElement("div"); card.className = "post-item";
      const time = document.createElement("small"); time.textContent = post.time || "";
      const body = document.createElement("div"); body.textContent = post.content || "";
      card.append(time, body);
      if (post.url) {
        const link = document.createElement("a"); link.href = post.url; link.target = "_blank";
        link.rel = "noopener noreferrer"; link.textContent = "在 GitHub 查看";
        link.style.cssText = "display:inline-block;margin-top:8px;color:var(--accent);"; card.append(link);
      }
      list.append(card);
    }
    setText("stat-posts", history.length + live.length);
  };
  window.submitPost = function() {
    const content = document.getElementById("post-content")?.value.trim() || "";
    if (!content) return showToast("请先填写帖子内容。");
    const url = new URL("https://github.com/" + REPO + "/issues/new");
    url.searchParams.set("title", "[论坛] " + (content.split(/\r?\n/)[0].slice(0, 48) || "新投稿"));
    url.searchParams.set("body", content);
    window.open(url.toString(), "_blank", "noopener,noreferrer");
    showToast("请在 GitHub 页面确认发布；发布后会显示在论坛。");
  };

  window.sendChat = () => showToast("纯 GitHub Pages 不运行云端 AI 服务。");
  window.startAI = () => showToast("云端 AI 已停用：GitHub Pages 没有常驻后端。");
  window.toggleOwnerMode = () => showToast("静态托管版本不提供站内管理员登录。");
  const originalSetGomokuMode = window.setGomokuMode;
  window.setGomokuMode = function(mode) {
    if (mode === "online") return showToast("实时联机需要常驻后端；离线双人和人机模式仍可使用。");
    return originalSetGomokuMode(mode);
  };

  document.addEventListener("DOMContentLoaded", () => {
    const online = document.getElementById("gomoku-mode-online");
    if (online) { online.disabled = true; online.textContent = "🌐 联机（当前不可用）"; online.title = "GitHub Pages 静态托管不支持实时联机"; }
    const upload = document.getElementById("btn-upload-music");
    if (upload) upload.textContent = "📁 管理曲库（GitHub）";
    const owner = document.getElementById("btn-owner-switch");
    const start = document.getElementById("start-ai-btn");
    const input = document.getElementById("user-input");
    const send = document.getElementById("send-btn");
    if (owner) owner.hidden = true;
    if (start) start.hidden = true;
    if (input) { input.disabled = true; input.placeholder = "静态托管版本不提供云端 AI"; }
    if (send) send.disabled = true;
    const chat = document.getElementById("chat-box");
    if (chat) {
      const notice = document.createElement("p");
      notice.style.cssText = "padding:14px;border:1px solid var(--border);border-radius:14px;background:var(--glass);color:var(--muted);";
      notice.textContent = "AI 对话暂不可用。纯 GitHub Pages 不提供常驻后端；本页面不会向第三方发送聊天内容。";
      chat.append(notice);
    }
    const modal = document.querySelector("#profile-modal .modal-content");
    if (modal && !document.getElementById("github-profile-note")) {
      const note = document.createElement("p"); note.id = "github-profile-note";
      note.style.cssText = "font-size:.82rem;color:var(--muted);margin:-8px 0 14px;";
      note.textContent = "保存只作用于当前浏览器。公开资料需更新仓库 public/data/profile.json。";
      modal.querySelector("h3")?.insertAdjacentElement("afterend", note);
    }
  });
})();