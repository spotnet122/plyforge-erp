-- PlyForge ERP (SSM Infratech) - Cloudflare D1 Schema

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL,
  contractor_id TEXT DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  must_reset_password INTEGER NOT NULL DEFAULT 0,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS factory_state (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inquiries (
  id TEXT PRIMARY KEY,
  number TEXT UNIQUE NOT NULL,
  date TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  city TEXT DEFAULT '',
  product TEXT NOT NULL,
  grade TEXT DEFAULT '',
  size TEXT DEFAULT '',
  qty INTEGER NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'NEW',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_resets_user ON password_resets(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS factory_backups (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  reason TEXT DEFAULT '',
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_backups_created ON factory_backups(created_at DESC);

-- Normalized per-record storage (eliminates D1's 2 MB single-row limit on factory_state)
CREATE TABLE IF NOT EXISTS factory_records (
  collection TEXT NOT NULL,
  record_id TEXT NOT NULL,
  sort_index REAL NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (collection, record_id)
);

CREATE INDEX IF NOT EXISTS idx_factory_records_col_sort ON factory_records(collection, sort_index);

-- Chunked backup storage (eliminates D1's 2 MB single-row limit on factory_backups)
CREATE TABLE IF NOT EXISTS factory_backup_chunks (
  backup_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  chunk_data TEXT NOT NULL,
  PRIMARY KEY (backup_id, chunk_index),
  FOREIGN KEY (backup_id) REFERENCES factory_backups(id) ON DELETE CASCADE
);

-- Security invariants & query indexes
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_active_role ON users(role) WHERE is_active = 1;
CREATE INDEX IF NOT EXISTS idx_audit_user_created ON audit_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inquiries_created ON inquiries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_backups_reason_created ON factory_backups(reason, created_at DESC);
-- Per-inquiry replay protection and persisted sliding-window intake quotas.
-- Keep only keyed digests here; the actual inquiry is in the existing table.
CREATE TABLE IF NOT EXISTS public_inquiry_requests (
  fingerprint TEXT PRIMARY KEY,
  inquiry_id TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  phone_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (inquiry_id) REFERENCES inquiries(id)
);
CREATE INDEX IF NOT EXISTS idx_public_inquiry_ip_time ON public_inquiry_requests(ip_hash,created_at);
CREATE INDEX IF NOT EXISTS idx_public_inquiry_phone_time ON public_inquiry_requests(phone_hash,created_at);
CREATE INDEX IF NOT EXISTS idx_public_inquiry_time ON public_inquiry_requests(created_at);
-- Indexed date ordering/range scan for bounded search-register pages.
-- Partial index: all other accounting/operational rows are unaffected.
CREATE INDEX IF NOT EXISTS idx_factory_records_register_date
  ON factory_records(collection, (CASE WHEN collection='ceoActions' THEN COALESCE(json_extract(data_json,'$.dueDate'),'') ELSE COALESCE(json_extract(data_json,'$.date'),'') END) DESC, sort_index ASC, record_id ASC)
  WHERE collection IN ('purchaseBills','contractJobs','ceoActions','bills');
