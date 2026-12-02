import type { Prisma, PrismaClient } from '@prisma/client';
import { DomainError } from '@/lib/auth/guards';

export type SchedulingDbClient = PrismaClient | Prisma.TransactionClient;

export interface TimeSlotLike {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export const SCHEDULE_SLOT_INCLUDE = {
  course: {
    select: {
      id: true,
      code: true,
      title: true,
      subjectName: true,
      department: true,
      termId: true,
      teacherId: true,
      schoolClassId: true,
      term: {
        select: { id: true, name: true, isActive: true },
      },
      teacher: {
        select: { id: true, name: true, email: true },
      },
      schoolClass: {
        select: { id: true, name: true, division: true, level: true, stream: true },
      },
    },
  },
  room: {
    select: {
      id: true,
      code: true,
      name: true,
      building: true,
      capacity: true,
      isActive: true,
    },
  },
} as const;

function parseTimeToMinutes(raw: string): { normalized: string; minutes: number } {
  const trimmed = raw.trim();
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (!match) {
    throw new DomainError(
      400,
      'VALIDATION_ERROR',
      `Invalid 24-hour time "${raw}"; expected HH:MM`
    );
  }
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  return {
    normalized: `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`,
    minutes: hours * 60 + mins,
  };
}

export function normalizeTimeSlot(
  startTime: string,
  endTime: string
): { startTime: string; endTime: string } {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (start.minutes >= end.minutes) {
    throw new DomainError(
      400,
      'VALIDATION_ERROR',
      'startTime must be strictly earlier than endTime'
    );
  }
  return {
    startTime: start.normalized,
    endTime: end.normalized,
  };
}

export function slotsOverlap(a: TimeSlotLike, b: TimeSlotLike): boolean {
  if (a.dayOfWeek !== b.dayOfWeek) {
    return false;
  }
  const aStart = parseTimeToMinutes(a.startTime).minutes;
  const aEnd = parseTimeToMinutes(a.endTime).minutes;
  const bStart = parseTimeToMinutes(b.startTime).minutes;
  const bEnd = parseTimeToMinutes(b.endTime).minutes;
  return aStart < bEnd && bStart < aEnd;
}

function findFirstOverlap<T extends TimeSlotLike, U extends TimeSlotLike>(
  left: T[],
  right: U[]
): { left: T; right: U } | null {
  for (const l of left) {
    for (const r of right) {
      if (slotsOverlap(l, r)) {
        return { left: l, right: r };
      }
    }
  }
  return null;
}

export async function assertNoScheduleConflictForSlot(
  db: SchedulingDbClient,
  input: {
    courseId: string;
    roomId: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    excludeSlotId?: string;
  }
): Promise<void> {
  if (!Number.isInteger(input.dayOfWeek) || input.dayOfWeek < 1 || input.dayOfWeek > 6) {
    throw new DomainError(
      400,
      'VALIDATION_ERROR',
      'dayOfWeek must be an integer between 1 and 6 (Mon–Sat)'
    );
  }

  const { startTime, endTime } = normalizeTimeSlot(input.startTime, input.endTime);

  const [course, room] = await Promise.all([
    db.course.findUnique({
      where: { id: input.courseId },
      select: {
        id: true,
        code: true,
        termId: true,
        teacherId: true,
        term: { select: { id: true, name: true, isActive: true } },
        enrollments: {
          where: { status: 'ACTIVE' },
          select: { studentId: true },
        },
      },
    }),
    db.room.findUnique({
      where: { id: input.roomId },
      select: { id: true, code: true, name: true, capacity: true, isActive: true },
    }),
  ]);

  if (!course) {
    throw new DomainError(404, 'NOT_FOUND', 'Course not found');
  }
  if (!course.term.isActive) {
    throw new DomainError(
      409,
      'TERM_INACTIVE',
      'Schedule slots can only be created for active-term courses'
    );
  }
  if (!room) {
    throw new DomainError(404, 'NOT_FOUND', 'Room not found');
  }
  if (!room.isActive) {
    throw new DomainError(400, 'INACTIVE_ROOM', 'Cannot schedule a slot in an inactive room');
  }

  const enrolledStudentIds = course.enrollments.map((e) => e.studentId);
  if (enrolledStudentIds.length > room.capacity) {
    throw new DomainError(
      409,
      'ROOM_CAPACITY_EXCEEDED',
      `Room ${room.code} capacity (${room.capacity}) is smaller than active enrollment (${enrolledStudentIds.length})`
    );
  }

  const candidateSlots = await db.scheduleSlot.findMany({
    where: {
      dayOfWeek: input.dayOfWeek,
      ...(input.excludeSlotId ? { id: { not: input.excludeSlotId } } : {}),
      course: { termId: course.termId },
    },
    select: {
      id: true,
      courseId: true,
      roomId: true,
      dayOfWeek: true,
      startTime: true,
      endTime: true,
      course: {
        select: {
          id: true,
          code: true,
          teacherId: true,
          ...(enrolledStudentIds.length > 0
            ? {
                enrollments: {
                  where: {
                    status: 'ACTIVE',
                    studentId: { in: enrolledStudentIds },
                  },
                  select: { studentId: true },
                  take: 1,
                },
              }
            : {}),
        },
      },
    },
  });

  const targetSlot = { dayOfWeek: input.dayOfWeek, startTime, endTime };
  for (const existing of candidateSlots) {
    if (!slotsOverlap(targetSlot, existing)) {
      continue;
    }
    if (existing.roomId === room.id) {
      throw new DomainError(
        409,
        'SCHEDULE_CONFLICT',
        `Room ${room.code} is already booked (${existing.startTime}–${existing.endTime})`
      );
    }
    if (existing.course.teacherId === course.teacherId) {
      throw new DomainError(
        409,
        'SCHEDULE_CONFLICT',
        `Assigned teacher already teaches ${existing.course.code} (${existing.startTime}–${existing.endTime})`
      );
    }
    if ('enrollments' in existing.course && existing.course.enrollments.length > 0) {
      throw new DomainError(
        409,
        'SCHEDULE_CONFLICT',
        `Enrolled students already have ${existing.course.code} (${existing.startTime}–${existing.endTime})`
      );
    }
  }
}

export async function assertStudentCanEnrollInCourse(
  db: SchedulingDbClient,
  studentId: string,
  courseId: string
): Promise<void> {
  const [student, course] = await Promise.all([
    db.user.findUnique({
      where: { id: studentId },
      select: {
        id: true,
        isActive: true,
        studentProfile: { select: { academicStatus: true } },
      },
    }),
    db.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        code: true,
        termId: true,
        scheduleSlots: {
          select: {
            dayOfWeek: true,
            startTime: true,
            endTime: true,
            room: { select: { capacity: true } },
          },
        },
        enrollments: {
          where: { status: 'ACTIVE' },
          select: { studentId: true },
        },
      },
    }),
  ]);

  if (!student) {
    throw new DomainError(404, 'NOT_FOUND', 'Student user not found');
  }
  if (!course) {
    throw new DomainError(404, 'NOT_FOUND', 'Course not found');
  }

  if (!student.isActive) {
    throw new DomainError(
      409,
      'STUDENT_NOT_ACTIVE',
      'Student account is inactive; only active students can enroll'
    );
  }

  if (student.studentProfile && student.studentProfile.academicStatus !== 'ACTIVE') {
    throw new DomainError(
      409,
      'STUDENT_NOT_ACTIVE',
      `Student academic status is ${student.studentProfile.academicStatus}; only ACTIVE students can enroll`
    );
  }

  if (course.scheduleSlots.length === 0) {
    return;
  }

  const alreadyActivelyEnrolled = course.enrollments.some((e) => e.studentId === studentId);
  const minCapacity = Math.min(...course.scheduleSlots.map((slot) => slot.room.capacity));
  if (!alreadyActivelyEnrolled && course.enrollments.length >= minCapacity) {
    throw new DomainError(
      409,
      'ROOM_CAPACITY_EXCEEDED',
      `Course ${course.code} has reached its scheduled room capacity (${minCapacity})`
    );
  }

  const studentOtherSlots = await db.scheduleSlot.findMany({
    where: {
      courseId: { not: course.id },
      course: {
        termId: course.termId,
        enrollments: {
          some: {
            studentId,
            status: 'ACTIVE',
          },
        },
      },
    },
    select: {
      dayOfWeek: true,
      startTime: true,
      endTime: true,
      course: { select: { code: true } },
    },
  });

  const overlap = findFirstOverlap(course.scheduleSlots, studentOtherSlots);
  if (overlap) {
    throw new DomainError(
      409,
      'SCHEDULE_CONFLICT',
      `Student timetable conflicts with ${overlap.right.course.code} (${overlap.right.startTime}–${overlap.right.endTime})`
    );
  }
}

export async function assertTeacherReassignmentHasNoConflict(
  db: SchedulingDbClient,
  courseId: string,
  newTeacherId: string
): Promise<void> {
  const course = await db.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      termId: true,
      scheduleSlots: {
        select: { dayOfWeek: true, startTime: true, endTime: true },
      },
    },
  });

  if (!course) {
    throw new DomainError(404, 'NOT_FOUND', 'Course not found');
  }
  if (course.scheduleSlots.length === 0) {
    return;
  }

  const teacherSlots = await db.scheduleSlot.findMany({
    where: {
      course: {
        termId: course.termId,
        teacherId: newTeacherId,
        id: { not: courseId },
      },
    },
    select: {
      dayOfWeek: true,
      startTime: true,
      endTime: true,
      course: { select: { code: true } },
    },
  });

  const overlap = findFirstOverlap(course.scheduleSlots, teacherSlots);
  if (overlap) {
    throw new DomainError(
      409,
      'SCHEDULE_CONFLICT',
      `Target teacher already teaches ${overlap.right.course.code} (${overlap.right.startTime}–${overlap.right.endTime})`
    );
  }
}

export async function assertReliefTeacherHasNoConflict(
  db: SchedulingDbClient,
  substituteTeacherId: string,
  requesterId: string,
  termId: string,
  courseId: string | null,
  leaveStartDate?: string | null,
  leaveEndDate?: string | null
): Promise<void> {
  const slotsToCover = await db.scheduleSlot.findMany({
    where:
      courseId !== null
        ? { courseId, course: { termId } }
        : { course: { termId, teacherId: requesterId } },
    select: {
      dayOfWeek: true,
      startTime: true,
      endTime: true,
    },
  });

  if (slotsToCover.length === 0) {
    return;
  }

  const substituteSlots = await db.scheduleSlot.findMany({
    where: {
      course: {
        termId,
        teacherId: substituteTeacherId,
      },
    },
    select: {
      dayOfWeek: true,
      startTime: true,
      endTime: true,
      course: { select: { code: true } },
    },
  });

  const overlap = findFirstOverlap(slotsToCover, substituteSlots);
  if (overlap) {
    throw new DomainError(
      409,
      'SCHEDULE_CONFLICT',
      `Relief teacher already teaches ${overlap.right.course.code} (${overlap.right.startTime}–${overlap.right.endTime})`
    );
  }

  if (leaveStartDate && leaveEndDate) {
    const concurrentLeaves = await db.approvalRequest.findMany({
      where: {
        type: 'TEACHER_LEAVE',
        status: 'APPROVED',
        substituteTeacherId,
        leaveStartDate: { lte: leaveEndDate },
        leaveEndDate: { gte: leaveStartDate },
      },
      select: {
        requesterId: true,
        courseId: true,
      },
    });

    if (concurrentLeaves.length > 0) {
      const concurrentSlots = await db.scheduleSlot.findMany({
        where: {
          OR: concurrentLeaves.map((leave) =>
            leave.courseId !== null
              ? { courseId: leave.courseId, course: { termId } }
              : { course: { termId, teacherId: leave.requesterId } }
          ),
        },
        select: {
          dayOfWeek: true,
          startTime: true,
          endTime: true,
          course: { select: { code: true } },
        },
      });

      const reliefOverlap = findFirstOverlap(slotsToCover, concurrentSlots);
      if (reliefOverlap) {
        throw new DomainError(
          409,
          'SCHEDULE_CONFLICT',
          `Relief teacher is already covering ${reliefOverlap.right.course.code} (${reliefOverlap.right.startTime}–${reliefOverlap.right.endTime}) on overlapping leave dates`
        );
      }
    }
  }
}
