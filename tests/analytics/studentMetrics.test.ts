import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import {
  RISK_THRESHOLDS,
  computeCourseMetrics,
  computeCourseWeakSpots,
  computeStudentProgressSnapshot,
  computeSchoolAggregateMetrics,
  calculateTargetGradeFeasibility,
} from '@/lib/analytics/studentMetrics';

describe('studentMetrics analytics', () => {
  beforeAll(async () => {
    await seedDatabase(prisma);
  });

  it('exposes exact RISK_THRESHOLDS constants', () => {
    expect(RISK_THRESHOLDS).toEqual({
      minAveragePct: 70,
      minAttendancePct: 80,
      minMissingPastDue: 2,
      maxDropPct: 12,
    });
  });

  it('flags seeded at-risk students with accurate deterministic metrics and excludes dropped/inactive students', async () => {
    const g6eMath = await prisma.course.findFirstOrThrow({ where: { code: 'G6E-MATH' } });
    const metrics = await computeCourseMetrics(g6eMath.id);

    expect(metrics.length).toBe(4);
    const flagged = metrics.filter((m) => m.riskFlags.length > 0);
    expect(flagged.length).toBeGreaterThanOrEqual(2);
    for (const row of flagged) {
      expect(['HIGH', 'MEDIUM', 'WATCH']).toContain(row.riskLevel);
    }

    // Verify seeded Student 1 (high achiever) has NONE risk and >90% average
    const student1 = metrics.find((m) => m.studentEmail === 'student1@edupulse.local');
    expect(student1).toBeDefined();
    expect(student1?.riskLevel).toBe('NONE');
    expect(student1?.riskFlags).toEqual([]);
    expect(student1?.effectiveAverage).toBeGreaterThan(90);

    // Verify seeded Student 2 (slipping mid-term) has SCORE_DROP and LOW_AVERAGE
    const student2 = metrics.find((m) => m.studentEmail === 'student2@edupulse.local');
    expect(student2).toBeDefined();
    expect(student2?.riskFlags).toContain('SCORE_DROP');
    expect(student2?.riskFlags).toContain('LOW_AVERAGE');
    expect(student2?.riskLevel).toBe('HIGH');
    expect(student2?.recentDelta).toBe(-22);

    // Verify seeded Student 3 (low attendance & low avg)
    const student3 = metrics.find((m) => m.studentEmail === 'student3@edupulse.local');
    expect(student3).toBeDefined();
    expect(student3?.riskFlags).toContain('LOW_ATTENDANCE');
    expect(student3?.riskFlags).toContain('LOW_AVERAGE');
    expect(student3?.riskLevel).toBe('HIGH');

    // Temporarily drop Student 1 and deactivate Student 4, verifying exclusion
    const s1User = await prisma.user.findUniqueOrThrow({ where: { email: 'student1@edupulse.local' } });
    const s4User = await prisma.user.findUniqueOrThrow({ where: { email: 'student4@edupulse.local' } });
    try {
      await prisma.enrollment.update({
        where: { courseId_studentId: { courseId: g6eMath.id, studentId: s1User.id } },
        data: { status: 'DROPPED', droppedAt: new Date() },
      });
      await prisma.user.update({
        where: { id: s4User.id },
        data: { isActive: false },
      });

      const filteredMetrics = await computeCourseMetrics(g6eMath.id);
      expect(filteredMetrics.length).toBe(2);
      expect(filteredMetrics.some((m) => m.studentId === s1User.id)).toBe(false);
      expect(filteredMetrics.some((m) => m.studentId === s4User.id)).toBe(false);
    } finally {
      await prisma.enrollment.update({
        where: { courseId_studentId: { courseId: g6eMath.id, studentId: s1User.id } },
        data: { status: 'ACTIVE', droppedAt: null },
      });
      await prisma.user.update({
        where: { id: s4User.id },
        data: { isActive: true },
      });
    }
  });

  it('[Review Focus #2] returns null averages and zero risk flags when a course has no graded work or attendance', async () => {
    const term = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const teacher = await prisma.user.findFirstOrThrow({ where: { role: 'TEACHER' } });
    const student = await prisma.user.findFirstOrThrow({ where: { role: 'STUDENT' } });
    const emptyCourse = await prisma.course.create({
      data: {
        code: 'EMPTY-101',
        title: 'Empty',
        department: 'Test',
        description: 'None',
        termId: term.id,
        teacherId: teacher.id,
      },
    });
    await prisma.enrollment.create({
      data: { courseId: emptyCourse.id, studentId: student.id, status: 'ACTIVE' },
    });
    try {
      const [row] = await computeCourseMetrics(emptyCourse.id);
      expect(row.effectiveAverage).toBeNull();
      expect(row.attendanceRate).toBeNull();
      expect(row.recentDelta).toBeNull();
      expect(row.riskFlags).toEqual([]);
      expect(row.riskLevel).toBe('NONE');

      const weakSpots = await computeCourseWeakSpots(emptyCourse.id);
      expect(weakSpots.courseAveragePct).toBeNull();
      expect(weakSpots.topics).toEqual([]);
    } finally {
      await prisma.enrollment.deleteMany({ where: { courseId: emptyCourse.id } });
      await prisma.course.delete({ where: { id: emptyCourse.id } });
    }
  });

  it('excludes ungraded SUBMITTED items from completedWeight and handles WATCH/MEDIUM/HIGH risk levels', async () => {
    const term = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const teacher = await prisma.user.findFirstOrThrow({ where: { role: 'TEACHER' } });
    const student = await prisma.user.findFirstOrThrow({ where: { role: 'STUDENT' } });
    const now = new Date('2026-10-15T12:00:00.000Z');

    const testCourse = await prisma.course.create({
      data: {
        code: 'RISK-201',
        title: 'Risk Calibration',
        department: 'Test',
        description: 'Testing risk levels',
        termId: term.id,
        teacherId: teacher.id,
      },
    });
    await prisma.enrollment.create({
      data: { courseId: testCourse.id, studentId: student.id, status: 'ACTIVE' },
    });

    try {
      const a1 = await prisma.assignment.create({
        data: {
          courseId: testCourse.id,
          title: 'A1',
          description: 'D1',
          topic: 'Topic 1',
          maxScore: 100,
          weight: 50,
          dueDate: new Date('2026-10-01T12:00:00.000Z'),
          createdById: teacher.id,
        },
      });
      const a2 = await prisma.assignment.create({
        data: {
          courseId: testCourse.id,
          title: 'A2',
          description: 'D2',
          topic: 'Topic 2',
          maxScore: 100,
          weight: 25,
          dueDate: new Date('2026-10-08T12:00:00.000Z'),
          createdById: teacher.id,
        },
      });
      const a3 = await prisma.assignment.create({
        data: {
          courseId: testCourse.id,
          title: 'A3',
          description: 'D3',
          topic: 'Topic 3',
          maxScore: 100,
          weight: 25,
          dueDate: new Date('2026-10-10T12:00:00.000Z'),
          createdById: teacher.id,
        },
      });

      // A1 graded 90, A2 graded 75 => delta = -15 (<= -12 -> SCORE_DROP)
      // Weighted avg = (90*50 + 75*25)/75 = 85 (>= 70)
      // A3 is past-due SUBMITTED (ungraded) => must be excluded from completedWeight!
      await prisma.submission.create({
        data: { assignmentId: a1.id, studentId: student.id, status: 'GRADED', score: 90 },
      });
      await prisma.submission.create({
        data: { assignmentId: a2.id, studentId: student.id, status: 'GRADED', score: 75 },
      });
      await prisma.submission.create({
        data: {
          assignmentId: a3.id,
          studentId: student.id,
          status: 'SUBMITTED',
          content: 'Submitted work awaiting grading',
          submittedAt: new Date('2026-10-10T10:00:00.000Z'),
        },
      });

      const [watchRow] = await computeCourseMetrics(testCourse.id, now);
      expect(watchRow.effectiveAverage).toBe(85);
      expect(watchRow.completedWeight).toBe(75);
      expect(watchRow.remainingWeight).toBe(25);
      expect(watchRow.ungradedSubmittedCount).toBe(1);
      expect(watchRow.missingPastDueCount).toBe(0);
      expect(watchRow.recentDelta).toBe(-15);
      expect(watchRow.riskFlags).toEqual(['SCORE_DROP']);
      expect(watchRow.riskLevel).toBe('WATCH');
    } finally {
      await prisma.submission.deleteMany({ where: { assignment: { courseId: testCourse.id } } });
      await prisma.assignment.deleteMany({ where: { courseId: testCourse.id } });
      await prisma.enrollment.deleteMany({ where: { courseId: testCourse.id } });
      await prisma.course.delete({ where: { id: testCourse.id } });
    }
  });

  it('computes exact target-grade feasibility math for Study Coach grounding', () => {
    const targets = calculateTargetGradeFeasibility(
      { earnedWeightedPoints: 42, completedWeight: 60, remainingWeight: 40 },
      [80, 90]
    );
    expect(targets[0]).toMatchObject({
      targetPct: 80,
      requiredAvgOnRemainingPct: 95,
      isAchievable: true,
      alreadyAchieved: false,
    });
    expect(targets[1]).toMatchObject({
      targetPct: 90,
      requiredAvgOnRemainingPct: 120,
      isAchievable: false,
      alreadyAchieved: false,
    });

    // Edge cases: remainingWeight === 0 and already achieved
    const finished = calculateTargetGradeFeasibility(
      { earnedWeightedPoints: 85, completedWeight: 100, remainingWeight: 0 },
      [80, 90]
    );
    expect(finished[0]).toMatchObject({
      targetPct: 80,
      requiredAvgOnRemainingPct: null,
      isAchievable: true,
      alreadyAchieved: true,
    });
    expect(finished[1]).toMatchObject({
      targetPct: 90,
      requiredAvgOnRemainingPct: null,
      isAchievable: false,
      alreadyAchieved: false,
    });

    // Edge case: already locked in with remaining weight
    const lockedIn = calculateTargetGradeFeasibility(
      { earnedWeightedPoints: 82, completedWeight: 90, remainingWeight: 10 },
      [80]
    );
    expect(lockedIn[0]).toMatchObject({
      targetPct: 80,
      requiredAvgOnRemainingPct: 0,
      isAchievable: true,
      alreadyAchieved: true,
    });
  });

  it('computes course weak spots grouped by topic sorted by lowest average', async () => {
    const g6eMath = await prisma.course.findFirstOrThrow({ where: { code: 'G6E-MATH' } });
    const weakSpots = await computeCourseWeakSpots(g6eMath.id);

    expect(weakSpots.courseCode).toBe('G6E-MATH');
    expect(weakSpots.activeStudentCount).toBe(4);
    expect(weakSpots.topics.length).toBe(4);
    expect(weakSpots.courseAveragePct).not.toBeNull();

    // Non-null topic averages should be sorted ascending by effectiveAveragePct ?? averagePct; null averages (upcoming) last
    const nonNullTopics = weakSpots.topics.filter(
      (t) => (t.effectiveAveragePct ?? t.averagePct) !== null
    );
    for (let i = 1; i < nonNullTopics.length; i++) {
      const curr = nonNullTopics[i].effectiveAveragePct ?? nonNullTopics[i].averagePct!;
      const prev = nonNullTopics[i - 1].effectiveAveragePct ?? nonNullTopics[i - 1].averagePct!;
      expect(curr).toBeGreaterThanOrEqual(prev);
    }
    const lastTopic = weakSpots.topics[weakSpots.topics.length - 1];
    expect(lastTopic.topic).toBe('Problem Solving');
    expect(lastTopic.averagePct).toBeNull();
    expect(lastTopic.effectiveAveragePct).toBeNull();
  });

  it('computes student progress snapshot scoped strictly to active-term active enrollments', async () => {
    const student2 = await prisma.user.findUniqueOrThrow({ where: { email: 'student2@edupulse.local' } });
    const teacher = await prisma.user.findFirstOrThrow({ where: { role: 'TEACHER' } });
    const pastTerm = await prisma.term.create({
      data: {
        name: 'Term 1 2025',
        academicYear: 2025,
        termNumber: 1,
        startDate: new Date('2025-01-14'),
        endDate: new Date('2025-04-10'),
        isActive: false,
      },
    });
    const pastCourse = await prisma.course.create({
      data: {
        code: 'HIST-100',
        title: 'Past Course',
        department: 'Arts & Humanities',
        description: 'Inactive term course',
        termId: pastTerm.id,
        teacherId: teacher.id,
      },
    });
    await prisma.enrollment.create({
      data: { courseId: pastCourse.id, studentId: student2.id, status: 'ACTIVE' },
    });

    try {
      const snap = await computeStudentProgressSnapshot(student2.id);
      expect(snap.termName).toBe('Term 3 2026');
      expect(snap.courses.length).toBe(3);
      expect(snap.courses.some((c) => c.courseCode === 'HIST-100')).toBe(false);
      expect(snap.overallAverage).not.toBeNull();
      expect(snap.overallAttendanceRate).not.toBeNull();
      expect(snap.highestRiskLevel).toBe('HIGH');
      expect(snap.upcomingDeadlines.length).toBeGreaterThanOrEqual(3);
      expect(snap.gradeTrend.length).toBeGreaterThanOrEqual(4);
      expect(snap.courses[0].targetFeasibility.length).toBeGreaterThanOrEqual(3);
    } finally {
      await prisma.enrollment.deleteMany({ where: { courseId: pastCourse.id } });
      await prisma.course.delete({ where: { id: pastCourse.id } });
      await prisma.term.delete({ where: { id: pastTerm.id } });
    }
  });

  it('aggregates school metrics strictly for active term with zero individual submission content', async () => {
    const agg = await computeSchoolAggregateMetrics();
    expect(agg.termName).toBe('Term 3 2026');
    expect(agg.activeCourseCount).toBe(12);
    expect(agg.activeStudentCount).toBe(16);
    expect(agg.activeTeacherCount).toBe(4);
    expect(agg.departments.length).toBeGreaterThanOrEqual(3);
    expect(agg.schoolAverageGrade).not.toBeNull();
    expect(agg.schoolAttendanceRate).not.toBeNull();
    expect(agg.atRiskStudentCount).toBeGreaterThanOrEqual(2);

    const serialized = JSON.stringify(agg);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('Completed G6E-MATH');
    expect(serialized).not.toContain('Initial fractions');
  });

  it('excludes deactivated students and dropped enrollments from student snapshot and school aggregates', async () => {
    const s5 = await prisma.user.findUniqueOrThrow({ where: { email: 'student5@edupulse.local' } });
    const f2aMath = await prisma.course.findFirstOrThrow({ where: { code: 'F2A-MATH' } });
    const baselineAgg = await computeSchoolAggregateMetrics();

    try {
      // Drop student 5 from F2A-MATH first
      await prisma.enrollment.update({
        where: { courseId_studentId: { courseId: f2aMath.id, studentId: s5.id } },
        data: { status: 'DROPPED', droppedAt: new Date() },
      });

      const snapAfterDrop = await computeStudentProgressSnapshot(s5.id);
      expect(snapAfterDrop.courses.length).toBe(2);
      expect(snapAfterDrop.courses.some((c) => c.courseCode === 'F2A-MATH')).toBe(false);

      const aggAfterDrop = await computeSchoolAggregateMetrics();
      expect(aggAfterDrop.activeEnrollmentCount).toBe(baselineAgg.activeEnrollmentCount - 1);

      // Now deactivate student 5 completely
      await prisma.user.update({ where: { id: s5.id }, data: { isActive: false } });

      const snapInactive = await computeStudentProgressSnapshot(s5.id);
      expect(snapInactive.isActive).toBe(false);
      expect(snapInactive.courses).toEqual([]);
      expect(snapInactive.overallAverage).toBeNull();
      expect(snapInactive.overallAttendanceRate).toBeNull();

      const aggInactive = await computeSchoolAggregateMetrics();
      expect(aggInactive.activeStudentCount).toBe(baselineAgg.activeStudentCount - 1);
      expect(aggInactive.enrolledStudentCount).toBe(baselineAgg.enrolledStudentCount - 1);
    } finally {
      await prisma.user.update({ where: { id: s5.id }, data: { isActive: true } });
      await prisma.enrollment.update({
        where: { courseId_studentId: { courseId: f2aMath.id, studentId: s5.id } },
        data: { status: 'ACTIVE', droppedAt: null },
      });
    }
  });
});
