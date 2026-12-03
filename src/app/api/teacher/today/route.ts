import { NextResponse } from 'next/server';
import { computeCourseMetrics } from '@/lib/analytics/studentMetrics';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { getTeacherActiveScope } from '@/lib/teacher/scope';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const now = new Date();
    const scope = await getTeacherActiveScope(teacher.id, now);
    const courseIds = scope.accessibleCourses.map((c) => c.id);
    const courseById = new Map(scope.accessibleCourses.map((c) => [c.id, c]));

    const [todayAttendanceGroups, pendingSubmissions, metricsPerCourse] =
      courseIds.length > 0
        ? await Promise.all([
            prisma.attendanceRecord.groupBy({
              by: ['courseId'],
              where: {
                courseId: { in: courseIds },
                date: scope.todayUtc,
              },
              _count: { _all: true },
            }),
            prisma.submission.findMany({
              where: {
                status: 'SUBMITTED',
                assignment: { courseId: { in: courseIds } },
                student: { isActive: true, role: 'STUDENT' },
              },
              orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
              take: 25,
              select: {
                id: true,
                assignmentId: true,
                studentId: true,
                submittedAt: true,
                isLate: true,
                assignment: {
                  select: {
                    id: true,
                    courseId: true,
                    title: true,
                    maxScore: true,
                  },
                },
                student: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
            }),
            Promise.all(
              scope.accessibleCourses.map(async (c) => ({
                course: c,
                metrics: await computeCourseMetrics(c.id, now),
              }))
            ),
          ])
        : [[], [], []];

    const attendedTodayCourseSet = new Set(
      todayAttendanceGroups
        .filter((g) => g._count._all > 0)
        .map((g) => g.courseId)
    );

    const todayLessons = scope.todaySlots.map((slot) => ({
      slotId: slot.id,
      courseId: slot.courseId,
      courseCode: slot.course.code,
      courseTitle: slot.course.title,
      schoolClassName: slot.course.schoolClass?.name ?? null,
      roomCode: slot.room.code,
      roomName: slot.room.name,
      building: slot.room.building,
      dayOfWeek: slot.dayOfWeek,
      startTime: slot.startTime,
      endTime: slot.endTime,
      isReliefCoverage: slot.isReliefCoverage,
      attendanceTakenToday: attendedTodayCourseSet.has(slot.courseId),
    }));

    const unmarkedCourseIdsToday = new Set(
      todayLessons
        .filter((lesson) => !lesson.attendanceTakenToday)
        .map((lesson) => lesson.courseId)
    );

    const atRiskPupils = metricsPerCourse
      .flatMap(({ course, metrics }) =>
        metrics
          .filter((m) => m.riskLevel === 'HIGH' || m.riskLevel === 'MEDIUM')
          .map((m) => ({
            courseId: course.id,
            courseCode: course.code,
            courseTitle: course.title,
            studentId: m.studentId,
            studentName: m.studentName,
            riskLevel: m.riskLevel,
            riskFlags: m.riskFlags,
            effectiveAverage: m.effectiveAverage,
            attendanceRate: m.attendanceRate,
            missingPastDueCount: m.missingPastDueCount,
          }))
      )
      .sort((a, b) => {
        if (a.riskLevel !== b.riskLevel) {
          return a.riskLevel === 'HIGH' ? -1 : 1;
        }
        return (a.effectiveAverage ?? 100) - (b.effectiveAverage ?? 100);
      })
      .slice(0, 15);

    return NextResponse.json({
      todayDate: scope.todayUtc,
      todayDayOfWeek: scope.todayDayOfWeek,
      activeTerm: scope.activeTerm,
      todayLessons,
      pendingSubmissions: pendingSubmissions.map((sub) => {
        const courseMeta = courseById.get(sub.assignment.courseId);
        return {
          submissionId: sub.id,
          courseId: sub.assignment.courseId,
          courseCode: courseMeta?.code ?? '',
          courseTitle: courseMeta?.title ?? '',
          assignmentId: sub.assignment.id,
          assignmentTitle: sub.assignment.title,
          maxScore: sub.assignment.maxScore,
          studentId: sub.student.id,
          studentName: sub.student.name,
          submittedAt: sub.submittedAt,
          isLate: sub.isLate,
        };
      }),
      unmarkedTodayCount: unmarkedCourseIdsToday.size,
      atRiskPupils,
      homeroomClasses: scope.homeroomClasses,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
