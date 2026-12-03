import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';
import { prisma } from './db.js';
import { AppError, asyncHandler, badRequest, forbidden, unauthorized } from './errors.js';

const scrypt = promisify(crypto.scrypt);

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  try {
    const expected = Buffer.from(hashHex, 'hex');
    const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
    return expected.length === 64 && expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function signSessionToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', config.sessionSecret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', config.sessionSecret).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed?.uid || !parsed?.sid || !parsed?.exp || parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

const SESSION_CACHE_TTL_MS = 60_000;
const sessionCache = new Map();

function getCachedSession(hash) {
  if (config.nodeEnv === 'test') return null;
  const entry = sessionCache.get(hash);
  if (!entry) return null;
  const now = Date.now();
  if (entry.cachedUntil <= now || entry.expiresAt <= now) {
    sessionCache.delete(hash);
    return null;
  }
  return entry;
}

function setCachedSession(hash, value) {
  if (config.nodeEnv === 'test') return;
  if (sessionCache.size >= 500) {
    const oldestKey = sessionCache.keys().next().value;
    if (oldestKey) sessionCache.delete(oldestKey);
  }
  sessionCache.set(hash, { ...value, cachedUntil: Date.now() + SESSION_CACHE_TTL_MS });
}

export function setSessionCookie(res, token) {
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: '/',
    maxAge: config.sessionTtlDays * 24 * 60 * 60 * 1000,
  });
}

export async function createSession(userOrId, res, client = prisma) {
  const userObj = typeof userOrId === 'object' && userOrId !== null ? userOrId : null;
  const userId = userObj ? userObj.id : userOrId;
  const sid = crypto.randomUUID();
  const expiresAtMs = Date.now() + config.sessionTtlDays * 24 * 60 * 60 * 1000;
  const token = signSessionToken({
    sid,
    uid: userId,
    username: userObj?.username,
    displayName: userObj?.displayName,
    role: userObj?.role,
    exp: expiresAtMs,
  });
  const hash = tokenHash(token);
  await client.session.create({
    data: {
      id: sid,
      userId,
      tokenHash: hash,
      expiresAt: new Date(expiresAtMs),
    },
  });
  if (userObj) {
    setCachedSession(hash, {
      sessionId: sid,
      expiresAt: expiresAtMs,
      user: {
        id: userObj.id,
        username: userObj.username,
        displayName: userObj.displayName,
        role: userObj.role,
        isActive: userObj.isActive,
      },
    });
  }
  setSessionCookie(res, token);
  return token;
}

export async function destroySession(req, res, client = prisma) {
  const token = req.cookies?.[config.cookieName];
  if (token) {
    const hash = tokenHash(token);
    sessionCache.delete(hash);
    await client.session.updateMany({
      where: { tokenHash: hash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  res.clearCookie(config.cookieName, { path: '/', sameSite: config.cookieSameSite, secure: config.cookieSecure });
}

export const authRequired = asyncHandler(async (req, _res, next) => {
  const token = req.cookies?.[config.cookieName];
  if (!token) throw unauthorized();

  const claims = verifySignedToken(token);
  if (!claims) throw unauthorized();

  const hash = tokenHash(token);
  const cached = getCachedSession(hash);
  if (cached) {
    if (!cached.user.isActive) throw unauthorized();
    req.user = cached.user;
    req.sessionId = cached.sessionId;
    return next();
  }

  const session = await prisma.session.findUnique({
    where: { tokenHash: hash },
    select: {
      id: true,
      revokedAt: true,
      expiresAt: true,
      user: { select: { id: true, username: true, displayName: true, role: true, isActive: true } },
    },
  });
  if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user.isActive) {
    throw unauthorized();
  }
  setCachedSession(hash, {
    sessionId: session.id,
    expiresAt: session.expiresAt.getTime(),
    user: session.user,
  });
  req.user = session.user;
  req.sessionId = session.id;
  next();
});

/** Period closing/reopening and audit access are owner-only. Use after authRequired. */
export function ownerRequired(req, _res, next) {
  if (req.user?.role !== 'OWNER') return next(forbidden());
  next();
}

/** Simple in-memory per-IP + username throttling for login attempts. */
const attempts = new Map();

function cleanAttempts(now) {
  for (const [key, entry] of attempts) {
    if (entry.resetAt <= now || (entry.lockedUntil && entry.lockedUntil <= now)) attempts.delete(key);
  }
  if (attempts.size > 5000) {
    const excess = attempts.size - 5000;
    let i = 0;
    for (const key of attempts.keys()) {
      attempts.delete(key);
      if (++i >= excess) break;
    }
  }
}

export function checkLoginRateLimit(req, username) {
  const now = Date.now();
  cleanAttempts(now);
  const key = `${req.ip || req.socket?.remoteAddress || 'unknown'}:${String(username).toLowerCase()}`;
  const entry = attempts.get(key) || { count: 0, resetAt: now + config.loginWindowMinutes * 60_000, lockedUntil: 0 };
  if (entry.lockedUntil > now) {
    const seconds = Math.ceil((entry.lockedUntil - now) / 1000);
    throw new AppError('TOO_MANY_ATTEMPTS', 429, { retryAfterSeconds: seconds });
  }
  if (entry.count >= config.loginMaxAttempts) {
    entry.lockedUntil = now + config.loginLockMinutes * 60_000;
    entry.count = 0;
    attempts.set(key, entry);
    throw new AppError('TOO_MANY_ATTEMPTS', 429, { retryAfterSeconds: config.loginLockMinutes * 60 });
  }
  attempts.set(key, entry);
  return {
    fail() {
      entry.count += 1;
      attempts.set(key, entry);
    },
    reset() {
      attempts.delete(key);
    },
  };
}

export function validateCredentials(body) {
  const username = String(body?.username || '').trim();
  const password = String(body?.password || '');
  if (!username || !password || username.length > 120 || password.length > 200) {
    throw badRequest('VALIDATION_ERROR', { credentials: 'សូមបញ្ចូលឈ្មោះគណនី និងពាក្យសម្ងាត់' });
  }
  return { username, password };
}
