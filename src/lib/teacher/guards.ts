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
