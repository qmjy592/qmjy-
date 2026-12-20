import test from "node:test";
import assert from "node:assert/strict";
import { createInitialGomokuState, applyGomokuAction, publicGomokuState, expireGomokuTurn } from "../worker/gomoku.js";

function readyGame() {
  const s=createInitialGomokuState();
  s.players={p1:true,p2:true}; s.status="ready_match";
  applyGomokuAction(s,"p1",{action:"ready_match"},1000);
  applyGomokuAction(s,"p2",{action:"ready_match"},1000);
  applyGomokuAction(s,"p1",{action:"ready_play"},1000);
  applyGomokuAction(s,"p2",{action:"ready_play"},1000);
  return s;
}
function slotFor(s,color) { return s.roles.p1===color?"p1":"p2"; }

test("two players must both confirm match and readiness before play",()=>{
  const s=createInitialGomokuState(); s.players={p1:true,p2:true}; s.status="ready_match";
  assert.equal(applyGomokuAction(s,"p1",{action:"ready_match"},0).body.status,"ok");
  assert.equal(s.status,"ready_match");
  applyGomokuAction(s,"p2",{action:"ready_match"},0);
  assert.equal(s.status,"ready_play");
  applyGomokuAction(s,"p1",{action:"ready_play"},0);
  assert.equal(s.status,"ready_play");
  applyGomokuAction(s,"p2",{action:"ready_play"},0);
  assert.equal(s.status,"playing");
  assert.equal(s.current_player,1);
});

test("a client cannot choose its color or move out of turn",()=>{
  const s=readyGame(), white=slotFor(s,"white");
  const denied=applyGomokuAction(s,white,{action:"place",x:7,y:7},2000);
  assert.equal(denied.status,400);
  assert.equal(s.board[7][7],0);
});

test("moves validate coordinates and reject occupied intersections",()=>{
  const s=readyGame(), black=slotFor(s,"black");
  assert.equal(applyGomokuAction(s,black,{action:"place",x:99,y:7},2000).status,400);
  assert.equal(applyGomokuAction(s,black,{action:"place",x:7,y:7},2000).body.status,"ok");
  const white=slotFor(s,"white");
  applyGomokuAction(s,white,{action:"place",x:7,y:7},3000);
  assert.equal(s.board[7][7],1);
});

test("server detects five in a row and ends the match",()=>{
  const s=readyGame(), black=slotFor(s,"black"), white=slotFor(s,"white");
  for(let x=3;x<7;x++){
    applyGomokuAction(s,black,{action:"place",x,y:7},1000+x*100);
    applyGomokuAction(s,white,{action:"place",x,y:8},1100+x*100);
  }
  const result=applyGomokuAction(s,black,{action:"place",x:7,y:7},3000);
  assert.equal(result.body.status,"ok");
  assert.equal(s.status,"over");
  assert.equal(s.winner,"黑棋");
});

test("undo cannot be requested before the first move",()=>{
  const s=readyGame(), black=slotFor(s,"black");
  assert.equal(applyGomokuAction(s,black,{action:"undo"},2000).status,400);
  assert.equal(s.pending_action,null);
});

test("undo requires opponent approval and can only roll back one move",()=>{
  const s=readyGame(), black=slotFor(s,"black"), white=slotFor(s,"white");
  applyGomokuAction(s,black,{action:"place",x:7,y:7},2000);
  applyGomokuAction(s,white,{action:"undo"},2100);
  assert.equal(s.pending_action,"undo");
  assert.equal(applyGomokuAction(s,white,{action:"agree"},2200).status,400);
  assert.equal(applyGomokuAction(s,black,{action:"agree"},2200).body.status,"ok");
  assert.equal(s.board[7][7],0);
  assert.equal(s.last_move,null);
  assert.equal(s.undo_left.white,2);
});

test("draw requires opponent approval",()=>{
  const s=readyGame(), black=slotFor(s,"black"), white=slotFor(s,"white");
  applyGomokuAction(s,black,{action:"draw"},2000);
  assert.equal(s.pending_action,"draw");
  applyGomokuAction(s,white,{action:"agree"},2100);
  assert.equal(s.status,"over");
  assert.equal(s.winner,"和棋");
});

test("turn timeout ends the match and awards the other side",()=>{
  const s=readyGame();
  assert.equal(expireGomokuTurn(s,s.turn_start_ms+30001),true);
  assert.equal(s.status,"over");
  assert.equal(s.winner,"白棋");
});

test("public game state never exposes player session hashes",()=>{
  const s=readyGame(); s.auth={p1:"secret-hash-1",p2:"secret-hash-2"};
  const view=publicGomokuState(s,s.turn_start_ms);
  assert.equal("auth" in view,false);
  assert.equal(JSON.stringify(view).includes("secret-hash"),false);
});
