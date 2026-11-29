import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Context, Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { config, ensureDataDirectories } from '../config.js';

const COOKIE_NAME = 'tansu_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

let resolvedSecret: string | null = null;

function getSessionSecret(): string {
  if (resolvedSecret) return resolvedSecret;
  if (config.sessionSecret) {
    resolvedSecret = config.sessionSecret;
    return resolvedSecret;
  }
  ensureDataDirectories();
  const secretPath = path.join(config.dataDir, '.session-secret');
  if (fs.existsSync(secretPath)) {
    const existing = fs.readFileSync(secretPath, 'utf8').trim();
    if (existing.length >= 32) {
      resolvedSecret = existing;
      return resolvedSecret;
    }
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, generated, { mode: 0o600 });
  resolvedSecret = generated;
  return resolvedSecret;
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) {
    // Compare against self to keep constant time, then return false
    crypto.timingSafeEqual(aBuf, aBuf);
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function signPayload(payload: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
}

export function createSessionToken(): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = `${exp}.${nonce}`;
  const sig = signPayload(payload);
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  if (!expStr || !nonce || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expectedSig = signPayload(`${expStr}.${nonce}`);
  return timingSafeStringEqual(sig, expectedSig);
}

export function verifyAppPassword(candidate: string): boolean {
  if (config.authMode !== 'password') return true;
  if (!config.appPassword) return false;
  return timingSafeStringEqual(candidate, config.appPassword);
}

export function isRequestAuthenticated(c: Context): boolean {
  if (config.authMode === 'none') return true;
  const token = getCookie(c, COOKIE_NAME);
  return verifySessionToken(token);
}

function isHttpsRequest(c: Context): boolean {
  if (config.trustProxy) {
    const proto = c.req.header('x-forwarded-proto');
    if (proto) {
      return proto.split(',')[0]?.trim().toLowerCase() === 'https';
    }
  }
  return c.req.url.startsWith('https://');
}

export function setSessionCookie(c: Context): void {
  const token = createSessionToken();
  setCookie(c, COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
    secure: isHttpsRequest(c),
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, COOKIE_NAME, { path: '/' });
}

function isPublicApiRequest(c: Context): boolean {
  const reqPath = c.req.path;
  if (reqPath === '/api/health' || reqPath.startsWith('/api/auth/')) {
    return true;
  }
  if (c.req.method === 'GET') {
    if (reqPath === '/api/valets') {
      return true;
    }
    if (/^\/api\/valets\/[^/]+\/avatar\/[^/]+$/.test(reqPath)) {
      return true;
    }
  }
  return false;
}

export async function authMiddleware(c: Context, next: Next) {
  const reqPath = c.req.path;
  if (!reqPath.startsWith('/api')) {
    return next();
  }
  if (config.authMode === 'none') {
    return next();
  }
  if (isPublicApiRequest(c)) {
    return next();
  }
  if (!isRequestAuthenticated(c)) {
    return c.json({ error: 'Authentication required' }, 401);
  }
  return next();
}
