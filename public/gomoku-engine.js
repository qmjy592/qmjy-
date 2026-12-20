export const SIZE = 15;

export function createBoard() {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
}

export function hasFive(board, x, y, player) {
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    let count = 1;
    for (const sign of [-1, 1]) {
      for (let step = 1; step < 5; step++) {
        const nx = x + dx * step * sign;
        const ny = y + dy * step * sign;
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE || board[ny][nx] !== player) break;
        count++;
      }
    }
    if (count >= 5) return true;
  }
  return false;
}

export function placeMove(board, x, y, player) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= SIZE || y >= SIZE) {
    return { ok: false, reason: "落子位置超出棋盘" };
  }
  if (player !== 1 && player !== 2) return { ok: false, reason: "棋子颜色无效" };
  if (!Array.isArray(board) || board.length !== SIZE || board.some(row => !Array.isArray(row) || row.length !== SIZE)) {
    return { ok: false, reason: "棋盘数据无效" };
  }
  if (board[y][x] !== 0) return { ok: false, reason: "这个位置已经有棋子" };
  const next = board.map(row => row.slice());
  next[y][x] = player;
  const winner = hasFive(next, x, y, player) ? player : 0;
  const draw = !winner && next.every(row => row.every(cell => cell !== 0));
  return { ok: true, board: next, winner, draw, nextPlayer: winner || draw ? 0 : 3 - player };
}

function lineValue(count, open) {
  if (count >= 5) return 100000000;
  if (count === 4) return open === 2 ? 1000000 : 100000;
  if (count === 3) return open === 2 ? 12000 : 1800;
  if (count === 2) return open === 2 ? 700 : 120;
  return open ? 12 : 2;
}

function scoreAt(board, x, y, player) {
  let total = 0;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    let count = 1;
    let open = 0;
    for (const sign of [-1, 1]) {
      let step = 1;
      while (true) {
        const nx = x + dx * step * sign;
        const ny = y + dy * step * sign;
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) break;
        if (board[ny][nx] === player) { count++; step++; continue; }
        if (board[ny][nx] === 0) open++;
        break;
      }
    }
    total += lineValue(count, open);
  }
  return total;
}

function candidates(board) {
  const found = new Set();
  let occupied = false;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    if (!board[y][x]) continue;
    occupied = true;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < SIZE && ny < SIZE && board[ny][nx] === 0) found.add(ny * SIZE + nx);
    }
  }
  if (!occupied) return [[7, 7]];
  return [...found].map(v => [v % SIZE, Math.floor(v / SIZE)]);
}

function rankedMoves(board, player) {
  const opponent = 3 - player;
  return candidates(board).map(([x, y]) => {
    board[y][x] = player;
    const attack = scoreAt(board, x, y, player);
    board[y][x] = opponent;
    const defend = scoreAt(board, x, y, opponent);
    board[y][x] = 0;
    return { x, y, score: attack + defend * 0.92 };
  }).sort((a, b) => b.score - a.score);
}

export function chooseAiMove(board, level = 1, random = Math.random) {
  const safeLevel = Math.max(1, Math.min(4, Number(level) || 1));
  const ranked = rankedMoves(board.map(row => row.slice()), 2);
  if (!ranked.length) return null;
  if (safeLevel === 1) {
    const near = ranked.filter(m => m.score > 20).slice(0, Math.min(18, ranked.length));
    const pool = near.length ? near : ranked;
    return pool[Math.floor(random() * pool.length)] || null;
  }
  if (safeLevel === 2) return ranked[0];
  if (safeLevel === 3) {
    const boardCopy = board.map(row => row.slice());
    for (const move of ranked) {
      boardCopy[move.y][move.x] = 2;
      const win = hasFive(boardCopy, move.x, move.y, 2);
      boardCopy[move.y][move.x] = 0;
      if (win) return move;
    }
    for (const move of ranked) {
      boardCopy[move.y][move.x] = 1;
      const mustBlock = hasFive(boardCopy, move.x, move.y, 1);
      boardCopy[move.y][move.x] = 0;
      if (mustBlock) return move;
    }
    return ranked[0];
  }
  const top = ranked.slice(0, 10);
  let best = top[0], bestValue = -Infinity;
  for (const move of top) {
    const next = board.map(row => row.slice());
    next[move.y][move.x] = 2;
    if (hasFive(next, move.x, move.y, 2)) return move;
    const replies = rankedMoves(next, 1).slice(0, 7);
    const worstReply = replies.length ? replies[0].score : 0;
    const value = move.score - worstReply * 0.88;
    if (value > bestValue) { bestValue = value; best = move; }
  }
  return best;
}
