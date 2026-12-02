import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody } from '@/lib/admin/helpers';
import { APPROVAL_REQUEST_INCLUDE, parseCalendarDate } from '@/lib/approvals';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const createTeacherLeaveSchema = z.object({
  type: z.literal('TEACHER_LEAVE').optional().default('TEACHER_LEAVE'),
  courseId: z.string().trim().min(1).nullable().optional(),
  leaveStartDate: z.string().trim().min(1, 'leaveStartDate is required'),
  leaveEndDate: z.string().trim().min(1, 'leaveEndDate is required'),
  reason: z.string().trim().min(1, 'Reason is required').max(1000),
});

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);

    const requests = await prisma.approvalRequest.findMany({
      where: { requesterId: teacher.id },
      include: APPROVAL_REQUEST_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    return NextResponse.json({ requests });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = createTeacherLeaveSchema.parse(rawBody);

    const leaveStartDate = parseCalendarDate(parsed.leaveStartDate, 'leaveStartDate');
    const leaveEndDate = parseCalendarDate(parsed.leaveEndDate, 'leaveEndDate');

    if (leaveStartDate > leaveEndDate) {
      throw new DomainError(
        400,
        'VALIDATION_ERROR',
        'leaveStartDate must be on or before leaveEndDate'
      );
    }

    const courseId = parsed.courseId ?? null;
    if (courseId !== null) {
      const course = await prisma.course.findUnique({
        where: { id: courseId },
        select: {
          id: true,
          teacherId: true,
          term: { select: { isActive: true } },
        },
      });
      if (!course) {
        throw new DomainError(404, 'NOT_FOUND', 'Course was not found');
      }
      if (course.teacherId !== teacher.id) {
        throw new DomainError(
          403,
          'FORBIDDEN',
          'You can only request subject-specific leave for courses you own'
        );
      }
      if (!course.term.isActive) {
        throw new DomainError(
          409,
          'TERM_INACTIVE',
          'Leave requests for specific courses require an active term'
        );
      }
    }

    const duplicatePending = await prisma.approvalRequest.findFirst({
      where: {
        requesterId: teacher.id,
        type: 'TEACHER_LEAVE',
        status: 'PENDING',
        courseId,
        leaveStartDate,
        leaveEndDate,
      },
      select: { id: true },
    });
    if (duplicatePending) {
      throw new DomainError(
        409,
        'DUPLICATE_REQUEST',
        'An identical pending leave request already exists'
      );
    }

    const created = await prisma.approvalRequest.create({
      data: {
        type: 'TEACHER_LEAVE',
        status: 'PENDING',
        requesterId: teacher.id,
        courseId,
        leaveStartDate,
        leaveEndDate,
        reason: parsed.reason,
      },
      include: APPROVAL_REQUEST_INCLUDE,
    });

    await writeAuditLog({
      actorId: teacher.id,
      action: 'APPROVAL_REQUEST_SUBMITTED',
      entityType: 'ApprovalRequest',
      entityId: created.id,
      metadata: {
        type: created.type,
        courseId: created.courseId,
        leaveStartDate,
        leaveEndDate,
      },
    });

    return NextResponse.json({ request: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
