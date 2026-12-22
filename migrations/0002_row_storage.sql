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
