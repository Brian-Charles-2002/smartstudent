import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  buildAdminAssistantContext,
  buildAdminAssistantSystemPrompt,
} from '@/lib/admin/assistantContext';
import { parseJsonBody } from '@/lib/admin/helpers';
import { type ChatHistoryTurn, getAIProvider } from '@/lib/ai/provider';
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

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = adminChatRequestSchema.parse(rawBody);
    const provider = getAIProvider();

    const [context, recentHistoryDesc] = await Promise.all([
      buildAdminAssistantContext(admin, parsed.currentPage),
      prisma.adminChatMessage.findMany({
        where: { adminId: admin.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 20,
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
    const assistantContent = await provider.generateChatResponse({
      systemPrompt,
      history,
      userMessage: parsed.message,
    });

    const userCreatedAt = new Date();
    const assistantCreatedAt = new Date(userCreatedAt.getTime() + 1);

    const [userMessage, assistantMessage] = await prisma.$transaction([
      prisma.adminChatMessage.create({
        data: {
          adminId: admin.id,
          role: 'USER',
          content: parsed.message,
          createdAt: userCreatedAt,
        },
        select: ADMIN_CHAT_MESSAGE_SELECT,
      }),
      prisma.adminChatMessage.create({
        data: {
          adminId: admin.id,
          role: 'ASSISTANT',
          content: assistantContent,
          createdAt: assistantCreatedAt,
        },
        select: ADMIN_CHAT_MESSAGE_SELECT,
      }),
    ]);

    await writeAuditLog({
      actorId: admin.id,
      action: 'AI_ADMIN_CHAT',
      entityType: 'AdminChatMessage',
      entityId: assistantMessage.id,
      metadata: {
        userMessageId: userMessage.id,
        currentPage: context.currentPage.path,
        provider: provider.providerName,
        model: provider.modelName,
      },
    });

    return NextResponse.json({
      userMessage,
      assistantMessage,
    });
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
