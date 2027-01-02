import { loadBackupState, parseBackupMeta, saveChunkedBackup } from './factorySnapshot.js';
import { buildDashboardBootstrap } from './dashboardBootstrap.js';
import { hasCanonicalTargetedState, hasTargetedProof, tryTargetedCommand } from './targetedCommands.js';
import { executeCommand, saveCommand } from './transactions.js';
import { getFactoryHead, getPriorFactorySnapshot, loadAuthoritativeFactoryState } from './factoryStateCache.js';
import { submitPublicInquiry } from './publicInquiries.js';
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
  timingSafeEqualBytes,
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
        'SELECT r.collection,r.record_id,r.data_json,r.sort_index,c.chunk_data,c.chunk_index,f.version,b.reason,i.number,u.role,s.token_hash,l.action,p.expires_at,q.fingerprint FROM factory_records r,factory_backup_chunks c,factory_state f,factory_backups b,inquiries i,users u,sessions s,audit_logs l,password_resets p,public_inquiry_requests q LIMIT 0'
      )
      .all();
    const registerIndex = await db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='index' AND name='idx_factory_records_register_date' AND tbl_name='factory_records'").first();
    return Number(registerIndex?.ok) === 1;
  } catch {
    return false;
  }
}
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const RESET_COOLDOWN_MS = 60 * 1000;
const MAX_MANUAL_BACKUPS = 25;
const SMALL_BODY_MAX_BYTES = 32 * 1024;
const STATE_BODY_MAX_BYTES = 8 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESERVED_SNAPSHOT_KEYS = new Set(['_pfPages', '__storage', '__proto__', 'constructor', 'prototype']);

function parseIndianMobile(raw) {
  const text = String(raw ?? '').trim();
  if (!/^\+?[\d ()-]+$/.test(text)) return '';
  const digits = text.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  if (!/^[6-9]\d{9}$/.test(digits) || /^(\d)\1{9}$/.test(digits)) return '';
  return digits;
}
const INVALID_MOBILE_MSG = 'Enter a valid 10-digit mobile number starting with 6, 7, 8 or 9. Do not repeat the same digit ten times.';

async function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const encoder = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  return timingSafeEqualBytes(new Uint8Array(da), new Uint8Array(db));
}

function hasReservedSnapshotKey(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return true;
  for (const key of Object.keys(value)) {
    if (RESERVED_SNAPSHOT_KEYS.has(key)) return true;
  }
  return false;
}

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

async function ensureFactoryState(env, head = null) {
  return loadAuthoritativeFactoryState(env.DB, head);
}

async function sendResetEmailIfConfigured(env, email, name, resetCode) {
  if (!env.RESEND_API_KEY || !email) return false;
  const from = env.EMAIL_FROM || 'SSM Infratech ERP <no-reply@ssminfratech.in>';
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
      if (url.hostname === 'www.ssminfratech.in' && (request.method === 'GET' || request.method === 'HEAD')) {
        const apexUrl = new URL(request.url);
        apexUrl.hostname = 'ssminfratech.in';
        return withSecurityHeaders(new Response(null, { status: 301, headers: { Location: apexUrl.toString() } }), 'public, max-age=86400', isHttps);
      }
      if ((url.pathname === '/' || url.pathname === '/index.html') && url.searchParams.has('app')) {
        const nextParams = new URLSearchParams(url.search);
        nextParams.delete('app');
        const qs = nextParams.toString();
        const redirectRes = new Response(null, { status: 302, headers: { Location: `/ssmerp${qs ? `?${qs}` : ''}` } });
        return withSecurityHeaders(redirectRes, 'no-store', isHttps);
      }
      if (url.pathname === '/ssmerp/') {
        const cleanUrl = new URL(`/ssmerp${url.search}`, url.origin);
        return withSecurityHeaders(new Response(null, { status: 301, headers: { Location: cleanUrl.toString() } }), 'no-store', isHttps);
      }
      if (!env.ASSETS) return withSecurityHeaders(new Response('Not found', { status: 404 }), null, isHttps);
      const isErpPath = url.pathname === '/ssmerp';
      const assetReq = isErpPath ? new Request(new URL('/index.html', url.origin), { method: request.method, headers: request.headers }) : request;
      const assetRes = await env.ASSETS.fetch(assetReq);
      const isImmutableAsset = url.pathname.startsWith('/assets/');
      if (isImmutableAsset && (assetRes.headers.get('Content-Type') || '').includes('text/html')) {
        return withSecurityHeaders(new Response('Asset not found', { status: 404 }), 'no-store', isHttps);
      }
      const isSeoFile = url.pathname === '/sitemap.xml' || url.pathname === '/robots.txt' || url.pathname === '/site.webmanifest';
      const isPublicLanding = (url.pathname === '/' || url.pathname === '/index.html') && !url.searchParams.has('app');
      const cc = isImmutableAsset
        ? 'public, max-age=31536000, immutable'
        : isSeoFile
          ? 'public, max-age=3600'
          : isPublicLanding
            ? 'public, max-age=60, stale-while-revalidate=300'
            : 'private, no-cache, must-revalidate';
      if (isErpPath && (assetRes.headers.get('Content-Type') || '').includes('text/html')) {
        const html = (await assetRes.text()).replace(
          /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
          '<meta name="robots" content="noindex, nofollow" />'
        );
        const erpRes = new Response(html, { status: assetRes.status, headers: assetRes.headers });
        const secured = withSecurityHeaders(erpRes, cc, isHttps);
        secured.headers.set('X-Robots-Tag', 'noindex, nofollow');
        return secured;
      }
      const secured = withSecurityHeaders(assetRes, cc, isHttps);
      if (isErpPath) secured.headers.set('X-Robots-Tag', 'noindex, nofollow');
      return secured;
    }

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) return json({ error: 'Cross-origin request blocked.' }, 403, {}, isHttps);
    }

    try {
      if (url.pathname === '/api/health' && request.method === 'GET') {
        if (!(await ready(env.DB)))
          return json({ ok: false, error: 'Database not ready. Verify D1 migrations through 0005.' }, 503);
        return json({ ok: true, mode: 'cloudflare-d1', storage: 'd1-rows', securitySchema: 4, performanceSchema: 5, enterpriseSchema: 1 });
      }

      // Public landing inquiry endpoint (no auth required, returns only reference number)
      if (url.pathname === '/api/public/inquiries' && request.method === 'POST') {
        const body = await readJson(request, SMALL_BODY_MAX_BYTES);
        const name = String(body?.name || '').trim().slice(0, 120);
        const phone = parseIndianMobile(body?.phone);
        if (!name) return json({ error: 'Enter your name.' }, 400);
        if (!phone) return json({ error: INVALID_MOBILE_MSG }, 400);
        const requestedQty = Number(body?.qty || 0);

        const entry = {
          id: crypto.randomUUID(),
          date: todayISO(),
          name,
          phone,
          city: String(body?.city || '').trim().slice(0, 80),
          product: String(body?.product || '').trim().slice(0, 120) || 'Plywood / Flush Door',
          grade: String(body?.grade || '').trim().slice(0, 60) || 'Standard',
          size: String(body?.size || '').trim().slice(0, 40) || '8x4',
          qty: Number.isFinite(requestedQty) ? Math.min(10000000, Math.max(0, Math.round(requestedQty))) : 0,
          note: String(body?.note || '').trim().slice(0, 500),
          status: 'NEW',
        };
        // Public intake is independent of the factory transaction CAS version.
        const { body: receipt, status } = await submitPublicInquiry(env, entry, request);
        return json(receipt, status);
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
        const phone = parseIndianMobile(body?.phone);
        const email =
          String(body?.email || '')
            .trim()
            .toLowerCase() || null;
        const password = String(body?.password || '');
        if (!name) return json({ error: 'Enter owner name.' }, 400);
        if (!phone) return json({ error: INVALID_MOBILE_MSG }, 400);
        if (email && (email.length > 160 || !EMAIL_RE.test(email))) return json({ error: 'Enter a valid email address.' }, 400);
        if (password.length < 8) return json({ error: 'Password must be at least 8 characters long.' }, 400);
        if (!env.SETUP_TOKEN || !(await constantTimeEqual(String(body?.setupKey || ''), String(env.SETUP_TOKEN))))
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

        const nowMs = Date.now();
        if (user && Number(user.locked_until || 0) > nowMs) {
          return json({ error: 'Account temporarily locked due to failed attempts. Try again in 15 minutes.' }, 429);
        }
        const ok = await verifyPassword(password, user?.password_hash, user?.password_salt);
        if (!user || !ok) {
          if (user) {
            const failAt = Date.now();
            const lockUntil = failAt + LOCK_DURATION_MS;
            const nowIso = new Date(failAt).toISOString();
            await env.DB.prepare(
              `UPDATE users
               SET failed_attempts = CASE WHEN locked_until > 0 AND locked_until <= ? THEN 1 ELSE failed_attempts + 1 END,
                   locked_until = CASE
                     WHEN (CASE WHEN locked_until > 0 AND locked_until <= ? THEN 1 ELSE failed_attempts + 1 END) >= ?
                     THEN ? ELSE 0 END,
                   updated_at = ?
               WHERE id = ?`
            )
              .bind(failAt, failAt, MAX_FAILED_ATTEMPTS, lockUntil, nowIso, user.id)
              .run();
          }
          return json({ error: 'Invalid mobile/email or password.' }, 401);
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
          await recordAudit(env, user, 'LOGOUT', 'User signed out', request);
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
          const recent = await env.DB.prepare(
            "SELECT created_at FROM password_resets WHERE user_id = ? AND COALESCE(used_at,'') = '' ORDER BY created_at DESC LIMIT 1"
          )
            .bind(user.id)
            .first();
          const lastMs = recent?.created_at ? Date.parse(recent.created_at) : 0;
          if (!Number.isFinite(lastMs) || Date.now() - lastMs >= RESET_COOLDOWN_MS) {
            const resetCode = randomToken(18);
            const tokenHash = await sha256Hex(resetCode);
            const nowIso = new Date().toISOString();
            await env.DB.batch([
              env.DB.prepare("UPDATE password_resets SET used_at = ? WHERE user_id = ? AND COALESCE(used_at,'') = ''").bind(
                nowIso,
                user.id
              ),
              env.DB.prepare(
                'INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
              ).bind(crypto.randomUUID(), user.id, tokenHash, resetExpiresAt(), 'self', nowIso),
            ]);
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
        if (newPassword.length > 128) return json({ error: 'Password must be at most 128 characters long.' }, 400);
        const tokenHash = await sha256Hex(code);
        const row = await env.DB.prepare(
          `SELECT p.id, p.user_id, p.expires_at, p.used_at, u.name, u.role, u.email, u.is_active
           FROM password_resets p JOIN users u ON u.id = p.user_id WHERE p.token_hash = ?`
        )
          .bind(tokenHash)
          .first();
        if (
          !row ||
          row.used_at ||
          Number(row.expires_at) < Date.now() ||
          !row.is_active ||
          !normalizeRole(row.role) ||
          !isOwnerAuthorized(env, row)
        ) {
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
            "UPDATE users SET password_hash=?, password_salt=?, must_reset_password=0, failed_attempts=0, locked_until=0, updated_at=? WHERE id=? AND is_active=1 AND role IN ('OWNER','OPERATOR')" +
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
        await recordAudit(env, { id: row.user_id, name: row.name, role: row.role }, 'PASSWORD_RESET', 'Password reset completed', request);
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
        const nextPassword = String(body?.newPassword || '');
        if (nextPassword.length < 8) return json({ error: 'Password must be at least 8 characters long.' }, 400);
        if (nextPassword.length > 128) return json({ error: 'Password must be at most 128 characters long.' }, 400);
        const { hash, salt } = await hashPassword(nextPassword);
        const now = new Date().toISOString();
        await env.DB.batch([
          env.DB.prepare(
            'UPDATE users SET password_hash = ?, password_salt = ?, must_reset_password = 0, failed_attempts = 0, locked_until = 0, updated_at = ? WHERE id = ?'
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
        const phone = parseIndianMobile(body?.phone);
        const email =
          String(body?.email || '')
            .trim()
            .toLowerCase() || null;
        const role = normalizeRole(body?.role);
        const contractorId = '';
        if (!name) return json({ error: 'Enter operator name.' }, 400);
        if (!phone) return json({ error: INVALID_MOBILE_MSG }, 400);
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
        if (target.role === 'OWNER') return json({ error: 'Only the operator seat is editable.' }, 403);
        if (body?.role !== 'OPERATOR' || typeof body?.isActive !== 'boolean') {
          return json({ error: 'Invalid operator update.' }, 400);
        }
        const nextRole = 'OPERATOR',
          isActive = Number(body.isActive),
          reactivating = isActive === 1 && !target.is_active,
          nowIso = new Date().toISOString();
        const guard = "EXISTS (SELECT 1 FROM users WHERE id=? AND is_active=? AND role='OPERATOR')";
        const [changed] = await env.DB.batch([
          env.DB.prepare(
            `UPDATE users
             SET is_active=?,
                 role='OPERATOR',
                 contractor_id='',
                 must_reset_password = CASE WHEN ?=1 THEN 1 ELSE must_reset_password END,
                 failed_attempts = CASE WHEN ?=1 THEN 0 ELSE failed_attempts END,
                 locked_until = CASE WHEN ?=1 THEN 0 ELSE locked_until END,
                 updated_at=?
             WHERE id=? AND role!='OWNER' AND (?=0 OR NOT EXISTS(SELECT 1 FROM users WHERE role='OPERATOR' AND is_active=1 AND id!=?))`
          ).bind(isActive, reactivating ? 1 : 0, reactivating ? 1 : 0, reactivating ? 1 : 0, nowIso, targetId, isActive, targetId),
          env.DB.prepare(`DELETE FROM sessions WHERE user_id=? AND ${guard}`).bind(targetId, targetId, isActive),
          env.DB.prepare(`DELETE FROM password_resets WHERE user_id=? AND ${guard}`).bind(targetId, targetId, isActive),
        ]);
        if (!changed.meta.changes) return json({ error: 'Suspend the current operator first.' }, 409);
        await recordAudit(env, user, 'USER_UPDATED', `Updated user ${targetId}: role=${nextRole}, active=${isActive}`, request);
        return json({ ok: true });
      }

      if (url.pathname === '/api/factory/records' && request.method === 'GET') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        let filters;
        try {
          filters = recordFilters(url.searchParams);
        } catch (error) {
          return json({ error: error.message }, 400);
        }
        return json(await searchFactoryRecords(env.DB, filters));
      }

      if (url.pathname === '/api/factory/bootstrap' && request.method === 'GET') {
        const snapshot=await ensureFactoryState(env);
        const view=buildDashboardBootstrap(snapshot.data,user);
        if(!view) return json({error:'Forbidden.'},403);
        return json({...view,version:snapshot.version,inquiryRevision:snapshot.inquiryRevision,stateProjection:user.role==='OWNER'?'owner-v1':'operator-v1'});
      }
      if (url.pathname === '/api/factory/version' && request.method === 'GET') {
        const head = await getFactoryHead(env.DB);
        return json({ version: head.version, inquiryRevision: head.inquiryRevision });
      }
      if (url.pathname === '/api/factory/state' && request.method === 'GET') {
        const head = await getFactoryHead(env.DB);
        const stateProjection = user.role === 'OWNER' ? 'owner-v1' : 'operator-v1';
        const knownVersion = url.searchParams.get('knownVersion');
        const knownInquiryRevision = url.searchParams.get('knownInquiryRevision');
        const knownProjection = url.searchParams.get('knownProjection');
        if (head.exists && knownVersion === String(head.version) &&
          knownInquiryRevision === String(head.inquiryRevision) && knownProjection === stateProjection) {
          return json({ unchanged: true, version: head.version, inquiryRevision: head.inquiryRevision, stateProjection });
        }
        const baseVersion = Number(knownVersion);
        const baseInquiryRevision = Number(knownInquiryRevision);
        const wantsDelta = url.searchParams.get('deltaFormat') === '2' && knownProjection === stateProjection &&
          knownVersion !== null && knownInquiryRevision !== null &&
          Number.isSafeInteger(baseVersion) && baseVersion >= 1 &&
          Number.isSafeInteger(baseInquiryRevision) && baseInquiryRevision >= 0;
        // Preserve the verified prior base before a cold read can evict it.
        const prior = wantsDelta ? getPriorFactorySnapshot(env.DB, baseVersion, baseInquiryRevision) : null;
        const snapshot = await ensureFactoryState(env, head);
        const filtered = filterFactoryStateForUser(snapshot.data, user);
        if (prior && baseVersion <= snapshot.version && baseInquiryRevision <= snapshot.inquiryRevision &&
            (baseVersion !== snapshot.version || baseInquiryRevision !== snapshot.inquiryRevision)) {
          const delta = stateDelta(filterFactoryStateForUser(prior, user), filtered, { sparse: true });
          if (new TextEncoder().encode(JSON.stringify(delta)).byteLength <= 96000) {
            return json({ delta, baseVersion, baseInquiryRevision, version: snapshot.version,
              inquiryRevision: snapshot.inquiryRevision, stateProjection });
          }
        }
        return json({
          state: filtered,
          version: snapshot.version,
          inquiryRevision: snapshot.inquiryRevision,
          stateProjection,
          updatedAt: snapshot.updatedAt,
          storageMode: snapshot.isLegacy ? 'legacy' : 'rows',
        });
      }

      if (url.pathname === '/api/factory/state' && request.method === 'PUT') {
        const body = await readJson(request, STATE_BODY_MAX_BYTES);
        if (!body?.command || !Number.isSafeInteger(body.expectedVersion) || !/^[a-f0-9-]{36}$/.test(body.command.id || ''))
          return json({ error: 'Reload the application to use the current save format.' }, 400);
        const head = await getFactoryHead(env.DB);
        const targeted = await tryTargetedCommand(env.DB,{head,user,body});
        if(targeted) return json(targeted.body,targeted.status);
        const current = await ensureFactoryState(env,head);

        const stateProjection = user.role === 'OWNER' ? 'owner-v1' : 'operator-v1';
        const meta = { inquiryRevision: current.inquiryRevision, stateProjection };
        const receipt = await env.DB.prepare('SELECT user_id FROM audit_logs WHERE id=?')
          .bind('op:' + body.command.id)
          .first();
        if (receipt?.user_id === user.id)
          return json(
            body.compact
              ? { ...meta, reload: true, version: current.version }
              : { ...meta, state: filterFactoryStateForUser(current.data, user), version: current.version }
          );
        if (receipt || body.expectedVersion !== current.version)
          return json({ error: 'Newer records exist. Review your saved draft before entering it again.' }, 409);
        let state;
        try {
          state = executeCommand(current.data, body.command, user);
        } catch (e) {
          return json({ error: e.message }, e?.status === 403 ? 403 : 400);
        }
        // A proven complete snapshot remains canonical through the normal
        // FactoryStore command path. Destructive/first writes must establish
        // the proof against the actual number history before enabling shortcuts.
        const previousProof=hasTargetedProof(current.raw);
        const validated = previousProof && !['importBackupJSON','startEmptyFactory'].includes(body.command.name)
          ? true : hasCanonicalTargetedState(state);
        const ok = await saveCommand(env.DB, current, state, user, body.command, {validated});
        if (!ok) return json({ error: 'Another user saved first. Review the pending change.' }, 409);
        const nextVersion = current.version + 1;
        const visibleState = filterFactoryStateForUser(state, user);
        if (body.compact) {
          // A public lead may have arrived after this browser read. Accept the
          // business command, but return a full reload instead of a delta over
          // an incompatible inquiry list. Old operators also need a fresh
          // projected state, not a delta over previously-unfiltered data.
          const inquiryChanged = Number(body.inquiryRevision ?? 0) !== current.inquiryRevision;
          const projectionChanged = user.role === 'OPERATOR' && body.stateProjection !== stateProjection;
          if (inquiryChanged || projectionChanged || ['importBackupJSON', 'startEmptyFactory'].includes(body.command.name))
            return json({ ...meta, version: nextVersion, reload: true });
          const delta = stateDelta(filterFactoryStateForUser(current.data, user), visibleState, { sparse: body.deltaFormat === 2 });
          if (new TextEncoder().encode(JSON.stringify(delta)).byteLength > 96000)
            return json({ ...meta, version: nextVersion, reload: true });
          return json({ ...meta, delta, baseVersion: current.version, version: nextVersion });
        }
        return json({ ...meta, state: visibleState, version: nextVersion });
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
            stored_bytes: meta.storedBytes ?? meta.sizeBytes,
            encoding: meta.encoding || 'legacy',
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
          pruneAutoOnly: false,
          pruneAll: false,
        });
        const keepManual =
          "SELECT id FROM factory_backups WHERE reason = 'Manual Cloud Backup' ORDER BY created_at DESC, version DESC, id DESC LIMIT ?";
        await env.DB.batch([
          env.DB.prepare(
            `DELETE FROM factory_backup_chunks
             WHERE backup_id IN (SELECT id FROM factory_backups WHERE reason = 'Manual Cloud Backup' AND id NOT IN (${keepManual}))`
          ).bind(MAX_MANUAL_BACKUPS),
          env.DB.prepare(`DELETE FROM factory_backups WHERE reason = 'Manual Cloud Backup' AND id NOT IN (${keepManual})`).bind(
            MAX_MANUAL_BACKUPS
          ),
        ]);
        await recordAudit(env, user, 'CLOUD_BACKUP', `Saved cloud backup v${current.version}`, request);
        return json({ id, version: current.version, created_at: now, size_bytes: saved.sizeBytes, stored_bytes: saved.storedBytes ?? saved.sizeBytes, encoding: saved.encoding || 'legacy', chunks: saved.chunks }, 201);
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
        let restored;
        try {
          restored = await loadBackupState(env.DB, backup);
          if (hasReservedSnapshotKey(restored))
            return json({ error: 'Selected backup contains unsupported keys and cannot be restored.' }, 400);
          restored = executeCommand(current.data, {
            id: crypto.randomUUID(),
            name: 'importBackupJSON',
            args: [JSON.stringify(restored)],
          }, user);
        } catch (error) {
          return json({ error: error.message || 'Backup could not be validated.' }, 400);
        }
        const updated = await saveCommand(env.DB, current, restored, user, {
          name: 'CLOUD_RESTORE',
          id: crypto.randomUUID(),
          args: [{ name: 'from ' + backup.id + ' v' + backup.version }],
        }, {validated:hasCanonicalTargetedState(restored)});
        if (!updated) {
          return json(
            { error: 'Factory data was updated by another user. Reload and recheck the changes before retrying.' },
            409
          );
        }
        // The public intake table is independent and must still be included
        // after restoring factory records from an older checkpoint.
        const finalSnapshot = await ensureFactoryState(env);
        return json({ version: finalSnapshot.version, state: finalSnapshot.data, inquiryRevision: finalSnapshot.inquiryRevision, stateProjection: 'owner-v1' });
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
