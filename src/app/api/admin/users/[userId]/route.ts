import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody, USER_PUBLIC_SELECT } from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const updateUserSchema = z
  .object({
    name: z.string().trim().min(1, 'Name cannot be empty').max(120).optional(),
    role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']).optional(),
    isActive: z.boolean().optional(),
    password: z.string().min(6, 'Password must be at least 6 characters').max(128).optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.role !== undefined ||
      data.isActive !== undefined ||
      data.password !== undefined,
    { message: 'At least one field must be provided for update' }
  );

export async function PATCH(
  req: Request,
  context: { params: Promise<{ userId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { userId } = await context.params;
    const rawBody = await parseJsonBody(req);
    const parsed = updateUserSchema.parse(rawBody);

    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, role: true, isActive: true },
    });
    if (!target) {
      throw new DomainError(404, 'NOT_FOUND', 'User not found');
    }

    if (userId === admin.id && parsed.isActive === false) {
      throw new DomainError(
        400,
        'CANNOT_DEACTIVATE_SELF',
        'Admins cannot deactivate their own account'
      );
    }

    if (userId === admin.id && parsed.role !== undefined && parsed.role !== 'ADMIN') {
      throw new DomainError(
        400,
        'CANNOT_CHANGE_OWN_ROLE',
        'Admins cannot remove their own ADMIN role'
      );
    }

    const removingTeacherAccess =
      target.role === 'TEACHER' &&
      (parsed.isActive === false || (parsed.role !== undefined && parsed.role !== 'TEACHER'));

    if (removingTeacherAccess) {
      const activeCourseCount = await prisma.course.count({
        where: {
          teacherId: userId,
          term: { isActive: true },
        },
      });
      if (activeCourseCount > 0) {
        throw new DomainError(
          409,
          'TEACHER_HAS_ACTIVE_COURSES',
          'Cannot deactivate or change role of a teacher who owns courses in the active term'
        );
      }
    }

    const updateData: {
      name?: string;
      role?: string;
      isActive?: boolean;
      passwordHash?: string;
    } = {};

    if (parsed.name !== undefined) updateData.name = parsed.name;
    if (parsed.role !== undefined) updateData.role = parsed.role;
    if (parsed.isActive !== undefined) updateData.isActive = parsed.isActive;
    if (parsed.password !== undefined) {
      updateData.passwordHash = await bcrypt.hash(parsed.password, 10);
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: updateData,
      select: USER_PUBLIC_SELECT,
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'USER_UPDATED',
      entityType: 'User',
      entityId: user.id,
      metadata: {
        ...(parsed.name !== undefined ? { name: user.name } : {}),
        ...(parsed.role !== undefined ? { role: user.role } : {}),
        ...(parsed.isActive !== undefined ? { isActive: user.isActive } : {}),
        ...(parsed.password !== undefined ? { passwordReset: true } : {}),
      },
    });

    return NextResponse.json({ user });
  } catch (err) {
    return handleApiError(err);
  }
}
