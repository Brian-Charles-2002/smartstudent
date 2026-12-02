import { NextResponse } from 'next/server';
import { SCHEDULE_SLOT_INCLUDE } from '@/lib/admin/scheduling';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);

    const [activeTerm, slots] = await Promise.all([
      prisma.term.findFirst({
        where: { isActive: true },
        select: { id: true, name: true, startDate: true, endDate: true, isActive: true },
      }),
      prisma.scheduleSlot.findMany({
        where: {
          course: {
            term: { isActive: true },
            enrollments: {
              some: {
                studentId: student.id,
                status: 'ACTIVE',
              },
            },
          },
        },
        include: SCHEDULE_SLOT_INCLUDE,
        orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { room: { code: 'asc' } }],
      }),
    ]);

    return NextResponse.json({ slots, activeTerm });
  } catch (err) {
    return handleApiError(err);
  }
}
