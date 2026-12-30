import { signValue } from './auth.js';

// These limits count accepted distinct inquiries, not accidental/form retries.
export const INQUIRY_LIMITS = Object.freeze({
  windowMs: 10 * 60 * 1000,
  replayMs: 24 * 60 * 60 * 1000,
  perIp: 10,
  perPhone: 5,
  global: 100,
});

const canonicalText = (value) => String(value ?? '').normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();

async function privateDigest(env, namespace, value) {
  if (!env.SESSION_SECRET) throw new Error('SESSION_SECRET is not configured.');
  // Keep only the HMAC, never the supplied phone, IP or payload in the guard table.
  const signed = await signValue('public-inquiry:' + namespace + ':' + value, env.SESSION_SECRET);
  return signed.slice(signed.lastIndexOf('.') + 1);
}

const publicReceipt = ({ number, date, product, qty, phone }) => ({ inquiry: { number, date, product, qty, phone } });

export async function submitPublicInquiry(env, entry, request) {
  const db = env.DB;
  const now = Date.now();
  const cutoff = now - INQUIRY_LIMITS.windowMs;
  const expiry = now - INQUIRY_LIMITS.replayMs;
  const ip = request.headers.get('CF-Connecting-IP')?.trim().toLowerCase() || 'unknown';
  // Only Cloudflare's own visitor header is used. Do not trust forwarded IPs.
  // Requests without it share the fallback quota rather than bypassing the guard.
  const [fingerprint, ipHash, phoneHash] = await Promise.all([
    privateDigest(env, 'payload', JSON.stringify([
      canonicalText(entry.name), entry.phone, canonicalText(entry.city),
      canonicalText(entry.product), canonicalText(entry.grade), canonicalText(entry.size),
      entry.qty, canonicalText(entry.note),
    ])),
    privateDigest(env, 'ip', ip.slice(0, 64)),
    privateDigest(env, 'phone', entry.phone),
  ]);

  // D1 serializes each batch. A retry from any IP sees the same fingerprint;
  // quota checks and the corresponding insert cannot race other submissions.
  // The inquiry table is insert-only and maintains its own rowid revision.
  // No global factory_state version/timestamp is touched here.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const results = await db.batch([
        db.prepare(`DELETE FROM public_inquiry_requests WHERE rowid IN (
          SELECT rowid FROM public_inquiry_requests WHERE created_at <= ? ORDER BY created_at LIMIT 500
        )`).bind(expiry),
        db.prepare(`INSERT INTO inquiries (id, number, date, name, phone, city, product, grade, size, qty, note, status, created_at)
          SELECT ?, 'INQ-' || (? + COALESCE((SELECT MAX(rowid) FROM inquiries),0)), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          WHERE NOT EXISTS (SELECT 1 FROM public_inquiry_requests WHERE fingerprint=? AND created_at>?)
            AND (SELECT COUNT(*) FROM public_inquiry_requests WHERE ip_hash=? AND created_at>?) < ?
            AND (SELECT COUNT(*) FROM public_inquiry_requests WHERE phone_hash=? AND created_at>?) < ?
            AND (SELECT COUNT(*) FROM public_inquiry_requests WHERE created_at>?) < ?`).bind(
          entry.id, 101 + attempt, entry.date, entry.name, entry.phone, entry.city, entry.product,
          entry.grade, entry.size, entry.qty, entry.note, 'NEW', new Date(now).toISOString(),
          fingerprint, expiry, ipHash, cutoff, INQUIRY_LIMITS.perIp,
          phoneHash, cutoff, INQUIRY_LIMITS.perPhone, cutoff, INQUIRY_LIMITS.global
        ),
        db.prepare(`INSERT INTO public_inquiry_requests(fingerprint, inquiry_id, ip_hash, phone_hash, created_at)
          SELECT ?, ?, ?, ?, ? WHERE EXISTS(SELECT 1 FROM inquiries WHERE id=?)
          ON CONFLICT(fingerprint) DO UPDATE SET inquiry_id=excluded.inquiry_id,ip_hash=excluded.ip_hash,
            phone_hash=excluded.phone_hash,created_at=excluded.created_at`).bind(
          fingerprint, entry.id, ipHash, phoneHash, now, entry.id
        ),
      ]);

      const inserted = Number(results?.[1]?.meta?.changes) === 1;
      const row = await db.prepare(`SELECT i.number,i.date,i.product,i.qty,i.phone
        FROM public_inquiry_requests r JOIN inquiries i ON i.id=r.inquiry_id
        WHERE r.fingerprint=? AND r.created_at>?`).bind(fingerprint, expiry).first();
      if (row) return { status: inserted ? 201 : 200, body: publicReceipt(row) };
      return { status: 429, body: { error: 'Too many new enquiries. Please try again in a few minutes.' } };
    } catch (error) {
      // Some historic references were allocated using a fallback offset.
      // Retry only a number collision; every failed batch is rolled back.
      if (!String(error?.message || '').includes('inquiries.number') || attempt === 4) throw error;
    }
  }
  throw Error('Unable to save enquiry.');
}
