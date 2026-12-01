import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { prisma } from '@/lib/db';
import {
  isValidRole,
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type Role,
} from './session';

export type { Role } from './session';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
}

export class AuthError extends Error {
  readonly status: 401 | 403;
  readonly code: string;

  constructor(status: 401 | 403, code: string, message: string) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

export class DomainError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'DomainError';
    this.status = status;
    this.code = code;
  }
}

function parseCookieHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eqIndex).trim();
    if (key === name) {
      const rawValue = trimmed.slice(eqIndex + 1).trim();
      try {
        return decodeURIComponent(rawValue);
      } catch {
        return rawValue;
      }
    }
  }
  return null;
}

async function extractSessionToken(req?: Request): Promise<string | null> {
  if (req) {
    return parseCookieHeader(req.headers.get('cookie'), SESSION_COOKIE_NAME);
  }
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;
}

export async function requireSession(req?: Request): Promise<AuthUser> {
  const token = await extractSessionToken(req);
  if (!token) {
    throw new AuthError(401, 'UNAUTHORIZED', 'Authentication required');
  }

  const payload = await verifySessionToken(token);
  if (!payload) {
    throw new AuthError(401, 'INVALID_SESSION', 'Invalid or expired session');
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
    },
  });

  if (!user || !user.isActive || !isValidRole(user.role)) {
    throw new AuthError(401, 'UNAUTHORIZED', 'Session user is inactive or unavailable');
  }

  if (payload.role !== user.role) {
    throw new AuthError(401, 'SESSION_STALE', 'Session role changed; please sign in again');
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
  };
}

export async function requireRole(allowed: Role[], req?: Request): Promise<AuthUser> {
  const user = await requireSession(req);
  if (!allowed.includes(user.role)) {
    throw new AuthError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
  }
  return user;
}

interface StatusErrorShape {
  status: number;
  code?: unknown;
  message: string;
}

function isStatusErrorShape(err: unknown): err is StatusErrorShape {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const candidate = err as Record<string, unknown>;
  return (
    typeof candidate.status === 'number' &&
    candidate.status >= 400 &&
    candidate.status < 600 &&
    typeof candidate.message === 'string'
  );
}

function getPrismaErrorCode(err: unknown): string | null {
  if (typeof err !== 'object' || err === null) {
    return null;
  }
  const code = (err as Record<string, unknown>).code;
  return typeof code === 'string' ? code : null;
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof AuthError || err instanceof DomainError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  }

  if (err instanceof ZodError) {
    const message = err.issues.map((issue) => issue.message).join('; ') || 'Invalid request payload';
    return NextResponse.json({ error: message, code: 'VALIDATION_ERROR' }, { status: 400 });
  }

  const prismaCode = getPrismaErrorCode(err);
  if (prismaCode === 'P2002') {
    return NextResponse.json(
      { error: 'A record with this unique identifier already exists', code: 'CONFLICT' },
      { status: 409 }
    );
  }
  if (prismaCode === 'P2025') {
    return NextResponse.json({ error: 'Requested record was not found', code: 'NOT_FOUND' }, { status: 404 });
  }

  if (isStatusErrorShape(err)) {
    const code = typeof err.code === 'string' && err.code.length > 0 ? err.code : 'ERROR';
    return NextResponse.json({ error: err.message, code }, { status: err.status });
  }

  console.error('Unhandled API error:', err);
  return NextResponse.json(
    { error: 'An unexpected internal error occurred', code: 'INTERNAL_ERROR' },
    { status: 500 }
  );
}
