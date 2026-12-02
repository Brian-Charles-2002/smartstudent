import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody } from '@/lib/admin/helpers';
import { assertStudentCanEnrollInCourse } from '@/lib/admin/scheduling';
import {
  APPROVAL_REQUEST_INCLUDE,
  ELIGIBLE_SUBJECT_CHANGE_LEVELS,
} from '@/lib/approvals';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const streamTransferRequestSchema = z.object({
  type: z.literal('STREAM_TRANSFER'),
  targetClassId: z.string().trim().min(1, 'targetClassId is required'),
  reason: z.string().trim().min(1, 'Reason is required').max(1000),
});

const subjectChangeRequestSchema = z.object({
  type: z.literal('SUBJECT_CHANGE'),
  courseId: z.string().trim().min(1, 'courseId is required'),
  subjectAction: z.enum(['ADD', 'DROP']),
  reason: z.string().trim().min(1, 'Reason is required').max(1000),
});

const createStudentRequestSchema = z.discriminatedUnion('type', [
  streamTransferRequestSchema,
  subjectChangeRequestSchema,
]);

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);

    const requests = await prisma.approvalRequest.findMany({
      where: { requesterId: student.id },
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
    const student = await requireRole(['STUDENT'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = createStudentRequestSchema.parse(rawBody);

    const [profile, activeTerm] = await Promise.all([
      prisma.studentProfile.findUnique({
        where: { userId: student.id },
        select: { academicStatus: true, gradeLevel: true },
      }),
      prisma.term.findFirst({
        where: { isActive: true },
        select: { id: true, name: true },
      }),
    ]);

    if (profile && profile.academicStatus !== 'ACTIVE') {
      throw new DomainError(
        409,
        'STUDENT_NOT_ACTIVE',
        `Student academic status is ${profile.academicStatus}; only ACTIVE students can submit requests`
      );
    }

    if (!activeTerm) {
      throw new DomainError(
        409,
        'TERM_INACTIVE',
        'Requests can only be submitted when an academic term is active'
      );
    }

    if (parsed.type === 'STREAM_TRANSFER') {
      const existingPending = await prisma.approvalRequest.findFirst({
        where: {
          requesterId: student.id,
          type: 'STREAM_TRANSFER',
          status: 'PENDING',
        },
        select: { id: true },
      });
      if (existingPending) {
        throw new DomainError(
          409,
          'DUPLICATE_REQUEST',
          'You already have a pending stream transfer request'
        );
      }

      const [placement, targetClass] = await Promise.all([
        prisma.classPlacement.findUnique({
          where: {
            studentId_termId: { studentId: student.id, termId: activeTerm.id },
          },
          select: {
            id: true,
            status: true,
            schoolClassId: true,
            schoolClass: {
              select: { id: true, name: true, level: true },
            },
          },
        }),
        prisma.schoolClass.findUnique({
          where: { id: parsed.targetClassId },
          select: {
            id: true,
            name: true,
            level: true,
            termId: true,
            capacity: true,
            _count: {
              select: { placements: { where: { status: 'ACTIVE' } } },
            },
          },
        }),
      ]);

      if (!placement || placement.status !== 'ACTIVE') {
        throw new DomainError(
          409,
          'NO_ACTIVE_PLACEMENT',
          'You must have an active class placement in the current term to request a stream transfer'
        );
      }
      if (!targetClass) {
        throw new DomainError(404, 'NOT_FOUND', 'Target class was not found');
      }
      if (targetClass.termId !== activeTerm.id) {
        throw new DomainError(
          409,
          'TERM_INACTIVE',
          'Target class must belong to the active term'
        );
      }
      if (targetClass.id === placement.schoolClassId) {
        throw new DomainError(
          400,
          'SAME_CLASS',
          'Target class must be different from your current class'
        );
      }
      if (targetClass.level !== placement.schoolClass.level) {
        throw new DomainError(
          400,
          'INVALID_TRANSFER_LEVEL',
          'Stream transfers must target a class at your current grade level'
        );
      }
      if (targetClass._count.placements >= targetClass.capacity) {
        throw new DomainError(
          409,
          'CLASS_CAPACITY_EXCEEDED',
          `Class ${targetClass.name} has reached its capacity (${targetClass.capacity})`
        );
      }

      const created = await prisma.approvalRequest.create({
        data: {
          type: 'STREAM_TRANSFER',
          status: 'PENDING',
          requesterId: student.id,
          targetClassId: targetClass.id,
          reason: parsed.reason,
        },
        include: APPROVAL_REQUEST_INCLUDE,
      });

      await writeAuditLog({
        actorId: student.id,
        action: 'APPROVAL_REQUEST_SUBMITTED',
        entityType: 'ApprovalRequest',
        entityId: created.id,
        metadata: {
          type: created.type,
          targetClassId: created.targetClassId,
        },
      });

      return NextResponse.json({ request: created }, { status: 201 });
    }

    // SUBJECT_CHANGE branch
    const existingPendingSubject = await prisma.approvalRequest.findFirst({
      where: {
        requesterId: student.id,
        type: 'SUBJECT_CHANGE',
        courseId: parsed.courseId,
        status: 'PENDING',
      },
      select: { id: true },
    });
    if (existingPendingSubject) {
      throw new DomainError(
        409,
        'DUPLICATE_REQUEST',
        'You already have a pending subject change request for this subject'
      );
    }

    const activePlacement = await prisma.classPlacement.findUnique({
      where: {
        studentId_termId: { studentId: student.id, termId: activeTerm.id },
      },
      select: {
        status: true,
        schoolClass: { select: { level: true } },
      },
    });

    const studentLevel =
      profile?.gradeLevel ??
      (activePlacement?.status === 'ACTIVE' ? activePlacement.schoolClass.level : null);

    if (!studentLevel || !ELIGIBLE_SUBJECT_CHANGE_LEVELS.has(studentLevel)) {
      throw new DomainError(
        400,
        'GRADE_LEVEL_NOT_ELIGIBLE',
        'Subject change requests are only available for Form 3 to Form 6 students'
      );
    }

    const [course, existingEnrollment] = await Promise.all([
      prisma.course.findUnique({
        where: { id: parsed.courseId },
        select: {
          id: true,
          code: true,
          termId: true,
          isCompulsory: true,
          schoolClassId: true,
          term: { select: { isActive: true } },
          schoolClass: { select: { level: true } },
        },
      }),
      prisma.enrollment.findUnique({
        where: {
          courseId_studentId: {
            courseId: parsed.courseId,
            studentId: student.id,
          },
        },
        select: { id: true, status: true },
      }),
    ]);

    if (!course) {
      throw new DomainError(404, 'NOT_FOUND', 'Target subject was not found');
    }
    if (!course.term.isActive) {
      throw new DomainError(
        409,
        'TERM_INACTIVE',
        'Target subject must belong to the active term'
      );
    }
    if (course.isCompulsory) {
      throw new DomainError(
        400,
        'COMPULSORY_SUBJECT',
        'Compulsory subjects cannot be added or dropped via subject change requests'
      );
    }

    if (parsed.subjectAction === 'ADD') {
      if (
        course.schoolClassId !== null &&
        course.schoolClass?.level !== studentLevel
      ) {
        throw new DomainError(
          400,
          'INVALID_SUBJECT_LEVEL',
          'Target subject does not match your grade level'
        );
      }
      if (existingEnrollment?.status === 'ACTIVE') {
        throw new DomainError(
          409,
          'ALREADY_ENROLLED',
          'You are already actively enrolled in this subject'
        );
      }
      await assertStudentCanEnrollInCourse(prisma, student.id, course.id);
    } else {
      if (!existingEnrollment || existingEnrollment.status !== 'ACTIVE') {
        throw new DomainError(
          400,
          'NOT_ENROLLED',
          'You do not have an active enrollment in this subject to drop'
        );
      }
    }

    const created = await prisma.approvalRequest.create({
      data: {
        type: 'SUBJECT_CHANGE',
        status: 'PENDING',
        requesterId: student.id,
        courseId: course.id,
        subjectAction: parsed.subjectAction,
        reason: parsed.reason,
      },
      include: APPROVAL_REQUEST_INCLUDE,
    });

    await writeAuditLog({
      actorId: student.id,
      action: 'APPROVAL_REQUEST_SUBMITTED',
      entityType: 'ApprovalRequest',
      entityId: created.id,
      metadata: {
        type: created.type,
        courseId: created.courseId,
        subjectAction: created.subjectAction,
      },
    });

    return NextResponse.json({ request: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
