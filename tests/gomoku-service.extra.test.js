import test from "node:test";
import assert from "node:assert/strict";
import { createInitialGomokuState, applyGomokuAction } from "../worker/gomoku.js";

test("undo cannot be requested before the first move", () => {
  const state = createInitialGomokuState();
  state.players = { p1: true, p2: true };
  state.status = "ready_match";
  applyGomokuAction(state, "p1", { action: "ready_match" }, 0);
  applyGomokuAction(state, "p2", { action: "ready_match" }, 0);
  applyGomokuAction(state, "p1", { action: "ready_play" }, 0);
  applyGomokuAction(state, "p2", { action: "ready_play" }, 0);
  const black = state.roles.p1 === "black" ? "p1" : "p2";
  const result = applyGomokuAction(state, black, { action: "undo" }, 1000);
  assert.equal(result.status, 400);
  assert.equal(state.pending_action, null);
});
