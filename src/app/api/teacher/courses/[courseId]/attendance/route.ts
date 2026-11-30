import { NextResponse } from 'next/server';
import { z } from 'zod';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { requireOwnedCourse } from '@/lib/teacher/guards';
import { normalizeAttendanceDate, parseJsonBody } from '@/lib/teacher/helpers';

const attendanceRecordItemSchema = z.object({
  studentId: z.string().trim().min(1, 'studentId is required'),
  status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']),
  note: z.string().trim().max(500).optional().nullable(),
});

const putAttendanceSchema = z.object({
  date: z.string().trim().min(1, 'date is required'),
  records: z
    .array(attendanceRecordItemSchema)
    .min(1, 'At least one attendance record is required')
    .max(500),
});

export async function PUT(
  req: Request,
  context: { params: Promise<{ courseId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { courseId } = await context.params;
    await requireOwnedCourse(courseId, teacher.id, { requireActiveTerm: true });

    const rawBody = await parseJsonBody(req);
    const parsed = putAttendanceSchema.parse(rawBody);
    const normalizedDate = normalizeAttendanceDate(parsed.date);

    // Deduplicate by studentId (last entry wins) so each student is upserted once per transaction
    const dedupedByStudent = new Map<
      string,
      z.infer<typeof attendanceRecordItemSchema>
    >();
    for (const item of parsed.records) {
      dedupedByStudent.set(item.studentId, item);
    }

    const uniqueStudentIds = Array.from(dedupedByStudent.keys());
    const activeEnrollments = await prisma.enrollment.findMany({
      where: {
        courseId,
        studentId: { in: uniqueStudentIds },
        status: 'ACTIVE',
        student: { isActive: true },
      },
      select: { studentId: true },
    });

    const activeSet = new Set(activeEnrollments.map((e) => e.studentId));
    const unenrolled = uniqueStudentIds.filter((id) => !activeSet.has(id));
    if (unenrolled.length > 0) {
      throw new DomainError(
        400,
        'STUDENT_NOT_ENROLLED',
        `One or more students do not have an active enrollment in this course: ${unenrolled.join(', ')}`
      );
    }

    const recordsToSave = Array.from(dedupedByStudent.values());
    const savedRecords = await prisma.$transaction(
      recordsToSave.map((record) =>
        prisma.attendanceRecord.upsert({
          where: {
            courseId_studentId_date: {
              courseId,
              studentId: record.studentId,
              date: normalizedDate,
            },
          },
          update: {
            status: record.status,
            ...(record.note !== undefined ? { note: record.note } : {}),
            recordedById: teacher.id,
          },
          create: {
            courseId,
            studentId: record.studentId,
            date: normalizedDate,
            status: record.status,
            note: record.note ?? null,
            recordedById: teacher.id,
          },
        })
      )
    );

    await writeAuditLog({
      actorId: teacher.id,
      action: 'ATTENDANCE_RECORDED',
      entityType: 'Course',
      entityId: courseId,
      metadata: {
        courseId,
        date: normalizedDate,
        recordCount: savedRecords.length,
      },
    });

    return NextResponse.json({
      date: normalizedDate,
      records: savedRecords,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
