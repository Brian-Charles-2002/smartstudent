import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody, validateActiveTeacher } from '@/lib/admin/helpers';
import { assertTeacherReassignmentHasNoConflict } from '@/lib/admin/scheduling';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const updateCourseSchema = z
  .object({
    code: z.string().trim().min(1, 'Course code cannot be empty').max(32).optional(),
    title: z.string().trim().min(1, 'Course title cannot be empty').max(160).optional(),
    department: z.string().trim().min(1, 'Department cannot be empty').max(100).optional(),
    description: z.string().trim().max(2000).optional(),
    termId: z.string().trim().min(1).optional(),
    teacherId: z.string().trim().min(1).optional(),
  })
  .refine(
    (data) =>
      data.code !== undefined ||
      data.title !== undefined ||
      data.department !== undefined ||
      data.description !== undefined ||
      data.termId !== undefined ||
      data.teacherId !== undefined,
    { message: 'At least one field must be provided for update' }
  );

export async function PATCH(
  req: Request,
  context: { params: Promise<{ courseId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { courseId } = await context.params;
    const rawBody = await parseJsonBody(req);
    const parsed = updateCourseSchema.parse(rawBody);

    const existing = await prisma.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        teacherId: true,
        schoolClass: {
          select: { id: true, termId: true },
        },
      },
    });
    if (!existing) {
      throw new DomainError(404, 'NOT_FOUND', 'Course not found');
    }

    if (parsed.termId !== undefined) {
      const term = await prisma.term.findUnique({
        where: { id: parsed.termId },
        select: { id: true },
      });
      if (!term) {
        throw new DomainError(404, 'NOT_FOUND', 'Term not found');
      }
      if (existing.schoolClass && existing.schoolClass.termId !== parsed.termId) {
        throw new DomainError(
          400,
          'CLASS_TERM_MISMATCH',
          'School class belongs to a different term than the target term'
        );
      }
    }

    if (parsed.teacherId !== undefined && parsed.teacherId !== existing.teacherId) {
      await validateActiveTeacher(parsed.teacherId);
      await assertTeacherReassignmentHasNoConflict(prisma, courseId, parsed.teacherId);
    }

    const course = await prisma.course.update({
      where: { id: courseId },
      data: parsed,
      include: {
        term: {
          select: { id: true, name: true, isActive: true },
        },
        teacher: {
          select: { id: true, name: true, email: true, isActive: true },
        },
      },
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'COURSE_UPDATED',
      entityType: 'Course',
      entityId: course.id,
      metadata: parsed,
    });

    return NextResponse.json({ course });
  } catch (err) {
    return handleApiError(err);
  }
}
