import { prisma } from '@/lib/db';

/**
 * Thresholds governing deterministic academic risk detection.
 */
export const RISK_THRESHOLDS = {
  minAveragePct: 70,
  minAttendancePct: 80,
  minMissingPastDue: 2,
  maxDropPct: 12,
} as const;

export type RiskFlag =
  | 'LOW_AVERAGE'
  | 'LOW_ATTENDANCE'
  | 'MISSING_WORK'
  | 'SCORE_DROP';

export type RiskLevel = 'HIGH' | 'MEDIUM' | 'WATCH' | 'NONE';

export interface TargetFeasibility {
  targetPct: number;
  requiredAvgOnRemainingPct: number | null;
  isAchievable: boolean;
  alreadyAchieved: boolean;
}

export interface AttendanceCounts {
  present: number;
  absent: number;
  late: number;
  excused: number;
  total: number;
}

export interface CourseStudentMetric {
  courseId: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  effectiveAverage: number | null;
  gradedAverage: number | null;
  attendanceRate: number | null;
  attendanceCounts: AttendanceCounts;
  recentDelta: number | null;
  missingPastDueCount: number;
  ungradedSubmittedCount: number;
  gradedCount: number;
  earnedWeightedPoints: number;
  completedWeight: number;
  remainingWeight: number;
  totalWeight: number;
  riskFlags: RiskFlag[];
  riskLevel: RiskLevel;
}

export interface TopicWeakSpotMetric {
  topic: string;
  assignmentCount: number;
  assignmentTitles: string[];
  gradedCount: number;
  missingPastDueCount: number;
  lowScoreCount: number;
  averagePct: number | null;
  effectiveAveragePct: number | null;
}

export interface CourseWeakSpotMetrics {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  department: string;
  activeStudentCount: number;
  courseAveragePct: number | null;
  topics: TopicWeakSpotMetric[];
}

export interface StudentTopicSummary {
  topic: string;
  averagePct: number | null;
  missingCount: number;
}

export interface StudentGradedItem {
  assignmentId: string;
  title: string;
  topic: string;
  dueDate: string;
  score: number;
  maxScore: number;
  pct: number;
  weight: number;
  isLate: boolean;
}

export interface StudentUpcomingAssignment {
  assignmentId: string;
  title: string;
  topic: string;
  dueDate: string;
  weight: number;
  maxScore: number;
  submissionStatus: string;
}

export interface StudentCourseProgress {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  department: string;
  teacherName: string;
  effectiveAverage: number | null;
  gradedAverage: number | null;
  attendanceRate: number | null;
  attendanceCounts: AttendanceCounts;
  recentDelta: number | null;
  missingPastDueCount: number;
  ungradedSubmittedCount: number;
  upcomingAssignmentCount: number;
  earnedWeightedPoints: number;
  completedWeight: number;
  remainingWeight: number;
  totalWeight: number;
  riskFlags: RiskFlag[];
  riskLevel: RiskLevel;
  targetFeasibility: TargetFeasibility[];
  weakTopics: StudentTopicSummary[];
  upcomingAssignments: StudentUpcomingAssignment[];
  gradedItems: StudentGradedItem[];
}

export interface StudentProgressSnapshot {
  studentId: string;
  studentName: string;
  studentEmail: string;
  isActive: boolean;
  termId: string | null;
  termName: string | null;
  overallAverage: number | null;
  overallAttendanceRate: number | null;
  totalMissingPastDue: number;
  highestRiskLevel: RiskLevel;
  courses: StudentCourseProgress[];
  weakestTopics: Array<{
    courseId: string;
    courseCode: string;
    topic: string;
    averagePct: number | null;
    missingCount: number;
  }>;
  upcomingDeadlines: Array<
    StudentUpcomingAssignment & {
      courseId: string;
      courseCode: string;
    }
  >;
  gradeTrend: Array<
    StudentGradedItem & {
      courseId: string;
      courseCode: string;
    }
  >;
}

export interface CourseAggregateSummary {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  department: string;
  teacherName: string;
  enrolledCount: number;
  averageGrade: number | null;
  attendanceRate: number | null;
  atRiskCount: number;
  highRiskCount: number;
  missingPastDueTotal: number;
}

export interface DepartmentAggregateSummary {
  department: string;
  courseCount: number;
  enrollmentCount: number;
  averageGrade: number | null;
  attendanceRate: number | null;
  atRiskCount: number;
}

export interface SchoolAggregateMetrics {
  termId: string | null;
  termName: string | null;
  activeStudentCount: number;
  enrolledStudentCount: number;
  activeTeacherCount: number;
  activeCourseCount: number;
  activeEnrollmentCount: number;
  schoolAverageGrade: number | null;
  schoolAttendanceRate: number | null;
  atRiskStudentCount: number;
  highRiskStudentCount: number;
  departments: DepartmentAggregateSummary[];
  courses: CourseAggregateSummary[];
}

interface AssignmentRecordInput {
  id: string;
  title: string;
  topic: string;
  maxScore: number;
  weight: number;
  dueDate: Date;
  createdAt: Date;
}

interface SubmissionRecordInput {
  assignmentId: string;
  studentId: string;
  status: string;
  score: number | null;
  isLate: boolean;
}

interface AttendanceRecordInput {
  studentId: string;
  status: string;
}

const DEFAULT_TARGET_PCTS = [70, 80, 85, 90] as const;

const RISK_PRIORITY: Record<RiskLevel, number> = {
  NONE: 0,
  WATCH: 1,
  MEDIUM: 2,
  HIGH: 3,
};

function round1(value: number): number {
  if (value === 0) return 0;
  const scaled = Math.round((value + Math.sign(value) * 1e-9) * 10) / 10;
  return scaled === 0 ? 0 : scaled;
}

function meanOrNull(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null);
  if (valid.length === 0) return null;
  return round1(valid.reduce((acc, v) => acc + v, 0) / valid.length);
}

function createEmptyAttendanceCounts(): AttendanceCounts {
  return { present: 0, absent: 0, late: 0, excused: 0, total: 0 };
}

function accumulateAttendanceStatus(
  counts: AttendanceCounts,
  status: string,
  delta: number = 1
): void {
  if (status === 'PRESENT') counts.present += delta;
  else if (status === 'ABSENT') counts.absent += delta;
  else if (status === 'LATE') counts.late += delta;
  else if (status === 'EXCUSED') counts.excused += delta;
  counts.total += delta;
}

function computeAttendanceMetricsFromCounts(counts: AttendanceCounts): {
  rate: number | null;
  counts: AttendanceCounts;
} {
  const rate =
    counts.total === 0
      ? null
      : round1(((counts.present + 0.5 * counts.late + counts.excused) / counts.total) * 100);
  return { rate, counts };
}

function computeAttendanceMetrics(records: AttendanceRecordInput[]): {
  rate: number | null;
  counts: AttendanceCounts;
} {
  const counts = createEmptyAttendanceCounts();
  for (const r of records) {
    accumulateAttendanceStatus(counts, r.status, 1);
  }
  return computeAttendanceMetricsFromCounts(counts);
}

function computeRiskFlags(params: {
  effectiveAverage: number | null;
  attendanceRate: number | null;
  missingPastDueCount: number;
  recentDelta: number | null;
}): RiskFlag[] {
  const flags: RiskFlag[] = [];
  if (
    params.effectiveAverage !== null &&
    params.effectiveAverage < RISK_THRESHOLDS.minAveragePct
  ) {
    flags.push('LOW_AVERAGE');
  }
  if (
    params.attendanceRate !== null &&
    params.attendanceRate < RISK_THRESHOLDS.minAttendancePct
  ) {
    flags.push('LOW_ATTENDANCE');
  }
  if (params.missingPastDueCount >= RISK_THRESHOLDS.minMissingPastDue) {
    flags.push('MISSING_WORK');
  }
  if (
    params.recentDelta !== null &&
    params.recentDelta <= -RISK_THRESHOLDS.maxDropPct
  ) {
    flags.push('SCORE_DROP');
  }
  return flags;
}

function computeRiskLevel(
  flags: RiskFlag[],
  effectiveAverage: number | null
): RiskLevel {
  if (flags.length === 0) return 'NONE';
  if (flags.length >= 2 || (effectiveAverage !== null && effectiveAverage < 60)) {
    return 'HIGH';
  }
  if (
    flags.includes('LOW_AVERAGE') ||
    flags.includes('LOW_ATTENDANCE') ||
    flags.includes('MISSING_WORK')
  ) {
    return 'MEDIUM';
  }
  return 'WATCH';
}

function sortAssignmentsChronologically(
  assignments: AssignmentRecordInput[]
): AssignmentRecordInput[] {
  return [...assignments].sort((a, b) => {
    const dueDiff = a.dueDate.getTime() - b.dueDate.getTime();
    if (dueDiff !== 0) return dueDiff;
    const createdDiff = a.createdAt.getTime() - b.createdAt.getTime();
    if (createdDiff !== 0) return createdDiff;
    return a.id.localeCompare(b.id);
  });
}

function evaluateStudentCourse(params: {
  assignments: AssignmentRecordInput[];
  submissionsByAssignment: Map<string, SubmissionRecordInput>;
  attendanceRecords: AttendanceRecordInput[];
  attendanceCounts?: AttendanceCounts;
  now: Date;
}) {
  const ordered = sortAssignmentsChronologically(params.assignments);

  let effectiveNumerator = 0;
  let completedWeight = 0;
  let remainingWeight = 0;
  let totalWeight = 0;
  let earnedWeightedPoints = 0;

  let gradedNumerator = 0;
  let gradedWeight = 0;

  let missingPastDueCount = 0;
  let ungradedSubmittedCount = 0;
  let upcomingAssignmentCount = 0;

  const gradedItems: StudentGradedItem[] = [];
  const upcomingAssignments: StudentUpcomingAssignment[] = [];
  const topicAccum = new Map<
    string,
    { gradedPcts: number[]; missingCount: number }
  >();

  const ensureTopic = (topic: string) => {
    let entry = topicAccum.get(topic);
    if (!entry) {
      entry = { gradedPcts: [], missingCount: 0 };
      topicAccum.set(topic, entry);
    }
    return entry;
  };

  for (const assignment of ordered) {
    if (assignment.weight <= 0 || assignment.maxScore <= 0) continue;

    totalWeight += assignment.weight;
    const sub = params.submissionsByAssignment.get(assignment.id);
    const isPastDue = assignment.dueDate.getTime() < params.now.getTime();

    if (sub && sub.status === 'GRADED' && sub.score !== null) {
      const pct = (sub.score / assignment.maxScore) * 100;
      effectiveNumerator += pct * assignment.weight;
      completedWeight += assignment.weight;
      earnedWeightedPoints += (sub.score / assignment.maxScore) * assignment.weight;

      gradedNumerator += pct * assignment.weight;
      gradedWeight += assignment.weight;

      gradedItems.push({
        assignmentId: assignment.id,
        title: assignment.title,
        topic: assignment.topic,
        dueDate: assignment.dueDate.toISOString(),
        score: sub.score,
        maxScore: assignment.maxScore,
        pct: round1(pct),
        weight: assignment.weight,
        isLate: sub.isLate,
      });

      ensureTopic(assignment.topic).gradedPcts.push(pct);
    } else if (isPastDue && (!sub || sub.status === 'MISSING')) {
      completedWeight += assignment.weight;
      missingPastDueCount += 1;
      ensureTopic(assignment.topic).missingCount += 1;
    } else {
      remainingWeight += assignment.weight;
      if (sub?.status === 'SUBMITTED') {
        ungradedSubmittedCount += 1;
      }
      if (!isPastDue) {
        if (!sub || sub.status === 'MISSING') {
          upcomingAssignmentCount += 1;
        }
        upcomingAssignments.push({
          assignmentId: assignment.id,
          title: assignment.title,
          topic: assignment.topic,
          dueDate: assignment.dueDate.toISOString(),
          weight: assignment.weight,
          maxScore: assignment.maxScore,
          submissionStatus: sub?.status ?? 'MISSING',
        });
      }
    }
  }

  const effectiveAverage =
    completedWeight === 0 ? null : round1(effectiveNumerator / completedWeight);
  const gradedAverage =
    gradedWeight === 0 ? null : round1(gradedNumerator / gradedWeight);

  let recentDelta: number | null = null;
  if (gradedItems.length >= 2) {
    const latest = gradedItems[gradedItems.length - 1].pct;
    const priorStart = Math.max(0, gradedItems.length - 3);
    const priorItems = gradedItems.slice(priorStart, gradedItems.length - 1);
    const priorAvg =
      priorItems.reduce((sum, item) => sum + item.pct, 0) / priorItems.length;
    recentDelta = round1(latest - priorAvg);
  }

  const attendance = params.attendanceCounts
    ? computeAttendanceMetricsFromCounts(params.attendanceCounts)
    : computeAttendanceMetrics(params.attendanceRecords);
  const riskFlags = computeRiskFlags({
    effectiveAverage,
    attendanceRate: attendance.rate,
    missingPastDueCount,
    recentDelta,
  });
  const riskLevel = computeRiskLevel(riskFlags, effectiveAverage);

  const weakTopics: StudentTopicSummary[] = Array.from(topicAccum.entries())
    .map(([topic, data]) => ({
      topic,
      averagePct:
        data.gradedPcts.length === 0
          ? null
          : round1(
              data.gradedPcts.reduce((sum, v) => sum + v, 0) /
                data.gradedPcts.length
            ),
      missingCount: data.missingCount,
    }))
    .sort((a, b) => {
      if (a.averagePct === null && b.averagePct === null) {
        return a.topic.localeCompare(b.topic);
      }
      if (a.averagePct === null) return 1;
      if (b.averagePct === null) return -1;
      return a.averagePct - b.averagePct || a.topic.localeCompare(b.topic);
    });

  return {
    effectiveAverage,
    gradedAverage,
    attendanceRate: attendance.rate,
    attendanceCounts: attendance.counts,
    recentDelta,
    missingPastDueCount,
    ungradedSubmittedCount,
    upcomingAssignmentCount,
    gradedCount: gradedItems.length,
    earnedWeightedPoints,
    completedWeight,
    remainingWeight,
    totalWeight,
    riskFlags,
    riskLevel,
    gradedItems,
    upcomingAssignments,
    weakTopics,
  };
}

/**
 * Calculates required average percentages on remaining course weight to reach target grades.
 */
export function calculateTargetGradeFeasibility(
  state: {
    earnedWeightedPoints: number;
    completedWeight: number;
    remainingWeight: number;
  },
  targets: number[] = [...DEFAULT_TARGET_PCTS]
): TargetFeasibility[] {
  const totalWeight = state.completedWeight + state.remainingWeight;

  return targets.map((targetPct) => {
    if (state.remainingWeight <= 0) {
      if (state.completedWeight <= 0) {
        return {
          targetPct,
          requiredAvgOnRemainingPct: null,
          isAchievable: false,
          alreadyAchieved: false,
        };
      }
      const currentPct = (state.earnedWeightedPoints / state.completedWeight) * 100;
      const achieved = currentPct + 1e-9 >= targetPct;
      return {
        targetPct,
        requiredAvgOnRemainingPct: null,
        isAchievable: achieved,
        alreadyAchieved: achieved,
      };
    }

    const targetTotalPoints = (targetPct / 100) * totalWeight;
    const neededPoints = targetTotalPoints - state.earnedWeightedPoints;
    const alreadyAchieved = neededPoints <= 1e-9;

    if (alreadyAchieved) {
      return {
        targetPct,
        requiredAvgOnRemainingPct: 0,
        isAchievable: true,
        alreadyAchieved: true,
      };
    }

    const requiredPct = round1((neededPoints / state.remainingWeight) * 100);
    return {
      targetPct,
      requiredAvgOnRemainingPct: requiredPct,
      isAchievable: requiredPct <= 100,
      alreadyAchieved: false,
    };
  });
}

/**
 * Computes deterministic grade, attendance, and risk metrics for all active students
 * with ACTIVE enrollments in a course.
 */
export async function computeCourseMetrics(
  courseId: string,
  now: Date = new Date()
): Promise<CourseStudentMetric[]> {
  const course = await prisma.course.findUniqueOrThrow({
    where: { id: courseId },
    select: {
      id: true,
      enrollments: {
        where: {
          status: 'ACTIVE',
          student: { isActive: true, role: 'STUDENT' },
        },
        select: {
          student: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: { student: { name: 'asc' } },
      },
      assignments: {
        select: {
          id: true,
          title: true,
          topic: true,
          maxScore: true,
          weight: true,
          dueDate: true,
          createdAt: true,
        },
      },
      attendanceRecords: {
        select: {
          studentId: true,
          status: true,
        },
      },
    },
  });

  const activeStudentIds = course.enrollments.map((e) => e.student.id);
  if (activeStudentIds.length === 0) return [];

  const assignmentIds = course.assignments.map((a) => a.id);
  const submissions =
    assignmentIds.length === 0
      ? []
      : await prisma.submission.findMany({
          where: {
            assignmentId: { in: assignmentIds },
            studentId: { in: activeStudentIds },
          },
          select: {
            assignmentId: true,
            studentId: true,
            status: true,
            score: true,
            isLate: true,
          },
        });

  const subsByStudent = new Map<string, Map<string, SubmissionRecordInput>>();
  for (const sub of submissions) {
    let map = subsByStudent.get(sub.studentId);
    if (!map) {
      map = new Map();
      subsByStudent.set(sub.studentId, map);
    }
    map.set(sub.assignmentId, sub);
  }

  const attendanceByStudent = new Map<string, AttendanceRecordInput[]>();
  for (const rec of course.attendanceRecords) {
    let list = attendanceByStudent.get(rec.studentId);
    if (!list) {
      list = [];
      attendanceByStudent.set(rec.studentId, list);
    }
    list.push(rec);
  }

  return course.enrollments.map(({ student }) => {
    const evaluated = evaluateStudentCourse({
      assignments: course.assignments,
      submissionsByAssignment: subsByStudent.get(student.id) ?? new Map(),
      attendanceRecords: attendanceByStudent.get(student.id) ?? [],
      now,
    });

    return {
      courseId: course.id,
      studentId: student.id,
      studentName: student.name,
      studentEmail: student.email,
      effectiveAverage: evaluated.effectiveAverage,
      gradedAverage: evaluated.gradedAverage,
      attendanceRate: evaluated.attendanceRate,
      attendanceCounts: evaluated.attendanceCounts,
      recentDelta: evaluated.recentDelta,
      missingPastDueCount: evaluated.missingPastDueCount,
      ungradedSubmittedCount: evaluated.ungradedSubmittedCount,
      gradedCount: evaluated.gradedCount,
      earnedWeightedPoints: evaluated.earnedWeightedPoints,
      completedWeight: evaluated.completedWeight,
      remainingWeight: evaluated.remainingWeight,
      totalWeight: evaluated.totalWeight,
      riskFlags: evaluated.riskFlags,
      riskLevel: evaluated.riskLevel,
    };
  });
}

/**
 * Aggregates class performance by Assignment.topic for active students in a course,
 * sorted by lowest average first.
 */
export async function computeCourseWeakSpots(
  courseId: string,
  now: Date = new Date()
): Promise<CourseWeakSpotMetrics> {
  const course = await prisma.course.findUniqueOrThrow({
    where: { id: courseId },
    select: {
      id: true,
      code: true,
      title: true,
      department: true,
      enrollments: {
        where: {
          status: 'ACTIVE',
          student: { isActive: true, role: 'STUDENT' },
        },
        select: { studentId: true },
      },
      assignments: {
        select: {
          id: true,
          title: true,
          topic: true,
          maxScore: true,
          weight: true,
          dueDate: true,
          createdAt: true,
        },
      },
    },
  });

  const activeStudentIds = course.enrollments.map((e) => e.studentId);
  const assignmentIds = course.assignments.map((a) => a.id);

  const submissions =
    activeStudentIds.length === 0 || assignmentIds.length === 0
      ? []
      : await prisma.submission.findMany({
          where: {
            assignmentId: { in: assignmentIds },
            studentId: { in: activeStudentIds },
          },
          select: {
            assignmentId: true,
            studentId: true,
            status: true,
            score: true,
          },
        });

  const subLookup = new Map<string, (typeof submissions)[number]>();
  for (const sub of submissions) {
    subLookup.set(`${sub.assignmentId}:${sub.studentId}`, sub);
  }

  const topicMap = new Map<
    string,
    {
      assignmentCount: number;
      assignmentTitles: string[];
      gradedScoresPct: number[];
      effectiveScoresPct: number[];
      missingPastDueCount: number;
      lowScoreCount: number;
    }
  >();

  for (const assignment of course.assignments) {
    let bucket = topicMap.get(assignment.topic);
    if (!bucket) {
      bucket = {
        assignmentCount: 0,
        assignmentTitles: [],
        gradedScoresPct: [],
        effectiveScoresPct: [],
        missingPastDueCount: 0,
        lowScoreCount: 0,
      };
      topicMap.set(assignment.topic, bucket);
    }

    bucket.assignmentCount += 1;
    bucket.assignmentTitles.push(assignment.title);

    if (assignment.maxScore <= 0) continue;
    const isPastDue = assignment.dueDate.getTime() < now.getTime();

    for (const studentId of activeStudentIds) {
      const sub = subLookup.get(`${assignment.id}:${studentId}`);
      if (sub && sub.status === 'GRADED' && sub.score !== null) {
        const pct = (sub.score / assignment.maxScore) * 100;
        bucket.gradedScoresPct.push(pct);
        bucket.effectiveScoresPct.push(pct);
        if (pct < RISK_THRESHOLDS.minAveragePct) {
          bucket.lowScoreCount += 1;
        }
      } else if (isPastDue && (!sub || sub.status === 'MISSING')) {
        bucket.missingPastDueCount += 1;
        bucket.effectiveScoresPct.push(0);
      }
    }
  }

  const topics: TopicWeakSpotMetric[] = Array.from(topicMap.entries())
    .map(([topic, data]) => {
      const averagePct =
        data.gradedScoresPct.length === 0
          ? null
          : round1(
              data.gradedScoresPct.reduce((sum, v) => sum + v, 0) /
                data.gradedScoresPct.length
            );
      const effectiveAveragePct =
        data.effectiveScoresPct.length === 0
          ? null
          : round1(
              data.effectiveScoresPct.reduce((sum, v) => sum + v, 0) /
                data.effectiveScoresPct.length
            );

      return {
        topic,
        assignmentCount: data.assignmentCount,
        assignmentTitles: data.assignmentTitles,
        gradedCount: data.gradedScoresPct.length,
        missingPastDueCount: data.missingPastDueCount,
        lowScoreCount: data.lowScoreCount,
        averagePct,
        effectiveAveragePct,
      };
    })
    .sort((a, b) => {
      const aSort = a.effectiveAveragePct ?? a.averagePct;
      const bSort = b.effectiveAveragePct ?? b.averagePct;
      if (aSort === null && bSort === null) return a.topic.localeCompare(b.topic);
      if (aSort === null) return 1;
      if (bSort === null) return -1;
      return aSort - bSort || a.topic.localeCompare(b.topic);
    });

  const studentMetrics = await computeCourseMetrics(courseId, now);
  const courseAveragePct = meanOrNull(
    studentMetrics.map((m) => m.effectiveAverage)
  );

  return {
    courseId: course.id,
    courseCode: course.code,
    courseTitle: course.title,
    department: course.department,
    activeStudentCount: activeStudentIds.length,
    courseAveragePct,
    topics,
  };
}

/**
 * Computes a complete academic progress snapshot for a student scoped to active-term,
 * ACTIVE enrollments. Returns an empty snapshot if the student is deactivated.
 */
export async function computeStudentProgressSnapshot(
  studentId: string,
  now: Date = new Date()
): Promise<StudentProgressSnapshot> {
  const student = await prisma.user.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      name: true,
      email: true,
      isActive: true,
    },
  });

  if (!student) {
    throw new Error(`Student not found: ${studentId}`);
  }

  const activeTerm = await prisma.term.findFirst({
    where: { isActive: true },
    select: { id: true, name: true },
  });

  if (!student.isActive || !activeTerm) {
    return {
      studentId: student.id,
      studentName: student.name,
      studentEmail: student.email,
      isActive: student.isActive,
      termId: activeTerm?.id ?? null,
      termName: activeTerm?.name ?? null,
      overallAverage: null,
      overallAttendanceRate: null,
      totalMissingPastDue: 0,
      highestRiskLevel: 'NONE',
      courses: [],
      weakestTopics: [],
      upcomingDeadlines: [],
      gradeTrend: [],
    };
  }

  const enrollments = await prisma.enrollment.findMany({
    where: {
      studentId: student.id,
      status: 'ACTIVE',
      course: { termId: activeTerm.id },
    },
    select: {
      course: {
        select: {
          id: true,
          code: true,
          title: true,
          department: true,
          teacher: { select: { name: true } },
          assignments: {
            select: {
              id: true,
              title: true,
              topic: true,
              maxScore: true,
              weight: true,
              dueDate: true,
              createdAt: true,
            },
          },
          attendanceRecords: {
            where: { studentId: student.id },
            select: {
              studentId: true,
              status: true,
            },
          },
        },
      },
    },
    orderBy: { course: { code: 'asc' } },
  });

  const allAssignmentIds = enrollments.flatMap((e) =>
    e.course.assignments.map((a) => a.id)
  );
  const submissions =
    allAssignmentIds.length === 0
      ? []
      : await prisma.submission.findMany({
          where: {
            studentId: student.id,
            assignmentId: { in: allAssignmentIds },
          },
          select: {
            assignmentId: true,
            studentId: true,
            status: true,
            score: true,
            isLate: true,
          },
        });

  const subsByAssignment = new Map<string, SubmissionRecordInput>();
  for (const sub of submissions) {
    subsByAssignment.set(sub.assignmentId, sub);
  }

  const courses: StudentCourseProgress[] = [];
  const allAttendanceRecords: AttendanceRecordInput[] = [];
  const weakestTopics: StudentProgressSnapshot['weakestTopics'] = [];
  const upcomingDeadlines: StudentProgressSnapshot['upcomingDeadlines'] = [];
  const gradeTrend: StudentProgressSnapshot['gradeTrend'] = [];

  for (const { course } of enrollments) {
    allAttendanceRecords.push(...course.attendanceRecords);

    const evaluated = evaluateStudentCourse({
      assignments: course.assignments,
      submissionsByAssignment: subsByAssignment,
      attendanceRecords: course.attendanceRecords,
      now,
    });

    const targetFeasibility = calculateTargetGradeFeasibility({
      earnedWeightedPoints: evaluated.earnedWeightedPoints,
      completedWeight: evaluated.completedWeight,
      remainingWeight: evaluated.remainingWeight,
    });

    courses.push({
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      department: course.department,
      teacherName: course.teacher.name,
      effectiveAverage: evaluated.effectiveAverage,
      gradedAverage: evaluated.gradedAverage,
      attendanceRate: evaluated.attendanceRate,
      attendanceCounts: evaluated.attendanceCounts,
      recentDelta: evaluated.recentDelta,
      missingPastDueCount: evaluated.missingPastDueCount,
      ungradedSubmittedCount: evaluated.ungradedSubmittedCount,
      upcomingAssignmentCount: evaluated.upcomingAssignmentCount,
      earnedWeightedPoints: evaluated.earnedWeightedPoints,
      completedWeight: evaluated.completedWeight,
      remainingWeight: evaluated.remainingWeight,
      totalWeight: evaluated.totalWeight,
      riskFlags: evaluated.riskFlags,
      riskLevel: evaluated.riskLevel,
      targetFeasibility,
      weakTopics: evaluated.weakTopics,
      upcomingAssignments: evaluated.upcomingAssignments,
      gradedItems: evaluated.gradedItems,
    });

    for (const t of evaluated.weakTopics) {
      if (t.averagePct !== null || t.missingCount > 0) {
        weakestTopics.push({
          courseId: course.id,
          courseCode: course.code,
          topic: t.topic,
          averagePct: t.averagePct,
          missingCount: t.missingCount,
        });
      }
    }

    for (const u of evaluated.upcomingAssignments) {
      upcomingDeadlines.push({
        ...u,
        courseId: course.id,
        courseCode: course.code,
      });
    }

    for (const g of evaluated.gradedItems) {
      gradeTrend.push({
        ...g,
        courseId: course.id,
        courseCode: course.code,
      });
    }
  }

  weakestTopics.sort((a, b) => {
    if (a.averagePct === null && b.averagePct === null) {
      return b.missingCount - a.missingCount;
    }
    if (a.averagePct === null) return 1;
    if (b.averagePct === null) return -1;
    return a.averagePct - b.averagePct;
  });

  upcomingDeadlines.sort(
    (a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()
  );

  gradeTrend.sort(
    (a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()
  );

  const overallAverage = meanOrNull(courses.map((c) => c.effectiveAverage));
  const overallAttendanceRate = computeAttendanceMetrics(allAttendanceRecords).rate;
  const totalMissingPastDue = courses.reduce(
    (sum, c) => sum + c.missingPastDueCount,
    0
  );

  let highestRiskLevel: RiskLevel = 'NONE';
  for (const c of courses) {
    if (RISK_PRIORITY[c.riskLevel] > RISK_PRIORITY[highestRiskLevel]) {
      highestRiskLevel = c.riskLevel;
    }
  }

  return {
    studentId: student.id,
    studentName: student.name,
    studentEmail: student.email,
    isActive: student.isActive,
    termId: activeTerm.id,
    termName: activeTerm.name,
    overallAverage,
    overallAttendanceRate,
    totalMissingPastDue,
    highestRiskLevel,
    courses,
    weakestTopics,
    upcomingDeadlines,
    gradeTrend,
  };
}

const SCHOOL_METRICS_CACHE_TTL_MS = 30_000;
let schoolMetricsCache: {
  expiresAtMs: number;
  data: SchoolAggregateMetrics;
} | null = null;

/**
 * Clears the short-lived in-memory cache used by `computeSchoolAggregateMetrics`.
 */
export function invalidateSchoolMetricsCache(): void {
  schoolMetricsCache = null;
}

/**
 * Aggregates school-, department-, and course-level metrics strictly for the active term.
 * Never reads or exposes Submission.content or User.passwordHash.
 */
export async function computeSchoolAggregateMetrics(
  now: Date = new Date(),
  options?: { bypassCache?: boolean }
): Promise<SchoolAggregateMetrics> {
  const canUseCache = !process.env.VITEST && !options?.bypassCache;
  if (canUseCache && schoolMetricsCache && schoolMetricsCache.expiresAtMs > Date.now()) {
    return schoolMetricsCache.data;
  }

  const [activeTerm, activeStudentCount, activeTeacherCount] = await Promise.all([
    prisma.term.findFirst({
      where: { isActive: true },
      select: { id: true, name: true },
    }),
    prisma.user.count({ where: { role: 'STUDENT', isActive: true } }),
    prisma.user.count({ where: { role: 'TEACHER', isActive: true } }),
  ]);

  if (!activeTerm) {
    const emptyResult: SchoolAggregateMetrics = {
      termId: null,
      termName: null,
      activeStudentCount,
      enrolledStudentCount: 0,
      activeTeacherCount,
      activeCourseCount: 0,
      activeEnrollmentCount: 0,
      schoolAverageGrade: null,
      schoolAttendanceRate: null,
      atRiskStudentCount: 0,
      highRiskStudentCount: 0,
      departments: [],
      courses: [],
    };
    if (canUseCache) {
      schoolMetricsCache = {
        expiresAtMs: Date.now() + SCHOOL_METRICS_CACHE_TTL_MS,
        data: emptyResult,
      };
    }
    return emptyResult;
  }

  const courses = await prisma.course.findMany({
    where: { termId: activeTerm.id },
    select: {
      id: true,
      code: true,
      title: true,
      department: true,
      teacher: { select: { name: true } },
      enrollments: {
        where: {
          status: 'ACTIVE',
          student: { isActive: true, role: 'STUDENT' },
        },
        select: { studentId: true },
      },
      assignments: {
        select: {
          id: true,
          title: true,
          topic: true,
          maxScore: true,
          weight: true,
          dueDate: true,
          createdAt: true,
        },
      },
    },
    orderBy: { code: 'asc' },
  });

  const allAssignmentIds = courses.flatMap((c) => c.assignments.map((a) => a.id));
  const activeStudentIds = Array.from(
    new Set(courses.flatMap((c) => c.enrollments.map((e) => e.studentId)))
  );

  const [submissions, attendanceGroups] = await Promise.all([
    allAssignmentIds.length === 0 || activeStudentIds.length === 0
      ? Promise.resolve([])
      : prisma.submission.findMany({
          where: {
            assignmentId: { in: allAssignmentIds },
            studentId: { in: activeStudentIds },
          },
          select: {
            assignmentId: true,
            studentId: true,
            status: true,
            score: true,
            isLate: true,
          },
        }),
    courses.length === 0 || activeStudentIds.length === 0
      ? Promise.resolve([])
      : prisma.attendanceRecord.groupBy({
          by: ['courseId', 'studentId', 'status'],
          where: {
            course: { termId: activeTerm.id },
            studentId: { in: activeStudentIds },
          },
          _count: { _all: true },
        }),
  ]);

  const subLookup = new Map<string, SubmissionRecordInput>();
  for (const sub of submissions) {
    subLookup.set(`${sub.assignmentId}:${sub.studentId}`, sub);
  }

  const studentCourseAttendance = new Map<string, AttendanceCounts>();
  for (const grp of attendanceGroups) {
    const key = `${grp.courseId}:${grp.studentId}`;
    let counts = studentCourseAttendance.get(key);
    if (!counts) {
      counts = createEmptyAttendanceCounts();
      studentCourseAttendance.set(key, counts);
    }
    accumulateAttendanceStatus(counts, grp.status, grp._count._all);
  }

  const allCourseAverages: Array<number | null> = [];
  const schoolAttendanceCounts = createEmptyAttendanceCounts();
  const atRiskStudentIds = new Set<string>();
  const highRiskStudentIds = new Set<string>();
  let activeEnrollmentCount = 0;

  const deptBuckets = new Map<
    string,
    {
      courseCount: number;
      enrollmentCount: number;
      grades: Array<number | null>;
      attendanceCounts: AttendanceCounts;
      atRiskStudentIds: Set<string>;
    }
  >();

  const courseSummaries: CourseAggregateSummary[] = [];

  for (const course of courses) {
    const enrolledIds = course.enrollments.map((e) => e.studentId);
    activeEnrollmentCount += enrolledIds.length;

    let deptBucket = deptBuckets.get(course.department);
    if (!deptBucket) {
      deptBucket = {
        courseCount: 0,
        enrollmentCount: 0,
        grades: [],
        attendanceCounts: createEmptyAttendanceCounts(),
        atRiskStudentIds: new Set<string>(),
      };
      deptBuckets.set(course.department, deptBucket);
    }
    deptBucket.courseCount += 1;
    deptBucket.enrollmentCount += enrolledIds.length;

    const courseAttendanceCounts = createEmptyAttendanceCounts();
    const courseStudentGrades: Array<number | null> = [];
    let courseAtRiskCount = 0;
    let courseHighRiskCount = 0;
    let missingPastDueTotal = 0;

    for (const studentId of enrolledIds) {
      const subsByAssignment = new Map<string, SubmissionRecordInput>();
      for (const a of course.assignments) {
        const sub = subLookup.get(`${a.id}:${studentId}`);
        if (sub) subsByAssignment.set(a.id, sub);
      }

      const stuAttendance =
        studentCourseAttendance.get(`${course.id}:${studentId}`) ??
        createEmptyAttendanceCounts();

      courseAttendanceCounts.present += stuAttendance.present;
      courseAttendanceCounts.absent += stuAttendance.absent;
      courseAttendanceCounts.late += stuAttendance.late;
      courseAttendanceCounts.excused += stuAttendance.excused;
      courseAttendanceCounts.total += stuAttendance.total;

      deptBucket.attendanceCounts.present += stuAttendance.present;
      deptBucket.attendanceCounts.absent += stuAttendance.absent;
      deptBucket.attendanceCounts.late += stuAttendance.late;
      deptBucket.attendanceCounts.excused += stuAttendance.excused;
      deptBucket.attendanceCounts.total += stuAttendance.total;

      schoolAttendanceCounts.present += stuAttendance.present;
      schoolAttendanceCounts.absent += stuAttendance.absent;
      schoolAttendanceCounts.late += stuAttendance.late;
      schoolAttendanceCounts.excused += stuAttendance.excused;
      schoolAttendanceCounts.total += stuAttendance.total;

      const evaluated = evaluateStudentCourse({
        assignments: course.assignments,
        submissionsByAssignment: subsByAssignment,
        attendanceRecords: [],
        attendanceCounts: stuAttendance,
        now,
      });

      courseStudentGrades.push(evaluated.effectiveAverage);
      allCourseAverages.push(evaluated.effectiveAverage);
      deptBucket.grades.push(evaluated.effectiveAverage);
      missingPastDueTotal += evaluated.missingPastDueCount;

      if (evaluated.riskLevel !== 'NONE') {
        courseAtRiskCount += 1;
        atRiskStudentIds.add(studentId);
        deptBucket.atRiskStudentIds.add(studentId);
      }
      if (evaluated.riskLevel === 'HIGH') {
        courseHighRiskCount += 1;
        highRiskStudentIds.add(studentId);
      }
    }

    courseSummaries.push({
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      department: course.department,
      teacherName: course.teacher.name,
      enrolledCount: enrolledIds.length,
      averageGrade: meanOrNull(courseStudentGrades),
      attendanceRate: computeAttendanceMetricsFromCounts(courseAttendanceCounts).rate,
      atRiskCount: courseAtRiskCount,
      highRiskCount: courseHighRiskCount,
      missingPastDueTotal,
    });
  }

  const departments: DepartmentAggregateSummary[] = Array.from(
    deptBuckets.entries()
  )
    .map(([department, bucket]) => ({
      department,
      courseCount: bucket.courseCount,
      enrollmentCount: bucket.enrollmentCount,
      averageGrade: meanOrNull(bucket.grades),
      attendanceRate: computeAttendanceMetricsFromCounts(bucket.attendanceCounts).rate,
      atRiskCount: bucket.atRiskStudentIds.size,
    }))
    .sort((a, b) => a.department.localeCompare(b.department));

  const aggregated: SchoolAggregateMetrics = {
    termId: activeTerm.id,
    termName: activeTerm.name,
    activeStudentCount,
    enrolledStudentCount: activeStudentIds.length,
    activeTeacherCount,
    activeCourseCount: courses.length,
    activeEnrollmentCount,
    schoolAverageGrade: meanOrNull(allCourseAverages),
    schoolAttendanceRate: computeAttendanceMetricsFromCounts(schoolAttendanceCounts).rate,
    atRiskStudentCount: atRiskStudentIds.size,
    highRiskStudentCount: highRiskStudentIds.size,
    departments,
    courses: courseSummaries,
  };

  if (canUseCache) {
    schoolMetricsCache = {
      expiresAtMs: Date.now() + SCHOOL_METRICS_CACHE_TTL_MS,
      data: aggregated,
    };
  }

  return aggregated;
}
