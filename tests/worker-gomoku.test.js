import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

class FakeStatement {
  constructor(db, sql) { this.db=db; this.sql=sql; this.args=[]; }
  bind(...args) { this.args=args; return this; }
  async first() {
    if (this.sql.startsWith("SELECT state, version FROM gomoku_state")) return this.db.game;
    if (this.sql.startsWith("SELECT count FROM rate_limits")) return { count:this.db.limits.get(this.args[0])?.count || 0 };
    if (this.sql.startsWith("SELECT expires_at FROM ai_owner_sessions")) return this.db.ownerSessions.has(this.args[0]) ? { expires_at:this.db.ownerSessions.get(this.args[0]) } : null;
    if (this.sql.startsWith("SELECT expires_at FROM admin_sessions")) return this.db.adminSessions.has(this.args[0]) ? { expires_at:this.db.adminSessions.get(this.args[0]) } : null;
    return null;
  }
  async run() {
    if (this.sql.startsWith("INSERT INTO rate_limits")) {
      const [key,windowStart]=this.args;
      const old=this.db.limits.get(key);
      this.db.limits.set(key,old && old.windowStart===windowStart
        ? {windowStart,count:old.count+1}
        : {windowStart,count:1});
      return {meta:{changes:1}};
    }
    if (this.sql.startsWith("DELETE FROM admin_sessions")) {
      if (this.sql.includes("expires_at<=")) {
        const now=this.args[0];
        for (const [key,expiry] of this.db.adminSessions) if (expiry<=now) this.db.adminSessions.delete(key);
      } else this.db.adminSessions.delete(this.args[0]);
      return {meta:{changes:1}};
    }
    if (this.sql.startsWith("INSERT INTO admin_sessions")) {
      this.db.adminSessions.set(this.args[0],this.args[1]);
      return {meta:{changes:1}};
    }
    if (this.sql.startsWith("DELETE FROM ai_owner_sessions")) {
      if (this.sql.includes("expires_at<=")) {
        const now=this.args[0];
        for (const [key,expiry] of this.db.ownerSessions) if (expiry<=now) this.db.ownerSessions.delete(key);
      } else this.db.ownerSessions.delete(this.args[0]);
      return {meta:{changes:1}};
    }
    if (this.sql.startsWith("INSERT INTO ai_owner_sessions")) {
      this.db.ownerSessions.set(this.args[0],this.args[1]);
      return {meta:{changes:1}};
    }
    if (this.sql.startsWith("INSERT OR IGNORE INTO gomoku_state")) {
      if (!this.db.game) this.db.game={state:this.args[0],version:0};
      return {meta:{changes:1}};
    }
    if (this.sql.startsWith("UPDATE gomoku_state SET state")) {
      const [state,version]=this.args;
      if (this.db.game && this.db.game.version===version) {
        this.db.game={state,version:version+1};
        return {meta:{changes:1}};
      }
      return {meta:{changes:0}};
    }
    throw new Error("Unexpected SQL in test: "+this.sql);
  }
}
class FakeD1 {
  constructor(){this.game=null;this.limits=new Map();this.ownerSessions=new Map();this.adminSessions=new Map();}
  prepare(sql){return new FakeStatement(this,sql);}
}
const env={DB:new FakeD1()};
const request=(path,body)=>new Request("https://portal.example"+path,{
  method:"POST",headers:{"content-type":"application/json","CF-Connecting-IP":"192.0.2.10"},body:JSON.stringify(body)
});

test("Worker issues opaque player tokens and derives roles from token hashes",async()=>{
  const first=await worker.fetch(request("/api/join",{}),env);
  assert.equal(first.status,200);
  const p1=await first.json();
  assert.equal(p1.role,"p1");
  assert.equal(typeof p1.session_token,"string");
  assert.ok(p1.session_token.length>=48);

  const second=await worker.fetch(request("/api/join",{}),env);
  const p2=await second.json();
  assert.equal(p2.role,"p2");
  assert.notEqual(p1.session_token,p2.session_token);

  const spoof=await worker.fetch(request("/api/action",{
    session_token:p1.session_token,role:"p2",action:"ready_match"
  }),env);
  assert.equal(spoof.status,200);
  const stored=JSON.parse(env.DB.game.state);
  assert.equal(stored.match_ready.p1,true);
  assert.equal(stored.match_ready.p2,false);
  assert.equal(JSON.stringify(stored).includes(p1.session_token),false);
});

test("Worker refuses player actions without a server-issued token",async()=>{
  const response=await worker.fetch(request("/api/action",{role:"p1",action:"reset"}),env);
  assert.equal(response.status,401);
});

test("concurrent joins do not overwrite a player slot", async () => {
  const concurrentEnv = { DB: new FakeD1() };
  const [a,b] = await Promise.all([
    worker.fetch(request("/api/join",{}),concurrentEnv),
    worker.fetch(new Request("https://portal.example/api/join", {
      method:"POST",
      headers:{"content-type":"application/json","CF-Connecting-IP":"192.0.2.11"},
      body:JSON.stringify({})
    }),concurrentEnv)
  ]);
  assert.equal(a.status,200);
  assert.equal(b.status,200);
  const roles = [(await a.json()).role,(await b.json()).role].sort();
  assert.deepEqual(roles,["p1","p2"]);
  const state=JSON.parse(concurrentEnv.DB.game.state);
  assert.equal(state.players.p1,true);
  assert.equal(state.players.p2,true);
});

test("AI owner login stores only a hash of a random expiring session token",async()=>{
  const ownerEnv={DB:new FakeD1(),OWNER_MODE_PASSWORD:"test-owner-passphrase-long-enough"};
  const response=await worker.fetch(request("/ai/owner-login",{password:ownerEnv.OWNER_MODE_PASSWORD}),ownerEnv);
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.status,"ok");
  assert.equal(typeof data.owner_token,"string");
  assert.equal(ownerEnv.DB.ownerSessions.size,1);
  assert.equal(ownerEnv.DB.ownerSessions.has(data.owner_token),false);
  assert.ok([...ownerEnv.DB.ownerSessions.values()][0]>Math.floor(Date.now()/1000));
});

test("admin login stores a hashed expiring session and /admin/check accepts its token",async()=>{
  const adminEnv={DB:new FakeD1(),ADMIN_PASSWORD:"test-admin-passphrase-long-enough"};
  const login=await worker.fetch(request("/admin/login",{password:adminEnv.ADMIN_PASSWORD}),adminEnv);
  assert.equal(login.status,200);
  const data=await login.json();
  assert.equal(data.status,"ok");
  assert.equal(adminEnv.DB.adminSessions.size,1);
  assert.equal(adminEnv.DB.adminSessions.has(data.admin_token),false);
  const check=await worker.fetch(new Request("https://portal.example/admin/check",{
    headers:{"X-Admin-Token":data.admin_token}
  }),adminEnv);
  assert.equal(check.status,200);
  assert.equal((await check.json()).status,"ok");
});

test("third player waits in queue and receives a player seat after a vacancy",async()=>{
  const queueEnv={DB:new FakeD1()};
  const join=async()=>{const res=await worker.fetch(request("/api/join",{}),queueEnv);return {res,data:await res.json()};};
  const a=await join(), b=await join(), c=await join();
  assert.equal(a.data.role,"p1"); assert.equal(b.data.role,"p2");
  assert.equal(c.data.role,"queued"); assert.equal(c.data.queue_position,1);
  const leave=await worker.fetch(request("/api/leave",{session_token:a.data.session_token}),queueEnv);
  assert.equal(leave.status,200);
  const promoted=await worker.fetch(request("/api/heartbeat",{session_token:c.data.session_token}),queueEnv);
  assert.equal(promoted.status,200);
  assert.equal((await promoted.json()).role,"p1");
});
