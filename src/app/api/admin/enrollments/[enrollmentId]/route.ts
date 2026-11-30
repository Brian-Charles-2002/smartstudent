import { NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function DELETE(
  req: Request,
  context: { params: Promise<{ enrollmentId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { enrollmentId } = await context.params;

    const existing = await prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      select: { id: true, courseId: true, studentId: true },
    });
    if (!existing) {
      throw new DomainError(404, 'NOT_FOUND', 'Enrollment not found');
    }

    const enrollment = await prisma.enrollment.update({
      where: { id: enrollmentId },
      data: {
        status: 'DROPPED',
        droppedAt: new Date(),
      },
      include: {
        course: { select: { id: true, code: true, title: true } },
        student: { select: { id: true, name: true, email: true } },
      },
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'ENROLLMENT_DROPPED',
      entityType: 'Enrollment',
      entityId: enrollment.id,
      metadata: {
        courseId: existing.courseId,
        studentId: existing.studentId,
      },
    });

    return NextResponse.json({ enrollment });
  } catch (err) {
    return handleApiError(err);
  }
}
