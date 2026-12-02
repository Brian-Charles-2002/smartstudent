import { NextResponse } from 'next/server';
import { z } from 'zod';
import { buildClassReportCards } from '@/lib/admin/transcripts';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { requireClassTeacher } from '@/lib/teacher/guards';
import { parseJsonBody } from '@/lib/teacher/helpers';

const nullableRemarkSchema = z.preprocess(
  (val) => {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    }
    return val;
  },
  z.string().max(1000, 'Remark must be 1000 characters or fewer').nullable()
);

const patchClassTeacherRemarkSchema = z.object({
  studentId: z.string().trim().min(1, 'studentId is required'),
  classTeacherRemark: nullableRemarkSchema,
});

export async function GET(
  req: Request,
  context: { params: Promise<{ classId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { classId } = await context.params;
    const schoolClass = await requireClassTeacher(classId, teacher.id);

    const reportCards = await buildClassReportCards(schoolClass.id);

    return NextResponse.json({
      schoolClass: {
        id: schoolClass.id,
        name: schoolClass.name,
        level: schoolClass.level,
        division: schoolClass.division,
        stream: schoolClass.stream,
        termId: schoolClass.termId,
      },
      term: schoolClass.term,
      reportCards,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ classId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { classId } = await context.params;
    const schoolClass = await requireClassTeacher(classId, teacher.id);

    const rawBody = await parseJsonBody(req);
    const parsed = patchClassTeacherRemarkSchema.parse(rawBody);

    const activePlacement = await prisma.classPlacement.findFirst({
      where: {
        schoolClassId: schoolClass.id,
        termId: schoolClass.termId,
        studentId: parsed.studentId,
        status: 'ACTIVE',
        student: { isActive: true, role: 'STUDENT' },
      },
      select: { id: true },
    });

    if (!activePlacement) {
      throw new DomainError(
        400,
        'STUDENT_NOT_IN_CLASS',
        'Student is not an active pupil placed in this class'
      );
    }

    const remark = await prisma.termReportRemark.upsert({
      where: {
        studentId_termId: {
          studentId: parsed.studentId,
          termId: schoolClass.termId,
        },
      },
      update: {
        classTeacherRemark: parsed.classTeacherRemark,
        updatedById: teacher.id,
      },
      create: {
        studentId: parsed.studentId,
        termId: schoolClass.termId,
        classTeacherRemark: parsed.classTeacherRemark,
        updatedById: teacher.id,
      },
      select: {
        id: true,
        studentId: true,
        termId: true,
        classTeacherRemark: true,
        headRemark: true,
        updatedById: true,
        updatedAt: true,
      },
    });

    await writeAuditLog({
      actorId: teacher.id,
      action: 'REPORT_REMARK_UPDATED',
      entityType: 'TermReportRemark',
      entityId: remark.id,
      metadata: {
        studentId: parsed.studentId,
        termId: schoolClass.termId,
        schoolClassId: schoolClass.id,
        field: 'classTeacherRemark',
        hasRemark: remark.classTeacherRemark !== null,
      },
    });

    return NextResponse.json({ remark });
  } catch (err) {
    return handleApiError(err);
  }
}
