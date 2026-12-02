import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody } from '@/lib/admin/helpers';
import {
  assertNoScheduleConflictForSlot,
  normalizeTimeSlot,
  SCHEDULE_SLOT_INCLUDE,
} from '@/lib/admin/scheduling';
import { writeAuditLog } from '@/lib/audit';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const createSlotSchema = z.object({
  courseId: z.string().trim().min(1, 'courseId is required'),
  roomId: z.string().trim().min(1, 'roomId is required'),
  dayOfWeek: z.number().int().min(1, 'dayOfWeek must be 1–6 (Mon–Sat)').max(6, 'dayOfWeek must be 1–6 (Mon–Sat)'),
  startTime: z.string().trim().min(1, 'startTime is required'),
  endTime: z.string().trim().min(1, 'endTime is required'),
});

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const url = new URL(req.url);
    const termId = url.searchParams.get('termId')?.trim() || undefined;
    const courseId = url.searchParams.get('courseId')?.trim() || undefined;
    const roomId = url.searchParams.get('roomId')?.trim() || undefined;
    const teacherId = url.searchParams.get('teacherId')?.trim() || undefined;

    const slots = await prisma.scheduleSlot.findMany({
      where: {
        ...(courseId ? { courseId } : {}),
        ...(roomId ? { roomId } : {}),
        course: {
          ...(termId ? { termId } : { term: { isActive: true } }),
          ...(teacherId ? { teacherId } : {}),
        },
      },
      include: SCHEDULE_SLOT_INCLUDE,
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { room: { code: 'asc' } }],
    });

    return NextResponse.json({ slots });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = createSlotSchema.parse(rawBody);
    const { startTime, endTime } = normalizeTimeSlot(parsed.startTime, parsed.endTime);

    const slot = await prisma.$transaction(async (tx) => {
      await assertNoScheduleConflictForSlot(tx, {
        courseId: parsed.courseId,
        roomId: parsed.roomId,
        dayOfWeek: parsed.dayOfWeek,
        startTime,
        endTime,
      });

      return tx.scheduleSlot.create({
        data: {
          courseId: parsed.courseId,
          roomId: parsed.roomId,
          dayOfWeek: parsed.dayOfWeek,
          startTime,
          endTime,
        },
        include: SCHEDULE_SLOT_INCLUDE,
      });
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'SCHEDULE_SLOT_CREATED',
      entityType: 'ScheduleSlot',
      entityId: slot.id,
      metadata: {
        courseId: slot.courseId,
        courseCode: slot.course.code,
        roomId: slot.roomId,
        roomCode: slot.room.code,
        dayOfWeek: slot.dayOfWeek,
        startTime: slot.startTime,
        endTime: slot.endTime,
      },
    });

    return NextResponse.json({ slot }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
