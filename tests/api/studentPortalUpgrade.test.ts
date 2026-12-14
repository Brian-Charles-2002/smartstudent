import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import {
  DELETE as coachChatDELETE,
  GET as coachChatGET,
  POST as coachChatPOST,
} from '@/app/api/student/coach/chat/route';
import { GET as studentAssignmentsGET } from '@/app/api/student/assignments/route';
import { GET as studentTodayGET } from '@/app/api/student/today/route';
import { GET as studentReportCardGET } from '@/app/api/student/report-card/route';
import {
  GET as practiceQuizGET,
  POST as practiceQuizPOST,
} from '@/app/api/student/coach/practice-quiz/route';
import { PATCH as practiceQuizPATCH } from '@/app/api/student/coach/practice-quiz/[quizId]/route';
import { AIConfigError } from '@/lib/ai/errors';
import * as aiProviderModule from '@/lib/ai/provider';
import { SESSION_COOKIE_NAME, signSessionToken, type Role } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import {
  computeTargetGradeRequirement,
  getZimsecTargetPresets,
} from '@/lib/student/targetCalculator';

async function authCookie(email: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: user.id, role: user.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Student Portal Upgrade (Features #1-#6)', () => {
  let testStartTime: Date;
  let student1Id: string;
  let student2Id: string;
  const createdInsightIds: string[] = [];
  const createdConductNoteIds: string[] = [];
  const homeroomCleanupKeys: Array<{ schoolClassId: string; date: string }> = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
    const s1 = await prisma.user.findUniqueOrThrow({
      where: { email: 'student1@edupulse.local' },
    });
    const s2 = await prisma.user.findUniqueOrThrow({
      where: { email: 'student2@edupulse.local' },
    });
    student1Id = s1.id;
    student2Id = s2.id;
    await prisma.studyCoachMessage.deleteMany({
      where: { studentId: { in: [student1Id, student2Id] } },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    for (const key of homeroomCleanupKeys) {
      await prisma.homeroomAttendanceRecord.deleteMany({
        where: { schoolClassId: key.schoolClassId, date: key.date },
      });
    }
    if (createdConductNoteIds.length > 0) {
      await prisma.studentConductNote.deleteMany({
        where: { id: { in: createdConductNoteIds } },
      });
    }
    if (createdInsightIds.length > 0) {
      await prisma.aIInsight.deleteMany({
        where: { id: { in: createdInsightIds } },
      });
    }
    await prisma.studyCoachMessage.deleteMany({
      where: { studentId: { in: [student1Id, student2Id] } },
    });
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });
  });

  it('Feature #1: streams NDJSON deltas on /api/student/coach/chat?stream=1, persists turn, and supports DELETE clear', async () => {
    const cookie = await authCookie('student1@edupulse.local');

    async function* mockStream() {
      yield 'Focus on **G6E-MATH** ';
      yield 'and check `/student/assignments`.';
    }

    const streamSpy = vi.fn().mockImplementation(() => mockStream());
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: vi.fn(),
      generateChatResponse: vi.fn(),
      generateChatStream: streamSpy,
    });

    const streamRes = await coachChatPOST(
      new Request('http://localhost/api/student/coach/chat?stream=1', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: 'What should I study today?',
          currentPage: '/student/assignments',
        }),
      })
    );

    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('application/x-ndjson');
    expect(streamSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        fastMode: true,
        userMessage: 'What should I study today?',
      })
    );

    const rawNdjson = await streamRes.text();
    const events = rawNdjson
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { type: string; text?: string; assistantMessage?: { content: string } });

    expect(events.filter((e) => e.type === 'delta').map((e) => e.text).join('')).toContain(
      '/student/assignments'
    );
    const doneEvent = events.find((e) => e.type === 'done');
    expect(doneEvent?.assistantMessage?.content).toBe(
      'Focus on **G6E-MATH** and check `/student/assignments`.'
    );

    const historyRes = await coachChatGET(
      new Request('http://localhost/api/student/coach/chat', { headers: { cookie } })
    );
    expect((await historyRes.json()).messages.length).toBe(2);

    const clearRes = await coachChatDELETE(
      new Request('http://localhost/api/student/coach/chat', {
        method: 'DELETE',
        headers: { cookie },
      })
    );
    expect(clearRes.status).toBe(200);
    expect((await clearRes.json()).cleared).toBe(true);
  });

  it('Feature #2: returns unified cross-subject assignments with effective statuses and categories for active enrollments only', async () => {
    const cookie = await authCookie('student1@edupulse.local');
    const res = await studentAssignmentsGET(
      new Request('http://localhost/api/student/assignments', { headers: { cookie } })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      activeTerm: { id: string; name: string } | null;
      assignments: Array<{
        id: string;
        courseCode: string;
        category: string;
        effectiveStatus: string;
      }>;
      counts: {
        total: number;
        dueSoon: number;
        overdue: number;
        submitted: number;
        graded: number;
        upcoming: number;
      };
    };

    expect(body.activeTerm).not.toBeNull();
    expect(body.assignments.length).toBeGreaterThan(0);
    expect(body.counts.total).toBe(body.assignments.length);
    expect(
      body.counts.dueSoon +
        body.counts.overdue +
        body.counts.submitted +
        body.counts.graded +
        body.counts.upcoming
    ).toBe(body.counts.total);

    // Every assignment must carry category & effectiveStatus
    for (const item of body.assignments) {
      expect(typeof item.category).toBe('string');
      expect(['OVERDUE', 'DUE_SOON', 'UPCOMING', 'SUBMITTED', 'GRADED']).toContain(
        item.effectiveStatus
      );
    }
  });

  it('Features #3 & #6: returns homeroom attendance, conduct merits, today lessons, and separate USD/ZWG parent digest', async () => {
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const mrMoyo = await prisma.user.findUniqueOrThrow({
      where: { email: 'mr.moyo@edupulse.local' },
    });
    const placement = await prisma.classPlacement.findUniqueOrThrow({
      where: {
        studentId_termId: { studentId: student1Id, termId: activeTerm.id },
      },
    });
    const todayUtc = new Date().toISOString().slice(0, 10);
    homeroomCleanupKeys.push({ schoolClassId: placement.schoolClassId, date: todayUtc });

    await prisma.homeroomAttendanceRecord.upsert({
      where: {
        schoolClassId_studentId_date: {
          schoolClassId: placement.schoolClassId,
          studentId: student1Id,
          date: todayUtc,
        },
      },
      update: { status: 'PRESENT', recordedById: mrMoyo.id },
      create: {
        schoolClassId: placement.schoolClassId,
        studentId: student1Id,
        date: todayUtc,
        status: 'PRESENT',
        recordedById: mrMoyo.id,
      },
    });

    const conductNote = await prisma.studentConductNote.create({
      data: {
        schoolClassId: placement.schoolClassId,
        studentId: student1Id,
        termId: activeTerm.id,
        type: 'MERIT',
        category: 'ACADEMIC_EFFORT',
        points: 5,
        note: 'Excellent Grade 6 mental maths mastery',
        recordedById: mrMoyo.id,
      },
    });
    createdConductNoteIds.push(conductNote.id);

    const cookie = await authCookie('student1@edupulse.local');
    const res = await studentTodayGET(
      new Request('http://localhost/api/student/today', { headers: { cookie } })
    );
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.homeroom).not.toBeNull();
    expect(body.homeroom.todayStatus).toBe('PRESENT');
    expect(body.homeroom.classTeacher.email).toBe('mr.moyo@edupulse.local');
    expect(body.conduct.meritPoints).toBeGreaterThanOrEqual(5);
    expect(body.conduct.netPoints).toBeGreaterThanOrEqual(5);
    expect(body.parentDigest.fees.usd.currency).toBe('USD');
    expect(body.parentDigest.fees.zwg.currency).toBe('ZWG');
    expect(body.parentDigest.student.name).toBeTruthy();
  });

  it('Feature #4: returns availableTerms on /api/student/report-card and computes ZIMSEC target math across divisions', async () => {
    const cookie = await authCookie('student1@edupulse.local');
    const res = await studentReportCardGET(
      new Request('http://localhost/api/student/report-card', { headers: { cookie } })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.reportCard).toBeDefined();
    expect(Array.isArray(body.availableTerms)).toBe(true);
    expect(body.availableTerms.length).toBeGreaterThanOrEqual(1);

    // Primary presets & math check
    expect(getZimsecTargetPresets('GRADE_6').map((p) => p.targetPct)).toContain(90);
    const oLevelResult = computeTargetGradeRequirement({
      currentAvgPct: 60,
      gradedWeight: 50,
      remainingWeight: 50,
      targetPct: 75,
      zimsecLevel: 'FORM_4',
    });
    expect(oLevelResult.requiredAvgPct).toBe(90);
    expect(oLevelResult.achievable).toBe(true);
    expect(oLevelResult.targetGrade.symbol).toBe('A');

    // Mathematically unreachable check (>100% needed)
    const impossible = computeTargetGradeRequirement({
      currentAvgPct: 40,
      gradedWeight: 80,
      remainingWeight: 20,
      targetPct: 85,
      zimsecLevel: 'FORM_6',
    });
    expect(impossible.achievable).toBe(false);
    expect(impossible.targetGrade.points).toBe(5);
  });

  it('Feature #5: handles AI ZIMSEC Practice Quiz 503/403 guards, generation, deterministic marking, and cross-student isolation', async () => {
    const cookie1 = await authCookie('student1@edupulse.local');
    const cookie2 = await authCookie('student2@edupulse.local');
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const g6Math = await prisma.course.findFirstOrThrow({
      where: { code: 'G6E-MATH', termId: activeTerm.id },
    });
    const unenrolledCourse = await prisma.course.findFirstOrThrow({
      where: {
        termId: activeTerm.id,
        enrollments: { none: { studentId: student1Id, status: 'ACTIVE' } },
      },
    });

    // Unconfigured AI -> 503
    vi.spyOn(aiProviderModule, 'getAIProvider').mockImplementation(() => {
      throw new AIConfigError();
    });
    const unconfiguredRes = await practiceQuizPOST(
      new Request('http://localhost/api/student/coach/practice-quiz', {
        method: 'POST',
        headers: { cookie: cookie1, 'content-type': 'application/json' },
        body: JSON.stringify({ courseId: g6Math.id, topic: 'Percentages' }),
      })
    );
    expect(unconfiguredRes.status).toBe(503);

    // Mocked AI provider
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: vi.fn().mockResolvedValue({
        title: 'Grade 6 Percentages Drill',
        courseCode: 'G6E-MATH',
        topic: 'Percentages',
        questions: [
          {
            id: 'q1',
            question: 'What is 25% of 80?',
            options: ['10', '20', '25', '40'],
            correctIndex: 1,
            explanation: '25% is 1/4 of 80 = 20.',
          },
          {
            id: 'q2',
            question: 'Express 3/5 as a percentage.',
            options: ['30%', '50%', '60%', '75%'],
            correctIndex: 2,
            explanation: '3/5 * 100% = 60%.',
          },
          {
            id: 'q3',
            question: 'What is 10% of $250?',
            options: ['$2.50', '$25', '$50', '$15'],
            correctIndex: 1,
            explanation: '10% divides by 10 -> $25.',
          },
          {
            id: 'q4',
            question: 'Increase 50 by 20%.',
            options: ['55', '60', '70', '65'],
            correctIndex: 1,
            explanation: '20% of 50 is 10; 50 + 10 = 60.',
          },
          {
            id: 'q5',
            question: 'Convert 0.45 to a percentage.',
            options: ['4.5%', '40%', '45%', '54%'],
            correctIndex: 2,
            explanation: '0.45 * 100 = 45%.',
          },
        ],
      }),
      generateChatResponse: vi.fn(),
    });

    // Unenrolled course -> 403
    const forbiddenRes = await practiceQuizPOST(
      new Request('http://localhost/api/student/coach/practice-quiz', {
        method: 'POST',
        headers: { cookie: cookie1, 'content-type': 'application/json' },
        body: JSON.stringify({ courseId: unenrolledCourse.id, topic: 'Revision' }),
      })
    );
    expect(forbiddenRes.status).toBe(403);

    // Enrolled course -> creates quiz
    const createRes = await practiceQuizPOST(
      new Request('http://localhost/api/student/coach/practice-quiz', {
        method: 'POST',
        headers: { cookie: cookie1, 'content-type': 'application/json' },
        body: JSON.stringify({ courseId: g6Math.id, topic: 'Percentages' }),
      })
    );
    expect(createRes.status).toBe(200);
    const { quiz } = await createRes.json();
    createdInsightIds.push(quiz.id);
    expect(quiz.payload.questions).toHaveLength(5);

    // Cross-student PATCH -> 404
    const otherStudentRes = await practiceQuizPATCH(
      new Request(`http://localhost/api/student/coach/practice-quiz/${quiz.id}`, {
        method: 'PATCH',
        headers: { cookie: cookie2, 'content-type': 'application/json' },
        body: JSON.stringify({ answers: [1, 2, 1, 1, 2] }),
      }),
      { params: Promise.resolve({ quizId: quiz.id }) }
    );
    expect(otherStudentRes.status).toBe(404);

    // Deterministic grading -> 4/5 = 80%
    const gradeRes = await practiceQuizPATCH(
      new Request(`http://localhost/api/student/coach/practice-quiz/${quiz.id}`, {
        method: 'PATCH',
        headers: { cookie: cookie1, 'content-type': 'application/json' },
        body: JSON.stringify({ answers: [1, 2, 1, 0, 2] }),
      }),
      { params: Promise.resolve({ quizId: quiz.id }) }
    );
    expect(gradeRes.status).toBe(200);
    const gradedBody = await gradeRes.json();
    expect(gradedBody.score).toBe(4);
    expect(gradedBody.total).toBe(5);
    expect(gradedBody.percentage).toBe(80);

    // History GET returns persisted attempt
    const listRes = await practiceQuizGET(
      new Request('http://localhost/api/student/coach/practice-quiz', {
        headers: { cookie: cookie1 },
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    const persisted = listBody.quizzes.find((q: { id: string }) => q.id === quiz.id);
    expect(persisted.attempt.score).toBe(4);
  });
});
