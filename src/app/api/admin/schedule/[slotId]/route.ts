import { NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function DELETE(
  req: Request,
  context: { params: Promise<{ slotId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { slotId } = await context.params;

    const existing = await prisma.scheduleSlot.findUnique({
      where: { id: slotId },
      select: {
        id: true,
        courseId: true,
        roomId: true,
        dayOfWeek: true,
        startTime: true,
        endTime: true,
        course: {
          select: {
            code: true,
            term: { select: { isActive: true } },
          },
        },
      },
    });

    if (!existing) {
      throw new DomainError(404, 'NOT_FOUND', 'Schedule slot not found');
    }
    if (!existing.course.term.isActive) {
      throw new DomainError(
        409,
        'TERM_INACTIVE',
        'Schedule slots can only be deleted from active-term courses'
      );
    }

    await prisma.scheduleSlot.delete({
      where: { id: slotId },
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'SCHEDULE_SLOT_DELETED',
      entityType: 'ScheduleSlot',
      entityId: slotId,
      metadata: {
        courseId: existing.courseId,
        courseCode: existing.course.code,
        roomId: existing.roomId,
        dayOfWeek: existing.dayOfWeek,
        startTime: existing.startTime,
        endTime: existing.endTime,
      },
    });

    return NextResponse.json({ deleted: true, slotId });
  } catch (err) {
    return handleApiError(err);
  }
}
