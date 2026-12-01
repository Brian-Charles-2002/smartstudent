import { NextResponse } from 'next/server';
import { z } from 'zod';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { parseJsonBody } from '@/lib/student/helpers';

const submitSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Submission content is required')
    .max(20000, 'Submission content must be at most 20,000 characters'),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ assignmentId: string }> }
): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const { assignmentId } = await context.params;

    const assignment = await prisma.assignment.findUnique({
      where: { id: assignmentId },
      select: {
        id: true,
        courseId: true,
        dueDate: true,
        course: {
          select: {
            id: true,
            term: {
              select: {
                id: true,
                isActive: true,
              },
            },
          },
        },
      },
    });

    if (!assignment) {
      throw new DomainError(404, 'NOT_FOUND', 'Assignment was not found');
    }

    const enrollment = await prisma.enrollment.findUnique({
      where: {
        courseId_studentId: {
          courseId: assignment.courseId,
          studentId: student.id,
        },
      },
      select: {
        id: true,
        status: true,
      },
    });

    if (!enrollment || enrollment.status !== 'ACTIVE') {
      throw new DomainError(
        403,
        'FORBIDDEN',
        'You do not have an active enrollment in this course'
      );
    }

    if (!assignment.course.term.isActive) {
      throw new DomainError(
        409,
        'TERM_INACTIVE',
        'Course belongs to an inactive term and submissions are closed'
      );
    }

    const rawBody = await parseJsonBody(req);
    const parsed = submitSchema.parse(rawBody);

    const now = new Date();
    const isLate = now.getTime() > assignment.dueDate.getTime();

    const submission = await prisma.$transaction(async (tx) => {
      const existing = await tx.submission.findUnique({
        where: {
          assignmentId_studentId: {
            assignmentId: assignment.id,
            studentId: student.id,
          },
        },
        select: {
          id: true,
          status: true,
        },
      });

      if (existing?.status === 'GRADED') {
        throw new DomainError(
          409,
          'ALREADY_GRADED',
          'Submission has already been graded and cannot be modified'
        );
      }

      return tx.submission.upsert({
        where: {
          assignmentId_studentId: {
            assignmentId: assignment.id,
            studentId: student.id,
          },
        },
        update: {
          content: parsed.content,
          status: 'SUBMITTED',
          isLate,
          submittedAt: now,
        },
        create: {
          assignmentId: assignment.id,
          studentId: student.id,
          content: parsed.content,
          status: 'SUBMITTED',
          isLate,
          submittedAt: now,
        },
        select: {
          id: true,
          assignmentId: true,
          studentId: true,
          content: true,
          status: true,
          isLate: true,
          score: true,
          feedback: true,
          submittedAt: true,
          gradedAt: true,
        },
      });
    });

    await writeAuditLog({
      actorId: student.id,
      action: 'SUBMISSION_SUBMITTED',
      entityType: 'Submission',
      entityId: submission.id,
      metadata: {
        assignmentId: assignment.id,
        courseId: assignment.courseId,
        isLate,
        submittedAt: now.toISOString(),
      },
    });

    return NextResponse.json({ submission });
  } catch (err) {
    return handleApiError(err);
  }
}
