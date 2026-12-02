import type { Prisma } from '@prisma/client';
import { DomainError } from '@/lib/auth/guards';

export const ELIGIBLE_SUBJECT_CHANGE_LEVELS = new Set([
  'FORM_3',
  'FORM_4',
  'FORM_5',
  'FORM_6',
]);

export const APPROVAL_REQUEST_INCLUDE = {
  requester: {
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
          academicStatus: true,
        },
      },
    },
  },
  course: {
    select: {
      id: true,
      code: true,
      title: true,
      subjectName: true,
      department: true,
      isCompulsory: true,
      termId: true,
      schoolClassId: true,
      teacherId: true,
      term: {
        select: { id: true, name: true, isActive: true },
      },
      schoolClass: {
        select: { id: true, name: true, level: true },
      },
      teacher: {
        select: { id: true, name: true, email: true },
      },
    },
  },
  targetClass: {
    select: {
      id: true,
      name: true,
      level: true,
      division: true,
      stream: true,
      capacity: true,
      termId: true,
      term: {
        select: { id: true, name: true, isActive: true },
      },
      _count: {
        select: {
          placements: { where: { status: 'ACTIVE' } },
        },
      },
    },
  },
  substituteTeacher: {
    select: {
      id: true,
      name: true,
      email: true,
      isActive: true,
    },
  },
  reviewedBy: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
} satisfies Prisma.ApprovalRequestInclude;

/**
 * Validates a strict YYYY-MM-DD string as a real UTC calendar date.
 */
export function parseCalendarDate(raw: string, fieldName: string): string {
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new DomainError(
      400,
      'VALIDATION_ERROR',
      `${fieldName} must be in YYYY-MM-DD format`
    );
  }
  const [y, m, d] = trimmed.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(utcDate.getTime()) ||
    utcDate.toISOString().slice(0, 10) !== trimmed
  ) {
    throw new DomainError(
      400,
      'VALIDATION_ERROR',
      `${fieldName} is not a valid calendar date`
    );
  }
  return trimmed;
}
