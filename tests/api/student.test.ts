import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import { signSessionToken, SESSION_COOKIE_NAME, Role } from '@/lib/auth/session';
import * as aiProviderModule from '@/lib/ai/provider';
import { AIProviderError } from '@/lib/ai/errors';
import { GET as dashboardGET } from '@/app/api/student/dashboard/route';
import { GET as studentCourseGET } from '@/app/api/student/courses/[courseId]/route';
import { POST as submitPOST } from '@/app/api/student/assignments/[assignmentId]/submit/route';
import {
  GET as studyPlanGET,
  POST as studyPlanPOST,
} from '@/app/api/student/coach/study-plan/route';
import {
  GET as coachChatGET,
  POST as coachChatPOST,
} from '@/app/api/student/coach/chat/route';

async function authCookie(email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: u.id, role: u.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Student API', () => {
  let testStartTime: Date;
  const createdInsightIds: string[] = [];
  const createdMessageIds: string[] = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (createdMessageIds.length > 0) {
      await prisma.studyCoachMessage.deleteMany({
        where: { id: { in: createdMessageIds } },
      });
    }
    if (createdInsightIds.length > 0) {
      await prisma.aIInsight.deleteMany({
        where: { id: { in: createdInsightIds } },
      });
    }
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });
  });

  it('rejects unauthenticated (401), ADMIN and TEACHER (403), and returns student progress snapshot for STUDENT', async () => {
    const unauthRes = await dashboardGET(
      new Request('http://localhost/api/student/dashboard')
    );
    expect(unauthRes.status).toBe(401);

    const aRes = await dashboardGET(
      new Request('http://localhost/api/student/dashboard', {
        headers: { cookie: await authCookie('admin@edupulse.local') },
      })
    );
    expect(aRes.status).toBe(403);

    const tRes = await dashboardGET(
      new Request('http://localhost/api/student/dashboard', {
        headers: { cookie: await authCookie('mr.moyo@edupulse.local') },
      })
    );
    expect(tRes.status).toBe(403);

    const sRes = await dashboardGET(
      new Request('http://localhost/api/student/dashboard', {
        headers: { cookie: await authCookie('student1@edupulse.local') },
      })
    );
    expect(sRes.status).toBe(200);
    const body = await sRes.json();
    expect(body.snapshot.courses.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(body.upcomingAssignments)).toBe(true);
    expect(Array.isArray(body.gradeTrend)).toBe(true);
  });

  it('returns course details, assignments, metrics, and attendance for ACTIVE enrollment and rejects DROPPED/non-enrolled with 403', async () => {
    const student = await prisma.user.findUniqueOrThrow({
      where: { email: 'student1@edupulse.local' },
    });
    const g6eMath = await prisma.course.findFirstOrThrow({
      where: { code: 'G6E-MATH' },
    });
    const cookie = await authCookie(student.email);

    const okRes = await studentCourseGET(
      new Request(`http://localhost/api/student/courses/${g6eMath.id}`, {
        headers: { cookie },
      }),
      { params: Promise.resolve({ courseId: g6eMath.id }) }
    );
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody.course.code).toBe('G6E-MATH');
    expect(okBody.course.teacher.name).toBeTruthy();
    expect(okBody.assignments.length).toBeGreaterThanOrEqual(4);
    expect(okBody.metrics.targetFeasibility.length).toBeGreaterThan(0);
    expect(okBody.attendance.length).toBeGreaterThan(0);

    const missingRes = await studentCourseGET(
      new Request('http://localhost/api/student/courses/nonexistent-course-id', {
        headers: { cookie },
      }),
      { params: Promise.resolve({ courseId: 'nonexistent-course-id' }) }
    );
    expect(missingRes.status).toBe(404);

    // Temporarily drop enrollment to verify 403
    const enrollment = await prisma.enrollment.findUniqueOrThrow({
      where: { courseId_studentId: { courseId: g6eMath.id, studentId: student.id } },
    });
    const assignment = await prisma.assignment.findFirstOrThrow({
      where: { courseId: g6eMath.id },
    });

    try {
      await prisma.enrollment.update({
        where: { id: enrollment.id },
        data: { status: 'DROPPED', droppedAt: new Date() },
      });

      const droppedCourseRes = await studentCourseGET(
        new Request(`http://localhost/api/student/courses/${g6eMath.id}`, {
          headers: { cookie },
        }),
        { params: Promise.resolve({ courseId: g6eMath.id }) }
      );
      expect(droppedCourseRes.status).toBe(403);

      const droppedSubmitRes = await submitPOST(
        new Request(`http://localhost/api/student/assignments/${assignment.id}/submit`, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ content: 'Attempt while dropped' }),
        }),
        { params: Promise.resolve({ assignmentId: assignment.id }) }
      );
      expect(droppedSubmitRes.status).toBe(403);
    } finally {
      await prisma.enrollment.update({
        where: { id: enrollment.id },
        data: { status: 'ACTIVE', droppedAt: null },
      });
    }
  });

  it('marks past-due submissions as isLate=true, logs audit entry, rejects empty/missing, and blocks edits to ALREADY_GRADED submissions with 409', async () => {
    const student = await prisma.user.findUniqueOrThrow({
      where: { email: 'student2@edupulse.local' },
    });
    const enrollment = await prisma.enrollment.findFirstOrThrow({
      where: { studentId: student.id, status: 'ACTIVE' },
    });
    const course = await prisma.course.findUniqueOrThrow({
      where: { id: enrollment.courseId },
    });
    const pastAssignment = await prisma.assignment.create({
      data: {
        courseId: enrollment.courseId,
        title: 'Past Lab Test',
        description: 'Submit text',
        topic: 'Testing',
        maxScore: 100,
        weight: 5,
        dueDate: new Date('2026-10-01T00:00:00Z'),
        createdById: course.teacherId,
      },
    });
    const futureAssignment = await prisma.assignment.create({
      data: {
        courseId: enrollment.courseId,
        title: 'Future Lab Test',
        description: 'Submit text on time',
        topic: 'Testing',
        maxScore: 100,
        weight: 5,
        dueDate: new Date(Date.now() + 7 * 24 * 3600 * 1000),
        createdById: course.teacherId,
      },
    });
    const cookie = await authCookie(student.email);

    try {
      const missingRes = await submitPOST(
        new Request('http://localhost/api/student/assignments/nonexistent-id/submit', {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ content: 'No assignment' }),
        }),
        { params: Promise.resolve({ assignmentId: 'nonexistent-id' }) }
      );
      expect(missingRes.status).toBe(404);

      const emptyRes = await submitPOST(
        new Request(`http://localhost/api/student/assignments/${pastAssignment.id}/submit`, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ content: '   ' }),
        }),
        { params: Promise.resolve({ assignmentId: pastAssignment.id }) }
      );
      expect(emptyRes.status).toBe(400);

      // On-time submission and edit while still SUBMITTED
      const onTimeRes = await submitPOST(
        new Request(`http://localhost/api/student/assignments/${futureAssignment.id}/submit`, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ content: 'Initial draft' }),
        }),
        { params: Promise.resolve({ assignmentId: futureAssignment.id }) }
      );
      expect(onTimeRes.status).toBe(200);
      const onTimeBody = await onTimeRes.json();
      expect(onTimeBody.submission.isLate).toBe(false);
      expect(onTimeBody.submission.status).toBe('SUBMITTED');

      const editedRes = await submitPOST(
        new Request(`http://localhost/api/student/assignments/${futureAssignment.id}/submit`, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ content: 'Updated draft before grading' }),
        }),
        { params: Promise.resolve({ assignmentId: futureAssignment.id }) }
      );
      expect(editedRes.status).toBe(200);
      expect((await editedRes.json()).submission.content).toBe('Updated draft before grading');

      const subRes = await submitPOST(
        new Request(`http://localhost/api/student/assignments/${pastAssignment.id}/submit`, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ content: 'My late solution' }),
        }),
        { params: Promise.resolve({ assignmentId: pastAssignment.id }) }
      );
      expect(subRes.status).toBe(200);
      const { submission } = await subRes.json();
      expect(submission.isLate).toBe(true);
      expect(submission.status).toBe('SUBMITTED');

      const log = await prisma.auditLog.findFirst({
        where: { action: 'SUBMISSION_SUBMITTED', entityId: submission.id },
      });
      expect(log).not.toBeNull();

      await prisma.submission.update({
        where: { id: submission.id },
        data: { status: 'GRADED', score: 90, gradedAt: new Date() },
      });
      const blocked = await submitPOST(
        new Request(`http://localhost/api/student/assignments/${pastAssignment.id}/submit`, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ content: 'Edited after grade' }),
        }),
        { params: Promise.resolve({ assignmentId: pastAssignment.id }) }
      );
      expect(blocked.status).toBe(409);
      expect((await blocked.json()).code).toBe('ALREADY_GRADED');
    } finally {
      await prisma.submission.deleteMany({
        where: { assignmentId: { in: [pastAssignment.id, futureAssignment.id] } },
      });
      await prisma.assignment.deleteMany({
        where: { id: { in: [pastAssignment.id, futureAssignment.id] } },
      });
    }
  });

  it('rejects submissions for inactive terms with 409 TERM_INACTIVE', async () => {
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
        code: 'OLD-S1',
        title: 'Archive Course',
        department: 'Primary Core',
        description: 'Archive',
        termId: pastTerm.id,
        teacherId: teacher.id,
      },
    });
    const oldEnrollment = await prisma.enrollment.create({
      data: { courseId: oldCourse.id, studentId: student.id, status: 'ACTIVE' },
    });
    const oldAssignment = await prisma.assignment.create({
      data: {
        courseId: oldCourse.id,
        title: 'Old HW',
        description: 'Old',
        topic: 'Archive',
        maxScore: 100,
        weight: 10,
        dueDate: new Date('2025-02-01T00:00:00Z'),
        createdById: teacher.id,
      },
    });

    try {
      const cookie = await authCookie(student.email);
      const res = await submitPOST(
        new Request(`http://localhost/api/student/assignments/${oldAssignment.id}/submit`, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ content: 'Late archive submission' }),
        }),
        { params: Promise.resolve({ assignmentId: oldAssignment.id }) }
      );
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe('TERM_INACTIVE');
    } finally {
      await prisma.submission.deleteMany({ where: { assignmentId: oldAssignment.id } });
      await prisma.assignment.delete({ where: { id: oldAssignment.id } });
      await prisma.enrollment.delete({ where: { id: oldEnrollment.id } });
      await prisma.course.delete({ where: { id: oldCourse.id } });
      await prisma.term.delete({ where: { id: pastTerm.id } });
    }
  });

  it('handles Study Plan AI: 503 when unconfigured, caches AIInsight without overwriting on 502, and grounds prompts in snapshot & feasibility math', async () => {
    const student = await prisma.user.findUniqueOrThrow({
      where: { email: 'student2@edupulse.local' },
    });
    const cookie = await authCookie(student.email);

    const prevEnv = {
      AI_PROVIDER: process.env.AI_PROVIDER,
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    };

    try {
      delete process.env.AI_PROVIDER;
      delete process.env.GEMINI_API_KEY;
      delete process.env.OPENAI_API_KEY;

      const unconfPlan = await studyPlanPOST(
        new Request('http://localhost/api/student/coach/study-plan', {
          method: 'POST',
          headers: { cookie },
        })
      );
      expect(unconfPlan.status).toBe(503);
      expect((await unconfPlan.json()).code).toBe('AI_NOT_CONFIGURED');

      const unconfChat = await coachChatPOST(
        new Request('http://localhost/api/student/coach/chat', {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ message: 'What should I study?' }),
        })
      );
      expect(unconfChat.status).toBe(503);
      expect((await unconfChat.json()).code).toBe('AI_NOT_CONFIGURED');
    } finally {
      if (prevEnv.AI_PROVIDER !== undefined) process.env.AI_PROVIDER = prevEnv.AI_PROVIDER;
      else delete process.env.AI_PROVIDER;
      if (prevEnv.GEMINI_API_KEY !== undefined) process.env.GEMINI_API_KEY = prevEnv.GEMINI_API_KEY;
      else delete process.env.GEMINI_API_KEY;
      if (prevEnv.OPENAI_API_KEY !== undefined) process.env.OPENAI_API_KEY = prevEnv.OPENAI_API_KEY;
      else delete process.env.OPENAI_API_KEY;
    }

    const planPayload = {
      overview: 'Focus on G6E-MATH Percentages & Ratios and catch up on missing assignments.',
      priorities: [
        {
          courseCode: 'G6E-MATH',
          topic: 'Percentages & Ratios',
          reason: 'Recent score dropped to 68% and missing work lowers average.',
          actionItems: ['Rework ratio exercises', 'Attend afternoon remedial clinic'],
        },
      ],
      weeklySchedule: [
        {
          day: 'Monday',
          focus: 'G6E-MATH Percentages & Measurement',
          tasks: ['Review ratio conversion problems for 45 mins'],
        },
      ],
    };

    const jsonMock = vi.fn().mockResolvedValue(planPayload);
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: jsonMock,
      generateChatResponse: vi.fn(),
    });

    const postRes = await studyPlanPOST(
      new Request('http://localhost/api/student/coach/study-plan', {
        method: 'POST',
        headers: { cookie },
      })
    );
    expect(postRes.status).toBe(200);
    const postBody = await postRes.json();
    createdInsightIds.push(postBody.insight.id);
    expect(postBody.insight.scope).toBe('STUDENT');
    expect(postBody.insight.targetId).toBe(student.id);
    expect(postBody.insight.type).toBe('STUDY_PLAN');
    expect(postBody.insight.payload).toEqual(planPayload);

    const promptArg = jsonMock.mock.calls[0][0];
    expect(promptArg.userPrompt).toContain('targetFeasibility');
    expect(promptArg.userPrompt).toContain('requiredAvgOnRemainingPct');
    expect(promptArg.userPrompt).toContain('G6E-MATH');

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'AI_INSIGHT_GENERATED', entityId: postBody.insight.id },
    });
    expect(audit).not.toBeNull();

    const getRes = await studyPlanGET(
      new Request('http://localhost/api/student/coach/study-plan', {
        headers: { cookie },
      })
    );
    expect(getRes.status).toBe(200);
    expect((await getRes.json()).insight.id).toBe(postBody.insight.id);

    // 502 error preserves existing cached STUDY_PLAN insight
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: vi.fn().mockRejectedValue(new AIProviderError('Upstream error')),
      generateChatResponse: vi.fn(),
    });
    const failRes = await studyPlanPOST(
      new Request('http://localhost/api/student/coach/study-plan', {
        method: 'POST',
        headers: { cookie },
      })
    );
    expect(failRes.status).toBe(502);

    const getAfterFail = await studyPlanGET(
      new Request('http://localhost/api/student/coach/study-plan', {
        headers: { cookie },
      })
    );
    expect((await getAfterFail.json()).insight.id).toBe(postBody.insight.id);
  });

  it('grounds Study Coach chat in StudentProgressSnapshot & target-grade feasibility math, persists both messages only on success, and does not leave orphans on 502', async () => {
    const student = await prisma.user.findUniqueOrThrow({
      where: { email: 'student2@edupulse.local' },
    });
    const cookie = await authCookie(student.email);

    const countBefore = await prisma.studyCoachMessage.count({
      where: { studentId: student.id },
    });

    // 502 failure must NOT persist an orphaned USER message
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'openai',
      modelName: 'gpt-4o-mini',
      generateStructuredJSON: vi.fn(),
      generateChatResponse: vi.fn().mockRejectedValue(new AIProviderError('Provider timeout')),
    });

    const failChatRes = await coachChatPOST(
      new Request('http://localhost/api/student/coach/chat', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'What do I need to reach 85%?' }),
      })
    );
    expect(failChatRes.status).toBe(502);
    const countAfterFail = await prisma.studyCoachMessage.count({
      where: { studentId: student.id },
    });
    expect(countAfterFail).toBe(countBefore);

    // Successful chat call
    const chatMock = vi
      .fn()
      .mockResolvedValue('In G6E-MATH, here is your exact feasibility breakdown to reach 85%.');
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'openai',
      modelName: 'gpt-4o-mini',
      generateStructuredJSON: vi.fn(),
      generateChatResponse: chatMock,
    });

    const okChatRes = await coachChatPOST(
      new Request('http://localhost/api/student/coach/chat', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'What do I need on remaining work to reach 85%?' }),
      })
    );
    expect(okChatRes.status).toBe(200);
    const chatBody = await okChatRes.json();
    createdMessageIds.push(chatBody.userMessage.id, chatBody.assistantMessage.id);

    expect(chatBody.userMessage.role).toBe('USER');
    expect(chatBody.userMessage.content).toBe('What do I need on remaining work to reach 85%?');
    expect(chatBody.assistantMessage.role).toBe('ASSISTANT');
    expect(chatBody.assistantMessage.content).toContain('G6E-MATH');

    const callArg = chatMock.mock.calls[0][0];
    expect(callArg.systemPrompt).toContain(student.name);
    expect(callArg.systemPrompt).toContain('targetFeasibility');
    expect(callArg.systemPrompt).toContain('requiredAvgOnRemainingPct');
    expect(callArg.systemPrompt).toContain('G6E-MATH');
    expect(callArg.userMessage).toBe('What do I need on remaining work to reach 85%?');

    const historyRes = await coachChatGET(
      new Request('http://localhost/api/student/coach/chat', {
        headers: { cookie },
      })
    );
    expect(historyRes.status).toBe(200);
    const historyBody = await historyRes.json();
    const ids = historyBody.messages.map((m: { id: string }) => m.id);
    expect(ids).toContain(chatBody.userMessage.id);
    expect(ids).toContain(chatBody.assistantMessage.id);
    const uIdx = ids.indexOf(chatBody.userMessage.id);
    const aIdx = ids.indexOf(chatBody.assistantMessage.id);
    expect(uIdx).toBeLessThan(aIdx);
  });
});
