import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  parseJsonBody,
  studentProfileUpdateSchema,
  USER_PUBLIC_SELECT,
} from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { getSchoolDateString } from '@/lib/time/schoolTime';

const updateUserSchema = z
  .object({
    name: z.string().trim().min(1, 'Name cannot be empty').max(120).optional(),
    role: z.enum(['ADMIN', 'TEACHER', 'STUDENT']).optional(),
    isActive: z.boolean().optional(),
    password: z.string().min(6, 'Password must be at least 6 characters').max(128).optional(),
    studentProfile: studentProfileUpdateSchema.optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.role !== undefined ||
      data.isActive !== undefined ||
      data.password !== undefined ||
      data.studentProfile !== undefined,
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
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        studentProfile: { select: { id: true, studentNumber: true } },
      },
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

    const effectiveRole = parsed.role ?? target.role;
    if (parsed.studentProfile !== undefined && effectiveRole !== 'STUDENT') {
      throw new DomainError(
        400,
        'INVALID_STUDENT_PROFILE',
        'Only users with role STUDENT can have a studentProfile'
      );
    }

    const removingTeacherAccess =
      target.role === 'TEACHER' &&
      (parsed.isActive === false || (parsed.role !== undefined && parsed.role !== 'TEACHER'));

    if (removingTeacherAccess) {
      const todayDate = getSchoolDateString();
      const [activeCourseCount, activeHomeroomCount, activeReliefCount] =
        await Promise.all([
          prisma.course.count({
            where: {
              teacherId: userId,
              term: { isActive: true },
            },
          }),
          prisma.schoolClass.count({
            where: {
              classTeacherId: userId,
              term: { isActive: true },
            },
          }),
          prisma.approvalRequest.count({
            where: {
              type: 'TEACHER_LEAVE',
              status: 'APPROVED',
              substituteTeacherId: userId,
              leaveEndDate: { gte: todayDate },
            },
          }),
        ]);
      if (activeCourseCount > 0) {
        throw new DomainError(
          409,
          'TEACHER_HAS_ACTIVE_COURSES',
          'Cannot deactivate or change role of a teacher who owns courses in the active term'
        );
      }
      if (activeHomeroomCount > 0) {
        throw new DomainError(
          409,
          'TEACHER_HAS_ACTIVE_HOMEROOM',
          'Cannot deactivate or change role of an assigned active-term Homeroom Class Teacher'
        );
      }
      if (activeReliefCount > 0) {
        throw new DomainError(
          409,
          'TEACHER_HAS_ACTIVE_RELIEF',
          'Cannot deactivate or change role of a teacher assigned to active or upcoming Relief coverage'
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

    const user = await prisma.$transaction(async (tx) => {
      if (parsed.studentProfile) {
        const sp = parsed.studentProfile;

        if (sp.studentNumber !== undefined) {
          const conflict = await tx.studentProfile.findFirst({
            where: {
              studentNumber: sp.studentNumber,
              userId: { not: userId },
            },
            select: { id: true },
          });
          if (conflict) {
            throw new DomainError(
              409,
              'STUDENT_NUMBER_EXISTS',
              `A student with studentNumber "${sp.studentNumber}" already exists`
            );
          }
        }

        if (target.studentProfile) {
          await tx.studentProfile.update({
            where: { userId },
            data: {
              ...(sp.studentNumber !== undefined ? { studentNumber: sp.studentNumber } : {}),
              ...(sp.gradeLevel !== undefined ? { gradeLevel: sp.gradeLevel } : {}),
              ...(sp.scholarType !== undefined ? { scholarType: sp.scholarType } : {}),
              ...(sp.boardingHouse !== undefined ? { boardingHouse: sp.boardingHouse } : {}),
              ...(sp.guardianName !== undefined ? { guardianName: sp.guardianName } : {}),
              ...(sp.guardianEmail !== undefined ? { guardianEmail: sp.guardianEmail } : {}),
              ...(sp.guardianPhone !== undefined ? { guardianPhone: sp.guardianPhone } : {}),
              ...(sp.emergencyContact !== undefined
                ? { emergencyContact: sp.emergencyContact }
                : {}),
              ...(sp.academicStatus !== undefined ? { academicStatus: sp.academicStatus } : {}),
            },
          });
        } else {
          if (!sp.studentNumber || !sp.gradeLevel) {
            throw new DomainError(
              400,
              'VALIDATION_ERROR',
              'studentNumber and gradeLevel are required when creating a studentProfile'
            );
          }
          await tx.studentProfile.create({
            data: {
              userId,
              studentNumber: sp.studentNumber,
              gradeLevel: sp.gradeLevel,
              scholarType: sp.scholarType ?? 'DAY',
              boardingHouse: sp.boardingHouse ?? null,
              guardianName: sp.guardianName ?? null,
              guardianEmail: sp.guardianEmail ?? null,
              guardianPhone: sp.guardianPhone ?? null,
              emergencyContact: sp.emergencyContact ?? null,
              academicStatus: sp.academicStatus ?? 'ACTIVE',
            },
          });
        }
      }

      if (Object.keys(updateData).length > 0) {
        return tx.user.update({
          where: { id: userId },
          data: updateData,
          select: USER_PUBLIC_SELECT,
        });
      }

      return tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: USER_PUBLIC_SELECT,
      });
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
        ...(parsed.studentProfile !== undefined ? { studentProfileUpdated: true } : {}),
      },
    });

    return NextResponse.json({ user });
  } catch (err) {
    return handleApiError(err);
  }
}
