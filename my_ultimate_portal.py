# Copyright (c) 2024 卢清茗. All Rights Reserved. 未经授权禁止修改和分发。
import json, os, requests, base64, urllib.parse, re, datetime, threading, time, random, secrets, mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROFILE_FILE = os.path.join(BASE_DIR, "profile.json")
FORUM_FILE = os.path.join(BASE_DIR, "forum.json")
AVATAR_FILE = os.path.join(BASE_DIR, "avatar.png")
MUSIC_DIR = os.path.join(BASE_DIR, "music")
CLOUD_API_URL = "https://api.deepseek.com/chat/completions"
CLOUD_API_KEY = os.environ.get("DEEPSEEK_API_KEY", "")
OWNER_MODE_PASSWORD = os.environ.get("OWNER_MODE_PASSWORD", "")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "")
CLOUD_MODEL_NAME = "deepseek-chat"
CHAT_SEMAPHORE = threading.Semaphore(1)
AI_OWNER_SESSIONS = {}
AI_OWNER_LOCK = threading.Lock()
ADMIN_SESSIONS = {}
ADMIN_LOGIN_ATTEMPTS = {}
ADMIN_LOCK = threading.Lock()
GOMOKU = {
    "board": [[0]*15 for _ in range(15)],
    "current_player": 0, "status": "waiting", "winner": None,
    "turn_time_limit": 30, "turn_start_time": 0,
    "undo_left": {"black": 3, "white": 3}, "draw_left": {"black": 3, "white": 3},
    "pending_action": None, "requester": None,
    "players": {"p1": None, "p2": None},
    "session_tokens": {"p1": None, "p2": None},
    "match_ready": {"p1": False, "p2": False},
    "play_ready": {"p1": False, "p2": False},
    "roles": {"p1": None, "p2": None},
    "last_move": None, "move_count": 0, "last_action_msg": "等待玩家加入..."
}
gomoku_lock = threading.Lock()
def check_win(x, y, player):
    for dx, dy in ([1,0],[0,1],[1,1],[1,-1]):
        cnt = 1
        for s in (1, -1):
            for i in range(1, 5):
                nx, ny = x + dx*i*s, y + dy*i*s
                if 0 <= nx < 15 and 0 <= ny < 15 and GOMOKU["board"][ny][nx] == player: cnt += 1
                else: break
        if cnt >= 5: return True
    return False
if not os.path.exists(MUSIC_DIR): os.makedirs(MUSIC_DIR)
if not os.path.exists(FORUM_FILE):
    with open(FORUM_FILE, 'w', encoding='utf-8') as f: json.dump([], f)
if not os.path.exists(PROFILE_FILE):
    with open(PROFILE_FILE, 'w', encoding='utf-8') as f:
        json.dump({"nickname": "芊茗静语", "cn_name": "卢清茗", "jp_name": "せんめいせいご", "gender": "女", "birth": "2009-10-30", "mbti": "INFP", "location": "广西南宁市兴宁区", "motto": "我们活着，就是对恶意最大的反抗！", "exp": "暂无记录...", "hrt": "暂无记录...", "bilibili": "点击修改添加", "twitter": "点击修改添加", "google": "点击修改添加", "other": "点击修改添加"}, f, ensure_ascii=False)
class AI(BaseHTTPRequestHandler):
    def is_admin_request(self):
        token = self.headers.get("X-Admin-Token", "")
        if not token: return False
        now = time.time()
        with ADMIN_LOCK:
            expires_at = ADMIN_SESSIONS.get(token, 0)
            if expires_at <= now:
                ADMIN_SESSIONS.pop(token, None)
                return False
            return True
    def allow_admin_login(self):
        ip = self.client_address[0]
        now = time.time()
        with ADMIN_LOCK:
            window_start, count = ADMIN_LOGIN_ATTEMPTS.get(ip, (now, 0))
            if now - window_start >= 600: window_start, count = now, 0
            if count >= 5: return False
            ADMIN_LOGIN_ATTEMPTS[ip] = (window_start, count + 1)
            return True
    def send_json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status); self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body))); self.send_header('Cache-Control', 'no-store')
        self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        self.path = self.path.split("?")[0]
        if self.path == '/admin/check':
            if self.is_admin_request(): self.send_json({"status": "ok"})
            else: self.send_json({"error": "管理员会话无效"}, 401)
        elif self.path == '/avatar':
            if os.path.exists(AVATAR_FILE):
                image_data = open(AVATAR_FILE, 'rb').read()
                if image_data.startswith(b'\\x89PNG\\r\\n\\x1a\\n'): image_type = 'image/png'
                elif image_data.startswith(b'\\xff\\xd8\\xff'): image_type = 'image/jpeg'
                elif image_data.startswith(b'RIFF') and image_data[8:12] == b'WEBP': image_type = 'image/webp'
                else: image_type = 'application/octet-stream'
                self.send_response(200); self.send_header('Content-Type', image_type)
                self.send_header('Content-Length', str(len(image_data))); self.end_headers()
                self.wfile.write(image_data)
            else:
                fallback = os.path.join(BASE_DIR, 'public', 'avatar.svg')
                if os.path.isfile(fallback):
                    data = open(fallback, 'rb').read()
                    self.send_response(200); self.send_header('Content-Type', 'image/svg+xml; charset=utf-8')
                    self.send_header('Content-Length', str(len(data))); self.end_headers(); self.wfile.write(data)
                else: self.send_response(404); self.end_headers()
        elif self.path == '/profile/get':
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers()
            self.wfile.write(open(PROFILE_FILE, 'rb').read())
        elif self.path == '/forum/get':
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers()
            self.wfile.write(open(FORUM_FILE, 'rb').read())
        elif self.path == '/stats/get':
            stats = {"days": 0, "songs": 0, "posts": 0}
            try:
                profile = json.load(open(PROFILE_FILE, 'r', encoding='utf-8'))
                stats["days"] = (datetime.datetime.now() - datetime.datetime.strptime(profile.get('birth', '2009-10-30'), "%Y-%m-%d")).days
                if os.path.exists(MUSIC_DIR):
                    for cat in os.listdir(MUSIC_DIR):
                        cat_dir = os.path.join(MUSIC_DIR, cat)
                        if os.path.isdir(cat_dir): stats["songs"] += len([f for f in os.listdir(cat_dir) if f.lower().endswith(('.mp3', '.wav', '.ogg', '.m4a'))])
                if os.path.exists(FORUM_FILE): stats["posts"] = len(json.load(open(FORUM_FILE, 'r', encoding='utf-8')))
            except: pass
            self.send_json(stats)
        elif self.path == '/music/list':
            musics = []
            if os.path.exists(MUSIC_DIR):
                for cat in os.listdir(MUSIC_DIR):
                    cat_dir = os.path.join(MUSIC_DIR, cat)
                    if os.path.isdir(cat_dir):
                        for f in sorted(os.listdir(cat_dir), reverse=True):
                            if f.lower().endswith(('.mp3', '.wav', '.ogg', '.m4a')): musics.append({"name": f, "file": f"{cat}/{f}", "category": cat})
            self.send_json(musics)
        elif self.path.startswith('/music/file/'):
            filename = urllib.parse.unquote(self.path[len('/music/file/'):])
            music_root = os.path.realpath(MUSIC_DIR)
            filepath = os.path.realpath(os.path.join(music_root, filename))
            if os.path.commonpath((music_root, filepath)) != music_root or not os.path.isfile(filepath):
                self.send_response(404); self.end_headers(); return
            ext = os.path.splitext(filename)[1].lower()
            content_type = {'.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4'}.get(ext)
            if not content_type:
                self.send_response(404); self.end_headers(); return
            file_size = os.path.getsize(filepath)
            range_header = self.headers.get('Range')
            if range_header:
                match = re.fullmatch(r'bytes=(\d+)-(\d*)', range_header.strip())
                if not match:
                    self.send_response(416); self.send_header('Content-Range', f'bytes */{file_size}'); self.end_headers(); return
                start = int(match.group(1)); end = int(match.group(2)) if match.group(2) else file_size - 1
                if start >= file_size or end < start:
                    self.send_response(416); self.send_header('Content-Range', f'bytes */{file_size}'); self.end_headers(); return
                end = min(end, file_size - 1)
                length = end - start + 1
                self.send_response(206); self.send_header('Content-Type', content_type); self.send_header('Accept-Ranges', 'bytes')
                self.send_header('Content-Range', f'bytes {start}-{end}/{file_size}'); self.send_header('Content-Length', str(length)); self.end_headers()
                try:
                    with open(filepath, 'rb') as stream:
                        stream.seek(start); remaining = length
                        while remaining:
                            chunk = stream.read(min(65536, remaining))
                            if not chunk: break
                            self.wfile.write(chunk); remaining -= len(chunk)
                except (BrokenPipeError, ConnectionResetError): pass
            else:
                self.send_response(200); self.send_header('Content-Type', content_type); self.send_header('Content-Length', str(file_size)); self.send_header('Accept-Ranges', 'bytes'); self.end_headers()
                try:
                    with open(filepath, 'rb') as stream: self.wfile.write(stream.read())
                except (BrokenPipeError, ConnectionResetError): pass
        elif self.path == '/api/state':
            with gomoku_lock:
                if GOMOKU["status"] == "playing" and GOMOKU["pending_action"] is None:
                    time_left = max(0, int(GOMOKU["turn_time_limit"] - (time.time() - GOMOKU["turn_start_time"])))
                    if time_left <= 0:
                        GOMOKU["status"] = "over"; GOMOKU["winner"] = "白棋" if GOMOKU["current_player"] == 1 else "黑棋"; GOMOKU["last_action_msg"] = f"⏰超时！{GOMOKU['winner']}胜利"
                else: time_left = 0
                self.send_json({"board": GOMOKU["board"], "current_player": GOMOKU["current_player"], "status": GOMOKU["status"], "winner": GOMOKU["winner"], "time_left": time_left, "undo_left": GOMOKU["undo_left"], "draw_left": GOMOKU["draw_left"], "pending_action": GOMOKU["pending_action"], "requester": GOMOKU["requester"], "last_action_msg": GOMOKU["last_action_msg"], "players": GOMOKU["players"], "match_ready": GOMOKU["match_ready"], "play_ready": GOMOKU["play_ready"], "roles": GOMOKU["roles"]})
        else:
            try:
                public_root = os.path.realpath(os.path.join(BASE_DIR, 'public'))
                relative = urllib.parse.unquote(self.path).lstrip('/')
                if relative in ('', 'index.html'): relative = 'index.html'
                candidate = os.path.realpath(os.path.join(public_root, relative))
                if os.path.commonpath((public_root, candidate)) != public_root or not os.path.isfile(candidate):
                    candidate = os.path.join(BASE_DIR, 'index.html')
                data = open(candidate, 'rb').read()
                content_type = mimetypes.guess_type(candidate)[0] or 'application/octet-stream'
                if candidate.endswith('.html'): content_type = 'text/html; charset=utf-8'
                self.send_response(200); self.send_header('Content-Type', content_type)
                self.send_header('Content-Length', str(len(data)))
                self.send_header('Cache-Control', 'no-store' if candidate.endswith('.html') else 'public, max-age=3600')
                self.end_headers(); self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError): pass
    def do_POST(self):
        l = int(self.headers['Content-Length']); raw = self.rfile.read(l)
        if self.path == '/admin/login':
            if not ADMIN_PASSWORD or len(ADMIN_PASSWORD) < 16: return self.send_json({"error": "管理员密码尚未配置。"}, 503)
            if not self.allow_admin_login(): return self.send_json({"error": "登录尝试过于频繁，请 10 分钟后再试。"}, 429)
            try:
                data = json.loads(raw)
                password = data.get("password", "") if isinstance(data, dict) else ""
                if not isinstance(password, str) or not secrets.compare_digest(password, ADMIN_PASSWORD):
                    return self.send_json({"error": "管理员密码错误。"}, 401)
                token = secrets.token_urlsafe(32)
                expires_at = int(time.time()) + 43200
                with ADMIN_LOCK: ADMIN_SESSIONS[token] = expires_at
                self.send_json({"status": "ok", "admin_token": token, "expires_at": expires_at})
            except Exception: self.send_json({"error": "管理员登录请求无效"}, 400)
        elif self.path == '/upload_avatar':
            if not self.is_admin_request(): return self.send_json({"error": "需要管理员登录"}, 403)
            if len(raw) > 7_000_000: return self.send_json({"error": "头像不能超过 5 MB"}, 400)
            try:
                match = re.fullmatch(r'data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)', raw.decode('utf-8'))
                if not match: return self.send_json({"error": "头像格式无效"}, 400)
                image_bytes = base64.b64decode(match.group(2), validate=True)
                if len(image_bytes) > 5_000_000: return self.send_json({"error": "头像不能超过 5 MB"}, 400)
                with open(AVATAR_FILE, 'wb') as f: f.write(image_bytes)
                self.send_json({"status": "ok"})
            except Exception as e: self.send_response(500); self.end_headers(); self.wfile.write(str(e).encode())
        elif self.path == '/profile/update':
            if not self.is_admin_request(): return self.send_json({"error": "需要管理员登录"}, 403)
            try:
                json.dump(json.loads(raw), open(PROFILE_FILE, 'w', encoding='utf-8'), ensure_ascii=False)
                self.send_response(200); self.end_headers(); self.wfile.write(b'ok')
            except Exception as e: self.send_response(500); self.end_headers(); self.wfile.write(str(e).encode())
        elif self.path == '/forum/post':
            try:
                data = json.loads(raw); posts = json.load(open(FORUM_FILE, 'r', encoding='utf-8'))
                posts.insert(0, {"content": data['content'], "time": datetime.datetime.now().strftime("%m月%d日 %H:%M")})
                json.dump(posts, open(FORUM_FILE, 'w', encoding='utf-8'), ensure_ascii=False)
                self.send_response(200); self.end_headers(); self.wfile.write(b'ok')
            except Exception as e: self.send_response(500); self.end_headers(); self.wfile.write(str(e).encode())
        elif self.path == '/music/upload':
            if not self.is_admin_request(): return self.send_json({"error": "需要管理员登录"}, 403)
            try:
                if len(raw) > 15_000_000: return self.send_json({"error": "音乐文件过大"}, 400)
                data = json.loads(raw)
                cat = "".join(ch for ch in str(data.get('category', '未分类')) if ch.isalnum() or ch in "._-()[] ").strip(" .") or "未分类"
                cat_dir = os.path.realpath(os.path.join(MUSIC_DIR, cat))
                music_root = os.path.realpath(MUSIC_DIR)
                if os.path.commonpath((music_root, cat_dir)) != music_root: return self.send_json({"error": "分类名称无效"}, 400)
                if not os.path.exists(cat_dir): os.makedirs(cat_dir)
                safe_name = "".join([c for c in str(data['name']) if c.isalnum() or c in "._-()[] "])
                if not safe_name.lower().endswith(('.mp3', '.wav', '.ogg', '.m4a')): safe_name += ".mp3"
                audio_data = str(data.get('data', ''))
                match = re.fullmatch(r'data:audio/[A-Za-z0-9.+-]+;base64,([A-Za-z0-9+/=]+)', audio_data)
                if not match: return self.send_json({"error": "音频数据格式无效"}, 400)
                audio_bytes = base64.b64decode(match.group(1), validate=True)
                if len(audio_bytes) > 10_000_000: return self.send_json({"error": "音乐文件不能超过 10 MB"}, 400)
                with open(os.path.join(cat_dir, safe_name), 'wb') as f: f.write(audio_bytes)
                self.send_json({"status": "ok"})
            except Exception as e: self.send_response(500); self.end_headers(); self.wfile.write(str(e).encode())
        elif self.path == '/ai/owner-login':
            if not OWNER_MODE_PASSWORD or len(OWNER_MODE_PASSWORD) < 16: return self.send_json({"error": "主人模式尚未配置或密码强度不足。"}, 503)
            if not self.allow_admin_login(): return self.send_json({"error": "登录尝试过于频繁，请 10 分钟后再试。"}, 429)
            try:
                data = json.loads(raw)
                password = data.get("password", "") if isinstance(data, dict) else ""
                if not isinstance(password, str) or not secrets.compare_digest(password, OWNER_MODE_PASSWORD):
                    return self.send_json({"error": "密码错误。"}, 401)
                token = secrets.token_urlsafe(32)
                expires_at = int(time.time()) + 43200
                with AI_OWNER_LOCK: AI_OWNER_SESSIONS[token] = expires_at
                self.send_json({"status": "ok", "owner_token": token, "expires_at": expires_at})
            except Exception: self.send_json({"error": "主人模式登录请求无效"}, 400)
        elif self.path == '/ai/start':
            if CLOUD_API_KEY: self.send_json({"status": "cloud_ready"})
            else: self.send_json({"status": "unavailable", "message": "AI 服务尚未配置。"}, 503)
        elif self.path == '/api/join':
            try:
                data = json.loads(raw)
                supplied = data.get("session_token", "") if isinstance(data, dict) else ""
                with gomoku_lock:
                    role = next((slot for slot in ("p1", "p2") if supplied and GOMOKU["session_tokens"][slot] == supplied), None)
                    token = supplied if role else secrets.token_urlsafe(32)
                    if role is None:
                        if GOMOKU["session_tokens"]["p1"] is None: role = "p1"
                        elif GOMOKU["session_tokens"]["p2"] is None: role = "p2"
                        else: role = "spectator"
                        if role != "spectator":
                            GOMOKU["session_tokens"][role] = token
                            GOMOKU["players"][role] = True
                    if GOMOKU["players"]["p1"] and GOMOKU["players"]["p2"] and GOMOKU["status"] == "waiting":
                        GOMOKU["status"] = "ready_match"; GOMOKU["last_action_msg"] = "双方已连接，请点击开始游戏！"
                    result = {"role": role, "status": GOMOKU["status"]}
                    if role != "spectator": result["session_token"] = token
                    self.send_json(result)
            except Exception: self.send_json({"error": "加入游戏请求无效"}, 400)
        elif self.path == '/api/action':
            try:
                data = json.loads(raw)
                if not isinstance(data, dict): return self.send_json({"error": "请求格式无效"}, 400)
                token = data.get("session_token", "")
                action = data.get("action")
                with gomoku_lock:
                    role = next((slot for slot in ("p1", "p2") if token and GOMOKU["session_tokens"][slot] == token), None)
                    if role is None: return self.send_json({"error": "玩家会话无效，请重新加入游戏"}, 401)
                    if action == "reset":
                        GOMOKU["board"] = [[0]*15 for _ in range(15)]
                        GOMOKU["current_player"] = 0
                        GOMOKU["status"] = "ready_match" if GOMOKU["players"]["p1"] and GOMOKU["players"]["p2"] else "waiting"
                        GOMOKU["winner"] = None; GOMOKU["move_count"] = 0; GOMOKU["last_move"] = None
                        GOMOKU["undo_left"] = {"black": 3, "white": 3}; GOMOKU["draw_left"] = {"black": 3, "white": 3}
                        GOMOKU["pending_action"] = None; GOMOKU["requester"] = None
                        GOMOKU["match_ready"] = {"p1": False, "p2": False}; GOMOKU["play_ready"] = {"p1": False, "p2": False}
                        GOMOKU["roles"] = {"p1": None, "p2": None}; GOMOKU["last_action_msg"] = "游戏已重置，请重新点击开始游戏！"
                        return self.send_json({"status": "ok"})
                    if action == "ready_match":
                        if GOMOKU["status"] == "ready_match":
                            GOMOKU["match_ready"][role] = True
                            if all(GOMOKU["match_ready"].values()):
                                roles = ["black", "white"]; random.shuffle(roles)
                                GOMOKU["roles"] = {"p1": roles[0], "p2": roles[1]}
                                GOMOKU["status"] = "ready_play"; GOMOKU["last_action_msg"] = "身份已分配，请双方点击准备就绪！"
                        return self.send_json({"status": "ok"})
                    if action == "ready_play":
                        if GOMOKU["status"] == "ready_play":
                            GOMOKU["play_ready"][role] = True
                            if all(GOMOKU["play_ready"].values()):
                                GOMOKU["status"] = "playing"; GOMOKU["current_player"] = 1
                                GOMOKU["turn_start_time"] = time.time(); GOMOKU["last_action_msg"] = "对弈开始，黑棋先手！"
                        return self.send_json({"status": "ok"})
                    if GOMOKU["status"] != "playing": return self.send_json({"error": "游戏未开始或已结束"})
                    my_role = GOMOKU["roles"].get(role)
                    if my_role is None: return self.send_json({"error": "身份未分配或已重置，请等待另一方重连"})
                    if GOMOKU["pending_action"] is not None and action not in ["agree", "reject"]:
                        return self.send_json({"error": "请先处理对方的请求"})
                    if action in ["agree", "reject"]:
                        if GOMOKU["pending_action"] is None: return self.send_json({"error": "没有待处理请求"})
                        if GOMOKU["requester"] == my_role: return self.send_json({"error": "不能处理自己发起的请求"})
                        if action == "agree":
                            if GOMOKU["pending_action"] == "undo":
                                if GOMOKU["last_move"]:
                                    x, y = GOMOKU["last_move"]; GOMOKU["board"][y][x] = 0
                                    GOMOKU["current_player"] = 1 if GOMOKU["current_player"] == 2 else 2
                                    GOMOKU["move_count"] -= 1; GOMOKU["last_move"] = None
                                    if GOMOKU["requester"] in GOMOKU["undo_left"]: GOMOKU["undo_left"][GOMOKU["requester"]] -= 1
                                    GOMOKU["last_action_msg"] = f"{GOMOKU['requester']} 悔棋成功"
                            elif GOMOKU["pending_action"] == "draw":
                                GOMOKU["status"] = "over"; GOMOKU["winner"] = "和棋"
                                if GOMOKU["requester"] in GOMOKU["draw_left"]: GOMOKU["draw_left"][GOMOKU["requester"]] -= 1
                                GOMOKU["last_action_msg"] = "双方同意和棋"
                            GOMOKU["pending_action"] = None; GOMOKU["requester"] = None
                            GOMOKU["turn_start_time"] = time.time() - (GOMOKU["turn_time_limit"] - GOMOKU.get("paused_time_left", 30))
                        else:
                            GOMOKU["last_action_msg"] = "对方拒绝了请求"; GOMOKU["pending_action"] = None; GOMOKU["requester"] = None
                            GOMOKU["turn_start_time"] = time.time() - (GOMOKU["turn_time_limit"] - GOMOKU.get("paused_time_left", 30))
                        return self.send_json({"status": "ok"})
                    if my_role != ("black" if GOMOKU["current_player"] == 1 else "white"):
                        return self.send_json({"error": "未轮到你操作"})
                    if action == "undo":
                        if not GOMOKU["last_move"]: return self.send_json({"error": "当前没有可悔的落子"})
                        if GOMOKU["undo_left"].get(my_role, 0) <= 0: return self.send_json({"error": "次数已用完"})
                        GOMOKU["paused_time_left"] = max(0, int(GOMOKU["turn_time_limit"] - (time.time() - GOMOKU["turn_start_time"])))
                        GOMOKU["pending_action"] = "undo"; GOMOKU["requester"] = my_role; GOMOKU["last_action_msg"] = f"{my_role} 请求悔棋"
                        return self.send_json({"status": "ok"})
                    if action == "draw":
                        if GOMOKU["draw_left"].get(my_role, 0) <= 0: return self.send_json({"error": "次数已用完"})
                        GOMOKU["paused_time_left"] = max(0, int(GOMOKU["turn_time_limit"] - (time.time() - GOMOKU["turn_start_time"])))
                        GOMOKU["pending_action"] = "draw"; GOMOKU["requester"] = my_role; GOMOKU["last_action_msg"] = f"{my_role} 请求和棋"
                        return self.send_json({"status": "ok"})
                    if action == "place":
                        x = data.get("x"); y = data.get("y")
                        if type(x) is not int or type(y) is not int or x < 0 or x >= 15 or y < 0 or y >= 15 or GOMOKU["board"][y][x] != 0: return self.send_json({"error": "位置无效"})
                        player_num = 1 if my_role == "black" else 2
                        GOMOKU["board"][y][x] = player_num; GOMOKU["last_move"] = (x, y); GOMOKU["move_count"] += 1
                        if check_win(x, y, player_num):
                            GOMOKU["status"] = "over"; GOMOKU["winner"] = "黑棋" if my_role == "black" else "白棋"; GOMOKU["last_action_msg"] = f"{GOMOKU['winner']} 胜利！"; return self.send_json({"status": "ok"})
                        if GOMOKU["move_count"] == 225:
                            GOMOKU["status"] = "over"; GOMOKU["winner"] = "和棋"; GOMOKU["last_action_msg"] = "棋盘已满，和棋"; return self.send_json({"status": "ok"})
                        GOMOKU["current_player"] = 2 if my_role == "black" else 1; GOMOKU["turn_start_time"] = time.time(); return self.send_json({"status": "ok"})
                    return self.send_json({"error": "不支持的操作"}, 400)
            except Exception as e:
                import traceback
                traceback.print_exc()
                self.send_response(500); self.send_header('Content-Type', 'application/json'); self.end_headers()
                self.wfile.write(json.dumps({"error": f"后端异常: {str(e)}"}).encode())
        elif self.path == '/chat':
            data = json.loads(raw)
            owner_token = data.get("owner_token", "") if isinstance(data, dict) else ""
            with AI_OWNER_LOCK:
                expires_at = AI_OWNER_SESSIONS.get(owner_token, 0)
                is_owner = bool(owner_token and expires_at > time.time())
                if owner_token and not is_owner: AI_OWNER_SESSIONS.pop(owner_token, None)
            if owner_token and not is_owner: return self.send_json({"reply": "主人模式会话已过期，请重新登录。"}, 401)
            if not CHAT_SEMAPHORE.acquire(timeout=5): return self.send_json({"reply": "AI 正在被别人占用，请稍后再试~"})
            try:
                prompt_text = "你是站点主人的专属 AI 伙伴。请保持温柔、真诚、简洁；只依据本轮对话中提供的信息回答，不要声称拥有未提供的长期记忆。" if is_owner else "你是一个客观、中立的通用 AI 助手。请保持礼貌、专业、简洁地回答问题。"
                payload = {"model": CLOUD_MODEL_NAME, "messages": [{"role": "system", "content": prompt_text}, {"role": "user", "content": data.get('message', '')}], "temperature": 0.7, "max_tokens": 256}
                headers = {"Content-Type": "application/json", "Authorization": f"Bearer {CLOUD_API_KEY}"}
                r = requests.post(CLOUD_API_URL, headers=headers, json=payload, timeout=60).json()
                reply = r['choices'][0]['message']['content']
            except Exception as e:
                print(f"云端调用错误: {e}"); reply = "云端AI连接失败，请检查API密钥、地址或网络代理。"
            finally: CHAT_SEMAPHORE.release()
            self.send_json({"reply": reply})
if __name__ == '__main__':
    print("🔥 静语的专属空间后端服务器（完整版）已启动！")
    ThreadingHTTPServer(('0.0.0.0', 8001), AI).serve_forever()
