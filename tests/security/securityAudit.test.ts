import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import { GET as adminAuditLogsGET } from '@/app/api/admin/audit-logs/route';
import { GET as adminFeesInvoicesGET } from '@/app/api/admin/fees/invoices/route';
import { GET as adminOverviewGET } from '@/app/api/admin/overview/route';
import { GET as adminRecordsExportGET } from '@/app/api/admin/records/export/route';
import { GET as adminUsersGET } from '@/app/api/admin/users/route';
import { PATCH as adminUserPATCH } from '@/app/api/admin/users/[userId]/route';
import { POST as loginPOST } from '@/app/api/auth/login/route';
import { GET as authMeGET } from '@/app/api/auth/me/route';
import { POST as studentSubmitPOST } from '@/app/api/student/assignments/[assignmentId]/submit/route';
import { GET as studentCourseGET } from '@/app/api/student/courses/[courseId]/route';
import { GET as studentDashboardGET } from '@/app/api/student/dashboard/route';
import { GET as studentFeesGET } from '@/app/api/student/fees/route';
import { POST as studentRequestsPOST } from '@/app/api/student/requests/route';
import {
  GET as teacherMarksheetGET,
  PUT as teacherMarksheetPUT,
} from '@/app/api/teacher/courses/[courseId]/marksheet/route';
import { GET as teacherHomeroomGET } from '@/app/api/teacher/homeroom/[classId]/route';
import { GET as teacherTodayGET } from '@/app/api/teacher/today/route';
import { parseChatBlocks, parseInlineSpans } from '@/lib/admin/chatFormatting';
import { escapeCsvCell, serializeCsvRows } from '@/lib/admin/csv';
import { SESSION_COOKIE_NAME, signSessionToken, type Role } from '@/lib/auth/session';
import { prisma } from '@/lib/db';

async function authCookieFor(email: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: user.id, role: user.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

function makeFakeNoneAlgJwt(payload: Record<string, unknown>): string {
  const b64url = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(payload)}.`;
}

describe('EduPulse Security Verification Suite', () => {
  let testStartTime: Date;
  const createdRequestIds: string[] = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
  });

  afterAll(async () => {
    if (createdRequestIds.length > 0) {
      await prisma.approvalRequest.deleteMany({
        where: { id: { in: createdRequestIds } },
      });
    }
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });
  });

  describe('1. SQL Injection Resistance (Parameterized Queries & Validation)', () => {
    it('blocks SQL injection payloads in POST /api/auth/login without issuing a session cookie', async () => {
      const sqliPayloads = [
        { email: "' OR '1'='1", password: "' OR '1'='1" },
        { email: "admin@edupulse.local' --", password: 'anything' },
        { email: 'admin@edupulse.local', password: "' OR 1=1 --" },
        { email: "x@y.local' UNION SELECT id,email FROM User --", password: '123' },
      ];

      for (const body of sqliPayloads) {
        const res = await loginPOST(
          new Request('http://localhost/api/auth/login', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
        );
        expect([400, 401]).toContain(res.status);
        expect(res.headers.get('set-cookie')).toBeNull();
      }
    });

    it('treats SQL injection strings in search/filter/route params as literal data without DB mutation', async () => {
      const adminCookie = await authCookieFor('admin@edupulse.local');
      const studentCookie = await authCookieFor('student1@edupulse.local');
      const userCountBefore = await prisma.user.count();

      const usersRes = await adminUsersGET(
        new Request(
          `http://localhost/api/admin/users?search=${encodeURIComponent("' OR 1=1; DROP TABLE User; --")}`,
          { headers: { cookie: adminCookie } }
        )
      );
      expect(usersRes.status).toBe(200);
      expect((await usersRes.json()).users).toEqual([]);

      const auditRes = await adminAuditLogsGET(
        new Request(
          `http://localhost/api/admin/audit-logs?action=${encodeURIComponent("USER_LOGIN' OR '1'='1")}`,
          { headers: { cookie: adminCookie } }
        )
      );
      expect(auditRes.status).toBe(200);
      expect((await auditRes.json()).logs).toEqual([]);

      const sqliId = "invalid' OR '1'='1";
      const courseRes = await studentCourseGET(
        new Request(`http://localhost/api/student/courses/${encodeURIComponent(sqliId)}`, {
          headers: { cookie: studentCookie },
        }),
        { params: Promise.resolve({ courseId: sqliId }) }
      );
      expect(courseRes.status).toBe(404);

      const submitRes = await studentSubmitPOST(
        new Request(`http://localhost/api/student/assignments/${encodeURIComponent(sqliId)}/submit`, {
          method: 'POST',
          headers: { cookie: studentCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ content: "'; DROP TABLE Submission; --" }),
        }),
        { params: Promise.resolve({ assignmentId: sqliId }) }
      );
      expect(submitRes.status).toBe(404);

      expect(await prisma.user.count()).toBe(userCountBefore);
    });
  });

  describe('2. Authentication, JWT Integrity & Cookie Flags', () => {
    it('rejects unauthenticated access across Admin, Teacher, and Student APIs with 401', async () => {
      const endpoints = [
        adminOverviewGET(new Request('http://localhost/api/admin/overview')),
        adminUsersGET(new Request('http://localhost/api/admin/users')),
        teacherTodayGET(new Request('http://localhost/api/teacher/today')),
        studentDashboardGET(new Request('http://localhost/api/student/dashboard')),
        studentFeesGET(new Request('http://localhost/api/student/fees')),
        authMeGET(new Request('http://localhost/api/auth/me')),
      ];
      const responses = await Promise.all(endpoints);
      for (const res of responses) {
        expect(res.status).toBe(401);
      }
    });

    it('rejects alg:none tokens, role-tampered JWT payloads, and wrong-secret tokens with 401', async () => {
      const student1 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student1@edupulse.local' },
      });

      // 1. alg: none unsigned JWT claiming ADMIN
      const noneJwt = makeFakeNoneAlgJwt({ userId: student1.id, role: 'ADMIN' });
      const noneRes = await adminUsersGET(
        new Request('http://localhost/api/admin/users', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${noneJwt}` },
        })
      );
      expect(noneRes.status).toBe(401);

      // 2. Tampered signature / escalated role claim
      const validStudentToken = await signSessionToken({
        userId: student1.id,
        role: 'STUDENT',
      });
      const parts = validStudentToken.split('.');
      const tamperedPayload = Buffer.from(
        JSON.stringify({ userId: student1.id, role: 'ADMIN' })
      ).toString('base64url');
      const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
      const tamperedRes = await adminUsersGET(
        new Request('http://localhost/api/admin/users', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${tamperedToken}` },
        })
      );
      expect(tamperedRes.status).toBe(401);

      // 3. Valid JWT signed with attacker's wrong secret
      const wrongSecretToken = await new SignJWT({ userId: student1.id, role: 'ADMIN' })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(new TextEncoder().encode('attacker-controlled-secret'));
      const wrongSecretRes = await adminUsersGET(
        new Request('http://localhost/api/admin/users', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${wrongSecretToken}` },
        })
      );
      expect(wrongSecretRes.status).toBe(401);
    });

    it('immediately invalidates active sessions when a user is deactivated (isActive=false)', async () => {
      const tempStudent = await prisma.user.findUniqueOrThrow({
        where: { email: 'student3@edupulse.local' },
      });
      const cookie = await authCookieFor(tempStudent.email);

      await prisma.user.update({
        where: { id: tempStudent.id },
        data: { isActive: false },
      });
      try {
        const res = await studentDashboardGET(
          new Request('http://localhost/api/student/dashboard', {
            headers: { cookie },
          })
        );
        expect(res.status).toBe(401);
      } finally {
        await prisma.user.update({
          where: { id: tempStudent.id },
          data: { isActive: true },
        });
      }
    });

    it('sets HttpOnly and SameSite=Lax on login session cookies', async () => {
      const res = await loginPOST(
        new Request('http://localhost/api/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            email: 'admin@edupulse.local',
            password: 'DemoPass123!',
          }),
        })
      );
      expect(res.status).toBe(200);
      const setCookie = res.headers.get('set-cookie') ?? '';
      expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(setCookie.toLowerCase()).toContain('httponly');
      expect(setCookie.toLowerCase()).toContain('samesite=lax');
    });
  });

  describe('3. Broken Access Control (RBAC, Cross-Tenant IDOR & Sensitive Data)', () => {
    it('blocks Students and Teachers from Admin endpoints and Students from Teacher endpoints with 403', async () => {
      const studentCookie = await authCookieFor('student1@edupulse.local');
      const teacherCookie = await authCookieFor('mr.moyo@edupulse.local');

      const adminEndpointsWithStudent = [
        adminUsersGET(new Request('http://localhost/api/admin/users', { headers: { cookie: studentCookie } })),
        adminFeesInvoicesGET(new Request('http://localhost/api/admin/fees/invoices', { headers: { cookie: studentCookie } })),
        adminRecordsExportGET(new Request('http://localhost/api/admin/records/export?type=fees', { headers: { cookie: studentCookie } })),
        adminAuditLogsGET(new Request('http://localhost/api/admin/audit-logs', { headers: { cookie: studentCookie } })),
      ];
      for (const res of await Promise.all(adminEndpointsWithStudent)) {
        expect(res.status).toBe(403);
      }

      const adminEndpointsWithTeacher = [
        adminUsersGET(new Request('http://localhost/api/admin/users', { headers: { cookie: teacherCookie } })),
        adminAuditLogsGET(new Request('http://localhost/api/admin/audit-logs', { headers: { cookie: teacherCookie } })),
      ];
      for (const res of await Promise.all(adminEndpointsWithTeacher)) {
        expect(res.status).toBe(403);
      }

      const teacherTodayWithStudent = await teacherTodayGET(
        new Request('http://localhost/api/teacher/today', { headers: { cookie: studentCookie } })
      );
      expect(teacherTodayWithStudent.status).toBe(403);
    });

    it('prevents cross-teacher course marksheet / homeroom IDOR and cross-student course access', async () => {
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const mrMoyo = await prisma.user.findUniqueOrThrow({ where: { email: 'mr.moyo@edupulse.local' } });
      const msDube = await prisma.user.findUniqueOrThrow({ where: { email: 'ms.dube@edupulse.local' } });
      const dubeCookie = await authCookieFor('ms.dube@edupulse.local');
      const student1 = await prisma.user.findUniqueOrThrow({ where: { email: 'student1@edupulse.local' } });
      const student1Cookie = await authCookieFor('student1@edupulse.local');

      const moyoCourse = await prisma.course.findFirstOrThrow({
        where: { teacherId: mrMoyo.id, termId: activeTerm.id },
      });
      const moyoClass = await prisma.schoolClass.findFirstOrThrow({
        where: { classTeacherId: mrMoyo.id, termId: activeTerm.id },
      });
      const otherStudentCourse = await prisma.course.findFirstOrThrow({
        where: {
          termId: activeTerm.id,
          enrollments: { none: { studentId: student1.id, status: 'ACTIVE' } },
        },
      });
      expect(msDube.id).not.toBe(mrMoyo.id);

      const idorMarksheetGet = await teacherMarksheetGET(
        new Request(`http://localhost/api/teacher/courses/${moyoCourse.id}/marksheet`, {
          headers: { cookie: dubeCookie },
        }),
        { params: Promise.resolve({ courseId: moyoCourse.id }) }
      );
      expect(idorMarksheetGet.status).toBe(403);

      const idorMarksheetPut = await teacherMarksheetPUT(
        new Request(`http://localhost/api/teacher/courses/${moyoCourse.id}/marksheet`, {
          method: 'PUT',
          headers: { cookie: dubeCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            entries: [{ assignmentId: 'x', studentId: student1.id, score: 10 }],
          }),
        }),
        { params: Promise.resolve({ courseId: moyoCourse.id }) }
      );
      expect(idorMarksheetPut.status).toBe(403);

      const idorHomeroomGet = await teacherHomeroomGET(
        new Request(`http://localhost/api/teacher/homeroom/${moyoClass.id}`, {
          headers: { cookie: dubeCookie },
        }),
        { params: Promise.resolve({ classId: moyoClass.id }) }
      );
      expect(idorHomeroomGet.status).toBe(403);

      const idorStudentCourse = await studentCourseGET(
        new Request(`http://localhost/api/student/courses/${otherStudentCourse.id}`, {
          headers: { cookie: student1Cookie },
        }),
        { params: Promise.resolve({ courseId: otherStudentCourse.id }) }
      );
      expect(idorStudentCourse.status).toBe(403);
    });

    it('never leaks passwordHash in JSON payloads across auth, admin, teacher, or student endpoints', async () => {
      const adminCookie = await authCookieFor('admin@edupulse.local');
      const teacherCookie = await authCookieFor('mr.moyo@edupulse.local');
      const studentCookie = await authCookieFor('student1@edupulse.local');

      const responses = await Promise.all([
        loginPOST(
          new Request('http://localhost/api/auth/login', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email: 'admin@edupulse.local', password: 'DemoPass123!' }),
          })
        ),
        authMeGET(new Request('http://localhost/api/auth/me', { headers: { cookie: adminCookie } })),
        adminUsersGET(new Request('http://localhost/api/admin/users', { headers: { cookie: adminCookie } })),
        teacherTodayGET(new Request('http://localhost/api/teacher/today', { headers: { cookie: teacherCookie } })),
        studentDashboardGET(new Request('http://localhost/api/student/dashboard', { headers: { cookie: studentCookie } })),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(200);
        const rawText = await res.text();
        expect(rawText).not.toContain('passwordHash');
        expect(rawText).not.toContain('$2b$');
        expect(rawText).not.toContain('$2a$');
      }
    });
  });

  describe('4. XSS, Link Injection & CSV Formula Injection Neutralization', () => {
    it('prevents javascript: or external URL link injection inside AI chat rich formatting', () => {
      const malicious = [
        'Click `javascript:alert(1)` or **javascript:alert(1)**',
        'Visit [evil](https://evil.example/phish) or <script>alert("xss")</script>',
        'Safe link: `/student/assignments` and `/admin/fees`',
      ].join('\n');

      const blocks = parseChatBlocks(malicious);
      const inline = parseInlineSpans(malicious);
      const extractLinks = (spans: typeof inline) =>
        spans.filter((s): s is Extract<typeof s, { href: string }> => 'href' in s);

      const inlineLinks = extractLinks(inline);
      const blockLinks = extractLinks(
        blocks.flatMap((b) =>
          b.type === 'bullet-list' || b.type === 'numbered-list'
            ? b.items.flatMap((i) => i.spans)
            : b.spans
        )
      );

      expect(inlineLinks.map((l) => l.href)).toEqual([
        '/student/assignments',
        '/admin/fees',
      ]);
      expect(blockLinks.map((l) => l.href)).toEqual([
        '/student/assignments',
        '/admin/fees',
      ]);
      for (const link of [...inlineLinks, ...blockLinks]) {
        expect(link.href).toMatch(/^\/(admin|teacher|student)(\/|$)/);
      }
    });

    it('neutralizes Excel/Calc CSV formula injection vectors (=, +, -, @, leading spaces)', () => {
      expect(escapeCsvCell('=CMD|" /C calc"!A0')).toMatch(/^"'=CMD/);
      expect(escapeCsvCell('+2+3')).toBe("'+2+3");
      expect(escapeCsvCell('-2+3')).toBe("'-2+3");
      expect(escapeCsvCell('@SUM(1+1)')).toBe("'@SUM(1+1)");
      expect(escapeCsvCell('   =HYPERLINK("http://evil.example")')).toMatch(/^"'   =HYPERLINK/);

      const csv = serializeCsvRows(
        ['Name', 'Formula'],
        [['=1+1', 'ok']]
      );
      expect(csv).toContain("'=1+1");
    });
  });

  describe('5. Mass Assignment & Admin Self-Lockout Protections', () => {
    it('ignores forged status/requesterId fields on student request creation (mass-assignment defense)', async () => {
      const student9 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student9@edupulse.local' },
      });
      const student9Cookie = await authCookieFor(student9.email);
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const placement = await prisma.classPlacement.findUniqueOrThrow({
        where: {
          studentId_termId: { studentId: student9.id, termId: activeTerm.id },
        },
        include: { schoolClass: true },
      });
      const otherSameLevelClass = await prisma.schoolClass.findFirst({
        where: {
          termId: activeTerm.id,
          level: placement.schoolClass.level,
          id: { not: placement.schoolClassId },
        },
      });

      if (otherSameLevelClass) {
        const res = await studentRequestsPOST(
          new Request('http://localhost/api/student/requests', {
            method: 'POST',
            headers: { cookie: student9Cookie, 'content-type': 'application/json' },
            body: JSON.stringify({
              type: 'STREAM_TRANSFER',
              targetClassId: otherSameLevelClass.id,
              reason: 'Testing mass assignment protection',
              status: 'APPROVED',
              requesterId: 'fake-admin-id',
            }),
          })
        );
        expect(res.status).toBe(201);
        const body = await res.json();
        createdRequestIds.push(body.request.id);
        expect(body.request.status).toBe('PENDING');
        expect(body.request.requesterId).toBe(student9.id);
      }
    });

    it('blocks admins from deactivating or demoting themselves', async () => {
      const admin = await prisma.user.findUniqueOrThrow({
        where: { email: 'admin@edupulse.local' },
      });
      const adminCookie = await authCookieFor(admin.email);

      const selfDeactivate = await adminUserPATCH(
        new Request(`http://localhost/api/admin/users/${admin.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ isActive: false }),
        }),
        { params: Promise.resolve({ userId: admin.id }) }
      );
      expect(selfDeactivate.status).toBe(400);

      const selfDemote = await adminUserPATCH(
        new Request(`http://localhost/api/admin/users/${admin.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ role: 'STUDENT' }),
        }),
        { params: Promise.resolve({ userId: admin.id }) }
      );
      expect(selfDemote.status).toBe(400);
    });
  });
});
