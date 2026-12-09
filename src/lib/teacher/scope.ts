import { SCHEDULE_SLOT_INCLUDE } from '@/lib/admin/scheduling';
import { prisma } from '@/lib/db';
import { getSchoolDateString, getSchoolDayOfWeek } from '@/lib/time/schoolTime';

export interface AccessibleCourseSummary {
  id: string;
  code: string;
  title: string;
  department: string;
  termId: string;
  teacherId: string;
  schoolClassId: string | null;
  schoolClassName: string | null;
  schoolClassLevel: string | null;
  isReliefCoverage: boolean;
}

/**
 * Returns ISO weekday (1 = Monday .. 7 = Sunday) in the school's local timezone (Africa/Harare).
 */
export function getUtcDayOfWeek(now: Date = new Date()): number {
  return getSchoolDayOfWeek(now);
}

/**
 * Resolves all active-term courses owned by or actively relief-covered by `teacherId`,
 * along with active-term homeroom classes and today's scheduled lessons.
 */
export async function getTeacherActiveScope(
  teacherId: string,
  now: Date = new Date()
) {
  const todayUtc = getSchoolDateString(now);
  const todayDayOfWeek = getSchoolDayOfWeek(now);

  const [activeTerm, rawOwnedCourses, activeLeaves, homeroomClasses] =
    await Promise.all([
      prisma.term.findFirst({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          academicYear: true,
          termNumber: true,
          startDate: true,
          endDate: true,
          isActive: true,
        },
      }),
      prisma.course.findMany({
        where: { teacherId, term: { isActive: true } },
        select: {
          id: true,
          code: true,
          title: true,
          department: true,
          termId: true,
          teacherId: true,
          schoolClassId: true,
          schoolClass: {
            select: { name: true, level: true },
          },
        },
        orderBy: { code: 'asc' },
      }),
      prisma.approvalRequest.findMany({
        where: {
          type: 'TEACHER_LEAVE',
          status: 'APPROVED',
          substituteTeacherId: teacherId,
          leaveStartDate: { lte: todayUtc },
          leaveEndDate: { gte: todayUtc },
        },
        select: {
          requesterId: true,
          courseId: true,
        },
      }),
      prisma.schoolClass.findMany({
        where: {
          classTeacherId: teacherId,
          term: { isActive: true },
        },
        select: {
          id: true,
          name: true,
          level: true,
          division: true,
          stream: true,
          capacity: true,
          _count: {
            select: {
              placements: { where: { status: 'ACTIVE' } },
              homeroomAttendance: { where: { date: todayUtc } },
            },
          },
        },
        orderBy: { name: 'asc' },
      }),
    ]);

  let rawReliefCourses: typeof rawOwnedCourses = [];
  if (activeLeaves.length > 0 && activeTerm) {
    const specificCourseIds = activeLeaves
      .map((l) => l.courseId)
      .filter((id): id is string => id !== null);
    const fullCoverageRequesterIds = activeLeaves
      .filter((l) => l.courseId === null)
      .map((l) => l.requesterId);

    const reliefConditions = [
      ...(specificCourseIds.length > 0
        ? [{ id: { in: specificCourseIds } }]
        : []),
      ...(fullCoverageRequesterIds.length > 0
        ? [{ teacherId: { in: fullCoverageRequesterIds } }]
        : []),
    ];

    if (reliefConditions.length > 0) {
      rawReliefCourses = await prisma.course.findMany({
        where: {
          termId: activeTerm.id,
          teacherId: { not: teacherId },
          OR: reliefConditions,
        },
        select: {
          id: true,
          code: true,
          title: true,
          department: true,
          termId: true,
          teacherId: true,
          schoolClassId: true,
          schoolClass: {
            select: { name: true, level: true },
          },
        },
        orderBy: { code: 'asc' },
      });
    }
  }

  const seenCourseIds = new Set<string>();
  const accessibleCourses: AccessibleCourseSummary[] = [];

  for (const c of rawOwnedCourses) {
    seenCourseIds.add(c.id);
    accessibleCourses.push({
      id: c.id,
      code: c.code,
      title: c.title,
      department: c.department,
      termId: c.termId,
      teacherId: c.teacherId,
      schoolClassId: c.schoolClassId,
      schoolClassName: c.schoolClass?.name ?? null,
      schoolClassLevel: c.schoolClass?.level ?? null,
      isReliefCoverage: false,
    });
  }

  for (const c of rawReliefCourses) {
    if (seenCourseIds.has(c.id)) continue;
    seenCourseIds.add(c.id);
    accessibleCourses.push({
      id: c.id,
      code: c.code,
      title: c.title,
      department: c.department,
      termId: c.termId,
      teacherId: c.teacherId,
      schoolClassId: c.schoolClassId,
      schoolClassName: c.schoolClass?.name ?? null,
      schoolClassLevel: c.schoolClass?.level ?? null,
      isReliefCoverage: true,
    });
  }

  const courseIds = accessibleCourses.map((c) => c.id);
  const reliefSet = new Set(
    accessibleCourses.filter((c) => c.isReliefCoverage).map((c) => c.id)
  );

  const todayRawSlots =
    courseIds.length > 0
      ? await prisma.scheduleSlot.findMany({
          where: {
            dayOfWeek: todayDayOfWeek,
            courseId: { in: courseIds },
          },
          include: SCHEDULE_SLOT_INCLUDE,
          orderBy: [{ startTime: 'asc' }, { room: { code: 'asc' } }],
        })
      : [];

  return {
    todayUtc,
    todayDayOfWeek,
    activeTerm,
    accessibleCourses,
    homeroomClasses: homeroomClasses.map((hc) => ({
      id: hc.id,
      name: hc.name,
      level: hc.level,
      division: hc.division,
      stream: hc.stream,
      capacity: hc.capacity,
      activePupils: hc._count.placements,
      registerMarkedToday: hc._count.homeroomAttendance > 0,
    })),
    todaySlots: todayRawSlots.map((slot) => ({
      ...slot,
      isReliefCoverage: reliefSet.has(slot.courseId),
    })),
  };
}
