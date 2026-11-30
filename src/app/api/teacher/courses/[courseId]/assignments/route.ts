import { NextResponse } from 'next/server';
import { z } from 'zod';
import { writeAuditLog } from '@/lib/audit';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { requireOwnedCourse } from '@/lib/teacher/guards';
import { parseJsonBody } from '@/lib/teacher/helpers';

const createAssignmentSchema = z.object({
  title: z.string().trim().min(1, 'Assignment title is required').max(160),
  description: z.string().trim().max(4000).optional().default(''),
  topic: z.string().trim().min(1, 'Topic is required').max(100),
  maxScore: z
    .number()
    .finite('maxScore must be a finite number')
    .positive('maxScore must be greater than 0')
    .max(10000),
  weight: z
    .number()
    .finite('weight must be a finite number')
    .positive('weight must be greater than 0')
    .max(100),
  dueDate: z
    .string()
    .trim()
    .min(1, 'dueDate is required')
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid dueDate'),
});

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
    const dueDate = new Date(parsed.dueDate);

    const assignment = await prisma.assignment.create({
      data: {
        courseId,
        title: parsed.title,
        description: parsed.description,
        topic: parsed.topic,
        maxScore: parsed.maxScore,
        weight: parsed.weight,
        dueDate,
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
