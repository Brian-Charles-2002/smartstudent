import { NextResponse } from 'next/server';
import {
  GRADE_LEVELS,
  getDivisionForLevel,
  type GradeLevel,
} from '@/lib/analytics/zimsecGrading';
import { fetchVisibleAnnouncements } from '@/lib/announcements';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);

    const [studentProfile, activePlacements] = await Promise.all([
      prisma.studentProfile.findUnique({
        where: { userId: student.id },
        select: { gradeLevel: true },
      }),
      prisma.classPlacement.findMany({
        where: {
          studentId: student.id,
          status: 'ACTIVE',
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

    if (
      studentProfile?.gradeLevel &&
      (GRADE_LEVELS as readonly string[]).includes(studentProfile.gradeLevel)
    ) {
      divisions.add(getDivisionForLevel(studentProfile.gradeLevel as GradeLevel));
    }

    for (const placement of activePlacements) {
      classIds.add(placement.schoolClassId);
      divisions.add(placement.schoolClass.division);
    }

    const announcements = await fetchVisibleAnnouncements({
      roleAudience: 'STUDENTS',
      divisions,
      classIds,
    });

    return NextResponse.json({ announcements });
  } catch (err) {
    return handleApiError(err);
  }
}
