import { loadBackupState, loadFactorySnapshot, parseBackupMeta, saveChunkedBackup } from './factorySnapshot.js';
import { executeCommand, saveCommand } from './transactions.js';
import { recordFilters, searchFactoryRecords } from './factoryRecordSearch.js';
import { createEmptyFactoryData } from '../src/data/emptyFactoryData.js';
import {
  buildSessionCookie,
  clearSessionCookie,
  hashPassword,
  parseCookies,
  randomToken,
  resetExpiresAt,
  SESSION_COOKIE,
  sessionExpiresAt,
  sha256Hex,
  signValue,
  verifyPassword,
  verifySignedValue,
} from './auth.js';
import { canManageUsers, canWriteFactoryState, filterFactoryStateForUser, normalizeRole } from './rbac.js';
import { stateDelta } from '../src/utils/stateDelta.js';
import { todayISO } from '../src/utils/plywoodMath.js';
async function ready(db) {
  try {
    await db
      .prepare(
        'SELECT r.collection,r.record_id,r.data_json,r.sort_index,c.chunk_data,c.chunk_index,f.version,b.reason,i.number,u.role,s.token_hash,l.action,p.expires_at FROM factory_records r,factory_backup_chunks c,factory_state f,factory_backups b,inquiries i,users u,sessions s,audit_logs l,password_resets p LIMIT 0'
      )
      .all();
    return true;
  } catch {
    return false;
  }
}
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const SMALL_BODY_MAX_BYTES = 32 * 1024;
const STATE_BODY_MAX_BYTES = 8 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

const HTML_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

function getPinnedOwnerEmail(env) {
  const email = String(env?.OWNER_EMAIL || '').trim().toLowerCase();
  return email || null;
}

function isOwnerAuthorized(env, user) {
  if (user?.role !== 'OWNER') return true;
  const pinned = getPinnedOwnerEmail(env);
  return !pinned || String(user.email || '').trim().toLowerCase() === pinned;
}

function withSecurityHeaders(response, cacheControl, isHttps = false) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  if (isHttps) headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if ((headers.get('Content-Type') || '').includes('text/html')) headers.set('Content-Security-Policy', HTML_CSP);
  if (cacheControl) headers.set('Cache-Control', cacheControl);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function json(body, status = 200, extraHeaders = {}, isHttps = true) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store, no-cache, must-revalidate',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      ...(isHttps ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

async function readJson(request, maxBytes = SMALL_BODY_MAX_BYTES) {
  const contentType = request.headers.get('Content-Type') || '';
  if (contentType && !contentType.toLowerCase().includes('application/json')) {
    const err = new Error('Content-Type must be application/json.');
    err.status = 415;
    throw err;
  }
  const lenHeader = Number(request.headers.get('Content-Length') || '0');
  if (Number.isFinite(lenHeader) && lenHeader > maxBytes) {
    const err = new Error('Request payload is too large.');
    err.status = 413;
    throw err;
  }
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > maxBytes) {
      const err = new Error('Request payload is too large.');
      err.status = 413;
      throw err;
    }
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    // Preserve explicit size and media type failures for the caller.
    // Invalid JSON still returns null so existing validation can report it.
    if (err?.status) throw err;
    return null;
  }
}

function getSessionSecret(env) {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  if (env.APP_ENV !== 'production') return 'plyforge-local-dev-secret-change-in-prod';
  throw new Error('SESSION_SECRET is not configured.');
}

async function recordAudit(env, user, action, summary, request) {
  const ip = request?.headers?.get('CF-Connecting-IP') || '';
  await env.DB.prepare(
    'INSERT INTO audit_logs (id, user_id, user_name, user_role, action, summary, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(
      crypto.randomUUID(),
      user?.id || 'system',
      user?.name || 'System',
      user?.role || 'SYSTEM',
      action,
      String(summary || '').slice(0, 500),
      ip,
      new Date().toISOString()
    )
    .run();
}

async function getAuthenticatedUser(request, env) {
  const cookies = parseCookies(request.headers.get('Cookie') || '');
  const signed = cookies[SESSION_COOKIE];
  if (!signed) return null;
  const rawToken = await verifySignedValue(signed, getSessionSecret(env));
  if (!rawToken) return null;
  const tokenHash = await sha256Hex(rawToken);
  const row = await env.DB.prepare(
    `SELECT u.id, u.name, u.phone, u.email, u.role, u.contractor_id, u.is_active, u.must_reset_password, s.id AS session_id, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND u.id=(SELECT id FROM users WHERE role=u.role AND is_active=1 ORDER BY created_at,id LIMIT 1)`
  )
    .bind(tokenHash)
    .first();
  if (!row || !row.is_active || !normalizeRole(row.role) || !isOwnerAuthorized(env, row) || Number(row.expires_at) < Date.now()) {
    if (row?.session_id) {
      await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(row.session_id).run();
    }
    return null;
  }
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email || '',
    role: row.role,
    contractorId: row.contractor_id || '',
    mustResetPassword: Boolean(row.must_reset_password),
    sessionId: row.session_id,
  };
}

async function createSessionForUser(env, userId, isHttps) {
  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = new Date().toISOString();
  await env.DB.prepare('INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), userId, tokenHash, sessionExpiresAt(), now)
    .run();
  const signed = await signValue(rawToken, getSessionSecret(env));
  return buildSessionCookie(signed, isHttps);
}

async function ensureFactoryState(env) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const snapshot = await loadFactorySnapshot(env.DB);
    const leads = [];
    let cursor = 0;
    for (;;) {
      const { results = [] } = await env.DB.prepare(
        'SELECT rowid AS cursor_id,* FROM inquiries WHERE rowid>? ORDER BY rowid LIMIT 250'
      )
        .bind(cursor)
        .all();
      for (const { cursor_id, ...row } of results) {
        cursor = cursor_id;
        leads.push(row);
      }
      if (results.length < 250) break;
    }
    const head = await env.DB.prepare("SELECT version FROM factory_state WHERE id='main'").first();
    if (Number(head?.version) !== snapshot.version) continue;
    snapshot.data.inquiries = mergeInquiries(snapshot.data.inquiries || [], leads.reverse());
    return snapshot;
  }
  throw Error('Please retry after pending saves finish.');
}

async function sendResetEmailIfConfigured(env, email, name, resetCode) {
  if (!env.RESEND_API_KEY || !email) return false;
  const from = env.EMAIL_FROM || 'PlyForge ERP <no-reply@ssminfratech.in>';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: 'SSM Infratech ERP — Password Reset Code',
      text: `Hello ${name},\n\nYour password reset code is: ${resetCode}\nThis code expires in 15 minutes and can be used once.\n\nIf you did not request this, ignore this email.`,
    }),
  });
  return res.ok;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isHttps = url.protocol === 'https:';

    if (!url.pathname.startsWith('/api/')) {
      if (!env.ASSETS) return withSecurityHeaders(new Response('Not found', { status: 404 }), null, isHttps);
      const assetRes = await env.ASSETS.fetch(request);
      const isImmutableAsset = url.pathname.startsWith('/assets/');
      const isPublicLanding = (url.pathname === '/' || url.pathname === '/index.html') && !url.searchParams.has('app');
      const cc = isImmutableAsset
        ? 'public, max-age=31536000, immutable'
        : isPublicLanding
          ? 'public, max-age=60, stale-while-revalidate=300'
          : 'private, no-cache, must-revalidate';
      return withSecurityHeaders(assetRes, cc, isHttps);
    }

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) return json({ error: 'Cross-origin request blocked.' }, 403, {}, isHttps);
    }

    try {
      if (url.pathname === '/api/health' && request.method === 'GET') {
        if (!(await ready(env.DB)))
          return json({ ok: false, error: 'Database not ready. Verify D1 migrations through 0002.' }, 503);
        return json({ ok: true, mode: 'cloudflare-d1', storage: 'd1-rows' });
      }

      // Public landing inquiry endpoint (no auth required, returns only reference number)
      if (url.pathname === '/api/public/inquiries' && request.method === 'POST') {
        const body = await readJson(request, SMALL_BODY_MAX_BYTES);
        const name = String(body?.name || '').trim();
        const phone = String(body?.phone || '')
          .replace(/\D/g, '')
          .slice(-10);
        if (!name) return json({ error: 'Enter your name.' }, 400);
        if (!/^\d{10}$/.test(phone)) return json({ error: 'Enter a valid 10-digit mobile number.' }, 400);
        const requestedQty = Number(body?.qty || 0);

        const entry = {
          id: crypto.randomUUID(),
          date: todayISO(),

          name,
          phone,
          city: String(body?.city || '').trim(),
          product: String(body?.product || '').trim() || 'Plywood / Flush Door',
          grade: String(body?.grade || '').trim() || 'Standard',
          size: String(body?.size || '').trim() || '8x4',
          qty: Number.isFinite(requestedQty) ? Math.min(10000000, Math.max(0, Math.round(requestedQty))) : 0,
          note: String(body?.note || '').trim(),
          status: 'NEW',
        };
        await env.DB.batch([
          env.DB.prepare(
            "INSERT INTO inquiries (id, number, date, name, phone, city, product, grade, size, qty, note, status, created_at) SELECT ?, 'INQ-' || (101+COALESCE(MAX(rowid),0)), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM inquiries"
          ).bind(
            entry.id,

            entry.date,
            entry.name,
            entry.phone,
            entry.city,
            entry.product,
            entry.grade,
            entry.size,
            entry.qty,
            entry.note,
            entry.status,
            new Date().toISOString()
          ),
          env.DB.prepare("UPDATE factory_state SET version=version+1,updated_at=? WHERE id='main'").bind(
            new Date().toISOString()
          ),
        ]);
        entry.number = (await env.DB.prepare('SELECT number FROM inquiries WHERE id=?').bind(entry.id).first()).number;
        return json(
          { inquiry: { number: entry.number, date: entry.date, product: entry.product, qty: entry.qty, phone: entry.phone } },
          201
        );
      }

      if (url.pathname === '/api/auth/status' && request.method === 'GET') {
        const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first();
        return json({ initialized: Number(countRow?.cnt || 0) > 0 });
      }

      if (url.pathname === '/api/auth/setup' && request.method === 'POST') {
        if (!(await ready(env.DB))) return json({ error: 'Database not ready. Apply D1 migrations before setup.' }, 503);
        const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first();
        if (Number(countRow?.cnt || 0) > 0) {
          return json({ error: 'Owner account is already initialized. Please sign in.' }, 403);
        }
        const body = await readJson(request, SMALL_BODY_MAX_BYTES);
        const name = String(body?.name || '').trim();
        const phone = String(body?.phone || '')
          .replace(/\D/g, '')
          .slice(-10);
        const email =
          String(body?.email || '')
            .trim()
            .toLowerCase() || null;
        const password = String(body?.password || '');
        if (!name) return json({ error: 'Enter owner name.' }, 400);
        if (!/^\d{10}$/.test(phone)) return json({ error: 'Enter a valid 10-digit mobile number.' }, 400);
        if (email && (email.length > 160 || !EMAIL_RE.test(email))) return json({ error: 'Enter a valid email address.' }, 400);
        if (password.length < 8) return json({ error: 'Password must be at least 8 characters long.' }, 400);
        if (!env.SETUP_TOKEN || body?.setupKey !== env.SETUP_TOKEN)
          return json({ error: 'A private setup key is required.' }, 403);
        const pinnedOwner = getPinnedOwnerEmail(env);
        if (pinnedOwner && email !== pinnedOwner) return json({ error: 'Setup email must match the authorized owner email.' }, 403);
        getSessionSecret(env);

        const { hash, salt } = await hashPassword(password);
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        await ensureFactoryState(env);
        const rawToken = randomToken(32);
        const tokenHash = await sha256Hex(rawToken);
        const cookie = buildSessionCookie(await signValue(rawToken, getSessionSecret(env)), isHttps);
        const [inserted] = await env.DB.batch([
          env.DB.prepare(
            'INSERT INTO users (id, name, phone, email, password_hash, password_salt, role, contractor_id, is_active, must_reset_password, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)'
          ).bind(id, name, phone, email, hash, salt, 'OWNER', '', now, now),
          env.DB.prepare(
            'INSERT INTO sessions (id,user_id,token_hash,expires_at,created_at) SELECT ?,id,?,?,? FROM users WHERE id=?'
          ).bind(crypto.randomUUID(), tokenHash, sessionExpiresAt(), now, id),
          env.DB.prepare(
            "INSERT INTO audit_logs(id,user_id,user_name,user_role,action,summary,ip,created_at) SELECT ?,id,name,role,'OWNER_SETUP','Initial owner account created',?,? FROM users WHERE id=?"
          ).bind(crypto.randomUUID(), request.headers.get('CF-Connecting-IP') || '', now, id),
        ]);
        if (!inserted.meta.changes) return json({ error: 'Owner already exists.' }, 409);

        return json(
          { user: { id, name, phone, email: email || '', role: 'OWNER', contractorId: '', mustResetPassword: false } },
          201,
          {
            'Set-Cookie': cookie,
          }
        );
      }

      if (url.pathname === '/api/auth/signup') return json({ error: 'Public registration is closed.' }, 403);
      if (url.pathname === '/api/auth/login' && request.method === 'POST') {
        const body = await readJson(request, SMALL_BODY_MAX_BYTES);
        const identifier = String(body?.identifier || '').trim();
        const password = String(body?.password || '');
        const isEmailInput = identifier.includes('@');
        const cleanPhone = isEmailInput ? '' : identifier.replace(/\D/g, '').slice(-10);
        const cleanEmail = identifier.toLowerCase();

        const user = await env.DB.prepare(
          "SELECT * FROM users WHERE (LENGTH(?) = 10 AND phone = ?) OR (? != '' AND LOWER(email) = ?)"
        )
          .bind(cleanPhone, cleanPhone, cleanEmail, cleanEmail)
          .first();

        const ok = await verifyPassword(password, user?.password_hash, user?.password_salt);
        if (!user || !ok) {
          if (user) {
            if (Number(user.locked_until || 0) > Date.now()) {
              return json({ error: 'Account temporarily locked due to failed attempts. Try again in 15 minutes.' }, 429);
            }
            const nowMs = Date.now();
            const expiredLock = Number(user.locked_until || 0) > 0 && Number(user.locked_until) <= nowMs;
            const attempts = expiredLock ? 1 : Number(user.failed_attempts || 0) + 1;
            const lockedUntil = attempts >= MAX_FAILED_ATTEMPTS ? Date.now() + LOCK_DURATION_MS : 0;
            await env.DB.prepare('UPDATE users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?')
              .bind(attempts, lockedUntil, new Date().toISOString(), user.id)
              .run();
          }
          return json({ error: 'Invalid mobile/email or password.' }, 401);
        }
        if (Number(user.locked_until || 0) > Date.now()) {
          return json({ error: 'Account temporarily locked due to failed attempts. Try again in 15 minutes.' }, 429);
        }
        if (
          !user.is_active ||
          !normalizeRole(user.role) ||
          !isOwnerAuthorized(env, user) ||
          (
            await env.DB.prepare('SELECT id FROM users WHERE role=? AND is_active=1 ORDER BY created_at,id LIMIT 1')
              .bind(user.role)
              .first()
          )?.id !== user.id
        ) {
          return json({ error: 'Your account is pending Owner approval or has been disabled.' }, 403);
        }

        await env.DB.prepare('UPDATE users SET failed_attempts = 0, locked_until = 0, updated_at = ? WHERE id = ?')
          .bind(new Date().toISOString(), user.id)
          .run();
        const cookie = await createSessionForUser(env, user.id, isHttps);
        await recordAudit(env, { id: user.id, name: user.name, role: user.role }, 'LOGIN', 'User signed in', request);
        return json(
          {
            user: {
              id: user.id,
              name: user.name,
              phone: user.phone,
              email: user.email || '',
              role: user.role,
              contractorId: user.contractor_id || '',
              mustResetPassword: Boolean(user.must_reset_password),
            },
          },
          200,
          { 'Set-Cookie': cookie }
        );
      }

      if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
        const user = await getAuthenticatedUser(request, env);
        if (user?.sessionId) {
          await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(user.sessionId).run();
        }
        return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(isHttps) });
      }

      if (url.pathname === '/api/auth/forgot-password' && request.method === 'POST') {
        const body = await readJson(request);
        const identifier = String(body?.identifier || '').trim();
        const isEmailInput = identifier.includes('@');
        const cleanPhone = isEmailInput ? '' : identifier.replace(/\D/g, '').slice(-10);
        const cleanEmail = identifier.toLowerCase();
        const user = await env.DB.prepare(
          "SELECT id, name, role, email, is_active FROM users WHERE (LENGTH(?) = 10 AND phone = ?) OR (? != '' AND LOWER(email) = ?)"
        )
          .bind(cleanPhone, cleanPhone, cleanEmail, cleanEmail)
          .first();
        if (user && user.is_active && normalizeRole(user.role) && isOwnerAuthorized(env, user)) {
          const resetCode = randomToken(18);
          const tokenHash = await sha256Hex(resetCode);
          await env.DB.prepare(
            'INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
          )
            .bind(crypto.randomUUID(), user.id, tokenHash, resetExpiresAt(), 'self', new Date().toISOString())
            .run();
          let accepted = false;
          try {
            accepted = await sendResetEmailIfConfigured(env, user.email, user.name, resetCode);
          } catch {
            accepted = false;
          }
          await recordAudit(
            env,
            { id: user.id, name: user.name, role: user.role || 'USER' },
            'RESET_EMAIL',
            accepted ? 'Accepted by mail provider' : 'Delivery unconfirmed. Check email configuration or use Owner recovery.',
            request
          );
        }
        return json({
          ok: true,
          message:
            'If eligible, check the registered inbox. Email delivery is not guaranteed. The Owner can issue an operator reset code.',
        });
      }

      if (url.pathname === '/api/auth/reset-password' && request.method === 'POST') {
        const body = await readJson(request);
        const code = String(body?.code || '').trim();
        const newPassword = String(body?.newPassword || '');
        if (!code) return json({ error: 'Enter the reset code.' }, 400);
        if (newPassword.length < 8) return json({ error: 'Password must be at least 8 characters long.' }, 400);
        const tokenHash = await sha256Hex(code);
        const row = await env.DB.prepare(
          `SELECT p.id, p.user_id, p.expires_at, p.used_at, u.role, u.email, u.is_active
           FROM password_resets p JOIN users u ON u.id = p.user_id WHERE p.token_hash = ?`
        )
          .bind(tokenHash)
          .first();
        if (!row || row.used_at || Number(row.expires_at) < Date.now() || !row.is_active || !isOwnerAuthorized(env, row)) {
          return json({ error: 'Reset code is invalid or expired.' }, 400);
        }
        const { hash, salt } = await hashPassword(newPassword);
        const now = new Date().toISOString();
        // Claim the unexpired reset and revoke all other codes in the same transaction.
        const valid =
          " AND EXISTS (SELECT 1 FROM password_resets WHERE id=? AND user_id=? AND COALESCE(used_at,'')='' AND expires_at>?)";
        const check = [row.id, row.user_id, Date.now()];
        const [updated] = await env.DB.batch([
          env.DB.prepare(
            'UPDATE users SET password_hash=?, password_salt=?, must_reset_password=0, failed_attempts=0, locked_until=0, updated_at=? WHERE id=?' +
              valid
          ).bind(hash, salt, now, row.user_id, ...check),
          env.DB.prepare('DELETE FROM sessions WHERE user_id=?' + valid).bind(row.user_id, ...check),
          env.DB.prepare("UPDATE password_resets SET used_at=? WHERE user_id=? AND COALESCE(used_at,'')=''" + valid).bind(
            now,
            row.user_id,
            ...check
          ),
        ]);
        if (!updated.meta.changes) return json({ error: 'Reset code is invalid or expired.' }, 400);
        return json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
      }

      // Authenticated routes below
      const user = await getAuthenticatedUser(request, env);
      if (!user) return json({ error: 'Authentication required.' }, 401);

      if (url.pathname === '/api/auth/me' && request.method === 'GET') {
        return json({ user });
      }

      if (url.pathname === '/api/auth/change-password' && request.method === 'POST') {
        const body = await readJson(request);
        const dbUser = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
        if (!user.mustResetPassword) {
          const ok = await verifyPassword(String(body?.currentPassword || ''), dbUser.password_hash, dbUser.password_salt);
          if (!ok) return json({ error: 'Current password is incorrect.' }, 400);
        }
        if (String(body?.newPassword || '').length < 8)
          return json({ error: 'Password must be at least 8 characters long.' }, 400);
        const { hash, salt } = await hashPassword(String(body?.newPassword || ''));
        const now = new Date().toISOString();
        await env.DB.batch([
          env.DB.prepare(
            'UPDATE users SET password_hash = ?, password_salt = ?, must_reset_password = 0, updated_at = ? WHERE id = ?'
          ).bind(hash, salt, now, user.id),
          env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(user.id, user.sessionId),
          env.DB.prepare('DELETE FROM password_resets WHERE user_id=?').bind(user.id),
        ]);
        await recordAudit(env, user, 'PASSWORD_CHANGED', 'User updated password', request);
        return json({ ok: true });
      }

      if (user.mustResetPassword) return json({ error: 'Change your temporary password before continuing.' }, 403);
      if (url.pathname === '/api/users' && request.method === 'GET') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const { results } = await env.DB.prepare(
          'SELECT id, name, phone, email, role, contractor_id, is_active, must_reset_password, created_at FROM users ORDER BY created_at DESC'
        ).all();
        return json({ users: results });
      }

      if (url.pathname === '/api/users' && request.method === 'POST') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const body = await readJson(request);
        const name = String(body?.name || '').trim();
        const phone = String(body?.phone || '')
          .replace(/\D/g, '')
          .slice(-10);
        const email =
          String(body?.email || '')
            .trim()
            .toLowerCase() || null;
        const role = normalizeRole(body?.role);
        const contractorId = '';
        if (!name) return json({ error: 'Enter operator name.' }, 400);
        if (!/^\d{10}$/.test(phone)) return json({ error: 'Enter a valid 10-digit mobile number.' }, 400);
        if (role !== 'OPERATOR') return json({ error: 'Only the computer operator can be added.' }, 400);
        if (String(body?.password || '').length < 8) return json({ error: 'Password must be at least 8 characters long.' }, 400);
        const { hash, salt } = await hashPassword(String(body?.password || ''));
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        const inserted = await env.DB.prepare(
          "INSERT INTO users (id, name, phone, email, password_hash, password_salt, role, contractor_id, is_active, must_reset_password, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'OPERATOR' AND is_active = 1)"
        )
          .bind(id, name, phone, email, hash, salt, role, contractorId, now, now)
          .run();
        if (!inserted.meta.changes) return json({ error: 'An operator is already active.' }, 409);
        await recordAudit(env, user, 'USER_CREATED', `Created ${role} user ${name} (${phone})`, request);
        return json({ id, name, phone, email: email || '', role, contractorId }, 201);
      }

      const resetMatch = url.pathname.match(/^\/api\/users\/([^/]+)\/reset-token$/);
      if (resetMatch && request.method === 'POST') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const targetId = resetMatch[1];
        const target = await env.DB.prepare("SELECT id, name FROM users WHERE id = ? AND role='OPERATOR' AND is_active=1")
          .bind(targetId)
          .first();
        if (!target) return json({ error: 'User not found.' }, 404);
        const resetCode = randomToken(12);
        const tokenHash = await sha256Hex(resetCode);
        await env.DB.prepare(
          'INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
          .bind(crypto.randomUUID(), targetId, tokenHash, resetExpiresAt(), user.id, new Date().toISOString())
          .run();
        await recordAudit(env, user, 'ADMIN_RESET_TOKEN', `Issued reset code for ${target.name}`, request);
        return json({ resetCode, expiresInMinutes: 15 });
      }

      const userMatch = url.pathname.match(/^\/api\/users\/([^/]+)$/);
      if (userMatch && request.method === 'PATCH') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const targetId = userMatch[1];
        const target = await env.DB.prepare('SELECT id, role, contractor_id, is_active FROM users WHERE id = ?')
          .bind(targetId)
          .first();
        if (!target) return json({ error: 'User not found.' }, 404);
        const body = await readJson(request);
        if (target.role === 'OWNER' || body?.role !== 'OPERATOR' || typeof body.isActive !== 'boolean')
          return json({ error: 'Only the operator seat is editable.' }, 403);
        const nextRole = 'OPERATOR',
          isActive = Number(body.isActive);
        const changed = await env.DB.prepare(
          "UPDATE users SET is_active=?, role='OPERATOR',contractor_id='', updated_at=? WHERE id=? AND role!='OWNER' AND (?=0 OR NOT EXISTS(SELECT 1 FROM users WHERE role='OPERATOR' AND is_active=1 AND id!=?))"
        )
          .bind(isActive, new Date().toISOString(), targetId, isActive, targetId)
          .run();
        if (!changed.meta.changes) return json({ error: 'Suspend the current operator first.' }, 409);
        await env.DB.batch(
          ['sessions', 'password_resets'].map((t) => env.DB.prepare('DELETE FROM ' + t + ' WHERE user_id=?').bind(targetId))
        );
        await recordAudit(env, user, 'USER_UPDATED', `Updated user ${targetId}: role=${nextRole}, active=${isActive}`, request);
        return json({ ok: true });
      }

      if (url.pathname === '/api/factory/records' && request.method === 'GET') {
        if (!canWriteFactoryState(user.role)) return json({ error: 'Forbidden.' }, 403);
        let filters;
        try {
          filters = recordFilters(url.searchParams);
        } catch (error) {
          return json({ error: error.message }, 400);
        }
        return json(await searchFactoryRecords(env.DB, filters));
      }

      if (url.pathname === '/api/factory/version' && request.method === 'GET') {
        const row = await env.DB.prepare("SELECT version FROM factory_state WHERE id='main'").first();
        return json({ version: row?.version || 1 });
      }
      if (url.pathname === '/api/factory/state' && request.method === 'GET') {
        const snapshot = await ensureFactoryState(env);
        const filtered = filterFactoryStateForUser(snapshot.data, user);

        return json({
          state: filtered,
          version: snapshot.version,
          updatedAt: snapshot.updatedAt,
          storageMode: snapshot.isLegacy ? 'legacy' : 'rows',
        });
      }

      if (url.pathname === '/api/factory/state' && request.method === 'PUT') {
        const body = await readJson(request, STATE_BODY_MAX_BYTES);
        if (!body?.command || !Number.isSafeInteger(body.expectedVersion) || !/^[a-f0-9-]{36}$/.test(body.command.id || ''))
          return json({ error: 'Reload the application to use the current save format.' }, 400);
        const current = await ensureFactoryState(env);

        const receipt = await env.DB.prepare('SELECT user_id FROM audit_logs WHERE id=?')
          .bind('op:' + body.command.id)
          .first();
        if (receipt?.user_id === user.id)
          return json(
            body.compact ? { reload: true, version: current.version } : { state: current.data, version: current.version }
          );
        if (receipt || body.expectedVersion !== current.version)
          return json({ error: 'Newer records exist. Review your saved draft before entering it again.' }, 409);
        let state;
        try {
          state = executeCommand(current.data, body.command, user);
        } catch (e) {
          return json({ error: e.message }, e?.status === 403 ? 403 : 400);
        }
        const ok = await saveCommand(env.DB, current, state, user, body.command);
        if (!ok) return json({ error: 'Another user saved first. Review the pending change.' }, 409);
        if (body.compact) {
          if (['importBackupJSON', 'startEmptyFactory'].includes(body.command.name))
            return json({ version: current.version + 1, reload: true });
          const delta = stateDelta(current.data, state);
          if (new TextEncoder().encode(JSON.stringify(delta)).byteLength > 96000)
            return json({ version: current.version + 1, reload: true });
          return json({ delta, baseVersion: current.version, version: current.version + 1 });
        }
        return json({ state, version: current.version + 1 });
      }

      if (url.pathname === '/api/factory/export' && request.method === 'POST') {
        if (!canManageUsers(user.role)) return json({ error: 'Owner export only.' }, 403);
        const snapshot = await ensureFactoryState(env);
        await recordAudit(env, user, 'JSON_EXPORT', 'Factory export requested v' + snapshot.version, request);
        return json({ state: snapshot.data, version: snapshot.version });
      }
      if (url.pathname === '/api/backups' && request.method === 'GET') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const offset = Number(url.searchParams.get('offset') || 0);
        if (!Number.isSafeInteger(offset) || offset < 0) return json({ error: 'Invalid page.' }, 400);
        const { results } = await env.DB.prepare(
          `SELECT id, version, created_by, reason, created_at, LENGTH(data_json) AS raw_len,
                  CASE WHEN data_json LIKE '{"__storage":"chunks"%' THEN data_json ELSE '' END AS meta_json
FROM factory_backups ORDER BY created_at DESC,version DESC,id DESC LIMIT 21 OFFSET ?`
        )
          .bind(offset)
          .all();

        const backups = (results || []).slice(0, 20).map((r) => {
          const meta = parseBackupMeta(r);
          return {
            id: r.id,
            version: r.version,
            created_by: r.created_by,
            reason: r.reason,
            created_at: r.created_at,
            size_bytes: meta.sizeBytes,
            chunks: meta.chunks,
          };
        });
        return json({ backups, hasMore: results.length > 20 });
      }

      if (url.pathname === '/api/backups' && request.method === 'POST') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const current = await ensureFactoryState(env);
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        const saved = await saveChunkedBackup(env.DB, {
          id,
          version: current.version,
          createdBy: user.name,
          reason: 'Manual Cloud Backup',
          stateData: current.data,
          createdAt: now,
          prune: false,
        });
        await recordAudit(env, user, 'CLOUD_BACKUP', `Saved cloud backup v${current.version}`, request);
        return json({ id, version: current.version, created_at: now, size_bytes: saved.sizeBytes, chunks: saved.chunks }, 201);
      }

      if (url.pathname === '/api/backups/restore' && request.method === 'POST') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const body = await readJson(request, SMALL_BODY_MAX_BYTES);
        if (!Number.isSafeInteger(body?.expectedVersion)) return json({ error: 'Expected version is required.' }, 400);
        const backup = await env.DB.prepare('SELECT * FROM factory_backups WHERE id = ?')
          .bind(String(body?.backupId || ''))
          .first();
        if (!backup) return json({ error: 'Backup not found.' }, 404);
        const current = await ensureFactoryState(env);
        if (body.expectedVersion !== current.version) return json({ error: 'Records changed. Refresh before restoring.' }, 409);
        const nextVersion = current.version + 1;
        const restored = await loadBackupState(env.DB, backup);
        const updated = await saveCommand(env.DB, current, restored, user, {
          name: 'CLOUD_RESTORE',
          id: crypto.randomUUID(),
          args: [{ name: 'from ' + backup.id + ' v' + backup.version }],
        });
        if (!updated) {
          return json(
            { error: 'Factory data was updated by another user. Reload and recheck the changes before retrying.' },
            409
          );
        }
        return json({ version: nextVersion, state: restored });
      }

      if (url.pathname === '/api/audit-logs' && request.method === 'GET') {
        const query = canManageUsers(user.role)
          ? env.DB.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100')
          : env.DB.prepare(
              'SELECT id,user_name,action,summary,created_at FROM audit_logs WHERE user_id=? ORDER BY created_at DESC LIMIT 100'
            ).bind(user.id);
        const { results } = await query.all();
        return json({ logs: results });
      }

      return json({ error: 'Not found.' }, 404);
    } catch (err) {
      if (err?.status === 413 || err?.status === 415) return json({ error: err.message }, err.status, {}, isHttps);
      return json(
        {
          error: String(err.message).includes('UNIQUE')
            ? 'Duplicate account or record. Choose another number or email.'
            : 'Database operation failed. Verify the connection and retry.',
        },
        500
      );
    }
  },
};

function mergeInquiries(stateInquiries, dbInquiries) {
  const byId = new Map();
  for (const row of stateInquiries) byId.set(row.id, row);
  for (const row of dbInquiries) {
    if (!byId.has(row.id)) byId.set(row.id, row);
  }
  return Array.from(byId.values());
}
