import {
  computeCourseMetrics,
  computeCourseWeakSpots,
} from '@/lib/analytics/studentMetrics';
import { prisma } from '@/lib/db';
import { summarizeCourseMetrics } from '@/lib/teacher/helpers';
import { getTeacherActiveScope } from '@/lib/teacher/scope';

const TEACHER_PAGE_LABELS: Record<string, string> = {
  '/teacher': 'My Class Subjects & Teaching Day',
  '/teacher/homeroom': 'My Homeroom Hub',
  '/teacher/schedule': 'Weekly Timetable',
  '/teacher/requests': 'Leave Requests',
};

function resolveTeacherPageInfo(rawPath?: string): {
  path: string;
  label: string;
} {
  const trimmed = rawPath?.trim() ?? '';
  const path = trimmed.startsWith('/teacher') ? trimmed : '/teacher';
  if (TEACHER_PAGE_LABELS[path]) {
    return { path, label: TEACHER_PAGE_LABELS[path] };
  }
  if (path.startsWith('/teacher/courses/')) {
    return { path, label: 'Subject Classroom & Marksheet' };
  }
  return { path, label: 'Teacher Portal' };
}

export interface TeacherAssistantContext {
  generatedAtIso: string;
  teacher: {
    id: string;
    name: string;
    email: string;
  };
  currentPage: {
    path: string;
    label: string;
  };
  activeTerm: {
    id: string;
    name: string;
    academicYear: number;
    termNumber: number;
  } | null;
  courses: Array<{
    id: string;
    code: string;
    title: string;
    schoolClassName: string | null;
    schoolClassLevel: string | null;
    isReliefCoverage: boolean;
    enrolledCount: number;
    courseAverage: number | null;
    attendanceRate: number | null;
    ungradedSubmissionCount: number;
    flaggedAtRiskCount: number;
    weakTopics: Array<{
      topic: string;
      effectiveAveragePct: number | null;
    }>;
  }>;
  todayLessons: Array<{
    startTime: string;
    endTime: string;
    courseCode: string;
    roomCode: string;
    isReliefCoverage: boolean;
  }>;
  pendingSubmissions: Array<{
    courseCode: string;
    assignmentTitle: string;
    studentName: string;
    isLate: boolean;
  }>;
  atRiskPupils: Array<{
    courseCode: string;
    studentName: string;
    riskLevel: string;
    effectiveAverage: number | null;
    attendanceRate: number | null;
  }>;
  homeroomClasses: Array<{
    id: string;
    name: string;
    level: string;
    activePupils: number;
    registerMarkedToday: boolean;
    conductCounts: {
      merit: number;
      demerit: number;
      pastoral: number;
    };
  }>;
}

/**
 * Builds a strictly teacher-scoped operational snapshot (owned + relief courses,
 * weak spots, pending marking queue, today's lessons, and homeroom summaries).
 * Never queries fees, admin-only ledgers, other teachers' courses, or User.passwordHash.
 */
export async function buildTeacherAssistantContext(
  teacher: { id: string; name: string; email: string },
  currentPage?: string
): Promise<TeacherAssistantContext> {
  const now = new Date();
  const pageInfo = resolveTeacherPageInfo(currentPage);
  const scope = await getTeacherActiveScope(teacher.id, now);
  const courseIds = scope.accessibleCourses.map((c) => c.id);
  const courseById = new Map(scope.accessibleCourses.map((c) => [c.id, c]));

  const [courseAnalytics, pendingSubs, homeroomConductGroups] =
    await Promise.all([
      Promise.all(
        scope.accessibleCourses.map(async (c) => {
          const [metrics, weakSpots] = await Promise.all([
            computeCourseMetrics(c.id, now),
            computeCourseWeakSpots(c.id, now),
          ]);
          return {
            course: c,
            summary: summarizeCourseMetrics(metrics),
            metrics,
            weakSpots,
          };
        })
      ),
      courseIds.length > 0
        ? prisma.submission.findMany({
            where: {
              status: 'SUBMITTED',
              assignment: { courseId: { in: courseIds } },
              student: { isActive: true, role: 'STUDENT' },
            },
            orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
            take: 10,
            select: {
              isLate: true,
              assignment: { select: { title: true, courseId: true } },
              student: { select: { name: true } },
            },
          })
        : Promise.resolve([]),
      scope.homeroomClasses.length > 0 && scope.activeTerm
        ? prisma.studentConductNote.groupBy({
            by: ['schoolClassId', 'type'],
            where: {
              schoolClassId: { in: scope.homeroomClasses.map((h) => h.id) },
              termId: scope.activeTerm.id,
            },
            _count: { _all: true },
          })
        : Promise.resolve([]),
    ]);

  const atRiskPupils = courseAnalytics
    .flatMap(({ course, metrics }) =>
      metrics
        .filter((m) => m.riskLevel === 'HIGH' || m.riskLevel === 'MEDIUM')
        .map((m) => ({
          courseCode: course.code,
          studentName: m.studentName,
          riskLevel: m.riskLevel,
          effectiveAverage: m.effectiveAverage,
          attendanceRate: m.attendanceRate,
        }))
    )
    .slice(0, 12);

  return {
    generatedAtIso: now.toISOString(),
    teacher: {
      id: teacher.id,
      name: teacher.name,
      email: teacher.email,
    },
    currentPage: pageInfo,
    activeTerm: scope.activeTerm
      ? {
          id: scope.activeTerm.id,
          name: scope.activeTerm.name,
          academicYear: scope.activeTerm.academicYear,
          termNumber: scope.activeTerm.termNumber,
        }
      : null,
    courses: courseAnalytics.map(({ course, summary, weakSpots }) => ({
      id: course.id,
      code: course.code,
      title: course.title,
      schoolClassName: course.schoolClassName,
      schoolClassLevel: course.schoolClassLevel,
      isReliefCoverage: course.isReliefCoverage,
      enrolledCount: summary.enrolledCount,
      courseAverage: summary.courseAverage,
      attendanceRate: summary.attendanceRate,
      ungradedSubmissionCount: summary.ungradedSubmissionCount,
      flaggedAtRiskCount: summary.flaggedAtRiskCount,
      weakTopics: weakSpots.topics
        .filter((t) => (t.effectiveAveragePct ?? 100) < 75 || t.missingPastDueCount > 0)
        .slice(0, 4)
        .map((t) => ({
          topic: t.topic,
          effectiveAveragePct: t.effectiveAveragePct,
        })),
    })),
    todayLessons: scope.todaySlots.map((slot) => ({
      startTime: slot.startTime,
      endTime: slot.endTime,
      courseCode: slot.course.code,
      roomCode: slot.room.code,
      isReliefCoverage: slot.isReliefCoverage,
    })),
    pendingSubmissions: pendingSubs.map((sub) => ({
      courseCode: courseById.get(sub.assignment.courseId)?.code ?? '',
      assignmentTitle: sub.assignment.title,
      studentName: sub.student.name,
      isLate: sub.isLate,
    })),
    atRiskPupils,
    homeroomClasses: scope.homeroomClasses.map((hc) => {
      const counts = { merit: 0, demerit: 0, pastoral: 0 };
      for (const row of homeroomConductGroups) {
        if (row.schoolClassId !== hc.id) continue;
        if (row.type === 'MERIT') counts.merit += row._count._all;
        else if (row.type === 'DEMERIT') counts.demerit += row._count._all;
        else counts.pastoral += row._count._all;
      }
      return {
        id: hc.id,
        name: hc.name,
        level: hc.level,
        activePupils: hc.activePupils,
        registerMarkedToday: hc.registerMarkedToday,
        conductCounts: counts,
      };
    }),
  };
}

/**
 * Formats the system prompt for the floating Teacher AI Copilot.
 */
export function buildTeacherAssistantSystemPrompt(
  context: TeacherAssistantContext
): string {
  return [
    `You are the EduPulse Teacher AI Copilot assisting teacher ${context.teacher.name} (${context.teacher.email}).`,
    `Current portal screen: ${context.currentPage.label} (${context.currentPage.path}).`,
    'School context: Zimbabwean Primary (Grade 1-Grade 7) and Secondary (Form 1-Form 6) school using ZIMSEC grading (PRIMARY_UNITS 1-9, ZJC_OLEVEL A-U, ALEVEL A-F with 5-0 points).',
    '',
    'Strict Rules:',
    '1. Ground every pupil name, subject code, average, weak topic, timetable lesson, and homeroom count strictly in the live JSON snapshot below. Never invent data or mention school-wide financial/fee information.',
    '2. You are a read-only teaching & drafting assistant: help prioritize marking, spot struggling pupils, prepare re-teaching plans or ZIMSEC revision questions, and guide the teacher to `/teacher`, `/teacher/homeroom`, `/teacher/schedule`, `/teacher/requests`, or `/teacher/courses/[id]`.',
    '3. Keep replies concise, crisp, and scannable in plain text using simple "- " bullets when listing items — avoid decorative asterisks (*), bold (**), markdown headings (###), or tables.',
    '',
    'Live Teacher Scope Snapshot JSON:',
    JSON.stringify(context),
  ].join('\n');
}
