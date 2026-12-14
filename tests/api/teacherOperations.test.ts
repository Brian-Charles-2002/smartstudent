import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import { POST as assignmentCreatePOST } from '@/app/api/teacher/courses/[courseId]/assignments/route';
import {
  DELETE as assignmentDELETE,
  PATCH as assignmentPATCH,
} from '@/app/api/teacher/courses/[courseId]/assignments/[assignmentId]/route';
import {
  GET as marksheetGET,
  PUT as marksheetPUT,
} from '@/app/api/teacher/courses/[courseId]/marksheet/route';
import { GET as teacherTodayGET } from '@/app/api/teacher/today/route';
import { GET as homeroomGET } from '@/app/api/teacher/homeroom/[classId]/route';
import { PUT as homeroomAttendancePUT } from '@/app/api/teacher/homeroom/[classId]/attendance/route';
import {
  DELETE as homeroomConductDELETE,
  POST as homeroomConductPOST,
} from '@/app/api/teacher/homeroom/[classId]/conduct/route';
import { POST as homeroomDraftRemarkPOST } from '@/app/api/teacher/homeroom/[classId]/ai/draft-remark/route';
import {
  DELETE as teacherChatDELETE,
  GET as teacherChatGET,
  POST as teacherChatPOST,
} from '@/app/api/teacher/assistant/chat/route';
import { buildTermReportCard } from '@/lib/admin/transcripts';
import { AIConfigError } from '@/lib/ai/errors';
import * as aiProviderModule from '@/lib/ai/provider';
import { SESSION_COOKIE_NAME, signSessionToken, type Role } from '@/lib/auth/session';
import { prisma } from '@/lib/db';

async function authCookie(email: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: user.id, role: user.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Teacher Operations Upgrade (Features #1, #2, #3, #6)', () => {
  let testStartTime: Date;
  let mrMoyoId: string;
  const createdAssignmentIds: string[] = [];
  const createdConductNoteIds: string[] = [];
  const homeroomCleanupKeys: Array<{ schoolClassId: string; date: string }> = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
    const moyo = await prisma.user.findUniqueOrThrow({
      where: { email: 'mr.moyo@edupulse.local' },
    });
    mrMoyoId = moyo.id;
    await prisma.teacherChatMessage.deleteMany({ where: { teacherId: mrMoyoId } });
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
    if (createdAssignmentIds.length > 0) {
      await prisma.submission.deleteMany({
        where: { assignmentId: { in: createdAssignmentIds } },
      });
      await prisma.assignment.deleteMany({
        where: { id: { in: createdAssignmentIds } },
      });
    }
    await prisma.teacherChatMessage.deleteMany({ where: { teacherId: mrMoyoId } });
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });
  });

  it('Feature #1: supports assessment categories, edit validation, delete protection on graded marks, and batch marksheet PUT + CSV export', async () => {
    const teacherCookie = await authCookie('mr.moyo@edupulse.local');
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const g6Math = await prisma.course.findFirstOrThrow({
      where: { code: 'G6E-MATH', termId: activeTerm.id },
    });
    const student1 = await prisma.user.findUniqueOrThrow({
      where: { email: 'student1@edupulse.local' },
    });

    // Create categorized assessment
    const createRes = await assignmentCreatePOST(
      new Request(`http://localhost/api/teacher/courses/${g6Math.id}/assignments`, {
        method: 'POST',
        headers: { cookie: teacherCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Decimals Mid-Term Test',
          topic: 'Decimals',
          category: 'CLASS_TEST',
          maxScore: 50,
          weight: 15,
          dueDate: new Date(Date.now() + 86400_000).toISOString(),
        }),
      }),
      { params: Promise.resolve({ courseId: g6Math.id }) }
    );
    expect(createRes.status).toBe(201);
    const { assignment } = await createRes.json();
    createdAssignmentIds.push(assignment.id);
    expect(assignment.category).toBe('CLASS_TEST');

    // Also create a throwaway ungraded assignment to test clean DELETE
    const disposableRes = await assignmentCreatePOST(
      new Request(`http://localhost/api/teacher/courses/${g6Math.id}/assignments`, {
        method: 'POST',
        headers: { cookie: teacherCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Disposable Homework',
          topic: 'Revision',
          category: 'HOMEWORK',
          maxScore: 20,
          weight: 5,
          dueDate: new Date(Date.now() + 86400_000).toISOString(),
        }),
      }),
      { params: Promise.resolve({ courseId: g6Math.id }) }
    );
    const { assignment: disposable } = await disposableRes.json();
    createdAssignmentIds.push(disposable.id);

    // Patch assignment metadata cleanly
    const patchRes = await assignmentPATCH(
      new Request(
        `http://localhost/api/teacher/courses/${g6Math.id}/assignments/${assignment.id}`,
        {
          method: 'PATCH',
          headers: { cookie: teacherCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ title: 'Decimals Mid-Term Exam', category: 'MIDTERM' }),
        }
      ),
      { params: Promise.resolve({ courseId: g6Math.id, assignmentId: assignment.id }) }
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).assignment.category).toBe('MIDTERM');

    // Batch marksheet validation (> maxScore -> 400 INVALID_SCORE)
    const badBatch = await marksheetPUT(
      new Request(`http://localhost/api/teacher/courses/${g6Math.id}/marksheet`, {
        method: 'PUT',
        headers: { cookie: teacherCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          entries: [{ assignmentId: assignment.id, studentId: student1.id, score: 75 }],
        }),
      }),
      { params: Promise.resolve({ courseId: g6Math.id }) }
    );
    expect(badBatch.status).toBe(400);
    expect((await badBatch.json()).code).toBe('INVALID_SCORE');

    // Valid batch marksheet save
    const okBatch = await marksheetPUT(
      new Request(`http://localhost/api/teacher/courses/${g6Math.id}/marksheet`, {
        method: 'PUT',
        headers: { cookie: teacherCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          entries: [{ assignmentId: assignment.id, studentId: student1.id, score: 42 }],
        }),
      }),
      { params: Promise.resolve({ courseId: g6Math.id }) }
    );
    expect(okBatch.status).toBe(200);
    expect((await okBatch.json()).updatedCount).toBe(1);

    // Lowering maxScore below existing graded score (42) -> 409 SCORE_EXCEEDS_NEW_MAX
    const shrinkFail = await assignmentPATCH(
      new Request(
        `http://localhost/api/teacher/courses/${g6Math.id}/assignments/${assignment.id}`,
        {
          method: 'PATCH',
          headers: { cookie: teacherCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ maxScore: 40 }),
        }
      ),
      { params: Promise.resolve({ courseId: g6Math.id, assignmentId: assignment.id }) }
    );
    expect(shrinkFail.status).toBe(409);
    expect((await shrinkFail.json()).code).toBe('SCORE_EXCEEDS_NEW_MAX');

    // Deleting assignment with graded marks -> 409 ASSIGNMENT_HAS_GRADED_SUBMISSIONS
    const deleteBlocked = await assignmentDELETE(
      new Request(
        `http://localhost/api/teacher/courses/${g6Math.id}/assignments/${assignment.id}`,
        { method: 'DELETE', headers: { cookie: teacherCookie } }
      ),
      { params: Promise.resolve({ courseId: g6Math.id, assignmentId: assignment.id }) }
    );
    expect(deleteBlocked.status).toBe(409);
    expect((await deleteBlocked.json()).code).toBe('ASSIGNMENT_HAS_GRADED_SUBMISSIONS');

    // Deleting ungraded assignment succeeds cleanly
    const deleteOk = await assignmentDELETE(
      new Request(
        `http://localhost/api/teacher/courses/${g6Math.id}/assignments/${disposable.id}`,
        { method: 'DELETE', headers: { cookie: teacherCookie } }
      ),
      { params: Promise.resolve({ courseId: g6Math.id, assignmentId: disposable.id }) }
    );
    expect(deleteOk.status).toBe(200);

    // Export CSV marksheet includes Pupil Name & ZIMSEC Grade columns
    const csvRes = await marksheetGET(
      new Request(`http://localhost/api/teacher/courses/${g6Math.id}/marksheet`, {
        headers: { cookie: teacherCookie },
      }),
      { params: Promise.resolve({ courseId: g6Math.id }) }
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-type')).toContain('text/csv');
    const csvText = await csvRes.text();
    expect(csvText).toContain('Student Number,Pupil Name');
    expect(csvText).toContain('ZIMSEC Grade');
    expect(csvText).toContain('42');
  });

  it('Feature #2: enforces RBAC on /api/teacher/today and returns lessons, pending queue, and homeroom status', async () => {
    const teacherCookie = await authCookie('mr.moyo@edupulse.local');
    const adminCookie = await authCookie('admin@edupulse.local');
    const studentCookie = await authCookie('student1@edupulse.local');

    expect(
      (await teacherTodayGET(new Request('http://localhost/api/teacher/today'))).status
    ).toBe(401);
    expect(
      (
        await teacherTodayGET(
          new Request('http://localhost/api/teacher/today', {
            headers: { cookie: adminCookie },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await teacherTodayGET(
          new Request('http://localhost/api/teacher/today', {
            headers: { cookie: studentCookie },
          })
        )
      ).status
    ).toBe(403);

    const res = await teacherTodayGET(
      new Request('http://localhost/api/teacher/today', {
        headers: { cookie: teacherCookie },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.todayDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Array.isArray(body.todayLessons)).toBe(true);
    expect(Array.isArray(body.pendingSubmissions)).toBe(true);
    expect(Array.isArray(body.homeroomClasses)).toBe(true);
    expect(body.homeroomClasses.some((c: { name: string }) => c.name === 'Grade 6 East')).toBe(
      true
    );
  });

  it('Feature #3: Homeroom Hub morning register, conduct notes + Admin visibility, AI remark drafts, and strict Class Teacher RBAC', async () => {
    const moyoCookie = await authCookie('mr.moyo@edupulse.local');
    const ncubeCookie = await authCookie('mrs.ncube@edupulse.local');
    const studentCookie = await authCookie('student1@edupulse.local');
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const g6East = await prisma.schoolClass.findFirstOrThrow({
      where: { name: 'Grade 6 East', termId: activeTerm.id },
    });
    const student1 = await prisma.user.findUniqueOrThrow({
      where: { email: 'student1@edupulse.local' },
    });

    // Another teacher (mrs.ncube) cannot access mr.moyo's homeroom -> 403
    expect(
      (
        await homeroomGET(
          new Request(`http://localhost/api/teacher/homeroom/${g6East.id}`, {
            headers: { cookie: ncubeCookie },
          }),
          { params: Promise.resolve({ classId: g6East.id }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await homeroomGET(
          new Request(`http://localhost/api/teacher/homeroom/${g6East.id}`, {
            headers: { cookie: studentCookie },
          }),
          { params: Promise.resolve({ classId: g6East.id }) }
        )
      ).status
    ).toBe(403);

    // Record morning register
    const registerDate = '2026-12-03';
    homeroomCleanupKeys.push({ schoolClassId: g6East.id, date: registerDate });
    const putReg = await homeroomAttendancePUT(
      new Request(`http://localhost/api/teacher/homeroom/${g6East.id}/attendance`, {
        method: 'PUT',
        headers: { cookie: moyoCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          date: registerDate,
          records: [
            { studentId: student1.id, status: 'LATE', note: 'Heavy rain delay' },
          ],
        }),
      }),
      { params: Promise.resolve({ classId: g6East.id }) }
    );
    expect(putReg.status).toBe(200);

    // Create conduct note
    const conductRes = await homeroomConductPOST(
      new Request(`http://localhost/api/teacher/homeroom/${g6East.id}/conduct`, {
        method: 'POST',
        headers: { cookie: moyoCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          studentId: student1.id,
          type: 'MERIT',
          category: 'LEADERSHIP_SERVICE',
          points: 3,
          note: 'Led morning assembly reading cleanly.',
        }),
      }),
      { params: Promise.resolve({ classId: g6East.id }) }
    );
    expect(conductRes.status).toBe(201);
    const { conductNote } = await conductRes.json();
    createdConductNoteIds.push(conductNote.id);

    // Verify GET homeroom includes pupil profile, attendance, and conduct summary
    const hubRes = await homeroomGET(
      new Request(`http://localhost/api/teacher/homeroom/${g6East.id}`, {
        headers: { cookie: moyoCookie },
      }),
      { params: Promise.resolve({ classId: g6East.id }) }
    );
    expect(hubRes.status).toBe(200);
    const hubBody = await hubRes.json();
    expect(hubBody.attendance.dates).toContain(registerDate);
    expect(hubBody.conductNotes.some((n: { id: string }) => n.id === conductNote.id)).toBe(true);

    // Verify Admin Report Card visibility shows conductSummary + recentConductNotes
    const adminCard = await buildTermReportCard(student1.id, activeTerm.id);
    expect(adminCard.conductSummary.meritCount).toBeGreaterThanOrEqual(1);
    expect(adminCard.conductSummary.totalPoints).toBeGreaterThanOrEqual(3);

    // AI draft remark -> 503 when unconfigured, 200 with mocked provider
    vi.spyOn(aiProviderModule, 'getAIProvider').mockImplementationOnce(() => {
      throw new AIConfigError();
    });
    const draft503 = await homeroomDraftRemarkPOST(
      new Request(`http://localhost/api/teacher/homeroom/${g6East.id}/ai/draft-remark`, {
        method: 'POST',
        headers: { cookie: moyoCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ studentId: student1.id }),
      }),
      { params: Promise.resolve({ classId: g6East.id }) }
    );
    expect(draft503.status).toBe(503);

    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: vi.fn().mockResolvedValue({
        remark: 'Consistent effort across Grade 6 subjects this term.',
        highlights: ['Leadership at morning assembly'],
        nextSteps: ['Keep punctuality high'],
      }),
      generateChatResponse: vi.fn(),
    });
    const draft200 = await homeroomDraftRemarkPOST(
      new Request(`http://localhost/api/teacher/homeroom/${g6East.id}/ai/draft-remark`, {
        method: 'POST',
        headers: { cookie: moyoCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ studentId: student1.id }),
      }),
      { params: Promise.resolve({ classId: g6East.id }) }
    );
    expect(draft200.status).toBe(200);
    expect((await draft200.json()).draft.remark).toContain('Grade 6');

    // Delete conduct note
    const deleteConduct = await homeroomConductDELETE(
      new Request(
        `http://localhost/api/teacher/homeroom/${g6East.id}/conduct?noteId=${conductNote.id}`,
        { method: 'DELETE', headers: { cookie: moyoCookie } }
      ),
      { params: Promise.resolve({ classId: g6East.id }) }
    );
    expect(deleteConduct.status).toBe(200);
  });

  it('Feature #6: Teacher AI Copilot enforces teacher-only RBAC, scopes context without fee leakage, and supports NDJSON streaming', async () => {
    const moyoCookie = await authCookie('mr.moyo@edupulse.local');
    const adminCookie = await authCookie('admin@edupulse.local');
    const studentCookie = await authCookie('student1@edupulse.local');

    expect(
      (await teacherChatGET(new Request('http://localhost/api/teacher/assistant/chat'))).status
    ).toBe(401);
    for (const badCookie of [adminCookie, studentCookie]) {
      expect(
        (
          await teacherChatGET(
            new Request('http://localhost/api/teacher/assistant/chat', {
              headers: { cookie: badCookie },
            })
          )
        ).status
      ).toBe(403);
    }

    vi.spyOn(aiProviderModule, 'getAIProvider').mockImplementationOnce(() => {
      throw new AIConfigError();
    });
    const res503 = await teacherChatPOST(
      new Request('http://localhost/api/teacher/assistant/chat?stream=1', {
        method: 'POST',
        headers: { cookie: moyoCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'Help me prep today', currentPage: '/teacher/homeroom' }),
      })
    );
    expect(res503.status).toBe(503);

    const moyoRecord = await prisma.user.findUniqueOrThrow({
      where: { id: mrMoyoId },
      select: { passwordHash: true },
    });

    async function* teacherChunks() {
      yield 'Grade 6 East register is ready ';
      yield 'and G6E-MATH has updates.';
    }

    const generateChatStream = vi.fn().mockImplementation(() => teacherChunks());
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: vi.fn(),
      generateChatResponse: vi.fn(),
      generateChatStream,
    });

    const streamRes = await teacherChatPOST(
      new Request('http://localhost/api/teacher/assistant/chat?stream=1', {
        method: 'POST',
        headers: { cookie: moyoCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: 'Summarize my classes and homeroom.',
          currentPage: '/teacher/homeroom',
        }),
      })
    );
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('application/x-ndjson');

    const events = (await streamRes.text())
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as { type: string; assistantMessage?: { id: string } });
    expect(events.map((e) => e.type)).toEqual(['delta', 'delta', 'done']);

    const streamArgs = generateChatStream.mock.calls[0][0] as {
      systemPrompt: string;
      fastMode?: boolean;
    };
    expect(streamArgs.fastMode).toBe(true);
    expect(streamArgs.systemPrompt).toContain('/teacher/homeroom');
    expect(streamArgs.systemPrompt).toContain('G6E-MATH');
    expect(streamArgs.systemPrompt).toContain('Grade 6 East');
    // Ensure zero admin financial/fee data or password hashes leak into Teacher AI context
    expect(streamArgs.systemPrompt).not.toContain('billedCents');
    expect(streamArgs.systemPrompt).not.toContain('ZWG');
    expect(streamArgs.systemPrompt).not.toContain(moyoRecord.passwordHash);

    // GET & DELETE work cleanly
    const getRes = await teacherChatGET(
      new Request('http://localhost/api/teacher/assistant/chat', {
        headers: { cookie: moyoCookie },
      })
    );
    expect((await getRes.json()).messages).toHaveLength(2);

    const delRes = await teacherChatDELETE(
      new Request('http://localhost/api/teacher/assistant/chat', {
        method: 'DELETE',
        headers: { cookie: moyoCookie },
      })
    );
    expect(delRes.status).toBe(200);
    expect((await delRes.json()).deletedCount).toBe(2);
  });
});
