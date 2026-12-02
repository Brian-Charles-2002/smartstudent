import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  parseJsonBody,
  SCHOOL_CLASS_INCLUDE,
  validateActiveTeacher,
} from '@/lib/admin/helpers';
import {
  GRADE_LEVELS,
  getDivisionForLevel,
  type GradeLevel,
} from '@/lib/analytics/zimsecGrading';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const updateClassSchema = z
  .object({
    name: z.string().trim().min(1, 'Class name cannot be empty').max(100).optional(),
    level: z.enum(GRADE_LEVELS).optional(),
    stream: z.string().trim().min(1, 'Stream cannot be empty').max(60).optional(),
    classTeacherId: z.string().trim().min(1).optional(),
    capacity: z.number().int().min(1, 'Capacity must be at least 1').max(200).optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.level !== undefined ||
      data.stream !== undefined ||
      data.classTeacherId !== undefined ||
      data.capacity !== undefined,
    { message: 'At least one field must be provided for update' }
  );

export async function PATCH(
  req: Request,
  context: { params: Promise<{ classId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { classId } = await context.params;
    const rawBody = await parseJsonBody(req);
    const parsed = updateClassSchema.parse(rawBody);

    const existing = await prisma.schoolClass.findUnique({
      where: { id: classId },
      select: {
        id: true,
        name: true,
        termId: true,
        classTeacherId: true,
        _count: {
          select: {
            placements: { where: { status: 'ACTIVE' } },
          },
        },
      },
    });

    if (!existing) {
      throw new DomainError(404, 'NOT_FOUND', 'School class not found');
    }

    if (parsed.classTeacherId !== undefined && parsed.classTeacherId !== existing.classTeacherId) {
      await validateActiveTeacher(parsed.classTeacherId);
    }

    if (parsed.capacity !== undefined && parsed.capacity < existing._count.placements) {
      throw new DomainError(
        409,
        'CLASS_CAPACITY_EXCEEDED',
        `Class capacity (${parsed.capacity}) cannot be lower than active placements (${existing._count.placements})`
      );
    }

    if (parsed.name !== undefined && parsed.name !== existing.name) {
      const duplicate = await prisma.schoolClass.findUnique({
        where: { termId_name: { termId: existing.termId, name: parsed.name } },
        select: { id: true },
      });
      if (duplicate) {
        throw new DomainError(
          409,
          'CLASS_NAME_EXISTS',
          `A class named "${parsed.name}" already exists in this term`
        );
      }
    }

    const division = parsed.level ? getDivisionForLevel(parsed.level as GradeLevel) : undefined;

    const schoolClass = await prisma.schoolClass.update({
      where: { id: classId },
      data: {
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.level !== undefined ? { level: parsed.level, division } : {}),
        ...(parsed.stream !== undefined ? { stream: parsed.stream } : {}),
        ...(parsed.classTeacherId !== undefined ? { classTeacherId: parsed.classTeacherId } : {}),
        ...(parsed.capacity !== undefined ? { capacity: parsed.capacity } : {}),
      },
      include: SCHOOL_CLASS_INCLUDE,
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'CLASS_UPDATED',
      entityType: 'SchoolClass',
      entityId: schoolClass.id,
      metadata: {
        ...parsed,
        ...(division ? { division } : {}),
      },
    });

    return NextResponse.json({
      schoolClass: {
        ...schoolClass,
        activePlacementCount: schoolClass.placements.length,
        subjectCount: schoolClass.subjects.length,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
