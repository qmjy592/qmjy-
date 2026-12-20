import { createBoard, placeMove, chooseAiMove, SIZE } from "./gomoku-engine.js";

const originalJoin = window.joinGomoku;
const originalFetch = window.fetchGomokuState;
const originalReset = window.gomokuReset;
const originalAction = window.gomokuAction;
const originalInput = window.handleGomokuInput;
let mode = "offline";
let board = createBoard();
let turn = 1;
let finished = false;
let aiLevel = 1;
let busy = false;
let localBound = false;
let lastMove = null;
let canvas, ctx, statusEl, roleEl, dotEl, timerEl, modeEl, levelWrap, levelEl;

function status(message) { if (statusEl) statusEl.textContent = message; }
function updateTurnUI() {
  if (roleEl) roleEl.textContent = mode === "ai" ? "你执黑，电脑执白" : "离线双人";
  if (dotEl) dotEl.className = "piece-dot " + (turn === 1 ? "black" : "white");
  if (timerEl) timerEl.textContent = "⏱ --";
  if (mode === "ai" && turn === 2) status("电脑思考中…");
  else if (!finished) status(turn === 1 ? "黑棋回合" : "白棋回合");
}
function draw() {
  if (!canvas || !ctx) return;
  const w = canvas.width, pad = w * 0.06, step = (w - pad * 2) / (SIZE - 1);
  ctx.clearRect(0, 0, w, w);
  const grad = ctx.createLinearGradient(0, 0, w, w);
  grad.addColorStop(0, "#e0b184"); grad.addColorStop(1, "#c28b5e");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, w, w);
  ctx.strokeStyle = "rgba(62,39,35,.48)"; ctx.lineWidth = Math.max(1, w / 400);
  for (let i = 0; i < SIZE; i++) {
    const p = pad + i * step;
    ctx.beginPath(); ctx.moveTo(pad, p); ctx.lineTo(w - pad, p); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p, pad); ctx.lineTo(p, w - pad); ctx.stroke();
  }
  for (const [x, y] of [[3,3],[11,3],[3,11],[11,11],[7,7]]) {
    ctx.beginPath(); ctx.arc(pad + x * step, pad + y * step, Math.max(2, w / 100), 0, Math.PI * 2);
    ctx.fillStyle = "rgba(62,39,35,.6)"; ctx.fill();
  }
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const piece = board[y][x]; if (!piece) continue;
    const px = pad + x * step, py = pad + y * step, radius = step * .42;
    const g = ctx.createRadialGradient(px-radius*.4, py-radius*.4, radius*.08, px, py, radius*1.2);
    if (piece === 1) { g.addColorStop(0,"#666"); g.addColorStop(.5,"#111"); g.addColorStop(1,"#000"); }
    else { g.addColorStop(0,"#fff"); g.addColorStop(.65,"#e8e8e8"); g.addColorStop(1,"#aaa"); }
    ctx.beginPath(); ctx.arc(px, py, radius, 0, Math.PI*2); ctx.fillStyle = g; ctx.fill();
  }
  if (lastMove) {
    const px = pad + lastMove.x * step, py = pad + lastMove.y * step;
    ctx.strokeStyle = "#e74c3c"; ctx.lineWidth = 2;
    ctx.strokeRect(px-step*.18, py-step*.18, step*.36, step*.36);
  }
}
function resetLocal() {
  board = createBoard(); turn = 1; finished = false; busy = false; lastMove = null;
  draw(); updateTurnUI();
}
function makeMove(x, y, player) {
  if (finished || busy || player !== turn) return false;
  const result = placeMove(board, x, y, player);
  if (!result.ok) { status(result.reason); return false; }
  board = result.board; lastMove = {x, y}; draw();
  if (result.winner) {
    finished = true; status((result.winner === 1 ? "黑棋" : "白棋") + "获胜！");
    if (mode === "ai") roleEl.textContent = result.winner === 1 ? "你赢了" : "电脑获胜";
    return true;
  }
  if (result.draw) { finished = true; status("棋盘已满，平局！"); return true; }
  turn = result.nextPlayer; updateTurnUI();
  return true;
}
function playAi() {
  if (mode !== "ai" || finished || turn !== 2) return;
  busy = true;
  status("电脑思考中…");
  window.setTimeout(() => {
    if (mode !== "ai" || finished || turn !== 2) { busy = false; return; }
    const move = chooseAiMove(board, aiLevel);
    busy = false;
    if (!move) { finished = true; status("棋盘已满，平局！"); return; }
    makeMove(move.x, move.y, 2);
  }, aiLevel === 4 ? 180 : 90);
}
function pointerMove(event) {
  if (mode === "online" || finished || busy || (mode === "ai" && turn !== 1)) return;
  event.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width, scaleY = canvas.height / rect.height;
  const pad = canvas.width * .06, step = (canvas.width - pad * 2) / (SIZE - 1);
  const px = (event.clientX - rect.left) * scaleX, py = (event.clientY - rect.top) * scaleY;
  const x = Math.round((px - pad) / step), y = Math.round((py - pad) / step);
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const tx = pad + x * step, ty = pad + y * step;
  if (Math.hypot(px - tx, py - ty) > step * .52) return;
  if (makeMove(x, y, turn) && mode === "ai" && !finished && turn === 2) playAi();
}
function bindLocalCanvas() {
  if (!canvas) return;
  if (originalInput) {
    canvas.removeEventListener("touchstart", originalInput);
    canvas.removeEventListener("mousedown", originalInput);
  }
  if (!localBound) { canvas.addEventListener("pointerdown", pointerMove); localBound = true; }
}
function unbindLocalCanvas() {
  if (canvas && localBound) canvas.removeEventListener("pointerdown", pointerMove);
  localBound = false;
}
function enterLocal(nextMode) {
  mode = nextMode;
  try { if (gomokuTimer) { clearInterval(gomokuTimer); gomokuTimer = null; } } catch {}
  try { gomokuJoined = true; } catch {}
  bindLocalCanvas();
  if (levelWrap) levelWrap.hidden = mode !== "ai";
  const matchControls = document.getElementById("gomoku-match-controls"); if (matchControls) matchControls.style.display = "none";
  document.getElementById("gomoku-undo")?.setAttribute("hidden", "");
  document.getElementById("gomoku-draw")?.setAttribute("hidden", "");
  document.getElementById("gomoku-role")?.closest("span")?.classList.remove("hidden");
  resetLocal();
}
function enterOnline() {
  mode = "online";
  unbindLocalCanvas();
  if (levelWrap) levelWrap.hidden = true;
  const matchControls = document.getElementById("gomoku-match-controls"); if (matchControls) matchControls.style.display = "flex";
  document.getElementById("gomoku-undo")?.removeAttribute("hidden");
  document.getElementById("gomoku-draw")?.removeAttribute("hidden");
  try { gomokuJoined = false; } catch {}
  if (originalJoin) originalJoin();
}
function selectMode() {
  if (modeEl.value === "online") {
    enterOnline();
    status("正在连接联机服务器…");
  } else enterLocal(modeEl.value);
}
function init() {
  canvas = document.getElementById("gomokuCanvas");
  if (!canvas) return;
  statusEl = document.getElementById("gomoku-status");
  roleEl = document.getElementById("gomoku-role");
  dotEl = document.getElementById("gomoku-turn-dot");
  timerEl = document.getElementById("gomoku-timer");
  modeEl = document.getElementById("gomoku-mode");
  levelWrap = document.getElementById("gomoku-level-wrap");
  levelEl = document.getElementById("gomoku-ai-level");
  ctx = canvas.getContext("2d");
  modeEl?.addEventListener("change", selectMode);
  levelEl?.addEventListener("change", () => { aiLevel = Number(levelEl.value) || 1; });
  document.getElementById("gomoku-new-game")?.addEventListener("click", resetLocal);
  window.addEventListener("resize", () => {
    if (mode === "online") return;
    const width = Math.min(window.innerWidth * .9, 500);
    canvas.width = width; canvas.height = width; draw();
  });
  const width = Math.min(window.innerWidth * .9, 500);
  canvas.width = width; canvas.height = width;
  window.joinGomoku = function() {
    if (mode === "online") return originalJoin?.();
    enterLocal(mode);
  };
  window.fetchGomokuState = function() {
    if (mode === "online") return originalFetch?.();
  };
  window.gomokuReset = function() {
    if (mode === "online") return originalReset?.();
    resetLocal();
  };
  window.gomokuAction = function(action) {
    if (mode === "online") return originalAction?.(action);
    status("离线模式不需要联网操作");
  };
  window.handleGomokuInput = function(event) {
    if (mode === "online" && originalInput) return originalInput(event);
    return pointerMove(event);
  };
  enterLocal("offline");
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
else init();
