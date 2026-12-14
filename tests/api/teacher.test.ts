import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import { signSessionToken, SESSION_COOKIE_NAME, Role } from '@/lib/auth/session';
import * as aiProviderModule from '@/lib/ai/provider';
import { AIProviderError } from '@/lib/ai/errors';
import { GET as teacherCoursesGET } from '@/app/api/teacher/courses/route';
import { GET as teacherCourseDetailGET } from '@/app/api/teacher/courses/[courseId]/route';
import { POST as createAssignmentPOST } from '@/app/api/teacher/courses/[courseId]/assignments/route';
import { PUT as gradePUT } from '@/app/api/teacher/courses/[courseId]/submissions/[assignmentId]/[studentId]/grade/route';
import { PUT as attendancePUT } from '@/app/api/teacher/courses/[courseId]/attendance/route';
import {
  GET as earlyWarningGET,
  POST as earlyWarningPOST,
} from '@/app/api/teacher/courses/[courseId]/ai/early-warning/route';
import {
  GET as weakSpotsGET,
  POST as weakSpotsPOST,
} from '@/app/api/teacher/courses/[courseId]/ai/weak-spots/route';
import { POST as draftFeedbackPOST } from '@/app/api/teacher/courses/[courseId]/ai/draft-feedback/route';

async function authCookie(email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: u.id, role: u.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Teacher API', () => {
  let testStartTime: Date;
  const createdAssignmentIds: string[] = [];
  const createdInsightIds: string[] = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (createdInsightIds.length > 0) {
      await prisma.aIInsight.deleteMany({
        where: { id: { in: createdInsightIds } },
      });
    }
    if (createdAssignmentIds.length > 0) {
      await prisma.submission.deleteMany({
        where: { assignmentId: { in: createdAssignmentIds } },
      });
      await prisma.assignment.deleteMany({
        where: { id: { in: createdAssignmentIds } },
      });
    }
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });
  });

  it('lists owned active courses with KPIs and returns full course workspace detail', async () => {
    // Rejects unauthenticated (401) and STUDENT/ADMIN (403)
    const unauthRes = await teacherCoursesGET(new Request('http://localhost/api/teacher/courses'));
    expect(unauthRes.status).toBe(401);

    const studentRes = await teacherCoursesGET(
      new Request('http://localhost/api/teacher/courses', {
        headers: { cookie: await authCookie('student1@edupulse.local') },
      })
    );
    expect(studentRes.status).toBe(403);

    const moyoCookie = await authCookie('mr.moyo@edupulse.local');
    const listRes = await teacherCoursesGET(
      new Request('http://localhost/api/teacher/courses', {
        headers: { cookie: moyoCookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.activeTerm).toMatchObject({ name: 'Term 3 2026', isActive: true });
    expect(listBody.courses.length).toBe(3);
    const g6eMathSummary = listBody.courses.find((c: { code: string }) => c.code === 'G6E-MATH');
    expect(g6eMathSummary).toBeDefined();
    expect(g6eMathSummary.enrolledCount).toBe(4);
    expect(typeof g6eMathSummary.courseAverage).toBe('number');
    expect(typeof g6eMathSummary.attendanceRate).toBe('number');
    expect(typeof g6eMathSummary.ungradedSubmissionCount).toBe('number');
    expect(typeof g6eMathSummary.flaggedAtRiskCount).toBe('number');

    const detailRes = await teacherCourseDetailGET(
      new Request(`http://localhost/api/teacher/courses/${g6eMathSummary.id}`, {
        headers: { cookie: moyoCookie },
      }),
      { params: Promise.resolve({ courseId: g6eMathSummary.id }) }
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.course.code).toBe('G6E-MATH');
    expect(detail.roster.length).toBe(4);
    expect(detail.assignments.length).toBeGreaterThanOrEqual(4);
    expect(detail.attendance.dates.length).toBeGreaterThan(0);
    expect(detail.attendance.records.length).toBeGreaterThan(0);
    expect(detail.weakSpots.topics.length).toBeGreaterThan(0);

    // Non-owner teacher receives 403 on course detail; missing course receives 404
    const ncubeCookie = await authCookie('mrs.ncube@edupulse.local');
    const forbiddenDetail = await teacherCourseDetailGET(
      new Request(`http://localhost/api/teacher/courses/${g6eMathSummary.id}`, {
        headers: { cookie: ncubeCookie },
      }),
      { params: Promise.resolve({ courseId: g6eMathSummary.id }) }
    );
    expect(forbiddenDetail.status).toBe(403);

    const missingDetail = await teacherCourseDetailGET(
      new Request('http://localhost/api/teacher/courses/nonexistent-course-id', {
        headers: { cookie: moyoCookie },
      }),
      { params: Promise.resolve({ courseId: 'nonexistent-course-id' }) }
    );
    expect(missingDetail.status).toBe(404);
  });

  it('blocks ADMIN and non-owner TEACHER with 403 on assignment creation, and allows owner TEACHER with audit log', async () => {
    const g6eMath = await prisma.course.findFirstOrThrow({
      where: { code: 'G6E-MATH' },
      include: { teacher: true },
    });
    const otherTeacher = await prisma.user.findFirstOrThrow({
      where: { role: 'TEACHER', id: { not: g6eMath.teacherId } },
    });

    const payload = JSON.stringify({
      title: 'Quiz X',
      description: 'Desc',
      topic: 'Ratios',
      maxScore: 100,
      weight: 10,
      dueDate: '2026-12-10T23:59:00Z',
    });

    const adminRes = await createAssignmentPOST(
      new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/assignments`, {
        method: 'POST',
        headers: {
          cookie: await authCookie('admin@edupulse.local'),
          'content-type': 'application/json',
        },
        body: payload,
      }),
      { params: Promise.resolve({ courseId: g6eMath.id }) }
    );
    expect(adminRes.status).toBe(403);

    const otherRes = await createAssignmentPOST(
      new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/assignments`, {
        method: 'POST',
        headers: {
          cookie: await authCookie(otherTeacher.email),
          'content-type': 'application/json',
        },
        body: payload,
      }),
      { params: Promise.resolve({ courseId: g6eMath.id }) }
    );
    expect(otherRes.status).toBe(403);

    const ownerRes = await createAssignmentPOST(
      new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/assignments`, {
        method: 'POST',
        headers: {
          cookie: await authCookie(g6eMath.teacher.email),
          'content-type': 'application/json',
        },
        body: payload,
      }),
      { params: Promise.resolve({ courseId: g6eMath.id }) }
    );
    expect(ownerRes.status).toBe(201);
    const createdBody = await ownerRes.json();
    createdAssignmentIds.push(createdBody.assignment.id);
    expect(createdBody.assignment.title).toBe('Quiz X');
    expect(createdBody.assignment.createdById).toBe(g6eMath.teacherId);

    const log = await prisma.auditLog.findFirst({
      where: { action: 'ASSIGNMENT_CREATED', entityId: createdBody.assignment.id },
    });
    expect(log).not.toBeNull();
  });

  it('grades an unsubmitted MISSING assignment directly, validates bounds/enrollment, and supports re-grading', async () => {
    const g6eMath = await prisma.course.findFirstOrThrow({
      where: { code: 'G6E-MATH' },
      include: { teacher: true },
    });
    const otherCourse = await prisma.course.findFirstOrThrow({
      where: { code: 'F2A-MATH' },
    });
    const assignment = await prisma.assignment.findFirstOrThrow({
      where: { courseId: g6eMath.id },
    });
    const otherAssignment = await prisma.assignment.findFirstOrThrow({
      where: { courseId: otherCourse.id },
    });
    const enrollment = await prisma.enrollment.findFirstOrThrow({
      where: { courseId: g6eMath.id, status: 'ACTIVE' },
    });
    const cookie = await authCookie(g6eMath.teacher.email);

    // Save original submission state to restore cleanly
    const originalSub = await prisma.submission.findUnique({
      where: {
        assignmentId_studentId: {
          assignmentId: assignment.id,
          studentId: enrollment.studentId,
        },
      },
    });

    try {
      // Out-of-bounds score fails with 400
      const badScore = await gradePUT(
        new Request('http://localhost/grade', {
          method: 'PUT',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ score: assignment.maxScore + 10, feedback: 'Too high' }),
        }),
        {
          params: Promise.resolve({
            courseId: g6eMath.id,
            assignmentId: assignment.id,
            studentId: enrollment.studentId,
          }),
        }
      );
      expect(badScore.status).toBe(400);

      // Assignment belonging to a different course fails with 404
      const wrongCourseAssign = await gradePUT(
        new Request('http://localhost/grade', {
          method: 'PUT',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ score: 50 }),
        }),
        {
          params: Promise.resolve({
            courseId: g6eMath.id,
            assignmentId: otherAssignment.id,
            studentId: enrollment.studentId,
          }),
        }
      );
      expect(wrongCourseAssign.status).toBe(404);

      const first = await gradePUT(
        new Request('http://localhost/grade', {
          method: 'PUT',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ score: 0, feedback: 'Past due missing.' }),
        }),
        {
          params: Promise.resolve({
            courseId: g6eMath.id,
            assignmentId: assignment.id,
            studentId: enrollment.studentId,
          }),
        }
      );
      expect(first.status).toBe(200);

      const regrade = await gradePUT(
        new Request('http://localhost/grade', {
          method: 'PUT',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ score: 85, feedback: 'Late credit applied.' }),
        }),
        {
          params: Promise.resolve({
            courseId: g6eMath.id,
            assignmentId: assignment.id,
            studentId: enrollment.studentId,
          }),
        }
      );
      expect(regrade.status).toBe(200);
      const regradeBody = await regrade.json();
      expect(regradeBody.submission.score).toBe(85);
      expect(regradeBody.submission.status).toBe('GRADED');
      expect(regradeBody.submission.gradedById).toBe(g6eMath.teacherId);

      const log = await prisma.auditLog.findFirst({
        where: { action: 'SUBMISSION_GRADED', entityId: regradeBody.submission.id },
      });
      expect(log).not.toBeNull();
    } finally {
      if (originalSub) {
        await prisma.submission.update({
          where: { id: originalSub.id },
          data: {
            content: originalSub.content,
            status: originalSub.status,
            isLate: originalSub.isLate,
            score: originalSub.score,
            feedback: originalSub.feedback,
            submittedAt: originalSub.submittedAt,
            gradedAt: originalSub.gradedAt,
            gradedById: originalSub.gradedById,
          },
        });
      } else {
        await prisma.submission.deleteMany({
          where: {
            assignmentId: assignment.id,
            studentId: enrollment.studentId,
          },
        });
      }
    }
  });

  it('[Review Focus #5] normalizes attendance timestamps to YYYY-MM-DD and upserts cleanly', async () => {
    const g6eMath = await prisma.course.findFirstOrThrow({
      where: { code: 'G6E-MATH' },
      include: { teacher: true },
    });
    const enrollment = await prisma.enrollment.findFirstOrThrow({
      where: { courseId: g6eMath.id, status: 'ACTIVE' },
    });
    const cookie = await authCookie(g6eMath.teacher.email);
    const targetDate = '2026-11-26';

    const originalAttendance = await prisma.attendanceRecord.findUnique({
      where: {
        courseId_studentId_date: {
          courseId: g6eMath.id,
          studentId: enrollment.studentId,
          date: targetDate,
        },
      },
    });

    try {
      const r1 = await attendancePUT(
        new Request('http://localhost/att', {
          method: 'PUT',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            date: '2026-11-26T09:15:00Z',
            records: [{ studentId: enrollment.studentId, status: 'LATE' }],
          }),
        }),
        { params: Promise.resolve({ courseId: g6eMath.id }) }
      );
      const r2 = await attendancePUT(
        new Request('http://localhost/att', {
          method: 'PUT',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            date: '2026-11-26',
            records: [{ studentId: enrollment.studentId, status: 'PRESENT', note: 'Arrived' }],
          }),
        }),
        { params: Promise.resolve({ courseId: g6eMath.id }) }
      );
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      const count = await prisma.attendanceRecord.count({
        where: { courseId: g6eMath.id, studentId: enrollment.studentId, date: targetDate },
      });
      expect(count).toBe(1);

      const saved = await prisma.attendanceRecord.findUniqueOrThrow({
        where: {
          courseId_studentId_date: {
            courseId: g6eMath.id,
            studentId: enrollment.studentId,
            date: targetDate,
          },
        },
      });
      expect(saved.status).toBe('PRESENT');

      const log = await prisma.auditLog.findFirst({
        where: { action: 'ATTENDANCE_RECORDED', entityId: g6eMath.id },
      });
      expect(log).not.toBeNull();
    } finally {
      if (originalAttendance) {
        await prisma.attendanceRecord.update({
          where: { id: originalAttendance.id },
          data: {
            status: originalAttendance.status,
            note: originalAttendance.note,
            recordedById: originalAttendance.recordedById,
          },
        });
      } else {
        await prisma.attendanceRecord.deleteMany({
          where: { courseId: g6eMath.id, studentId: enrollment.studentId, date: targetDate },
        });
      }
    }
  });

  it('[Review Focus #4] blocks writes on inactive-term courses with 409 TERM_INACTIVE', async () => {
    const teacher = await prisma.user.findUniqueOrThrow({
      where: { email: 'mr.moyo@edupulse.local' },
    });
    const student = await prisma.user.findUniqueOrThrow({
      where: { email: 'student1@edupulse.local' },
    });
    const pastTerm = await prisma.term.create({
      data: {
        name: 'Term 1 2025',
        academicYear: 2025,
        termNumber: 1,
        startDate: new Date('2025-01-14'),
        endDate: new Date('2025-04-10'),
        isActive: false,
      },
    });
    const oldCourse = await prisma.course.create({
      data: {
        code: 'OLD-1',
        title: 'Old',
        department: 'Primary Core',
        description: 'Old',
        termId: pastTerm.id,
        teacherId: teacher.id,
      },
    });
    try {
      const cookie = await authCookie(teacher.email);
      const res = await createAssignmentPOST(
        new Request(`http://localhost/api/teacher/courses/${oldCourse.id}/assignments`, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            title: 'Blocked',
            description: 'Desc',
            topic: 'T',
            maxScore: 100,
            weight: 10,
            dueDate: '2025-02-01T00:00:00Z',
          }),
        }),
        { params: Promise.resolve({ courseId: oldCourse.id }) }
      );
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe('TERM_INACTIVE');

      const attRes = await attendancePUT(
        new Request(`http://localhost/api/teacher/courses/${oldCourse.id}/attendance`, {
          method: 'PUT',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            date: '2025-02-01',
            records: [{ studentId: student.id, status: 'PRESENT' }],
          }),
        }),
        { params: Promise.resolve({ courseId: oldCourse.id }) }
      );
      expect(attRes.status).toBe(409);
      expect((await attRes.json()).code).toBe('TERM_INACTIVE');

      // Past course still shows up when includePast=true
      const pastListRes = await teacherCoursesGET(
        new Request('http://localhost/api/teacher/courses?includePast=true', {
          headers: { cookie },
        })
      );
      expect(pastListRes.status).toBe(200);
      const pastListBody = await pastListRes.json();
      expect(pastListBody.courses.some((c: { id: string }) => c.id === oldCourse.id)).toBe(true);
    } finally {
      await prisma.course.delete({ where: { id: oldCourse.id } });
      await prisma.term.delete({ where: { id: pastTerm.id } });
    }
  });

  it('handles teacher AI routes: 503 when unconfigured, caches early-warning & weak-spots without overwriting on 502, and drafts feedback without persisting grade', async () => {
    const g6eMath = await prisma.course.findFirstOrThrow({
      where: { code: 'G6E-MATH' },
      include: { teacher: true },
    });
    const assignment = await prisma.assignment.findFirstOrThrow({
      where: { courseId: g6eMath.id },
    });
    const enrollment = await prisma.enrollment.findFirstOrThrow({
      where: { courseId: g6eMath.id, status: 'ACTIVE' },
      include: { student: true },
    });
    const cookie = await authCookie(g6eMath.teacher.email);

    const prevEnv = {
      AI_PROVIDER: process.env.AI_PROVIDER,
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    };

    try {
      delete process.env.AI_PROVIDER;
      delete process.env.GEMINI_API_KEY;
      delete process.env.OPENAI_API_KEY;

      const unconfEW = await earlyWarningPOST(
        new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/ai/early-warning`, {
          method: 'POST',
          headers: { cookie },
        }),
        { params: Promise.resolve({ courseId: g6eMath.id }) }
      );
      expect(unconfEW.status).toBe(503);
      expect((await unconfEW.json()).code).toBe('AI_NOT_CONFIGURED');

      const unconfWS = await weakSpotsPOST(
        new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/ai/weak-spots`, {
          method: 'POST',
          headers: { cookie },
        }),
        { params: Promise.resolve({ courseId: g6eMath.id }) }
      );
      expect(unconfWS.status).toBe(503);
      expect((await unconfWS.json()).code).toBe('AI_NOT_CONFIGURED');

      const unconfDF = await draftFeedbackPOST(
        new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/ai/draft-feedback`, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            assignmentId: assignment.id,
            studentId: enrollment.studentId,
          }),
        }),
        { params: Promise.resolve({ courseId: g6eMath.id }) }
      );
      expect(unconfDF.status).toBe(503);
      expect((await unconfDF.json()).code).toBe('AI_NOT_CONFIGURED');
    } finally {
      if (prevEnv.AI_PROVIDER !== undefined) process.env.AI_PROVIDER = prevEnv.AI_PROVIDER;
      else delete process.env.AI_PROVIDER;
      if (prevEnv.GEMINI_API_KEY !== undefined) process.env.GEMINI_API_KEY = prevEnv.GEMINI_API_KEY;
      else delete process.env.GEMINI_API_KEY;
      if (prevEnv.OPENAI_API_KEY !== undefined) process.env.OPENAI_API_KEY = prevEnv.OPENAI_API_KEY;
      else delete process.env.OPENAI_API_KEY;
    }

    // 1. Early Warning AI
    const ewPayload = {
      summary: 'Two pupils require immediate outreach due to missing work and low attendance.',
      flaggedStudents: [
        {
          studentId: enrollment.studentId,
          studentName: enrollment.student.name,
          severity: 'HIGH',
          rationale: 'Multiple missing past-due assignments.',
          recommendedActions: ['Schedule remedial check-in'],
        },
      ],
    };
    const ewMock = vi.fn().mockResolvedValue(ewPayload);
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: ewMock,
      generateChatResponse: vi.fn(),
    });

    const ewPostRes = await earlyWarningPOST(
      new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/ai/early-warning`, {
        method: 'POST',
        headers: { cookie },
      }),
      { params: Promise.resolve({ courseId: g6eMath.id }) }
    );
    expect(ewPostRes.status).toBe(200);
    const ewPostBody = await ewPostRes.json();
    createdInsightIds.push(ewPostBody.insight.id);
    expect(ewPostBody.insight.type).toBe('EARLY_WARNING');
    expect(ewPostBody.insight.payload.flaggedStudents[0].severity).toBe('HIGH');

    const ewGetRes = await earlyWarningGET(
      new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/ai/early-warning`, {
        headers: { cookie },
      }),
      { params: Promise.resolve({ courseId: g6eMath.id }) }
    );
    expect(ewGetRes.status).toBe(200);
    expect((await ewGetRes.json()).insight.id).toBe(ewPostBody.insight.id);

    // 502 failure preserves existing cached EARLY_WARNING insight
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: vi.fn().mockRejectedValue(new AIProviderError('Timeout')),
      generateChatResponse: vi.fn(),
    });
    const ewFailRes = await earlyWarningPOST(
      new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/ai/early-warning`, {
        method: 'POST',
        headers: { cookie },
      }),
      { params: Promise.resolve({ courseId: g6eMath.id }) }
    );
    expect(ewFailRes.status).toBe(502);
    const ewGetAfterFail = await earlyWarningGET(
      new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/ai/early-warning`, {
        headers: { cookie },
      }),
      { params: Promise.resolve({ courseId: g6eMath.id }) }
    );
    expect((await ewGetAfterFail.json()).insight.id).toBe(ewPostBody.insight.id);

    // 2. Weak Spots AI
    const wsPayload = {
      summary: 'Percentages & Ratios shows lower scores across recent submissions.',
      weakTopics: [
        {
          topic: 'Percentages & Ratios',
          averagePct: 68.5,
          concern: 'Ratio conversion errors appear frequently.',
          reteachStrategy: 'Walk through worked ZIMSEC ratio tables in class.',
        },
      ],
      nextClassFocus: 'Interactive ratio & percentage revision exercise.',
    };
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: vi.fn().mockResolvedValue(wsPayload),
      generateChatResponse: vi.fn(),
    });

    const wsPostRes = await weakSpotsPOST(
      new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/ai/weak-spots`, {
        method: 'POST',
        headers: { cookie },
      }),
      { params: Promise.resolve({ courseId: g6eMath.id }) }
    );
    expect(wsPostRes.status).toBe(200);
    const wsPostBody = await wsPostRes.json();
    createdInsightIds.push(wsPostBody.insight.id);
    expect(wsPostBody.insight.type).toBe('CLASS_WEAK_SPOTS');
    expect(wsPostBody.insight.payload.weakTopics[0].topic).toBe('Percentages & Ratios');

    const wsGetRes = await weakSpotsGET(
      new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/ai/weak-spots`, {
        headers: { cookie },
      }),
      { params: Promise.resolve({ courseId: g6eMath.id }) }
    );
    expect(wsGetRes.status).toBe(200);
    expect((await wsGetRes.json()).insight.id).toBe(wsPostBody.insight.id);

    // 3. Draft Feedback AI (does not persist grade)
    const subBefore = await prisma.submission.findUnique({
      where: {
        assignmentId_studentId: {
          assignmentId: assignment.id,
          studentId: enrollment.studentId,
        },
      },
    });
    const draftPayload = {
      draftFeedback: 'Strong workings overall; double check unit conversions.',
      strengths: ['Clear layout', 'Accurate arithmetic'],
      improvements: ['Show intermediate ratio simplification steps'],
    };
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'openai',
      modelName: 'gpt-4o-mini',
      generateStructuredJSON: vi.fn().mockResolvedValue(draftPayload),
      generateChatResponse: vi.fn(),
    });

    const dfRes = await draftFeedbackPOST(
      new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/ai/draft-feedback`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          assignmentId: assignment.id,
          studentId: enrollment.studentId,
          score: 88,
          teacherNotes: 'Good effort on word problems.',
        }),
      }),
      { params: Promise.resolve({ courseId: g6eMath.id }) }
    );
    expect(dfRes.status).toBe(200);
    const dfBody = await dfRes.json();
    expect(dfBody.draft).toEqual(draftPayload);
    expect(dfBody.provider).toBe('openai');
    expect(dfBody.model).toBe('gpt-4o-mini');

    const subAfter = await prisma.submission.findUnique({
      where: {
        assignmentId_studentId: {
          assignmentId: assignment.id,
          studentId: enrollment.studentId,
        },
      },
    });
    expect(subAfter).toEqual(subBefore);
  });
});
