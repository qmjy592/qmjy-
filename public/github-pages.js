(() => {
  "use strict";
  const REPO = "qmjy1/qmjy1.github.io";
  const API_BASE = "https://qmjy-portal.qmjy.workers.dev";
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
    const fallback = await readJson("./data/profile.json", {});
    let remote = {};
    try {
      const response = await nativeFetch(API_BASE + "/profile/get", { cache: "no-store", mode: "cors" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      profileCache = await response.json();
      remote = profileCache || {};
    } catch (_) {
      remote = profileCache || {};
    }
    let local = {};
    try { local = JSON.parse(localStorage.getItem("qmjy-pages-profile") || "{}"); } catch (_) {}
    // Empty stale local/API fields must not blank out the preserved profile snapshot.
    const merged = { ...(fallback || {}) };
    for (const source of [remote, local]) {
      for (const [key, value] of Object.entries(source || {})) {
        if (value !== null && value !== undefined && value !== "") merged[key] = value;
      }
    }
    return merged;
  }
  async function getForum() {
    try {
      const response = await nativeFetch(API_BASE + "/forum/get", { cache: "no-store", mode: "cors" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      forumCache = await response.json();
      if (Array.isArray(forumCache) && forumCache.length) return forumCache;
    } catch (_) {}
    if (!forumCache || !forumCache.length) forumCache = await readJson("./data/forum.json", []);
    return forumCache || [];
  }
  async function getMusic() {
    try {
      const response = await nativeFetch(API_BASE + "/music/list", { cache: "no-store", mode: "cors" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      musicCache = await response.json();
    } catch (_) {
      if (!musicCache) musicCache = await readJson("./data/music.json", []);
    }
    return musicCache || [];
  }
  window.fetch = async function(input, init = {}) {
    let url;
    try { url = new URL(input instanceof Request ? input.url : String(input), location.href); }
    catch (_) { return nativeFetch(input, init); }
    if (url.origin !== location.origin) return nativeFetch(input, init);
    const method = String(init.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (method === "GET" && path.endsWith("/music/list")) return json(await getMusic());
    const backend = path.endsWith("/profile/get") || path.endsWith("/profile/update") ||
      path.endsWith("/forum/get") || path.endsWith("/forum/post") ||
      path.endsWith("/stats/get") || path.endsWith("/avatar") ||
      path.endsWith("/upload_avatar") || path.endsWith("/chat") ||
      path.endsWith("/admin/check") || path.endsWith("/admin/login") ||
      path.endsWith("/ai/start") || path.endsWith("/ai/owner-login") ||
      path.startsWith("/api/") || path.startsWith("/music/file/") ||
      path.endsWith("/music/upload");
    if (!backend) return nativeFetch(input, init);
    const target = API_BASE + path + url.search;
    const forwarded = input instanceof Request ? new Request(target, input) : target;
    return nativeFetch(forwarded, { ...init, mode: "cors" });
  };

  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value == null ? "" : String(value);
  };

  // The profile modal references this handler inline; define it in the Pages adapter.
  window.toggleCustomGender = function() {
    const select = document.getElementById("edit-gender");
    const custom = document.getElementById("edit-gender-custom");
    if (!select || !custom) return;
    const visible = select.value === "其他";
    custom.style.display = visible ? "block" : "none";
    custom.setAttribute("aria-hidden", visible ? "false" : "true");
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
    if (avatar) {
      avatar.onerror = () => { avatar.onerror = null; avatar.src = new URL("./avatar.png", document.baseURI).href; };
      const legacyAvatar = localStorage.getItem("qmjy-pages-avatar");
      avatar.src = legacyAvatar || (API_BASE + "/avatar?v=" + Date.now());
    }
    const grid = document.getElementById("social-links");
    if (grid) {
      grid.replaceChildren();
      const bilibili = String(p.bilibili || "").trim();
      const twitter = String(p.twitter || "").trim().replace(/^@/, "");
      const email = String(p.google || "").trim();
      const other = String(p.other || "").trim();
      const bilibiliUrl = /^https?:\/\//i.test(bilibili) ? bilibili : (bilibili ? "https://space.bilibili.com/" + encodeURIComponent(bilibili) : "");
      addSocial(grid, "哔哩哔哩", "📺", bilibili, bilibiliUrl);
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
  window.openProfileModal = async function() {
    if (!(await window.checkPassword())) return;
    await loadProfile();
    document.getElementById("profile-modal").style.display = "flex";
  };
  window.closeProfileModal = () => { document.getElementById("profile-modal").style.display = "none"; };
  window.saveProfile = async function() {
    try {
      const updated = Object.assign({}, await getProfile(), collectProfile());
      const response = await window.fetch("/profile/update", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Admin-Token": sessionStorage.getItem("admin_token") || "" },
        body: JSON.stringify(updated)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "资料保存失败");
      profileCache = updated;
      localStorage.removeItem("qmjy-pages-profile");
      await loadProfile(); closeProfileModal(); showToast("资料已同步到服务器。");
    } catch (error) { showToast(error.message || "资料保存失败"); }
  };
  window.openAccountsModal = async function() {
    if (!(await window.checkPassword())) return;
    await loadProfile(); document.getElementById("accounts-modal").style.display = "flex";
  };
  window.closeAccountsModal = () => { document.getElementById("accounts-modal").style.display = "none"; };
  window.saveAccounts = async function() {
    try {
      const p = await getProfile();
      for (const key of ["bilibili", "twitter", "google", "other"]) {
        const el = document.getElementById("edit-" + key); p[key] = el ? el.value : "";
      }
      const response = await window.fetch("/profile/update", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Admin-Token": sessionStorage.getItem("admin_token") || "" },
        body: JSON.stringify(p)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "账号保存失败");
      profileCache = p;
      localStorage.removeItem("qmjy-pages-profile");
      await loadProfile(); closeAccountsModal(); showToast("媒体账号已同步到服务器。");
    } catch (error) { showToast(error.message || "账号保存失败"); }
  };
  async function syncLegacyAvatar() {
    const legacyAvatar = localStorage.getItem("qmjy-pages-avatar");
    if (!legacyAvatar) return false;
    const response = await window.fetch("/upload_avatar", {
      method: "POST",
      headers: { "X-Admin-Token": sessionStorage.getItem("admin_token") || "" },
      body: legacyAvatar
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "旧头像同步失败");
    localStorage.removeItem("qmjy-pages-avatar");
    const avatar = document.getElementById("home-avatar-img");
    if (avatar) avatar.src = API_BASE + "/avatar?v=" + Date.now();
    return true;
  }
  window.requestEditAvatar = async function() {
    if (!(await window.checkPassword())) return;
    try {
      if (await syncLegacyAvatar()) showToast("已恢复旧设备头像并同步到服务器。");
    } catch (error) { showToast(error.message || "旧头像同步失败"); }
    document.getElementById("avatar-input")?.click();
  };
  window.uploadAvatar = function(event) {
    const file = event?.target?.files?.[0]; if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 1500000) {
      showToast("请选择 1.5 MB 以内的图片。"); event.target.value = ""; return;
    }
    const reader = new FileReader();
    reader.onload = async e => {
      try {
        const response = await window.fetch("/upload_avatar", {
          method: "POST",
          headers: { "X-Admin-Token": sessionStorage.getItem("admin_token") || "" },
          body: String(e.target.result)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "头像上传失败");
        localStorage.removeItem("qmjy-pages-avatar");
        const avatar = document.getElementById("home-avatar-img");
        if (avatar) avatar.src = API_BASE + "/avatar?v=" + Date.now();
        showToast("头像已上传并同步到服务器。");
      } catch (error) { showToast(error.message || "头像上传失败"); }
    };
    reader.readAsDataURL(file); event.target.value = "";
  };

  const MUSIC_MIME_TYPES = {
    mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", aac: "audio/aac",
    wav: "audio/wav", wave: "audio/wav", flac: "audio/flac", ogg: "audio/ogg",
    oga: "audio/ogg", opus: "audio/ogg; codecs=opus", aif: "audio/aiff",
    aiff: "audio/aiff", caf: "audio/x-caf", "3gp": "audio/3gpp",
    amr: "audio/amr", weba: "audio/webm", webm: "audio/webm"
  };
  function musicFileUrl(track) {
    const file = String(track.file || "").split("/").map(encodeURIComponent).join("/");
    return new URL("./music/" + file, document.baseURI).href;
  }
  function musicMime(track) {
    if (track.mime) return track.mime;
    const ext = String(track.file || track.name || "").split(".").pop().toLowerCase();
    return MUSIC_MIME_TYPES[ext] || "";
  }
  window.loadMusicList = async function() {
    currentPlaylist = await getMusic();
    const list = document.getElementById("music-list"); if (!list) return;
    list.replaceChildren();
    const audio = document.getElementById("global-audio");
    currentPlaylist.forEach((track, index) => {
      const row = document.createElement("div"); row.className = "song-item";
      const title = document.createElement("strong"); title.textContent = "🎵 " + track.name;
      const controls = document.createElement("span");
      const mime = musicMime(track);
      const playable = !!audio && !!mime && audio.canPlayType(mime) !== "";
      const button = document.createElement("button");
      button.textContent = playable ? "播放" : "此浏览器不支持";
      button.disabled = !playable;
      if (playable) button.addEventListener("click", () => playMusicByIndex(index));
      const download = document.createElement("a");
      download.href = musicFileUrl(track); download.download = String(track.file || track.name || "audio");
      download.textContent = "下载原文件"; download.style.marginLeft = "8px";
      controls.append(button, download); row.append(title, controls); list.append(row);
    });
    setText("stat-songs", currentPlaylist.length);
  };
  window.playMusicByIndex = function(index) {
    if (index < 0 || index >= currentPlaylist.length) return;
    const track = currentPlaylist[index], audio = document.getElementById("global-audio");
    if (!audio || !track.file) return;
    const mime = musicMime(track);
    if (!mime || audio.canPlayType(mime) === "") {
      showToast("当前浏览器无法直接解码此格式，可下载原文件。"); return;
    }
    currentSongIndex = index;
    audio.pause(); audio.src = musicFileUrl(track); audio.load();
    setText("player-song-name", track.name); setText("play-btn", "⏸");
    document.getElementById("player-bar")?.classList.remove("hidden", "collapsed");
    setText("toggle-collapse-btn", "➖");
    audio.play().catch(() => showToast("请再次点击播放。"));
    if (document.getElementById("playlist-modal")?.classList.contains("show")) renderPlaylist();
  };
  window.requestMusicUpload = () => {
    const input = document.getElementById("music-upload");
    if (input) input.click();
  };
  window.uploadMusic = async function(event) {
    const input = event?.target;
    const files = Array.from(input?.files || []);
    if (!files.length) return;
    const category = window.prompt("请输入歌曲分类（留空为未分类）", "未分类");
    if (category === null) { input.value = ""; return; }
    let uploaded = 0;
    try {
      for (const file of files) {
        if (file.size <= 0 || file.size > 8_000_000) throw new Error(file.name + "：文件必须大于 0 且不超过 8 MB。");
        const ext = file.name.split(".").pop().toLowerCase();
        if (!MUSIC_MIME_TYPES[ext]) throw new Error(file.name + "：不支持此音乐格式。");
        const query = new URLSearchParams({ name: file.name, category: category.trim() || "未分类" });
        const response = await window.fetch("/music/upload?" + query.toString(), {
          method: "POST",
          headers: { "Content-Type": file.type || MUSIC_MIME_TYPES[ext] || "application/octet-stream" },
          body: file
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || file.name + " 上传失败");
        uploaded++;
      }
      musicCache = null;
      await window.loadMusicList();
      showToast("成功上传 " + uploaded + " 首音乐，已保存到云端。");
    } catch (error) {
      showToast((uploaded ? "已上传 " + uploaded + " 首；" : "") + (error.message || "音乐上传失败"));
      if (uploaded) { musicCache = null; await window.loadMusicList(); }
    } finally { if (input) input.value = ""; }
  };

  window.loadPosts = async function() {
    const list = document.getElementById("post-list"); if (!list) return;
    const posts = await getForum();
    list.replaceChildren();
    if (!posts.length) {
      const empty = document.createElement("p"); empty.textContent = "暂无帖子"; list.append(empty);
    }
    for (const post of posts) {
      const card = document.createElement("div"); card.className = "post-item";
      const time = document.createElement("small"); time.textContent = post.time || "";
      const body = document.createElement("div"); body.textContent = post.content || "";
      card.append(time, body); list.append(card);
    }
    setText("stat-posts", posts.length);
  };
  window.submitPost = async function() {
    const input = document.getElementById("post-content");
    const content = input?.value.trim() || "";
    if (!content) return showToast("请先填写帖子内容。");
    try {
      const response = await window.fetch("/forum/post", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "发布失败");
      input.value = ""; forumCache = null;
      await loadPosts(); showToast("帖子已发布到论坛。");
    } catch (error) { showToast(error.message || "论坛服务暂不可用"); }
  };


  document.addEventListener("DOMContentLoaded", async () => {
    try {
      const response = await nativeFetch(API_BASE + "/health", { cache: "no-store", mode: "cors" });
      if (!response.ok) console.warn("qmjy backend health:", response.status);
    } catch (error) {
      console.warn("qmjy backend is not reachable yet:", error);
    }
  });
})();