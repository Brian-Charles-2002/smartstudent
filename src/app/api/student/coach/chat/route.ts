import { NextResponse } from 'next/server';
import { z } from 'zod';
import { AIProviderError } from '@/lib/ai/errors';
import { type AIProvider, type ChatHistoryTurn, getAIProvider } from '@/lib/ai/provider';
import { computeStudentProgressSnapshot } from '@/lib/analytics/studentMetrics';
import { writeAuditLog } from '@/lib/audit';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import {
  buildTargetFeasibilitySummary,
  parseJsonBody,
} from '@/lib/student/helpers';

const chatRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Message is required')
    .max(4000, 'Message must be at most 4,000 characters'),
  currentPage: z.string().trim().max(200).optional(),
});

const MESSAGE_SELECT = {
  id: true,
  studentId: true,
  role: true,
  content: true,
  createdAt: true,
} as const;

async function saveStudentConversationTurn(params: {
  studentId: string;
  userText: string;
  assistantText: string;
  currentPage?: string;
  provider: Pick<AIProvider, 'providerName' | 'modelName'>;
}) {
  const userCreatedAt = new Date();
  const assistantCreatedAt = new Date(userCreatedAt.getTime() + 1);

  const [userMessage, assistantMessage] = await prisma.$transaction([
    prisma.studyCoachMessage.create({
      data: {
        studentId: params.studentId,
        role: 'USER',
        content: params.userText,
        createdAt: userCreatedAt,
      },
      select: MESSAGE_SELECT,
    }),
    prisma.studyCoachMessage.create({
      data: {
        studentId: params.studentId,
        role: 'ASSISTANT',
        content: params.assistantText,
        createdAt: assistantCreatedAt,
      },
      select: MESSAGE_SELECT,
    }),
  ]);

  await writeAuditLog({
    actorId: params.studentId,
    action: 'AI_COACH_CHAT',
    entityType: 'StudyCoachMessage',
    entityId: assistantMessage.id,
    metadata: {
      userMessageId: userMessage.id,
      ...(params.currentPage ? { currentPage: params.currentPage } : {}),
      provider: params.provider.providerName,
      model: params.provider.modelName,
    },
  });

  return { userMessage, assistantMessage };
}

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);

    const recentDesc = await prisma.studyCoachMessage.findMany({
      where: { studentId: student.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 30,
      select: MESSAGE_SELECT,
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
    const student = await requireRole(['STUDENT'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = chatRequestSchema.parse(rawBody);
    const provider = getAIProvider();

    const url = new URL(req.url);
    const wantsStream =
      url.searchParams.get('stream') === '1' ||
      (req.headers.get('accept') ?? '').includes('application/x-ndjson');

    const [snapshot, recentHistoryDesc] = await Promise.all([
      computeStudentProgressSnapshot(student.id),
      prisma.studyCoachMessage.findMany({
        where: { studentId: student.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 14,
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

    const feasibilitySummary = buildTargetFeasibilitySummary(snapshot);
    const currentPageLine = parsed.currentPage
      ? `Current portal page: ${parsed.currentPage}`
      : 'Current portal page: /student/coach';

    const systemPrompt = [
      `You are an AI Personal Study Coach advising Zimbabwean school pupil ${snapshot.studentName} (${snapshot.studentEmail}).`,
      currentPageLine,
      'Ground every answer strictly in the live StudentProgressSnapshot and target-grade feasibility numbers below.',
      'When asked about target grades or weak areas, cite exact course codes, effective averages, remaining weights, required averages on remaining work, and topic scores from the data.',
      'Do not fabricate courses, grades, assignments, or deadlines.',
      'When helpful, reference exact clickable student portal routes in backticks such as `/student/assignments`, `/student/report-card`, `/student/coach`, `/student/schedule`, `/student/requests`, `/student/fees`, or `/student/courses/<courseId>`.',
      'Keep replies concise, encouraging, well-structured, and free of redundant filler.',
      '',
      'Target-Grade Feasibility Math:',
      feasibilitySummary,
      '',
      'Live StudentProgressSnapshot JSON:',
      JSON.stringify(snapshot, null, 2),
    ].join('\n');

    if (wantsStream && provider.generateChatStream) {
      const streamIterable = provider.generateChatStream({
        systemPrompt,
        history,
        userMessage: parsed.message,
        fastMode: true,
      });

      const encoder = new TextEncoder();
      const readable = new ReadableStream<Uint8Array>({
        async start(controller) {
          const emit = (payload: Record<string, unknown>) => {
            controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
          };

          try {
            let fullText = '';
            for await (const delta of streamIterable) {
              if (delta.length > 0) {
                fullText += delta;
                emit({ type: 'delta', text: delta });
              }
            }

            const assistantText = fullText.trim();
            if (!assistantText) {
              throw new AIProviderError('AI provider returned an empty chat response.');
            }

            const saved = await saveStudentConversationTurn({
              studentId: student.id,
              userText: parsed.message,
              assistantText,
              currentPage: parsed.currentPage,
              provider,
            });

            emit({
              type: 'done',
              userMessage: saved.userMessage,
              assistantMessage: saved.assistantMessage,
            });
          } catch (err) {
            const code =
              err instanceof AIProviderError ? err.code : 'AI_PROVIDER_ERROR';
            const message =
              err instanceof Error ? err.message : 'AI streaming request failed.';
            emit({ type: 'error', code, error: message });
          } finally {
            controller.close();
          }
        },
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

    const saved = await saveStudentConversationTurn({
      studentId: student.id,
      userText: parsed.message,
      assistantText: assistantContent,
      currentPage: parsed.currentPage,
      provider,
    });

    return NextResponse.json(saved);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);

    const { count } = await prisma.studyCoachMessage.deleteMany({
      where: { studentId: student.id },
    });

    await writeAuditLog({
      actorId: student.id,
      action: 'AI_COACH_CHAT_CLEARED',
      entityType: 'StudyCoachMessage',
      entityId: student.id,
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
