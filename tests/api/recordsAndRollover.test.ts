import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import { parseCsvText } from '@/lib/admin/csv';
import { Role, SESSION_COOKIE_NAME, signSessionToken } from '@/lib/auth/session';
import {
  buildOperationalCsvExport,
  buildTermReportCard,
} from '@/lib/admin/transcripts';
import { requireClassTeacher } from '@/lib/teacher/guards';
import { GET as adminReportCardGET } from '@/app/api/admin/records/report-card/[studentId]/route';
import { PATCH as adminRemarkPATCH } from '@/app/api/admin/records/report-card/[studentId]/remark/route';
import { GET as adminExportGET } from '@/app/api/admin/records/export/route';
import { POST as rolloverPOST } from '@/app/api/admin/terms/rollover/route';
import { GET as studentReportCardGET } from '@/app/api/student/report-card/route';
import {
  GET as teacherClassReportCardsGET,
  PATCH as teacherClassReportCardsPATCH,
} from '@/app/api/teacher/classes/[classId]/report-cards/route';

async function authCookie(email: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: user.id, role: user.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('ZIMSEC Termly Report Cards, CSV Exports & Smart Term Rollover API', () => {
  let testStartTime: Date;
  const createdUserIds: string[] = [];
  const createdTermIds: string[] = [];
  const createdClassIds: string[] = [];
  const createdCourseIds: string[] = [];
  const createdAssignmentIds: string[] = [];
  const createdInvoiceIds: string[] = [];
  const restoredStudentProfiles: Array<{
    userId: string;
    gradeLevel: string;
    academicStatus: string;
  }> = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
  });

  afterAll(async () => {
    // Restore active term to Term 3 2026
    await prisma.term.updateMany({
      where: { NOT: { academicYear: 2026, termNumber: 3 } },
      data: { isActive: false },
    });
    await prisma.term.updateMany({
      where: { academicYear: 2026, termNumber: 3 },
      data: { isActive: true },
    });

    // Restore any modified student profiles
    for (const snap of restoredStudentProfiles) {
      await prisma.studentProfile.updateMany({
        where: { userId: snap.userId },
        data: {
          gradeLevel: snap.gradeLevel,
          academicStatus: snap.academicStatus,
        },
      });
    }

    if (createdInvoiceIds.length > 0) {
      await prisma.invoicePayment.deleteMany({
        where: { invoiceId: { in: createdInvoiceIds } },
      });
      await prisma.studentInvoice.deleteMany({
        where: { id: { in: createdInvoiceIds } },
      });
    }

    if (createdAssignmentIds.length > 0) {
      await prisma.submission.deleteMany({
        where: { assignmentId: { in: createdAssignmentIds } },
      });
      await prisma.assignment.deleteMany({
        where: { id: { in: createdAssignmentIds } },
      });
    }

    if (createdTermIds.length > 0) {
      const termCourses = await prisma.course.findMany({
        where: { termId: { in: createdTermIds } },
        select: { id: true },
      });
      const termCourseIds = termCourses.map((c) => c.id);
      if (termCourseIds.length > 0) {
        await prisma.attendanceRecord.deleteMany({
          where: { courseId: { in: termCourseIds } },
        });
        await prisma.submission.deleteMany({
          where: { assignment: { courseId: { in: termCourseIds } } },
        });
        await prisma.assignment.deleteMany({
          where: { courseId: { in: termCourseIds } },
        });
        await prisma.scheduleSlot.deleteMany({
          where: { courseId: { in: termCourseIds } },
        });
        await prisma.enrollment.deleteMany({
          where: { courseId: { in: termCourseIds } },
        });
        await prisma.course.deleteMany({
          where: { id: { in: termCourseIds } },
        });
      }
      await prisma.termReportRemark.deleteMany({
        where: { termId: { in: createdTermIds } },
      });
      await prisma.classPlacement.deleteMany({
        where: { termId: { in: createdTermIds } },
      });
      await prisma.schoolClass.deleteMany({
        where: { termId: { in: createdTermIds } },
      });
      await prisma.term.deleteMany({
        where: { id: { in: createdTermIds } },
      });
    }

    if (createdCourseIds.length > 0) {
      await prisma.attendanceRecord.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.submission.deleteMany({
        where: { assignment: { courseId: { in: createdCourseIds } } },
      });
      await prisma.assignment.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.scheduleSlot.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.enrollment.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.course.deleteMany({
        where: { id: { in: createdCourseIds } },
      });
    }

    if (createdClassIds.length > 0) {
      await prisma.classPlacement.deleteMany({
        where: { schoolClassId: { in: createdClassIds } },
      });
      await prisma.schoolClass.deleteMany({
        where: { id: { in: createdClassIds } },
      });
    }

    if (createdUserIds.length > 0) {
      await prisma.termReportRemark.deleteMany({
        where: {
          OR: [
            { studentId: { in: createdUserIds } },
            { updatedById: { in: createdUserIds } },
          ],
        },
      });
      await prisma.attendanceRecord.deleteMany({
        where: { studentId: { in: createdUserIds } },
      });
      await prisma.submission.deleteMany({
        where: { studentId: { in: createdUserIds } },
      });
      await prisma.enrollment.deleteMany({
        where: { studentId: { in: createdUserIds } },
      });
      await prisma.classPlacement.deleteMany({
        where: { studentId: { in: createdUserIds } },
      });
      await prisma.studentProfile.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
    }

    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });

    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }

    // Re-seed remarks that might have been updated in tests
    await seedDatabase(prisma);
  });

  describe('buildTermReportCard & ZIMSEC Grading & Competition Ranking', () => {
    it('computes Primary Units (Grade 6), O-Level Grades (Form 4), and A-Level Points (Upper 6) with zero raw coursework leakage', async () => {
      const student1 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student1@edupulse.local' },
      });
      const student9 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student9@edupulse.local' },
      });
      const student13 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student13@edupulse.local' },
      });

      // Primary Grade 6 East: student1 (~95% -> Unit 1)
      const primaryCard = await buildTermReportCard(student1.id);
      expect(primaryCard.student.gradeLevel).toBe('GRADE_6');
      expect(primaryCard.student.division).toBe('PRIMARY');
      expect(primaryCard.schoolClass?.name).toBe('Grade 6 East');
      expect(primaryCard.subjects.length).toBe(3);
      expect(primaryCard.summary.overallZimsecGrade.scale).toBe('PRIMARY_UNITS');
      expect(primaryCard.summary.overallZimsecGrade.symbol).toBe('1');
      expect(primaryCard.summary.totalAlevelPoints).toBeNull();
      expect(primaryCard.summary.position).toBe(1);
      expect(primaryCard.summary.classSize).toBe(4);
      expect(primaryCard.remarks.classTeacherRemark).toContain('Grade 6 East');
      expect(primaryCard.remarks.headRemark).toContain('Grade 7');

      // Ensure zero raw submission content, assignment feedback, or passwordHash
      const primaryJson = JSON.stringify(primaryCard);
      expect(primaryJson).not.toContain('verified workings');
      expect(primaryJson).not.toContain('Excellent accuracy and clear presentation');
      expect(primaryJson).not.toContain('passwordHash');

      // O-Level Form 4 Science: student9 (~86% -> Grade A)
      const olevelCard = await buildTermReportCard(student9.id);
      expect(olevelCard.student.gradeLevel).toBe('FORM_4');
      expect(olevelCard.summary.overallZimsecGrade.scale).toBe('ZJC_OLEVEL');
      expect(olevelCard.summary.overallZimsecGrade.symbol).toBe('A');
      expect(olevelCard.summary.totalAlevelPoints).toBeNull();

      // A-Level Upper 6 Commercials: student13 (~89% -> Grade A, 5 pts per subject -> 15 pts total)
      const alevelCard = await buildTermReportCard(student13.id);
      expect(alevelCard.student.gradeLevel).toBe('FORM_6');
      expect(alevelCard.summary.overallZimsecGrade.scale).toBe('ALEVEL');
      expect(alevelCard.summary.overallZimsecGrade.symbol).toBe('A');
      expect(alevelCard.summary.overallZimsecGrade.points).toBe(5);
      expect(alevelCard.summary.totalAlevelPoints).toBe(15);
    });

    it('applies standard competition ranking (1, 1, 3) on exact 1-decimal ties and excludes null-average pupils from classSize', async () => {
      const passwordHash = await bcrypt.hash('DemoPass123!', 10);
      const admin = await prisma.user.findUniqueOrThrow({
        where: { email: 'admin@edupulse.local' },
      });
      const teacher = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.moyo@edupulse.local' },
      });

      const isolatedTerm = await prisma.term.create({
        data: {
          name: 'Rank Test Term 2025',
          academicYear: 2025,
          termNumber: 1,
          startDate: new Date('2025-01-10T00:00:00.000Z'),
          endDate: new Date('2025-04-01T23:59:59.000Z'),
          isActive: false,
        },
      });
      createdTermIds.push(isolatedTerm.id);

      const rankClass = await prisma.schoolClass.create({
        data: {
          name: 'Form 3 TieClass',
          level: 'FORM_3',
          division: 'SECONDARY',
          stream: 'TieClass',
          termId: isolatedTerm.id,
          classTeacherId: teacher.id,
          capacity: 35,
        },
      });
      createdClassIds.push(rankClass.id);

      const subject = await prisma.course.create({
        data: {
          code: 'F3T-MATH',
          title: 'Mathematics',
          subjectName: 'Mathematics',
          department: 'Sciences',
          description: 'Ranking test subject',
          termId: isolatedTerm.id,
          teacherId: teacher.id,
          schoolClassId: rankClass.id,
          isCompulsory: true,
        },
      });
      createdCourseIds.push(subject.id);

      const assignment = await prisma.assignment.create({
        data: {
          courseId: subject.id,
          title: 'Term Test 1',
          description: 'Test',
          topic: 'Algebra',
          maxScore: 100,
          weight: 100,
          dueDate: new Date('2025-02-01T23:59:59.000Z'),
          createdById: teacher.id,
        },
      });
      createdAssignmentIds.push(assignment.id);

      const pupilSpecs = [
        { email: 'tie.a@edupulse.local', name: 'Pupil Tie A', num: 'ZIM-2025-001', score: 85 },
        { email: 'tie.b@edupulse.local', name: 'Pupil Tie B', num: 'ZIM-2025-002', score: 85 },
        { email: 'tie.c@edupulse.local', name: 'Pupil Third', num: 'ZIM-2025-003', score: 70 },
        { email: 'tie.null@edupulse.local', name: 'Pupil Unmarked', num: 'ZIM-2025-004', score: null },
      ];

      const pupils: Array<{ id: string; score: number | null }> = [];
      for (const spec of pupilSpecs) {
        const user = await prisma.user.create({
          data: {
            email: spec.email,
            name: spec.name,
            role: 'STUDENT',
            isActive: true,
            passwordHash,
            studentProfile: {
              create: {
                studentNumber: spec.num,
                gradeLevel: 'FORM_3',
                scholarType: 'DAY',
                academicStatus: 'ACTIVE',
              },
            },
          },
        });
        createdUserIds.push(user.id);
        await prisma.classPlacement.create({
          data: {
            schoolClassId: rankClass.id,
            studentId: user.id,
            termId: isolatedTerm.id,
            status: 'ACTIVE',
          },
        });
        await prisma.enrollment.create({
          data: {
            courseId: subject.id,
            studentId: user.id,
            status: 'ACTIVE',
          },
        });
        if (spec.score !== null) {
          await prisma.submission.create({
            data: {
              assignmentId: assignment.id,
              studentId: user.id,
              content: 'SECRET_SUBMISSION_BODY_DO_NOT_EXPOSE',
              status: 'GRADED',
              score: spec.score,
              feedback: 'SECRET_FEEDBACK_DO_NOT_EXPOSE',
              gradedById: teacher.id,
            },
          });
        }
        pupils.push({ id: user.id, score: spec.score });
      }

      // Pupil Unmarked has no graded submission, wait: dueDate is in the past so MISSING past-due would count as 0!
      // To make Pupil Unmarked have null effectiveAverage, give them an upcoming/ungraded SUBMITTED submission!
      const futureAssignment = await prisma.assignment.create({
        data: {
          courseId: subject.id,
          title: 'Pending Essay',
          description: 'Pending',
          topic: 'Geometry',
          maxScore: 100,
          weight: 50,
          dueDate: new Date('2099-03-01T23:59:59.000Z'),
          createdById: teacher.id,
        },
      });
      createdAssignmentIds.push(futureAssignment.id);

      // Give Pupil Unmarked a SUBMITTED status on assignment (which is past-due, wait: SUBMITTED is not MISSING, so excluded from completedWeight!)
      await prisma.submission.create({
        data: {
          assignmentId: assignment.id,
          studentId: pupils[3].id,
          content: 'Submitted awaiting marking',
          status: 'SUBMITTED',
          score: null,
        },
      });

      const cardA = await buildTermReportCard(pupils[0].id, isolatedTerm.id);
      const cardB = await buildTermReportCard(pupils[1].id, isolatedTerm.id);
      const cardC = await buildTermReportCard(pupils[2].id, isolatedTerm.id);
      const cardNull = await buildTermReportCard(pupils[3].id, isolatedTerm.id);

      expect(cardA.summary.position).toBe(1);
      expect(cardA.summary.classSize).toBe(3);
      expect(cardB.summary.position).toBe(1);
      expect(cardB.summary.classSize).toBe(3);
      expect(cardC.summary.position).toBe(3);
      expect(cardC.summary.classSize).toBe(3);
      expect(cardNull.summary.overallAverage).toBeNull();
      expect(cardNull.summary.position).toBeNull();
      expect(cardNull.summary.classSize).toBe(3);

      // Verify zero leakage of content/feedback
      const serialized = JSON.stringify([cardA, cardC]);
      expect(serialized).not.toContain('SECRET_SUBMISSION_BODY_DO_NOT_EXPOSE');
      expect(serialized).not.toContain('SECRET_FEEDBACK_DO_NOT_EXPOSE');
      expect(admin.id).toBeTruthy();
    });

    it('rejects missing student/term with 404 and non-STUDENT users with 400', async () => {
      const teacher = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.moyo@edupulse.local' },
      });

      await expect(buildTermReportCard('nonexistent-student-id')).rejects.toMatchObject({
        status: 404,
      });
      await expect(buildTermReportCard(teacher.id)).rejects.toMatchObject({
        status: 400,
      });

      const student1 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student1@edupulse.local' },
      });
      await expect(
        buildTermReportCard(student1.id, 'nonexistent-term-id')
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('Admin, Class Teacher & Student Report Card Routes + RBAC', () => {
    it('enforces RBAC on Admin report card & remark endpoints and logs REPORT_REMARK_UPDATED', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const teacherCookie = await authCookie('mr.moyo@edupulse.local');
      const studentCookie = await authCookie('student1@edupulse.local');
      const student4 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student4@edupulse.local' },
      });

      // Unauthenticated -> 401
      const unauthRes = await adminReportCardGET(
        new Request(`http://localhost/api/admin/records/report-card/${student4.id}`),
        { params: Promise.resolve({ studentId: student4.id }) }
      );
      expect(unauthRes.status).toBe(401);

      // Teacher/Student -> 403
      const teacherForbidden = await adminReportCardGET(
        new Request(`http://localhost/api/admin/records/report-card/${student4.id}`, {
          headers: { cookie: teacherCookie },
        }),
        { params: Promise.resolve({ studentId: student4.id }) }
      );
      expect(teacherForbidden.status).toBe(403);

      const studentForbidden = await adminRemarkPATCH(
        new Request(`http://localhost/api/admin/records/report-card/${student4.id}/remark`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', cookie: studentCookie },
          body: JSON.stringify({ headRemark: 'Should fail' }),
        }),
        { params: Promise.resolve({ studentId: student4.id }) }
      );
      expect(studentForbidden.status).toBe(403);

      // Admin PATCH headRemark -> 200 & reflected in GET + AuditLog
      const remarkText = 'Steady progress in Grade 6 East; encourage wider reading.';
      const patchRes = await adminRemarkPATCH(
        new Request(`http://localhost/api/admin/records/report-card/${student4.id}/remark`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', cookie: adminCookie },
          body: JSON.stringify({ headRemark: remarkText }),
        }),
        { params: Promise.resolve({ studentId: student4.id }) }
      );
      expect(patchRes.status).toBe(200);
      const patchBody = await patchRes.json();
      expect(patchBody.remark.headRemark).toBe(remarkText);

      const getRes = await adminReportCardGET(
        new Request(`http://localhost/api/admin/records/report-card/${student4.id}`, {
          headers: { cookie: adminCookie },
        }),
        { params: Promise.resolve({ studentId: student4.id }) }
      );
      expect(getRes.status).toBe(200);
      const getBody = await getRes.json();
      expect(getBody.reportCard.remarks.headRemark).toBe(remarkText);

      const audit = await prisma.auditLog.findFirst({
        where: {
          action: 'REPORT_REMARK_UPDATED',
          entityId: patchBody.remark.id,
          createdAt: { gte: testStartTime },
        },
      });
      expect(audit).not.toBeNull();
    });

    it('enforces requireClassTeacher on /api/teacher/classes/[classId]/report-cards and allows homeroom remarks', async () => {
      const mrMoyo = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.moyo@edupulse.local' },
      });
      const mrsNcubeCookie = await authCookie('mrs.ncube@edupulse.local');
      const mrMoyoCookie = await authCookie('mr.moyo@edupulse.local');
      const studentCookie = await authCookie('student1@edupulse.local');

      const grade6East = await prisma.schoolClass.findFirstOrThrow({
        where: { name: 'Grade 6 East', term: { isActive: true } },
      });
      const student4 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student4@edupulse.local' },
      });
      const student5 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student5@edupulse.local' }, // In Form 2A, NOT Grade 6 East
      });

      // Guard unit check
      await expect(requireClassTeacher(grade6East.id, mrMoyo.id)).resolves.toMatchObject({
        id: grade6East.id,
      });

      // Wrong teacher -> 403
      const wrongTeacherGet = await teacherClassReportCardsGET(
        new Request(`http://localhost/api/teacher/classes/${grade6East.id}/report-cards`, {
          headers: { cookie: mrsNcubeCookie },
        }),
        { params: Promise.resolve({ classId: grade6East.id }) }
      );
      expect(wrongTeacherGet.status).toBe(403);

      // Student -> 403
      const studentGet = await teacherClassReportCardsGET(
        new Request(`http://localhost/api/teacher/classes/${grade6East.id}/report-cards`, {
          headers: { cookie: studentCookie },
        }),
        { params: Promise.resolve({ classId: grade6East.id }) }
      );
      expect(studentGet.status).toBe(403);

      // Assigned Class Teacher GET -> 200, zero raw submission text
      const okGet = await teacherClassReportCardsGET(
        new Request(`http://localhost/api/teacher/classes/${grade6East.id}/report-cards`, {
          headers: { cookie: mrMoyoCookie },
        }),
        { params: Promise.resolve({ classId: grade6East.id }) }
      );
      expect(okGet.status).toBe(200);
      const getBody = await okGet.json();
      expect(getBody.reportCards).toHaveLength(4);
      const rawJson = JSON.stringify(getBody);
      expect(rawJson).not.toContain('verified workings');
      expect(rawJson).not.toContain('passwordHash');

      // Cannot remark a pupil from another class
      const crossClassPatch = await teacherClassReportCardsPATCH(
        new Request(`http://localhost/api/teacher/classes/${grade6East.id}/report-cards`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', cookie: mrMoyoCookie },
          body: JSON.stringify({
            studentId: student5.id,
            classTeacherRemark: 'Not in my class',
          }),
        }),
        { params: Promise.resolve({ classId: grade6East.id }) }
      );
      expect(crossClassPatch.status).toBe(400);

      // Assigned Class Teacher PATCH -> 200 + AuditLog
      const classRemark = 'Polite pupil who participates actively in class discussions.';
      const okPatch = await teacherClassReportCardsPATCH(
        new Request(`http://localhost/api/teacher/classes/${grade6East.id}/report-cards`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', cookie: mrMoyoCookie },
          body: JSON.stringify({
            studentId: student4.id,
            classTeacherRemark: classRemark,
          }),
        }),
        { params: Promise.resolve({ classId: grade6East.id }) }
      );
      expect(okPatch.status).toBe(200);
      const patchBody = await okPatch.json();
      expect(patchBody.remark.classTeacherRemark).toBe(classRemark);
    });

    it('allows STUDENT to view only their own report card on GET /api/student/report-card', async () => {
      const student1Cookie = await authCookie('student1@edupulse.local');
      const teacherCookie = await authCookie('mr.moyo@edupulse.local');

      const forbiddenRes = await studentReportCardGET(
        new Request('http://localhost/api/student/report-card', {
          headers: { cookie: teacherCookie },
        })
      );
      expect(forbiddenRes.status).toBe(403);

      const okRes = await studentReportCardGET(
        new Request('http://localhost/api/student/report-card', {
          headers: { cookie: student1Cookie },
        })
      );
      expect(okRes.status).toBe(200);
      const body = await okRes.json();
      expect(body.reportCard.student.email).toBe('student1@edupulse.local');
      expect(body.reportCard.subjects.length).toBe(3);
      expect(JSON.stringify(body)).not.toContain('verified workings');
    });
  });

  describe('CSV Operational Exports & Formula-Injection Sanitization', () => {
    it('exports formula-safe CSVs for rosters, attendance, at-risk, and dual-currency fees without mixing USD and ZWG', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const studentCookie = await authCookie('student1@edupulse.local');

      // Non-admin -> 403
      const forbidden = await adminExportGET(
        new Request('http://localhost/api/admin/records/export?type=rosters', {
          headers: { cookie: studentCookie },
        })
      );
      expect(forbidden.status).toBe(403);

      // Invalid type -> 400
      const invalidType = await adminExportGET(
        new Request('http://localhost/api/admin/records/export?type=unknown', {
          headers: { cookie: adminCookie },
        })
      );
      expect(invalidType.status).toBe(400);

      // Seed a temporary student with formula-injection payload in name/guardian + invoice
      const passwordHash = await bcrypt.hash('DemoPass123!', 10);
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const formulaStudent = await prisma.user.create({
        data: {
          email: 'formula.pupil@edupulse.local',
          name: '=CMD("calc")',
          role: 'STUDENT',
          isActive: true,
          passwordHash,
          studentProfile: {
            create: {
              studentNumber: 'ZIM-2026-991',
              gradeLevel: 'FORM_1',
              scholarType: 'DAY',
              guardianName: '+SUM(A1:A2)',
              academicStatus: 'ACTIVE',
            },
          },
        },
      });
      createdUserIds.push(formulaStudent.id);

      const formulaInvoice = await prisma.studentInvoice.create({
        data: {
          invoiceNumber: 'INV-2026-9991',
          studentId: formulaStudent.id,
          termId: activeTerm.id,
          title: '@HYPERLINK("evil")',
          feeCategory: 'OTHER',
          currency: 'USD',
          amountCents: 12550,
          dueDate: new Date('2026-11-30T23:59:59.000Z'),
          status: 'UNPAID',
        },
      });
      createdInvoiceIds.push(formulaInvoice.id);

      // Rosters export
      const rostersRes = await adminExportGET(
        new Request('http://localhost/api/admin/records/export?type=rosters', {
          headers: { cookie: adminCookie },
        })
      );
      expect(rostersRes.status).toBe(200);
      expect(rostersRes.headers.get('content-type')).toContain('text/csv');
      expect(rostersRes.headers.get('content-disposition')).toContain('attachment;');
      const rostersCsv = await rostersRes.text();
      expect(rostersCsv).toContain("'=CMD");
      expect(rostersCsv).toContain("'+SUM(A1:A2)");
      const parsedRosters = parseCsvText(rostersCsv);
      expect(parsedRosters.length).toBeGreaterThanOrEqual(17);

      // Attendance & at-risk exports
      const attendanceExport = await buildOperationalCsvExport('attendance');
      const parsedAttendance = parseCsvText(attendanceExport.csv);
      expect(parsedAttendance[0]).toContain('AttendanceRatePct');
      expect(parsedAttendance.length).toBeGreaterThan(10);

      const atRiskRes = await adminExportGET(
        new Request('http://localhost/api/admin/records/export?type=at-risk', {
          headers: { cookie: adminCookie },
        })
      );
      expect(atRiskRes.status).toBe(200);
      const atRiskCsv = await atRiskRes.text();
      expect(atRiskCsv).not.toContain('verified workings');
      const parsedAtRisk = parseCsvText(atRiskCsv);
      expect(parsedAtRisk[0]).toContain('RiskLevel');
      // Seeded student2 & student3 are at risk
      expect(atRiskCsv).toContain('Rumbidzai Sibanda');

      // Fees export: exact headers, USD & ZWG kept separate, decimal formatting, formula-safe
      const feesRes = await adminExportGET(
        new Request('http://localhost/api/admin/records/export?type=fees', {
          headers: { cookie: adminCookie },
        })
      );
      expect(feesRes.status).toBe(200);
      const feesCsv = await feesRes.text();
      const parsedFees = parseCsvText(feesCsv);
      expect(parsedFees[0]).toEqual([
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
      ]);
      const formulaRow = parsedFees.find((r) => r[0] === 'INV-2026-9991');
      expect(formulaRow).toBeDefined();
      expect(formulaRow?.[1]).toBe("'=CMD(\"calc\")");
      expect(formulaRow?.[3]).toBe("'@HYPERLINK(\"evil\")");
      expect(formulaRow?.[5]).toBe('USD');
      expect(formulaRow?.[6]).toBe('125.50');
      expect(formulaRow?.[7]).toBe('0.00');
      expect(formulaRow?.[8]).toBe('125.50');

      const hasUsd = parsedFees.some((r) => r[5] === 'USD');
      const hasZwg = parsedFees.some((r) => r[5] === 'ZWG');
      expect(hasUsd).toBe(true);
      expect(hasZwg).toBe(true);
      // No mixed total row
      expect(feesCsv.toLowerCase()).not.toContain('total');

      // Verify DATA_EXPORTED audit log
      const exportAudits = await prisma.auditLog.count({
        where: { action: 'DATA_EXPORTED', createdAt: { gte: testStartTime } },
      });
      expect(exportAudits).toBeGreaterThanOrEqual(3);
    });
  });

  describe('POST /api/admin/terms/rollover (INTRA_YEAR & YEAR_END)', () => {
    it('validates duplicate (academicYear, termNumber) -> 409 and rejects non-admin -> 403', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const teacherCookie = await authCookie('mr.moyo@edupulse.local');
      const term3 = await prisma.term.findFirstOrThrow({
        where: { academicYear: 2026, termNumber: 3 },
      });

      const forbidden = await rolloverPOST(
        new Request('http://localhost/api/admin/terms/rollover', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: teacherCookie },
          body: JSON.stringify({
            mode: 'INTRA_YEAR',
            sourceTermId: term3.id,
            targetTerm: {
              name: 'Dup Term',
              academicYear: 2026,
              termNumber: 3,
              startDate: '2026-09-01T00:00:00.000Z',
              endDate: '2026-12-01T00:00:00.000Z',
            },
          }),
        })
      );
      expect(forbidden.status).toBe(403);

      const dupRes = await rolloverPOST(
        new Request('http://localhost/api/admin/terms/rollover', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: adminCookie },
          body: JSON.stringify({
            mode: 'INTRA_YEAR',
            sourceTermId: term3.id,
            targetTerm: {
              name: 'Duplicate Term 3 2026',
              academicYear: 2026,
              termNumber: 3,
              startDate: '2026-09-01T00:00:00.000Z',
              endDate: '2026-12-01T00:00:00.000Z',
            },
          }),
        })
      );
      expect(dupRes.status).toBe(409);
    });

    it('executes INTRA_YEAR rollover cloning classes & unscheduled subjects and carrying placements/enrollments without slots/assignments', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const term3 = await prisma.term.findFirstOrThrow({
        where: { academicYear: 2026, termNumber: 3 },
      });

      const res = await rolloverPOST(
        new Request('http://localhost/api/admin/terms/rollover', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: adminCookie },
          body: JSON.stringify({
            mode: 'INTRA_YEAR',
            sourceTermId: term3.id,
            targetTerm: {
              name: 'Term 2 2027 (Intra-Year Test)',
              academicYear: 2027,
              termNumber: 2,
              startDate: '2027-05-04T00:00:00.000Z',
              endDate: '2027-08-07T23:59:59.000Z',
            },
            activateTargetTerm: false,
            cloneClassesAndSubjects: true,
            carryPlacements: true,
          }),
        })
      );
      expect(res.status).toBe(201);
      const body = await res.json();
      createdTermIds.push(body.targetTerm.id);

      expect(body.targetTerm.isActive).toBe(false);
      expect(body.summary.clonedClassesCount).toBe(5);
      expect(body.summary.clonedSubjectsCount).toBe(12);
      expect(body.summary.carriedPlacementsCount).toBe(16);
      expect(body.summary.carriedEnrollmentsCount).toBeGreaterThanOrEqual(40);
      expect(body.summary.promotedStudentsCount).toBe(0);

      // Verify zero ScheduleSlots, Assignments, Submissions, AttendanceRecords cloned
      const [slotCount, assignmentCount, attendanceCount] = await Promise.all([
        prisma.scheduleSlot.count({ where: { course: { termId: body.targetTerm.id } } }),
        prisma.assignment.count({ where: { course: { termId: body.targetTerm.id } } }),
        prisma.attendanceRecord.count({ where: { course: { termId: body.targetTerm.id } } }),
      ]);
      expect(slotCount).toBe(0);
      expect(assignmentCount).toBe(0);
      expect(attendanceCount).toBe(0);

      const audit = await prisma.auditLog.findFirst({
        where: {
          action: 'TERM_ROLLOVER',
          entityId: body.targetTerm.id,
          createdAt: { gte: testStartTime },
        },
      });
      expect(audit).not.toBeNull();
    });

    it('executes YEAR_END rollover promoting Grade 6 -> Grade 7, Form 6 -> GRADUATED, and creating empty unscheduled class shells', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const term3 = await prisma.term.findFirstOrThrow({
        where: { academicYear: 2026, termNumber: 3 },
      });

      // Snapshot all GRADE_6 and FORM_6 profiles for clean restoration
      const profilesToPromote = await prisma.studentProfile.findMany({
        where: { gradeLevel: { in: ['GRADE_6', 'FORM_6'] } },
        select: { userId: true, gradeLevel: true, academicStatus: true },
      });
      for (const p of profilesToPromote) {
        restoredStudentProfiles.push({
          userId: p.userId,
          gradeLevel: p.gradeLevel,
          academicStatus: p.academicStatus,
        });
      }

      const s1 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student1@edupulse.local' },
      });
      const s13 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student13@edupulse.local' },
      });

      try {
        const res = await rolloverPOST(
          new Request('http://localhost/api/admin/terms/rollover', {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: adminCookie },
            body: JSON.stringify({
              mode: 'YEAR_END',
              sourceTermId: term3.id,
              targetTerm: {
                name: 'Term 1 2028 (Year-End Test)',
                academicYear: 2028,
                termNumber: 1,
                startDate: '2028-01-11T00:00:00.000Z',
                endDate: '2028-04-07T23:59:59.000Z',
              },
              activateTargetTerm: false,
              cloneClassesAndSubjects: true,
              carryPlacements: false,
              promoteGradeLevels: ['GRADE_6', 'FORM_6'],
            }),
          })
        );
        expect(res.status).toBe(201);
        const body = await res.json();
        createdTermIds.push(body.targetTerm.id);

        expect(body.summary.clonedClassesCount).toBe(5);
        expect(body.summary.clonedSubjectsCount).toBe(12);
        expect(body.summary.carriedPlacementsCount).toBe(0);
        expect(body.summary.promotedStudentsCount).toBe(8);
        expect(body.summary.graduatedStudentsCount).toBe(4);

        const s1After = await prisma.studentProfile.findUniqueOrThrow({
          where: { userId: s1.id },
        });
        const s13After = await prisma.studentProfile.findUniqueOrThrow({
          where: { userId: s13.id },
        });
        expect(s1After.gradeLevel).toBe('GRADE_7');
        expect(s1After.academicStatus).toBe('ACTIVE');
        expect(s13After.gradeLevel).toBe('GRADUATED');
        expect(s13After.academicStatus).toBe('GRADUATED');

        // Historical term3 report cards must preserve the class level of term3 (not post-promotion profile level)
        const [s1HistoricalCard, s13HistoricalCard] = await Promise.all([
          buildTermReportCard(s1.id, term3.id),
          buildTermReportCard(s13.id, term3.id),
        ]);
        expect(s1HistoricalCard.student.gradeLevel).toBe('GRADE_6');
        expect(s13HistoricalCard.student.gradeLevel).toBe('FORM_6');

        // Empty placements & slots in new year-end term
        const [placementsCount, slotsCount] = await Promise.all([
          prisma.classPlacement.count({ where: { termId: body.targetTerm.id } }),
          prisma.scheduleSlot.count({ where: { course: { termId: body.targetTerm.id } } }),
        ]);
        expect(placementsCount).toBe(0);
        expect(slotsCount).toBe(0);
      } finally {
        for (const p of profilesToPromote) {
          await prisma.studentProfile.updateMany({
            where: { userId: p.userId },
            data: {
              gradeLevel: p.gradeLevel,
              academicStatus: p.academicStatus,
            },
          });
        }
      }
    });

    it('carries placements and enrollments into an existing target term on INTRA_YEAR rollover when cloneClassesAndSubjects is false', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const term3 = await prisma.term.findFirstOrThrow({
        where: { academicYear: 2026, termNumber: 3 },
      });

      // Step 1: Create an empty target term with cloned class/subject shells (carryPlacements: false)
      const shellRes = await rolloverPOST(
        new Request('http://localhost/api/admin/terms/rollover', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: adminCookie },
          body: JSON.stringify({
            mode: 'INTRA_YEAR',
            sourceTermId: term3.id,
            targetTerm: {
              name: 'Term 1 2029 (Pre-Cloned Shells Test)',
              academicYear: 2029,
              termNumber: 1,
              startDate: '2029-01-10T00:00:00.000Z',
              endDate: '2029-04-05T23:59:59.000Z',
            },
            activateTargetTerm: false,
            cloneClassesAndSubjects: true,
            carryPlacements: false,
          }),
        })
      );
      expect(shellRes.status).toBe(201);
      const shellBody = await shellRes.json();
      createdTermIds.push(shellBody.targetTerm.id);
      expect(shellBody.summary.clonedClassesCount).toBe(5);
      expect(shellBody.summary.clonedSubjectsCount).toBe(12);
      expect(shellBody.summary.carriedPlacementsCount).toBe(0);
      expect(shellBody.summary.carriedEnrollmentsCount).toBe(0);

      // Step 2: Carry placements & enrollments into that existing targetTermId with cloneClassesAndSubjects: false
      const carryRes = await rolloverPOST(
        new Request('http://localhost/api/admin/terms/rollover', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: adminCookie },
          body: JSON.stringify({
            mode: 'INTRA_YEAR',
            sourceTermId: term3.id,
            targetTermId: shellBody.targetTerm.id,
            activateTargetTerm: false,
            cloneClassesAndSubjects: false,
            carryPlacements: true,
          }),
        })
      );
      expect(carryRes.status).toBe(200);
      const carryBody = await carryRes.json();
      expect(carryBody.summary.clonedClassesCount).toBe(0);
      expect(carryBody.summary.clonedSubjectsCount).toBe(0);
      expect(carryBody.summary.carriedPlacementsCount).toBe(16);
      expect(carryBody.summary.carriedEnrollmentsCount).toBeGreaterThanOrEqual(40);

      const [carriedPlacements, carriedEnrollments] = await Promise.all([
        prisma.classPlacement.count({ where: { termId: shellBody.targetTerm.id } }),
        prisma.enrollment.count({ where: { course: { termId: shellBody.targetTerm.id } } }),
      ]);
      expect(carriedPlacements).toBe(16);
      expect(carriedEnrollments).toBeGreaterThanOrEqual(40);
    });
  });
});
