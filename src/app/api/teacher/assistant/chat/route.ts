import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createNdjsonChatStream } from '@/lib/ai/ndjsonStream';
import { type AIProvider, type ChatHistoryTurn, getAIProvider } from '@/lib/ai/provider';
import { writeAuditLog } from '@/lib/audit';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import {
  buildTeacherAssistantContext,
  buildTeacherAssistantSystemPrompt,
} from '@/lib/teacher/assistantContext';
import { parseJsonBody } from '@/lib/teacher/helpers';

const teacherChatRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Message is required')
    .max(4000, 'Message must be at most 4,000 characters'),
  currentPage: z.string().trim().max(200).optional(),
});

const TEACHER_CHAT_MESSAGE_SELECT = {
  id: true,
  teacherId: true,
  role: true,
  content: true,
  createdAt: true,
} as const;

async function saveTeacherConversationTurn(params: {
  teacherId: string;
  userText: string;
  assistantText: string;
  currentPage: string;
  provider: Pick<AIProvider, 'providerName' | 'modelName'>;
}) {
  const userCreatedAt = new Date();
  const assistantCreatedAt = new Date(userCreatedAt.getTime() + 1);

  const [userMessage, assistantMessage] = await prisma.$transaction([
    prisma.teacherChatMessage.create({
      data: {
        teacherId: params.teacherId,
        role: 'USER',
        content: params.userText,
        createdAt: userCreatedAt,
      },
      select: TEACHER_CHAT_MESSAGE_SELECT,
    }),
    prisma.teacherChatMessage.create({
      data: {
        teacherId: params.teacherId,
        role: 'ASSISTANT',
        content: params.assistantText,
        createdAt: assistantCreatedAt,
      },
      select: TEACHER_CHAT_MESSAGE_SELECT,
    }),
  ]);

  await writeAuditLog({
    actorId: params.teacherId,
    action: 'AI_TEACHER_CHAT',
    entityType: 'TeacherChatMessage',
    entityId: assistantMessage.id,
    metadata: {
      userMessageId: userMessage.id,
      currentPage: params.currentPage,
      provider: params.provider.providerName,
      model: params.provider.modelName,
    },
  });

  return { userMessage, assistantMessage };
}

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);

    const recentDesc = await prisma.teacherChatMessage.findMany({
      where: { teacherId: teacher.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 40,
      select: TEACHER_CHAT_MESSAGE_SELECT,
    });

    return NextResponse.json({
      messages: recentDesc.reverse(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = teacherChatRequestSchema.parse(rawBody);
    const provider = getAIProvider();

    const url = new URL(req.url);
    const wantsStream =
      url.searchParams.get('stream') === '1' ||
      (req.headers.get('accept') ?? '').includes('application/x-ndjson');

    const [context, recentHistoryDesc] = await Promise.all([
      buildTeacherAssistantContext(teacher, parsed.currentPage),
      prisma.teacherChatMessage.findMany({
        where: { teacherId: teacher.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 10,
        select: {
          role: true,
          content: true,
        },
      }),
    ]);

    const history: ChatHistoryTurn[] = recentHistoryDesc
      .reverse()
      .map((turn) => ({
        role: turn.role === 'ASSISTANT' ? 'ASSISTANT' : 'USER',
        content: turn.content,
      }));

    const systemPrompt = buildTeacherAssistantSystemPrompt(context);

    if (wantsStream && provider.generateChatStream) {
      const streamIterable = provider.generateChatStream({
        systemPrompt,
        history,
        userMessage: parsed.message,
        fastMode: true,
      });

      const readable = createNdjsonChatStream({
        streamIterable,
        persistTurn: (assistantText) =>
          saveTeacherConversationTurn({
            teacherId: teacher.id,
            userText: parsed.message,
            assistantText,
            currentPage: context.currentPage.path,
            provider,
          }),
      });

      return new Response(readable, {
        status: 200,
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
        },
      });
    }

    const assistantContent = await provider.generateChatResponse({
      systemPrompt,
      history,
      userMessage: parsed.message,
      fastMode: true,
    });

    const saved = await saveTeacherConversationTurn({
      teacherId: teacher.id,
      userText: parsed.message,
      assistantText: assistantContent,
      currentPage: context.currentPage.path,
      provider,
    });

    return NextResponse.json(saved);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);

    const { count } = await prisma.teacherChatMessage.deleteMany({
      where: { teacherId: teacher.id },
    });

    await writeAuditLog({
      actorId: teacher.id,
      action: 'AI_TEACHER_CHAT_CLEARED',
      entityType: 'TeacherChatMessage',
      entityId: teacher.id,
      metadata: {
        deletedCount: count,
      },
    });

    return NextResponse.json({
      cleared: true,
      deletedCount: count,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
