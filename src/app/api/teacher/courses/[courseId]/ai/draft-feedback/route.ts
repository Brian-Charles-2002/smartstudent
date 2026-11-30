import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAIProvider } from '@/lib/ai/provider';
import { FeedbackDraftSchema } from '@/lib/ai/schemas';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { requireOwnedCourse } from '@/lib/teacher/guards';
import {
  parseJsonBody,
  verifyActiveEnrollment,
  verifyCourseAssignment,
} from '@/lib/teacher/helpers';

const draftFeedbackSchema = z.object({
  assignmentId: z.string().trim().min(1, 'assignmentId is required'),
  studentId: z.string().trim().min(1, 'studentId is required'),
  score: z.number().finite('score must be a finite number').optional().nullable(),
  teacherNotes: z.string().trim().max(2000).optional().default(''),
});

const DRAFT_FEEDBACK_SYSTEM_PROMPT = [
  'You are an encouraging, constructive teaching assistant drafting assignment feedback for an instructor to review.',
  'Ground your feedback in the assignment details, student submission text, optional score, and instructor notes.',
  'Return valid JSON matching this exact structure:',
  '{"draftFeedback": string, "strengths": string[], "improvements": string[]}.',
].join(' ');

export async function POST(
  req: Request,
  context: { params: Promise<{ courseId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { courseId } = await context.params;
    const course = await requireOwnedCourse(courseId, teacher.id);

    const rawBody = await parseJsonBody(req);
    const parsed = draftFeedbackSchema.parse(rawBody);

    const [assignment, enrollment] = await Promise.all([
      verifyCourseAssignment(courseId, parsed.assignmentId),
      verifyActiveEnrollment(courseId, parsed.studentId),
    ]);

    if (
      parsed.score !== undefined &&
      parsed.score !== null &&
      (parsed.score < 0 || parsed.score > assignment.maxScore)
    ) {
      throw new DomainError(
        400,
        'INVALID_SCORE',
        `Score must be between 0 and ${assignment.maxScore}`
      );
    }

    const submission = await prisma.submission.findUnique({
      where: {
        assignmentId_studentId: {
          assignmentId: assignment.id,
          studentId: parsed.studentId,
        },
      },
      select: {
        status: true,
        content: true,
        isLate: true,
        score: true,
        submittedAt: true,
      },
    });

    const provider = getAIProvider();

    const promptContext = {
      course: {
        code: course.code,
        title: course.title,
      },
      assignment: {
        title: assignment.title,
        description: assignment.description,
        topic: assignment.topic,
        maxScore: assignment.maxScore,
      },
      student: {
        name: enrollment.student.name,
      },
      submission: submission
        ? {
            status: submission.status,
            isLate: submission.isLate,
            content: submission.content || '(empty submission text)',
            existingScore: submission.score,
          }
        : {
            status: 'MISSING',
            isLate: false,
            content: '(no submission recorded)',
            existingScore: null,
          },
      proposedScore: parsed.score ?? null,
      teacherNotes: parsed.teacherNotes || null,
    };

    const userPrompt = `Draft constructive grading feedback for the following submission context:\n${JSON.stringify(
      promptContext,
      null,
      2
    )}`;

    const draft = await provider.generateStructuredJSON({
      systemPrompt: DRAFT_FEEDBACK_SYSTEM_PROMPT,
      userPrompt,
      schema: FeedbackDraftSchema,
    });

    return NextResponse.json({
      draft,
      provider: provider.providerName,
      model: provider.modelName,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
