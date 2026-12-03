import { NextResponse } from 'next/server';
import { serializeCsvRows } from '@/lib/admin/csv';
import { writeAuditLog } from '@/lib/audit';
import { computeCourseMetrics } from '@/lib/analytics/studentMetrics';
import {
  computeZimsecGrade,
  resolveZimsecLevel,
} from '@/lib/analytics/zimsecGrading';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { batchMarksheetSchema } from '@/lib/teacher/assignments';
import { requireOwnedCourse } from '@/lib/teacher/guards';
import { parseJsonBody } from '@/lib/teacher/helpers';

export async function GET(
  req: Request,
  context: { params: Promise<{ courseId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { courseId } = await context.params;
    const course = await requireOwnedCourse(courseId, teacher.id);

    const [metrics, assignments, enrollments] = await Promise.all([
      computeCourseMetrics(course.id),
      prisma.assignment.findMany({
        where: { courseId: course.id },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          title: true,
          maxScore: true,
          weight: true,
          submissions: {
            select: {
              assignmentId: true,
              studentId: true,
              status: true,
              score: true,
            },
          },
        },
      }),
      prisma.enrollment.findMany({
        where: {
          courseId: course.id,
          status: 'ACTIVE',
          student: { isActive: true, role: 'STUDENT' },
        },
        select: {
          studentId: true,
          student: {
            select: {
              studentProfile: {
                select: { studentNumber: true, gradeLevel: true },
              },
            },
          },
        },
      }),
    ]);

    const profileByStudentId = new Map(
      enrollments.map((e) => [e.studentId, e.student.studentProfile])
    );

    const submissionScoreMap = new Map<string, number | null>();
    for (const assignment of assignments) {
      for (const sub of assignment.submissions) {
        submissionScoreMap.set(`${assignment.id}:${sub.studentId}`, sub.score);
      }
    }

    const headers = [
      'Student Number',
      'Pupil Name',
      ...assignments.map((a) => `${a.title} (/${a.maxScore})`),
      'Effective Average (%)',
      'ZIMSEC Grade',
    ];

    const rows = metrics.map((pupil) => {
      const profile = profileByStudentId.get(pupil.studentId);
      const zimsecLevel = resolveZimsecLevel(
        course.schoolClass?.level,
        profile?.gradeLevel
      );
      const zimsec = computeZimsecGrade(zimsecLevel, pupil.effectiveAverage);
      return [
        profile?.studentNumber ?? '—',
        pupil.studentName,
        ...assignments.map((a) => {
          const score = submissionScoreMap.get(`${a.id}:${pupil.studentId}`);
          return score === null || score === undefined ? '' : score;
        }),
        pupil.effectiveAverage === null ? '—' : pupil.effectiveAverage.toFixed(1),
        zimsec.label,
      ];
    });

    const csv = serializeCsvRows(headers, rows);
    const safeCode = course.code.replace(/[^a-zA-Z0-9_-]/g, '_');

    await writeAuditLog({
      actorId: teacher.id,
      action: 'DATA_EXPORTED',
      entityType: 'Course',
      entityId: course.id,
      metadata: {
        exportType: 'marksheet',
        courseCode: course.code,
        rowCount: rows.length,
      },
    });

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeCode}-marksheet.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ courseId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { courseId } = await context.params;
    await requireOwnedCourse(courseId, teacher.id, { requireActiveTerm: true });

    const rawBody = await parseJsonBody(req);
    const parsed = batchMarksheetSchema.parse(rawBody);

    // Deduplicate last entry wins per (assignmentId, studentId)
    const entryMap = new Map<
      string,
      { assignmentId: string; studentId: string; score: number }
    >();
    for (const entry of parsed.entries) {
      entryMap.set(`${entry.assignmentId}:${entry.studentId}`, entry);
    }
    const dedupedEntries = Array.from(entryMap.values());

    const assignmentIds = Array.from(
      new Set(dedupedEntries.map((e) => e.assignmentId))
    );
    const studentIds = Array.from(new Set(dedupedEntries.map((e) => e.studentId)));

    const [courseAssignments, activeEnrollments] = await Promise.all([
      prisma.assignment.findMany({
        where: { courseId, id: { in: assignmentIds } },
        select: { id: true, title: true, maxScore: true },
      }),
      prisma.enrollment.findMany({
        where: {
          courseId,
          status: 'ACTIVE',
          studentId: { in: studentIds },
          student: { isActive: true, role: 'STUDENT' },
        },
        select: { studentId: true },
      }),
    ]);

    const assignmentMap = new Map(courseAssignments.map((a) => [a.id, a]));
    const activeStudentSet = new Set(activeEnrollments.map((e) => e.studentId));

    for (const entry of dedupedEntries) {
      const assignment = assignmentMap.get(entry.assignmentId);
      if (!assignment) {
        throw new DomainError(
          404,
          'NOT_FOUND',
          `Assignment ${entry.assignmentId} was not found in this course`
        );
      }
      if (!activeStudentSet.has(entry.studentId)) {
        throw new DomainError(
          400,
          'STUDENT_NOT_ENROLLED',
          `Student ${entry.studentId} does not have an active enrollment in this course`
        );
      }
      if (entry.score < 0 || entry.score > assignment.maxScore) {
        throw new DomainError(
          400,
          'INVALID_SCORE',
          `Score for "${assignment.title}" must be between 0 and ${assignment.maxScore}`
        );
      }
    }

    const now = new Date();
    const saved = await prisma.$transaction(
      async (tx) => {
        for (const entry of dedupedEntries) {
          await tx.submission.upsert({
            where: {
              assignmentId_studentId: {
                assignmentId: entry.assignmentId,
                studentId: entry.studentId,
              },
            },
            update: {
              status: 'GRADED',
              score: entry.score,
              gradedAt: now,
              gradedById: teacher.id,
            },
            create: {
              assignmentId: entry.assignmentId,
              studentId: entry.studentId,
              content: '',
              status: 'GRADED',
              isLate: false,
              score: entry.score,
              feedback: null,
              submittedAt: null,
              gradedAt: now,
              gradedById: teacher.id,
            },
          });
        }
        return dedupedEntries.length;
      },
      { timeout: 30000 }
    );

    await writeAuditLog({
      actorId: teacher.id,
      action: 'MARKSHEET_BATCH_GRADED',
      entityType: 'Course',
      entityId: courseId,
      metadata: {
        courseId,
        updatedCount: saved,
        assignmentIds,
      },
    });

    return NextResponse.json({ updatedCount: saved });
  } catch (err) {
    return handleApiError(err);
  }
}
