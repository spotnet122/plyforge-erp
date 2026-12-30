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
