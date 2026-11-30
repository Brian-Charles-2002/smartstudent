import { NextResponse } from 'next/server';
import { computeCourseMetrics } from '@/lib/analytics/studentMetrics';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { summarizeCourseMetrics } from '@/lib/teacher/helpers';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);

    const url = new URL(req.url);
    const includePastParam = url.searchParams.get('includePast')?.trim().toLowerCase();
    const includePast = includePastParam === 'true' || includePastParam === '1';

    const [activeTerm, rawCourses] = await Promise.all([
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
        select: {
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
        },
        orderBy: [{ term: { isActive: 'desc' } }, { code: 'asc' }],
      }),
    ]);

    const courses = await Promise.all(
      rawCourses.map(async (course) => {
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
