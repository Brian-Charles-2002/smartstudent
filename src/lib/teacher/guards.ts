import { DomainError } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export interface OwnedCourseRecord {
  id: string;
  code: string;
  title: string;
  department: string;
  description: string;
  termId: string;
  teacherId: string;
  createdAt: Date;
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
}

/**
 * Ensures the given course exists, is owned by the requesting teacher,
 * and (when requireActiveTerm is true) belongs to an active term.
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
      createdAt: true,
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

  if (course.teacherId !== teacherId) {
    throw new DomainError(403, 'FORBIDDEN', 'You do not have access to this course');
  }

  if (opts?.requireActiveTerm && !course.term.isActive) {
    throw new DomainError(
      409,
      'TERM_INACTIVE',
      'Course belongs to an inactive term and is read-only'
    );
  }

  return course;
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
