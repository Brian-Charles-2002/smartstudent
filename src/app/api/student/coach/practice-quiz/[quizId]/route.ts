import { NextResponse } from 'next/server';
import { z } from 'zod';
import { PracticeQuizSchema } from '@/lib/ai/schemas';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { parseJsonBody } from '@/lib/student/helpers';
import type { StoredPracticeQuizPayload } from '../route';

const submitQuizSchema = z.object({
  answers: z
    .array(z.number().int().min(0).max(3))
    .min(1, 'At least one answer is required')
    .max(20),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ quizId: string }> }
): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const { quizId } = await context.params;
    const rawBody = await parseJsonBody(req);
    const parsed = submitQuizSchema.parse(rawBody);

    const existing = await prisma.aIInsight.findUnique({
      where: { id: quizId },
      select: {
        id: true,
        scope: true,
        targetId: true,
        type: true,
        provider: true,
        model: true,
        generatedAt: true,
        payloadJson: true,
      },
    });

    if (
      !existing ||
      existing.scope !== 'STUDENT' ||
      existing.targetId !== student.id ||
      existing.type !== 'PRACTICE_QUIZ'
    ) {
      throw new DomainError(404, 'NOT_FOUND', 'Practice quiz was not found');
    }

    let rawPayload: StoredPracticeQuizPayload;
    try {
      rawPayload = JSON.parse(existing.payloadJson) as StoredPracticeQuizPayload;
    } catch {
      throw new DomainError(500, 'INTERNAL_ERROR', 'Stored practice quiz data is invalid');
    }

    const validatedQuiz = PracticeQuizSchema.safeParse(rawPayload);
    if (!validatedQuiz.success) {
      throw new DomainError(500, 'INTERNAL_ERROR', 'Stored practice quiz schema mismatch');
    }

    const questions = validatedQuiz.data.questions;
    if (parsed.answers.length !== questions.length) {
      throw new DomainError(
        400,
        'VALIDATION_ERROR',
        `Expected ${questions.length} answers, received ${parsed.answers.length}`
      );
    }

    let score = 0;
    for (let i = 0; i < questions.length; i += 1) {
      if (parsed.answers[i] === questions[i].correctIndex) {
        score += 1;
      }
    }
    const total = questions.length;
    const percentage = total > 0 ? Number(((score / total) * 100).toFixed(1)) : 0;
    const attempt = {
      answers: parsed.answers,
      score,
      total,
      percentage,
      completedAt: new Date().toISOString(),
    };

    const updatedPayload: StoredPracticeQuizPayload = {
      ...rawPayload,
      attempt,
    };

    const updated = await prisma.aIInsight.update({
      where: { id: existing.id },
      data: { payloadJson: JSON.stringify(updatedPayload) },
      select: {
        id: true,
        provider: true,
        model: true,
        generatedAt: true,
      },
    });

    await writeAuditLog({
      actorId: student.id,
      action: 'PRACTICE_QUIZ_COMPLETED',
      entityType: 'AIInsight',
      entityId: updated.id,
      metadata: {
        courseCode: validatedQuiz.data.courseCode,
        topic: validatedQuiz.data.topic,
        score,
        total,
        percentage,
      },
    });

    return NextResponse.json({
      quiz: {
        id: updated.id,
        provider: updated.provider,
        model: updated.model,
        generatedAt: updated.generatedAt.toISOString(),
        courseId: typeof rawPayload.courseId === 'string' ? rawPayload.courseId : '',
        payload: validatedQuiz.data,
        attempt,
      },
      score,
      total,
      percentage,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
