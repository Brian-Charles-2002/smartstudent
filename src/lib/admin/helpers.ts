import { DomainError } from '@/lib/auth/guards';
import { SchoolSummarySchema, type SchoolSummary } from '@/lib/ai/schemas';
import { prisma } from '@/lib/db';

export const USER_PUBLIC_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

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
