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

const createClassSchema = z.object({
  name: z.string().trim().min(1, 'Class name is required').max(100),
  level: z.enum(GRADE_LEVELS),
  stream: z.string().trim().min(1, 'Stream is required').max(60),
  termId: z.string().trim().min(1, 'termId is required'),
  classTeacherId: z.string().trim().min(1, 'classTeacherId is required'),
  capacity: z.number().int().min(1, 'Capacity must be at least 1').max(200).optional().default(35),
});

const listClassesQuerySchema = z.object({
  termId: z.string().trim().optional(),
  division: z.enum(['PRIMARY', 'SECONDARY']).optional(),
  level: z.enum(GRADE_LEVELS).optional(),
});

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const url = new URL(req.url);
    const query = listClassesQuerySchema.parse({
      termId: url.searchParams.get('termId')?.trim() || undefined,
      division: url.searchParams.get('division')?.trim() || undefined,
      level: url.searchParams.get('level')?.trim() || undefined,
    });

    const classesRaw = await prisma.schoolClass.findMany({
      where: {
        ...(query.termId ? { termId: query.termId } : {}),
        ...(query.division ? { division: query.division } : {}),
        ...(query.level ? { level: query.level } : {}),
      },
      include: SCHOOL_CLASS_INCLUDE,
      orderBy: [{ term: { isActive: 'desc' } }, { division: 'asc' }, { name: 'asc' }],
    });

    const classes = classesRaw.map((c) => ({
      ...c,
      activePlacementCount: c.placements.length,
      subjectCount: c.subjects.length,
    }));

    return NextResponse.json({ classes });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = createClassSchema.parse(rawBody);

    const division = getDivisionForLevel(parsed.level as GradeLevel);

    const [term, existingName] = await Promise.all([
      prisma.term.findUnique({
        where: { id: parsed.termId },
        select: { id: true, name: true },
      }),
      prisma.schoolClass.findUnique({
        where: { termId_name: { termId: parsed.termId, name: parsed.name } },
        select: { id: true },
      }),
      validateActiveTeacher(parsed.classTeacherId),
    ]);

    if (!term) {
      throw new DomainError(404, 'NOT_FOUND', 'Term not found');
    }
    if (existingName) {
      throw new DomainError(
        409,
        'CLASS_NAME_EXISTS',
        `A class named "${parsed.name}" already exists in this term`
      );
    }

    const schoolClass = await prisma.schoolClass.create({
      data: {
        name: parsed.name,
        level: parsed.level,
        division,
        stream: parsed.stream,
        termId: parsed.termId,
        classTeacherId: parsed.classTeacherId,
        capacity: parsed.capacity,
      },
      include: SCHOOL_CLASS_INCLUDE,
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'CLASS_CREATED',
      entityType: 'SchoolClass',
      entityId: schoolClass.id,
      metadata: {
        name: schoolClass.name,
        level: schoolClass.level,
        division: schoolClass.division,
        stream: schoolClass.stream,
        termId: schoolClass.termId,
        classTeacherId: schoolClass.classTeacherId,
        capacity: schoolClass.capacity,
      },
    });

    return NextResponse.json(
      {
        schoolClass: {
          ...schoolClass,
          activePlacementCount: schoolClass.placements.length,
          subjectCount: schoolClass.subjects.length,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
