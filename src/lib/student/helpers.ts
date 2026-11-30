import { StudyPlanSchema, type StudyPlan } from '@/lib/ai/schemas';
import { type StudentProgressSnapshot } from '@/lib/analytics/studentMetrics';
import { DomainError } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export interface FormattedStudentStudyPlanInsight {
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
  payload: StudyPlan;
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
 * Verifies a course exists and the student holds an ACTIVE enrollment in it.
 */
export async function requireActiveStudentCourse(courseId: string, studentId: string) {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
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
      teacher: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  if (!course) {
    throw new DomainError(404, 'NOT_FOUND', 'Course was not found');
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: {
      courseId_studentId: { courseId: course.id, studentId },
    },
    select: {
      id: true,
      status: true,
      enrolledAt: true,
      droppedAt: true,
    },
  });

  if (!enrollment || enrollment.status !== 'ACTIVE') {
    throw new DomainError(
      403,
      'FORBIDDEN',
      'You do not have an active enrollment in this course'
    );
  }

  return { course, enrollment };
}

/**
 * Loads the latest cached STUDY_PLAN AIInsight for a student, validated against StudyPlanSchema.
 */
export async function getLatestStudentStudyPlan(
  studentId: string
): Promise<FormattedStudentStudyPlanInsight | null> {
  const record = await prisma.aIInsight.findFirst({
    where: {
      scope: 'STUDENT',
      targetId: studentId,
      type: 'STUDY_PLAN',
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

  const validated = StudyPlanSchema.safeParse(parsedRaw);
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
 * Formats deterministic target-grade feasibility math across a student's active courses
 * for injection into Study Coach AI prompts.
 */
export function buildTargetFeasibilitySummary(
  snapshot: StudentProgressSnapshot
): string {
  if (snapshot.courses.length === 0) {
    return 'No active-term course enrollments found.';
  }

  return snapshot.courses
    .map((course) => {
      const targets = course.targetFeasibility
        .map((t) => {
          if (t.alreadyAchieved) {
            return `${t.targetPct}%: already achieved`;
          }
          if (t.requiredAvgOnRemainingPct === null) {
            return `${t.targetPct}%: no remaining weight (achievable=${t.isAchievable})`;
          }
          return `${t.targetPct}%: needs ${t.requiredAvgOnRemainingPct}% avg on remaining ${course.remainingWeight}% weight (achievable=${t.isAchievable})`;
        })
        .join('; ');

      return `${course.courseCode} (${course.courseTitle}) — effectiveAvg=${course.effectiveAverage ?? 'N/A'}%, completedWeight=${course.completedWeight}%, remainingWeight=${course.remainingWeight}% | ${targets}`;
    })
    .join('\n');
}
