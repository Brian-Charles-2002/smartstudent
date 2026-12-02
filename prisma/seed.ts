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
  classCount: number;
  courseCount: number;
  enrollmentCount: number;
  assignmentCount: number;
  submissionCount: number;
  attendanceCount: number;
  roomCount: number;
  scheduleSlotCount: number;
  announcementCount: number;
  approvalRequestCount: number;
  feeTemplateCount: number;
  invoiceCount: number;
}

type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
type SubmissionSeedStatus = 'MISSING' | 'SUBMITTED' | 'GRADED';

interface StudentSeedProfile {
  email: string;
  name: string;
  studentNumber: string;
  gradeLevel: string;
  className: string;
  scholarType: 'DAY' | 'BOARDING';
  boardingHouse: string | null;
  guardianName: string;
  guardianEmail: string;
  guardianPhone: string;
  emergencyContact: string;
  courseCodes: string[];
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

function utcDateIso(baseUtcMidnight: Date, days: number): string {
  return utcDayOffset(baseUtcMidnight, days, 0, 0).toISOString().slice(0, 10);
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

function buildStudentProfiles(): StudentSeedProfile[] {
  const specs: Array<{
    name: string;
    gradeLevel: string;
    className: string;
    scholarType: 'DAY' | 'BOARDING';
    boardingHouse: string | null;
    guardianName: string;
    courseCodes: string[];
  }> = [
    // Grade 6 East (Students 1..4)
    {
      name: 'Tendai Mupfumi',
      gradeLevel: 'GRADE_6',
      className: 'Grade 6 East',
      scholarType: 'DAY',
      boardingHouse: null,
      guardianName: 'Grace Mupfumi',
      courseCodes: ['G6E-MATH', 'G6E-ENG', 'G6E-SHONA'],
    },
    {
      name: 'Rumbidzai Sibanda',
      gradeLevel: 'GRADE_6',
      className: 'Grade 6 East',
      scholarType: 'BOARDING',
      boardingHouse: 'Nyanga House',
      guardianName: 'Peter Sibanda',
      courseCodes: ['G6E-MATH', 'G6E-ENG', 'G6E-SHONA'],
    },
    {
      name: 'Tatenda Nyoni',
      gradeLevel: 'GRADE_6',
      className: 'Grade 6 East',
      scholarType: 'DAY',
      boardingHouse: null,
      guardianName: 'Memory Nyoni',
      courseCodes: ['G6E-MATH', 'G6E-ENG', 'G6E-SHONA'],
    },
    {
      name: 'Nyasha Chigumba',
      gradeLevel: 'GRADE_6',
      className: 'Grade 6 East',
      scholarType: 'BOARDING',
      boardingHouse: 'Matopos House',
      guardianName: 'Tawanda Chigumba',
      courseCodes: ['G6E-MATH', 'G6E-ENG', 'G6E-SHONA'],
    },
    // Form 2A (Students 5..8)
    {
      name: 'Chiedza Mutasa',
      gradeLevel: 'FORM_2',
      className: 'Form 2A',
      scholarType: 'DAY',
      boardingHouse: null,
      guardianName: 'Beatrice Mutasa',
      courseCodes: ['F2A-MATH', 'F2A-SCI', 'F2A-ENG'],
    },
    {
      name: 'Kudzai Ndlovu',
      gradeLevel: 'FORM_2',
      className: 'Form 2A',
      scholarType: 'BOARDING',
      boardingHouse: 'Nyanga House',
      guardianName: 'Bhekinkosi Ndlovu',
      courseCodes: ['F2A-MATH', 'F2A-SCI', 'F2A-ENG'],
    },
    {
      name: 'Tinashe Banda',
      gradeLevel: 'FORM_2',
      className: 'Form 2A',
      scholarType: 'DAY',
      boardingHouse: null,
      guardianName: 'Esther Banda',
      courseCodes: ['F2A-MATH', 'F2A-SCI', 'F2A-ENG'],
    },
    {
      name: 'Ropafadzo Gumbo',
      gradeLevel: 'FORM_2',
      className: 'Form 2A',
      scholarType: 'BOARDING',
      boardingHouse: 'Matopos House',
      guardianName: 'Lovemore Gumbo',
      courseCodes: ['F2A-MATH', 'F2A-SCI', 'F2A-ENG'],
    },
    // Form 4 Science (Students 9..12)
    {
      name: 'Takudzwa Mazorodze',
      gradeLevel: 'FORM_4',
      className: 'Form 4 Science',
      scholarType: 'DAY',
      boardingHouse: null,
      guardianName: 'Simba Mazorodze',
      courseCodes: ['F4S-PHY', 'F4S-MATH', 'F4S-CS'],
    },
    {
      name: 'Anesu Chikwava',
      gradeLevel: 'FORM_4',
      className: 'Form 4 Science',
      scholarType: 'BOARDING',
      boardingHouse: 'Nyanga House',
      guardianName: 'Tendai Chikwava',
      courseCodes: ['F4S-PHY', 'F4S-MATH', 'F4S-CS'],
    },
    {
      name: 'Munashe Tshuma',
      gradeLevel: 'FORM_4',
      className: 'Form 4 Science',
      scholarType: 'DAY',
      boardingHouse: null,
      guardianName: 'Sithembile Tshuma',
      courseCodes: ['F4S-PHY', 'F4S-MATH', 'F4S-CS'],
    },
    {
      name: 'Rutendo Makoni',
      gradeLevel: 'FORM_4',
      className: 'Form 4 Science',
      scholarType: 'BOARDING',
      boardingHouse: 'Matopos House',
      guardianName: 'Innocent Makoni',
      courseCodes: ['F4S-PHY', 'F4S-MATH'],
    },
    // Upper 6 Commercials (Students 13..16)
    {
      name: 'Tapiwa Mapfumo',
      gradeLevel: 'FORM_6',
      className: 'Upper 6 Commercials',
      scholarType: 'DAY',
      boardingHouse: null,
      guardianName: 'Tsitsi Mapfumo',
      courseCodes: ['U6C-ACC', 'U6C-ECON', 'U6C-BUS'],
    },
    {
      name: 'Vimbai Ncube',
      gradeLevel: 'FORM_6',
      className: 'Upper 6 Commercials',
      scholarType: 'BOARDING',
      boardingHouse: 'Nyanga House',
      guardianName: 'Jabulani Ncube',
      courseCodes: ['U6C-ACC', 'U6C-ECON', 'U6C-BUS'],
    },
    {
      name: 'Panashe Chidzonga',
      gradeLevel: 'FORM_6',
      className: 'Upper 6 Commercials',
      scholarType: 'DAY',
      boardingHouse: null,
      guardianName: 'Miriam Chidzonga',
      courseCodes: ['U6C-ACC', 'U6C-ECON', 'U6C-BUS'],
    },
    {
      name: 'Kudakwashe Zhou',
      gradeLevel: 'FORM_6',
      className: 'Upper 6 Commercials',
      scholarType: 'BOARDING',
      boardingHouse: 'Matopos House',
      guardianName: 'Blessing Zhou',
      courseCodes: ['U6C-ACC', 'U6C-ECON'],
    },
  ];

  return specs.map((spec, idx) => {
    const num = idx + 1;
    const email = `student${num}@edupulse.local`;
    const padded = String(num).padStart(3, '0');
    const studentNumber = `ZIM-2026-${padded}`;
    const phoneSuffix = String(710000 + num * 137).slice(-6);
    const guardianPhone = `+26377${phoneSuffix}`;
    const emergencyContact = `${spec.guardianName} (+26371${phoneSuffix})`;
    const guardianEmail = `guardian.${num}@zimmail.local`;

    const getSubmission: StudentSeedProfile['getSubmission'] = (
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
          if (courseCode === 'G6E-MATH') {
            return {
              status: 'SUBMITTED',
              content: `Early submission for ${courseCode} task #${assignmentIndex + 1}. Worked through all word problems with step-by-step checks.`,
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
        return {
          status: 'GRADED',
          content: `Completed ${courseCode} task #${assignmentIndex + 1} neatly with verified workings.`,
          isLate: false,
          score: scores[assignmentIndex] ?? 94,
          feedback: 'Excellent accuracy and clear presentation throughout.',
          submittedAt: submittedBeforeDue,
          gradedAt: gradedTime,
        };
      }

      // Student 2: Slipping mid-term (>=12% drop + missing past-due work + <70% effective avg)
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
        if (courseCode === 'G6E-MATH') {
          if (assignmentIndex === 0) {
            return {
              status: 'GRADED',
              content: 'Initial fractions and number operations exercise.',
              isLate: false,
              score: 90,
              feedback: 'Strong start; clear workings.',
              submittedAt: submittedBeforeDue,
              gradedAt: gradedTime,
            };
          }
          if (assignmentIndex === 1) {
            return {
              status: 'GRADED',
              content: 'Partial percentages worksheet handed in after deadline.',
              isLate: true,
              score: 68,
              feedback: 'Review ratio and percentage conversion steps.',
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
        if (assignmentIndex === 0) {
          return {
            status: 'GRADED',
            content: `Opening ${courseCode} classwork task.`,
            isLate: false,
            score: 88,
            feedback: 'Good comprehension on opening unit.',
            submittedAt: submittedBeforeDue,
            gradedAt: gradedTime,
          };
        }
        if (assignmentIndex === 1 && courseCode === 'G6E-ENG') {
          return {
            status: 'GRADED',
            content: 'Guided composition draft.',
            isLate: true,
            score: 66,
            feedback: 'Needs stronger paragraph transitions and punctuation checks.',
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
        if (assignmentIndex === 2 && courseCode === 'G6E-ENG') {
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
          content: `Attempted ${courseCode} task #${assignmentIndex + 1}; missed several class examples.`,
          isLate: assignmentIndex === 1,
          score: scores[assignmentIndex] ?? 63,
          feedback: 'Incomplete exercise steps; please attend afternoon remedial clinic.',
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
          content: `Submitted ${courseCode} task #${assignmentIndex + 1}.`,
          isLate: false,
          score: scores[assignmentIndex] ?? 72,
          feedback: 'Meets core syllabus expectations; double-check multi-step questions.',
          submittedAt: submittedBeforeDue,
          gradedAt: gradedTime,
        };
      }

      // Students 5..16
      if (isUpcoming) {
        if (num === 5 && courseCode === 'F2A-MATH') {
          return {
            status: 'SUBMITTED',
            content: 'Submitted early draft of algebraic factorisation worksheet.',
            isLate: false,
            score: null,
            feedback: null,
            submittedAt: utcDayOffset(now, -1, 16, 0),
            gradedAt: null,
          };
        }
        if (num === 9 && courseCode === 'F4S-PHY') {
          return {
            status: 'SUBMITTED',
            content: 'Completed mechanics practical lab report ahead of schedule.',
            isLate: false,
            score: null,
            feedback: null,
            submittedAt: utcDayOffset(now, -1, 15, 0),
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

      if ((num === 6 || num === 7) && assignmentIndex === 2 && courseCode === 'F2A-SCI') {
        return {
          status: 'SUBMITTED',
          content: `Full lab write-up for ${courseCode} task #${assignmentIndex + 1}; awaiting teacher review.`,
          isLate: false,
          score: null,
          feedback: null,
          submittedAt: submittedBeforeDue,
          gradedAt: null,
        };
      }

      const trajectories: Record<number, number[]> = {
        5: [88, 90, 91],
        6: [81, 84, 83],
        7: [77, 79, 82],
        8: [69, 78, 86],
        9: [86, 85, 89],
        10: [74, 76, 78],
        11: [71, 80, 85],
        12: [83, 81, 84],
        13: [88, 91, 90],
        14: [78, 80, 82],
        15: [72, 74, 76],
        16: [64, 68, 70],
      };
      const baseScores = trajectories[num] ?? [78, 80, 82];
      const courseVariance = ((courseCode.charCodeAt(0) + assignmentIndex) % 5) - 2;
      const score = Math.min(99, Math.max(55, (baseScores[assignmentIndex] ?? 80) + courseVariance));
      const isLate = num === 10 && assignmentIndex === 1;

      return {
        status: 'GRADED',
        content: `Completed ${courseCode} task #${assignmentIndex + 1} covering key syllabus objectives.`,
        isLate,
        score,
        feedback:
          score >= 80
            ? 'Well-reasoned work with strong command of ZIMSEC syllabus concepts.'
            : 'Satisfactory effort; revise key definitions and worked examples.',
        submittedAt: isLate
          ? new Date(dueDate.getTime() + 5 * 3600 * 1000)
          : submittedBeforeDue,
        gradedAt: gradedTime,
      };
    };

    const getAttendance: StudentSeedProfile['getAttendance'] = (dayIndex, courseIndex) => {
      if (num === 1 || num === 13) {
        return dayIndex === 11 && courseIndex === 0 ? 'EXCUSED' : 'PRESENT';
      }
      if (num === 2) {
        if (dayIndex === 10 || dayIndex === 13) return 'ABSENT';
        if (dayIndex === 12 || dayIndex === 14) return 'LATE';
        return 'PRESENT';
      }
      if (num === 3) {
        if (dayIndex % 3 === 1) return 'ABSENT';
        if (dayIndex === 12) return 'LATE';
        return 'PRESENT';
      }
      if (num === 4 || num === 16) {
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
      name: spec.name,
      studentNumber,
      gradeLevel: spec.gradeLevel,
      className: spec.className,
      scholarType: spec.scholarType,
      boardingHouse: spec.boardingHouse,
      guardianName: spec.guardianName,
      guardianEmail,
      guardianPhone,
      emergencyContact,
      courseCodes: spec.courseCodes,
      getSubmission,
      getAttendance,
    };
  });
}

async function upsertTerm32026(db: PrismaClient) {
  await db.term.updateMany({
    where: { NOT: { academicYear: 2026, termNumber: 3 } },
    data: { isActive: false },
  });

  const startDate = new Date('2026-09-08T00:00:00.000Z');
  const endDate = new Date('2026-12-10T23:59:59.000Z');

  return db.term.upsert({
    where: { academicYear_termNumber: { academicYear: 2026, termNumber: 3 } },
    update: { name: 'Term 3 2026', startDate, endDate, isActive: true },
    create: {
      name: 'Term 3 2026',
      academicYear: 2026,
      termNumber: 3,
      startDate,
      endDate,
      isActive: true,
    },
  });
}

export async function seedDatabase(db: PrismaClient): Promise<SeedSummary> {
  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  const term = await upsertTerm32026(db);
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const admin = await db.user.upsert({
    where: { email: 'admin@edupulse.local' },
    update: { name: 'Mrs. Rudo Chimonyo', role: 'ADMIN', isActive: true, passwordHash },
    create: {
      email: 'admin@edupulse.local',
      name: 'Mrs. Rudo Chimonyo',
      role: 'ADMIN',
      isActive: true,
      passwordHash,
    },
  });

  const teacherSpecs = [
    { email: 'mr.moyo@edupulse.local', name: 'Mr. Tafadzwa Moyo' },
    { email: 'mrs.ncube@edupulse.local', name: 'Mrs. Sipho Ncube' },
    { email: 'mr.chikwanda@edupulse.local', name: 'Mr. Farai Chikwanda' },
    { email: 'ms.dube@edupulse.local', name: 'Ms. Nomsa Dube' },
  ];

  const teachersByEmail = new Map<string, { id: string; email: string; name: string }>();
  for (const t of teacherSpecs) {
    const user = await db.user.upsert({
      where: { email: t.email },
      update: { name: t.name, role: 'TEACHER', isActive: true, passwordHash },
      create: {
        email: t.email,
        name: t.name,
        role: 'TEACHER',
        isActive: true,
        passwordHash,
      },
    });
    teachersByEmail.set(t.email, { id: user.id, email: user.email, name: user.name });
  }

  const mrMoyo = teachersByEmail.get('mr.moyo@edupulse.local')!;
  const mrsNcube = teachersByEmail.get('mrs.ncube@edupulse.local')!;
  const mrChikwanda = teachersByEmail.get('mr.chikwanda@edupulse.local')!;
  const msDube = teachersByEmail.get('ms.dube@edupulse.local')!;

  // 5 SchoolClasses (4 main classes with 4 students each + Form 4 Arts stream transfer target)
  const classSpecs = [
    {
      name: 'Grade 6 East',
      level: 'GRADE_6',
      division: 'PRIMARY',
      stream: 'East',
      classTeacherId: mrMoyo.id,
      capacity: 35,
    },
    {
      name: 'Form 2A',
      level: 'FORM_2',
      division: 'SECONDARY',
      stream: 'A',
      classTeacherId: mrsNcube.id,
      capacity: 35,
    },
    {
      name: 'Form 4 Science',
      level: 'FORM_4',
      division: 'SECONDARY',
      stream: 'Science',
      classTeacherId: mrChikwanda.id,
      capacity: 35,
    },
    {
      name: 'Form 4 Arts',
      level: 'FORM_4',
      division: 'SECONDARY',
      stream: 'Arts',
      classTeacherId: mrsNcube.id,
      capacity: 35,
    },
    {
      name: 'Upper 6 Commercials',
      level: 'FORM_6',
      division: 'SECONDARY',
      stream: 'Commercials',
      classTeacherId: msDube.id,
      capacity: 35,
    },
  ];

  const classesByName = new Map<string, { id: string; name: string }>();
  for (const c of classSpecs) {
    const schoolClass = await db.schoolClass.upsert({
      where: { termId_name: { termId: term.id, name: c.name } },
      update: {
        level: c.level,
        division: c.division,
        stream: c.stream,
        classTeacherId: c.classTeacherId,
        capacity: c.capacity,
      },
      create: {
        name: c.name,
        level: c.level,
        division: c.division,
        stream: c.stream,
        termId: term.id,
        classTeacherId: c.classTeacherId,
        capacity: c.capacity,
      },
    });
    classesByName.set(c.name, { id: schoolClass.id, name: schoolClass.name });
  }

  // 16 Students + StudentProfiles + ClassPlacements
  const profiles = buildStudentProfiles();
  const studentsByEmail = new Map<string, { id: string; profile: StudentSeedProfile }>();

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

    await db.studentProfile.upsert({
      where: { userId: user.id },
      update: {
        studentNumber: profile.studentNumber,
        gradeLevel: profile.gradeLevel,
        scholarType: profile.scholarType,
        boardingHouse: profile.boardingHouse,
        guardianName: profile.guardianName,
        guardianEmail: profile.guardianEmail,
        guardianPhone: profile.guardianPhone,
        emergencyContact: profile.emergencyContact,
        academicStatus: 'ACTIVE',
      },
      create: {
        userId: user.id,
        studentNumber: profile.studentNumber,
        gradeLevel: profile.gradeLevel,
        scholarType: profile.scholarType,
        boardingHouse: profile.boardingHouse,
        guardianName: profile.guardianName,
        guardianEmail: profile.guardianEmail,
        guardianPhone: profile.guardianPhone,
        emergencyContact: profile.emergencyContact,
        academicStatus: 'ACTIVE',
      },
    });

    const targetClass = classesByName.get(profile.className)!;
    await db.classPlacement.upsert({
      where: { studentId_termId: { studentId: user.id, termId: term.id } },
      update: {
        schoolClassId: targetClass.id,
        status: 'ACTIVE',
      },
      create: {
        schoolClassId: targetClass.id,
        studentId: user.id,
        termId: term.id,
        status: 'ACTIVE',
      },
    });

    studentsByEmail.set(profile.email, { id: user.id, profile });
  }

  // 12 Class Subjects (Course linked to SchoolClass)
  const courseSpecs = [
    {
      code: 'G6E-MATH',
      title: 'Grade 6 Mathematics',
      subjectName: 'Mathematics',
      department: 'Primary Core',
      description: 'ZIMSEC Grade 6 fractions, percentages, ratios, and measurement.',
      className: 'Grade 6 East',
      teacherId: mrMoyo.id,
      isCompulsory: true,
      assignments: [
        {
          title: 'Fractions & Decimals Practice',
          description: 'Compare, simplify, and convert fractions and decimals.',
          topic: 'Number Operations',
          maxScore: 100,
          weight: 20,
          dayOffset: -21,
        },
        {
          title: 'Percentages & Ratio Test',
          description: 'Solve ZIMSEC-style percentage increase and ratio word problems.',
          topic: 'Percentages & Ratios',
          maxScore: 100,
          weight: 25,
          dayOffset: -14,
        },
        {
          title: 'Area, Perimeter & Volume',
          description: 'Calculate perimeter, area, and volume of composite shapes.',
          topic: 'Measurement',
          maxScore: 100,
          weight: 25,
          dayOffset: -7,
        },
        {
          title: 'End-of-Term Maths Mock',
          description: 'Comprehensive Grade 6 ZIMSEC Paper 1 & 2 revision exercise.',
          topic: 'Problem Solving',
          maxScore: 100,
          weight: 30,
          dayOffset: 7,
        },
      ],
    },
    {
      code: 'G6E-ENG',
      title: 'Grade 6 English Language',
      subjectName: 'English Language',
      department: 'Primary Core',
      description: 'Comprehension, guided composition, and ZIMSEC primary grammar.',
      className: 'Grade 6 East',
      teacherId: mrMoyo.id,
      isCompulsory: true,
      assignments: [
        {
          title: 'Comprehension & Vocabulary',
          description: 'Read passage and answer inference and vocabulary questions.',
          topic: 'Reading Comprehension',
          maxScore: 100,
          weight: 20,
          dayOffset: -20,
        },
        {
          title: 'Guided Letter Composition',
          description: 'Write a structured friendly letter with clear paragraphs.',
          topic: 'Composition',
          maxScore: 100,
          weight: 25,
          dayOffset: -13,
        },
        {
          title: 'Tenses & Direct Speech',
          description: 'Transform sentences between direct and reported speech.',
          topic: 'Grammar',
          maxScore: 100,
          weight: 25,
          dayOffset: -6,
        },
        {
          title: 'Term 3 Oral & Summary Prep',
          description: 'Prepare summary notes for end-of-term English assessment.',
          topic: 'Summary Writing',
          maxScore: 100,
          weight: 30,
          dayOffset: 8,
        },
      ],
    },
    {
      code: 'G6E-SHONA',
      title: 'Grade 6 ChiShona',
      subjectName: 'ChiShona',
      department: 'Arts & Humanities',
      description: 'Nzwisiso, rondedzero, tsumo nemadimikira eZIMSEC.',
      className: 'Grade 6 East',
      teacherId: mrMoyo.id,
      isCompulsory: true,
      assignments: [
        {
          title: 'Nzwisiso nePfupiso',
          description: 'Verenga ndima upindure mibvunzo yemutauro.',
          topic: 'Nzwisiso',
          maxScore: 100,
          weight: 25,
          dayOffset: -19,
        },
        {
          title: 'Rondedzero yeTsamba',
          description: 'Nyora tsamba kushamwari uchitsanangura rwendo rwechikoro.',
          topic: 'Rondedzero',
          maxScore: 100,
          weight: 25,
          dayOffset: -12,
        },
        {
          title: 'Tsumo neMadimikira',
          description: 'Pedzisa tsumo dzakakosha uye dudzira madimikira.',
          topic: 'Mutauro',
          maxScore: 100,
          weight: 25,
          dayOffset: -5,
        },
        {
          title: 'Bvunzo dzeKupedza Kotoro',
          description: 'Gadziriro yebvunzo dzeChishona dzekupedza kotoro.',
          topic: 'Gadziriro',
          maxScore: 100,
          weight: 25,
          dayOffset: 9,
        },
      ],
    },
    {
      code: 'F2A-MATH',
      title: 'Form 2 Mathematics',
      subjectName: 'Mathematics',
      department: 'Sciences',
      description: 'ZJC algebra, linear equations, geometry, and statistics.',
      className: 'Form 2A',
      teacherId: mrsNcube.id,
      isCompulsory: true,
      assignments: [
        {
          title: 'Linear Equations & Inequalities',
          description: 'Solve multi-step equations and represent inequalities on number lines.',
          topic: 'Algebra',
          maxScore: 100,
          weight: 20,
          dayOffset: -21,
        },
        {
          title: 'Pythagoras & Angles Exercise',
          description: 'Compute missing sides and angle properties in polygons.',
          topic: 'Geometry',
          maxScore: 100,
          weight: 25,
          dayOffset: -14,
        },
        {
          title: 'Grouped Data & Histograms',
          description: 'Construct frequency tables and calculate mean, median, and mode.',
          topic: 'Statistics',
          maxScore: 100,
          weight: 25,
          dayOffset: -7,
        },
        {
          title: 'Algebraic Factorisation Lab',
          description: 'Factorise quadratic expressions and simplify algebraic fractions.',
          topic: 'Factorisation',
          maxScore: 100,
          weight: 30,
          dayOffset: 7,
        },
      ],
    },
    {
      code: 'F2A-SCI',
      title: 'Form 2 Combined Science',
      subjectName: 'Combined Science',
      department: 'Sciences',
      description: 'ZJC biology, chemistry foundations, and physics measurements.',
      className: 'Form 2A',
      teacherId: mrsNcube.id,
      isCompulsory: true,
      assignments: [
        {
          title: 'Cell Structure & Microscopy',
          description: 'Label plant and animal organelles and calculate magnification.',
          topic: 'Biology',
          maxScore: 100,
          weight: 20,
          dayOffset: -20,
        },
        {
          title: 'Acids, Bases & Indicators',
          description: 'Classify common laboratory reagents using litmus and universal indicator.',
          topic: 'Chemistry',
          maxScore: 100,
          weight: 25,
          dayOffset: -13,
        },
        {
          title: 'Forces, Density & Pressure',
          description: 'Measure mass and volume to determine density of irregular solids.',
          topic: 'Physics',
          maxScore: 100,
          weight: 25,
          dayOffset: -6,
        },
        {
          title: 'Ecosystems & Food Webs Project',
          description: 'Document energy transfer across Zimbabwean savannah trophic levels.',
          topic: 'Ecology',
          maxScore: 100,
          weight: 30,
          dayOffset: 8,
        },
      ],
    },
    {
      code: 'F2A-ENG',
      title: 'Form 2 English Language',
      subjectName: 'English Language',
      department: 'Arts & Humanities',
      description: 'ZJC essay structure, comprehension, and register.',
      className: 'Form 2A',
      teacherId: mrsNcube.id,
      isCompulsory: true,
      assignments: [
        {
          title: 'Narrative Essay Draft',
          description: 'Compose a descriptive narrative essay with strong setting details.',
          topic: 'Composition',
          maxScore: 100,
          weight: 25,
          dayOffset: -19,
        },
        {
          title: 'Summary & Register Practice',
          description: 'Condense passage points within strict word limits.',
          topic: 'Summary',
          maxScore: 100,
          weight: 25,
          dayOffset: -12,
        },
        {
          title: 'Clause Structure & Punctuation',
          description: 'Identify subordinate clauses and correct punctuation errors.',
          topic: 'Grammar',
          maxScore: 100,
          weight: 25,
          dayOffset: -5,
        },
        {
          title: 'Speech & Debate Outline',
          description: 'Draft a persuasive school assembly speech.',
          topic: 'Speech Writing',
          maxScore: 100,
          weight: 25,
          dayOffset: 9,
        },
      ],
    },
    {
      code: 'F4S-PHY',
      title: 'O-Level Physics',
      subjectName: 'Physics',
      department: 'Sciences',
      description: 'ZIMSEC O-Level mechanics, waves, electricity, and thermal physics.',
      className: 'Form 4 Science',
      teacherId: mrChikwanda.id,
      isCompulsory: true,
      assignments: [
        {
          title: 'Kinematics & Velocity-Time Graphs',
          description: 'Derive acceleration and displacement from motion graphs.',
          topic: 'Mechanics',
          maxScore: 100,
          weight: 20,
          dayOffset: -21,
        },
        {
          title: 'Specific Heat Capacity Practical',
          description: 'Analyze calorimetry data and sources of thermal loss.',
          topic: 'Thermal Physics',
          maxScore: 100,
          weight: 25,
          dayOffset: -14,
        },
        {
          title: 'DC Circuits & Ohm Law',
          description: 'Solve series-parallel resistor networks and internal resistance.',
          topic: 'Electricity',
          maxScore: 100,
          weight: 25,
          dayOffset: -7,
        },
        {
          title: 'Electromagnetism & Transformers',
          description: 'Apply turns-ratio equations and Lenz law explanations.',
          topic: 'Electromagnetism',
          maxScore: 100,
          weight: 30,
          dayOffset: 7,
        },
      ],
    },
    {
      code: 'F4S-MATH',
      title: 'O-Level Mathematics',
      subjectName: 'Mathematics',
      department: 'Sciences',
      description: 'ZIMSEC O-Level trigonometry, vectors, matrices, and probability.',
      className: 'Form 4 Science',
      teacherId: mrChikwanda.id,
      isCompulsory: true,
      assignments: [
        {
          title: 'Sine & Cosine Rule Applications',
          description: 'Solve bearing and elevation problems in 2D triangles.',
          topic: 'Trigonometry',
          maxScore: 100,
          weight: 25,
          dayOffset: -20,
        },
        {
          title: '2x2 Matrices & Transformations',
          description: 'Compute determinants, inverses, and matrix reflections.',
          topic: 'Matrices',
          maxScore: 100,
          weight: 25,
          dayOffset: -13,
        },
        {
          title: 'Vectors & Geometric Proofs',
          description: 'Prove collinearity and midpoint ratios using vector notation.',
          topic: 'Vectors',
          maxScore: 100,
          weight: 25,
          dayOffset: -6,
        },
        {
          title: 'O-Level Paper 2 Mock Set',
          description: 'Complete structured ZIMSEC Paper 2 revision questions.',
          topic: 'Revision',
          maxScore: 100,
          weight: 25,
          dayOffset: 8,
        },
      ],
    },
    {
      code: 'F4S-CS',
      title: 'O-Level Computer Science',
      subjectName: 'Computer Science',
      department: 'Sciences',
      description: 'ZIMSEC O-Level algorithms, logic gates, SQL, and systems architecture.',
      className: 'Form 4 Science',
      teacherId: mrChikwanda.id,
      isCompulsory: false,
      assignments: [
        {
          title: 'Logic Gates & Truth Tables',
          description: 'Simplify Boolean expressions and draw combinational circuits.',
          topic: 'Digital Logic',
          maxScore: 100,
          weight: 25,
          dayOffset: -19,
        },
        {
          title: 'Pseudocode & Trace Tables',
          description: 'Trace bubble sort and linear search pseudocode routines.',
          topic: 'Algorithms',
          maxScore: 100,
          weight: 25,
          dayOffset: -12,
        },
        {
          title: 'Relational Tables & SQL Queries',
          description: 'Write normalized schemas and parameterized SELECT queries.',
          topic: 'Databases',
          maxScore: 100,
          weight: 25,
          dayOffset: -5,
        },
        {
          title: 'Systems Security Case Study',
          description: 'Evaluate backup policies, encryption, and authentication controls.',
          topic: 'Cybersecurity',
          maxScore: 100,
          weight: 25,
          dayOffset: 9,
        },
      ],
    },
    {
      code: 'U6C-ACC',
      title: 'A-Level Accounting',
      subjectName: 'Accounting',
      department: 'Commercials',
      description: 'ZIMSEC A-Level company accounts, cash flows, and costing.',
      className: 'Upper 6 Commercials',
      teacherId: msDube.id,
      isCompulsory: true,
      assignments: [
        {
          title: 'Published Financial Statements',
          description: 'Prepare IAS 1 statement of profit or loss and financial position.',
          topic: 'Financial Reporting',
          maxScore: 100,
          weight: 25,
          dayOffset: -21,
        },
        {
          title: 'IAS 7 Cash Flow Statement',
          description: 'Reconcile operating profit to net cash from operating activities.',
          topic: 'Cash Flows',
          maxScore: 100,
          weight: 25,
          dayOffset: -14,
        },
        {
          title: 'Standard Costing & Variances',
          description: 'Calculate material, labour, and overhead variances.',
          topic: 'Cost Accounting',
          maxScore: 100,
          weight: 25,
          dayOffset: -7,
        },
        {
          title: 'Investment Appraisal Case',
          description: 'Evaluate NPV, IRR, and payback period for capital projects.',
          topic: 'Management Accounting',
          maxScore: 100,
          weight: 25,
          dayOffset: 7,
        },
      ],
    },
    {
      code: 'U6C-ECON',
      title: 'A-Level Economics',
      subjectName: 'Economics',
      department: 'Commercials',
      description: 'ZIMSEC A-Level market structures, monetary policy, and trade.',
      className: 'Upper 6 Commercials',
      teacherId: msDube.id,
      isCompulsory: true,
      assignments: [
        {
          title: 'Oligopoly & Game Theory Essay',
          description: 'Evaluate kinked demand curves and price rigidity in oligopolies.',
          topic: 'Microeconomics',
          maxScore: 100,
          weight: 25,
          dayOffset: -20,
        },
        {
          title: 'Monetary Policy & Inflation',
          description: 'Analyze central bank interest rate transmission and currency stability.',
          topic: 'Macroeconomics',
          maxScore: 100,
          weight: 25,
          dayOffset: -13,
        },
        {
          title: 'Comparative Advantage & Tariffs',
          description: 'Illustrate terms of trade gains and welfare effects of import tariffs.',
          topic: 'International Trade',
          maxScore: 100,
          weight: 25,
          dayOffset: -6,
        },
        {
          title: 'Fiscal Policy Data Response',
          description: 'Interpret GDP, budget deficit, and employment multiplier indicators.',
          topic: 'Development Economics',
          maxScore: 100,
          weight: 25,
          dayOffset: 8,
        },
      ],
    },
    {
      code: 'U6C-BUS',
      title: 'A-Level Business Studies',
      subjectName: 'Business Studies',
      department: 'Commercials',
      description: 'ZIMSEC A-Level strategic management, operations, and HRM.',
      className: 'Upper 6 Commercials',
      teacherId: msDube.id,
      isCompulsory: false,
      assignments: [
        {
          title: 'Ansoff Matrix & Growth Strategy',
          description: 'Assess market penetration versus diversification risks.',
          topic: 'Strategic Management',
          maxScore: 100,
          weight: 25,
          dayOffset: -19,
        },
        {
          title: 'Lean Production & Kaizen',
          description: 'Evaluate JIT inventory and total quality management benefits.',
          topic: 'Operations',
          maxScore: 100,
          weight: 25,
          dayOffset: -12,
        },
        {
          title: 'Motivation & Workforce Planning',
          description: 'Compare Herzberg and Maslow frameworks in local enterprises.',
          topic: 'Human Resources',
          maxScore: 100,
          weight: 25,
          dayOffset: -5,
        },
        {
          title: 'Strategic Contingency Plan',
          description: 'Draft a crisis continuity plan for a regional manufacturing firm.',
          topic: 'Business Strategy',
          maxScore: 100,
          weight: 25,
          dayOffset: 9,
        },
      ],
    },
  ];

  const attendanceDates = getRecentWeekdays(todayUtc, 15);
  const coursesByCode = new Map<string, { id: string; code: string }>();

  let enrollmentCount = 0;
  let assignmentCount = 0;
  let submissionCount = 0;
  let attendanceCount = 0;

  for (let cIdx = 0; cIdx < courseSpecs.length; cIdx++) {
    const spec = courseSpecs[cIdx];
    const schoolClass = classesByName.get(spec.className)!;

    const course = await db.course.upsert({
      where: { termId_code: { termId: term.id, code: spec.code } },
      update: {
        title: spec.title,
        subjectName: spec.subjectName,
        department: spec.department,
        description: spec.description,
        teacherId: spec.teacherId,
        schoolClassId: schoolClass.id,
        isCompulsory: spec.isCompulsory,
      },
      create: {
        code: spec.code,
        title: spec.title,
        subjectName: spec.subjectName,
        department: spec.department,
        description: spec.description,
        termId: term.id,
        teacherId: spec.teacherId,
        schoolClassId: schoolClass.id,
        isCompulsory: spec.isCompulsory,
      },
    });
    coursesByCode.set(spec.code, { id: course.id, code: course.code });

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

  // 4 Rooms
  const roomSpecs = [
    { code: 'PRI-101', name: 'Primary Room 101', building: 'Primary Block', capacity: 40 },
    { code: 'SCI-LAB1', name: 'Science Laboratory 1', building: 'Science Wing', capacity: 35 },
    { code: 'BLK-B2', name: 'Secondary Classroom B2', building: 'Main Block B', capacity: 40 },
    { code: 'COM-201', name: 'Commercials Seminar 201', building: 'Senior Block', capacity: 35 },
  ];

  const roomsByCode = new Map<string, { id: string; code: string }>();
  for (const r of roomSpecs) {
    const room = await db.room.upsert({
      where: { code: r.code },
      update: { name: r.name, building: r.building, capacity: r.capacity, isActive: true },
      create: { code: r.code, name: r.name, building: r.building, capacity: r.capacity, isActive: true },
    });
    roomsByCode.set(r.code, { id: room.id, code: room.code });
  }

  // Conflict-free weekly ScheduleSlots across all 12 Class Subjects
  const slotSpecs: Array<{
    id: string;
    courseCode: string;
    roomCode: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
  }> = [
    { id: 'seed-slot-01', courseCode: 'G6E-MATH', roomCode: 'PRI-101', dayOfWeek: 1, startTime: '08:00', endTime: '09:00' },
    { id: 'seed-slot-02', courseCode: 'G6E-MATH', roomCode: 'PRI-101', dayOfWeek: 3, startTime: '08:00', endTime: '09:00' },
    { id: 'seed-slot-03', courseCode: 'G6E-ENG', roomCode: 'PRI-101', dayOfWeek: 1, startTime: '09:00', endTime: '10:00' },
    { id: 'seed-slot-04', courseCode: 'G6E-ENG', roomCode: 'PRI-101', dayOfWeek: 4, startTime: '08:00', endTime: '09:00' },
    { id: 'seed-slot-05', courseCode: 'G6E-SHONA', roomCode: 'PRI-101', dayOfWeek: 2, startTime: '08:00', endTime: '09:00' },
    { id: 'seed-slot-06', courseCode: 'G6E-SHONA', roomCode: 'PRI-101', dayOfWeek: 5, startTime: '08:00', endTime: '09:00' },

    { id: 'seed-slot-07', courseCode: 'F2A-MATH', roomCode: 'BLK-B2', dayOfWeek: 1, startTime: '08:00', endTime: '09:00' },
    { id: 'seed-slot-08', courseCode: 'F2A-MATH', roomCode: 'BLK-B2', dayOfWeek: 3, startTime: '09:00', endTime: '10:00' },
    { id: 'seed-slot-09', courseCode: 'F2A-SCI', roomCode: 'SCI-LAB1', dayOfWeek: 2, startTime: '09:00', endTime: '10:00' },
    { id: 'seed-slot-10', courseCode: 'F2A-SCI', roomCode: 'SCI-LAB1', dayOfWeek: 4, startTime: '09:00', endTime: '10:00' },
    { id: 'seed-slot-11', courseCode: 'F2A-ENG', roomCode: 'BLK-B2', dayOfWeek: 1, startTime: '10:00', endTime: '11:00' },
    { id: 'seed-slot-12', courseCode: 'F2A-ENG', roomCode: 'BLK-B2', dayOfWeek: 5, startTime: '09:00', endTime: '10:00' },

    { id: 'seed-slot-13', courseCode: 'F4S-PHY', roomCode: 'SCI-LAB1', dayOfWeek: 1, startTime: '08:00', endTime: '09:00' },
    { id: 'seed-slot-14', courseCode: 'F4S-PHY', roomCode: 'SCI-LAB1', dayOfWeek: 3, startTime: '10:00', endTime: '11:00' },
    { id: 'seed-slot-15', courseCode: 'F4S-MATH', roomCode: 'BLK-B2', dayOfWeek: 2, startTime: '08:00', endTime: '09:00' },
    { id: 'seed-slot-16', courseCode: 'F4S-MATH', roomCode: 'BLK-B2', dayOfWeek: 4, startTime: '10:00', endTime: '11:00' },
    { id: 'seed-slot-17', courseCode: 'F4S-CS', roomCode: 'BLK-B2', dayOfWeek: 3, startTime: '11:00', endTime: '12:00' },
    { id: 'seed-slot-18', courseCode: 'F4S-CS', roomCode: 'BLK-B2', dayOfWeek: 5, startTime: '10:00', endTime: '11:00' },

    { id: 'seed-slot-19', courseCode: 'U6C-ACC', roomCode: 'COM-201', dayOfWeek: 1, startTime: '08:00', endTime: '09:00' },
    { id: 'seed-slot-20', courseCode: 'U6C-ACC', roomCode: 'COM-201', dayOfWeek: 3, startTime: '08:00', endTime: '09:00' },
    { id: 'seed-slot-21', courseCode: 'U6C-ECON', roomCode: 'COM-201', dayOfWeek: 2, startTime: '08:00', endTime: '09:00' },
    { id: 'seed-slot-22', courseCode: 'U6C-ECON', roomCode: 'COM-201', dayOfWeek: 4, startTime: '08:00', endTime: '09:00' },
    { id: 'seed-slot-23', courseCode: 'U6C-BUS', roomCode: 'COM-201', dayOfWeek: 3, startTime: '09:00', endTime: '10:00' },
    { id: 'seed-slot-24', courseCode: 'U6C-BUS', roomCode: 'COM-201', dayOfWeek: 5, startTime: '08:00', endTime: '09:00' },
  ];

  for (const s of slotSpecs) {
    const course = coursesByCode.get(s.courseCode)!;
    const room = roomsByCode.get(s.roomCode)!;
    await db.scheduleSlot.upsert({
      where: { id: s.id },
      update: {
        courseId: course.id,
        roomId: room.id,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
      },
      create: {
        id: s.id,
        courseId: course.id,
        roomId: room.id,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
      },
    });
  }

  // 3 Announcements
  const announcementSpecs = [
    {
      id: 'seed-ann-1',
      title: 'Term 3 2026 ZIMSEC & Internal Examination Timetable',
      body: 'Term 3 internal assessments and ZIMSEC Grade 7, O-Level, and A-Level practical sessions commence soon. Scholars must confirm subject combinations and clear outstanding term levies.',
      audience: 'ALL',
      targetDivision: null,
      targetClassId: null,
      priority: 'IMPORTANT',
      isPinned: true,
      expiresAt: utcDayOffset(todayUtc, 30),
    },
    {
      id: 'seed-ann-2',
      title: 'Term 3 Continuous Assessment Marks & Report Remarks Deadline',
      body: 'Class teachers and subject teachers should finalize all continuous assessment marks and enter Term 3 report card remarks before end-of-term closeout.',
      audience: 'TEACHERS',
      targetDivision: null,
      targetClassId: null,
      priority: 'NORMAL',
      isPinned: false,
      expiresAt: utcDayOffset(todayUtc, 21),
    },
    {
      id: 'seed-ann-3',
      title: 'Secondary Division Boarding & Evening Prep Schedule',
      body: 'Form 1 to Upper 6 scholars in Nyanga House and Matopos House observe evening study prep from 18:30 to 20:30 Monday to Friday.',
      audience: 'DIVISION',
      targetDivision: 'SECONDARY',
      targetClassId: null,
      priority: 'NORMAL',
      isPinned: false,
      expiresAt: utcDayOffset(todayUtc, 28),
    },
  ];

  for (const a of announcementSpecs) {
    await db.announcement.upsert({
      where: { id: a.id },
      update: {
        title: a.title,
        body: a.body,
        audience: a.audience,
        targetDivision: a.targetDivision,
        targetClassId: a.targetClassId,
        priority: a.priority,
        isPinned: a.isPinned,
        expiresAt: a.expiresAt,
        publishedById: admin.id,
      },
      create: {
        id: a.id,
        title: a.title,
        body: a.body,
        audience: a.audience,
        targetDivision: a.targetDivision,
        targetClassId: a.targetClassId,
        priority: a.priority,
        isPinned: a.isPinned,
        expiresAt: a.expiresAt,
        publishedById: admin.id,
      },
    });
  }

  // 3 PENDING ApprovalRequests (STREAM_TRANSFER, SUBJECT_CHANGE, TEACHER_LEAVE)
  const student11 = studentsByEmail.get('student11@edupulse.local')!;
  const student16 = studentsByEmail.get('student16@edupulse.local')!;
  const form4Arts = classesByName.get('Form 4 Arts')!;
  const u6cBus = coursesByCode.get('U6C-BUS')!;

  const approvalSpecs = [
    {
      id: 'seed-req-1',
      type: 'STREAM_TRANSFER',
      status: 'PENDING',
      requesterId: student11.id,
      courseId: null,
      subjectAction: null,
      targetClassId: form4Arts.id,
      leaveStartDate: null,
      leaveEndDate: null,
      substituteTeacherId: null,
      reason: 'Requesting transfer from Form 4 Science to Form 4 Arts for Humanities focus.',
    },
    {
      id: 'seed-req-2',
      type: 'SUBJECT_CHANGE',
      status: 'PENDING',
      requesterId: student16.id,
      courseId: u6cBus.id,
      subjectAction: 'ADD',
      targetClassId: null,
      leaveStartDate: null,
      leaveEndDate: null,
      substituteTeacherId: null,
      reason: 'Adding A-Level Business Studies to complete 3-subject commercial combination.',
    },
    {
      id: 'seed-req-3',
      type: 'TEACHER_LEAVE',
      status: 'PENDING',
      requesterId: mrMoyo.id,
      courseId: null,
      subjectAction: null,
      targetClassId: null,
      leaveStartDate: utcDateIso(todayUtc, 5),
      leaveEndDate: utcDateIso(todayUtc, 7),
      substituteTeacherId: null,
      reason: 'Attending ZIMSEC Primary Mathematics moderation workshop in Harare.',
    },
  ];

  for (const reqSpec of approvalSpecs) {
    await db.approvalRequest.upsert({
      where: { id: reqSpec.id },
      update: {
        type: reqSpec.type,
        status: reqSpec.status,
        requesterId: reqSpec.requesterId,
        courseId: reqSpec.courseId,
        subjectAction: reqSpec.subjectAction,
        targetClassId: reqSpec.targetClassId,
        leaveStartDate: reqSpec.leaveStartDate,
        leaveEndDate: reqSpec.leaveEndDate,
        substituteTeacherId: reqSpec.substituteTeacherId,
        reason: reqSpec.reason,
        decisionNote: null,
        reviewedById: null,
        reviewedAt: null,
      },
      create: reqSpec,
    });
  }

  // Dual-currency FeeTemplates (USD & ZWG)
  const feeTemplateSpecs = [
    {
      title: 'Term 3 Primary Tuition (USD)',
      feeCategory: 'TUITION',
      currency: 'USD',
      amountCents: 35000,
      dueDate: utcDayOffset(todayUtc, 14),
      division: 'PRIMARY',
      gradeLevel: null,
      scholarType: 'ALL',
    },
    {
      title: 'Term 3 Secondary Tuition (USD)',
      feeCategory: 'TUITION',
      currency: 'USD',
      amountCents: 48000,
      dueDate: utcDayOffset(todayUtc, 14),
      division: 'SECONDARY',
      gradeLevel: null,
      scholarType: 'ALL',
    },
    {
      title: 'Term 3 Boarding Levy (USD)',
      feeCategory: 'BOARDING',
      currency: 'USD',
      amountCents: 30000,
      dueDate: utcDayOffset(todayUtc, -7),
      division: null,
      gradeLevel: null,
      scholarType: 'BOARDING',
    },
    {
      title: 'Term 3 Development Levy (ZWG)',
      feeCategory: 'DEVELOPMENT_LEVY',
      currency: 'ZWG',
      amountCents: 185000,
      dueDate: utcDayOffset(todayUtc, 10),
      division: null,
      gradeLevel: null,
      scholarType: 'ALL',
    },
  ];

  const templatesByTitle = new Map<
    string,
    {
      id: string;
      title: string;
      feeCategory: string;
      currency: string;
      amountCents: number;
      dueDate: Date;
      division: string | null;
      gradeLevel: string | null;
      scholarType: string;
    }
  >();

  for (const ft of feeTemplateSpecs) {
    const saved = await db.feeTemplate.upsert({
      where: {
        termId_title_currency: {
          termId: term.id,
          title: ft.title,
          currency: ft.currency,
        },
      },
      update: {
        feeCategory: ft.feeCategory,
        amountCents: ft.amountCents,
        dueDate: ft.dueDate,
        division: ft.division,
        gradeLevel: ft.gradeLevel,
        scholarType: ft.scholarType,
      },
      create: {
        termId: term.id,
        title: ft.title,
        feeCategory: ft.feeCategory,
        currency: ft.currency,
        amountCents: ft.amountCents,
        dueDate: ft.dueDate,
        division: ft.division,
        gradeLevel: ft.gradeLevel,
        scholarType: ft.scholarType,
      },
    });
    templatesByTitle.set(ft.title, saved);
  }

  // Generate StudentInvoices + deterministic InvoicePayments demonstrating PAID, PARTIAL, UNPAID, OVERDUE
  let invoiceSeq = 1;
  let invoiceCount = 0;
  let paymentSeq = 1;

  const studentList = Array.from(studentsByEmail.entries());
  for (let sIdx = 0; sIdx < studentList.length; sIdx++) {
    const [email, { id: studentId, profile }] = studentList[sIdx];
    const studentDivision = profile.gradeLevel.startsWith('GRADE_') ? 'PRIMARY' : 'SECONDARY';
    const studentNum = sIdx + 1;

    for (const template of templatesByTitle.values()) {
      if (template.division && template.division !== studentDivision) continue;
      if (template.gradeLevel && template.gradeLevel !== profile.gradeLevel) continue;
      if (template.scholarType !== 'ALL' && template.scholarType !== profile.scholarType) continue;

      const invoiceNumber = `INV-2026-${String(invoiceSeq).padStart(4, '0')}`;
      invoiceSeq++;

      // Determine seeded payment amount to cover PAID, PARTIAL, UNPAID, OVERDUE
      let payAmount = 0;
      let payMethod: 'CASH' | 'ECOCASH' | 'BANK_TRANSFER' | 'ZIPIT' = 'ECOCASH';

      if (template.currency === 'USD' && template.feeCategory === 'TUITION') {
        if ([1, 5, 8, 9, 13, 14].includes(studentNum)) {
          payAmount = template.amountCents;
          payMethod = studentNum % 2 === 0 ? 'BANK_TRANSFER' : 'ECOCASH';
        } else if ([2, 6, 10, 15].includes(studentNum)) {
          payAmount = Math.round(template.amountCents / 2);
          payMethod = 'CASH';
        }
      } else if (template.currency === 'USD' && template.feeCategory === 'BOARDING') {
        if ([4, 8, 14].includes(studentNum)) {
          payAmount = template.amountCents;
          payMethod = 'BANK_TRANSFER';
        } else if (studentNum === 6) {
          payAmount = 15000;
          payMethod = 'ECOCASH';
        }
        // studentNum 2, 10, 12, 16 stay 0 paid -> OVERDUE (dueDate is -7 days)
      } else if (template.currency === 'ZWG') {
        if ([1, 2, 5, 9, 13].includes(studentNum)) {
          payAmount = template.amountCents;
          payMethod = 'ZIPIT';
        } else if ([4, 10, 14].includes(studentNum)) {
          payAmount = 90000;
          payMethod = 'ECOCASH';
        }
      }

      const isOverdue = template.dueDate.getTime() < now.getTime();
      const status =
        payAmount >= template.amountCents
          ? 'PAID'
          : isOverdue
            ? 'OVERDUE'
            : payAmount > 0
              ? 'PARTIAL'
              : 'UNPAID';

      const invoice = await db.studentInvoice.upsert({
        where: {
          studentId_feeTemplateId: { studentId, feeTemplateId: template.id },
        },
        update: {
          invoiceNumber,
          termId: term.id,
          title: template.title,
          feeCategory: template.feeCategory,
          currency: template.currency,
          amountCents: template.amountCents,
          dueDate: template.dueDate,
          status,
        },
        create: {
          invoiceNumber,
          studentId,
          termId: term.id,
          feeTemplateId: template.id,
          title: template.title,
          feeCategory: template.feeCategory,
          currency: template.currency,
          amountCents: template.amountCents,
          dueDate: template.dueDate,
          status,
        },
      });
      invoiceCount++;

      if (payAmount > 0) {
        const paymentId = `seed-pay-${String(paymentSeq).padStart(3, '0')}`;
        paymentSeq++;
        await db.invoicePayment.upsert({
          where: { id: paymentId },
          update: {
            invoiceId: invoice.id,
            currency: invoice.currency,
            amountCents: payAmount,
            method: payMethod,
            reference: `REF-2026-${email.split('@')[0].toUpperCase()}-${paymentId.slice(-3)}`,
            paidAt: utcDayOffset(todayUtc, -2, 10, 0),
            recordedById: admin.id,
            note: 'Seeded Term 3 payment receipt',
          },
          create: {
            id: paymentId,
            invoiceId: invoice.id,
            currency: invoice.currency,
            amountCents: payAmount,
            method: payMethod,
            reference: `REF-2026-${email.split('@')[0].toUpperCase()}-${paymentId.slice(-3)}`,
            paidAt: utcDayOffset(todayUtc, -2, 10, 0),
            recordedById: admin.id,
            note: 'Seeded Term 3 payment receipt',
          },
        });
      }
    }
  }

  // Sample TermReportRemarks
  const student1 = studentsByEmail.get('student1@edupulse.local')!;
  const student2 = studentsByEmail.get('student2@edupulse.local')!;
  const student9 = studentsByEmail.get('student9@edupulse.local')!;

  const remarkSpecs = [
    {
      studentId: student1.id,
      classTeacherRemark: 'Outstanding academic consistency and leadership in Grade 6 East.',
      headRemark: 'Commendable effort; well prepared for Grade 7 transition.',
      updatedById: admin.id,
    },
    {
      studentId: student2.id,
      classTeacherRemark: 'Needs closer afternoon prep supervision to recover missing classwork.',
      headRemark: 'Guardian engagement scheduled to support Term 3 recovery.',
      updatedById: admin.id,
    },
    {
      studentId: student9.id,
      classTeacherRemark: 'Strong O-Level Sciences foundation with disciplined laboratory habits.',
      headRemark: null,
      updatedById: mrChikwanda.id,
    },
  ];

  for (const r of remarkSpecs) {
    await db.termReportRemark.upsert({
      where: { studentId_termId: { studentId: r.studentId, termId: term.id } },
      update: {
        classTeacherRemark: r.classTeacherRemark,
        headRemark: r.headRemark,
        updatedById: r.updatedById,
      },
      create: {
        studentId: r.studentId,
        termId: term.id,
        classTeacherRemark: r.classTeacherRemark,
        headRemark: r.headRemark,
        updatedById: r.updatedById,
      },
    });
  }

  return {
    termId: term.id,
    adminCount: 1,
    teacherCount: teacherSpecs.length,
    studentCount: profiles.length,
    classCount: classSpecs.length,
    courseCount: courseSpecs.length,
    enrollmentCount,
    assignmentCount,
    submissionCount,
    attendanceCount,
    roomCount: roomSpecs.length,
    scheduleSlotCount: slotSpecs.length,
    announcementCount: announcementSpecs.length,
    approvalRequestCount: approvalSpecs.length,
    feeTemplateCount: feeTemplateSpecs.length,
    invoiceCount,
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
