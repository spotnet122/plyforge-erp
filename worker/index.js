import { validateNewContractorPayments } from '../src/utils/handover.js';
import {
  CONTRACTOR_COLLECTIONS,
  compareAndSaveFactoryRows,
  loadBackupState,
  loadFactorySnapshot,
  parseBackupMeta,
  saveChunkedBackup,
} from './factorySnapshot.js';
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
import {
  canManageUsers,
  canWriteFactoryState,
  filterFactoryStateForUser,
  mergeAuthorizedState,
  normalizeRole,
} from './rbac.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function withSecurityHeaders(response, cacheControl) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  if (cacheControl) headers.set('Cache-Control', cacheControl);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store, no-cache, must-revalidate',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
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
  ).bind(
    crypto.randomUUID(),
    user?.id || 'system',
    user?.name || 'System',
    user?.role || 'SYSTEM',
    action,
    String(summary || '').slice(0, 500),
    ip,
    new Date().toISOString()
  ).run();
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
     WHERE s.token_hash = ?`
  ).bind(tokenHash).first();
  if (!row || !row.is_active || Number(row.expires_at) < Date.now()) {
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
  await env.DB.prepare(
    'INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
  ).bind(crypto.randomUUID(), userId, tokenHash, sessionExpiresAt(), now).run();
  const signed = await signValue(rawToken, getSessionSecret(env));
  return buildSessionCookie(signed, isHttps);
}

async function ensureFactoryState(env, options = {}) {
  return loadFactorySnapshot(env.DB, options);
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
      if (!env.ASSETS) return withSecurityHeaders(new Response('Not found', { status: 404 }));
      const assetRes = await env.ASSETS.fetch(request);
      const isImmutableAsset = url.pathname.startsWith('/assets/');
      const isPublicLanding = (url.pathname === '/' || url.pathname === '/index.html') && !url.searchParams.has('app');
      const cc = isImmutableAsset
        ? 'public, max-age=31536000, immutable'
        : isPublicLanding
          ? 'public, max-age=60, stale-while-revalidate=300'
          : 'private, no-cache, must-revalidate';
      return withSecurityHeaders(assetRes, cc);
    }

    try {
      if (url.pathname === '/api/health' && request.method === 'GET') {
        return json({ ok: true, mode: 'cloudflare-d1', storage: 'd1-rows' });
      }

      // Public landing inquiry endpoint (no auth required, returns only reference number)
      if (url.pathname === '/api/public/inquiries' && request.method === 'POST') {
        const body = await readJson(request);
        const name = String(body?.name || '').trim();
        const phone = String(body?.phone || '').replace(/\D/g, '').slice(-10);
        if (!name) return json({ error: 'Enter your name.' }, 400);
        if (!/^\d{10}$/.test(phone)) return json({ error: 'Enter a valid 10-digit mobile number.' }, 400);
        const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM inquiries').first();
        const number = `INQ-${101 + Number(countRow?.cnt || 0)}`;
        const entry = {
          id: crypto.randomUUID(),
          number,
          date: new Date().toISOString().slice(0, 10),
          name,
          phone,
          city: String(body?.city || '').trim(),
          product: String(body?.product || '').trim() || 'Plywood / Flush Door',
          grade: String(body?.grade || '').trim() || 'Standard',
          size: String(body?.size || '').trim() || '8x4',
          qty: Math.max(0, Math.round(Number(body?.qty || 0))),
          note: String(body?.note || '').trim(),
          status: 'NEW',
        };
        await env.DB.prepare(
          'INSERT INTO inquiries (id, number, date, name, phone, city, product, grade, size, qty, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(
          entry.id, entry.number, entry.date, entry.name, entry.phone, entry.city,
          entry.product, entry.grade, entry.size, entry.qty, entry.note, entry.status, new Date().toISOString()
        ).run();
        return json({ inquiry: { number: entry.number, date: entry.date, product: entry.product, qty: entry.qty, phone: entry.phone } }, 201);
      }

      if (url.pathname === '/api/auth/status' && request.method === 'GET') {
        const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first();
        return json({ initialized: Number(countRow?.cnt || 0) > 0 });
      }

      if (url.pathname === '/api/auth/setup' && request.method === 'POST') {
        const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first();
        if (Number(countRow?.cnt || 0) > 0) {
          return json({ error: 'Owner account is already initialized. Please sign in.' }, 403);
        }
        const body = await readJson(request);
        const name = String(body?.name || '').trim();
        const phone = String(body?.phone || '').replace(/\D/g, '').slice(-10);
        const email = String(body?.email || '').trim().toLowerCase() || null;
        const password = String(body?.password || '');
        if (!name) return json({ error: 'Enter owner name.' }, 400);
        if (!/^\d{10}$/.test(phone)) return json({ error: 'Enter a valid 10-digit mobile number.' }, 400);
        if (password.length < 8) return json({ error: 'Password must be at least 8 characters long.' }, 400);

        const { hash, salt } = await hashPassword(password);
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        await env.DB.prepare(
          'INSERT INTO users (id, name, phone, email, password_hash, password_salt, role, contractor_id, is_active, must_reset_password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)'
        ).bind(id, name, phone, email, hash, salt, 'OWNER', '', now, now).run();

        await ensureFactoryState(env);
        const cookie = await createSessionForUser(env, id, isHttps);
        await recordAudit(env, { id, name, role: 'OWNER' }, 'OWNER_SETUP', 'Initial owner account created', request);
        return json({ user: { id, name, phone, email: email || '', role: 'OWNER', contractorId: '', mustResetPassword: false } }, 201, { 'Set-Cookie': cookie });
      }

      if (url.pathname === '/api/auth/signup' && request.method === 'POST') {
        const body = await readJson(request);
        const name = String(body?.name || '').trim();
        const phone = String(body?.phone || '').replace(/\D/g, '').slice(-10);
        const email = String(body?.email || '').trim().toLowerCase() || null;
        const password = String(body?.password || '');
        if (!name) return json({ error: 'Enter your full name.' }, 400);
        if (!/^\d{10}$/.test(phone)) return json({ error: 'Enter a valid 10-digit mobile number.' }, 400);
        if (password.length < 8) return json({ error: 'Password must be at least 8 characters long.' }, 400);

        const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first();
        const isFirstUser = Number(countRow?.cnt || 0) === 0;
        const requestedRole = normalizeRole(body?.role || 'SALES');
        const assignedRole = isFirstUser ? 'OWNER' : requestedRole && requestedRole !== 'OWNER' ? requestedRole : null;
        if (!assignedRole) {
          return json({ error: 'Choose a valid staff or contractor role.' }, 400);
        }

        const existing = await env.DB.prepare(
          'SELECT id FROM users WHERE phone = ? OR (? IS NOT NULL AND LOWER(email) = ?)'
        ).bind(phone, email, email).first();
        if (existing) {
          return json({ error: 'An account with this mobile number or email already exists.' }, 409);
        }

        const { hash, salt } = await hashPassword(password);
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        const isActive = isFirstUser ? 1 : 0;

        await env.DB.prepare(
          'INSERT INTO users (id, name, phone, email, password_hash, password_salt, role, contractor_id, is_active, must_reset_password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)'
        ).bind(id, name, phone, email, hash, salt, assignedRole, '', isActive, now, now).run();

        if (isFirstUser) {
          await ensureFactoryState(env);
          const cookie = await createSessionForUser(env, id, isHttps);
          await recordAudit(env, { id, name, role: 'OWNER' }, 'OWNER_SETUP', 'Initial owner account created', request);
          return json({ user: { id, name, phone, email: email || '', role: 'OWNER', contractorId: '', mustResetPassword: false }, pendingApproval: false }, 201, { 'Set-Cookie': cookie });
        }

        await recordAudit(env, { id, name, role: assignedRole }, 'USER_SIGNUP_REQUEST', `Signup request for ${assignedRole} (${phone})`, request);
        return json({
          pendingApproval: true,
          message: 'Account created and sent to the Owner for approval. You can Sign In once approved.',
        }, 201);
      }

      if (url.pathname === '/api/auth/login' && request.method === 'POST') {
        const body = await readJson(request);
        const identifier = String(body?.identifier || '').trim();
        const password = String(body?.password || '');
        const isEmailInput = identifier.includes('@');
        const cleanPhone = isEmailInput ? '' : identifier.replace(/\D/g, '').slice(-10);
        const cleanEmail = identifier.toLowerCase();

        const user = await env.DB.prepare(
          'SELECT * FROM users WHERE (LENGTH(?) = 10 AND phone = ?) OR (? != \'\' AND LOWER(email) = ?)'
        ).bind(cleanPhone, cleanPhone, cleanEmail, cleanEmail).first();

        const ok = await verifyPassword(password, user?.password_hash, user?.password_salt);
        if (!user || !ok) {
          if (user) {
            if (Number(user.locked_until || 0) > Date.now()) {
              return json({ error: 'Account temporarily locked due to failed attempts. Try again in 15 minutes.' }, 429);
            }
            const attempts = Number(user.failed_attempts || 0) + 1;
            const lockedUntil = attempts >= MAX_FAILED_ATTEMPTS ? Date.now() + LOCK_DURATION_MS : 0;
            await env.DB.prepare('UPDATE users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?')
              .bind(attempts, lockedUntil, new Date().toISOString(), user.id).run();
          }
          return json({ error: 'Invalid mobile/email or password.' }, 401);
        }
        if (Number(user.locked_until || 0) > Date.now()) {
          return json({ error: 'Account temporarily locked due to failed attempts. Try again in 15 minutes.' }, 429);
        }
        if (!user.is_active) {
          return json({ error: 'Your account is pending Owner approval or has been disabled.' }, 403);
        }

        await env.DB.prepare('UPDATE users SET failed_attempts = 0, locked_until = 0, updated_at = ? WHERE id = ?')
          .bind(new Date().toISOString(), user.id).run();
        const cookie = await createSessionForUser(env, user.id, isHttps);
        await recordAudit(env, { id: user.id, name: user.name, role: user.role }, 'LOGIN', 'User signed in', request);
        return json({
          user: {
            id: user.id,
            name: user.name,
            phone: user.phone,
            email: user.email || '',
            role: user.role,
            contractorId: user.contractor_id || '',
            mustResetPassword: Boolean(user.must_reset_password),
          },
        }, 200, { 'Set-Cookie': cookie });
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
          'SELECT id, name, email, is_active FROM users WHERE (LENGTH(?) = 10 AND phone = ?) OR (? != \'\' AND LOWER(email) = ?)'
        ).bind(cleanPhone, cleanPhone, cleanEmail, cleanEmail).first();
        if (user && user.is_active) {
          const resetCode = randomToken(18);
          const tokenHash = await sha256Hex(resetCode);
          await env.DB.prepare(
            'INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
          ).bind(crypto.randomUUID(), user.id, tokenHash, resetExpiresAt(), 'self', new Date().toISOString()).run();
          await sendResetEmailIfConfigured(env, user.email, user.name, resetCode);
        }
        return json({ ok: true, message: 'If an account matches, a reset code has been sent to its registered email (or ask the Owner for a reset code).' });
      }

      if (url.pathname === '/api/auth/reset-password' && request.method === 'POST') {
        const body = await readJson(request);
        const code = String(body?.code || '').trim();
        const newPassword = String(body?.newPassword || '');
        if (!code) return json({ error: 'Enter the reset code.' }, 400);
        if (newPassword.length < 8) return json({ error: 'Password must be at least 8 characters long.' }, 400);
        const tokenHash = await sha256Hex(code);
        const row = await env.DB.prepare(
          'SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?'
        ).bind(tokenHash).first();
        if (!row || row.used_at || Number(row.expires_at) < Date.now()) {
          return json({ error: 'Reset code is invalid or expired.' }, 400);
        }
        const { hash, salt } = await hashPassword(newPassword);
        const now = new Date().toISOString();
        await env.DB.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').bind(now, row.id).run();
        await env.DB.prepare(
          'UPDATE users SET password_hash = ?, password_salt = ?, must_reset_password = 0, failed_attempts = 0, locked_until = 0, updated_at = ? WHERE id = ?'
        ).bind(hash, salt, now, row.user_id).run();
        await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id).run();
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
        if (String(body?.newPassword || '').length < 8) return json({ error: 'Password must be at least 8 characters long.' }, 400);
        const { hash, salt } = await hashPassword(String(body?.newPassword || ''));
        const now = new Date().toISOString();
        await env.DB.prepare(
          'UPDATE users SET password_hash = ?, password_salt = ?, must_reset_password = 0, updated_at = ? WHERE id = ?'
        ).bind(hash, salt, now, user.id).run();
        await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(user.id, user.sessionId).run();
        await recordAudit(env, user, 'PASSWORD_CHANGED', 'User updated password', request);
        return json({ ok: true });
      }

      // Owner-only User Management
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
        const phone = String(body?.phone || '').replace(/\D/g, '').slice(-10);
        const email = String(body?.email || '').trim().toLowerCase() || null;
        const role = normalizeRole(body?.role);
        const contractorId = role === 'CONTRACTOR' ? String(body?.contractorId || '').trim() : '';
        if (!name) return json({ error: 'Enter staff/contractor name.' }, 400);
        if (!/^\d{10}$/.test(phone)) return json({ error: 'Enter a valid 10-digit mobile number.' }, 400);
        if (!role) return json({ error: 'Choose a valid role.' }, 400);
        if (String(body?.password || '').length < 8) return json({ error: 'Password must be at least 8 characters long.' }, 400);
        const { hash, salt } = await hashPassword(String(body?.password || ''));
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        await env.DB.prepare(
          'INSERT INTO users (id, name, phone, email, password_hash, password_salt, role, contractor_id, is_active, must_reset_password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)'
        ).bind(id, name, phone, email, hash, salt, role, contractorId, now, now).run();
        await recordAudit(env, user, 'USER_CREATED', `Created ${role} user ${name} (${phone})`, request);
        return json({ id, name, phone, email: email || '', role, contractorId }, 201);
      }

      const resetMatch = url.pathname.match(/^\/api\/users\/([^/]+)\/reset-token$/);
      if (resetMatch && request.method === 'POST') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const targetId = resetMatch[1];
        const target = await env.DB.prepare('SELECT id, name FROM users WHERE id = ?').bind(targetId).first();
        if (!target) return json({ error: 'User not found.' }, 404);
        const resetCode = randomToken(12);
        const tokenHash = await sha256Hex(resetCode);
        await env.DB.prepare(
          'INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).bind(crypto.randomUUID(), targetId, tokenHash, resetExpiresAt(), user.id, new Date().toISOString()).run();
        await recordAudit(env, user, 'ADMIN_RESET_TOKEN', `Issued reset code for ${target.name}`, request);
        return json({ resetCode, expiresInMinutes: 15 });
      }

      const userMatch = url.pathname.match(/^\/api\/users\/([^/]+)$/);
      if (userMatch && request.method === 'PATCH') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const targetId = userMatch[1];
        const target = await env.DB.prepare('SELECT id, role, contractor_id, is_active FROM users WHERE id = ?').bind(targetId).first();
        if (!target) return json({ error: 'User not found.' }, 404);
        const body = await readJson(request);
        const isActive = body?.isActive === undefined ? Number(target.is_active) : body.isActive ? 1 : 0;
        const nextRole = body?.role !== undefined ? normalizeRole(body.role) : target.role;
        if (!nextRole) return json({ error: 'Choose a valid role.' }, 400);
        const nextContractorId = nextRole === 'CONTRACTOR'
          ? String(body?.contractorId !== undefined ? body.contractorId : target.contractor_id || '').trim()
          : '';
        await env.DB.prepare('UPDATE users SET is_active = ?, role = ?, contractor_id = ?, updated_at = ? WHERE id = ?')
          .bind(isActive, nextRole, nextContractorId, new Date().toISOString(), targetId).run();
        if (!isActive) {
          await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
        }
        await recordAudit(env, user, 'USER_UPDATED', `Updated user ${targetId}: role=${nextRole}, active=${isActive}`, request);
        return json({ ok: true });
      }

      if (url.pathname === '/api/factory/state' && request.method === 'GET') {
        const isContractor = normalizeRole(user.role) === 'CONTRACTOR';
        const snapshot = await ensureFactoryState(env, isContractor ? { collections: CONTRACTOR_COLLECTIONS } : {});
        const canSeeInquiries = ['OWNER', 'SALES', 'ACCOUNTS'].includes(normalizeRole(user.role));
        let merged = snapshot.data;
        if (canSeeInquiries) {
          const { results: dbInquiries } = await env.DB.prepare('SELECT * FROM inquiries ORDER BY created_at DESC LIMIT 200').all();
          merged = {
            ...snapshot.data,
            inquiries: mergeInquiries(snapshot.data.inquiries || [], dbInquiries || []),
          };
        }
        const filtered = filterFactoryStateForUser(merged, user);
        return json({ state: filtered, version: snapshot.version, updatedAt: snapshot.updatedAt, storageMode: snapshot.isLegacy ? 'legacy' : 'rows' });
      }

      if (url.pathname === '/api/factory/state' && request.method === 'PUT') {
        if (!canWriteFactoryState(user.role)) {
          return json({ error: 'Contractors have read-only access to their assigned jobs.' }, 403);
        }
        const body = await readJson(request);
        if (!body?.state || typeof body.state !== 'object') {
          return json({ error: 'Invalid factory payload.' }, 400);
        }
        const current = await ensureFactoryState(env);
        if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1) {
          return json({ error: 'A current factory version is required. Reload and try again.' }, 400);
        }
        if (body.expectedVersion !== current.version) {
          return json({ error: 'Factory data was updated by another user. Reloading latest records.', version: current.version }, 409);
        }

        let mergedState;
        try {
          mergedState = mergeAuthorizedState(current.data, body.state, user);
        } catch (permErr) {
          return json({ error: permErr.message }, 403);
        }

        try { validateNewContractorPayments(current.data, mergedState); }
        catch (paymentError) { return json({ error: paymentError.message }, 400); }

        const now = new Date().toISOString();
        const saveResult = await compareAndSaveFactoryRows(env.DB, {
          prevSnapshot: current,
          nextState: mergedState,
          expectedVersion: current.version,
          actorId: user.id,
          timestamp: now,
        });
        if (!saveResult.ok) {
          return json({ error: 'Factory data was updated by another user. Reload and recheck the changes before retrying.' }, 409);
        }
        const nextVersion = saveResult.version;

        // Sync only changed public inquiry statuses back to D1 inquiries table in a single batch.
        const prevInqStatus = new Map((current.data.inquiries || []).map((inq) => [inq.id, inq.status]));
        const inqUpdates = [];
        for (const inq of mergedState.inquiries || []) {
          if (inq?.id && inq?.status && prevInqStatus.get(inq.id) !== inq.status) {
            inqUpdates.push(
              env.DB.prepare('UPDATE inquiries SET status = ? WHERE id = ? AND status != ?')
                .bind(inq.status, inq.id, inq.status)
            );
          }
        }
        if (inqUpdates.length > 0) {
          await env.DB.batch(inqUpdates);
        }

        // Save automatic chunked cloud restore checkpoint on migration, first save, and every 10 versions.
        if (current.isLegacy || nextVersion === 2 || nextVersion % 10 === 0) {
          await saveChunkedBackup(env.DB, {
            id: crypto.randomUUID(),
            version: nextVersion,
            createdBy: user.name,
            reason: current.isLegacy ? 'Pre-Row-Upgrade Checkpoint' : 'Auto Checkpoint',
            stateData: mergedState,
            createdAt: now,
            prune: true,
          });
        }

        await recordAudit(
          env,
          user,
          body.action || 'STATE_UPDATE',
          body.summary || `Updated ${saveResult.writes} record(s) (v${nextVersion})`,
          request
        );
        return json({
          version: nextVersion,
          updatedAt: now,
          writes: saveResult.writes,
          storageMode: 'rows',
          state: filterFactoryStateForUser(mergedState, user),
        });
      }

      if (url.pathname === '/api/backups' && request.method === 'GET') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const { results } = await env.DB.prepare(
          'SELECT id, version, created_by, reason, created_at, data_json FROM factory_backups ORDER BY created_at DESC, version DESC LIMIT 20'
        ).all();
        const backups = (results || []).map((row) => {
          const meta = parseBackupMeta(row);
          return {
            id: row.id,
            version: row.version,
            created_by: row.created_by,
            reason: row.reason,
            created_at: row.created_at,
            size_bytes: meta.sizeBytes,
            chunks: meta.chunks,
          };
        });
        return json({ backups });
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
          prune: true,
        });
        await recordAudit(env, user, 'CLOUD_BACKUP', `Saved cloud backup v${current.version} (${saved.chunks} chunk(s))`, request);
        return json({ id, version: current.version, created_at: now, size_bytes: saved.sizeBytes, chunks: saved.chunks }, 201);
      }

      if (url.pathname === '/api/backups/restore' && request.method === 'POST') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const body = await readJson(request);
        const backup = await env.DB.prepare('SELECT * FROM factory_backups WHERE id = ?').bind(String(body?.backupId || '')).first();
        if (!backup) return json({ error: 'Backup not found.' }, 404);
        const restoredState = await loadBackupState(env.DB, backup);
        const current = await ensureFactoryState(env);
        const now = new Date().toISOString();
        const saveResult = await compareAndSaveFactoryRows(env.DB, {
          prevSnapshot: current,
          nextState: restoredState,
          expectedVersion: current.version,
          actorId: user.id,
          timestamp: now,
          replaceAll: true,
        });
        if (!saveResult.ok) {
          return json({ error: 'Factory data was updated by another user. Reload and recheck the changes before retrying.' }, 409);
        }
        await recordAudit(env, user, 'CLOUD_RESTORE', `Restored cloud backup from ${backup.created_at}`, request);
        return json({ version: saveResult.version, state: restoredState, storageMode: 'rows' });
      }

      if (url.pathname === '/api/audit-logs' && request.method === 'GET') {
        if (!canManageUsers(user.role)) return json({ error: 'Forbidden.' }, 403);
        const { results } = await env.DB.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100').all();
        return json({ logs: results });
      }

      return json({ error: 'Not found.' }, 404);
    } catch (err) {
      return json({ error: err.message || 'Server error.' }, 500);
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
