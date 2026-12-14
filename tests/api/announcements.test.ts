import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import { signSessionToken, SESSION_COOKIE_NAME, type Role } from '@/lib/auth/session';
import * as aiProviderModule from '@/lib/ai/provider';
import { AIProviderError } from '@/lib/ai/errors';
import { AnnouncementDraftSchema } from '@/lib/ai/schemas';
import {
  GET as adminAnnouncementsGET,
  POST as adminAnnouncementsPOST,
} from '@/app/api/admin/announcements/route';
import {
  PATCH as adminAnnouncementPATCH,
  DELETE as adminAnnouncementDELETE,
} from '@/app/api/admin/announcements/[announcementId]/route';
import { POST as draftAnnouncementPOST } from '@/app/api/admin/announcements/draft/route';
import { GET as teacherAnnouncementsGET } from '@/app/api/teacher/announcements/route';
import { GET as studentAnnouncementsGET } from '@/app/api/student/announcements/route';

async function authCookie(email: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: user.id, role: user.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

async function authCookieForUser(user: { id: string; role: string }) {
  const token = await signSessionToken({ userId: user.id, role: user.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Announcements API + AI Notice Drafting', () => {
  let testStartTime: Date;
  const createdAnnouncementIds: string[] = [];
  const createdCourseIds: string[] = [];
  const createdClassIds: string[] = [];
  const createdTermIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (createdAnnouncementIds.length > 0) {
      await prisma.announcement.deleteMany({
        where: { id: { in: createdAnnouncementIds } },
      });
    }
    if (createdCourseIds.length > 0) {
      await prisma.course.deleteMany({
        where: { id: { in: createdCourseIds } },
      });
    }
    if (createdClassIds.length > 0) {
      await prisma.classPlacement.deleteMany({
        where: { schoolClassId: { in: createdClassIds } },
      });
      await prisma.schoolClass.deleteMany({
        where: { id: { in: createdClassIds } },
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
      await prisma.studentProfile.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  });

  it('enforces 401 unauthenticated and 403 role guards across all announcement endpoints', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const teacherCookie = await authCookie('mr.moyo@edupulse.local');
    const studentCookie = await authCookie('student1@edupulse.local');

    // 401 unauthenticated
    expect(
      (await adminAnnouncementsGET(new Request('http://localhost/api/admin/announcements'))).status
    ).toBe(401);
    expect(
      (
        await adminAnnouncementsPOST(
          new Request('http://localhost/api/admin/announcements', { method: 'POST' })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await adminAnnouncementPATCH(
          new Request('http://localhost/api/admin/announcements/seed-ann-1', { method: 'PATCH' }),
          { params: Promise.resolve({ announcementId: 'seed-ann-1' }) }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await adminAnnouncementDELETE(
          new Request('http://localhost/api/admin/announcements/seed-ann-1', { method: 'DELETE' }),
          { params: Promise.resolve({ announcementId: 'seed-ann-1' }) }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await draftAnnouncementPOST(
          new Request('http://localhost/api/admin/announcements/draft', { method: 'POST' })
        )
      ).status
    ).toBe(401);
    expect(
      (await teacherAnnouncementsGET(new Request('http://localhost/api/teacher/announcements'))).status
    ).toBe(401);
    expect(
      (await studentAnnouncementsGET(new Request('http://localhost/api/student/announcements'))).status
    ).toBe(401);

    // 403 wrong role on admin endpoints
    for (const cookie of [teacherCookie, studentCookie]) {
      expect(
        (
          await adminAnnouncementsGET(
            new Request('http://localhost/api/admin/announcements', { headers: { cookie } })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await adminAnnouncementsPOST(
            new Request('http://localhost/api/admin/announcements', {
              method: 'POST',
              headers: { cookie, 'content-type': 'application/json' },
              body: JSON.stringify({ title: 'Test', body: 'Test', audience: 'ALL' }),
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await adminAnnouncementPATCH(
            new Request('http://localhost/api/admin/announcements/seed-ann-1', {
              method: 'PATCH',
              headers: { cookie, 'content-type': 'application/json' },
              body: JSON.stringify({ title: 'X' }),
            }),
            { params: Promise.resolve({ announcementId: 'seed-ann-1' }) }
          )
        ).status
      ).toBe(403);
      expect(
        (
          await adminAnnouncementDELETE(
            new Request('http://localhost/api/admin/announcements/seed-ann-1', {
              method: 'DELETE',
              headers: { cookie },
            }),
            { params: Promise.resolve({ announcementId: 'seed-ann-1' }) }
          )
        ).status
      ).toBe(403);
      expect(
        (
          await draftAnnouncementPOST(
            new Request('http://localhost/api/admin/announcements/draft', {
              method: 'POST',
              headers: { cookie, 'content-type': 'application/json' },
              body: JSON.stringify({ topic: 'Test', audience: 'ALL' }),
            })
          )
        ).status
      ).toBe(403);
    }

    // 403 wrong role on teacher/student feeds
    expect(
      (
        await teacherAnnouncementsGET(
          new Request('http://localhost/api/teacher/announcements', {
            headers: { cookie: adminCookie },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await teacherAnnouncementsGET(
          new Request('http://localhost/api/teacher/announcements', {
            headers: { cookie: studentCookie },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await studentAnnouncementsGET(
          new Request('http://localhost/api/student/announcements', {
            headers: { cookie: adminCookie },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await studentAnnouncementsGET(
          new Request('http://localhost/api/student/announcements', {
            headers: { cookie: teacherCookie },
          })
        )
      ).status
    ).toBe(403);
  });

  it('validates audience targeting, lists all (including expired flagged, pinned first), updates, deletes, and writes audit logs', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const grade6East = await prisma.schoolClass.findFirstOrThrow({
      where: { name: 'Grade 6 East', term: { isActive: true } },
    });

    // Validation failures
    const badAudienceRes = await adminAnnouncementsPOST(
      new Request('http://localhost/api/admin/announcements', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Invalid Audience',
          body: 'Should fail',
          audience: 'PARENTS',
        }),
      })
    );
    expect(badAudienceRes.status).toBe(400);

    const missingDivRes = await adminAnnouncementsPOST(
      new Request('http://localhost/api/admin/announcements', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Missing Division',
          body: 'Should fail',
          audience: 'DIVISION',
        }),
      })
    );
    expect(missingDivRes.status).toBe(400);

    const missingClassIdRes = await adminAnnouncementsPOST(
      new Request('http://localhost/api/admin/announcements', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Missing Class',
          body: 'Should fail',
          audience: 'CLASS',
        }),
      })
    );
    expect(missingClassIdRes.status).toBe(400);

    const nonexistentClassRes = await adminAnnouncementsPOST(
      new Request('http://localhost/api/admin/announcements', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Unknown Class',
          body: 'Should fail',
          audience: 'CLASS',
          targetClassId: 'nonexistent-class-id',
        }),
      })
    );
    expect(nonexistentClassRes.status).toBe(404);

    const badDateRes = await adminAnnouncementsPOST(
      new Request('http://localhost/api/admin/announcements', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Bad Expiry',
          body: 'Should fail',
          audience: 'ALL',
          expiresAt: 'not-a-date',
        }),
      })
    );
    expect(badDateRes.status).toBe(400);

    // Create an expired unpinned announcement and a pinned active class announcement
    const expiredRes = await adminAnnouncementsPOST(
      new Request('http://localhost/api/admin/announcements', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Expired Term 2 Notice',
          body: 'This notice has already expired.',
          audience: 'DIVISION',
          targetDivision: 'PRIMARY',
          priority: 'NORMAL',
          isPinned: false,
          expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        }),
      })
    );
    expect(expiredRes.status).toBe(201);
    const expiredBody = await expiredRes.json();
    createdAnnouncementIds.push(expiredBody.announcement.id);
    expect(expiredBody.announcement.isExpired).toBe(true);
    expect(expiredBody.announcement.targetDivision).toBe('PRIMARY');

    const pinnedClassRes = await adminAnnouncementsPOST(
      new Request('http://localhost/api/admin/announcements', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Grade 6 East Science Fair Prep',
          body: 'Bring display boards to Primary Room 101 tomorrow morning.',
          audience: 'CLASS',
          targetClassId: grade6East.id,
          priority: 'URGENT',
          isPinned: true,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        }),
      })
    );
    expect(pinnedClassRes.status).toBe(201);
    const pinnedClassBody = await pinnedClassRes.json();
    createdAnnouncementIds.push(pinnedClassBody.announcement.id);
    expect(pinnedClassBody.announcement.isExpired).toBe(false);
    expect(pinnedClassBody.announcement.targetClass.id).toBe(grade6East.id);

    // Check ANNOUNCEMENT_CREATED audit logs
    const createLogs = await prisma.auditLog.findMany({
      where: {
        action: 'ANNOUNCEMENT_CREATED',
        entityId: { in: [expiredBody.announcement.id, pinnedClassBody.announcement.id] },
      },
    });
    expect(createLogs).toHaveLength(2);

    // Admin GET returns ALL announcements (including expired flagged, ordered isPinned DESC, createdAt DESC)
    const listRes = await adminAnnouncementsGET(
      new Request('http://localhost/api/admin/announcements', {
        headers: { cookie: adminCookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    const list: Array<{
      id: string;
      isPinned: boolean;
      isExpired: boolean;
      createdAt: string;
    }> = listBody.announcements;

    const expiredItem = list.find((a) => a.id === expiredBody.announcement.id);
    const pinnedItem = list.find((a) => a.id === pinnedClassBody.announcement.id);
    expect(expiredItem?.isExpired).toBe(true);
    expect(pinnedItem?.isExpired).toBe(false);

    // Verify ordering: all pinned items come before all unpinned items, and createdAt DESC within each group
    const firstUnpinnedIndex = list.findIndex((a) => !a.isPinned);
    if (firstUnpinnedIndex !== -1) {
      for (let i = firstUnpinnedIndex; i < list.length; i++) {
        expect(list[i].isPinned).toBe(false);
      }
    }
    for (let i = 1; i < list.length; i++) {
      if (list[i - 1].isPinned === list[i].isPinned) {
        expect(new Date(list[i - 1].createdAt).getTime()).toBeGreaterThanOrEqual(
          new Date(list[i].createdAt).getTime()
        );
      }
    }

    // PATCH validation: missing announcement -> 404, empty body -> 400, switching to DIVISION without targetDivision -> 400
    expect(
      (
        await adminAnnouncementPATCH(
          new Request('http://localhost/api/admin/announcements/missing-id', {
            method: 'PATCH',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify({ title: 'Updated' }),
          }),
          { params: Promise.resolve({ announcementId: 'missing-id' }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await adminAnnouncementPATCH(
          new Request(`http://localhost/api/admin/announcements/${pinnedClassBody.announcement.id}`, {
            method: 'PATCH',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ announcementId: pinnedClassBody.announcement.id }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await adminAnnouncementPATCH(
          new Request(`http://localhost/api/admin/announcements/${pinnedClassBody.announcement.id}`, {
            method: 'PATCH',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify({ audience: 'DIVISION' }),
          }),
          { params: Promise.resolve({ announcementId: pinnedClassBody.announcement.id }) }
        )
      ).status
    ).toBe(400);

    // Valid PATCH: switch CLASS -> STUDENTS, clear targetClassId, unpin & update priority
    const patchRes = await adminAnnouncementPATCH(
      new Request(`http://localhost/api/admin/announcements/${pinnedClassBody.announcement.id}`, {
        method: 'PATCH',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'All Scholars Science Fair Prep',
          audience: 'STUDENTS',
          priority: 'IMPORTANT',
          isPinned: false,
          expiresAt: null,
        }),
      }),
      { params: Promise.resolve({ announcementId: pinnedClassBody.announcement.id }) }
    );
    expect(patchRes.status).toBe(200);
    const patchBody = await patchRes.json();
    expect(patchBody.announcement.title).toBe('All Scholars Science Fair Prep');
    expect(patchBody.announcement.audience).toBe('STUDENTS');
    expect(patchBody.announcement.targetClassId).toBeNull();
    expect(patchBody.announcement.targetDivision).toBeNull();
    expect(patchBody.announcement.isPinned).toBe(false);
    expect(patchBody.announcement.expiresAt).toBeNull();

    const updateAudit = await prisma.auditLog.findFirst({
      where: {
        action: 'ANNOUNCEMENT_UPDATED',
        entityId: pinnedClassBody.announcement.id,
      },
    });
    expect(updateAudit).not.toBeNull();

    // DELETE missing -> 404; valid DELETE -> 200 + audit log
    expect(
      (
        await adminAnnouncementDELETE(
          new Request('http://localhost/api/admin/announcements/missing-id', {
            method: 'DELETE',
            headers: { cookie: adminCookie },
          }),
          { params: Promise.resolve({ announcementId: 'missing-id' }) }
        )
      ).status
    ).toBe(404);

    const deleteRes = await adminAnnouncementDELETE(
      new Request(`http://localhost/api/admin/announcements/${expiredBody.announcement.id}`, {
        method: 'DELETE',
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ announcementId: expiredBody.announcement.id }) }
    );
    expect(deleteRes.status).toBe(200);
    const deleteBody = await deleteRes.json();
    expect(deleteBody.deleted).toBe(true);
    expect(deleteBody.announcementId).toBe(expiredBody.announcement.id);
    expect(
      await prisma.announcement.findUnique({ where: { id: expiredBody.announcement.id } })
    ).toBeNull();

    const deleteAudit = await prisma.auditLog.findFirst({
      where: {
        action: 'ANNOUNCEMENT_DELETED',
        entityId: expiredBody.announcement.id,
      },
    });
    expect(deleteAudit).not.toBeNull();
  });

  it('POST /api/admin/announcements/draft handles 503 AI_NOT_CONFIGURED, 502 AI_PROVIDER_ERROR, and returns draft + audit without creating an Announcement row', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const beforeCount = await prisma.announcement.count();

    // 1. Validate AnnouncementDraftSchema
    expect(
      AnnouncementDraftSchema.safeParse({
        title: 'ZIMSEC Registration Reminder',
        body: 'All Form 4 and Upper 6 scholars must confirm entries by Friday.',
        suggestedPriority: 'URGENT',
      }).success
    ).toBe(true);
    expect(
      AnnouncementDraftSchema.safeParse({
        title: 'Invalid',
        body: 'Bad priority',
        suggestedPriority: 'CRITICAL',
      }).success
    ).toBe(false);

    // 2. 503 when AI is unconfigured
    const prevEnv = {
      AI_PROVIDER: process.env.AI_PROVIDER,
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    };
    try {
      delete process.env.AI_PROVIDER;
      delete process.env.GEMINI_API_KEY;
      delete process.env.OPENAI_API_KEY;

      const unconfRes = await draftAnnouncementPOST(
        new Request('http://localhost/api/admin/announcements/draft', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            topic: 'Term 3 ZIMSEC exam registration deadline',
            audience: 'STUDENTS',
          }),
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

    // 3. 502 when upstream AI provider fails
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: vi.fn().mockRejectedValue(new AIProviderError('Upstream timeout')),
      generateChatResponse: vi.fn(),
    });

    const errRes = await draftAnnouncementPOST(
      new Request('http://localhost/api/admin/announcements/draft', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: 'Term 3 Parents Consultation Day',
          audience: 'ALL',
          priority: 'IMPORTANT',
          tone: 'formal and welcoming',
        }),
      })
    );
    expect(errRes.status).toBe(502);
    expect((await errRes.json()).code).toBe('AI_PROVIDER_ERROR');

    // 4. Success: returns { draft, provider, model }, includes exact JSON field names in systemPrompt, records AI_ANNOUNCEMENT_DRAFTED, creates 0 Announcement rows
    const draftPayload = {
      title: 'Term 3 Parents & Guardians Consultation Day',
      body: 'Parents and guardians of Grade 1 to Upper 6 scholars are invited to meet class and subject teachers this Saturday from 08:00 to 13:00.',
      suggestedPriority: 'IMPORTANT' as const,
    };
    const generateMock = vi.fn().mockResolvedValue(draftPayload);
    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'openai',
      modelName: 'gpt-4o-mini',
      generateStructuredJSON: generateMock,
      generateChatResponse: vi.fn(),
    });

    const okRes = await draftAnnouncementPOST(
      new Request('http://localhost/api/admin/announcements/draft', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: 'Term 3 Parents Consultation Day',
          audience: 'ALL',
          priority: 'IMPORTANT',
          tone: 'warm and formal',
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody).toEqual({
      draft: draftPayload,
      provider: 'openai',
      model: 'gpt-4o-mini',
    });

    // Verify systemPrompt specifies the exact JSON field names
    expect(generateMock).toHaveBeenCalledTimes(1);
    const callArg = generateMock.mock.calls[0][0];
    expect(callArg.systemPrompt).toContain('"title"');
    expect(callArg.systemPrompt).toContain('"body"');
    expect(callArg.systemPrompt).toContain('"suggestedPriority"');
    expect(callArg.systemPrompt).toContain('NORMAL');
    expect(callArg.systemPrompt).toContain('IMPORTANT');
    expect(callArg.systemPrompt).toContain('URGENT');
    expect(callArg.schema).toBe(AnnouncementDraftSchema);

    // Verify no Announcement row created
    expect(await prisma.announcement.count()).toBe(beforeCount);

    // Verify AI_ANNOUNCEMENT_DRAFTED audit log recorded
    const draftAudit = await prisma.auditLog.findFirst({
      where: {
        action: 'AI_ANNOUNCEMENT_DRAFTED',
        createdAt: { gte: testStartTime },
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(draftAudit).not.toBeNull();
    const metadata = JSON.parse(draftAudit!.metadataJson);
    expect(metadata.provider).toBe('openai');
    expect(metadata.model).toBe('gpt-4o-mini');
    expect(metadata.audience).toBe('ALL');
  });

  it('GET /api/teacher/announcements matches homeroom classes AND subject courses in active term, excludes expired, student-only, other divisions/classes, and inactive-term classes', async () => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@edupulse.local' } });
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const mrMoyo = await prisma.user.findUniqueOrThrow({ where: { email: 'mr.moyo@edupulse.local' } });
    const passwordHash = await bcrypt.hash('TempPass123!', 10);

    // Create two fresh teachers so we can isolate homeroom-only vs course-only matching cleanly
    const teacherHomeroomOnly = await prisma.user.create({
      data: {
        email: `homeroom-only-${Date.now()}@edupulse.local`,
        name: 'Mrs. Chipo Homeroom',
        role: 'TEACHER',
        isActive: true,
        passwordHash,
      },
    });
    createdUserIds.push(teacherHomeroomOnly.id);

    const teacherCourseOnly = await prisma.user.create({
      data: {
        email: `course-only-${Date.now()}@edupulse.local`,
        name: 'Mr. Tapiwa Subject',
        role: 'TEACHER',
        isActive: true,
        passwordHash,
      },
    });
    createdUserIds.push(teacherCourseOnly.id);

    // Create an inactive past term to confirm inactive-term classes/courses do NOT match
    const inactiveTerm = await prisma.term.create({
      data: {
        name: 'Term 2 2026 (Test)',
        academicYear: 2026,
        termNumber: 99,
        startDate: new Date('2026-05-01T00:00:00Z'),
        endDate: new Date('2026-08-01T00:00:00Z'),
        isActive: false,
      },
    });
    createdTermIds.push(inactiveTerm.id);

    // Active-term PRIMARY homeroom class for teacherHomeroomOnly (she teaches 0 courses in it!)
    const primaryHomeroomClass = await prisma.schoolClass.create({
      data: {
        name: `Grade 5 West ${Date.now()}`,
        level: 'GRADE_5',
        division: 'PRIMARY',
        stream: 'West',
        termId: activeTerm.id,
        classTeacherId: teacherHomeroomOnly.id,
        capacity: 35,
      },
    });
    createdClassIds.push(primaryHomeroomClass.id);

    // Active-term SECONDARY class where mr.moyo is classTeacherId, and teacherCourseOnly teaches 1 subject course
    const secondarySubjectClass = await prisma.schoolClass.create({
      data: {
        name: `Form 3 North ${Date.now()}`,
        level: 'FORM_3',
        division: 'SECONDARY',
        stream: 'North',
        termId: activeTerm.id,
        classTeacherId: mrMoyo.id,
        capacity: 35,
      },
    });
    createdClassIds.push(secondarySubjectClass.id);

    // Unrelated active-term SECONDARY class (Form 2A)
    const form2a = await prisma.schoolClass.findFirstOrThrow({
      where: { name: 'Form 2A', term: { isActive: true } },
    });

    // Course in secondarySubjectClass owned by teacherCourseOnly
    const secCourse = await prisma.course.create({
      data: {
        code: `F3N-GEO-${Date.now()}`,
        title: 'Form 3 Geography',
        subjectName: 'Geography',
        department: 'Humanities',
        description: 'ZIMSEC Form 3 Geography',
        termId: activeTerm.id,
        teacherId: teacherCourseOnly.id,
        schoolClassId: secondarySubjectClass.id,
        isCompulsory: false,
      },
    });
    createdCourseIds.push(secCourse.id);

    // Inactive-term SECONDARY class where teacherHomeroomOnly was classTeacherId â€” must NOT grant SECONDARY access!
    const pastSecondaryClass = await prisma.schoolClass.create({
      data: {
        name: `Form 1 Past ${Date.now()}`,
        level: 'FORM_1',
        division: 'SECONDARY',
        stream: 'Past',
        termId: inactiveTerm.id,
        classTeacherId: teacherHomeroomOnly.id,
        capacity: 35,
      },
    });
    createdClassIds.push(pastSecondaryClass.id);

    const futureExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const pastExpiry = new Date(Date.now() - 60 * 60 * 1000);

    const [annStudents, annExpiredTeachers, annPrimaryDiv, annPrimaryClass, annSecClass, annForm2a, annPastClass] =
      await Promise.all([
        prisma.announcement.create({
          data: {
            title: 'Students Only Assembly',
            body: 'Students only.',
            audience: 'STUDENTS',
            priority: 'NORMAL',
            isPinned: false,
            expiresAt: futureExpiry,
            publishedById: admin.id,
          },
        }),
        prisma.announcement.create({
          data: {
            title: 'Expired Staff Notice',
            body: 'Expired.',
            audience: 'TEACHERS',
            priority: 'URGENT',
            isPinned: true,
            expiresAt: pastExpiry,
            publishedById: admin.id,
          },
        }),
        prisma.announcement.create({
          data: {
            title: 'Primary Division Sports Day',
            body: 'Grade 1-7 teachers report at 07:30.',
            audience: 'DIVISION',
            targetDivision: 'PRIMARY',
            priority: 'IMPORTANT',
            isPinned: false,
            expiresAt: futureExpiry,
            publishedById: admin.id,
          },
        }),
        prisma.announcement.create({
          data: {
            title: 'Homeroom Class Register Audit',
            body: 'Complete register check.',
            audience: 'CLASS',
            targetClassId: primaryHomeroomClass.id,
            priority: 'NORMAL',
            isPinned: true,
            expiresAt: futureExpiry,
            publishedById: admin.id,
          },
        }),
        prisma.announcement.create({
          data: {
            title: 'Form 3 North Field Trip',
            body: 'Prepare subject packs.',
            audience: 'CLASS',
            targetClassId: secondarySubjectClass.id,
            priority: 'IMPORTANT',
            isPinned: false,
            expiresAt: futureExpiry,
            publishedById: admin.id,
          },
        }),
        prisma.announcement.create({
          data: {
            title: 'Form 2A Stream Notice',
            body: 'Form 2A only.',
            audience: 'CLASS',
            targetClassId: form2a.id,
            priority: 'NORMAL',
            isPinned: false,
            expiresAt: futureExpiry,
            publishedById: admin.id,
          },
        }),
        prisma.announcement.create({
          data: {
            title: 'Past Term Class Notice',
            body: 'Inactive term class.',
            audience: 'CLASS',
            targetClassId: pastSecondaryClass.id,
            priority: 'NORMAL',
            isPinned: false,
            expiresAt: futureExpiry,
            publishedById: admin.id,
          },
        }),
      ]);

    createdAnnouncementIds.push(
      annStudents.id,
      annExpiredTeachers.id,
      annPrimaryDiv.id,
      annPrimaryClass.id,
      annSecClass.id,
      annForm2a.id,
      annPastClass.id
    );

    // 1. teacherHomeroomOnly (active PRIMARY homeroom only):
    //    Sees: ALL (seed-ann-1), TEACHERS (seed-ann-2), PRIMARY division (annPrimaryDiv), PRIMARY homeroom class (annPrimaryClass)
    //    Does NOT see: STUDENTS (annStudents), expired (annExpiredTeachers), SECONDARY division (seed-ann-3), secondarySubjectClass (annSecClass), form2a (annForm2a), inactive-term class (annPastClass)
    const homeroomCookie = await authCookieForUser(teacherHomeroomOnly);
    const homeroomRes = await teacherAnnouncementsGET(
      new Request('http://localhost/api/teacher/announcements', {
        headers: { cookie: homeroomCookie },
      })
    );
    expect(homeroomRes.status).toBe(200);
    const homeroomIds = (await homeroomRes.json()).announcements.map((a: { id: string }) => a.id);

    expect(homeroomIds).toContain('seed-ann-1'); // ALL
    expect(homeroomIds).toContain('seed-ann-2'); // TEACHERS
    expect(homeroomIds).toContain(annPrimaryDiv.id);
    expect(homeroomIds).toContain(annPrimaryClass.id);

    expect(homeroomIds).not.toContain(annStudents.id);
    expect(homeroomIds).not.toContain(annExpiredTeachers.id);
    expect(homeroomIds).not.toContain('seed-ann-3'); // SECONDARY division
    expect(homeroomIds).not.toContain(annSecClass.id);
    expect(homeroomIds).not.toContain(annForm2a.id);
    expect(homeroomIds).not.toContain(annPastClass.id);

    // 2. teacherCourseOnly (teaches active-term course in secondarySubjectClass, not homeroom):
    //    Sees: ALL, TEACHERS, SECONDARY division (seed-ann-3), secondarySubjectClass (annSecClass)
    //    Does NOT see: PRIMARY division (annPrimaryDiv), primaryHomeroomClass (annPrimaryClass), form2a (annForm2a)
    const courseCookie = await authCookieForUser(teacherCourseOnly);
    const courseRes = await teacherAnnouncementsGET(
      new Request('http://localhost/api/teacher/announcements', {
        headers: { cookie: courseCookie },
      })
    );
    expect(courseRes.status).toBe(200);
    const courseIds = (await courseRes.json()).announcements.map((a: { id: string }) => a.id);

    expect(courseIds).toContain('seed-ann-1'); // ALL
    expect(courseIds).toContain('seed-ann-2'); // TEACHERS
    expect(courseIds).toContain('seed-ann-3'); // SECONDARY division
    expect(courseIds).toContain(annSecClass.id);

    expect(courseIds).not.toContain(annStudents.id);
    expect(courseIds).not.toContain(annExpiredTeachers.id);
    expect(courseIds).not.toContain(annPrimaryDiv.id);
    expect(courseIds).not.toContain(annPrimaryClass.id);
    expect(courseIds).not.toContain(annForm2a.id);
  });

  it('GET /api/student/announcements matches ALL, STUDENTS, student division (via profile/placement), and active ClassPlacement.schoolClassId, excluding expired & teacher-only', async () => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@edupulse.local' } });
    const grade6East = await prisma.schoolClass.findFirstOrThrow({
      where: { name: 'Grade 6 East', term: { isActive: true } },
    });
    const form2a = await prisma.schoolClass.findFirstOrThrow({
      where: { name: 'Form 2A', term: { isActive: true } },
    });

    const futureExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const pastExpiry = new Date(Date.now() - 60 * 60 * 1000);

    const [annStudents, annExpiredStudent, annPrimaryDiv, annG6eClass, annForm2aClass] =
      await Promise.all([
        prisma.announcement.create({
          data: {
            title: 'Uniform & Assembly Reminder',
            body: 'Full winter uniform on Monday.',
            audience: 'STUDENTS',
            priority: 'IMPORTANT',
            isPinned: false,
            expiresAt: futureExpiry,
            publishedById: admin.id,
          },
        }),
        prisma.announcement.create({
          data: {
            title: 'Expired Student Notice',
            body: 'Should not appear.',
            audience: 'STUDENTS',
            priority: 'URGENT',
            isPinned: true,
            expiresAt: pastExpiry,
            publishedById: admin.id,
          },
        }),
        prisma.announcement.create({
          data: {
            title: 'Primary Division Reading Week',
            body: 'All Grade 1 to Grade 7 scholars.',
            audience: 'DIVISION',
            targetDivision: 'PRIMARY',
            priority: 'NORMAL',
            isPinned: false,
            expiresAt: futureExpiry,
            publishedById: admin.id,
          },
        }),
        prisma.announcement.create({
          data: {
            title: 'Grade 6 East Excursion Form',
            body: 'Return signed forms to Mr. Moyo.',
            audience: 'CLASS',
            targetClassId: grade6East.id,
            priority: 'URGENT',
            isPinned: true,
            expiresAt: futureExpiry,
            publishedById: admin.id,
          },
        }),
        prisma.announcement.create({
          data: {
            title: 'Form 2A Science Lab Safety',
            body: 'Bring lab coats on Tuesday.',
            audience: 'CLASS',
            targetClassId: form2a.id,
            priority: 'NORMAL',
            isPinned: false,
            expiresAt: futureExpiry,
            publishedById: admin.id,
          },
        }),
      ]);

    createdAnnouncementIds.push(
      annStudents.id,
      annExpiredStudent.id,
      annPrimaryDiv.id,
      annG6eClass.id,
      annForm2aClass.id
    );

    // student1 (Grade 6 East, PRIMARY)
    const student1Cookie = await authCookie('student1@edupulse.local');
    const s1Res = await studentAnnouncementsGET(
      new Request('http://localhost/api/student/announcements', {
        headers: { cookie: student1Cookie },
      })
    );
    expect(s1Res.status).toBe(200);
    const s1List: Array<{ id: string; isPinned: boolean; isExpired: boolean }> = (
      await s1Res.json()
    ).announcements;
    const s1Ids = s1List.map((a) => a.id);

    expect(s1Ids).toContain('seed-ann-1'); // ALL
    expect(s1Ids).toContain(annStudents.id);
    expect(s1Ids).toContain(annPrimaryDiv.id);
    expect(s1Ids).toContain(annG6eClass.id);

    expect(s1Ids).not.toContain('seed-ann-2'); // TEACHERS
    expect(s1Ids).not.toContain('seed-ann-3'); // SECONDARY division
    expect(s1Ids).not.toContain(annExpiredStudent.id);
    expect(s1Ids).not.toContain(annForm2aClass.id);

    // Verify pinned items come first
    expect(s1List.every((a) => !a.isExpired)).toBe(true);
    const firstUnpinned = s1List.findIndex((a) => !a.isPinned);
    if (firstUnpinned !== -1) {
      expect(s1List.slice(firstUnpinned).every((a) => !a.isPinned)).toBe(true);
    }

    // student5 (Form 2A, SECONDARY)
    const student5Cookie = await authCookie('student5@edupulse.local');
    const s5Res = await studentAnnouncementsGET(
      new Request('http://localhost/api/student/announcements', {
        headers: { cookie: student5Cookie },
      })
    );
    expect(s5Res.status).toBe(200);
    const s5Ids = (await s5Res.json()).announcements.map((a: { id: string }) => a.id);

    expect(s5Ids).toContain('seed-ann-1'); // ALL
    expect(s5Ids).toContain(annStudents.id);
    expect(s5Ids).toContain('seed-ann-3'); // SECONDARY division
    expect(s5Ids).toContain(annForm2aClass.id);

    expect(s5Ids).not.toContain('seed-ann-2'); // TEACHERS
    expect(s5Ids).not.toContain(annPrimaryDiv.id);
    expect(s5Ids).not.toContain(annG6eClass.id);
    expect(s5Ids).not.toContain(annExpiredStudent.id);

    // Unplaced student with StudentProfile.gradeLevel = FORM_1 (SECONDARY) still sees SECONDARY division
    const passwordHash = await bcrypt.hash('TempPass123!', 10);
    const unplacedStudent = await prisma.user.create({
      data: {
        email: `unplaced-${Date.now()}@edupulse.local`,
        name: 'Tinashe Unplaced',
        role: 'STUDENT',
        isActive: true,
        passwordHash,
        studentProfile: {
          create: {
            studentNumber: `ZIM-TMP-${Date.now()}`,
            gradeLevel: 'FORM_1',
            scholarType: 'DAY',
            academicStatus: 'ACTIVE',
          },
        },
      },
    });
    createdUserIds.push(unplacedStudent.id);

    const unplacedCookie = await authCookieForUser(unplacedStudent);
    const unplacedRes = await studentAnnouncementsGET(
      new Request('http://localhost/api/student/announcements', {
        headers: { cookie: unplacedCookie },
      })
    );
    expect(unplacedRes.status).toBe(200);
    const unplacedIds = (await unplacedRes.json()).announcements.map((a: { id: string }) => a.id);
    expect(unplacedIds).toContain('seed-ann-1');
    expect(unplacedIds).toContain(annStudents.id);
    expect(unplacedIds).toContain('seed-ann-3'); // SECONDARY via StudentProfile.gradeLevel
    expect(unplacedIds).not.toContain(annPrimaryDiv.id);
    expect(unplacedIds).not.toContain(annG6eClass.id);
    expect(unplacedIds).not.toContain(annForm2aClass.id);
  });
});
