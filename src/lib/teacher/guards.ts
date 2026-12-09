import { DomainError } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { getSchoolDateString } from '@/lib/time/schoolTime';

export interface OwnedCourseRecord {
  id: string;
  code: string;
  title: string;
  department: string;
  description: string;
  termId: string;
  teacherId: string;
  schoolClassId: string | null;
  createdAt: Date;
  isReliefCoverage: boolean;
  schoolClass: {
    id: string;
    name: string;
    level: string;
    division: string;
    stream: string;
  } | null;
  term: {
    id: string;
    name: string;
    startDate: Date;
    endDate: Date;
    isActive: boolean;
  };
  teacher: {
    id: string;
    name: string;
    email: string;
  };
}

export interface RequireOwnedCourseOptions {
  requireActiveTerm?: boolean;
  now?: Date;
}

/**
 * Ensures the given course exists, is owned by (or actively relief-covered by)
 * the requesting teacher, and (when requireActiveTerm is true) belongs to an active term.
 */
export async function requireOwnedCourse(
  courseId: string,
  teacherId: string,
  opts?: RequireOwnedCourseOptions
): Promise<OwnedCourseRecord> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      code: true,
      title: true,
      department: true,
      description: true,
      termId: true,
      teacherId: true,
      schoolClassId: true,
      createdAt: true,
      schoolClass: {
        select: {
          id: true,
          name: true,
          level: true,
          division: true,
          stream: true,
        },
      },
      term: {
        select: {
          id: true,
          name: true,
          startDate: true,
          endDate: true,
          isActive: true,
        },
      },
      teacher: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  if (!course) {
    throw new DomainError(404, 'NOT_FOUND', 'Course was not found');
  }

  let isReliefCoverage = false;
  if (course.teacherId !== teacherId) {
    if (!course.term.isActive) {
      throw new DomainError(403, 'FORBIDDEN', 'You do not have access to this course');
    }

    const todayUtc = getSchoolDateString(opts?.now ?? new Date());
    const reliefApproval = await prisma.approvalRequest.findFirst({
      where: {
        type: 'TEACHER_LEAVE',
        status: 'APPROVED',
        substituteTeacherId: teacherId,
        leaveStartDate: { lte: todayUtc },
        leaveEndDate: { gte: todayUtc },
        OR: [
          { courseId: course.id },
          { courseId: null, requesterId: course.teacherId },
        ],
      },
      select: { id: true },
    });

    if (!reliefApproval) {
      throw new DomainError(403, 'FORBIDDEN', 'You do not have access to this course');
    }

    isReliefCoverage = true;
  }

  if (opts?.requireActiveTerm && !course.term.isActive) {
    throw new DomainError(
      409,
      'TERM_INACTIVE',
      'Course belongs to an inactive term and is read-only'
    );
  }

  return {
    ...course,
    isReliefCoverage,
  };
}

export interface OwnedClassRecord {
  id: string;
  name: string;
  level: string;
  division: string;
  stream: string;
  termId: string;
  classTeacherId: string;
  capacity: number;
  term: {
    id: string;
    name: string;
    academicYear: number;
    termNumber: number;
    startDate: Date;
    endDate: Date;
    isActive: boolean;
  };
  classTeacher: {
    id: string;
    name: string;
    email: string;
  };
}

/**
 * Ensures the given SchoolClass exists and is assigned to the requesting Class Teacher.
 */
export async function requireClassTeacher(
  classId: string,
  teacherId: string,
  opts?: RequireOwnedCourseOptions
): Promise<OwnedClassRecord> {
  const schoolClass = await prisma.schoolClass.findUnique({
    where: { id: classId },
    select: {
      id: true,
      name: true,
      level: true,
      division: true,
      stream: true,
      termId: true,
      classTeacherId: true,
      capacity: true,
      term: {
        select: {
          id: true,
          name: true,
          academicYear: true,
          termNumber: true,
          startDate: true,
          endDate: true,
          isActive: true,
        },
      },
      classTeacher: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  if (!schoolClass) {
    throw new DomainError(404, 'NOT_FOUND', 'School class was not found');
  }

  if (schoolClass.classTeacherId !== teacherId) {
    throw new DomainError(
      403,
      'FORBIDDEN',
      'You are not the assigned class teacher for this class'
    );
  }

  if (opts?.requireActiveTerm && !schoolClass.term.isActive) {
    throw new DomainError(
      409,
      'TERM_INACTIVE',
      'Class belongs to an inactive term and is read-only'
    );
  }

  return schoolClass;
}
