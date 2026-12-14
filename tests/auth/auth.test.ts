import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { z } from 'zod';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { seedDatabase, DEMO_PASSWORD } from '../fixtures/seedTestDatabase';
import { POST as loginPOST } from '@/app/api/auth/login/route';
import { POST as logoutPOST } from '@/app/api/auth/logout/route';
import { GET as meGET } from '@/app/api/auth/me/route';
import {
  AuthError,
  DomainError,
  requireSession,
  requireRole,
  handleApiError,
} from '@/lib/auth/guards';
import { SESSION_COOKIE_NAME, signSessionToken, verifySessionToken } from '@/lib/auth/session';
import { middleware } from '@/middleware';

describe('Auth & RBAC guards', () => {
  const createdAuditLogIds: string[] = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
  });

  afterAll(async () => {
    if (createdAuditLogIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { id: { in: createdAuditLogIds } },
      });
    }
  });

  it('logs in with valid credentials, sets HttpOnly SameSite=Lax cookie, and writes audit log', async () => {
    const req = new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@edupulse.local', password: DEMO_PASSWORD }),
    });
    const res = await loginPOST(req);
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie.toLowerCase()).toContain('samesite=lax');

    const log = await prisma.auditLog.findFirst({
      where: { action: 'USER_LOGIN' },
      orderBy: { createdAt: 'desc' },
    });
    expect(log).not.toBeNull();
    if (log) {
      createdAuditLogIds.push(log.id);
    }
  });

  it('rejects wrong password with 401 and returns sanitized profile on /api/auth/me', async () => {
    const badReq = new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@edupulse.local', password: 'wrong' }),
    });
    expect((await loginPOST(badReq)).status).toBe(401);

    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@edupulse.local' } });
    const token = await signSessionToken({ userId: admin.id, role: 'ADMIN' });
    const meReq = new Request('http://localhost/api/auth/me', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });
    const meRes = await meGET(meReq);
    expect(meRes.status).toBe(200);
    const body = await meRes.json();
    expect(body.user.email).toBe('admin@edupulse.local');
    expect(body.user.passwordHash).toBeUndefined();
  });

  it('[Review Focus #1] rejects a valid JWT cookie if the user was subsequently deactivated', async () => {
    const student = await prisma.user.findUniqueOrThrow({ where: { email: 'student12@edupulse.local' } });
    const token = await signSessionToken({ userId: student.id, role: 'STUDENT' });
    await prisma.user.update({ where: { id: student.id }, data: { isActive: false } });
    try {
      const req = new Request('http://localhost/api/auth/me', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      });
      await expect(requireSession(req)).rejects.toMatchObject({ status: 401 });

      const loginReq = new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'student12@edupulse.local', password: DEMO_PASSWORD }),
      });
      expect((await loginPOST(loginReq)).status).toBe(401);
    } finally {
      await prisma.user.update({ where: { id: student.id }, data: { isActive: true } });
    }
  });

  it('rejects a stale-role JWT cookie with 401 when the user DB role changed', async () => {
    const student = await prisma.user.findUniqueOrThrow({ where: { email: 'student12@edupulse.local' } });
    const staleToken = await signSessionToken({ userId: student.id, role: 'STUDENT' });
    await prisma.user.update({ where: { id: student.id }, data: { role: 'TEACHER' } });
    try {
      const req = new Request('http://localhost/api/auth/me', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${staleToken}` },
      });
      await expect(requireSession(req)).rejects.toMatchObject({
        status: 401,
        code: 'SESSION_STALE',
      });
      expect((await meGET(req)).status).toBe(401);
    } finally {
      await prisma.user.update({ where: { id: student.id }, data: { role: 'STUDENT' } });
    }
  });

  it('requires JWT_SECRET in production when VITEST is not set', async () => {
    const env = process.env as Record<string, string | undefined>;
    const prevNodeEnv = env.NODE_ENV;
    const prevVitest = env.VITEST;
    const prevSecret = env.JWT_SECRET;
    try {
      env.NODE_ENV = 'production';
      delete env.VITEST;
      delete env.JWT_SECRET;

      await expect(signSessionToken({ userId: 'u-1', role: 'STUDENT' })).rejects.toThrow(
        /JWT_SECRET/
      );
      await expect(verifySessionToken('some.jwt.token')).rejects.toThrow(/JWT_SECRET/);
    } finally {
      if (prevNodeEnv === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = prevNodeEnv;
      if (prevVitest === undefined) delete env.VITEST;
      else env.VITEST = prevVitest;
      if (prevSecret === undefined) delete env.JWT_SECRET;
      else env.JWT_SECRET = prevSecret;
    }
  });

  it('returns 403 when role does not match requireRole', async () => {
    const teacher = await prisma.user.findUniqueOrThrow({ where: { email: 'mr.moyo@edupulse.local' } });
    const token = await signSessionToken({ userId: teacher.id, role: 'TEACHER' });
    const req = new Request('http://localhost/api/admin/overview', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });
    await expect(requireRole(['ADMIN'], req)).rejects.toMatchObject({ status: 403 });
  });

  it('rejects missing or invalid session tokens with 401 and clears cookie on logout', async () => {
    const unauthReq = new Request('http://localhost/api/auth/me');
    await expect(requireSession(unauthReq)).rejects.toMatchObject({ status: 401 });
    expect((await meGET(unauthReq)).status).toBe(401);

    expect(await verifySessionToken('not.a.valid.token')).toBeNull();

    const logoutRes = await logoutPOST();
    expect(logoutRes.status).toBe(200);
    const setCookie = logoutRes.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie.toLowerCase()).toContain('max-age=0');
  });

  it('maps AuthError, DomainError, ZodError, duck-typed status errors, and Prisma errors in handleApiError', async () => {
    const authRes = handleApiError(new AuthError(403, 'FORBIDDEN', 'Role not allowed'));
    expect(authRes.status).toBe(403);
    expect(await authRes.json()).toEqual({ error: 'Role not allowed', code: 'FORBIDDEN' });

    const domainRes = handleApiError(new DomainError(409, 'TERM_READ_ONLY', 'Past term is read-only'));
    expect(domainRes.status).toBe(409);
    expect(await domainRes.json()).toEqual({ error: 'Past term is read-only', code: 'TERM_READ_ONLY' });

    const parsed = z.object({ email: z.string().email() }).safeParse({ email: 'bad' });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const zodRes = handleApiError(parsed.error);
      expect(zodRes.status).toBe(400);
      const zodBody = await zodRes.json();
      expect(zodBody.code).toBe('VALIDATION_ERROR');
    }

    const aiErrRes = handleApiError({
      status: 503,
      code: 'AI_NOT_CONFIGURED',
      message: 'Missing API key',
    });
    expect(aiErrRes.status).toBe(503);
    expect(await aiErrRes.json()).toEqual({ error: 'Missing API key', code: 'AI_NOT_CONFIGURED' });

    const p2002Res = handleApiError({ code: 'P2002', message: 'Unique constraint failed' });
    expect(p2002Res.status).toBe(409);
    expect(await p2002Res.json()).toMatchObject({ code: 'CONFLICT' });

    const p2025Res = handleApiError({ code: 'P2025', message: 'Record not found' });
    expect(p2025Res.status).toBe(404);
    expect(await p2025Res.json()).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('enforces portal redirects in middleware for unauthenticated and mismatched-role requests', async () => {
    const unauthReq = new NextRequest('http://localhost/admin/users');
    const unauthRes = await middleware(unauthReq);
    expect(unauthRes.status).toBe(307);
    expect(new URL(unauthRes.headers.get('location')!).pathname).toBe('/login');

    const studentToken = await signSessionToken({ userId: 'stu-1', role: 'STUDENT' });
    const wrongRoleReq = new NextRequest('http://localhost/teacher/courses', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
    });
    const wrongRoleRes = await middleware(wrongRoleReq);
    expect(wrongRoleRes.status).toBe(307);
    expect(new URL(wrongRoleRes.headers.get('location')!).pathname).toBe('/student');

    const teacherToken = await signSessionToken({ userId: 'tch-1', role: 'TEACHER' });
    const okReq = new NextRequest('http://localhost/teacher/courses', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${teacherToken}` },
    });
    const okRes = await middleware(okReq);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('location')).toBeNull();
  });
});
