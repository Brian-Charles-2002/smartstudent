import { serializeCsvRows } from '@/lib/admin/csv';
import { computeCourseMetrics, type AttendanceCounts } from '@/lib/analytics/studentMetrics';
import {
  computeZimsecGrade,
  formatGradeLevelLabel,
  getDivisionForLevel,
  GRADE_LEVELS,
  type Division,
  type GradeLevel,
  type ZimsecGradeResult,
} from '@/lib/analytics/zimsecGrading';
import { DomainError } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const VALID_GRADE_LEVELS = new Set<string>(GRADE_LEVELS);
export const CSV_EXPORT_TYPES = ['rosters', 'attendance', 'at-risk', 'fees'] as const;
export type CsvExportType = (typeof CSV_EXPORT_TYPES)[number];

export interface ReportCardSubjectEntry {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  subjectName: string;
  department: string;
  teacherId: string;
  teacherName: string;
  isCompulsory: boolean;
  effectiveAverage: number | null;
  gradedAverage: number | null;
  zimsecGrade: ZimsecGradeResult;
  gradedCount: number;
  totalAssignmentCount: number;
  missingPastDueCount: number;
  attendanceRate: number | null;
  attendanceCounts: AttendanceCounts;
}

export interface TermReportCard {
  term: {
    id: string;
    name: string;
    academicYear: number;
    termNumber: number;
    startDate: string;
    endDate: string;
    isActive: boolean;
  };
  student: {
    id: string;
    name: string;
    email: string;
    isActive: boolean;
    studentNumber: string | null;
    gradeLevel: string;
    gradeLevelLabel: string;
    zimsecLevel: GradeLevel;
    division: Division;
    scholarType: string | null;
    boardingHouse: string | null;
    academicStatus: string | null;
    guardianName: string | null;
    guardianEmail: string | null;
    guardianPhone: string | null;
    emergencyContact: string | null;
  };
  schoolClass: {
    id: string;
    name: string;
    level: string;
    division: string;
    stream: string;
    classTeacher: {
      id: string;
      name: string;
      email: string;
    };
  } | null;
  summary: {
    subjectCount: number;
    overallAverage: number | null;
    overallZimsecGrade: ZimsecGradeResult;
    totalAlevelPoints: number | null;
    overallAttendanceRate: number | null;
    attendanceCounts: AttendanceCounts;
    position: number | null;
    classSize: number;
  };
  subjects: ReportCardSubjectEntry[];
  remarks: {
    classTeacherRemark: string | null;
    headRemark: string | null;
    updatedAt: string | null;
    updatedByName: string | null;
  };
  conductSummary: {
    meritCount: number;
    demeritCount: number;
    pastoralCount: number;
    totalPoints: number;
  };
  recentConductNotes: Array<{
    id: string;
    type: string;
    category: string;
    points: number;
    note: string;
    recordedByName: string;
    createdAt: string;
  }>;
}

interface AssignmentEvalInput {
  id: string;
  maxScore: number;
  weight: number;
  dueDate: Date;
}

interface SubmissionEvalInput {
  assignmentId: string;
  studentId: string;
  status: string;
  score: number | null;
}

interface AttendanceEvalInput {
  status: string;
}

function round1(value: number): number {
  if (value === 0) return 0;
  const scaled = Math.round((value + Math.sign(value) * 1e-9) * 10) / 10;
  return scaled === 0 ? 0 : scaled;
}

function meanOrNull(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null);
  if (valid.length === 0) return null;
  return round1(valid.reduce((sum, v) => sum + v, 0) / valid.length);
}

function computeAttendanceStats(records: AttendanceEvalInput[]): {
  rate: number | null;
  counts: AttendanceCounts;
} {
  let present = 0;
  let absent = 0;
  let late = 0;
  let excused = 0;

  for (const rec of records) {
    if (rec.status === 'PRESENT') present += 1;
    else if (rec.status === 'ABSENT') absent += 1;
    else if (rec.status === 'LATE') late += 1;
    else if (rec.status === 'EXCUSED') excused += 1;
  }

  const total = records.length;
  const rate =
    total === 0 ? null : round1(((present + 0.5 * late + excused) / total) * 100);

  return {
    rate,
    counts: { present, absent, late, excused, total },
  };
}

function evaluateSubjectMetrics(params: {
  assignments: AssignmentEvalInput[];
  submissionsByAssignment: Map<string, SubmissionEvalInput>;
  attendanceRecords: AttendanceEvalInput[];
  now: Date;
}) {
  let effectiveNumerator = 0;
  let completedWeight = 0;
  let gradedNumerator = 0;
  let gradedWeight = 0;
  let gradedCount = 0;
  let missingPastDueCount = 0;

  for (const assignment of params.assignments) {
    if (assignment.weight <= 0 || assignment.maxScore <= 0) continue;

    const sub = params.submissionsByAssignment.get(assignment.id);
    const isPastDue = assignment.dueDate.getTime() < params.now.getTime();

    if (sub && sub.status === 'GRADED' && sub.score !== null) {
      const pct = (sub.score / assignment.maxScore) * 100;
      effectiveNumerator += pct * assignment.weight;
      completedWeight += assignment.weight;
      gradedNumerator += pct * assignment.weight;
      gradedWeight += assignment.weight;
      gradedCount += 1;
    } else if (isPastDue && (!sub || sub.status === 'MISSING')) {
      completedWeight += assignment.weight;
      missingPastDueCount += 1;
    }
  }

  const effectiveAverage =
    completedWeight === 0 ? null : round1(effectiveNumerator / completedWeight);
  const gradedAverage =
    gradedWeight === 0 ? null : round1(gradedNumerator / gradedWeight);
  const attendance = computeAttendanceStats(params.attendanceRecords);

  return {
    effectiveAverage,
    gradedAverage,
    gradedCount,
    totalAssignmentCount: params.assignments.length,
    missingPastDueCount,
    attendanceRate: attendance.rate,
    attendanceCounts: attendance.counts,
  };
}

function resolveZimsecLevel(
  classLevel: string | null | undefined,
  profileGradeLevel: string | null | undefined
): GradeLevel {
  if (classLevel && VALID_GRADE_LEVELS.has(classLevel)) {
    return classLevel as GradeLevel;
  }
  if (profileGradeLevel && VALID_GRADE_LEVELS.has(profileGradeLevel)) {
    return profileGradeLevel as GradeLevel;
  }
  return 'FORM_4';
}

async function resolveTerm(termId?: string) {
  const select = {
    id: true,
    name: true,
    academicYear: true,
    termNumber: true,
    startDate: true,
    endDate: true,
    isActive: true,
  } as const;

  if (termId && termId.trim().length > 0) {
    const term = await prisma.term.findUnique({
      where: { id: termId.trim() },
      select,
    });
    if (!term) {
      throw new DomainError(404, 'NOT_FOUND', 'Term was not found');
    }
    return term;
  }

  const activeTerm = await prisma.term.findFirst({
    where: { isActive: true },
    select,
  });
  if (!activeTerm) {
    throw new DomainError(404, 'NOT_FOUND', 'No active term was found');
  }
  return activeTerm;
}

async function computeClassRankings(
  schoolClassId: string,
  termId: string,
  now: Date
): Promise<{
  positionsByStudentId: Map<string, number>;
  classSize: number;
}> {
  const activePlacements = await prisma.classPlacement.findMany({
    where: {
      schoolClassId,
      termId,
      status: 'ACTIVE',
      student: { isActive: true, role: 'STUDENT' },
    },
    select: { studentId: true },
  });

  const classmateIds = activePlacements.map((p) => p.studentId);
  if (classmateIds.length === 0) {
    return { positionsByStudentId: new Map(), classSize: 0 };
  }

  const enrollments = await prisma.enrollment.findMany({
    where: {
      studentId: { in: classmateIds },
      status: 'ACTIVE',
      course: { termId },
    },
    select: {
      studentId: true,
      course: {
        select: {
          id: true,
          assignments: {
            select: {
              id: true,
              maxScore: true,
              weight: true,
              dueDate: true,
            },
          },
        },
      },
    },
  });

  const assignmentIds = Array.from(
    new Set(enrollments.flatMap((e) => e.course.assignments.map((a) => a.id)))
  );

  // Explicit select: NEVER read Submission.content or Submission.feedback
  const submissions =
    assignmentIds.length === 0
      ? []
      : await prisma.submission.findMany({
          where: {
            studentId: { in: classmateIds },
            assignmentId: { in: assignmentIds },
          },
          select: {
            assignmentId: true,
            studentId: true,
            status: true,
            score: true,
          },
        });

  const subsByStudent = new Map<string, Map<string, SubmissionEvalInput>>();
  for (const sub of submissions) {
    let map = subsByStudent.get(sub.studentId);
    if (!map) {
      map = new Map();
      subsByStudent.set(sub.studentId, map);
    }
    map.set(sub.assignmentId, sub);
  }

  const enrollmentsByStudent = new Map<string, AssignmentEvalInput[][]>();
  for (const e of enrollments) {
    let list = enrollmentsByStudent.get(e.studentId);
    if (!list) {
      list = [];
      enrollmentsByStudent.set(e.studentId, list);
    }
    list.push(e.course.assignments);
  }

  const rankedCandidates: Array<{ studentId: string; overallAverage: number }> = [];
  for (const classmateId of classmateIds) {
    const courseAssignmentLists = enrollmentsByStudent.get(classmateId) ?? [];
    const studentSubs = subsByStudent.get(classmateId) ?? new Map();
    const subjectAverages = courseAssignmentLists.map(
      (assignments) =>
        evaluateSubjectMetrics({
          assignments,
          submissionsByAssignment: studentSubs,
          attendanceRecords: [],
          now,
        }).effectiveAverage
    );
    const overallAverage = meanOrNull(subjectAverages);
    if (overallAverage !== null) {
      rankedCandidates.push({ studentId: classmateId, overallAverage });
    }
  }

  rankedCandidates.sort((a, b) => b.overallAverage - a.overallAverage);

  const positionsByStudentId = new Map<string, number>();
  let currentRank = 0;
  let prevAvg: number | null = null;
  for (let i = 0; i < rankedCandidates.length; i += 1) {
    const entry = rankedCandidates[i];
    if (prevAvg === null || entry.overallAverage !== prevAvg) {
      currentRank = i + 1;
      prevAvg = entry.overallAverage;
    }
    positionsByStudentId.set(entry.studentId, currentRank);
  }

  return {
    positionsByStudentId,
    classSize: rankedCandidates.length,
  };
}

interface ClassRankings {
  positionsByStudentId: Map<string, number>;
  classSize: number;
}

/**
 * Builds an official ZIMSEC Termly Report Card for a student without ever reading
 * raw Submission.content, Submission.feedback, or User.passwordHash.
 */
export async function buildTermReportCard(
  studentId: string,
  termId?: string,
  now: Date = new Date()
): Promise<TermReportCard> {
  return buildTermReportCardInternal(studentId, termId, now);
}

async function buildTermReportCardInternal(
  studentId: string,
  termId?: string,
  now: Date = new Date(),
  precomputedRankings?: ClassRankings
): Promise<TermReportCard> {
  const term = await resolveTerm(termId);

  const student = await prisma.user.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      studentProfile: {
        select: {
          studentNumber: true,
          gradeLevel: true,
          scholarType: true,
          boardingHouse: true,
          academicStatus: true,
          guardianName: true,
          guardianEmail: true,
          guardianPhone: true,
          emergencyContact: true,
        },
      },
    },
  });

  if (!student) {
    throw new DomainError(404, 'NOT_FOUND', 'Student was not found');
  }
  if (student.role !== 'STUDENT') {
    throw new DomainError(
      400,
      'INVALID_STUDENT',
      'Termly report cards are only available for student accounts'
    );
  }

  const [placement, enrollments, remark, conductNotes] = await Promise.all([
    prisma.classPlacement.findUnique({
      where: {
        studentId_termId: { studentId: student.id, termId: term.id },
      },
      select: {
        status: true,
        schoolClass: {
          select: {
            id: true,
            name: true,
            level: true,
            division: true,
            stream: true,
            classTeacher: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        },
      },
    }),
    prisma.enrollment.findMany({
      where: {
        studentId: student.id,
        status: 'ACTIVE',
        course: { termId: term.id },
      },
      select: {
        course: {
          select: {
            id: true,
            code: true,
            title: true,
            subjectName: true,
            department: true,
            isCompulsory: true,
            teacher: {
              select: {
                id: true,
                name: true,
              },
            },
            assignments: {
              select: {
                id: true,
                maxScore: true,
                weight: true,
                dueDate: true,
              },
            },
            attendanceRecords: {
              where: { studentId: student.id },
              select: {
                status: true,
              },
            },
          },
        },
      },
      orderBy: [{ course: { isCompulsory: 'desc' } }, { course: { code: 'asc' } }],
    }),
    prisma.termReportRemark.findUnique({
      where: {
        studentId_termId: { studentId: student.id, termId: term.id },
      },
      select: {
        classTeacherRemark: true,
        headRemark: true,
        updatedAt: true,
        updatedBy: {
          select: { name: true },
        },
      },
    }),
    prisma.studentConductNote.findMany({
      where: {
        studentId: student.id,
        termId: term.id,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        type: true,
        category: true,
        points: true,
        note: true,
        createdAt: true,
        recordedBy: { select: { name: true } },
      },
    }),
  ]);

  const activeSchoolClass =
    placement && placement.status === 'ACTIVE' ? placement.schoolClass : null;

  const zimsecLevel = resolveZimsecLevel(
    activeSchoolClass?.level,
    student.studentProfile?.gradeLevel
  );
  const displayGradeLevel =
    activeSchoolClass?.level ?? student.studentProfile?.gradeLevel ?? zimsecLevel;

  const allAssignmentIds = enrollments.flatMap((e) =>
    e.course.assignments.map((a) => a.id)
  );

  // Explicit select: NEVER read Submission.content or Submission.feedback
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
          },
        });

  const subsByAssignment = new Map<string, SubmissionEvalInput>();
  for (const sub of submissions) {
    subsByAssignment.set(sub.assignmentId, sub);
  }

  const allAttendanceRecords: AttendanceEvalInput[] = [];
  const subjects: ReportCardSubjectEntry[] = enrollments.map(({ course }) => {
    allAttendanceRecords.push(...course.attendanceRecords);
    const evaluated = evaluateSubjectMetrics({
      assignments: course.assignments,
      submissionsByAssignment: subsByAssignment,
      attendanceRecords: course.attendanceRecords,
      now,
    });
    const zimsecGrade = computeZimsecGrade(zimsecLevel, evaluated.effectiveAverage);

    return {
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      subjectName: course.subjectName || course.title,
      department: course.department,
      teacherId: course.teacher.id,
      teacherName: course.teacher.name,
      isCompulsory: course.isCompulsory,
      effectiveAverage: evaluated.effectiveAverage,
      gradedAverage: evaluated.gradedAverage,
      zimsecGrade,
      gradedCount: evaluated.gradedCount,
      totalAssignmentCount: evaluated.totalAssignmentCount,
      missingPastDueCount: evaluated.missingPastDueCount,
      attendanceRate: evaluated.attendanceRate,
      attendanceCounts: evaluated.attendanceCounts,
    };
  });

  const overallAverage = meanOrNull(subjects.map((s) => s.effectiveAverage));
  const overallZimsecGrade = computeZimsecGrade(zimsecLevel, overallAverage);
  const overallAttendance = computeAttendanceStats(allAttendanceRecords);

  const isAlevel = zimsecLevel === 'FORM_5' || zimsecLevel === 'FORM_6';
  const subjectPoints = subjects
    .map((s) => s.zimsecGrade.points)
    .filter((p): p is number => p !== null);
  const totalAlevelPoints =
    isAlevel && subjectPoints.length > 0
      ? subjectPoints.reduce((sum, p) => sum + p, 0)
      : null;

  let position: number | null = null;
  let classSize = 0;

  if (activeSchoolClass) {
    const rankings =
      precomputedRankings ??
      (await computeClassRankings(activeSchoolClass.id, term.id, now));
    classSize = rankings.classSize;
    if (student.isActive && overallAverage !== null) {
      position = rankings.positionsByStudentId.get(student.id) ?? null;
    }
  }

  return {
    term: {
      id: term.id,
      name: term.name,
      academicYear: term.academicYear,
      termNumber: term.termNumber,
      startDate: term.startDate.toISOString(),
      endDate: term.endDate.toISOString(),
      isActive: term.isActive,
    },
    student: {
      id: student.id,
      name: student.name,
      email: student.email,
      isActive: student.isActive,
      studentNumber: student.studentProfile?.studentNumber ?? null,
      gradeLevel: displayGradeLevel,
      gradeLevelLabel: formatGradeLevelLabel(displayGradeLevel),
      zimsecLevel,
      division: getDivisionForLevel(zimsecLevel),
      scholarType: student.studentProfile?.scholarType ?? null,
      boardingHouse: student.studentProfile?.boardingHouse ?? null,
      academicStatus: student.studentProfile?.academicStatus ?? null,
      guardianName: student.studentProfile?.guardianName ?? null,
      guardianEmail: student.studentProfile?.guardianEmail ?? null,
      guardianPhone: student.studentProfile?.guardianPhone ?? null,
      emergencyContact: student.studentProfile?.emergencyContact ?? null,
    },
    schoolClass: activeSchoolClass,
    summary: {
      subjectCount: subjects.length,
      overallAverage,
      overallZimsecGrade,
      totalAlevelPoints,
      overallAttendanceRate: overallAttendance.rate,
      attendanceCounts: overallAttendance.counts,
      position,
      classSize,
    },
    subjects,
    remarks: {
      classTeacherRemark: remark?.classTeacherRemark ?? null,
      headRemark: remark?.headRemark ?? null,
      updatedAt: remark?.updatedAt.toISOString() ?? null,
      updatedByName: remark?.updatedBy.name ?? null,
    },
    conductSummary: conductNotes.reduce(
      (acc, n) => {
        if (n.type === 'MERIT') acc.meritCount += 1;
        else if (n.type === 'DEMERIT') acc.demeritCount += 1;
        else acc.pastoralCount += 1;
        acc.totalPoints += n.points;
        return acc;
      },
      { meritCount: 0, demeritCount: 0, pastoralCount: 0, totalPoints: 0 }
    ),
    recentConductNotes: conductNotes.slice(0, 5).map((n) => ({
      id: n.id,
      type: n.type,
      category: n.category,
      points: n.points,
      note: n.note,
      recordedByName: n.recordedBy.name,
      createdAt: n.createdAt.toISOString(),
    })),
  };
}

/**
 * Builds read-only Termly Report Cards for all active pupils placed in a homeroom SchoolClass.
 */
export async function buildClassReportCards(
  classId: string,
  now: Date = new Date()
): Promise<TermReportCard[]> {
  const schoolClass = await prisma.schoolClass.findUnique({
    where: { id: classId },
    select: {
      id: true,
      termId: true,
      placements: {
        where: {
          status: 'ACTIVE',
          student: { isActive: true, role: 'STUDENT' },
        },
        select: { studentId: true },
        orderBy: { student: { name: 'asc' } },
      },
    },
  });

  if (!schoolClass) {
    throw new DomainError(404, 'NOT_FOUND', 'School class was not found');
  }

  const rankings = await computeClassRankings(schoolClass.id, schoolClass.termId, now);

  return Promise.all(
    schoolClass.placements.map((p) =>
      buildTermReportCardInternal(p.studentId, schoolClass.termId, now, rankings)
    )
  );
}

/**
 * Builds formula-safe, RFC-4180 CSV operational exports for rosters, attendance,
 * at-risk pupils, and dual-currency USD/ZWG fee invoices.
 */
export async function buildOperationalCsvExport(
  type: CsvExportType,
  termId?: string,
  now: Date = new Date()
): Promise<{ filename: string; csv: string; termId: string; rowCount: number }> {
  if (!CSV_EXPORT_TYPES.includes(type)) {
    throw new DomainError(
      400,
      'INVALID_EXPORT_TYPE',
      'Invalid export type; expected rosters, attendance, at-risk, or fees'
    );
  }

  const term = await resolveTerm(termId);
  const termSlug = `${term.academicYear}-term-${term.termNumber}`;
  const filename = `edupulse-${type}-${termSlug}.csv`;

  if (type === 'rosters') {
    const students = await prisma.user.findMany({
      where: { role: 'STUDENT', isActive: true },
      select: {
        id: true,
        name: true,
        email: true,
        studentProfile: {
          select: {
            studentNumber: true,
            gradeLevel: true,
            scholarType: true,
            boardingHouse: true,
            academicStatus: true,
            guardianName: true,
            guardianPhone: true,
            guardianEmail: true,
            emergencyContact: true,
          },
        },
        classPlacements: {
          where: { termId: term.id, status: 'ACTIVE' },
          select: {
            schoolClass: {
              select: {
                name: true,
                level: true,
                division: true,
                stream: true,
              },
            },
          },
        },
        enrollments: {
          where: { status: 'ACTIVE', course: { termId: term.id } },
          select: {
            course: { select: { code: true } },
          },
          orderBy: { course: { code: 'asc' } },
        },
      },
      orderBy: [{ name: 'asc' }],
    });

    const headers = [
      'StudentNumber',
      'StudentName',
      'Email',
      'GradeLevel',
      'Division',
      'ClassName',
      'Stream',
      'ScholarType',
      'BoardingHouse',
      'AcademicStatus',
      'EnrolledSubjects',
      'GuardianName',
      'GuardianPhone',
      'GuardianEmail',
      'EmergencyContact',
    ];

    const rows = students.map((student) => {
      const placementClass = student.classPlacements[0]?.schoolClass ?? null;
      const level = resolveZimsecLevel(
        placementClass?.level,
        student.studentProfile?.gradeLevel
      );
      const division = placementClass?.division ?? getDivisionForLevel(level);
      const subjectCodes = student.enrollments.map((e) => e.course.code).join('; ');

      return [
        student.studentProfile?.studentNumber ?? '',
        student.name,
        student.email,
        student.studentProfile?.gradeLevel ?? placementClass?.level ?? '',
        division,
        placementClass?.name ?? '',
        placementClass?.stream ?? '',
        student.studentProfile?.scholarType ?? '',
        student.studentProfile?.boardingHouse ?? '',
        student.studentProfile?.academicStatus ?? 'ACTIVE',
        subjectCodes,
        student.studentProfile?.guardianName ?? '',
        student.studentProfile?.guardianPhone ?? '',
        student.studentProfile?.guardianEmail ?? '',
        student.studentProfile?.emergencyContact ?? '',
      ];
    });

    return {
      filename,
      csv: serializeCsvRows(headers, rows),
      termId: term.id,
      rowCount: rows.length,
    };
  }

  if (type === 'attendance') {
    const courses = await prisma.course.findMany({
      where: { termId: term.id },
      select: {
        id: true,
        code: true,
        title: true,
        department: true,
        schoolClass: { select: { name: true } },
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
                studentProfile: { select: { studentNumber: true } },
              },
            },
          },
          orderBy: { student: { name: 'asc' } },
        },
        attendanceRecords: {
          select: { studentId: true, status: true },
        },
      },
      orderBy: { code: 'asc' },
    });

    const headers = [
      'Term',
      'ClassName',
      'StudentNumber',
      'StudentName',
      'SubjectCode',
      'SubjectTitle',
      'LearningArea',
      'Present',
      'Absent',
      'Late',
      'Excused',
      'TotalSessions',
      'AttendanceRatePct',
    ];

    const rows: unknown[][] = [];
    for (const course of courses) {
      const byStudent = new Map<string, AttendanceEvalInput[]>();
      for (const rec of course.attendanceRecords) {
        let list = byStudent.get(rec.studentId);
        if (!list) {
          list = [];
          byStudent.set(rec.studentId, list);
        }
        list.push(rec);
      }

      for (const { student } of course.enrollments) {
        const stats = computeAttendanceStats(byStudent.get(student.id) ?? []);
        rows.push([
          term.name,
          course.schoolClass?.name ?? '',
          student.studentProfile?.studentNumber ?? '',
          student.name,
          course.code,
          course.title,
          course.department,
          stats.counts.present,
          stats.counts.absent,
          stats.counts.late,
          stats.counts.excused,
          stats.counts.total,
          stats.rate === null ? '' : stats.rate.toFixed(1),
        ]);
      }
    }

    return {
      filename,
      csv: serializeCsvRows(headers, rows),
      termId: term.id,
      rowCount: rows.length,
    };
  }

  if (type === 'at-risk') {
    const courses = await prisma.course.findMany({
      where: { termId: term.id },
      select: {
        id: true,
        code: true,
        title: true,
        schoolClass: { select: { name: true, level: true } },
      },
      orderBy: { code: 'asc' },
    });

    const placements = await prisma.classPlacement.findMany({
      where: { termId: term.id, status: 'ACTIVE' },
      select: {
        studentId: true,
        schoolClass: { select: { name: true, level: true } },
      },
    });
    const placementByStudent = new Map(
      placements.map((p) => [p.studentId, p.schoolClass])
    );

    const profiles = await prisma.studentProfile.findMany({
      select: { userId: true, studentNumber: true, gradeLevel: true },
    });
    const profileByStudent = new Map(profiles.map((p) => [p.userId, p]));

    const riskPriority: Record<string, number> = {
      HIGH: 0,
      MEDIUM: 1,
      WATCH: 2,
      NONE: 3,
    };

    const collected: Array<{
      priority: number;
      studentName: string;
      courseCode: string;
      row: unknown[];
    }> = [];

    for (const course of courses) {
      const metrics = await computeCourseMetrics(course.id, now);
      for (const m of metrics) {
        if (m.riskLevel === 'NONE') continue;
        const profile = profileByStudent.get(m.studentId);
        const placedClass = placementByStudent.get(m.studentId) ?? course.schoolClass;
        const level = resolveZimsecLevel(placedClass?.level, profile?.gradeLevel);
        const zimsec = computeZimsecGrade(level, m.effectiveAverage);

        collected.push({
          priority: riskPriority[m.riskLevel] ?? 3,
          studentName: m.studentName,
          courseCode: course.code,
          row: [
            term.name,
            placedClass?.name ?? '',
            profile?.studentNumber ?? '',
            m.studentName,
            m.studentEmail,
            course.code,
            course.title,
            m.effectiveAverage === null ? '' : m.effectiveAverage.toFixed(1),
            zimsec.symbol,
            m.attendanceRate === null ? '' : m.attendanceRate.toFixed(1),
            m.missingPastDueCount,
            m.riskLevel,
            m.riskFlags.join('; '),
          ],
        });
      }
    }

    collected.sort(
      (a, b) =>
        a.priority - b.priority ||
        a.studentName.localeCompare(b.studentName) ||
        a.courseCode.localeCompare(b.courseCode)
    );

    const headers = [
      'Term',
      'ClassName',
      'StudentNumber',
      'StudentName',
      'Email',
      'SubjectCode',
      'SubjectTitle',
      'EffectiveAveragePct',
      'ZimsecGrade',
      'AttendanceRatePct',
      'MissingPastDueCount',
      'RiskLevel',
      'RiskFlags',
    ];

    const rows = collected.map((item) => item.row);
    return {
      filename,
      csv: serializeCsvRows(headers, rows),
      termId: term.id,
      rowCount: rows.length,
    };
  }

  // type === 'fees': strictly separated USD & ZWG rows, never summed across currencies
  const invoices = await prisma.studentInvoice.findMany({
    where: { termId: term.id },
    select: {
      invoiceNumber: true,
      title: true,
      feeCategory: true,
      currency: true,
      amountCents: true,
      dueDate: true,
      student: {
        select: {
          name: true,
          studentProfile: {
            select: { studentNumber: true },
          },
        },
      },
      payments: {
        select: {
          currency: true,
          amountCents: true,
        },
      },
    },
    orderBy: [{ currency: 'asc' }, { invoiceNumber: 'asc' }],
  });

  const headers = [
    'InvoiceNumber',
    'StudentName',
    'StudentNumber',
    'Title',
    'Category',
    'Currency',
    'Amount',
    'Paid',
    'Balance',
    'Status',
    'DueDate',
  ];

  const rows = invoices.map((inv) => {
    const paidCents = inv.payments
      .filter((p) => p.currency === inv.currency)
      .reduce((sum, p) => sum + p.amountCents, 0);
    const balanceCents = Math.max(0, inv.amountCents - paidCents);
    const status =
      paidCents >= inv.amountCents
        ? 'PAID'
        : now.getTime() > inv.dueDate.getTime()
          ? 'OVERDUE'
          : paidCents > 0
            ? 'PARTIAL'
            : 'UNPAID';

    return [
      inv.invoiceNumber,
      inv.student.name,
      inv.student.studentProfile?.studentNumber ?? '',
      inv.title,
      inv.feeCategory,
      inv.currency,
      (inv.amountCents / 100).toFixed(2),
      (paidCents / 100).toFixed(2),
      (balanceCents / 100).toFixed(2),
      status,
      inv.dueDate.toISOString().slice(0, 10),
    ];
  });

  return {
    filename,
    csv: serializeCsvRows(headers, rows),
    termId: term.id,
    rowCount: rows.length,
  };
}
