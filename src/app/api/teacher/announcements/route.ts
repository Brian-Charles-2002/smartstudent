import { NextResponse } from 'next/server';
import { fetchVisibleAnnouncements } from '@/lib/announcements';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);

    const [homeroomClasses, taughtCourses] = await Promise.all([
      prisma.schoolClass.findMany({
        where: {
          classTeacherId: teacher.id,
          term: { isActive: true },
        },
        select: {
          id: true,
          division: true,
        },
      }),
      prisma.course.findMany({
        where: {
          teacherId: teacher.id,
          term: { isActive: true },
        },
        select: {
          schoolClassId: true,
          schoolClass: {
            select: {
              id: true,
              division: true,
            },
          },
        },
      }),
    ]);

    const divisions = new Set<string>();
    const classIds = new Set<string>();

    for (const homeroom of homeroomClasses) {
      divisions.add(homeroom.division);
      classIds.add(homeroom.id);
    }

    for (const course of taughtCourses) {
      if (course.schoolClassId) {
        classIds.add(course.schoolClassId);
      }
      if (course.schoolClass?.division) {
        divisions.add(course.schoolClass.division);
      }
    }

    const announcements = await fetchVisibleAnnouncements({
      roleAudience: 'TEACHERS',
      divisions,
      classIds,
    });

    return NextResponse.json({ announcements });
  } catch (err) {
    return handleApiError(err);
  }
}
