import { z } from 'zod';
import { writeAuditLog } from '@/lib/audit';
import { type CourseStudentMetric } from '@/lib/analytics/studentMetrics';
import { DomainError } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export type CourseInsightType = 'EARLY_WARNING' | 'CLASS_WEAK_SPOTS';

export interface FormattedCourseInsight<T> {
  id: string;
  scope: string;
  targetId: string;
  type: string;
  provider: string;
  model: string;
  generatedAt: Date;
  createdBy: {
    id: string;
    name: string;
    email: string;
  };
  payload: T;
}

export interface CourseMetricRollup {
  enrolledCount: number;
  courseAverage: number | null;
  attendanceRate: number | null;
  ungradedSubmissionCount: number;
  flaggedAtRiskCount: number;
}

function round1(value: number): number {
  if (value === 0) return 0;
  const scaled = Math.round((value + Math.sign(value) * 1e-9) * 10) / 10;
  return scaled === 0 ? 0 : scaled;
}

/**
 * Parses a JSON request body or throws a structured 400 DomainError.
 */
export async function parseJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new DomainError(400, 'VALIDATION_ERROR', 'Invalid JSON request body');
  }
}

/**
 * Aggregates student-level CourseStudentMetric rows into course-level KPIs.
 */
export function summarizeCourseMetrics(
  metrics: CourseStudentMetric[]
): CourseMetricRollup {
  const enrolledCount = metrics.length;
  const averages = metrics
    .map((m) => m.effectiveAverage)
    .filter((v): v is number => v !== null);
  const courseAverage =
    averages.length === 0
      ? null
      : round1(averages.reduce((sum, v) => sum + v, 0) / averages.length);

  let present = 0;
  let late = 0;
  let excused = 0;
  let totalAttendance = 0;
  let ungradedSubmissionCount = 0;
  let flaggedAtRiskCount = 0;

  for (const m of metrics) {
    present += m.attendanceCounts.present;
    late += m.attendanceCounts.late;
    excused += m.attendanceCounts.excused;
    totalAttendance += m.attendanceCounts.total;
    ungradedSubmissionCount += m.ungradedSubmittedCount;
    if (m.riskLevel !== 'NONE') {
      flaggedAtRiskCount += 1;
    }
  }

  const attendanceRate =
    totalAttendance === 0
      ? null
      : round1(((present + 0.5 * late + excused) / totalAttendance) * 100);

  return {
    enrolledCount,
    courseAverage,
    attendanceRate,
    ungradedSubmissionCount,
    flaggedAtRiskCount,
  };
}

/**
 * Normalizes a date or ISO timestamp string to YYYY-MM-DD and validates it as a real calendar date.
 */
export function normalizeAttendanceDate(rawDate: string): string {
  const trimmed = rawDate.trim();
  const match = /^(\d{4}-\d{2}-\d{2})(?:([T ])(.+))?$/.exec(trimmed);
  if (!match) {
    throw new DomainError(
      400,
      'INVALID_DATE',
      'Date must be YYYY-MM-DD or a valid ISO timestamp'
    );
  }

  if (match[2] !== undefined && Number.isNaN(Date.parse(trimmed))) {
    throw new DomainError(400, 'INVALID_DATE', 'Date is not a valid timestamp');
  }

  const normalized = match[1];
  const [y, m, d] = normalized.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(utcDate.getTime()) ||
    utcDate.toISOString().slice(0, 10) !== normalized
  ) {
    throw new DomainError(400, 'INVALID_DATE', 'Date is not a valid calendar date');
  }

  return normalized;
}

/**
 * Verifies an assignment exists and belongs to the specified course.
 */
export async function verifyCourseAssignment(
  courseId: string,
  assignmentId: string
) {
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: {
      id: true,
      courseId: true,
      title: true,
      description: true,
      topic: true,
      maxScore: true,
      weight: true,
      dueDate: true,
    },
  });

  if (!assignment || assignment.courseId !== courseId) {
    throw new DomainError(404, 'NOT_FOUND', 'Assignment was not found in this course');
  }

  return assignment;
}

/**
 * Verifies a student is active and has an ACTIVE enrollment in the specified course.
 */
export async function verifyActiveEnrollment(
  courseId: string,
  studentId: string
) {
  const enrollment = await prisma.enrollment.findUnique({
    where: {
      courseId_studentId: { courseId, studentId },
    },
    select: {
      id: true,
      status: true,
      student: {
        select: {
          id: true,
          name: true,
          email: true,
          isActive: true,
        },
      },
    },
  });

  if (!enrollment || enrollment.status !== 'ACTIVE' || !enrollment.student.isActive) {
    throw new DomainError(
      400,
      'STUDENT_NOT_ENROLLED',
      'Student does not have an active enrollment in this course'
    );
  }

  return enrollment;
}

/**
 * Loads the latest cached course-scoped AIInsight matching the provided Zod schema.
 */
export async function getLatestCourseInsight<T>(
  courseId: string,
  type: CourseInsightType,
  schema: z.ZodType<T>
): Promise<FormattedCourseInsight<T> | null> {
  const record = await prisma.aIInsight.findFirst({
    where: {
      scope: 'COURSE',
      targetId: courseId,
      type,
    },
    orderBy: [{ generatedAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      scope: true,
      targetId: true,
      type: true,
      payloadJson: true,
      provider: true,
      model: true,
      generatedAt: true,
      createdBy: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  if (!record) {
    return null;
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(record.payloadJson);
  } catch {
    return null;
  }

  const validated = schema.safeParse(parsedRaw);
  if (!validated.success) {
    return null;
  }

  return {
    id: record.id,
    scope: record.scope,
    targetId: record.targetId,
    type: record.type,
    provider: record.provider,
    model: record.model,
    generatedAt: record.generatedAt,
    createdBy: record.createdBy,
    payload: validated.data,
  };
}

/**
 * Persists a newly generated course AIInsight and writes the corresponding AuditLog entry.
 */
export async function createAndAuditCourseInsight<T>(params: {
  courseId: string;
  teacherId: string;
  type: CourseInsightType;
  payload: T;
  provider: string;
  model: string;
}): Promise<FormattedCourseInsight<T>> {
  const created = await prisma.aIInsight.create({
    data: {
      scope: 'COURSE',
      targetId: params.courseId,
      type: params.type,
      payloadJson: JSON.stringify(params.payload),
      provider: params.provider,
      model: params.model,
      createdById: params.teacherId,
    },
    select: {
      id: true,
      scope: true,
      targetId: true,
      type: true,
      provider: true,
      model: true,
      generatedAt: true,
      createdBy: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  await writeAuditLog({
    actorId: params.teacherId,
    action: 'AI_INSIGHT_GENERATED',
    entityType: 'AIInsight',
    entityId: created.id,
    metadata: {
      scope: created.scope,
      targetId: created.targetId,
      type: created.type,
      provider: created.provider,
      model: created.model,
    },
  });

  return {
    ...created,
    payload: params.payload,
  };
}
