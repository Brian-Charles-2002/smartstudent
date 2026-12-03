import { NextResponse } from 'next/server';
import { ClassWeakSpotsSchema, EarlyWarningReportSchema } from '@/lib/ai/schemas';
import {
  computeCourseMetrics,
  computeCourseWeakSpots,
} from '@/lib/analytics/studentMetrics';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { requireOwnedCourse } from '@/lib/teacher/guards';
import {
  getLatestCourseInsight,
  summarizeCourseMetrics,
} from '@/lib/teacher/helpers';

export async function GET(
  req: Request,
  context: { params: Promise<{ courseId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { courseId } = await context.params;
    const course = await requireOwnedCourse(courseId, teacher.id);

    const [roster, weakSpots, earlyWarningInsight, weakSpotsInsight] =
      await Promise.all([
        computeCourseMetrics(course.id),
        computeCourseWeakSpots(course.id),
        getLatestCourseInsight(course.id, 'EARLY_WARNING', EarlyWarningReportSchema),
        getLatestCourseInsight(course.id, 'CLASS_WEAK_SPOTS', ClassWeakSpotsSchema),
      ]);

    const activeStudentIds = roster.map((student) => student.studentId);
    const activeStudentFilter =
      activeStudentIds.length > 0 ? { in: activeStudentIds } : { in: [] as string[] };

    const [assignments, attendanceRecords] = await Promise.all([
      prisma.assignment.findMany({
        where: { courseId: course.id },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          courseId: true,
          title: true,
          description: true,
          topic: true,
          category: true,
          maxScore: true,
          weight: true,
          dueDate: true,
          createdById: true,
          createdAt: true,
          submissions: {
            where: { studentId: activeStudentFilter },
            select: {
              id: true,
              assignmentId: true,
              studentId: true,
              content: true,
              status: true,
              isLate: true,
              score: true,
              feedback: true,
              submittedAt: true,
              gradedAt: true,
              gradedById: true,
            },
          },
        },
      }),
      prisma.attendanceRecord.findMany({
        where: {
          courseId: course.id,
          studentId: activeStudentFilter,
        },
        orderBy: [{ date: 'desc' }, { studentId: 'asc' }],
        select: {
          id: true,
          courseId: true,
          studentId: true,
          date: true,
          status: true,
          note: true,
          recordedById: true,
        },
      }),
    ]);

    const attendanceDates = Array.from(
      new Set(attendanceRecords.map((rec) => rec.date))
    ).sort((a, b) => b.localeCompare(a));

    return NextResponse.json({
      course,
      summary: summarizeCourseMetrics(roster),
      roster,
      assignments,
      attendance: {
        dates: attendanceDates,
        records: attendanceRecords,
      },
      weakSpots,
      insights: {
        earlyWarning: earlyWarningInsight,
        weakSpots: weakSpotsInsight,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
