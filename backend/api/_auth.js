// Shared helpers. Files starting with "_" are not routes on Vercel.
import { signToken, verifyToken } from './_jwt.js';

export const MOBILE_REDIRECT = 'com.aiqeacademy.weighwell://login-callback/';
const SESSION_DAYS = 60;

export function cors(res, methods = 'GET, POST, DELETE, OPTIONS') {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

export const accountsEnabled = () => Boolean(process.env.DATABASE_URL && process.env.JWT_SECRET);

/**
 * Checks "Authorization: Bearer <session token>".
 * Before accounts are set up (no JWT_SECRET), requests are allowed so the
 * photo and coach features can be tried early.
 */
export async function requireUser(req, res, { strict = false } = {}) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    if (strict) {
      res.status(503).json({ error: 'Accounts are not set up on the server' });
      return null;
    }
    return { id: null, open: true };
  }
  const header = req.headers?.authorization || req.headers?.Authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const payload = verifyToken(token, secret);
  if (!payload?.sub || payload.typ !== 'session') {
    res.status(401).json({ error: token ? 'Please sign in again' : 'Please sign in' });
    return null;
  }
  return { id: payload.sub, email: payload.email, open: false };
}

export function sessionToken(user) {
  return signToken(
    { typ: 'session', sub: user.id, email: user.email, name: user.name || '' },
    process.env.JWT_SECRET,
    SESSION_DAYS * 24 * 3600,
  );
}

/** Only send tokens back to our own app or allowed web origins. */
export function allowedRedirect(r) {
  if (typeof r !== 'string' || !r) return null;
  if (r === MOBILE_REDIRECT) return r;
  let u;
  try {
    u = new URL(r);
  } catch {
    return null;
  }
  const origins = (process.env.ALLOWED_WEB_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (origins.includes(u.origin) || (isLocal && process.env.ALLOW_LOCALHOST !== 'false')) {
    return `${u.origin}${u.pathname}`;
  }
  return null;
}

export function redirectTo(res, url) {
  res.setHeader('Location', url);
  res.setHeader('Cache-Control', 'no-store');
  res.status(302).end();
}

/** Finish a sign-in: hand the session token to the app in the URL fragment. */
export function finishLogin(res, redirect, user) {
  redirectTo(res, `${redirect}#token=${encodeURIComponent(sessionToken(user))}`);
}

export function failLogin(res, redirect, message) {
  if (!redirect) return res.status(400).send(message);
  redirectTo(res, `${redirect}#error=${encodeURIComponent(message)}`);
}

/** Public base URL of this backend, e.g. https://weighwell-backend.vercel.app */
export function baseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/+$/, '');
  const proto = req.headers?.['x-forwarded-proto'] || 'https';
  return `${proto}://${req.headers?.host}`;
}
