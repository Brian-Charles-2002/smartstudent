import { NextResponse } from 'next/server';
import {
  calculateTargetGradeFeasibility,
  computeCourseMetrics,
  computeStudentProgressSnapshot,
} from '@/lib/analytics/studentMetrics';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { requireActiveStudentCourse } from '@/lib/student/helpers';

export async function GET(
  req: Request,
  context: { params: Promise<{ courseId: string }> }
): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const { courseId } = await context.params;
    const { course, enrollment } = await requireActiveStudentCourse(courseId, student.id);

    const [assignmentsRaw, attendance, snapshot] = await Promise.all([
      prisma.assignment.findMany({
        where: { courseId: course.id },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          courseId: true,
          title: true,
          description: true,
          topic: true,
          maxScore: true,
          weight: true,
          dueDate: true,
          createdAt: true,
          submissions: {
            where: { studentId: student.id },
            take: 1,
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
            },
          },
        },
      }),
      prisma.attendanceRecord.findMany({
        where: {
          courseId: course.id,
          studentId: student.id,
        },
        orderBy: [{ date: 'desc' }],
        select: {
          id: true,
          courseId: true,
          studentId: true,
          date: true,
          status: true,
          note: true,
        },
      }),
      course.term.isActive ? computeStudentProgressSnapshot(student.id) : Promise.resolve(null),
    ]);

    const snapshotCourseMetrics =
      snapshot?.courses.find((c) => c.courseId === course.id) ?? null;

    let metrics = snapshotCourseMetrics;
    if (!metrics) {
      const courseMetrics = await computeCourseMetrics(course.id);
      const studentMetric = courseMetrics.find((m) => m.studentId === student.id);
      if (studentMetric) {
        const targetFeasibility = calculateTargetGradeFeasibility({
          earnedWeightedPoints: studentMetric.earnedWeightedPoints,
          completedWeight: studentMetric.completedWeight,
          remainingWeight: studentMetric.remainingWeight,
        });
        metrics = {
          courseId: course.id,
          courseCode: course.code,
          courseTitle: course.title,
          department: course.department,
          teacherName: course.teacher.name,
          effectiveAverage: studentMetric.effectiveAverage,
          gradedAverage: studentMetric.gradedAverage,
          attendanceRate: studentMetric.attendanceRate,
          attendanceCounts: studentMetric.attendanceCounts,
          recentDelta: studentMetric.recentDelta,
          missingPastDueCount: studentMetric.missingPastDueCount,
          ungradedSubmittedCount: studentMetric.ungradedSubmittedCount,
          upcomingAssignmentCount: 0,
          earnedWeightedPoints: studentMetric.earnedWeightedPoints,
          completedWeight: studentMetric.completedWeight,
          remainingWeight: studentMetric.remainingWeight,
          totalWeight: studentMetric.totalWeight,
          riskFlags: studentMetric.riskFlags,
          riskLevel: studentMetric.riskLevel,
          targetFeasibility,
          weakTopics: [],
          upcomingAssignments: [],
          gradedItems: [],
        };
      }
    }

    const assignments = assignmentsRaw.map(({ submissions, ...assignment }) => {
      const submission = submissions[0] ?? null;
      return {
        ...assignment,
        submissionStatus: submission?.status ?? 'MISSING',
        isLate: submission?.isLate ?? false,
        score: submission?.score ?? null,
        feedback: submission?.feedback ?? null,
        submission,
      };
    });

    return NextResponse.json({
      course,
      enrollment,
      metrics,
      assignments,
      attendance,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
