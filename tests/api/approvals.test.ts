import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import { SESSION_COOKIE_NAME, signSessionToken, type Role } from '@/lib/auth/session';
import { requireOwnedCourse } from '@/lib/teacher/guards';
import { GET as teacherCoursesGET } from '@/app/api/teacher/courses/route';
import { GET as teacherCourseDetailGET } from '@/app/api/teacher/courses/[courseId]/route';
import { PUT as teacherAttendancePUT } from '@/app/api/teacher/courses/[courseId]/attendance/route';
import {
  GET as studentRequestsGET,
  POST as studentRequestsPOST,
} from '@/app/api/student/requests/route';
import {
  GET as teacherRequestsGET,
  POST as teacherRequestsPOST,
} from '@/app/api/teacher/requests/route';
import { GET as adminApprovalsGET } from '@/app/api/admin/approvals/route';
import { PATCH as adminApprovalPATCH } from '@/app/api/admin/approvals/[requestId]/route';

async function authCookie(email: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: user.id, role: user.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

function utcDateShift(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

describe('School Approvals Queue & Relief Teacher Access', () => {
  let testStartTime: Date;
  const createdApprovalIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdClassIds: string[] = [];
  const createdCourseIds: string[] = [];
  const createdRoomIds: string[] = [];
  const createdSlotIds: string[] = [];
  const createdTermIds: string[] = [];
  const createdEnrollmentIds: string[] = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
  });

  afterAll(async () => {
    // Delete created approvals first
    if (createdApprovalIds.length > 0) {
      await prisma.approvalRequest.deleteMany({
        where: { id: { in: createdApprovalIds } },
      });
    }

    // Delete temporary attendance records created during relief tests
    await prisma.attendanceRecord.deleteMany({
      where: {
        date: utcDateShift(0),
        note: 'Relief teacher test roll call',
      },
    });

    if (createdSlotIds.length > 0) {
      await prisma.scheduleSlot.deleteMany({ where: { id: { in: createdSlotIds } } });
    }
    if (createdEnrollmentIds.length > 0) {
      await prisma.enrollment.deleteMany({ where: { id: { in: createdEnrollmentIds } } });
    }
    if (createdCourseIds.length > 0) {
      await prisma.scheduleSlot.deleteMany({ where: { courseId: { in: createdCourseIds } } });
      await prisma.attendanceRecord.deleteMany({ where: { courseId: { in: createdCourseIds } } });
      await prisma.enrollment.deleteMany({ where: { courseId: { in: createdCourseIds } } });
      await prisma.course.deleteMany({ where: { id: { in: createdCourseIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.approvalRequest.deleteMany({ where: { requesterId: { in: createdUserIds } } });
      await prisma.attendanceRecord.deleteMany({ where: { studentId: { in: createdUserIds } } });
      await prisma.submission.deleteMany({ where: { studentId: { in: createdUserIds } } });
      await prisma.enrollment.deleteMany({ where: { studentId: { in: createdUserIds } } });
      await prisma.classPlacement.deleteMany({ where: { studentId: { in: createdUserIds } } });
      await prisma.studentProfile.deleteMany({ where: { userId: { in: createdUserIds } } });
    }
    if (createdClassIds.length > 0) {
      await prisma.classPlacement.deleteMany({ where: { schoolClassId: { in: createdClassIds } } });
      await prisma.course.deleteMany({ where: { schoolClassId: { in: createdClassIds } } });
      await prisma.schoolClass.deleteMany({ where: { id: { in: createdClassIds } } });
    }
    if (createdRoomIds.length > 0) {
      await prisma.room.deleteMany({ where: { id: { in: createdRoomIds } } });
    }
    if (createdTermIds.length > 0) {
      await prisma.term.deleteMany({ where: { id: { in: createdTermIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });

    // Restore seeded ApprovalRequests & placements cleanly
    await seedDatabase(prisma);
  });

  describe('RBAC enforcement', () => {
    it('returns 401 when unauthenticated and 403 for wrong roles on all request/approval endpoints', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const teacherCookie = await authCookie('mr.moyo@edupulse.local');
      const studentCookie = await authCookie('student1@edupulse.local');

      expect((await studentRequestsGET(new Request('http://localhost/api/student/requests'))).status).toBe(401);
      expect((await teacherRequestsGET(new Request('http://localhost/api/teacher/requests'))).status).toBe(401);
      expect((await adminApprovalsGET(new Request('http://localhost/api/admin/approvals'))).status).toBe(401);
      expect(
        (
          await adminApprovalPATCH(
            new Request('http://localhost/api/admin/approvals/seed-req-1', {
              method: 'PATCH',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ status: 'REJECTED' }),
            }),
            { params: Promise.resolve({ requestId: 'seed-req-1' }) }
          )
        ).status
      ).toBe(401);

      expect(
        (
          await studentRequestsGET(
            new Request('http://localhost/api/student/requests', {
              headers: { cookie: teacherCookie },
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await studentRequestsPOST(
            new Request('http://localhost/api/student/requests', {
              method: 'POST',
              headers: { cookie: adminCookie, 'content-type': 'application/json' },
              body: JSON.stringify({}),
            })
          )
        ).status
      ).toBe(403);

      expect(
        (
          await teacherRequestsGET(
            new Request('http://localhost/api/teacher/requests', {
              headers: { cookie: studentCookie },
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await teacherRequestsPOST(
            new Request('http://localhost/api/teacher/requests', {
              method: 'POST',
              headers: { cookie: adminCookie, 'content-type': 'application/json' },
              body: JSON.stringify({}),
            })
          )
        ).status
      ).toBe(403);

      expect(
        (
          await adminApprovalsGET(
            new Request('http://localhost/api/admin/approvals', {
              headers: { cookie: teacherCookie },
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await adminApprovalPATCH(
            new Request('http://localhost/api/admin/approvals/seed-req-1', {
              method: 'PATCH',
              headers: { cookie: studentCookie, 'content-type': 'application/json' },
              body: JSON.stringify({ status: 'REJECTED' }),
            }),
            { params: Promise.resolve({ requestId: 'seed-req-1' }) }
          )
        ).status
      ).toBe(403);
    });
  });

  describe('Student request submission & validation (GET/POST /api/student/requests)', () => {
    it('rejects GRADUATED and WITHDRAWN students with 409 STUDENT_NOT_ACTIVE', async () => {
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const form4Arts = await prisma.schoolClass.findFirstOrThrow({
        where: { name: 'Form 4 Arts', termId: activeTerm.id },
      });

      const gradUser = await prisma.user.create({
        data: {
          email: `grad-${Date.now()}@edupulse.local`,
          name: 'Graduated Test Scholar',
          passwordHash: 'hash',
          role: 'STUDENT',
          isActive: true,
          studentProfile: {
            create: {
              studentNumber: `GRAD-${Date.now()}`,
              gradeLevel: 'GRADUATED',
              scholarType: 'DAY',
              academicStatus: 'GRADUATED',
            },
          },
        },
      });
      createdUserIds.push(gradUser.id);

      const withdrawnUser = await prisma.user.create({
        data: {
          email: `withdrawn-${Date.now()}@edupulse.local`,
          name: 'Withdrawn Test Scholar',
          passwordHash: 'hash',
          role: 'STUDENT',
          isActive: true,
          studentProfile: {
            create: {
              studentNumber: `WDR-${Date.now()}`,
              gradeLevel: 'FORM_4',
              scholarType: 'DAY',
              academicStatus: 'WITHDRAWN',
            },
          },
        },
      });
      createdUserIds.push(withdrawnUser.id);

      for (const u of [gradUser, withdrawnUser]) {
        const cookie = await authCookie(u.email);
        const res = await studentRequestsPOST(
          new Request('http://localhost/api/student/requests', {
            method: 'POST',
            headers: { cookie, 'content-type': 'application/json' },
            body: JSON.stringify({
              type: 'STREAM_TRANSFER',
              targetClassId: form4Arts.id,
              reason: 'Should be blocked',
            }),
          })
        );
        expect(res.status).toBe(409);
        const body = await res.json();
        expect(body.code).toBe('STUDENT_NOT_ACTIVE');
      }
    });

    it('rejects duplicate PENDING requests with 409 DUPLICATE_REQUEST', async () => {
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const form4Arts = await prisma.schoolClass.findFirstOrThrow({
        where: { name: 'Form 4 Arts', termId: activeTerm.id },
      });
      const u6cBus = await prisma.course.findFirstOrThrow({
        where: { code: 'U6C-BUS', termId: activeTerm.id },
      });

      // student11 already has seeded PENDING STREAM_TRANSFER (seed-req-1)
      const s11Cookie = await authCookie('student11@edupulse.local');
      const dupTransfer = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s11Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'STREAM_TRANSFER',
            targetClassId: form4Arts.id,
            reason: 'Duplicate transfer request',
          }),
        })
      );
      expect(dupTransfer.status).toBe(409);
      expect((await dupTransfer.json()).code).toBe('DUPLICATE_REQUEST');

      // student16 already has seeded PENDING SUBJECT_CHANGE for U6C-BUS (seed-req-2)
      const s16Cookie = await authCookie('student16@edupulse.local');
      const dupSubj = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s16Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'SUBJECT_CHANGE',
            courseId: u6cBus.id,
            subjectAction: 'ADD',
            reason: 'Duplicate subject add request',
          }),
        })
      );
      expect(dupSubj.status).toBe(409);
      expect((await dupSubj.json()).code).toBe('DUPLICATE_REQUEST');
    });

    it('validates STREAM_TRANSFER rules (same level, different class, capacity) and logs audit on success', async () => {
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const form4Science = await prisma.schoolClass.findFirstOrThrow({
        where: { name: 'Form 4 Science', termId: activeTerm.id },
      });
      const form4Arts = await prisma.schoolClass.findFirstOrThrow({
        where: { name: 'Form 4 Arts', termId: activeTerm.id },
      });
      const form2A = await prisma.schoolClass.findFirstOrThrow({
        where: { name: 'Form 2A', termId: activeTerm.id },
      });
      const mrsNcube = await prisma.user.findUniqueOrThrow({
        where: { email: 'mrs.ncube@edupulse.local' },
      });

      // student9 is in Form 4 Science and has no pending request
      const s9Cookie = await authCookie('student9@edupulse.local');

      // Same class -> 400
      const sameClassRes = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s9Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'STREAM_TRANSFER',
            targetClassId: form4Science.id,
            reason: 'Same class',
          }),
        })
      );
      expect(sameClassRes.status).toBe(400);

      // Different level -> 400
      const diffLevelRes = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s9Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'STREAM_TRANSFER',
            targetClassId: form2A.id,
            reason: 'Wrong level',
          }),
        })
      );
      expect(diffLevelRes.status).toBe(400);

      // Full capacity target class -> 409
      const fullClass = await prisma.schoolClass.create({
        data: {
          name: `Form 4 Full ${Date.now()}`,
          level: 'FORM_4',
          division: 'SECONDARY',
          stream: 'Full',
          termId: activeTerm.id,
          classTeacherId: mrsNcube.id,
          capacity: 0,
        },
      });
      createdClassIds.push(fullClass.id);

      const fullCapRes = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s9Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'STREAM_TRANSFER',
            targetClassId: fullClass.id,
            reason: 'Target at capacity',
          }),
        })
      );
      expect(fullCapRes.status).toBe(409);

      // Valid transfer request -> 201 + audit log
      const okRes = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s9Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'STREAM_TRANSFER',
            targetClassId: form4Arts.id,
            reason: 'Prefer Arts subjects',
          }),
        })
      );
      expect(okRes.status).toBe(201);
      const okData = await okRes.json();
      createdApprovalIds.push(okData.request.id);
      expect(okData.request).toMatchObject({
        type: 'STREAM_TRANSFER',
        status: 'PENDING',
        targetClassId: form4Arts.id,
      });

      const audit = await prisma.auditLog.findFirst({
        where: { action: 'APPROVAL_REQUEST_SUBMITTED', entityId: okData.request.id },
      });
      expect(audit).not.toBeNull();

      // GET lists the submitted request for student9
      const listRes = await studentRequestsGET(
        new Request('http://localhost/api/student/requests', {
          headers: { cookie: s9Cookie },
        })
      );
      expect(listRes.status).toBe(200);
      const listData = await listRes.json();
      expect(listData.requests.some((r: { id: string }) => r.id === okData.request.id)).toBe(true);
    });

    it('enforces SUBJECT_CHANGE grade-level, compulsory, level-match, conflict, and DROP active-enrollment rules', async () => {
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const mrChikwanda = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.chikwanda@edupulse.local' },
      });
      const f4sPhy = await prisma.course.findFirstOrThrow({
        where: { code: 'F4S-PHY', termId: activeTerm.id },
      });
      const f4sCs = await prisma.course.findFirstOrThrow({
        where: { code: 'F4S-CS', termId: activeTerm.id },
      });
      const u6cBus = await prisma.course.findFirstOrThrow({
        where: { code: 'U6C-BUS', termId: activeTerm.id },
      });

      // Primary / Form 2 students cannot submit SUBJECT_CHANGE -> 400
      const g6Cookie = await authCookie('student1@edupulse.local');
      const g6Res = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: g6Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'SUBJECT_CHANGE',
            courseId: f4sCs.id,
            subjectAction: 'ADD',
            reason: 'Not eligible',
          }),
        })
      );
      expect(g6Res.status).toBe(400);

      const f2Cookie = await authCookie('student5@edupulse.local');
      const f2Res = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: f2Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'SUBJECT_CHANGE',
            courseId: f4sCs.id,
            subjectAction: 'ADD',
            reason: 'Not eligible',
          }),
        })
      );
      expect(f2Res.status).toBe(400);

      // Form 4 student (student10) targeting compulsory subject -> 400 COMPULSORY_SUBJECT
      const s10Cookie = await authCookie('student10@edupulse.local');
      const compRes = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s10Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'SUBJECT_CHANGE',
            courseId: f4sPhy.id,
            subjectAction: 'DROP',
            reason: 'Drop compulsory',
          }),
        })
      );
      expect(compRes.status).toBe(400);
      expect((await compRes.json()).code).toBe('COMPULSORY_SUBJECT');

      // Form 4 student targeting Form 6 elective -> 400 INVALID_SUBJECT_LEVEL
      const wrongLevelRes = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s10Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'SUBJECT_CHANGE',
            courseId: u6cBus.id,
            subjectAction: 'ADD',
            reason: 'Wrong level elective',
          }),
        })
      );
      expect(wrongLevelRes.status).toBe(400);
      expect((await wrongLevelRes.json()).code).toBe('INVALID_SUBJECT_LEVEL');

      // Form 4 student12 (not enrolled in F4S-CS) trying to DROP F4S-CS -> 400
      const s12Cookie = await authCookie('student12@edupulse.local');
      const dropMissingRes = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s12Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'SUBJECT_CHANGE',
            courseId: f4sCs.id,
            subjectAction: 'DROP',
            reason: 'Not enrolled',
          }),
        })
      );
      expect(dropMissingRes.status).toBe(400);

      // student10 IS already enrolled in F4S-CS; ADD -> 409
      const alreadyEnrolledRes = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s10Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'SUBJECT_CHANGE',
            courseId: f4sCs.id,
            subjectAction: 'ADD',
            reason: 'Already enrolled',
          }),
        })
      );
      expect(alreadyEnrolledRes.status).toBe(409);

      // Elective with timetable conflict against F4S-PHY (Mon 08:00-09:00) -> 409 SCHEDULE_CONFLICT
      const room = await prisma.room.create({
        data: {
          code: `APPR-${Date.now().toString().slice(-4)}`,
          name: 'Approval Conflict Room',
          building: 'Block C',
          capacity: 30,
          isActive: true,
        },
      });
      createdRoomIds.push(room.id);

      const conflictCourse = await prisma.course.create({
        data: {
          code: `F4-CONFL-${Date.now().toString().slice(-4)}`,
          title: 'O-Level Elective Conflict',
          subjectName: 'Technical Graphics',
          department: 'Sciences',
          description: 'Elective test',
          termId: activeTerm.id,
          teacherId: mrChikwanda.id,
          schoolClassId: null,
          isCompulsory: false,
        },
      });
      createdCourseIds.push(conflictCourse.id);

      const conflictSlot = await prisma.scheduleSlot.create({
        data: {
          courseId: conflictCourse.id,
          roomId: room.id,
          dayOfWeek: 1,
          startTime: '08:00',
          endTime: '09:00',
        },
      });
      createdSlotIds.push(conflictSlot.id);

      const conflictAddRes = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s12Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'SUBJECT_CHANGE',
            courseId: conflictCourse.id,
            subjectAction: 'ADD',
            reason: 'Conflicts with F4S-PHY',
          }),
        })
      );
      expect(conflictAddRes.status).toBe(409);
      expect((await conflictAddRes.json()).code).toBe('SCHEDULE_CONFLICT');

      // Valid DROP request for student10 on F4S-CS -> 201
      const validDropRes = await studentRequestsPOST(
        new Request('http://localhost/api/student/requests', {
          method: 'POST',
          headers: { cookie: s10Cookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            type: 'SUBJECT_CHANGE',
            courseId: f4sCs.id,
            subjectAction: 'DROP',
            reason: 'Focus on core O-Level sciences',
          }),
        })
      );
      expect(validDropRes.status).toBe(201);
      const validDropBody = await validDropRes.json();
      createdApprovalIds.push(validDropBody.request.id);
    });
  });

  describe('Teacher leave requests (GET/POST /api/teacher/requests)', () => {
    it('validates date ordering, calendar dates, and course ownership, then creates leave with audit log', async () => {
      const moyoCookie = await authCookie('mr.moyo@edupulse.local');
      const g6eMath = await prisma.course.findFirstOrThrow({
        where: { code: 'G6E-MATH', term: { isActive: true } },
      });
      const f2aMath = await prisma.course.findFirstOrThrow({
        where: { code: 'F2A-MATH', term: { isActive: true } },
      });

      // start > end -> 400
      const badOrder = await teacherRequestsPOST(
        new Request('http://localhost/api/teacher/requests', {
          method: 'POST',
          headers: { cookie: moyoCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            leaveStartDate: utcDateShift(5),
            leaveEndDate: utcDateShift(2),
            reason: 'Invalid range',
          }),
        })
      );
      expect(badOrder.status).toBe(400);

      // Invalid calendar date -> 400
      const badCalendar = await teacherRequestsPOST(
        new Request('http://localhost/api/teacher/requests', {
          method: 'POST',
          headers: { cookie: moyoCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            leaveStartDate: '2026-02-30',
            leaveEndDate: '2026-03-01',
            reason: 'Bad calendar date',
          }),
        })
      );
      expect(badCalendar.status).toBe(400);

      // Non-owned courseId -> 403
      const nonOwned = await teacherRequestsPOST(
        new Request('http://localhost/api/teacher/requests', {
          method: 'POST',
          headers: { cookie: moyoCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            courseId: f2aMath.id,
            leaveStartDate: utcDateShift(10),
            leaveEndDate: utcDateShift(11),
            reason: 'Not my course',
          }),
        })
      );
      expect(nonOwned.status).toBe(403);

      // Valid course-specific leave -> 201 + audit log
      const okLeave = await teacherRequestsPOST(
        new Request('http://localhost/api/teacher/requests', {
          method: 'POST',
          headers: { cookie: moyoCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            courseId: g6eMath.id,
            leaveStartDate: utcDateShift(12),
            leaveEndDate: utcDateShift(13),
            reason: 'ZIMSEC marking workshop',
          }),
        })
      );
      expect(okLeave.status).toBe(201);
      const okData = await okLeave.json();
      createdApprovalIds.push(okData.request.id);
      expect(okData.request).toMatchObject({
        type: 'TEACHER_LEAVE',
        status: 'PENDING',
        courseId: g6eMath.id,
      });

      const audit = await prisma.auditLog.findFirst({
        where: { action: 'APPROVAL_REQUEST_SUBMITTED', entityId: okData.request.id },
      });
      expect(audit).not.toBeNull();

      // GET /api/teacher/requests returns Mr. Moyo's requests
      const listRes = await teacherRequestsGET(
        new Request('http://localhost/api/teacher/requests', {
          headers: { cookie: moyoCookie },
        })
      );
      expect(listRes.status).toBe(200);
      const listBody = await listRes.json();
      expect(listBody.requests.some((r: { id: string }) => r.id === okData.request.id)).toBe(true);
    });
  });

  describe('Admin approvals queue & atomic execution (GET /api/admin/approvals & PATCH /api/admin/approvals/[requestId])', () => {
    it('supports filtered GET and REJECTED decision with 409 REQUEST_ALREADY_DECIDED on second decision', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const mrMoyo = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.moyo@edupulse.local' },
      });

      const pendingReq = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'PENDING',
          requesterId: mrMoyo.id,
          leaveStartDate: utcDateShift(20),
          leaveEndDate: utcDateShift(21),
          reason: 'Temporary leave to reject',
        },
      });
      createdApprovalIds.push(pendingReq.id);

      const listRes = await adminApprovalsGET(
        new Request('http://localhost/api/admin/approvals?status=PENDING&type=TEACHER_LEAVE', {
          headers: { cookie: adminCookie },
        })
      );
      expect(listRes.status).toBe(200);
      const listData = await listRes.json();
      expect(
        listData.requests.every(
          (r: { status: string; type: string }) => r.status === 'PENDING' && r.type === 'TEACHER_LEAVE'
        )
      ).toBe(true);
      expect(listData.requests.some((r: { id: string }) => r.id === pendingReq.id)).toBe(true);

      const rejectRes = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${pendingReq.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            status: 'REJECTED',
            decisionNote: 'Exams week requires full staffing',
          }),
        }),
        { params: Promise.resolve({ requestId: pendingReq.id }) }
      );
      expect(rejectRes.status).toBe(200);
      const rejectData = await rejectRes.json();
      expect(rejectData.request.status).toBe('REJECTED');
      expect(rejectData.request.decisionNote).toBe('Exams week requires full staffing');
      expect(rejectData.request.reviewedById).toBeDefined();

      const audit = await prisma.auditLog.findFirst({
        where: { action: 'APPROVAL_REQUEST_DECIDED', entityId: pendingReq.id },
      });
      expect(audit).not.toBeNull();

      // Re-deciding returns 409 REQUEST_ALREADY_DECIDED
      const secondRes = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${pendingReq.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'APPROVED' }),
        }),
        { params: Promise.resolve({ requestId: pendingReq.id }) }
      );
      expect(secondRes.status).toBe(409);
      expect((await secondRes.json()).code).toBe('REQUEST_ALREADY_DECIDED');
    });

    it('approves STREAM_TRANSFER atomically: updates ClassPlacement in-place, drops old stream enrollments, enrolls target compulsory subjects, and rolls back on failure', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const mrsNcube = await prisma.user.findUniqueOrThrow({
        where: { email: 'mrs.ncube@edupulse.local' },
      });
      const mrChikwanda = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.chikwanda@edupulse.local' },
      });

      // Create a test Form 4 student in Form 4 Science, plus a compulsory subject on Form 4 Arts
      const testStudent = await prisma.user.create({
        data: {
          email: `transfer-std-${Date.now()}@edupulse.local`,
          name: 'Transfer Test Scholar',
          passwordHash: 'hash',
          role: 'STUDENT',
          isActive: true,
          studentProfile: {
            create: {
              studentNumber: `TRN-${Date.now()}`,
              gradeLevel: 'FORM_4',
              scholarType: 'DAY',
              academicStatus: 'ACTIVE',
            },
          },
        },
      });
      createdUserIds.push(testStudent.id);

      const form4Science = await prisma.schoolClass.findFirstOrThrow({
        where: { name: 'Form 4 Science', termId: activeTerm.id },
      });
      const form4Arts = await prisma.schoolClass.findFirstOrThrow({
        where: { name: 'Form 4 Arts', termId: activeTerm.id },
      });
      const f4sPhy = await prisma.course.findFirstOrThrow({
        where: { code: 'F4S-PHY', termId: activeTerm.id },
      });
      const f4sMath = await prisma.course.findFirstOrThrow({
        where: { code: 'F4S-MATH', termId: activeTerm.id },
      });

      const placement = await prisma.classPlacement.create({
        data: {
          schoolClassId: form4Science.id,
          studentId: testStudent.id,
          termId: activeTerm.id,
          status: 'ACTIVE',
        },
      });

      await prisma.enrollment.createMany({
        data: [
          { courseId: f4sPhy.id, studentId: testStudent.id, status: 'ACTIVE' },
          { courseId: f4sMath.id, studentId: testStudent.id, status: 'ACTIVE' },
        ],
      });

      // Create an independent elective outside Form 4 Science that should remain ACTIVE
      const independentElective = await prisma.course.create({
        data: {
          code: `IND-${Date.now().toString().slice(-4)}`,
          title: 'Independent Music Club',
          subjectName: 'Music',
          department: 'Arts',
          description: 'Independent elective',
          termId: activeTerm.id,
          teacherId: mrsNcube.id,
          schoolClassId: null,
          isCompulsory: false,
        },
      });
      createdCourseIds.push(independentElective.id);
      await prisma.enrollment.create({
        data: { courseId: independentElective.id, studentId: testStudent.id, status: 'ACTIVE' },
      });

      // Create a compulsory subject in Form 4 Arts with a room of capacity 0 to test atomic rollback first
      const zeroRoom = await prisma.room.create({
        data: {
          code: `ZERO-${Date.now().toString().slice(-4)}`,
          name: 'Tiny Room',
          building: 'Block Z',
          capacity: 0,
          isActive: true,
        },
      });
      createdRoomIds.push(zeroRoom.id);

      const f4aHist = await prisma.course.create({
        data: {
          code: `F4A-HIST-${Date.now().toString().slice(-4)}`,
          title: 'O-Level History',
          subjectName: 'History',
          department: 'Arts & Humanities',
          description: 'Compulsory Form 4 Arts subject',
          termId: activeTerm.id,
          teacherId: mrsNcube.id,
          schoolClassId: form4Arts.id,
          isCompulsory: true,
        },
      });
      createdCourseIds.push(f4aHist.id);

      const tinySlot = await prisma.scheduleSlot.create({
        data: {
          courseId: f4aHist.id,
          roomId: zeroRoom.id,
          dayOfWeek: 5,
          startTime: '14:00',
          endTime: '15:00',
        },
      });
      createdSlotIds.push(tinySlot.id);

      const transferReq = await prisma.approvalRequest.create({
        data: {
          type: 'STREAM_TRANSFER',
          status: 'PENDING',
          requesterId: testStudent.id,
          targetClassId: form4Arts.id,
          reason: 'Transfer to Arts',
        },
      });
      createdApprovalIds.push(transferReq.id);

      // Should fail with 409 ROOM_CAPACITY_EXCEEDED and roll back placement + old enrollments!
      const failedApprove = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${transferReq.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'APPROVED' }),
        }),
        { params: Promise.resolve({ requestId: transferReq.id }) }
      );
      expect(failedApprove.status).toBe(409);
      expect((await failedApprove.json()).code).toBe('ROOM_CAPACITY_EXCEEDED');

      const placementAfterFail = await prisma.classPlacement.findUniqueOrThrow({
        where: { id: placement.id },
      });
      expect(placementAfterFail.schoolClassId).toBe(form4Science.id);
      const phyAfterFail = await prisma.enrollment.findUniqueOrThrow({
        where: { courseId_studentId: { courseId: f4sPhy.id, studentId: testStudent.id } },
      });
      expect(phyAfterFail.status).toBe('ACTIVE');
      const reqAfterFail = await prisma.approvalRequest.findUniqueOrThrow({
        where: { id: transferReq.id },
      });
      expect(reqAfterFail.status).toBe('PENDING');

      // Expand room capacity so transfer succeeds cleanly
      await prisma.room.update({ where: { id: zeroRoom.id }, data: { capacity: 35 } });

      // Also add an optional (non-compulsory) subject on Form 4 Arts that should NOT be auto-enrolled
      const f4aOpt = await prisma.course.create({
        data: {
          code: `F4A-ART-${Date.now().toString().slice(-4)}`,
          title: 'O-Level Art Elective',
          subjectName: 'Art',
          department: 'Arts & Humanities',
          description: 'Optional Form 4 Arts subject',
          termId: activeTerm.id,
          teacherId: mrChikwanda.id,
          schoolClassId: form4Arts.id,
          isCompulsory: false,
        },
      });
      createdCourseIds.push(f4aOpt.id);

      const okApprove = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${transferReq.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            status: 'APPROVED',
            decisionNote: 'Approved stream transfer',
          }),
        }),
        { params: Promise.resolve({ requestId: transferReq.id }) }
      );
      expect(okApprove.status).toBe(200);
      expect((await okApprove.json()).request.status).toBe('APPROVED');

      // Verify in-place ClassPlacement update (same id, single row for (studentId, termId))
      const placementsForStudent = await prisma.classPlacement.findMany({
        where: { studentId: testStudent.id, termId: activeTerm.id },
      });
      expect(placementsForStudent).toHaveLength(1);
      expect(placementsForStudent[0].id).toBe(placement.id);
      expect(placementsForStudent[0].schoolClassId).toBe(form4Arts.id);
      expect(placementsForStudent[0].status).toBe('ACTIVE');

      // Old stream enrollments soft-dropped
      const phyAfterOk = await prisma.enrollment.findUniqueOrThrow({
        where: { courseId_studentId: { courseId: f4sPhy.id, studentId: testStudent.id } },
      });
      expect(phyAfterOk.status).toBe('DROPPED');
      expect(phyAfterOk.droppedAt).not.toBeNull();

      // Target compulsory subject enrolled ACTIVE
      const histEnrollment = await prisma.enrollment.findUnique({
        where: { courseId_studentId: { courseId: f4aHist.id, studentId: testStudent.id } },
      });
      expect(histEnrollment?.status).toBe('ACTIVE');

      // Target optional subject NOT auto-enrolled
      const optEnrollment = await prisma.enrollment.findUnique({
        where: { courseId_studentId: { courseId: f4aOpt.id, studentId: testStudent.id } },
      });
      expect(optEnrollment).toBeNull();

      // Independent elective remains ACTIVE
      const indEnrollment = await prisma.enrollment.findUniqueOrThrow({
        where: { courseId_studentId: { courseId: independentElective.id, studentId: testStudent.id } },
      });
      expect(indEnrollment.status).toBe('ACTIVE');
    });

    it('approves SUBJECT_CHANGE ADD (with conflict guard) and DROP', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const u6cBus = await prisma.course.findFirstOrThrow({
        where: { code: 'U6C-BUS', termId: activeTerm.id },
      });
      const student16 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student16@edupulse.local' },
      });

      // Seeded seed-req-2 is student16 ADD U6C-BUS
      const beforeEnroll = await prisma.enrollment.findUnique({
        where: { courseId_studentId: { courseId: u6cBus.id, studentId: student16.id } },
      });
      expect(beforeEnroll).toBeNull();

      try {
        const approveAdd = await adminApprovalPATCH(
          new Request('http://localhost/api/admin/approvals/seed-req-2', {
            method: 'PATCH',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify({ status: 'APPROVED', decisionNote: 'Welcome to Business Studies' }),
          }),
          { params: Promise.resolve({ requestId: 'seed-req-2' }) }
        );
        expect(approveAdd.status).toBe(200);

        const activeEnroll = await prisma.enrollment.findUniqueOrThrow({
          where: { courseId_studentId: { courseId: u6cBus.id, studentId: student16.id } },
        });
        expect(activeEnroll.status).toBe('ACTIVE');
        expect(activeEnroll.droppedAt).toBeNull();

        // Now create and approve a DROP request for student16 on U6C-BUS
        const dropReq = await prisma.approvalRequest.create({
          data: {
            type: 'SUBJECT_CHANGE',
            status: 'PENDING',
            requesterId: student16.id,
            courseId: u6cBus.id,
            subjectAction: 'DROP',
            reason: 'Dropping Business Studies',
          },
        });
        createdApprovalIds.push(dropReq.id);

        const approveDrop = await adminApprovalPATCH(
          new Request(`http://localhost/api/admin/approvals/${dropReq.id}`, {
            method: 'PATCH',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify({ status: 'APPROVED' }),
          }),
          { params: Promise.resolve({ requestId: dropReq.id }) }
        );
        expect(approveDrop.status).toBe(200);

        const droppedEnroll = await prisma.enrollment.findUniqueOrThrow({
          where: { courseId_studentId: { courseId: u6cBus.id, studentId: student16.id } },
        });
        expect(droppedEnroll.status).toBe('DROPPED');
        expect(droppedEnroll.droppedAt).not.toBeNull();
      } finally {
        await prisma.enrollment.deleteMany({
          where: { courseId: u6cBus.id, studentId: student16.id },
        });
      }
    });

    it('approves TEACHER_LEAVE with relief teacher validation and conflict guard without mutating Course.teacherId', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const mrMoyo = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.moyo@edupulse.local' },
      });
      const mrsNcube = await prisma.user.findUniqueOrThrow({
        where: { email: 'mrs.ncube@edupulse.local' },
      });
      const msDube = await prisma.user.findUniqueOrThrow({
        where: { email: 'ms.dube@edupulse.local' },
      });
      const student1 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student1@edupulse.local' },
      });
      const g6eMath = await prisma.course.findFirstOrThrow({
        where: { code: 'G6E-MATH', term: { isActive: true } },
      });

      const leaveReq = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'PENDING',
          requesterId: mrMoyo.id,
          courseId: g6eMath.id,
          leaveStartDate: utcDateShift(0),
          leaveEndDate: utcDateShift(2),
          reason: 'Regional conference',
        },
      });
      createdApprovalIds.push(leaveReq.id);

      // Cannot assign non-TEACHER as substitute -> 400
      const nonTeacherRes = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${leaveReq.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'APPROVED', substituteTeacherId: student1.id }),
        }),
        { params: Promise.resolve({ requestId: leaveReq.id }) }
      );
      expect(nonTeacherRes.status).toBe(400);

      // Cannot assign requester themselves -> 400
      const selfSubRes = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${leaveReq.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'APPROVED', substituteTeacherId: mrMoyo.id }),
        }),
        { params: Promise.resolve({ requestId: leaveReq.id }) }
      );
      expect(selfSubRes.status).toBe(400);

      // Mrs. Ncube teaches F2A-MATH Mon 08:00-09:00, which conflicts with G6E-MATH Mon 08:00-09:00 -> 409 SCHEDULE_CONFLICT
      const conflictSubRes = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${leaveReq.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'APPROVED', substituteTeacherId: mrsNcube.id }),
        }),
        { params: Promise.resolve({ requestId: leaveReq.id }) }
      );
      expect(conflictSubRes.status).toBe(409);
      expect((await conflictSubRes.json()).code).toBe('SCHEDULE_CONFLICT');

      // Ms. Dube is free at Tue/Thu 09:00-10:00, so covering Mrs. Ncube's F2A-SCI succeeds without conflict
      const f2aSci = await prisma.course.findFirstOrThrow({
        where: { code: 'F2A-SCI', term: { isActive: true } },
      });
      const sciLeaveReq = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'PENDING',
          requesterId: mrsNcube.id,
          courseId: f2aSci.id,
          leaveStartDate: utcDateShift(0),
          leaveEndDate: utcDateShift(1),
          reason: 'Science practical moderation meeting',
        },
      });
      createdApprovalIds.push(sciLeaveReq.id);

      const okApprove = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${sciLeaveReq.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            status: 'APPROVED',
            substituteTeacherId: msDube.id,
            decisionNote: 'Ms. Dube covering F2A-SCI',
          }),
        }),
        { params: Promise.resolve({ requestId: sciLeaveReq.id }) }
      );
      expect(okApprove.status).toBe(200);
      const okData = await okApprove.json();
      expect(okData.request.status).toBe('APPROVED');
      expect(okData.request.substituteTeacherId).toBe(msDube.id);

      // Course.teacherId MUST NOT be mutated
      const courseAfter = await prisma.course.findUniqueOrThrow({ where: { id: f2aSci.id } });
      expect(courseAfter.teacherId).toBe(mrsNcube.id);
    });

    it('rejects concurrent relief double-booking (409 SCHEDULE_CONFLICT) and inactive-term subject-specific leave (409 TERM_INACTIVE)', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const mrMoyo = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.moyo@edupulse.local' },
      });
      const mrsNcube = await prisma.user.findUniqueOrThrow({
        where: { email: 'mrs.ncube@edupulse.local' },
      });
      const suffix = Date.now();

      const reliefTeacher = await prisma.user.create({
        data: {
          email: `relief.free.${suffix}@edupulse.local`,
          name: 'Free Relief Teacher',
          passwordHash: 'hash',
          role: 'TEACHER',
          isActive: true,
        },
      });
      createdUserIds.push(reliefTeacher.id);

      const room = await prisma.room.create({
        data: {
          code: `CONC-${suffix.toString().slice(-4)}`,
          name: 'Concurrent Relief Room',
          building: 'Block R',
          capacity: 30,
          isActive: true,
        },
      });
      createdRoomIds.push(room.id);

      const courseA = await prisma.course.create({
        data: {
          code: `RELA-${suffix.toString().slice(-4)}`,
          title: 'Concurrent Subject A',
          department: 'Sciences',
          description: 'Slot on Sat 14:00-15:00',
          termId: activeTerm.id,
          teacherId: mrMoyo.id,
        },
      });
      const courseB = await prisma.course.create({
        data: {
          code: `RELB-${suffix.toString().slice(-4)}`,
          title: 'Concurrent Subject B',
          department: 'Sciences',
          description: 'Overlapping Sat 14:30-15:30',
          termId: activeTerm.id,
          teacherId: mrsNcube.id,
        },
      });
      createdCourseIds.push(courseA.id, courseB.id);

      const slotA = await prisma.scheduleSlot.create({
        data: {
          courseId: courseA.id,
          roomId: room.id,
          dayOfWeek: 6,
          startTime: '14:00',
          endTime: '15:00',
        },
      });
      const slotB = await prisma.scheduleSlot.create({
        data: {
          courseId: courseB.id,
          roomId: room.id,
          dayOfWeek: 6,
          startTime: '14:30',
          endTime: '15:30',
        },
      });
      createdSlotIds.push(slotA.id, slotB.id);

      const leaveA = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'PENDING',
          requesterId: mrMoyo.id,
          courseId: courseA.id,
          leaveStartDate: utcDateShift(10),
          leaveEndDate: utcDateShift(12),
          reason: 'First concurrent leave',
        },
      });
      const leaveBOverlap = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'PENDING',
          requesterId: mrsNcube.id,
          courseId: courseB.id,
          leaveStartDate: utcDateShift(11),
          leaveEndDate: utcDateShift(13),
          reason: 'Overlapping concurrent leave',
        },
      });
      const leaveBNonOverlap = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'PENDING',
          requesterId: mrsNcube.id,
          courseId: courseB.id,
          leaveStartDate: utcDateShift(15),
          leaveEndDate: utcDateShift(16),
          reason: 'Non-overlapping leave',
        },
      });
      createdApprovalIds.push(leaveA.id, leaveBOverlap.id, leaveBNonOverlap.id);

      // Approve leaveA with reliefTeacher
      const resA = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${leaveA.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'APPROVED', substituteTeacherId: reliefTeacher.id }),
        }),
        { params: Promise.resolve({ requestId: leaveA.id }) }
      );
      expect(resA.status).toBe(200);

      // Overlapping dates + overlapping slot for same reliefTeacher -> 409 SCHEDULE_CONFLICT
      const resOverlap = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${leaveBOverlap.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'APPROVED', substituteTeacherId: reliefTeacher.id }),
        }),
        { params: Promise.resolve({ requestId: leaveBOverlap.id }) }
      );
      expect(resOverlap.status).toBe(409);
      expect((await resOverlap.json()).code).toBe('SCHEDULE_CONFLICT');

      // Non-overlapping dates for same reliefTeacher -> 200
      const resNonOverlap = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${leaveBNonOverlap.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'APPROVED', substituteTeacherId: reliefTeacher.id }),
        }),
        { params: Promise.resolve({ requestId: leaveBNonOverlap.id }) }
      );
      expect(resNonOverlap.status).toBe(200);

      // Inactive-term subject-specific leave -> 409 TERM_INACTIVE
      const pastTerm = await prisma.term.create({
        data: {
          name: `Inactive Leave Term ${suffix}`,
          academicYear: 2023,
          termNumber: 3,
          startDate: new Date('2023-09-01'),
          endDate: new Date('2023-12-01'),
          isActive: false,
        },
      });
      createdTermIds.push(pastTerm.id);

      const pastCourse = await prisma.course.create({
        data: {
          code: `PAST-LV-${suffix.toString().slice(-4)}`,
          title: 'Inactive Term Course',
          department: 'Sciences',
          description: 'Past term course',
          termId: pastTerm.id,
          teacherId: mrMoyo.id,
        },
      });
      createdCourseIds.push(pastCourse.id);

      const pastLeave = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'PENDING',
          requesterId: mrMoyo.id,
          courseId: pastCourse.id,
          leaveStartDate: utcDateShift(20),
          leaveEndDate: utcDateShift(21),
          reason: 'Past term subject leave',
        },
      });
      createdApprovalIds.push(pastLeave.id);

      const pastRes = await adminApprovalPATCH(
        new Request(`http://localhost/api/admin/approvals/${pastLeave.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'APPROVED', substituteTeacherId: reliefTeacher.id }),
        }),
        { params: Promise.resolve({ requestId: pastLeave.id }) }
      );
      expect(pastRes.status).toBe(409);
      expect((await pastRes.json()).code).toBe('TERM_INACTIVE');
    });
  });

  describe('Relief teacher access (requireOwnedCourse & GET /api/teacher/courses)', () => {
    it('grants temporary access to specific course and full-leave courses only during active APPROVED leave dates', async () => {
      const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@edupulse.local' } });
      const mrMoyo = await prisma.user.findUniqueOrThrow({ where: { email: 'mr.moyo@edupulse.local' } });
      const mrsNcube = await prisma.user.findUniqueOrThrow({ where: { email: 'mrs.ncube@edupulse.local' } });
      const mrChikwanda = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.chikwanda@edupulse.local' },
      });

      const g6eMath = await prisma.course.findFirstOrThrow({
        where: { code: 'G6E-MATH', term: { isActive: true } },
      });
      const g6eEng = await prisma.course.findFirstOrThrow({
        where: { code: 'G6E-ENG', term: { isActive: true } },
      });
      const f4sPhy = await prisma.course.findFirstOrThrow({
        where: { code: 'F4S-PHY', term: { isActive: true } },
      });

      const ncubeCookie = await authCookie('mrs.ncube@edupulse.local');

      // Initially Mrs. Ncube does not have access to G6E-MATH
      await expect(requireOwnedCourse(g6eMath.id, mrsNcube.id)).rejects.toMatchObject({
        status: 403,
        code: 'FORBIDDEN',
      });

      // Expired leave does NOT grant access
      const expiredLeave = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'APPROVED',
          requesterId: mrMoyo.id,
          courseId: g6eEng.id,
          leaveStartDate: utcDateShift(-5),
          leaveEndDate: utcDateShift(-1),
          substituteTeacherId: mrsNcube.id,
          reason: 'Expired relief',
          reviewedById: admin.id,
          reviewedAt: new Date(),
        },
      });
      createdApprovalIds.push(expiredLeave.id);

      await expect(requireOwnedCourse(g6eEng.id, mrsNcube.id)).rejects.toMatchObject({
        status: 403,
      });

      // Active leave on specific course G6E-MATH grants access to G6E-MATH (isReliefCoverage: true) ONLY
      const activeSpecificLeave = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'APPROVED',
          requesterId: mrMoyo.id,
          courseId: g6eMath.id,
          leaveStartDate: utcDateShift(-1),
          leaveEndDate: utcDateShift(0),
          substituteTeacherId: mrsNcube.id,
          reason: 'Active specific relief',
          reviewedById: admin.id,
          reviewedAt: new Date(),
        },
      });
      createdApprovalIds.push(activeSpecificLeave.id);

      const reliefCourse = await requireOwnedCourse(g6eMath.id, mrsNcube.id);
      expect(reliefCourse.id).toBe(g6eMath.id);
      expect(reliefCourse.teacherId).toBe(mrMoyo.id);
      expect(reliefCourse.isReliefCoverage).toBe(true);

      // Owner still gets isReliefCoverage: false
      const ownerCourse = await requireOwnedCourse(g6eMath.id, mrMoyo.id);
      expect(ownerCourse.isReliefCoverage).toBe(false);

      // G6E-ENG still forbidden (different course, expired leave)
      await expect(requireOwnedCourse(g6eEng.id, mrsNcube.id)).rejects.toMatchObject({
        status: 403,
      });

      // Relief teacher can view course detail and record attendance on covered course
      const detailRes = await teacherCourseDetailGET(
        new Request(`http://localhost/api/teacher/courses/${g6eMath.id}`, {
          headers: { cookie: ncubeCookie },
        }),
        { params: Promise.resolve({ courseId: g6eMath.id }) }
      );
      expect(detailRes.status).toBe(200);
      const detailBody = await detailRes.json();
      expect(detailBody.course.isReliefCoverage).toBe(true);

      const student1 = await prisma.user.findUniqueOrThrow({ where: { email: 'student1@edupulse.local' } });
      const attRes = await teacherAttendancePUT(
        new Request(`http://localhost/api/teacher/courses/${g6eMath.id}/attendance`, {
          method: 'PUT',
          headers: { cookie: ncubeCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            date: utcDateShift(0),
            records: [
              {
                studentId: student1.id,
                status: 'PRESENT',
                note: 'Relief teacher test roll call',
              },
            ],
          }),
        }),
        { params: Promise.resolve({ courseId: g6eMath.id }) }
      );
      expect(attRes.status).toBe(200);

      // Full-day leave (courseId: null) by Mr. Chikwanda assigns Mrs. Ncube to all Mr. Chikwanda's active courses
      const fullLeave = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'APPROVED',
          requesterId: mrChikwanda.id,
          courseId: null,
          leaveStartDate: utcDateShift(0),
          leaveEndDate: utcDateShift(1),
          substituteTeacherId: mrsNcube.id,
          reason: 'Full coverage test',
          reviewedById: admin.id,
          reviewedAt: new Date(),
        },
      });
      createdApprovalIds.push(fullLeave.id);

      const phyRelief = await requireOwnedCourse(f4sPhy.id, mrsNcube.id);
      expect(phyRelief.isReliefCoverage).toBe(true);
      expect(phyRelief.teacherId).toBe(mrChikwanda.id);

      // Inactive term course owned by Mr. Chikwanda must NOT be granted relief access
      const pastTerm = await prisma.term.create({
        data: {
          name: `Past Relief Term ${Date.now()}`,
          academicYear: 2024,
          termNumber: 2,
          startDate: new Date('2024-05-01'),
          endDate: new Date('2024-08-01'),
          isActive: false,
        },
      });
      createdTermIds.push(pastTerm.id);

      const pastCourse = await prisma.course.create({
        data: {
          code: `PAST-REL-${Date.now().toString().slice(-4)}`,
          title: 'Past Term Physics',
          subjectName: 'Physics',
          department: 'Sciences',
          description: 'Inactive term course',
          termId: pastTerm.id,
          teacherId: mrChikwanda.id,
        },
      });
      createdCourseIds.push(pastCourse.id);

      await expect(requireOwnedCourse(pastCourse.id, mrsNcube.id)).rejects.toMatchObject({
        status: 403,
      });

      // GET /api/teacher/courses returns owned (isReliefCoverage: false) + active-term relief courses (isReliefCoverage: true)
      const listRes = await teacherCoursesGET(
        new Request('http://localhost/api/teacher/courses', {
          headers: { cookie: ncubeCookie },
        })
      );
      expect(listRes.status).toBe(200);
      const listBody = await listRes.json();

      const ownedCourses = listBody.courses.filter(
        (c: { isReliefCoverage: boolean }) => !c.isReliefCoverage
      );
      const reliefCourses = listBody.courses.filter(
        (c: { isReliefCoverage: boolean }) => c.isReliefCoverage
      );

      const expectedOwnedCount = await prisma.course.count({
        where: { teacherId: mrsNcube.id, term: { isActive: true } },
      });
      expect(ownedCourses.length).toBe(expectedOwnedCount);
      expect(ownedCourses.every((c: { teacherId: string }) => c.teacherId === mrsNcube.id)).toBe(true);

      const chikwandaActiveCount = await prisma.course.count({
        where: { teacherId: mrChikwanda.id, term: { isActive: true } },
      });
      const reliefCodes = reliefCourses.map((c: { code: string }) => c.code);
      expect(reliefCodes.length).toBe(1 + chikwandaActiveCount);
      expect(reliefCodes).toEqual(
        expect.arrayContaining(['F4S-CS', 'F4S-MATH', 'F4S-PHY', 'G6E-MATH'])
      );
      expect(reliefCodes).not.toContain('G6E-ENG');
      expect(reliefCodes).not.toContain(pastCourse.code);
    });
  });
});
