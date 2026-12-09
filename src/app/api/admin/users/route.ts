import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  parseJsonBody,
  studentProfileCreateSchema,
  USER_PUBLIC_SELECT,
} from '@/lib/admin/helpers';
import { GRADE_LEVELS } from '@/lib/analytics/zimsecGrading';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const createUserSchema = z.object({
  email: z
    .string()
    .trim()
    .email('Valid email is required')
    .transform((v) => v.toLowerCase()),
  name: z.string().trim().min(1, 'Name is required').max(120),
  role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  isActive: z.boolean().optional().default(true),
  studentProfile: studentProfileCreateSchema.nullable().optional(),
});

const listUsersQuerySchema = z.object({
  role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']).optional(),
  isActive: z.enum(['true', 'false']).optional(),
  gradeLevel: z.enum([...GRADE_LEVELS, 'GRADUATED'] as const).optional(),
  scholarType: z.enum(['DAY', 'BOARDING']).optional(),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const url = new URL(req.url);
    const query = listUsersQuerySchema.parse({
      role: url.searchParams.get('role') ?? undefined,
      isActive: url.searchParams.get('isActive') ?? undefined,
      gradeLevel: url.searchParams.get('gradeLevel') ?? undefined,
      scholarType: url.searchParams.get('scholarType') ?? undefined,
      search: url.searchParams.get('search') ?? undefined,
      limit: url.searchParams.get('limit') ?? undefined,
      offset: url.searchParams.get('offset') ?? undefined,
    });

    const profileFilter =
      query.gradeLevel || query.scholarType
        ? {
            studentProfile: {
              is: {
                ...(query.gradeLevel ? { gradeLevel: query.gradeLevel } : {}),
                ...(query.scholarType ? { scholarType: query.scholarType } : {}),
              },
            },
          }
        : {};

    const searchTerm = query.search && query.search.length > 0 ? query.search : undefined;
    const searchFilter = searchTerm
      ? {
          OR: [
            { name: { contains: searchTerm, mode: 'insensitive' as const } },
            { email: { contains: searchTerm, mode: 'insensitive' as const } },
            {
              studentProfile: {
                is: {
                  studentNumber: {
                    contains: searchTerm,
                    mode: 'insensitive' as const,
                  },
                },
              },
            },
          ],
        }
      : {};

    const where = {
      ...(query.role ? { role: query.role } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive === 'true' } : {}),
      ...profileFilter,
      ...searchFilter,
    };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          ...USER_PUBLIC_SELECT,
          _count: {
            select: {
              coursesTaught: true,
              enrollments: { where: { status: 'ACTIVE' } },
            },
          },
        },
        orderBy: [{ role: 'asc' }, { name: 'asc' }],
        ...(query.limit !== undefined ? { take: query.limit, skip: query.offset } : {}),
      }),
      prisma.user.count({ where }),
    ]);

    return NextResponse.json({
      users,
      total,
      ...(query.limit !== undefined
        ? { limit: query.limit, offset: query.offset }
        : {}),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = createUserSchema.parse(rawBody);

    if (parsed.studentProfile && parsed.role !== 'STUDENT') {
      throw new DomainError(
        400,
        'INVALID_STUDENT_PROFILE',
        'Only users with role STUDENT can have a studentProfile'
      );
    }

    const passwordHash = await bcrypt.hash(parsed.password, 10);

    const user = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { email: parsed.email },
        select: { id: true },
      });
      if (existing) {
        throw new DomainError(409, 'EMAIL_EXISTS', 'A user with this email already exists');
      }

      if (parsed.studentProfile) {
        const existingProfile = await tx.studentProfile.findUnique({
          where: { studentNumber: parsed.studentProfile.studentNumber },
          select: { id: true },
        });
        if (existingProfile) {
          throw new DomainError(
            409,
            'STUDENT_NUMBER_EXISTS',
            `A student with studentNumber "${parsed.studentProfile.studentNumber}" already exists`
          );
        }
      }

      return tx.user.create({
        data: {
          email: parsed.email,
          name: parsed.name,
          role: parsed.role,
          passwordHash,
          isActive: parsed.isActive,
          ...(parsed.studentProfile
            ? {
                studentProfile: {
                  create: {
                    studentNumber: parsed.studentProfile.studentNumber,
                    gradeLevel: parsed.studentProfile.gradeLevel,
                    scholarType: parsed.studentProfile.scholarType,
                    boardingHouse: parsed.studentProfile.boardingHouse ?? null,
                    guardianName: parsed.studentProfile.guardianName ?? null,
                    guardianEmail: parsed.studentProfile.guardianEmail ?? null,
                    guardianPhone: parsed.studentProfile.guardianPhone ?? null,
                    emergencyContact: parsed.studentProfile.emergencyContact ?? null,
                    academicStatus: parsed.studentProfile.academicStatus,
                  },
                },
              }
            : {}),
        },
        select: USER_PUBLIC_SELECT,
      });
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: user.id,
      metadata: {
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        ...(user.studentProfile
          ? {
              studentNumber: user.studentProfile.studentNumber,
              gradeLevel: user.studentProfile.gradeLevel,
            }
          : {}),
      },
    });

    return NextResponse.json({ user }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
