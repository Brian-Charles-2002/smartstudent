import { NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { requireClassTeacher } from '@/lib/teacher/guards';
import { parseJsonBody } from '@/lib/teacher/helpers';
import { createConductNoteSchema } from '@/lib/teacher/homeroom';

export async function POST(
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
    const parsed = createConductNoteSchema.parse(rawBody);

    const placement = await prisma.classPlacement.findFirst({
      where: {
        schoolClassId: schoolClass.id,
        termId: schoolClass.termId,
        studentId: parsed.studentId,
        status: 'ACTIVE',
        student: { isActive: true, role: 'STUDENT' },
      },
      select: { id: true },
    });

    if (!placement) {
      throw new DomainError(
        400,
        'STUDENT_NOT_IN_CLASS',
        'Student is not an active pupil placed in this homeroom class'
      );
    }

    const conductNote = await prisma.studentConductNote.create({
      data: {
        schoolClassId: schoolClass.id,
        studentId: parsed.studentId,
        termId: schoolClass.termId,
        type: parsed.type,
        category: parsed.category,
        points: parsed.points,
        note: parsed.note,
        recordedById: teacher.id,
      },
      select: {
        id: true,
        schoolClassId: true,
        studentId: true,
        termId: true,
        type: true,
        category: true,
        points: true,
        note: true,
        recordedById: true,
        createdAt: true,
        student: {
          select: { id: true, name: true, email: true },
        },
        recordedBy: {
          select: { id: true, name: true },
        },
      },
    });

    await writeAuditLog({
      actorId: teacher.id,
      action: 'CONDUCT_NOTE_CREATED',
      entityType: 'StudentConductNote',
      entityId: conductNote.id,
      metadata: {
        schoolClassId: schoolClass.id,
        studentId: parsed.studentId,
        type: conductNote.type,
        category: conductNote.category,
        points: conductNote.points,
      },
    });

    return NextResponse.json({ conductNote }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ classId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { classId } = await context.params;
    const schoolClass = await requireClassTeacher(classId, teacher.id, {
      requireActiveTerm: true,
    });

    const url = new URL(req.url);
    const noteId = url.searchParams.get('noteId')?.trim();
    if (!noteId) {
      throw new DomainError(400, 'VALIDATION_ERROR', 'noteId query param is required');
    }

    const existing = await prisma.studentConductNote.findUnique({
      where: { id: noteId },
      select: {
        id: true,
        schoolClassId: true,
        termId: true,
        studentId: true,
        type: true,
      },
    });

    if (
      !existing ||
      existing.schoolClassId !== schoolClass.id ||
      existing.termId !== schoolClass.termId
    ) {
      throw new DomainError(404, 'NOT_FOUND', 'Conduct note was not found in this homeroom class');
    }

    await prisma.studentConductNote.delete({ where: { id: existing.id } });

    await writeAuditLog({
      actorId: teacher.id,
      action: 'CONDUCT_NOTE_DELETED',
      entityType: 'StudentConductNote',
      entityId: existing.id,
      metadata: {
        schoolClassId: schoolClass.id,
        studentId: existing.studentId,
        type: existing.type,
      },
    });

    return NextResponse.json({ deleted: true, noteId: existing.id });
  } catch (err) {
    return handleApiError(err);
  }
}
