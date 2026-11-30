import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

export const DEMO_PASSWORD = 'DemoPass123!';

export interface SeedSummary {
  termId: string;
  adminCount: number;
  teacherCount: number;
  studentCount: number;
  courseCount: number;
  enrollmentCount: number;
  assignmentCount: number;
  submissionCount: number;
  attendanceCount: number;
}

type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
type SubmissionSeedStatus = 'MISSING' | 'SUBMITTED' | 'GRADED';

interface StudentProfile {
  email: string;
  name: string;
  courseCodes: string[];
  /** Per-course assignment outcomes keyed by assignment index (0..3) */
  getSubmission: (
    courseCode: string,
    assignmentIndex: number,
    dueDate: Date,
    now: Date
  ) => {
    status: SubmissionSeedStatus;
    content: string;
    isLate: boolean;
    score: number | null;
    feedback: string | null;
    submittedAt: Date | null;
    gradedAt: Date | null;
  };
  getAttendance: (dayIndex: number, courseIndex: number) => AttendanceStatus;
}

function utcDayOffset(baseUtcMidnight: Date, days: number, hour = 23, minute = 59): Date {
  return new Date(
    Date.UTC(
      baseUtcMidnight.getUTCFullYear(),
      baseUtcMidnight.getUTCMonth(),
      baseUtcMidnight.getUTCDate() + days,
      hour,
      minute,
      0,
      0
    )
  );
}

function getRecentWeekdays(baseUtcMidnight: Date, count: number): string[] {
  const dates: string[] = [];
  let offset = -1;
  while (dates.length < count) {
    const d = new Date(
      Date.UTC(
        baseUtcMidnight.getUTCFullYear(),
        baseUtcMidnight.getUTCMonth(),
        baseUtcMidnight.getUTCDate() + offset
      )
    );
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) {
      dates.push(d.toISOString().slice(0, 10));
    }
    offset -= 1;
  }
  return dates.reverse();
}

function buildStudentProfiles(): StudentProfile[] {
  const allCourses = ['CS-101', 'CS-204', 'MATH-110', 'DATA-105'];

  const names = [
    'Ava Chen',
    'Liam Brooks',
    'Noah Rivera',
    'Maya Lin',
    'Ethan Park',
    'Sophia Martinez',
    'Lucas Wright',
    'Chloe Kim',
    'Mason Scott',
    'Zoe Adams',
    'Caleb Foster',
    'Isabella Diaz',
  ];

  const courseAssignmentsForStudent = (idx: number): string[] => {
    // Ensure student1..student8 take all 4 courses; student9..student12 take 3 courses including CS-101
    if (idx < 8) return allCourses;
    if (idx === 8) return ['CS-101', 'CS-204', 'MATH-110'];
    if (idx === 9) return ['CS-101', 'MATH-110', 'DATA-105'];
    if (idx === 10) return ['CS-101', 'CS-204', 'DATA-105'];
    return ['CS-101', 'MATH-110', 'DATA-105'];
  };

  return names.map((name, idx) => {
    const num = idx + 1;
    const email = `student${num}@edupulse.local`;
    const courseCodes = courseAssignmentsForStudent(idx);

    const getSubmission: StudentProfile['getSubmission'] = (
      courseCode,
      assignmentIndex,
      dueDate,
      now
    ) => {
      const isUpcoming = dueDate.getTime() > now.getTime();
      const submittedBeforeDue = new Date(dueDate.getTime() - 12 * 3600 * 1000);
      const gradedTime = new Date(dueDate.getTime() + 24 * 3600 * 1000);

      // Student 1: High achiever (92%+)
      if (num === 1) {
        if (isUpcoming) {
          if (courseCode === 'CS-101') {
            return {
              status: 'SUBMITTED',
              content: `Early submission for ${courseCode} assignment #${assignmentIndex + 1}. Implemented full solution with complexity analysis.`,
              isLate: false,
              score: null,
              feedback: null,
              submittedAt: utcDayOffset(now, -1, 14, 30),
              gradedAt: null,
            };
          }
          return {
            status: 'MISSING',
            content: '',
            isLate: false,
            score: null,
            feedback: null,
            submittedAt: null,
            gradedAt: null,
          };
        }
        const scores = [94, 96, 95];
        const score = scores[assignmentIndex] ?? 94;
        return {
          status: 'GRADED',
          content: `Completed ${courseCode} task #${assignmentIndex + 1} with clean structure and verified test cases.`,
          isLate: false,
          score,
          feedback: 'Excellent rigor and thorough edge-case coverage.',
          submittedAt: submittedBeforeDue,
          gradedAt: gradedTime,
        };
      }

      // Student 2: Slipping mid-term (>=15% drop + 2 missing past-due assignments)
      if (num === 2) {
        if (isUpcoming) {
          return {
            status: 'MISSING',
            content: '',
            isLate: false,
            score: null,
            feedback: null,
            submittedAt: null,
            gradedAt: null,
          };
        }
        if (courseCode === 'CS-101') {
          if (assignmentIndex === 0) {
            return {
              status: 'GRADED',
              content: 'Initial algorithm writeup and trace tables.',
              isLate: false,
              score: 90,
              feedback: 'Strong start; clear asymptotic reasoning.',
              submittedAt: submittedBeforeDue,
              gradedAt: gradedTime,
            };
          }
          if (assignmentIndex === 1) {
            return {
              status: 'GRADED',
              content: 'Partial recursion solution submitted right after deadline.',
              isLate: true,
              score: 68,
              feedback: 'Base case errors on nested inputs; review recursive invariants.',
              submittedAt: new Date(dueDate.getTime() + 6 * 3600 * 1000),
              gradedAt: gradedTime,
            };
          }
          return {
            status: 'MISSING',
            content: '',
            isLate: false,
            score: null,
            feedback: null,
            submittedAt: null,
            gradedAt: null,
          };
        }
        // In other courses: drop + missing past-due so total missing >= 2 across courses as well
        if (assignmentIndex === 0) {
          return {
            status: 'GRADED',
            content: `First ${courseCode} problem set.`,
            isLate: false,
            score: 88,
            feedback: 'Solid conceptual grasp on opening module.',
            submittedAt: submittedBeforeDue,
            gradedAt: gradedTime,
          };
        }
        if (assignmentIndex === 1 && courseCode === 'MATH-110') {
          return {
            status: 'GRADED',
            content: 'Matrix decomposition draft.',
            isLate: true,
            score: 70,
            feedback: 'Calculation slips in Gaussian elimination steps.',
            submittedAt: new Date(dueDate.getTime() + 4 * 3600 * 1000),
            gradedAt: gradedTime,
          };
        }
        return {
          status: 'MISSING',
          content: '',
          isLate: false,
          score: null,
          feedback: null,
          submittedAt: null,
          gradedAt: null,
        };
      }

      // Student 3: Low attendance (<75% attendance) + <68% average
      if (num === 3) {
        if (isUpcoming) {
          return {
            status: 'MISSING',
            content: '',
            isLate: false,
            score: null,
            feedback: null,
            submittedAt: null,
            gradedAt: null,
          };
        }
        if (assignmentIndex === 2 && courseCode === 'CS-204') {
          return {
            status: 'MISSING',
            content: '',
            isLate: false,
            score: null,
            feedback: null,
            submittedAt: null,
            gradedAt: null,
          };
        }
        const scores = [65, 62, 64];
        return {
          status: 'GRADED',
          content: `Attempted ${courseCode} assignment #${assignmentIndex + 1}, missed several lecture examples.`,
          isLate: assignmentIndex === 1,
          score: scores[assignmentIndex] ?? 63,
          feedback: 'Incomplete proofs and missing lab verification; please attend office hours.',
          submittedAt: submittedBeforeDue,
          gradedAt: gradedTime,
        };
      }

      // Student 4: Borderline watch (~72-74% avg, ~80-83% attendance)
      if (num === 4) {
        if (isUpcoming) {
          return {
            status: 'MISSING',
            content: '',
            isLate: false,
            score: null,
            feedback: null,
            submittedAt: null,
            gradedAt: null,
          };
        }
        const scores = [76, 72, 71];
        return {
          status: 'GRADED',
          content: `Submitted ${courseCode} assignment #${assignmentIndex + 1}.`,
          isLate: false,
          score: scores[assignmentIndex] ?? 72,
          feedback: 'Meets core requirements, though edge cases need closer verification.',
          submittedAt: submittedBeforeDue,
          gradedAt: gradedTime,
        };
      }

      // Students 5..12: Varied realistic profiles
      if (isUpcoming) {
        // Have student 5 submit early in CS-101 so teachers see ungraded work
        if (num === 5 && courseCode === 'CS-101') {
          return {
            status: 'SUBMITTED',
            content: 'Submitted early draft of dynamic programming lab with unit tests.',
            isLate: false,
            score: null,
            feedback: null,
            submittedAt: utcDayOffset(now, -1, 16, 0),
            gradedAt: null,
          };
        }
        return {
          status: 'MISSING',
          content: '',
          isLate: false,
          score: null,
          feedback: null,
          submittedAt: null,
          gradedAt: null,
        };
      }

      // Leave one recent past-due item in CS-204/DATA-105 as SUBMITTED (ungraded) for student 6 & 7
      if ((num === 6 || num === 7) && assignmentIndex === 2 && (courseCode === 'CS-204' || courseCode === 'DATA-105')) {
        return {
          status: 'SUBMITTED',
          content: `Full submission for ${courseCode} assignment #${assignmentIndex + 1}; awaiting instructor review.`,
          isLate: false,
          score: null,
          feedback: null,
          submittedAt: submittedBeforeDue,
          gradedAt: null,
        };
      }

      // Varied trajectories: improving (num 8, 11), steady strong (5, 9), mid-range (6, 7, 10, 12)
      const trajectories: Record<number, number[]> = {
        5: [88, 90, 91],
        6: [81, 84, 83],
        7: [77, 79, 82],
        8: [69, 78, 86],
        9: [86, 85, 89],
        10: [74, 76, 78],
        11: [71, 80, 85],
        12: [83, 81, 84],
      };
      const baseScores = trajectories[num] ?? [80, 82, 84];
      const courseVariance = ((courseCode.charCodeAt(0) + assignmentIndex) % 5) - 2;
      const score = Math.min(99, Math.max(60, (baseScores[assignmentIndex] ?? 82) + courseVariance));
      const isLate = num === 10 && assignmentIndex === 1;

      return {
        status: 'GRADED',
        content: `Completed ${courseCode} assignment #${assignmentIndex + 1} covering key module exercises.`,
        isLate,
        score,
        feedback:
          score >= 85
            ? 'Well-reasoned work with clear step-by-step explanations.'
            : 'Good effort; review notation and double-check boundary conditions.',
        submittedAt: isLate
          ? new Date(dueDate.getTime() + 5 * 3600 * 1000)
          : submittedBeforeDue,
        gradedAt: gradedTime,
      };
    };

    const getAttendance: StudentProfile['getAttendance'] = (dayIndex, courseIndex) => {
      if (num === 1) {
        return dayIndex === 11 && courseIndex === 0 ? 'EXCUSED' : 'PRESENT';
      }
      if (num === 2) {
        // ~80% attendance, slipping recently
        if (dayIndex === 10 || dayIndex === 13) return 'ABSENT';
        if (dayIndex === 12 || dayIndex === 14) return 'LATE';
        return 'PRESENT';
      }
      if (num === 3) {
        // < 75% attendance: 5 ABSENT, 1 LATE, 9 PRESENT => (9 + 0.5)/15 = 63.3%
        if (dayIndex % 3 === 1) return 'ABSENT';
        if (dayIndex === 12) return 'LATE';
        return 'PRESENT';
      }
      if (num === 4) {
        // Borderline ~80-83%: 2 ABSENT, 1 LATE => (12 + 0.5)/15 = 83.3%
        if (dayIndex === 4 || dayIndex === 11) return 'ABSENT';
        if (dayIndex === 8) return 'LATE';
        return 'PRESENT';
      }
      if ((dayIndex + num + courseIndex) % 14 === 0) return 'EXCUSED';
      if ((dayIndex + num * 2 + courseIndex) % 13 === 0) return 'LATE';
      if (num % 2 === 0 && dayIndex === 6 + courseIndex) return 'ABSENT';
      return 'PRESENT';
    };

    return {
      email,
      name,
      courseCodes,
      getSubmission,
      getAttendance,
    };
  });
}

async function upsertTermFall2026(db: PrismaClient) {
  await db.term.updateMany({
    where: { name: { not: 'Fall 2026' } },
    data: { isActive: false },
  });

  const existing = await db.term.findFirst({ where: { name: 'Fall 2026' } });
  const startDate = new Date('2026-09-01T00:00:00.000Z');
  const endDate = new Date('2026-12-20T23:59:59.000Z');

  if (existing) {
    return db.term.update({
      where: { id: existing.id },
      data: { startDate, endDate, isActive: true },
    });
  }
  return db.term.create({
    data: { name: 'Fall 2026', startDate, endDate, isActive: true },
  });
}

export async function seedDatabase(db: PrismaClient): Promise<SeedSummary> {
  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  const term = await upsertTermFall2026(db);
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  await db.user.upsert({
    where: { email: 'admin@edupulse.local' },
    update: { name: 'Elena Vance', role: 'ADMIN', isActive: true, passwordHash },
    create: {
      email: 'admin@edupulse.local',
      name: 'Elena Vance',
      role: 'ADMIN',
      isActive: true,
      passwordHash,
    },
  });

  const clarke = await db.user.upsert({
    where: { email: 'prof.clarke@edupulse.local' },
    update: { name: 'Dr. Marcus Clarke', role: 'TEACHER', isActive: true, passwordHash },
    create: {
      email: 'prof.clarke@edupulse.local',
      name: 'Dr. Marcus Clarke',
      role: 'TEACHER',
      isActive: true,
      passwordHash,
    },
  });

  const patel = await db.user.upsert({
    where: { email: 'prof.patel@edupulse.local' },
    update: { name: 'Prof. Priya Patel', role: 'TEACHER', isActive: true, passwordHash },
    create: {
      email: 'prof.patel@edupulse.local',
      name: 'Prof. Priya Patel',
      role: 'TEACHER',
      isActive: true,
      passwordHash,
    },
  });

  const profiles = buildStudentProfiles();
  const studentsByEmail = new Map<string, { id: string; profile: StudentProfile }>();

  for (const profile of profiles) {
    const user = await db.user.upsert({
      where: { email: profile.email },
      update: { name: profile.name, role: 'STUDENT', isActive: true, passwordHash },
      create: {
        email: profile.email,
        name: profile.name,
        role: 'STUDENT',
        isActive: true,
        passwordHash,
      },
    });
    studentsByEmail.set(profile.email, { id: user.id, profile });
  }

  const courseSpecs = [
    {
      code: 'CS-101',
      title: 'Intro to Algorithms',
      department: 'Computer Science',
      description: 'Asymptotic analysis, recursion, trees, graphs, and dynamic programming.',
      teacherId: clarke.id,
      assignments: [
        {
          title: 'Asymptotic Complexity Lab',
          description: 'Analyze Big-O bounds and prove loop invariants for iterative routines.',
          topic: 'Asymptotics',
          maxScore: 100,
          weight: 20,
          dayOffset: -21,
        },
        {
          title: 'Recursion & Divide-and-Conquer',
          description: 'Implement merge sort, quickselect, and recurrence relation proofs.',
          topic: 'Recursion',
          maxScore: 100,
          weight: 25,
          dayOffset: -14,
        },
        {
          title: 'Graph Traversal & Shortest Paths',
          description: 'Build BFS, DFS, and Dijkstra priority-queue pathfinders.',
          topic: 'Graph Algorithms',
          maxScore: 100,
          weight: 25,
          dayOffset: -7,
        },
        {
          title: 'Dynamic Programming Capstone',
          description: 'Solve knapsack, edit distance, and optimal substructure problems.',
          topic: 'Dynamic Programming',
          maxScore: 100,
          weight: 30,
          dayOffset: 7,
        },
      ],
    },
    {
      code: 'CS-204',
      title: 'Web Systems',
      department: 'Computer Science',
      description: 'HTTP architecture, REST APIs, relational persistence, and web security.',
      teacherId: clarke.id,
      assignments: [
        {
          title: 'HTTP & Protocol Inspector',
          description: 'Trace caching headers, content negotiation, and TLS handshakes.',
          topic: 'HTTP & Networking',
          maxScore: 100,
          weight: 20,
          dayOffset: -20,
        },
        {
          title: 'Relational Schema & Indexing',
          description: 'Design normalized tables and analyze query execution plans.',
          topic: 'Database Design',
          maxScore: 100,
          weight: 25,
          dayOffset: -13,
        },
        {
          title: 'Session Auth & RBAC Audit',
          description: 'Implement signed HTTP-only cookies and role authorization checks.',
          topic: 'Web Security',
          maxScore: 100,
          weight: 25,
          dayOffset: -6,
        },
        {
          title: 'End-to-End API Service',
          description: 'Deliver a validated REST service with automated integration tests.',
          topic: 'API Architecture',
          maxScore: 100,
          weight: 30,
          dayOffset: 8,
        },
      ],
    },
    {
      code: 'MATH-110',
      title: 'Linear Algebra',
      department: 'Mathematics & Data',
      description: 'Vector spaces, linear transformations, eigenvalues, and orthogonality.',
      teacherId: patel.id,
      assignments: [
        {
          title: 'Gaussian Elimination & Rank',
          description: 'Solve linear systems and characterize row-reduced echelon forms.',
          topic: 'Linear Systems',
          maxScore: 100,
          weight: 25,
          dayOffset: -19,
        },
        {
          title: 'Vector Spaces & Basis Proofs',
          description: 'Verify subspaces, linear independence, and dimension theorems.',
          topic: 'Vector Spaces',
          maxScore: 100,
          weight: 25,
          dayOffset: -12,
        },
        {
          title: 'Eigenvalues & Diagonalization',
          description: 'Compute characteristic polynomials and diagonalize symmetric matrices.',
          topic: 'Eigenvalues',
          maxScore: 100,
          weight: 25,
          dayOffset: -5,
        },
        {
          title: 'Orthogonal Projections & SVD',
          description: 'Apply Gram-Schmidt orthogonalization and least-squares fitting.',
          topic: 'Orthogonality',
          maxScore: 100,
          weight: 25,
          dayOffset: 9,
        },
      ],
    },
    {
      code: 'DATA-105',
      title: 'Applied Statistics',
      department: 'Mathematics & Data',
      description: 'Probability distributions, statistical inference, regression, and A/B testing.',
      teacherId: patel.id,
      assignments: [
        {
          title: 'Exploratory Data Summary',
          description: 'Compute robust location/spread metrics and interpret skewness.',
          topic: 'Descriptive Stats',
          maxScore: 100,
          weight: 20,
          dayOffset: -18,
        },
        {
          title: 'Probability & Bayes Lab',
          description: 'Model conditional events and common discrete/continuous distributions.',
          topic: 'Probability',
          maxScore: 100,
          weight: 25,
          dayOffset: -11,
        },
        {
          title: 'Hypothesis Testing & p-Values',
          description: 'Design two-sample t-tests and evaluate Type I/II error trade-offs.',
          topic: 'Inference',
          maxScore: 100,
          weight: 25,
          dayOffset: -4,
        },
        {
          title: 'Multiple Regression Report',
          description: 'Fit linear models, inspect residuals, and report confidence intervals.',
          topic: 'Regression',
          maxScore: 100,
          weight: 30,
          dayOffset: 10,
        },
      ],
    },
  ];

  const attendanceDates = getRecentWeekdays(todayUtc, 15);

  let enrollmentCount = 0;
  let assignmentCount = 0;
  let submissionCount = 0;
  let attendanceCount = 0;

  for (let cIdx = 0; cIdx < courseSpecs.length; cIdx++) {
    const spec = courseSpecs[cIdx];
    const course = await db.course.upsert({
      where: { termId_code: { termId: term.id, code: spec.code } },
      update: {
        title: spec.title,
        department: spec.department,
        description: spec.description,
        teacherId: spec.teacherId,
      },
      create: {
        code: spec.code,
        title: spec.title,
        department: spec.department,
        description: spec.description,
        termId: term.id,
        teacherId: spec.teacherId,
      },
    });

    const enrolledStudents = Array.from(studentsByEmail.values()).filter(({ profile }) =>
      profile.courseCodes.includes(spec.code)
    );

    for (const { id: studentId } of enrolledStudents) {
      await db.enrollment.upsert({
        where: { courseId_studentId: { courseId: course.id, studentId } },
        update: { status: 'ACTIVE', droppedAt: null },
        create: { courseId: course.id, studentId, status: 'ACTIVE' },
      });
      enrollmentCount++;
    }

    for (let aIdx = 0; aIdx < spec.assignments.length; aIdx++) {
      const aSpec = spec.assignments[aIdx];
      const dueDate = utcDayOffset(todayUtc, aSpec.dayOffset);
      const existingAssignment = await db.assignment.findFirst({
        where: { courseId: course.id, title: aSpec.title },
      });

      const assignment = existingAssignment
        ? await db.assignment.update({
            where: { id: existingAssignment.id },
            data: {
              description: aSpec.description,
              topic: aSpec.topic,
              maxScore: aSpec.maxScore,
              weight: aSpec.weight,
              dueDate,
              createdById: spec.teacherId,
            },
          })
        : await db.assignment.create({
            data: {
              courseId: course.id,
              title: aSpec.title,
              description: aSpec.description,
              topic: aSpec.topic,
              maxScore: aSpec.maxScore,
              weight: aSpec.weight,
              dueDate,
              createdById: spec.teacherId,
            },
          });
      assignmentCount++;

      for (const { id: studentId, profile } of enrolledStudents) {
        const subData = profile.getSubmission(spec.code, aIdx, dueDate, todayUtc);
        await db.submission.upsert({
          where: {
            assignmentId_studentId: { assignmentId: assignment.id, studentId },
          },
          update: {
            content: subData.content,
            status: subData.status,
            isLate: subData.isLate,
            score: subData.score,
            feedback: subData.feedback,
            submittedAt: subData.submittedAt,
            gradedAt: subData.gradedAt,
            gradedById: subData.status === 'GRADED' ? spec.teacherId : null,
          },
          create: {
            assignmentId: assignment.id,
            studentId,
            content: subData.content,
            status: subData.status,
            isLate: subData.isLate,
            score: subData.score,
            feedback: subData.feedback,
            submittedAt: subData.submittedAt,
            gradedAt: subData.gradedAt,
            gradedById: subData.status === 'GRADED' ? spec.teacherId : null,
          },
        });
        submissionCount++;
      }
    }

    for (const { id: studentId, profile } of enrolledStudents) {
      for (let dIdx = 0; dIdx < attendanceDates.length; dIdx++) {
        const date = attendanceDates[dIdx];
        const status = profile.getAttendance(dIdx, cIdx);
        await db.attendanceRecord.upsert({
          where: {
            courseId_studentId_date: { courseId: course.id, studentId, date },
          },
          update: {
            status,
            recordedById: spec.teacherId,
            note: status === 'EXCUSED' ? 'Approved academic/medical excuse' : null,
          },
          create: {
            courseId: course.id,
            studentId,
            date,
            status,
            recordedById: spec.teacherId,
            note: status === 'EXCUSED' ? 'Approved academic/medical excuse' : null,
          },
        });
        attendanceCount++;
      }
    }
  }

  return {
    termId: term.id,
    adminCount: 1,
    teacherCount: 2,
    studentCount: profiles.length,
    courseCount: courseSpecs.length,
    enrollmentCount,
    assignmentCount,
    submissionCount,
    attendanceCount,
  };
}

const isDirectRun =
  !process.env.VITEST &&
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const cliPrisma = new PrismaClient();
  seedDatabase(cliPrisma)
    .then((summary) => {
      console.log('Seed completed:', summary);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await cliPrisma.$disconnect();
    });
}
