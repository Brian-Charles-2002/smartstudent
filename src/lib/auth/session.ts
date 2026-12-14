import { SignJWT, jwtVerify } from 'jose';
import type { NextResponse } from 'next/server';

export type Role = 'ADMIN' | 'TEACHER' | 'STUDENT';

export const SESSION_COOKIE_NAME = 'edupulse_session';

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
const DEV_FALLBACK_SECRET = 'edupulse-local-dev-jwt-secret-change-me';

export interface SessionPayload {
  userId: string;
  role: Role;
}

const FORBIDDEN_JWT_SECRETS = new Set([
  DEV_FALLBACK_SECRET,
  'replace-with-a-long-random-secret-for-local-dev',
  'change-me',
  'secret',
]);

let warnedMissingSecret = false;

export function validateJwtSecretForProduction(secret: string | undefined): string {
  const trimmed = secret?.trim() ?? '';
  if (!trimmed) {
    throw new Error('JWT_SECRET must be set in production');
  }
  if (trimmed.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production');
  }
  if (FORBIDDEN_JWT_SECRETS.has(trimmed.toLowerCase())) {
    throw new Error('JWT_SECRET cannot use a placeholder or development fallback value');
  }
  return trimmed;
}

function getJwtSecret(): Uint8Array {
  if (process.env.NODE_ENV === 'production' && !process.env.VITEST) {
    return new TextEncoder().encode(validateJwtSecretForProduction(process.env.JWT_SECRET));
  }
  const configured = process.env.JWT_SECRET?.trim();
  if (configured) {
    return new TextEncoder().encode(configured);
  }
  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    console.warn('JWT_SECRET is not set; using local development fallback secret.');
  }
  return new TextEncoder().encode(DEV_FALLBACK_SECRET);
}

export function isValidRole(value: unknown): value is Role {
  return value === 'ADMIN' || value === 'TEACHER' || value === 'STUDENT';
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ userId: payload.userId, role: payload.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getJwtSecret());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  if (!token) {
    return null;
  }
  const secret = getJwtSecret();
  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ['HS256'],
    });
    if (typeof payload.userId !== 'string' || !payload.userId || !isValidRole(payload.role)) {
      return null;
    }
    return {
      userId: payload.userId,
      role: payload.role,
    };
  } catch {
    return null;
  }
}

export function isSecureCookie(env: NodeJS.ProcessEnv = process.env): boolean {
  const explicit = env.COOKIE_SECURE?.trim().toLowerCase();
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;
  return env.NODE_ENV === 'production';
}

export function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
    secure: isSecureCookie(),
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    secure: isSecureCookie(),
  });
}
