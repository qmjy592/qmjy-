CREATE TABLE IF NOT EXISTS ai_owner_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_owner_sessions_expiry ON ai_owner_sessions(expires_at);
