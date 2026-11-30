import { NextResponse } from 'next/server';
import { z } from 'zod';
import { type ChatHistoryTurn, getAIProvider } from '@/lib/ai/provider';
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
});

const MESSAGE_SELECT = {
  id: true,
  studentId: true,
  role: true,
  content: true,
  createdAt: true,
} as const;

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

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = chatRequestSchema.parse(rawBody);
    const provider = getAIProvider();

    const [snapshot, recentHistoryDesc] = await Promise.all([
      computeStudentProgressSnapshot(student.id),
      prisma.studyCoachMessage.findMany({
        where: { studentId: student.id },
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

    const feasibilitySummary = buildTargetFeasibilitySummary(snapshot);
    const systemPrompt = [
      `You are an AI Personal Study Coach advising student ${snapshot.studentName} (${snapshot.studentEmail}).`,
      'Ground every answer strictly in the live StudentProgressSnapshot and target-grade feasibility numbers below.',
      'When asked about target grades or weak areas, cite the exact course codes, effective averages, remaining weights, required averages on remaining work, and topic scores from the data.',
      'Do not fabricate courses, grades, assignments, or deadlines.',
      '',
      'Target-Grade Feasibility Math:',
      feasibilitySummary,
      '',
      'Live StudentProgressSnapshot JSON:',
      JSON.stringify(snapshot, null, 2),
    ].join('\n');

    const assistantContent = await provider.generateChatResponse({
      systemPrompt,
      history,
      userMessage: parsed.message,
    });

    const userCreatedAt = new Date();
    const assistantCreatedAt = new Date(userCreatedAt.getTime() + 1);

    const [userMessage, assistantMessage] = await prisma.$transaction([
      prisma.studyCoachMessage.create({
        data: {
          studentId: student.id,
          role: 'USER',
          content: parsed.message,
          createdAt: userCreatedAt,
        },
        select: MESSAGE_SELECT,
      }),
      prisma.studyCoachMessage.create({
        data: {
          studentId: student.id,
          role: 'ASSISTANT',
          content: assistantContent,
          createdAt: assistantCreatedAt,
        },
        select: MESSAGE_SELECT,
      }),
    ]);

    await writeAuditLog({
      actorId: student.id,
      action: 'AI_COACH_CHAT',
      entityType: 'StudyCoachMessage',
      entityId: assistantMessage.id,
      metadata: {
        userMessageId: userMessage.id,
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
