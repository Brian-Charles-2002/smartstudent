import { NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { updateAssignmentSchema } from '@/lib/teacher/assignments';
import { requireOwnedCourse } from '@/lib/teacher/guards';
import { parseJsonBody, verifyCourseAssignment } from '@/lib/teacher/helpers';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ courseId: string; assignmentId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { courseId, assignmentId } = await context.params;
    await requireOwnedCourse(courseId, teacher.id, { requireActiveTerm: true });
    await verifyCourseAssignment(courseId, assignmentId);

    const rawBody = await parseJsonBody(req);
    const parsed = updateAssignmentSchema.parse(rawBody);

    if (parsed.maxScore !== undefined) {
      const highestScored = await prisma.submission.findFirst({
        where: {
          assignmentId,
          score: { gt: parsed.maxScore },
        },
        select: { score: true },
        orderBy: { score: 'desc' },
      });
      if (highestScored && highestScored.score !== null) {
        throw new DomainError(
          409,
          'SCORE_EXCEEDS_NEW_MAX',
          `Cannot lower maxScore to ${parsed.maxScore} because a graded mark of ${highestScored.score} already exists`
        );
      }
    }

    const assignment = await prisma.assignment.update({
      where: { id: assignmentId },
      data: parsed,
    });

    await writeAuditLog({
      actorId: teacher.id,
      action: 'ASSIGNMENT_UPDATED',
      entityType: 'Assignment',
      entityId: assignment.id,
      metadata: {
        courseId,
        ...parsed,
        ...(parsed.dueDate ? { dueDate: parsed.dueDate.toISOString() } : {}),
      },
    });

    return NextResponse.json({ assignment });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ courseId: string; assignmentId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { courseId, assignmentId } = await context.params;
    await requireOwnedCourse(courseId, teacher.id, { requireActiveTerm: true });
    const existing = await verifyCourseAssignment(courseId, assignmentId);

    const url = new URL(req.url);
    const forceDeleteSubmitted = url.searchParams.get('force') === 'true';

    const [gradedCount, submittedCount] = await Promise.all([
      prisma.submission.count({
        where: {
          assignmentId,
          OR: [{ status: 'GRADED' }, { score: { not: null } }],
        },
      }),
      prisma.submission.count({
        where: {
          assignmentId,
          status: 'SUBMITTED',
        },
      }),
    ]);

    if (gradedCount > 0) {
      throw new DomainError(
        409,
        'ASSIGNMENT_HAS_GRADED_SUBMISSIONS',
        'Cannot delete an assessment that already has graded marks'
      );
    }

    if (submittedCount > 0 && !forceDeleteSubmitted) {
      throw new DomainError(
        409,
        'ASSIGNMENT_HAS_SUBMITTED_WORK',
        `Cannot delete "${existing.title}" because ${submittedCount} pupil submission(s) are awaiting marking. Pass ?force=true to discard submitted work.`
      );
    }

    await prisma.$transaction([
      prisma.submission.deleteMany({ where: { assignmentId } }),
      prisma.assignment.delete({ where: { id: assignmentId } }),
    ]);

    await writeAuditLog({
      actorId: teacher.id,
      action: 'ASSIGNMENT_DELETED',
      entityType: 'Assignment',
      entityId: assignmentId,
      metadata: {
        courseId,
        title: existing.title,
      },
    });

    return NextResponse.json({ deleted: true, assignmentId });
  } catch (err) {
    return handleApiError(err);
  }
}
