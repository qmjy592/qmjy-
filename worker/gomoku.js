export function createInitialGomokuState() {
  return {
    board: Array.from({ length: 15 }, () => Array(15).fill(0)),
    current_player: 0, status: "waiting", winner: null, turn_start_ms: 0,
    turn_time_limit: 30, undo_left: { black: 3, white: 3 }, draw_left: { black: 3, white: 3 },
    pending_action: null, requester: null, players: { p1: false, p2: false },
    match_ready: { p1: false, p2: false }, play_ready: { p1: false, p2: false },
    roles: { p1: null, p2: null }, last_move: null, move_count: 0,
    paused_time_left: 30, last_action_msg: "等待玩家加入...", auth: { p1: null, p2: null },
    last_seen: { p1: 0, p2: 0 }, queue: []
  };
}
export function checkGomokuWin(board, x, y, player) {
  for (const [dx, dy] of [[1,0],[0,1],[1,1],[1,-1]]) {
    let count = 1;
    for (const sign of [1,-1]) for (let i=1;i<5;i++) {
      const nx=x+dx*i*sign, ny=y+dy*i*sign;
      if (nx>=0 && nx<15 && ny>=0 && ny<15 && board[ny][nx]===player) count++;
      else break;
    }
    if (count>=5) return true;
  }
  return false;
}
export function expireGomokuTurn(state, now) {
  if (state.status !== "playing" || state.pending_action) return false;
  const left = Math.max(0, Math.ceil(state.turn_time_limit - (now - state.turn_start_ms) / 1000));
  if (left > 0) return false;
  state.status = "over";
  state.winner = state.current_player === 1 ? "白棋" : "黑棋";
  state.last_action_msg = `⏰超时！${state.winner}胜利`;
  return true;
}
export function publicGomokuState(state, now) {
  let time_left = 0;
  if (state.status === "playing" && !state.pending_action) time_left = Math.max(0, Math.ceil(state.turn_time_limit - (now - state.turn_start_ms) / 1000));
  return {
    board: state.board, current_player: state.current_player, status: state.status, winner: state.winner,
    time_left, undo_left: state.undo_left, draw_left: state.draw_left, pending_action: state.pending_action,
    requester: state.requester, last_action_msg: state.last_action_msg, players: state.players,
    match_ready: state.match_ready, play_ready: state.play_ready, roles: state.roles
  };
}
function fail(message, status=400) { return { changed:false, status, body:{ error:message } }; }
export function applyGomokuAction(state, slot, data, now) {
  const action = String(data.action || "");
  if (action === "reset") {
    const players = { ...state.players }, auth = { ...state.auth };
    const last_seen = { ...(state.last_seen || {}) }, queue = [...(state.queue || [])];
    const fresh = createInitialGomokuState();
    fresh.players = players; fresh.auth = auth; fresh.last_seen = last_seen; fresh.queue = queue;
    fresh.status = players.p1 && players.p2 ? "ready_match" : "waiting";
    fresh.last_action_msg = "游戏已重置，请重新点击开始游戏！";
    Object.assign(state, fresh);
    return { changed:true, body:{ status:"ok" } };
  }
  if (action === "ready_match") {
    if (state.status !== "ready_match") return fail("当前不能开始匹配");
    state.match_ready[slot] = true;
    if (state.match_ready.p1 && state.match_ready.p2) {
      const colors = Math.random() < 0.5 ? ["black","white"] : ["white","black"];
      state.roles = { p1:colors[0], p2:colors[1] };
      state.status = "ready_play"; state.last_action_msg = "身份已分配，请双方点击准备就绪！";
    }
    return { changed:true, body:{ status:"ok" } };
  }
  if (action === "ready_play") {
    if (state.status !== "ready_play") return fail("当前不能准备就绪");
    state.play_ready[slot] = true;
    if (state.play_ready.p1 && state.play_ready.p2) {
      state.status = "playing"; state.current_player = 1; state.turn_start_ms = now;
      state.last_action_msg = "对弈开始，黑棋先手！";
    }
    return { changed:true, body:{ status:"ok" } };
  }
  const color = state.roles?.[slot];
  if (!color) return fail("身份未分配或已重置，请等待双方重新准备");
  if (state.pending_action) {
    if (!["agree","reject"].includes(action)) return fail("请先处理对方的请求");
    if (state.requester === color) return fail("不能处理自己发起的请求");
    if (action === "agree") {
      if (state.pending_action === "undo") {
        if (!state.last_move) return fail("没有可撤销的落子");
        const [x,y,player] = state.last_move;
        state.board[y][x]=0; state.move_count=Math.max(0,state.move_count-1);
        state.current_player=player; state.last_move=null; state.undo_left[state.requester]--;
        state.last_action_msg = `${state.requester} 悔棋成功`;
      } else {
        state.status="over"; state.winner="和棋";
        state.draw_left[state.requester]--; state.last_action_msg="双方同意和棋";
      }
    } else state.last_action_msg="对方拒绝了请求";
    state.pending_action=null; state.requester=null;
    state.turn_start_ms=now-(state.turn_time_limit-state.paused_time_left)*1000;
    return { changed:true, body:{ status:"ok" } };
  }
  if (state.status !== "playing") return fail("游戏未开始或已结束");
  const playerNum = color === "black" ? 1 : 2;
  if (state.current_player !== playerNum) return fail("未轮到你操作");
  if (expireGomokuTurn(state, now)) return fail("本回合已超时，游戏结束");
  if (action === "undo" || action === "draw") {
    if (action === "undo" && !state.last_move) return fail("当前没有可悔的落子");
    const counter = action === "undo" ? state.undo_left : state.draw_left;
    if (counter[color] <= 0) return fail("次数已用完");
    state.paused_time_left=Math.max(0,Math.ceil(state.turn_time_limit-(now-state.turn_start_ms)/1000));
    state.pending_action=action; state.requester=color;
    state.last_action_msg = action === "undo" ? `${color} 请求悔棋` : `${color} 请求和棋`;
    return { changed:true, body:{ status:"ok" } };
  }
  if (action !== "place") return fail("不支持的操作");
  const x=Number(data.x), y=Number(data.y);
  if (!Number.isInteger(x)||!Number.isInteger(y)||x<0||x>=15||y<0||y>=15||state.board[y][x]!==0) return fail("位置无效");
  state.board[y][x]=playerNum; state.last_move=[x,y,playerNum]; state.move_count++;
  if (checkGomokuWin(state.board,x,y,playerNum)) {
    state.status="over"; state.winner=color==="black"?"黑棋":"白棋";
    state.last_action_msg=`${state.winner} 胜利！`;
  } else if (state.move_count===225) {
    state.status="over"; state.winner="和棋"; state.last_action_msg="棋盘已满，和棋";
  } else {
    state.current_player=playerNum===1?2:1; state.turn_start_ms=now;
  }
  return { changed:true, body:{ status:"ok" } };
}
