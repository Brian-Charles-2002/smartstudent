import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody, USER_PUBLIC_SELECT } from '@/lib/admin/helpers';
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
});

const listUsersQuerySchema = z.object({
  role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']).optional(),
  isActive: z.enum(['true', 'false']).optional(),
  search: z.string().trim().optional(),
});

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const url = new URL(req.url);
    const query = listUsersQuerySchema.parse({
      role: url.searchParams.get('role') ?? undefined,
      isActive: url.searchParams.get('isActive') ?? undefined,
      search: url.searchParams.get('search') ?? undefined,
    });

    const usersRaw = await prisma.user.findMany({
      where: {
        ...(query.role ? { role: query.role } : {}),
        ...(query.isActive !== undefined ? { isActive: query.isActive === 'true' } : {}),
      },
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
    });

    const searchLower = query.search?.toLowerCase();
    const users = searchLower
      ? usersRaw.filter(
          (u) =>
            u.name.toLowerCase().includes(searchLower) ||
            u.email.toLowerCase().includes(searchLower)
        )
      : usersRaw;

    return NextResponse.json({ users });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = createUserSchema.parse(rawBody);

    const existing = await prisma.user.findUnique({
      where: { email: parsed.email },
      select: { id: true },
    });
    if (existing) {
      throw new DomainError(409, 'EMAIL_EXISTS', 'A user with this email already exists');
    }

    const passwordHash = await bcrypt.hash(parsed.password, 10);
    const user = await prisma.user.create({
      data: {
        email: parsed.email,
        name: parsed.name,
        role: parsed.role,
        passwordHash,
        isActive: parsed.isActive,
      },
      select: USER_PUBLIC_SELECT,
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
      },
    });

    return NextResponse.json({ user }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
