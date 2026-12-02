import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  buildAdminAssistantContext,
  buildAdminAssistantSystemPrompt,
} from '@/lib/admin/assistantContext';
import { parseJsonBody } from '@/lib/admin/helpers';
import { AIProviderError } from '@/lib/ai/errors';
import { type ChatHistoryTurn, type AIProvider, getAIProvider } from '@/lib/ai/provider';
import { writeAuditLog } from '@/lib/audit';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const adminChatRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Message is required')
    .max(4000, 'Message must be at most 4,000 characters'),
  currentPage: z.string().trim().max(200).optional(),
});

const ADMIN_CHAT_MESSAGE_SELECT = {
  id: true,
  adminId: true,
  role: true,
  content: true,
  createdAt: true,
} as const;

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);

    const recentDesc = await prisma.adminChatMessage.findMany({
      where: { adminId: admin.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 40,
      select: ADMIN_CHAT_MESSAGE_SELECT,
    });

    return NextResponse.json({
      messages: recentDesc.reverse(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

async function saveConversationTurn(params: {
  adminId: string;
  userText: string;
  assistantText: string;
  currentPage: string;
  provider: Pick<AIProvider, 'providerName' | 'modelName'>;
}) {
  const userCreatedAt = new Date();
  const assistantCreatedAt = new Date(userCreatedAt.getTime() + 1);

  const [userMessage, assistantMessage] = await prisma.$transaction([
    prisma.adminChatMessage.create({
      data: {
        adminId: params.adminId,
        role: 'USER',
        content: params.userText,
        createdAt: userCreatedAt,
      },
      select: ADMIN_CHAT_MESSAGE_SELECT,
    }),
    prisma.adminChatMessage.create({
      data: {
        adminId: params.adminId,
        role: 'ASSISTANT',
        content: params.assistantText,
        createdAt: assistantCreatedAt,
      },
      select: ADMIN_CHAT_MESSAGE_SELECT,
    }),
  ]);

  await writeAuditLog({
    actorId: params.adminId,
    action: 'AI_ADMIN_CHAT',
    entityType: 'AdminChatMessage',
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

export async function POST(req: Request): Promise<Response> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = adminChatRequestSchema.parse(rawBody);
    const provider = getAIProvider();

    const url = new URL(req.url);
    const wantsStream =
      url.searchParams.get('stream') === '1' ||
      (req.headers.get('accept') ?? '').includes('application/x-ndjson');

    const [context, recentHistoryDesc] = await Promise.all([
      buildAdminAssistantContext(admin, parsed.currentPage),
      prisma.adminChatMessage.findMany({
        where: { adminId: admin.id },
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

    const systemPrompt = buildAdminAssistantSystemPrompt(context);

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

            const saved = await saveConversationTurn({
              adminId: admin.id,
              userText: parsed.message,
              assistantText,
              currentPage: context.currentPage.path,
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

    const saved = await saveConversationTurn({
      adminId: admin.id,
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
    const admin = await requireRole(['ADMIN'], req);

    const { count } = await prisma.adminChatMessage.deleteMany({
      where: { adminId: admin.id },
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'AI_ADMIN_CHAT_CLEARED',
      entityType: 'AdminChatMessage',
      entityId: admin.id,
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
