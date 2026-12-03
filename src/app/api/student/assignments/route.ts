import { NextResponse } from 'next/server';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export type EffectiveAssignmentStatus =
  | 'OVERDUE'
  | 'DUE_SOON'
  | 'UPCOMING'
  | 'SUBMITTED'
  | 'GRADED';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const now = new Date();
    const nowMs = now.getTime();
    const soonThresholdMs = nowMs + SEVEN_DAYS_MS;

    const [activeTerm, rawAssignments] = await Promise.all([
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
      prisma.assignment.findMany({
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
          createdAt: true,
          course: {
            select: {
              id: true,
              code: true,
              title: true,
              department: true,
              teacher: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
          submissions: {
            where: { studentId: student.id },
            take: 1,
            select: {
              id: true,
              status: true,
              content: true,
              isLate: true,
              score: true,
              feedback: true,
              submittedAt: true,
              gradedAt: true,
            },
          },
        },
      }),
    ]);

    const counts = {
      total: 0,
      dueSoon: 0,
      overdue: 0,
      submitted: 0,
      graded: 0,
      upcoming: 0,
    };

    const assignments = rawAssignments.map((item) => {
      const submission = item.submissions[0] ?? null;
      const dueMs = item.dueDate.getTime();

      let effectiveStatus: EffectiveAssignmentStatus;
      if (submission?.status === 'GRADED') {
        effectiveStatus = 'GRADED';
        counts.graded += 1;
      } else if (submission?.status === 'SUBMITTED') {
        effectiveStatus = 'SUBMITTED';
        counts.submitted += 1;
      } else if (dueMs < nowMs) {
        effectiveStatus = 'OVERDUE';
        counts.overdue += 1;
      } else if (dueMs <= soonThresholdMs) {
        effectiveStatus = 'DUE_SOON';
        counts.dueSoon += 1;
      } else {
        effectiveStatus = 'UPCOMING';
        counts.upcoming += 1;
      }

      counts.total += 1;

      const pct =
        submission?.status === 'GRADED' &&
        submission.score !== null &&
        item.maxScore > 0
          ? Number(((submission.score / item.maxScore) * 100).toFixed(1))
          : null;

      return {
        id: item.id,
        courseId: item.courseId,
        courseCode: item.course.code,
        courseTitle: item.course.title,
        department: item.course.department,
        teacherName: item.course.teacher.name,
        title: item.title,
        description: item.description,
        topic: item.topic,
        category: item.category,
        maxScore: item.maxScore,
        weight: item.weight,
        dueDate: item.dueDate.toISOString(),
        effectiveStatus,
        pct,
        submission: submission
          ? {
              id: submission.id,
              status: submission.status,
              content: submission.content,
              isLate: submission.isLate,
              score: submission.score,
              feedback: submission.feedback,
              submittedAt: submission.submittedAt?.toISOString() ?? null,
              gradedAt: submission.gradedAt?.toISOString() ?? null,
            }
          : null,
      };
    });

    return NextResponse.json({
      activeTerm,
      assignments,
      counts,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
