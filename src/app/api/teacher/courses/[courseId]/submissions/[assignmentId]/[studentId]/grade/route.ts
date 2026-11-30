import { NextResponse } from 'next/server';
import { z } from 'zod';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { requireOwnedCourse } from '@/lib/teacher/guards';
import {
  parseJsonBody,
  verifyActiveEnrollment,
  verifyCourseAssignment,
} from '@/lib/teacher/helpers';

const gradeSubmissionSchema = z.object({
  score: z.number().finite('score must be a finite number'),
  feedback: z.string().trim().max(4000).optional().nullable(),
});

export async function PUT(
  req: Request,
  context: {
    params: Promise<{ courseId: string; assignmentId: string; studentId: string }>;
  }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { courseId, assignmentId, studentId } = await context.params;
    await requireOwnedCourse(courseId, teacher.id, { requireActiveTerm: true });

    const rawBody = await parseJsonBody(req);
    const parsed = gradeSubmissionSchema.parse(rawBody);

    const [assignment] = await Promise.all([
      verifyCourseAssignment(courseId, assignmentId),
      verifyActiveEnrollment(courseId, studentId),
    ]);

    if (parsed.score < 0 || parsed.score > assignment.maxScore) {
      throw new DomainError(
        400,
        'INVALID_SCORE',
        `Score must be between 0 and ${assignment.maxScore}`
      );
    }

    const now = new Date();
    const submission = await prisma.submission.upsert({
      where: {
        assignmentId_studentId: {
          assignmentId,
          studentId,
        },
      },
      update: {
        status: 'GRADED',
        score: parsed.score,
        ...(parsed.feedback !== undefined ? { feedback: parsed.feedback } : {}),
        gradedAt: now,
        gradedById: teacher.id,
      },
      create: {
        assignmentId,
        studentId,
        content: '',
        status: 'GRADED',
        isLate: false,
        score: parsed.score,
        feedback: parsed.feedback ?? null,
        submittedAt: null,
        gradedAt: now,
        gradedById: teacher.id,
      },
    });

    await writeAuditLog({
      actorId: teacher.id,
      action: 'SUBMISSION_GRADED',
      entityType: 'Submission',
      entityId: submission.id,
      metadata: {
        courseId,
        assignmentId,
        studentId,
        score: submission.score,
        maxScore: assignment.maxScore,
      },
    });

    return NextResponse.json({ submission });
  } catch (err) {
    return handleApiError(err);
  }
}
