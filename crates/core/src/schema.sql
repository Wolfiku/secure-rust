-- Same layout in all five programs, so that Tools can adopt the data folder of a single app.
-- Times are milliseconds since 1970. Sizes are sizes of ciphertext and therefore already rounded.

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE users (
  id BLOB PRIMARY KEY CHECK (length(id) = 16),
  name TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
  blocked INTEGER NOT NULL DEFAULT 0,
  salt BLOB NOT NULL,
  kdf_m INTEGER NOT NULL,
  kdf_t INTEGER NOT NULL,
  kdf_p INTEGER NOT NULL,
  auth_hash BLOB NOT NULL,
  wrapped_key BLOB NOT NULL,
  recovery_hash BLOB NOT NULL,
  recovery_key BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  last_active INTEGER NOT NULL
) STRICT;

-- Only withdrawals are stored, so a new app is available to everyone by default.
CREATE TABLE denied_modules (
  user_id BLOB NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  PRIMARY KEY (user_id, module)
) STRICT, WITHOUT ROWID;

CREATE TABLE sessions (
  token_hash BLOB PRIMARY KEY,
  id BLOB NOT NULL UNIQUE,
  user_id BLOB NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE invites (
  token_hash BLOB PRIMARY KEY,
  id BLOB NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;

CREATE TABLE setup_code (
  only_row INTEGER PRIMARY KEY CHECK (only_row = 1),
  code_hash BLOB NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE throttle (
  key BLOB PRIMARY KEY,
  fails INTEGER NOT NULL,
  pauses INTEGER NOT NULL,
  until INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

-- Deleted objects keep an empty row for a while, other devices learn about the deletion from it.
CREATE TABLE objects (
  id BLOB PRIMARY KEY CHECK (length(id) = 16),
  user_id BLOB NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('content', 'aux')),
  state TEXT NOT NULL CHECK (state IN ('open', 'ready', 'deleted')),
  rev INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  meta BLOB,
  chunks INTEGER NOT NULL,
  size INTEGER NOT NULL
) STRICT;
CREATE INDEX objects_sync ON objects(user_id, module, seq);
CREATE INDEX objects_usage ON objects(user_id, module, kind, state, size);
CREATE INDEX objects_open ON objects(created_at) WHERE state = 'open';

CREATE TABLE sequence (
  only_row INTEGER PRIMARY KEY CHECK (only_row = 1),
  value INTEGER NOT NULL
) STRICT;
INSERT INTO sequence VALUES (1, 0);

-- Blocks of objects and shares. The hash is over ciphertext and finds damaged disks and backups.
CREATE TABLE chunks (
  owner_id BLOB NOT NULL,
  n INTEGER NOT NULL,
  size INTEGER NOT NULL,
  sha256 BLOB NOT NULL,
  PRIMARY KEY (owner_id, n)
) STRICT, WITHOUT ROWID;

-- Folders waiting to be deleted from disk. A running backup holds this back.
CREATE TABLE blob_trash (
  owner_id BLOB PRIMARY KEY
) STRICT, WITHOUT ROWID;

CREATE TABLE shares (
  id BLOB PRIMARY KEY CHECK (length(id) = 16),
  user_id BLOB NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('open', 'ready', 'closed')),
  closed_reason TEXT CHECK (closed_reason IN ('opened', 'expired', 'withdrawn')),
  header BLOB,
  manifest BLOB,
  proof_hash BLOB,
  chunks INTEGER NOT NULL,
  size INTEGER NOT NULL,
  max_opens INTEGER,
  opens INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX shares_user ON shares(user_id, state, size);
CREATE INDEX shares_expiry ON shares(expires_at) WHERE state <> 'closed';

CREATE TABLE share_downloads (
  token_hash BLOB PRIMARY KEY,
  share_id BLOB NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX share_downloads_share ON share_downloads(share_id);

CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  subject TEXT,
  amount INTEGER
) STRICT;
