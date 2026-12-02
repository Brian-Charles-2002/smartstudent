import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody } from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const createRoomSchema = z.object({
  code: z.string().trim().min(1, 'Room code is required').max(32),
  name: z.string().trim().min(1, 'Room name is required').max(120),
  building: z.string().trim().min(1, 'Building is required').max(120),
  capacity: z.number().int().min(1, 'Capacity must be at least 1').max(1000),
  isActive: z.boolean().optional().default(true),
});

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const url = new URL(req.url);
    const activeOnly = url.searchParams.get('activeOnly') === 'true';

    const roomsRaw = await prisma.room.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: [{ code: 'asc' }],
      include: {
        _count: {
          select: {
            scheduleSlots: {
              where: { course: { term: { isActive: true } } },
            },
          },
        },
      },
    });

    const rooms = roomsRaw.map(({ _count, ...room }) => ({
      ...room,
      activeSlotCount: _count.scheduleSlots,
    }));

    return NextResponse.json({ rooms });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = createRoomSchema.parse(rawBody);

    const existing = await prisma.room.findUnique({
      where: { code: parsed.code },
      select: { id: true },
    });
    if (existing) {
      throw new DomainError(409, 'ROOM_CODE_EXISTS', `Room code "${parsed.code}" already exists`);
    }

    const room = await prisma.room.create({
      data: {
        code: parsed.code,
        name: parsed.name,
        building: parsed.building,
        capacity: parsed.capacity,
        isActive: parsed.isActive,
      },
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'ROOM_CREATED',
      entityType: 'Room',
      entityId: room.id,
      metadata: {
        code: room.code,
        name: room.name,
        building: room.building,
        capacity: room.capacity,
        isActive: room.isActive,
      },
    });

    return NextResponse.json({ room }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
