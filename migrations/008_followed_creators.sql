-- MOTHERLAND Schema Migration 008
-- Persistent universal creator following (supports YouTube channels, TikTok, Instagram, and external creators alongside MOTHERLAND users)

CREATE TABLE IF NOT EXISTS followed_creators (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  creator_key TEXT NOT NULL,
  creator_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'motherland',
  display_name TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  channel_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, creator_key)
);

CREATE INDEX IF NOT EXISTS idx_followed_creators_user_created
  ON followed_creators (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_followed_creators_creator_key
  ON followed_creators (creator_key);
