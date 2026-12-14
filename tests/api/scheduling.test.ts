import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import { signSessionToken, SESSION_COOKIE_NAME, Role } from '@/lib/auth/session';
import {
  slotsOverlap,
  normalizeTimeSlot,
  assertReliefTeacherHasNoConflict,
} from '@/lib/admin/scheduling';
import { GET as roomsGET, POST as roomsPOST } from '@/app/api/admin/rooms/route';
import { PATCH as roomPATCH } from '@/app/api/admin/rooms/[roomId]/route';
import { GET as scheduleGET, POST as schedulePOST } from '@/app/api/admin/schedule/route';
import { DELETE as scheduleDELETE } from '@/app/api/admin/schedule/[slotId]/route';
import { GET as teacherScheduleGET } from '@/app/api/teacher/schedule/route';
import { GET as studentScheduleGET } from '@/app/api/student/schedule/route';
import { PATCH as coursePATCH } from '@/app/api/admin/courses/[courseId]/route';
import { POST as enrollPOST } from '@/app/api/admin/enrollments/route';

async function authCookie(email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: u.id, role: u.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Scheduling Engine, Rooms & Weekly Timetable API', () => {
  let testStartTime: Date;
  const createdSlotIds: string[] = [];
  const createdRoomIds: string[] = [];
  const createdCourseIds: string[] = [];
  const createdTermIds: string[] = [];
  const createdApprovalIds: string[] = [];
  const createdEnrollmentIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
  });

  afterAll(async () => {
    if (createdApprovalIds.length > 0) {
      await prisma.approvalRequest.deleteMany({
        where: { id: { in: createdApprovalIds } },
      });
    }
    if (createdSlotIds.length > 0) {
      await prisma.scheduleSlot.deleteMany({
        where: { id: { in: createdSlotIds } },
      });
    }
    if (createdEnrollmentIds.length > 0) {
      await prisma.enrollment.deleteMany({
        where: { id: { in: createdEnrollmentIds } },
      });
    }
    if (createdCourseIds.length > 0) {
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
    if (createdRoomIds.length > 0) {
      await prisma.room.deleteMany({
        where: { id: { in: createdRoomIds } },
      });
    }
    if (createdTermIds.length > 0) {
      await prisma.term.deleteMany({
        where: { id: { in: createdTermIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.studentProfile.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });
  });

  describe('Pure scheduling helpers', () => {
    it('slotsOverlap detects overlapping vs non-overlapping and back-to-back slots', () => {
      // Exact same slot
      expect(
        slotsOverlap(
          { dayOfWeek: 1, startTime: '08:00', endTime: '09:00' },
          { dayOfWeek: 1, startTime: '08:00', endTime: '09:00' }
        )
      ).toBe(true);

      // Partial overlap
      expect(
        slotsOverlap(
          { dayOfWeek: 2, startTime: '08:30', endTime: '09:30' },
          { dayOfWeek: 2, startTime: '09:00', endTime: '10:00' }
        )
      ).toBe(true);

      // Containment
      expect(
        slotsOverlap(
          { dayOfWeek: 3, startTime: '08:00', endTime: '11:00' },
          { dayOfWeek: 3, startTime: '09:00', endTime: '10:00' }
        )
      ).toBe(true);

      // Back-to-back must NOT overlap
      expect(
        slotsOverlap(
          { dayOfWeek: 1, startTime: '09:00', endTime: '10:00' },
          { dayOfWeek: 1, startTime: '10:00', endTime: '11:00' }
        )
      ).toBe(false);

      // Different days with same time must NOT overlap
      expect(
        slotsOverlap(
          { dayOfWeek: 1, startTime: '08:00', endTime: '09:00' },
          { dayOfWeek: 2, startTime: '08:00', endTime: '09:00' }
        )
      ).toBe(false);
    });

    it('normalizeTimeSlot validates 24-hr HH:MM and startTime < endTime', () => {
      expect(normalizeTimeSlot('08:00', '09:00')).toEqual({
        startTime: '08:00',
        endTime: '09:00',
      });
      expect(normalizeTimeSlot(' 8:05 ', '10:30')).toEqual({
        startTime: '08:05',
        endTime: '10:30',
      });

      expect(() => normalizeTimeSlot('25:00', '26:00')).toThrow();
      expect(() => normalizeTimeSlot('08:60', '09:00')).toThrow();
      expect(() => normalizeTimeSlot('bad', '09:00')).toThrow();
      expect(() => normalizeTimeSlot('10:00', '10:00')).toThrow();
      expect(() => normalizeTimeSlot('11:00', '10:00')).toThrow();
    });
  });

  describe('RBAC guards across scheduling endpoints', () => {
    it('enforces 401 and 403 role boundaries on admin, teacher, and student schedule/room endpoints', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const teacherCookie = await authCookie('mr.moyo@edupulse.local');
      const studentCookie = await authCookie('student1@edupulse.local');

      // Admin rooms
      expect((await roomsGET(new Request('http://localhost/api/admin/rooms'))).status).toBe(401);
      expect(
        (
          await roomsGET(
            new Request('http://localhost/api/admin/rooms', { headers: { cookie: teacherCookie } })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await roomsGET(
            new Request('http://localhost/api/admin/rooms', { headers: { cookie: studentCookie } })
          )
        ).status
      ).toBe(403);

      // Admin schedule
      expect((await scheduleGET(new Request('http://localhost/api/admin/schedule'))).status).toBe(
        401
      );
      expect(
        (
          await scheduleGET(
            new Request('http://localhost/api/admin/schedule', {
              headers: { cookie: teacherCookie },
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await scheduleGET(
            new Request('http://localhost/api/admin/schedule', {
              headers: { cookie: studentCookie },
            })
          )
        ).status
      ).toBe(403);

      // Teacher schedule
      expect(
        (await teacherScheduleGET(new Request('http://localhost/api/teacher/schedule'))).status
      ).toBe(401);
      expect(
        (
          await teacherScheduleGET(
            new Request('http://localhost/api/teacher/schedule', {
              headers: { cookie: adminCookie },
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await teacherScheduleGET(
            new Request('http://localhost/api/teacher/schedule', {
              headers: { cookie: studentCookie },
            })
          )
        ).status
      ).toBe(403);

      // Student schedule
      expect(
        (await studentScheduleGET(new Request('http://localhost/api/student/schedule'))).status
      ).toBe(401);
      expect(
        (
          await studentScheduleGET(
            new Request('http://localhost/api/student/schedule', {
              headers: { cookie: adminCookie },
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await studentScheduleGET(
            new Request('http://localhost/api/student/schedule', {
              headers: { cookie: teacherCookie },
            })
          )
        ).status
      ).toBe(403);
    });
  });

  describe('Admin Rooms API (/api/admin/rooms)', () => {
    it('lists seeded rooms, creates and updates a room with audit logs, and blocks deactivating an in-use room (409 ROOM_IN_USE)', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');

      const listRes = await roomsGET(
        new Request('http://localhost/api/admin/rooms', { headers: { cookie: adminCookie } })
      );
      expect(listRes.status).toBe(200);
      const listData = await listRes.json();
      expect(listData.rooms.length).toBeGreaterThanOrEqual(4);
      const pri101 = listData.rooms.find((r: { code: string }) => r.code === 'PRI-101');
      expect(pri101).toBeDefined();

      // Cannot deactivate PRI-101 because it has active-term ScheduleSlots
      const deactivateInUseRes = await roomPATCH(
        new Request(`http://localhost/api/admin/rooms/${pri101.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ isActive: false }),
        }),
        { params: Promise.resolve({ roomId: pri101.id }) }
      );
      expect(deactivateInUseRes.status).toBe(409);
      expect((await deactivateInUseRes.json()).code).toBe('ROOM_IN_USE');

      // Create a fresh room
      const uniqueCode = `TMP-${Date.now().toString().slice(-5)}`;
      const createRes = await roomsPOST(
        new Request('http://localhost/api/admin/rooms', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            code: uniqueCode,
            name: 'Temporary Humanities Room',
            building: 'Arts Wing',
            capacity: 25,
          }),
        })
      );
      expect(createRes.status).toBe(201);
      const { room } = await createRes.json();
      createdRoomIds.push(room.id);
      expect(room.code).toBe(uniqueCode);
      expect(room.isActive).toBe(true);

      const createdAudit = await prisma.auditLog.findFirst({
        where: { action: 'ROOM_CREATED', entityId: room.id },
      });
      expect(createdAudit).not.toBeNull();

      // Deactivate and update unused room
      const patchRes = await roomPATCH(
        new Request(`http://localhost/api/admin/rooms/${room.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ capacity: 30, isActive: false }),
        }),
        { params: Promise.resolve({ roomId: room.id }) }
      );
      expect(patchRes.status).toBe(200);
      const patched = await patchRes.json();
      expect(patched.room.capacity).toBe(30);
      expect(patched.room.isActive).toBe(false);

      const updatedAudit = await prisma.auditLog.findFirst({
        where: { action: 'ROOM_UPDATED', entityId: room.id },
      });
      expect(updatedAudit).not.toBeNull();
    });
  });

  describe('Admin Schedule API (/api/admin/schedule)', () => {
    it('lists active-term slots with metadata, enforces all conflict/capacity/inactive guards, allows back-to-back slots, and deletes with audit log', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');

      // List active term slots
      const listRes = await scheduleGET(
        new Request('http://localhost/api/admin/schedule', { headers: { cookie: adminCookie } })
      );
      expect(listRes.status).toBe(200);
      const listData = await listRes.json();
      expect(listData.slots.length).toBeGreaterThanOrEqual(24);
      const sampleSlot = listData.slots[0];
      expect(sampleSlot.course).toBeDefined();
      expect(sampleSlot.course.teacher).toBeDefined();
      expect(sampleSlot.room).toBeDefined();

      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const mrMoyo = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.moyo@edupulse.local' },
      });
      const mrsNcube = await prisma.user.findUniqueOrThrow({
        where: { email: 'mrs.ncube@edupulse.local' },
      });
      const g6eMath = await prisma.course.findFirstOrThrow({
        where: { termId: activeTerm.id, code: 'G6E-MATH' },
      });
      const pri101 = await prisma.room.findUniqueOrThrow({ where: { code: 'PRI-101' } });
      const blkB2 = await prisma.room.findUniqueOrThrow({ where: { code: 'BLK-B2' } });

      // Create an inactive term & course for TERM_INACTIVE tests
      const pastTerm = await prisma.term.create({
        data: {
          name: `Test Past Term ${Date.now()}`,
          academicYear: 2025,
          termNumber: 9,
          startDate: new Date('2025-01-10T00:00:00.000Z'),
          endDate: new Date('2025-04-10T00:00:00.000Z'),
          isActive: false,
        },
      });
      createdTermIds.push(pastTerm.id);

      const pastCourse = await prisma.course.create({
        data: {
          code: `PAST-${Date.now().toString().slice(-4)}`,
          title: 'Past Term Course',
          department: 'Sciences',
          description: 'Past term',
          termId: pastTerm.id,
          teacherId: mrsNcube.id,
        },
      });
      createdCourseIds.push(pastCourse.id);

      const pastSlot = await prisma.scheduleSlot.create({
        data: {
          courseId: pastCourse.id,
          roomId: pri101.id,
          dayOfWeek: 1,
          startTime: '14:00',
          endTime: '15:00',
        },
      });
      createdSlotIds.push(pastSlot.id);

      // Filter GET by past termId
      const pastListRes = await scheduleGET(
        new Request(`http://localhost/api/admin/schedule?termId=${pastTerm.id}`, {
          headers: { cookie: adminCookie },
        })
      );
      expect(pastListRes.status).toBe(200);
      const pastListData = await pastListRes.json();
      expect(pastListData.slots.some((s: { id: string }) => s.id === pastSlot.id)).toBe(true);

      // 1) Creating slot on inactive term -> 409 TERM_INACTIVE
      const inactiveTermRes = await schedulePOST(
        new Request('http://localhost/api/admin/schedule', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            courseId: pastCourse.id,
            roomId: pri101.id,
            dayOfWeek: 2,
            startTime: '14:00',
            endTime: '15:00',
          }),
        })
      );
      expect(inactiveTermRes.status).toBe(409);
      expect((await inactiveTermRes.json()).code).toBe('TERM_INACTIVE');

      // 2) Deleting slot on inactive term -> 409 TERM_INACTIVE
      const deleteInactiveRes = await scheduleDELETE(
        new Request(`http://localhost/api/admin/schedule/${pastSlot.id}`, {
          method: 'DELETE',
          headers: { cookie: adminCookie },
        }),
        { params: Promise.resolve({ slotId: pastSlot.id }) }
      );
      expect(deleteInactiveRes.status).toBe(409);
      expect((await deleteInactiveRes.json()).code).toBe('TERM_INACTIVE');

      // Create an inactive room and a tiny room (capacity 2)
      const inactiveRoom = await prisma.room.create({
        data: {
          code: `INACT-${Date.now().toString().slice(-4)}`,
          name: 'Closed Lab',
          building: 'Old Block',
          capacity: 30,
          isActive: false,
        },
      });
      createdRoomIds.push(inactiveRoom.id);

      const tinyRoom = await prisma.room.create({
        data: {
          code: `TINY-${Date.now().toString().slice(-4)}`,
          name: 'Tiny Study Booth',
          building: 'Library',
          capacity: 2,
          isActive: true,
        },
      });
      createdRoomIds.push(tinyRoom.id);

      const spareRoom = await prisma.room.create({
        data: {
          code: `SPR-${Date.now().toString().slice(-4)}`,
          name: 'Spare Seminar Room',
          building: 'Main Block',
          capacity: 40,
          isActive: true,
        },
      });
      createdRoomIds.push(spareRoom.id);

      // 3) Inactive room -> 400 INACTIVE_ROOM
      const inactRoomRes = await schedulePOST(
        new Request('http://localhost/api/admin/schedule', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            courseId: g6eMath.id,
            roomId: inactiveRoom.id,
            dayOfWeek: 5,
            startTime: '14:00',
            endTime: '15:00',
          }),
        })
      );
      expect(inactRoomRes.status).toBe(400);
      expect((await inactRoomRes.json()).code).toBe('INACTIVE_ROOM');

      // 4) Room capacity exceeded (G6E-MATH has 4 students, tinyRoom capacity is 2) -> 409 ROOM_CAPACITY_EXCEEDED
      const tinyRoomRes = await schedulePOST(
        new Request('http://localhost/api/admin/schedule', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            courseId: g6eMath.id,
            roomId: tinyRoom.id,
            dayOfWeek: 5,
            startTime: '14:00',
            endTime: '15:00',
          }),
        })
      );
      expect(tinyRoomRes.status).toBe(409);
      expect((await tinyRoomRes.json()).code).toBe('ROOM_CAPACITY_EXCEEDED');

      // Create an active test course owned by mrsNcube (not teaching G6E)
      const spareCourse = await prisma.course.create({
        data: {
          code: `SPR-${Date.now().toString().slice(-4)}`,
          title: 'Extra Revision Seminar',
          department: 'Sciences',
          description: 'Test course',
          termId: activeTerm.id,
          teacherId: mrsNcube.id,
        },
      });
      createdCourseIds.push(spareCourse.id);

      // 5) Room overlap: PRI-101 is occupied Mon 08:00-09:00 by G6E-MATH
      const roomOverlapRes = await schedulePOST(
        new Request('http://localhost/api/admin/schedule', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            courseId: spareCourse.id,
            roomId: pri101.id,
            dayOfWeek: 1,
            startTime: '08:30',
            endTime: '09:30',
          }),
        })
      );
      expect(roomOverlapRes.status).toBe(409);
      expect((await roomOverlapRes.json()).code).toBe('SCHEDULE_CONFLICT');

      // 6) Teacher overlap: mrMoyo teaches G6E-MATH Mon 08:00-09:00; scheduling another course for mrMoyo in spareRoom at Mon 08:00-09:00 must fail
      const moyoExtraCourse = await prisma.course.create({
        data: {
          code: `MOYO-${Date.now().toString().slice(-4)}`,
          title: 'Moyo Extra Course',
          department: 'Primary Core',
          description: 'Test course',
          termId: activeTerm.id,
          teacherId: mrMoyo.id,
        },
      });
      createdCourseIds.push(moyoExtraCourse.id);

      const teacherOverlapRes = await schedulePOST(
        new Request('http://localhost/api/admin/schedule', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            courseId: moyoExtraCourse.id,
            roomId: spareRoom.id,
            dayOfWeek: 1,
            startTime: '08:15',
            endTime: '09:15',
          }),
        })
      );
      expect(teacherOverlapRes.status).toBe(409);
      expect((await teacherOverlapRes.json()).code).toBe('SCHEDULE_CONFLICT');

      // 7) Enrolled student overlap: enroll student1 (who has G6E-MATH Mon 08:00-09:00) into spareCourse (no slots yet)
      const student1 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student1@edupulse.local' },
      });
      const tempEnroll = await prisma.enrollment.create({
        data: { courseId: spareCourse.id, studentId: student1.id, status: 'ACTIVE' },
      });
      createdEnrollmentIds.push(tempEnroll.id);

      // Trying to schedule spareCourse in spareRoom at Mon 08:00-09:00 overlaps student1's G6E-MATH slot!
      const studentOverlapRes = await schedulePOST(
        new Request('http://localhost/api/admin/schedule', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            courseId: spareCourse.id,
            roomId: spareRoom.id,
            dayOfWeek: 1,
            startTime: '08:00',
            endTime: '09:00',
          }),
        })
      );
      expect(studentOverlapRes.status).toBe(409);
      expect((await studentOverlapRes.json()).code).toBe('SCHEDULE_CONFLICT');

      // 8) Back-to-back slot (PRI-101 has G6E-ENG Mon 09:00-10:00, so Mon 10:00-11:00 in PRI-101 must succeed!)
      // Also student1 is free Mon 10:00-11:00 and mrsNcube is free Mon 10:00-11:00 (let's verify: F2A-ENG is Mon 10:00-11:00, check who teaches F2A-ENG; use spareRoom & a free day/time if mrsNcube is busy)
      // Use day 5 11:00-12:00 then 12:00-13:00 in PRI-101 to test back-to-back cleanly without teacher overlap!
      const slot1Res = await schedulePOST(
        new Request('http://localhost/api/admin/schedule', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            courseId: spareCourse.id,
            roomId: pri101.id,
            dayOfWeek: 5,
            startTime: '11:00',
            endTime: '12:00',
          }),
        })
      );
      expect(slot1Res.status).toBe(201);
      const { slot: createdSlot1 } = await slot1Res.json();
      createdSlotIds.push(createdSlot1.id);

      const backToBackRes = await schedulePOST(
        new Request('http://localhost/api/admin/schedule', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            courseId: moyoExtraCourse.id,
            roomId: pri101.id,
            dayOfWeek: 5,
            startTime: '12:00',
            endTime: '13:00',
          }),
        })
      );
      expect(backToBackRes.status).toBe(201);
      const { slot: createdSlot2 } = await backToBackRes.json();
      createdSlotIds.push(createdSlot2.id);

      const createAudit = await prisma.auditLog.findFirst({
        where: { action: 'SCHEDULE_SLOT_CREATED', entityId: createdSlot2.id },
      });
      expect(createAudit).not.toBeNull();

      // 9) Delete active-term slot -> 200 + SCHEDULE_SLOT_DELETED audit log
      const deleteRes = await scheduleDELETE(
        new Request(`http://localhost/api/admin/schedule/${createdSlot2.id}`, {
          method: 'DELETE',
          headers: { cookie: adminCookie },
        }),
        { params: Promise.resolve({ slotId: createdSlot2.id }) }
      );
      expect(deleteRes.status).toBe(200);
      expect(await prisma.scheduleSlot.findUnique({ where: { id: createdSlot2.id } })).toBeNull();

      const deleteAudit = await prisma.auditLog.findFirst({
        where: { action: 'SCHEDULE_SLOT_DELETED', entityId: createdSlot2.id },
      });
      expect(deleteAudit).not.toBeNull();

      // Clean up temp enrollment before next tests
      await prisma.enrollment.delete({ where: { id: tempEnroll.id } });
      await prisma.scheduleSlot.delete({ where: { id: createdSlot1.id } });
      // Also avoid unused variable warning for blkB2
      expect(blkB2.code).toBe('BLK-B2');
    });
  });

  describe('Cross-cutting guards: Course teacher reassignment, Enrollment, and Relief teacher', () => {
    it('blocks reassigning a course to a teacher with an overlapping slot (409 SCHEDULE_CONFLICT) on PATCH /api/admin/courses/[courseId]', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const mrMoyo = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.moyo@edupulse.local' },
      });
      const mrsNcube = await prisma.user.findUniqueOrThrow({
        where: { email: 'mrs.ncube@edupulse.local' },
      });
      const spareRoom = await prisma.room.create({
        data: {
          code: `RSG-${Date.now().toString().slice(-4)}`,
          name: 'Reassignment Guard Room',
          building: 'Block C',
          capacity: 30,
          isActive: true,
        },
      });
      createdRoomIds.push(spareRoom.id);

      // G6E-MATH is taught by mrMoyo on Mon 08:00-09:00.
      // Create a course taught by mrsNcube at Mon 08:00-09:00.
      const ncubeCourse = await prisma.course.create({
        data: {
          code: `REAS-${Date.now().toString().slice(-4)}`,
          title: 'Reassign Test Subject',
          department: 'Sciences',
          description: 'Test',
          termId: activeTerm.id,
          teacherId: mrsNcube.id,
        },
      });
      createdCourseIds.push(ncubeCourse.id);

      const slot = await prisma.scheduleSlot.create({
        data: {
          courseId: ncubeCourse.id,
          roomId: spareRoom.id,
          dayOfWeek: 1,
          startTime: '08:00',
          endTime: '09:00',
        },
      });
      createdSlotIds.push(slot.id);

      // Try reassigning ncubeCourse to mrMoyo -> conflicts with G6E-MATH Mon 08:00-09:00
      const conflictRes = await coursePATCH(
        new Request(`http://localhost/api/admin/courses/${ncubeCourse.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ teacherId: mrMoyo.id }),
        }),
        { params: Promise.resolve({ courseId: ncubeCourse.id }) }
      );
      expect(conflictRes.status).toBe(409);
      expect((await conflictRes.json()).code).toBe('SCHEDULE_CONFLICT');
    });

    it('enforces STUDENT_NOT_ACTIVE, ROOM_CAPACITY_EXCEEDED, and SCHEDULE_CONFLICT on POST /api/admin/enrollments', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const mrsNcube = await prisma.user.findUniqueOrThrow({
        where: { email: 'mrs.ncube@edupulse.local' },
      });
      const student1 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student1@edupulse.local' },
      });
      const student5 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student5@edupulse.local' },
      });

      // 1) STUDENT_NOT_ACTIVE guard
      const suspendedStudent = await prisma.user.create({
        data: {
          email: `suspended.${Date.now()}@edupulse.local`,
          name: 'Suspended Scholar',
          passwordHash: 'hash',
          role: 'STUDENT',
          isActive: true,
          studentProfile: {
            create: {
              studentNumber: `ZIM-TEST-${Date.now().toString().slice(-5)}`,
              gradeLevel: 'FORM_2',
              academicStatus: 'SUSPENDED',
            },
          },
        },
      });
      createdUserIds.push(suspendedStudent.id);

      const f2aMath = await prisma.course.findFirstOrThrow({
        where: { termId: activeTerm.id, code: 'F2A-MATH' },
      });

      const suspendedRes = await enrollPOST(
        new Request('http://localhost/api/admin/enrollments', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ courseId: f2aMath.id, studentId: suspendedStudent.id }),
        })
      );
      expect(suspendedRes.status).toBe(409);
      expect((await suspendedRes.json()).code).toBe('STUDENT_NOT_ACTIVE');

      // 2) ROOM_CAPACITY_EXCEEDED guard on enrollment
      const cap1Room = await prisma.room.create({
        data: {
          code: `CAP1-${Date.now().toString().slice(-4)}`,
          name: '1-Seat Room',
          building: 'Block D',
          capacity: 1,
          isActive: true,
        },
      });
      createdRoomIds.push(cap1Room.id);

      const capCourse = await prisma.course.create({
        data: {
          code: `CAPC-${Date.now().toString().slice(-4)}`,
          title: '1-Seat Seminar',
          department: 'Sciences',
          description: 'Capacity test',
          termId: activeTerm.id,
          teacherId: mrsNcube.id,
        },
      });
      createdCourseIds.push(capCourse.id);

      const capSlot = await prisma.scheduleSlot.create({
        data: {
          courseId: capCourse.id,
          roomId: cap1Room.id,
          dayOfWeek: 5,
          startTime: '14:00',
          endTime: '15:00',
        },
      });
      createdSlotIds.push(capSlot.id);

      // First student fits
      const firstEnrollRes = await enrollPOST(
        new Request('http://localhost/api/admin/enrollments', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ courseId: capCourse.id, studentId: student1.id }),
        })
      );
      expect(firstEnrollRes.status).toBe(200);
      const firstEnrollmentId = (await firstEnrollRes.json()).enrollment.id;
      createdEnrollmentIds.push(firstEnrollmentId);

      try {
        // Re-enrolling already ACTIVE student1 must still succeed
        const idempotentRes = await enrollPOST(
          new Request('http://localhost/api/admin/enrollments', {
            method: 'POST',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify({ courseId: capCourse.id, studentId: student1.id }),
          })
        );
        expect(idempotentRes.status).toBe(200);

        // Second student exceeds capacity -> 409 ROOM_CAPACITY_EXCEEDED
        const secondEnrollRes = await enrollPOST(
          new Request('http://localhost/api/admin/enrollments', {
            method: 'POST',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify({ courseId: capCourse.id, studentId: student5.id }),
          })
        );
        expect(secondEnrollRes.status).toBe(409);
        expect((await secondEnrollRes.json()).code).toBe('ROOM_CAPACITY_EXCEEDED');
      } finally {
        await prisma.enrollment.deleteMany({ where: { id: firstEnrollmentId } });
      }

      // 3) SCHEDULE_CONFLICT guard on enrollment: student1 has G6E-MATH Mon 08:00-09:00, so enrolling in F2A-MATH (Mon 08:00-09:00) must fail
      const conflictEnrollRes = await enrollPOST(
        new Request('http://localhost/api/admin/enrollments', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ courseId: f2aMath.id, studentId: student1.id }),
        })
      );
      expect(conflictEnrollRes.status).toBe(409);
      expect((await conflictEnrollRes.json()).code).toBe('SCHEDULE_CONFLICT');
    });

    it('assertReliefTeacherHasNoConflict handles both courseId-specific and full-schedule (courseId=null) checks', async () => {
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const mrMoyo = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.moyo@edupulse.local' },
      });
      const mrsNcube = await prisma.user.findUniqueOrThrow({
        where: { email: 'mrs.ncube@edupulse.local' },
      });
      const spareRoom = await prisma.room.create({
        data: {
          code: `RLF-${Date.now().toString().slice(-4)}`,
          name: 'Relief Test Room',
          building: 'Block E',
          capacity: 30,
          isActive: true,
        },
      });
      createdRoomIds.push(spareRoom.id);

      // Create two courses for a temporary requester teacher:
      // Course A: Mon 08:00-09:00 (overlaps mrMoyo's G6E-MATH Mon 08:00-09:00)
      // Course B: Fri 15:00-16:00 (no overlap with mrMoyo)
      const reqTeacher = await prisma.user.create({
        data: {
          email: `req.teacher.${Date.now()}@edupulse.local`,
          name: 'Temp Requester Teacher',
          passwordHash: 'hash',
          role: 'TEACHER',
          isActive: true,
        },
      });
      createdUserIds.push(reqTeacher.id);

      const courseA = await prisma.course.create({
        data: {
          code: `RLFA-${Date.now().toString().slice(-4)}`,
          title: 'Relief Course A',
          department: 'Sciences',
          description: 'Overlaps Moyo',
          termId: activeTerm.id,
          teacherId: reqTeacher.id,
        },
      });
      const courseB = await prisma.course.create({
        data: {
          code: `RLFB-${Date.now().toString().slice(-4)}`,
          title: 'Relief Course B',
          department: 'Sciences',
          description: 'Free for Moyo',
          termId: activeTerm.id,
          teacherId: reqTeacher.id,
        },
      });
      createdCourseIds.push(courseA.id, courseB.id);

      const slotA = await prisma.scheduleSlot.create({
        data: {
          courseId: courseA.id,
          roomId: spareRoom.id,
          dayOfWeek: 1,
          startTime: '08:00',
          endTime: '09:00',
        },
      });
      const slotB = await prisma.scheduleSlot.create({
        data: {
          courseId: courseB.id,
          roomId: spareRoom.id,
          dayOfWeek: 5,
          startTime: '15:00',
          endTime: '16:00',
        },
      });
      createdSlotIds.push(slotA.id, slotB.id);

      // courseId === courseB: mrMoyo does NOT teach Fri 15:00-16:00 -> succeeds even though courseA overlaps!
      await expect(
        assertReliefTeacherHasNoConflict(prisma, mrMoyo.id, reqTeacher.id, activeTerm.id, courseB.id)
      ).resolves.toBeUndefined();

      // courseId === courseA: mrMoyo teaches Mon 08:00-09:00 -> rejects!
      await expect(
        assertReliefTeacherHasNoConflict(prisma, mrMoyo.id, reqTeacher.id, activeTerm.id, courseA.id)
      ).rejects.toMatchObject({ status: 409, code: 'SCHEDULE_CONFLICT' });

      // courseId === null: checks ALL active-term slots of reqTeacher against mrMoyo -> rejects due to courseA!
      await expect(
        assertReliefTeacherHasNoConflict(prisma, mrMoyo.id, reqTeacher.id, activeTerm.id, null)
      ).rejects.toMatchObject({ status: 409, code: 'SCHEDULE_CONFLICT' });

      // Create a completely free substitute teacher -> succeeds for courseId === null
      const freeSub = await prisma.user.create({
        data: {
          email: `free.sub.${Date.now()}@edupulse.local`,
          name: 'Free Relief Teacher',
          passwordHash: 'hash',
          role: 'TEACHER',
          isActive: true,
        },
      });
      createdUserIds.push(freeSub.id);
      await expect(
        assertReliefTeacherHasNoConflict(prisma, freeSub.id, reqTeacher.id, activeTerm.id, null)
      ).resolves.toBeUndefined();

      expect(mrsNcube.id).toBeTruthy();
    });
  });

  describe('Teacher & Student Weekly Timetable APIs', () => {
    it('GET /api/teacher/schedule returns owned slots (isReliefCoverage=false) plus today-active APPROVED TEACHER_LEAVE relief slots (isReliefCoverage=true)', async () => {
      const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@edupulse.local' } });
      const mrMoyo = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.moyo@edupulse.local' },
      });
      const mrsNcube = await prisma.user.findUniqueOrThrow({
        where: { email: 'mrs.ncube@edupulse.local' },
      });
      const mrsNcubeCookie = await authCookie('mrs.ncube@edupulse.local');

      const todayUtc = new Date().toISOString().slice(0, 10);
      const yesterdayUtc = new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);
      const twoDaysAgoUtc = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString().slice(0, 10);

      const g6eMath = await prisma.course.findFirstOrThrow({
        where: { code: 'G6E-MATH', term: { isActive: true } },
      });
      const g6eEng = await prisma.course.findFirstOrThrow({
        where: { code: 'G6E-ENG', term: { isActive: true } },
      });

      // Active APPROVED leave for today covering only G6E-MATH
      const activeLeave = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'APPROVED',
          requesterId: mrMoyo.id,
          courseId: g6eMath.id,
          leaveStartDate: yesterdayUtc,
          leaveEndDate: todayUtc,
          substituteTeacherId: mrsNcube.id,
          reason: 'Workshop relief coverage',
          reviewedById: admin.id,
          reviewedAt: new Date(),
        },
      });
      createdApprovalIds.push(activeLeave.id);

      // Expired APPROVED leave (should NOT appear)
      const expiredLeave = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'APPROVED',
          requesterId: mrMoyo.id,
          courseId: g6eEng.id,
          leaveStartDate: twoDaysAgoUtc,
          leaveEndDate: yesterdayUtc,
          substituteTeacherId: mrsNcube.id,
          reason: 'Expired leave',
          reviewedById: admin.id,
          reviewedAt: new Date(),
        },
      });
      createdApprovalIds.push(expiredLeave.id);

      const res = await teacherScheduleGET(
        new Request('http://localhost/api/teacher/schedule', {
          headers: { cookie: mrsNcubeCookie },
        })
      );
      expect(res.status).toBe(200);
      const data = await res.json();

      const ownedSlots = data.slots.filter(
        (s: { isReliefCoverage: boolean }) => !s.isReliefCoverage
      );
      const reliefSlots = data.slots.filter(
        (s: { isReliefCoverage: boolean }) => s.isReliefCoverage
      );

      expect(ownedSlots.length).toBeGreaterThan(0);
      expect(ownedSlots.every((s: { course: { teacherId: string } }) => s.course.teacherId === mrsNcube.id)).toBe(true);

      // G6E-MATH has 2 slots; G6E-ENG must NOT be in reliefSlots because expiredLeave ended yesterday
      expect(reliefSlots.length).toBe(2);
      expect(
        reliefSlots.every((s: { courseId: string; isReliefCoverage: boolean }) => s.courseId === g6eMath.id && s.isReliefCoverage === true)
      ).toBe(true);

      // Also verify courseId=null on APPROVED TEACHER_LEAVE covers ALL active-term courses owned by requester
      const mrChikwanda = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.chikwanda@edupulse.local' },
      });
      const fullLeave = await prisma.approvalRequest.create({
        data: {
          type: 'TEACHER_LEAVE',
          status: 'APPROVED',
          requesterId: mrChikwanda.id,
          courseId: null,
          leaveStartDate: todayUtc,
          leaveEndDate: todayUtc,
          substituteTeacherId: mrsNcube.id,
          reason: 'Full day relief coverage',
          reviewedById: admin.id,
          reviewedAt: new Date(),
        },
      });
      createdApprovalIds.push(fullLeave.id);

      const chikwandaCourseSlots = await prisma.scheduleSlot.count({
        where: { course: { teacherId: mrChikwanda.id, term: { isActive: true } } },
      });
      expect(chikwandaCourseSlots).toBeGreaterThan(0);

      const resFull = await teacherScheduleGET(
        new Request('http://localhost/api/teacher/schedule', {
          headers: { cookie: mrsNcubeCookie },
        })
      );
      expect(resFull.status).toBe(200);
      const dataFull = await resFull.json();
      const reliefSlotsFull = dataFull.slots.filter(
        (s: { isReliefCoverage: boolean }) => s.isReliefCoverage
      );
      expect(reliefSlotsFull.length).toBe(2 + chikwandaCourseSlots);
    });

    it('GET /api/student/schedule returns only active-term slots for courses with ACTIVE enrollment', async () => {
      const student1Cookie = await authCookie('student1@edupulse.local');
      const student1 = await prisma.user.findUniqueOrThrow({
        where: { email: 'student1@edupulse.local' },
      });

      const activeEnrollments = await prisma.enrollment.findMany({
        where: {
          studentId: student1.id,
          status: 'ACTIVE',
          course: { term: { isActive: true } },
        },
        select: { courseId: true },
      });
      const expectedCourseIds = new Set(activeEnrollments.map((e) => e.courseId));

      const res = await studentScheduleGET(
        new Request('http://localhost/api/student/schedule', {
          headers: { cookie: student1Cookie },
        })
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.slots.length).toBe(6); // 3 Grade 6 East courses * 2 slots each
      expect(
        data.slots.every((s: { courseId: string }) => expectedCourseIds.has(s.courseId))
      ).toBe(true);
      expect(data.slots[0].room).toBeDefined();
      expect(data.slots[0].course.teacher).toBeDefined();

      // Verify DROPPED enrollment slots are excluded
      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const mrsNcube = await prisma.user.findUniqueOrThrow({
        where: { email: 'mrs.ncube@edupulse.local' },
      });
      const spareRoom = await prisma.room.create({
        data: {
          code: `STDS-${Date.now().toString().slice(-4)}`,
          name: 'Student Schedule Drop Room',
          building: 'Block F',
          capacity: 25,
          isActive: true,
        },
      });
      createdRoomIds.push(spareRoom.id);

      const droppedCourse = await prisma.course.create({
        data: {
          code: `DRPC-${Date.now().toString().slice(-4)}`,
          title: 'Dropped Course',
          department: 'Sciences',
          description: 'Test',
          termId: activeTerm.id,
          teacherId: mrsNcube.id,
        },
      });
      createdCourseIds.push(droppedCourse.id);

      const droppedSlot = await prisma.scheduleSlot.create({
        data: {
          courseId: droppedCourse.id,
          roomId: spareRoom.id,
          dayOfWeek: 5,
          startTime: '16:00',
          endTime: '17:00',
        },
      });
      createdSlotIds.push(droppedSlot.id);

      const droppedEnroll = await prisma.enrollment.create({
        data: {
          courseId: droppedCourse.id,
          studentId: student1.id,
          status: 'DROPPED',
          droppedAt: new Date(),
        },
      });
      createdEnrollmentIds.push(droppedEnroll.id);

      const resAfterDropped = await studentScheduleGET(
        new Request('http://localhost/api/student/schedule', {
          headers: { cookie: student1Cookie },
        })
      );
      expect(resAfterDropped.status).toBe(200);
      const dataAfterDropped = await resAfterDropped.json();
      expect(dataAfterDropped.slots.length).toBe(6);
      expect(
        dataAfterDropped.slots.some((s: { courseId: string }) => s.courseId === droppedCourse.id)
      ).toBe(false);
    });
  });
});
