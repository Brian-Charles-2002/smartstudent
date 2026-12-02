import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody } from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const updateRoomSchema = z
  .object({
    code: z.string().trim().min(1, 'Room code cannot be empty').max(32).optional(),
    name: z.string().trim().min(1, 'Room name cannot be empty').max(120).optional(),
    building: z.string().trim().min(1, 'Building cannot be empty').max(120).optional(),
    capacity: z.number().int().min(1, 'Capacity must be at least 1').max(1000).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.code !== undefined ||
      data.name !== undefined ||
      data.building !== undefined ||
      data.capacity !== undefined ||
      data.isActive !== undefined,
    { message: 'At least one field must be provided for update' }
  );

export async function PATCH(
  req: Request,
  context: { params: Promise<{ roomId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { roomId } = await context.params;
    const rawBody = await parseJsonBody(req);
    const parsed = updateRoomSchema.parse(rawBody);

    const existing = await prisma.room.findUnique({
      where: { id: roomId },
      select: { id: true, code: true, capacity: true, isActive: true },
    });
    if (!existing) {
      throw new DomainError(404, 'NOT_FOUND', 'Room not found');
    }

    if (parsed.code !== undefined && parsed.code !== existing.code) {
      const codeCollision = await prisma.room.findUnique({
        where: { code: parsed.code },
        select: { id: true },
      });
      if (codeCollision) {
        throw new DomainError(409, 'ROOM_CODE_EXISTS', `Room code "${parsed.code}" already exists`);
      }
    }

    if (parsed.isActive === false) {
      const activeSlotCount = await prisma.scheduleSlot.count({
        where: {
          roomId,
          course: { term: { isActive: true } },
        },
      });
      if (activeSlotCount > 0) {
        throw new DomainError(
          409,
          'ROOM_IN_USE',
          'Cannot deactivate a room currently used by active-term schedule slots'
        );
      }
    }

    if (parsed.capacity !== undefined && parsed.capacity < existing.capacity) {
      const activeCoursesInRoom = await prisma.scheduleSlot.findMany({
        where: {
          roomId,
          course: { term: { isActive: true } },
        },
        select: {
          course: {
            select: {
              code: true,
              _count: {
                select: {
                  enrollments: { where: { status: 'ACTIVE' } },
                },
              },
            },
          },
        },
      });
      const overCapacity = activeCoursesInRoom.find(
        (slot) => slot.course._count.enrollments > parsed.capacity!
      );
      if (overCapacity) {
        throw new DomainError(
          409,
          'ROOM_CAPACITY_EXCEEDED',
          `Course ${overCapacity.course.code} has ${overCapacity.course._count.enrollments} active students exceeding capacity ${parsed.capacity}`
        );
      }
    }

    const room = await prisma.room.update({
      where: { id: roomId },
      data: parsed,
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'ROOM_UPDATED',
      entityType: 'Room',
      entityId: room.id,
      metadata: parsed,
    });

    return NextResponse.json({ room });
  } catch (err) {
    return handleApiError(err);
  }
}
