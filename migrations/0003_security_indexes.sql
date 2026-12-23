-- Security invariants & performance indexes for D1 Free Tier
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_active_role ON users(role) WHERE is_active = 1;
CREATE INDEX IF NOT EXISTS idx_audit_user_created ON audit_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inquiries_created ON inquiries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_backups_reason_created ON factory_backups(reason, created_at DESC);
