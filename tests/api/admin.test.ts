import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import { signSessionToken, SESSION_COOKIE_NAME, Role } from '@/lib/auth/session';
import * as aiProviderModule from '@/lib/ai/provider';
import { AIProviderError } from '@/lib/ai/errors';
import { GET as overviewGET } from '@/app/api/admin/overview/route';
import { GET as usersGET, POST as usersPOST } from '@/app/api/admin/users/route';
import { PATCH as userPATCH } from '@/app/api/admin/users/[userId]/route';
import { GET as termsGET, POST as termsPOST } from '@/app/api/admin/terms/route';
import { POST as activateTermPOST } from '@/app/api/admin/terms/[termId]/activate/route';
import { GET as coursesGET, POST as coursesPOST } from '@/app/api/admin/courses/route';
import { PATCH as coursePATCH } from '@/app/api/admin/courses/[courseId]/route';
import { POST as enrollPOST } from '@/app/api/admin/enrollments/route';
import { DELETE as enrollDELETE } from '@/app/api/admin/enrollments/[enrollmentId]/route';
import { GET as auditLogsGET } from '@/app/api/admin/audit-logs/route';
import {
  GET as schoolSummaryGET,
  POST as schoolSummaryPOST,
} from '@/app/api/admin/insights/school-summary/route';

async function authCookie(email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: u.id, role: u.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Admin API', () => {
  let testStartTime: Date;
  const createdUserIds: string[] = [];
  const createdCourseIds: string[] = [];
  const createdTermIds: string[] = [];
  const createdInsightIds: string[] = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    // Clean up temporary records created during this test suite so seeded state remains clean
    if (createdInsightIds.length > 0) {
      await prisma.aIInsight.deleteMany({
        where: { id: { in: createdInsightIds } },
      });
    }
    if (createdCourseIds.length > 0) {
      await prisma.enrollment.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.course.deleteMany({
        where: { id: { in: createdCourseIds } },
      });
    }
    if (createdTermIds.length > 0) {
      await prisma.term.deleteMany({
        where: { id: { in: createdTermIds } },
      });
    }
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  });

  it('rejects unauthenticated (401), TEACHER (403), and STUDENT (403), and returns active-term KPIs for ADMIN', async () => {
    const unauthReq = new Request('http://localhost/api/admin/overview');
    expect((await overviewGET(unauthReq)).status).toBe(401);

    const tReq = new Request('http://localhost/api/admin/overview', {
      headers: { cookie: await authCookie('mr.moyo@edupulse.local') },
    });
    expect((await overviewGET(tReq)).status).toBe(403);

    const sReq = new Request('http://localhost/api/admin/overview', {
      headers: { cookie: await authCookie('student1@edupulse.local') },
    });
    expect((await overviewGET(sReq)).status).toBe(403);

    const aReq = new Request('http://localhost/api/admin/overview', {
      headers: { cookie: await authCookie('admin@edupulse.local') },
    });
    const res = await overviewGET(aReq);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.kpis.activeCourseCount).toBe(12);
    expect(data.activeTerm).toMatchObject({ name: 'Term 3 2026', isActive: true });
    expect(data.userCounts.byRole.STUDENT).toBeGreaterThanOrEqual(16);
    expect(data.userCounts.byRole.TEACHER).toBeGreaterThanOrEqual(4);
  });

  it('lists sanitized users, creates a user with audit log, and blocks self-deactivation with 400', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@edupulse.local' } });

    const listRes = await usersGET(
      new Request('http://localhost/api/admin/users', { headers: { cookie: adminCookie } })
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.users.length).toBeGreaterThanOrEqual(21);
    expect(listBody.users[0].passwordHash).toBeUndefined();

    const uniqueEmail = `temp.teacher.${Date.now()}@edupulse.local`;
    const createRes = await usersPOST(
      new Request('http://localhost/api/admin/users', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          email: uniqueEmail,
          name: 'Dr. Temp Teacher',
          role: 'TEACHER',
          password: 'TempPassword123!',
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.user.email).toBe(uniqueEmail);
    expect(created.user.passwordHash).toBeUndefined();
    createdUserIds.push(created.user.id);

    const createdLog = await prisma.auditLog.findFirst({
      where: { action: 'USER_CREATED', entityId: created.user.id },
    });
    expect(createdLog).not.toBeNull();

    // Admin cannot deactivate their own account
    const selfRes = await userPATCH(
      new Request(`http://localhost/api/admin/users/${admin.id}`, {
        method: 'PATCH',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ userId: admin.id }) }
    );
    expect(selfRes.status).toBe(400);
  });

  it('[Review Focus #4] blocks deactivating a teacher who owns active-term courses with 409', async () => {
    const teacher = await prisma.user.findUniqueOrThrow({
      where: { email: 'mr.moyo@edupulse.local' },
    });
    const req = new Request(`http://localhost/api/admin/users/${teacher.id}`, {
      method: 'PATCH',
      headers: {
        cookie: await authCookie('admin@edupulse.local'),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ isActive: false }),
    });
    const res = await userPATCH(req, { params: Promise.resolve({ userId: teacher.id }) });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('TEACHER_HAS_ACTIVE_COURSES');
  });

  it('[Review Focus #5] soft-drops enrollment preserving submissions and reactivates on re-enroll', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const enrollment = await prisma.enrollment.findFirstOrThrow({
      where: { status: 'ACTIVE' },
    });
    const submissionsBefore = await prisma.submission.count({
      where: {
        studentId: enrollment.studentId,
        assignment: { courseId: enrollment.courseId },
      },
    });

    const delRes = await enrollDELETE(
      new Request(`http://localhost/api/admin/enrollments/${enrollment.id}`, {
        method: 'DELETE',
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ enrollmentId: enrollment.id }) }
    );
    expect(delRes.status).toBe(200);
    const dropped = await prisma.enrollment.findUniqueOrThrow({
      where: { id: enrollment.id },
    });
    expect(dropped.status).toBe('DROPPED');
    expect(dropped.droppedAt).not.toBeNull();

    const submissionsAfterDrop = await prisma.submission.count({
      where: {
        studentId: enrollment.studentId,
        assignment: { courseId: enrollment.courseId },
      },
    });
    expect(submissionsAfterDrop).toBe(submissionsBefore);

    const reEnrollRes = await enrollPOST(
      new Request('http://localhost/api/admin/enrollments', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          courseId: enrollment.courseId,
          studentId: enrollment.studentId,
        }),
      })
    );
    expect(reEnrollRes.status).toBe(200);
    const active = await prisma.enrollment.findUniqueOrThrow({
      where: { id: enrollment.id },
    });
    expect(active.status).toBe('ACTIVE');
    expect(active.droppedAt).toBeNull();
  });

  it('activates a term transactionally keeping exactly one active term', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const orig = await prisma.term.findFirstOrThrow({ where: { isActive: true } });

    const createTermRes = await termsPOST(
      new Request('http://localhost/api/admin/terms', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Winter 2027',
          startDate: '2027-01-10T00:00:00.000Z',
          endDate: '2027-05-10T00:00:00.000Z',
        }),
      })
    );
    expect(createTermRes.status).toBe(201);
    const { term: next } = await createTermRes.json();
    createdTermIds.push(next.id);

    const termsListRes = await termsGET(
      new Request('http://localhost/api/admin/terms', { headers: { cookie: adminCookie } })
    );
    expect(termsListRes.status).toBe(200);

    try {
      const res = await activateTermPOST(
        new Request(`http://localhost/api/admin/terms/${next.id}/activate`, {
          method: 'POST',
          headers: { cookie: adminCookie },
        }),
        { params: Promise.resolve({ termId: next.id }) }
      );
      expect(res.status).toBe(200);
      expect(await prisma.term.count({ where: { isActive: true } })).toBe(1);
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      expect(activeTerm.id).toBe(next.id);
    } finally {
      await activateTermPOST(
        new Request(`http://localhost/api/admin/terms/${orig.id}/activate`, {
          method: 'POST',
          headers: { cookie: adminCookie },
        }),
        { params: Promise.resolve({ termId: orig.id }) }
      );
      await prisma.term.deleteMany({ where: { id: next.id } });
    }
  });

  it('creates multiple terms in the same academicYear with distinct termNumber and rejects duplicate (academicYear, termNumber) with 409 DUPLICATE_TERM', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');

    const term1Res = await termsPOST(
      new Request('http://localhost/api/admin/terms', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Term 1 2027',
          academicYear: 2027,
          termNumber: 1,
          startDate: '2027-01-12T00:00:00.000Z',
          endDate: '2027-04-02T00:00:00.000Z',
        }),
      })
    );
    expect(term1Res.status).toBe(201);
    const { term: term1 } = await term1Res.json();
    createdTermIds.push(term1.id);
    expect(term1.academicYear).toBe(2027);
    expect(term1.termNumber).toBe(1);

    const term2Res = await termsPOST(
      new Request('http://localhost/api/admin/terms', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Term 2 2027',
          academicYear: 2027,
          termNumber: 2,
          startDate: '2027-05-04T00:00:00.000Z',
          endDate: '2027-08-06T00:00:00.000Z',
        }),
      })
    );
    expect(term2Res.status).toBe(201);
    const { term: term2 } = await term2Res.json();
    createdTermIds.push(term2.id);
    expect(term2.academicYear).toBe(2027);
    expect(term2.termNumber).toBe(2);

    const dupRes = await termsPOST(
      new Request('http://localhost/api/admin/terms', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Term 1 2027 Duplicate',
          academicYear: 2027,
          termNumber: 1,
          startDate: '2027-01-15T00:00:00.000Z',
          endDate: '2027-04-05T00:00:00.000Z',
        }),
      })
    );
    expect(dupRes.status).toBe(409);
    expect((await dupRes.json()).code).toBe('DUPLICATE_TERM');
  });

  it('creates and updates courses validating teacher role and exposes audit logs', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const teacher = await prisma.user.findUniqueOrThrow({ where: { email: 'mr.moyo@edupulse.local' } });
    const ncube = await prisma.user.findUniqueOrThrow({ where: { email: 'mrs.ncube@edupulse.local' } });
    const student = await prisma.user.findUniqueOrThrow({ where: { email: 'student1@edupulse.local' } });

    // Reject assigning a STUDENT as course teacher
    const badCourseRes = await coursesPOST(
      new Request('http://localhost/api/admin/courses', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          code: 'BAD-100',
          title: 'Invalid Subject',
          department: 'Sciences',
          termId: activeTerm.id,
          teacherId: student.id,
        }),
      })
    );
    expect(badCourseRes.status).toBe(400);

    const createRes = await coursesPOST(
      new Request('http://localhost/api/admin/courses', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          code: 'F4A-HIST',
          title: 'O-Level History',
          department: 'Arts & Humanities',
          description: 'Zimbabwean and regional history.',
          termId: activeTerm.id,
          teacherId: teacher.id,
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const { course } = await createRes.json();
    createdCourseIds.push(course.id);

    const patchRes = await coursePATCH(
      new Request(`http://localhost/api/admin/courses/${course.id}`, {
        method: 'PATCH',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ teacherId: ncube.id, title: 'O-Level History II' }),
      }),
      { params: Promise.resolve({ courseId: course.id }) }
    );
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.course.title).toBe('O-Level History II');
    expect(patched.course.teacherId).toBe(ncube.id);

    // Metadata-only edit succeeds when keeping an inactive current teacher, while reassigning to an inactive teacher fails
    await prisma.user.update({ where: { id: ncube.id }, data: { isActive: false } });
    try {
      const metadataOnlyRes = await coursePATCH(
        new Request(`http://localhost/api/admin/courses/${course.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ teacherId: ncube.id, title: 'O-Level History III' }),
        }),
        { params: Promise.resolve({ courseId: course.id }) }
      );
      expect(metadataOnlyRes.status).toBe(200);
      expect((await metadataOnlyRes.json()).course.title).toBe('O-Level History III');

      const reassignToInactiveRes = await coursePATCH(
        new Request(`http://localhost/api/admin/courses/${course.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ teacherId: teacher.id }),
        }),
        { params: Promise.resolve({ courseId: course.id }) }
      );
      expect(reassignToInactiveRes.status).toBe(200);

      const failInactiveReassign = await coursePATCH(
        new Request(`http://localhost/api/admin/courses/${course.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ teacherId: ncube.id }),
        }),
        { params: Promise.resolve({ courseId: course.id }) }
      );
      expect(failInactiveReassign.status).toBe(400);
    } finally {
      await prisma.user.update({ where: { id: ncube.id }, data: { isActive: true } });
    }

    const listCoursesRes = await coursesGET(
      new Request('http://localhost/api/admin/courses', { headers: { cookie: adminCookie } })
    );
    expect(listCoursesRes.status).toBe(200);
    const coursesBody = await listCoursesRes.json();
    expect(coursesBody.courses.length).toBeGreaterThanOrEqual(13);

    const logsRes = await auditLogsGET(
      new Request('http://localhost/api/admin/audit-logs?action=COURSE_CREATED&limit=10', {
        headers: { cookie: adminCookie },
      })
    );
    expect(logsRes.status).toBe(200);
    const logsBody = await logsRes.json();
    expect(logsBody.logs.some((l: { entityId: string; actor: { email: string } }) => l.entityId === course.id && l.actor.email === 'admin@edupulse.local')).toBe(true);
  });

  it('returns 503 AI_NOT_CONFIGURED when unconfigured, preserves existing insight on 503/502, and saves aggregated-only AIInsight on success', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const prevEnv = {
      AI_PROVIDER: process.env.AI_PROVIDER,
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    };

    try {
      delete process.env.AI_PROVIDER;
      delete process.env.GEMINI_API_KEY;
      delete process.env.OPENAI_API_KEY;

      const unconfRes = await schoolSummaryPOST(
        new Request('http://localhost/api/admin/insights/school-summary', {
          method: 'POST',
          headers: { cookie: adminCookie },
        })
      );
      expect(unconfRes.status).toBe(503);
      expect((await unconfRes.json()).code).toBe('AI_NOT_CONFIGURED');
    } finally {
      if (prevEnv.AI_PROVIDER !== undefined) process.env.AI_PROVIDER = prevEnv.AI_PROVIDER;
      else delete process.env.AI_PROVIDER;
      if (prevEnv.GEMINI_API_KEY !== undefined) process.env.GEMINI_API_KEY = prevEnv.GEMINI_API_KEY;
      else delete process.env.GEMINI_API_KEY;
      if (prevEnv.OPENAI_API_KEY !== undefined) process.env.OPENAI_API_KEY = prevEnv.OPENAI_API_KEY;
      else delete process.env.OPENAI_API_KEY;
    }

    // Fetch a real submission.content from DB to verify it is NEVER passed into the AI prompt
    const sampleSubmission = await prisma.submission.findFirstOrThrow({
      where: { content: { not: '' } },
      select: { content: true },
    });

    const generateStructuredJSON = vi.fn().mockResolvedValue({
      executiveSummary: 'Term 3 2026 shows steady Primary Core and Sciences performance with targeted support needed.',
      highlights: ['G6E-MATH maintains strong mastery for top scholars in Grade 6 East.'],
      risksAndPriorities: ['Provide early outreach for scholars with missing past-due assignments.'],
      departmentNotes: [
        { department: 'Primary Core', observation: 'Strong Grade 6 engagement; monitor two at-risk pupils.' },
        { department: 'Sciences', observation: 'Healthy attendance and laboratory work.' },
      ],
    });

    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON,
      generateChatResponse: vi.fn(),
    });

    const okRes = await schoolSummaryPOST(
      new Request('http://localhost/api/admin/insights/school-summary', {
        method: 'POST',
        headers: { cookie: adminCookie },
      })
    );
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    createdInsightIds.push(okBody.insight.id);
    expect(okBody.insight.scope).toBe('SCHOOL');
    expect(okBody.insight.type).toBe('SCHOOL_SUMMARY');
    expect(okBody.insight.payload.executiveSummary).toContain('Term 3 2026');

    expect(generateStructuredJSON).toHaveBeenCalledTimes(1);
    const promptArg = generateStructuredJSON.mock.calls[0][0];
    expect(promptArg.userPrompt).not.toContain(sampleSubmission.content);
    expect(promptArg.userPrompt).toContain('activeCourseCount');
    expect(promptArg.userPrompt).toContain('departments');

    const aiAudit = await prisma.auditLog.findFirst({
      where: { action: 'AI_INSIGHT_GENERATED', entityId: okBody.insight.id },
    });
    expect(aiAudit).not.toBeNull();

    // Verify GET returns the cached insight
    const getRes = await schoolSummaryGET(
      new Request('http://localhost/api/admin/insights/school-summary', {
        headers: { cookie: adminCookie },
      })
    );
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    expect(getBody.insight.id).toBe(okBody.insight.id);

    // Verify a failing 502 provider error does not overwrite or remove the existing cached AIInsight
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: vi.fn().mockRejectedValue(new AIProviderError('Upstream timeout')),
      generateChatResponse: vi.fn(),
    });
    const failRes = await schoolSummaryPOST(
      new Request('http://localhost/api/admin/insights/school-summary', {
        method: 'POST',
        headers: { cookie: adminCookie },
      })
    );
    expect(failRes.status).toBe(502);

    const getAfterFail = await schoolSummaryGET(
      new Request('http://localhost/api/admin/insights/school-summary', {
        headers: { cookie: adminCookie },
      })
    );
    expect((await getAfterFail.json()).insight.id).toBe(okBody.insight.id);
  });
});
