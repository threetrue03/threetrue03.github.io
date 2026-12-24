CREATE TABLE oauth_states (
  state TEXT PRIMARY KEY,
  verifier TEXT NOT NULL,
  next TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  login TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE drafts (
  id TEXT PRIMARY KEY,
  path TEXT UNIQUE,
  revision INTEGER NOT NULL,
  data TEXT NOT NULL,
  updated INTEGER NOT NULL,
  has_changes INTEGER NOT NULL DEFAULT 1,
  locked_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE topics (
  key TEXT PRIMARY KEY COLLATE NOCASE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL COLLATE NOCASE UNIQUE
);
CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  post TEXT NOT NULL,
  user_id TEXT NOT NULL,
  author TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  created INTEGER NOT NULL
);
CREATE INDEX comments_post_status ON comments(post, status, created);
CREATE INDEX comments_user_created ON comments(user_id, created);
