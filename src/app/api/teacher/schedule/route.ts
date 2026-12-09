import { NextResponse } from 'next/server';
import { SCHEDULE_SLOT_INCLUDE } from '@/lib/admin/scheduling';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { getSchoolDateString } from '@/lib/time/schoolTime';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const todayUtc = getSchoolDateString();

    const [activeTerm, ownedSlots, activeLeaves] = await Promise.all([
      prisma.term.findFirst({
        where: { isActive: true },
        select: { id: true, name: true, startDate: true, endDate: true, isActive: true },
      }),
      prisma.scheduleSlot.findMany({
        where: {
          course: {
            term: { isActive: true },
            teacherId: teacher.id,
          },
        },
        include: SCHEDULE_SLOT_INCLUDE,
        orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { room: { code: 'asc' } }],
      }),
      prisma.approvalRequest.findMany({
        where: {
          type: 'TEACHER_LEAVE',
          status: 'APPROVED',
          substituteTeacherId: teacher.id,
          leaveStartDate: { lte: todayUtc },
          leaveEndDate: { gte: todayUtc },
        },
        select: {
          id: true,
          requesterId: true,
          courseId: true,
        },
      }),
    ]);

    let reliefSlots: typeof ownedSlots = [];
    if (activeLeaves.length > 0) {
      const specificCourseIds = activeLeaves
        .map((l) => l.courseId)
        .filter((id): id is string => id !== null);
      const fullCoverageRequesterIds = activeLeaves
        .filter((l) => l.courseId === null)
        .map((l) => l.requesterId);

      const reliefConditions = [
        ...(specificCourseIds.length > 0 ? [{ courseId: { in: specificCourseIds } }] : []),
        ...(fullCoverageRequesterIds.length > 0
          ? [{ course: { teacherId: { in: fullCoverageRequesterIds }, term: { isActive: true } } }]
          : []),
      ];

      if (reliefConditions.length > 0) {
        reliefSlots = await prisma.scheduleSlot.findMany({
          where: {
            course: { term: { isActive: true } },
            OR: reliefConditions,
          },
          include: SCHEDULE_SLOT_INCLUDE,
          orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { room: { code: 'asc' } }],
        });
      }
    }

    const seenIds = new Set<string>();
    const slots = [
      ...ownedSlots.map((slot) => {
        seenIds.add(slot.id);
        return { ...slot, isReliefCoverage: false };
      }),
      ...reliefSlots
        .filter((slot) => !seenIds.has(slot.id))
        .map((slot) => {
          seenIds.add(slot.id);
          return { ...slot, isReliefCoverage: true };
        }),
    ].sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
      return a.room.code.localeCompare(b.room.code);
    });

    return NextResponse.json({ slots, activeTerm });
  } catch (err) {
    return handleApiError(err);
  }
}
