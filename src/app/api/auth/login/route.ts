import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { writeAuditLog } from '@/lib/audit';
import { AuthError, DomainError, handleApiError } from '@/lib/auth/guards';
import {
  buildLoginRateLimitKey,
  checkLoginRateLimit,
  clearLoginFailures,
  recordLoginFailure,
} from '@/lib/auth/rateLimit';
import { isValidRole, setSessionCookie, signSessionToken } from '@/lib/auth/session';
import { prisma } from '@/lib/db';

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

// Precomputed bcrypt hash so non-existent emails execute constant-time compare work
const DUMMY_PASSWORD_HASH =
  '$2a$10$CwTycUXWue0Thq9StjUM0uJ8uT8A5pS6jS1mN3zM0i6k6t1B7W2aO';

export async function POST(req: Request): Promise<NextResponse> {
  try {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new DomainError(400, 'VALIDATION_ERROR', 'Invalid JSON request body');
    }

    const { email, password } = loginSchema.parse(rawBody);
    const normalizedEmail = email.toLowerCase();

    const enforceRateLimit =
      !process.env.VITEST || req.headers.get('x-test-rate-limit') === '1';
    const rateKey = buildLoginRateLimitKey(req, normalizedEmail);

    if (enforceRateLimit) {
      const decision = checkLoginRateLimit(rateKey);
      if (!decision.allowed) {
        return NextResponse.json(
          {
            error: 'Too many failed login attempts. Please wait and try again.',
            code: 'RATE_LIMITED',
          },
          {
            status: 429,
            headers: { 'Retry-After': String(decision.retryAfterSeconds) },
          }
        );
      }
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    const hashToCompare =
      user && user.isActive && isValidRole(user.role)
        ? user.passwordHash
        : DUMMY_PASSWORD_HASH;
    const passwordValid = await bcrypt.compare(password, hashToCompare);

    if (!user || !user.isActive || !isValidRole(user.role) || !passwordValid) {
      if (enforceRateLimit) {
        recordLoginFailure(rateKey);
      }
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    clearLoginFailures(rateKey);

    const token = await signSessionToken({ userId: user.id, role: user.role });

    await writeAuditLog({
      actorId: user.id,
      action: 'USER_LOGIN',
      entityType: 'User',
      entityId: user.id,
      metadata: { role: user.role },
    });

    const res = NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isActive: user.isActive,
      },
    });
    setSessionCookie(res, token);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
