import { NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/audit';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { createAssignmentSchema } from '@/lib/teacher/assignments';
import { requireOwnedCourse } from '@/lib/teacher/guards';
import { parseJsonBody } from '@/lib/teacher/helpers';

export async function POST(
  req: Request,
  context: { params: Promise<{ courseId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { courseId } = await context.params;
    await requireOwnedCourse(courseId, teacher.id, { requireActiveTerm: true });

    const rawBody = await parseJsonBody(req);
    const parsed = createAssignmentSchema.parse(rawBody);

    const assignment = await prisma.assignment.create({
      data: {
        courseId,
        title: parsed.title,
        description: parsed.description,
        topic: parsed.topic,
        category: parsed.category,
        maxScore: parsed.maxScore,
        weight: parsed.weight,
        dueDate: parsed.dueDate,
        createdById: teacher.id,
      },
    });

    await writeAuditLog({
      actorId: teacher.id,
      action: 'ASSIGNMENT_CREATED',
      entityType: 'Assignment',
      entityId: assignment.id,
      metadata: {
        courseId,
        title: assignment.title,
        topic: assignment.topic,
        category: assignment.category,
        maxScore: assignment.maxScore,
        weight: assignment.weight,
        dueDate: assignment.dueDate.toISOString(),
      },
    });

    return NextResponse.json({ assignment }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
