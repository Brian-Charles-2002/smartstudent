import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { DomainError } from '@/lib/auth/guards';
import { SchoolSummarySchema, type SchoolSummary } from '@/lib/ai/schemas';
import { GRADE_LEVELS } from '@/lib/analytics/zimsecGrading';
import { prisma } from '@/lib/db';

const GRADE_LEVEL_OR_GRADUATED = [...GRADE_LEVELS, 'GRADUATED'] as const;
const ACADEMIC_STATUSES = ['ACTIVE', 'SUSPENDED', 'WITHDRAWN', 'TRANSFERRED', 'GRADUATED'] as const;

function optionalNullableString(maxLen: number) {
  return z.preprocess(
    (val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      if (typeof val === 'string') {
        const trimmed = val.trim();
        return trimmed.length === 0 ? null : trimmed;
      }
      return val;
    },
    z.string().max(maxLen).nullable().optional()
  );
}

const optionalNullableEmail = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim().toLowerCase();
      return trimmed.length === 0 ? null : trimmed;
    }
    return val;
  },
  z.string().email('Valid guardian email is required').nullable().optional()
);

export const studentProfileCreateSchema = z.object({
  studentNumber: z.string().trim().min(1, 'studentNumber is required').max(64),
  gradeLevel: z.enum(GRADE_LEVEL_OR_GRADUATED),
  scholarType: z.enum(['DAY', 'BOARDING']).optional().default('DAY'),
  boardingHouse: optionalNullableString(100),
  guardianName: optionalNullableString(120),
  guardianEmail: optionalNullableEmail,
  guardianPhone: optionalNullableString(40),
  emergencyContact: optionalNullableString(160),
  academicStatus: z.enum(ACADEMIC_STATUSES).optional().default('ACTIVE'),
});

export const studentProfileUpdateSchema = z
  .object({
    studentNumber: z.string().trim().min(1, 'studentNumber cannot be empty').max(64).optional(),
    gradeLevel: z.enum(GRADE_LEVEL_OR_GRADUATED).optional(),
    scholarType: z.enum(['DAY', 'BOARDING']).optional(),
    boardingHouse: optionalNullableString(100),
    guardianName: optionalNullableString(120),
    guardianEmail: optionalNullableEmail,
    guardianPhone: optionalNullableString(40),
    emergencyContact: optionalNullableString(160),
    academicStatus: z.enum(ACADEMIC_STATUSES).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one studentProfile field must be provided',
  });

export const STUDENT_PROFILE_SELECT = {
  id: true,
  userId: true,
  studentNumber: true,
  gradeLevel: true,
  scholarType: true,
  boardingHouse: true,
  guardianName: true,
  guardianEmail: true,
  guardianPhone: true,
  emergencyContact: true,
  academicStatus: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const USER_PUBLIC_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  studentProfile: {
    select: STUDENT_PROFILE_SELECT,
  },
} as const;

export const SCHOOL_CLASS_INCLUDE = {
  term: {
    select: {
      id: true,
      name: true,
      isActive: true,
      academicYear: true,
      termNumber: true,
    },
  },
  classTeacher: {
    select: {
      id: true,
      name: true,
      email: true,
      isActive: true,
    },
  },
  subjects: {
    select: {
      id: true,
      code: true,
      title: true,
      subjectName: true,
      department: true,
      isCompulsory: true,
      teacherId: true,
      teacher: {
        select: { id: true, name: true, email: true },
      },
      _count: {
        select: {
          enrollments: { where: { status: 'ACTIVE' } },
          scheduleSlots: true,
        },
      },
    },
    orderBy: [{ isCompulsory: 'desc' }, { code: 'asc' }],
  },
  placements: {
    where: { status: 'ACTIVE' },
    select: {
      id: true,
      schoolClassId: true,
      studentId: true,
      termId: true,
      status: true,
      placedAt: true,
      student: {
        select: {
          id: true,
          name: true,
          email: true,
          isActive: true,
          studentProfile: {
            select: {
              studentNumber: true,
              gradeLevel: true,
              scholarType: true,
              boardingHouse: true,
              academicStatus: true,
            },
          },
        },
      },
    },
    orderBy: { student: { name: 'asc' } },
  },
} satisfies Prisma.SchoolClassInclude;

export async function parseJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new DomainError(400, 'VALIDATION_ERROR', 'Invalid JSON request body');
  }
}

export async function validateActiveTeacher(teacherId: string) {
  const teacher = await prisma.user.findUnique({
    where: { id: teacherId },
    select: { id: true, name: true, email: true, role: true, isActive: true },
  });

  if (!teacher) {
    throw new DomainError(404, 'NOT_FOUND', 'Teacher user was not found');
  }
  if (teacher.role !== 'TEACHER') {
    throw new DomainError(400, 'INVALID_TEACHER', 'Assigned user must have the TEACHER role');
  }
  if (!teacher.isActive) {
    throw new DomainError(400, 'INACTIVE_TEACHER', 'Assigned teacher account must be active');
  }

  return teacher;
}

export interface FormattedSchoolSummaryInsight {
  id: string;
  scope: string;
  targetId: string;
  type: string;
  provider: string;
  model: string;
  generatedAt: Date;
  createdBy: {
    id: string;
    name: string;
    email: string;
  };
  payload: SchoolSummary;
}

export async function getLatestSchoolSummaryInsight(
  termId: string
): Promise<FormattedSchoolSummaryInsight | null> {
  const record = await prisma.aIInsight.findFirst({
    where: {
      scope: 'SCHOOL',
      targetId: termId,
      type: 'SCHOOL_SUMMARY',
    },
    orderBy: [{ generatedAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      scope: true,
      targetId: true,
      type: true,
      payloadJson: true,
      provider: true,
      model: true,
      generatedAt: true,
      createdBy: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  if (!record) {
    return null;
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(record.payloadJson);
  } catch {
    return null;
  }

  const validated = SchoolSummarySchema.safeParse(parsedRaw);
  if (!validated.success) {
    return null;
  }

  return {
    id: record.id,
    scope: record.scope,
    targetId: record.targetId,
    type: record.type,
    provider: record.provider,
    model: record.model,
    generatedAt: record.generatedAt,
    createdBy: record.createdBy,
    payload: validated.data,
  };
}
