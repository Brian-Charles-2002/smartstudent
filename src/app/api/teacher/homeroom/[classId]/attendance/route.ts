import { NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { requireClassTeacher } from '@/lib/teacher/guards';
import {
  normalizeAttendanceDate,
  parseJsonBody,
} from '@/lib/teacher/helpers';
import { homeroomAttendancePutSchema } from '@/lib/teacher/homeroom';

export async function PUT(
  req: Request,
  context: { params: Promise<{ classId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { classId } = await context.params;
    const schoolClass = await requireClassTeacher(classId, teacher.id, {
      requireActiveTerm: true,
    });

    const rawBody = await parseJsonBody(req);
    const parsed = homeroomAttendancePutSchema.parse(rawBody);
    const normalizedDate = normalizeAttendanceDate(parsed.date);

    const recordMap = new Map<
      string,
      { studentId: string; status: string; note: string | null }
    >();
    for (const rec of parsed.records) {
      recordMap.set(rec.studentId, {
        studentId: rec.studentId,
        status: rec.status,
        note: rec.note ?? null,
      });
    }
    const deduped = Array.from(recordMap.values());
    const studentIds = deduped.map((r) => r.studentId);

    const activePlacements = await prisma.classPlacement.findMany({
      where: {
        schoolClassId: schoolClass.id,
        termId: schoolClass.termId,
        studentId: { in: studentIds },
        status: 'ACTIVE',
        student: { isActive: true, role: 'STUDENT' },
      },
      select: { studentId: true },
    });

    const validStudentIds = new Set(activePlacements.map((p) => p.studentId));
    for (const studentId of studentIds) {
      if (!validStudentIds.has(studentId)) {
        throw new DomainError(
          400,
          'STUDENT_NOT_IN_CLASS',
          `Student ${studentId} is not an active pupil placed in ${schoolClass.name}`
        );
      }
    }

    const records = await prisma.$transaction(async (tx) => {
      const upserted = [];
      for (const item of deduped) {
        const rec = await tx.homeroomAttendanceRecord.upsert({
          where: {
            schoolClassId_studentId_date: {
              schoolClassId: schoolClass.id,
              studentId: item.studentId,
              date: normalizedDate,
            },
          },
          update: {
            status: item.status,
            note: item.note,
            recordedById: teacher.id,
          },
          create: {
            schoolClassId: schoolClass.id,
            studentId: item.studentId,
            date: normalizedDate,
            status: item.status,
            note: item.note,
            recordedById: teacher.id,
          },
          select: {
            id: true,
            schoolClassId: true,
            studentId: true,
            date: true,
            status: true,
            note: true,
            recordedById: true,
            updatedAt: true,
          },
        });
        upserted.push(rec);
      }
      return upserted;
    });

    await writeAuditLog({
      actorId: teacher.id,
      action: 'HOMEROOM_ATTENDANCE_RECORDED',
      entityType: 'HomeroomAttendanceRecord',
      entityId: `${schoolClass.id}:${normalizedDate}`,
      metadata: {
        schoolClassId: schoolClass.id,
        className: schoolClass.name,
        date: normalizedDate,
        count: records.length,
      },
    });

    return NextResponse.json({
      date: normalizedDate,
      records,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
