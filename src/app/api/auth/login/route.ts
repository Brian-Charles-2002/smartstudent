import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { writeAuditLog } from '@/lib/audit';
import { AuthError, DomainError, handleApiError } from '@/lib/auth/guards';
import { isValidRole, setSessionCookie, signSessionToken } from '@/lib/auth/session';
import { prisma } from '@/lib/db';

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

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

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user || !user.isActive || !isValidRole(user.role)) {
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) {
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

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
