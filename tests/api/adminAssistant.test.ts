import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import {
  DELETE as adminChatDELETE,
  GET as adminChatGET,
  POST as adminChatPOST,
} from '@/app/api/admin/assistant/chat/route';
import { AIConfigError } from '@/lib/ai/errors';
import * as aiProviderModule from '@/lib/ai/provider';
import { SESSION_COOKIE_NAME, signSessionToken, type Role } from '@/lib/auth/session';
import { prisma } from '@/lib/db';

async function authCookie(email: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: user.id, role: user.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Admin AI Assistant Chat API', () => {
  let testStartTime: Date;
  let adminId: string;

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: 'admin@edupulse.local' },
    });
    adminId = admin.id;
    await prisma.adminChatMessage.deleteMany({ where: { adminId } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.adminChatMessage.deleteMany({ where: { adminId } });
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });
  });

  it('enforces 401 unauthenticated and 403 role guards on GET, POST, and DELETE', async () => {
    const teacherCookie = await authCookie('mr.moyo@edupulse.local');
    const studentCookie = await authCookie('student1@edupulse.local');

    expect(
      (await adminChatGET(new Request('http://localhost/api/admin/assistant/chat'))).status
    ).toBe(401);
    expect(
      (
        await adminChatPOST(
          new Request('http://localhost/api/admin/assistant/chat', { method: 'POST' })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await adminChatDELETE(
          new Request('http://localhost/api/admin/assistant/chat', { method: 'DELETE' })
        )
      ).status
    ).toBe(401);

    for (const cookie of [teacherCookie, studentCookie]) {
      expect(
        (
          await adminChatGET(
            new Request('http://localhost/api/admin/assistant/chat', {
              headers: { cookie },
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await adminChatPOST(
            new Request('http://localhost/api/admin/assistant/chat', {
              method: 'POST',
              headers: { cookie, 'content-type': 'application/json' },
              body: JSON.stringify({ message: 'Hello' }),
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await adminChatDELETE(
            new Request('http://localhost/api/admin/assistant/chat', {
              method: 'DELETE',
              headers: { cookie },
            })
          )
        ).status
      ).toBe(403);
    }
  });

  it('returns 503 AI_NOT_CONFIGURED without saving stray messages when no AI key is configured', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    vi.spyOn(aiProviderModule, 'getAIProvider').mockImplementation(() => {
      throw new AIConfigError();
    });

    const beforeCount = await prisma.adminChatMessage.count({ where: { adminId } });

    const res = await adminChatPOST(
      new Request('http://localhost/api/admin/assistant/chat', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: 'Summarize USD and ZWG fees',
          currentPage: '/admin/fees',
        }),
      })
    );

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe('AI_NOT_CONFIGURED');

    const afterCount = await prisma.adminChatMessage.count({ where: { adminId } });
    expect(afterCount).toBe(beforeCount);
  });

  it('validates input, grounds system prompt in live Zimbabwean school context without Submission.content, persists chat, and clears history', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');

    // Empty message -> 400
    const badRes = await adminChatPOST(
      new Request('http://localhost/api/admin/assistant/chat', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ message: '   ' }),
      })
    );
    expect(badRes.status).toBe(400);

    // Pick a seeded submission content string and passwordHash to assert privacy exclusion
    const sampleSubmission = await prisma.submission.findFirst({
      where: { content: { not: '' } },
      select: { content: true },
    });
    const adminRecord = await prisma.user.findUniqueOrThrow({
      where: { id: adminId },
      select: { passwordHash: true },
    });

    const generateChatResponse = vi
      .fn()
      .mockResolvedValue(
        'Term 3 2026 shows active USD and ZWG ledgers kept separate. Review pending approvals in /admin/approvals.'
      );

    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: vi.fn(),
      generateChatResponse,
    });

    const postRes = await adminChatPOST(
      new Request('http://localhost/api/admin/assistant/chat', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: 'Brief me on USD vs ZWG fees and approvals.',
          currentPage: '/admin/fees',
        }),
      })
    );

    expect(postRes.status).toBe(200);
    const postBody = await postRes.json();
    expect(postBody.userMessage.role).toBe('USER');
    expect(postBody.userMessage.content).toBe('Brief me on USD vs ZWG fees and approvals.');
    expect(postBody.assistantMessage.role).toBe('ASSISTANT');
    expect(postBody.assistantMessage.content).toContain('Term 3 2026');

    expect(generateChatResponse).toHaveBeenCalledTimes(1);
    const callArgs = generateChatResponse.mock.calls[0][0] as {
      systemPrompt: string;
      history: aiProviderModule.ChatHistoryTurn[];
      userMessage: string;
      fastMode?: boolean;
    };
    expect(callArgs.fastMode).toBe(true);
    expect(callArgs.systemPrompt).toContain('/admin/fees');
    expect(callArgs.systemPrompt).toContain('Term 3 2026');
    expect(callArgs.systemPrompt).toContain('Grade 6 East');
    expect(callArgs.systemPrompt).toMatch(/"currency":\s*"USD"/);
    expect(callArgs.systemPrompt).toMatch(/"currency":\s*"ZWG"/);
    expect(callArgs.systemPrompt).not.toContain(adminRecord.passwordHash);
    if (sampleSubmission && sampleSubmission.content.trim().length > 10) {
      expect(callArgs.systemPrompt).not.toContain(sampleSubmission.content);
    }

    // Verify GET returns chronological history
    const getRes = await adminChatGET(
      new Request('http://localhost/api/admin/assistant/chat', {
        headers: { cookie: adminCookie },
      })
    );
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    expect(getBody.messages).toHaveLength(2);
    expect(getBody.messages[0].role).toBe('USER');
    expect(getBody.messages[1].role).toBe('ASSISTANT');

    // Verify AI_ADMIN_CHAT audit log
    const chatAudit = await prisma.auditLog.findFirst({
      where: {
        action: 'AI_ADMIN_CHAT',
        entityId: postBody.assistantMessage.id,
      },
    });
    expect(chatAudit).not.toBeNull();

    // Verify DELETE clears messages and writes AI_ADMIN_CHAT_CLEARED audit log
    const deleteRes = await adminChatDELETE(
      new Request('http://localhost/api/admin/assistant/chat', {
        method: 'DELETE',
        headers: { cookie: adminCookie },
      })
    );
    expect(deleteRes.status).toBe(200);
    const deleteBody = await deleteRes.json();
    expect(deleteBody.cleared).toBe(true);
    expect(deleteBody.deletedCount).toBe(2);

    const getAfterClear = await adminChatGET(
      new Request('http://localhost/api/admin/assistant/chat', {
        headers: { cookie: adminCookie },
      })
    );
    expect((await getAfterClear.json()).messages).toHaveLength(0);

    const clearAudit = await prisma.auditLog.findFirst({
      where: {
        action: 'AI_ADMIN_CHAT_CLEARED',
        entityId: adminId,
      },
    });
    expect(clearAudit).not.toBeNull();
  });

  it('streams NDJSON delta + done events on ?stream=1, persists messages, and writes audit log', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');

    async function* mockChunks() {
      yield 'Active term is ';
      yield 'Term 3 2026.';
    }

    vi.spyOn(aiProviderModule, 'getAIProvider').mockReturnValue({
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructuredJSON: vi.fn(),
      generateChatResponse: vi.fn(),
      generateChatStream: vi.fn().mockImplementation(() => mockChunks()),
    });

    const streamRes = await adminChatPOST(
      new Request('http://localhost/api/admin/assistant/chat?stream=1', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: 'Which term is active?',
          currentPage: '/admin',
        }),
      })
    );

    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('application/x-ndjson');

    const rawText = await streamRes.text();
    const events = rawText
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as {
        type: string;
        text?: string;
        assistantMessage?: { id: string; content: string };
      });

    expect(events.map((e) => e.type)).toEqual(['delta', 'delta', 'done']);
    expect(events[0].text).toBe('Active term is ');
    expect(events[1].text).toBe('Term 3 2026.');
    expect(events[2].assistantMessage?.content).toBe('Active term is Term 3 2026.');

    const savedAudit = await prisma.auditLog.findFirst({
      where: {
        action: 'AI_ADMIN_CHAT',
        entityId: events[2].assistantMessage!.id,
      },
    });
    expect(savedAudit).not.toBeNull();
  });
});
