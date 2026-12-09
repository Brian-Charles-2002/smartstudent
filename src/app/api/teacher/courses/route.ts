import { NextResponse } from 'next/server';
import { computeCourseMetrics } from '@/lib/analytics/studentMetrics';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { summarizeCourseMetrics } from '@/lib/teacher/helpers';
import { getSchoolDateString } from '@/lib/time/schoolTime';

const COURSE_LIST_SELECT = {
  id: true,
  code: true,
  title: true,
  department: true,
  description: true,
  termId: true,
  teacherId: true,
  createdAt: true,
  term: {
    select: {
      id: true,
      name: true,
      startDate: true,
      endDate: true,
      isActive: true,
    },
  },
} as const;

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);

    const url = new URL(req.url);
    const includePastParam = url.searchParams.get('includePast')?.trim().toLowerCase();
    const includePast = includePastParam === 'true' || includePastParam === '1';
    const todayUtc = getSchoolDateString();

    const [activeTerm, rawOwnedCourses, activeLeaves] = await Promise.all([
      prisma.term.findFirst({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          startDate: true,
          endDate: true,
          isActive: true,
        },
      }),
      prisma.course.findMany({
        where: includePast
          ? { teacherId: teacher.id }
          : { teacherId: teacher.id, term: { isActive: true } },
        select: COURSE_LIST_SELECT,
        orderBy: [{ term: { isActive: 'desc' } }, { code: 'asc' }],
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
          requesterId: true,
          courseId: true,
        },
      }),
    ]);

    let rawReliefCourses: typeof rawOwnedCourses = [];
    if (activeLeaves.length > 0) {
      const specificCourseIds = activeLeaves
        .map((l) => l.courseId)
        .filter((id): id is string => id !== null);
      const fullCoverageRequesterIds = activeLeaves
        .filter((l) => l.courseId === null)
        .map((l) => l.requesterId);

      const reliefConditions = [
        ...(specificCourseIds.length > 0 ? [{ id: { in: specificCourseIds } }] : []),
        ...(fullCoverageRequesterIds.length > 0
          ? [{ teacherId: { in: fullCoverageRequesterIds } }]
          : []),
      ];

      if (reliefConditions.length > 0) {
        rawReliefCourses = await prisma.course.findMany({
          where: {
            term: { isActive: true },
            teacherId: { not: teacher.id },
            OR: reliefConditions,
          },
          select: COURSE_LIST_SELECT,
          orderBy: [{ code: 'asc' }],
        });
      }
    }

    const seenIds = new Set<string>();
    const combinedRawCourses = [
      ...rawOwnedCourses.map((course) => {
        seenIds.add(course.id);
        return { ...course, isReliefCoverage: false };
      }),
      ...rawReliefCourses
        .filter((course) => !seenIds.has(course.id))
        .map((course) => {
          seenIds.add(course.id);
          return { ...course, isReliefCoverage: true };
        }),
    ];

    const courses = await Promise.all(
      combinedRawCourses.map(async (course) => {
        const metrics = await computeCourseMetrics(course.id);
        const summary = summarizeCourseMetrics(metrics);
        return {
          ...course,
          ...summary,
        };
      })
    );

    return NextResponse.json({ courses, activeTerm });
  } catch (err) {
    return handleApiError(err);
  }
}
