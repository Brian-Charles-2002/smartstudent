import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody } from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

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

const updateHeadRemarkSchema = z.object({
  termId: z.string().trim().min(1).optional(),
  headRemark: nullableRemarkSchema,
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ studentId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { studentId } = await context.params;
    const rawBody = await parseJsonBody(req);
    const parsed = updateHeadRemarkSchema.parse(rawBody);

    const student = await prisma.user.findUnique({
      where: { id: studentId },
      select: { id: true, role: true },
    });
    if (!student) {
      throw new DomainError(404, 'NOT_FOUND', 'Student was not found');
    }
    if (student.role !== 'STUDENT') {
      throw new DomainError(
        400,
        'INVALID_STUDENT',
        'Report remarks can only be recorded for student accounts'
      );
    }

    const term = parsed.termId
      ? await prisma.term.findUnique({
          where: { id: parsed.termId },
          select: { id: true, name: true },
        })
      : await prisma.term.findFirst({
          where: { isActive: true },
          select: { id: true, name: true },
        });

    if (!term) {
      throw new DomainError(404, 'NOT_FOUND', 'Target term was not found');
    }

    const remark = await prisma.termReportRemark.upsert({
      where: {
        studentId_termId: { studentId: student.id, termId: term.id },
      },
      update: {
        headRemark: parsed.headRemark,
        updatedById: admin.id,
      },
      create: {
        studentId: student.id,
        termId: term.id,
        headRemark: parsed.headRemark,
        updatedById: admin.id,
      },
      select: {
        id: true,
        studentId: true,
        termId: true,
        classTeacherRemark: true,
        headRemark: true,
        updatedById: true,
        updatedAt: true,
        updatedBy: {
          select: { name: true },
        },
      },
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'REPORT_REMARK_UPDATED',
      entityType: 'TermReportRemark',
      entityId: remark.id,
      metadata: {
        studentId: student.id,
        termId: term.id,
        field: 'headRemark',
        hasRemark: remark.headRemark !== null,
      },
    });

    return NextResponse.json({ remark });
  } catch (err) {
    return handleApiError(err);
  }
}
