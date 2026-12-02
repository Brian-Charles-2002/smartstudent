import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody } from '@/lib/admin/helpers';
import { assertStudentCanEnrollInCourse } from '@/lib/admin/scheduling';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const enrollSchema = z.object({
  courseId: z.string().trim().min(1, 'courseId is required'),
  studentId: z.string().trim().min(1, 'studentId is required'),
});

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const { courseId, studentId } = enrollSchema.parse(rawBody);

    const [course, student] = await Promise.all([
      prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true, code: true },
      }),
      prisma.user.findUnique({
        where: { id: studentId },
        select: { id: true, role: true, isActive: true },
      }),
    ]);

    if (!course) {
      throw new DomainError(404, 'NOT_FOUND', 'Course not found');
    }
    if (!student) {
      throw new DomainError(404, 'NOT_FOUND', 'Student user not found');
    }
    if (student.role !== 'STUDENT') {
      throw new DomainError(400, 'INVALID_STUDENT', 'Enrolled user must have the STUDENT role');
    }
    if (!student.isActive) {
      throw new DomainError(400, 'INACTIVE_STUDENT', 'Enrolled student account must be active');
    }

    const enrollment = await prisma.$transaction(async (tx) => {
      await assertStudentCanEnrollInCourse(tx, studentId, courseId);

      return tx.enrollment.upsert({
        where: {
          courseId_studentId: { courseId, studentId },
        },
        update: {
          status: 'ACTIVE',
          droppedAt: null,
        },
        create: {
          courseId,
          studentId,
          status: 'ACTIVE',
          droppedAt: null,
        },
        include: {
          course: { select: { id: true, code: true, title: true } },
          student: { select: { id: true, name: true, email: true } },
        },
      });
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'ENROLLMENT_ADDED',
      entityType: 'Enrollment',
      entityId: enrollment.id,
      metadata: {
        courseId,
        studentId,
        courseCode: course.code,
      },
    });

    return NextResponse.json({ enrollment }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
