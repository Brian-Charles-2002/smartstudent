import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody } from '@/lib/admin/helpers';
import {
  assertReliefTeacherHasNoConflict,
  assertStudentCanEnrollInCourse,
} from '@/lib/admin/scheduling';
import { APPROVAL_REQUEST_INCLUDE } from '@/lib/approvals';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const decideApprovalSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
  decisionNote: z.string().trim().max(1000).nullable().optional(),
  substituteTeacherId: z.string().trim().min(1).nullable().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ requestId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { requestId } = await context.params;
    const rawBody = await parseJsonBody(req);
    const parsed = decideApprovalSchema.parse(rawBody);

    const updated = await prisma.$transaction(async (tx) => {
      const approvalRequest = await tx.approvalRequest.findUnique({
        where: { id: requestId },
        select: {
          id: true,
          type: true,
          status: true,
          requesterId: true,
          courseId: true,
          subjectAction: true,
          targetClassId: true,
          leaveStartDate: true,
          leaveEndDate: true,
          substituteTeacherId: true,
          requester: {
            select: {
              id: true,
              isActive: true,
              studentProfile: {
                select: { academicStatus: true },
              },
            },
          },
          course: {
            select: {
              id: true,
              termId: true,
              isCompulsory: true,
              term: { select: { isActive: true } },
            },
          },
        },
      });

      if (!approvalRequest) {
        throw new DomainError(404, 'NOT_FOUND', 'Approval request was not found');
      }
      if (approvalRequest.status !== 'PENDING') {
        throw new DomainError(
          409,
          'REQUEST_ALREADY_DECIDED',
          'This approval request has already been decided'
        );
      }

      const now = new Date();
      let finalSubstituteTeacherId = approvalRequest.substituteTeacherId;

      if (parsed.status === 'APPROVED') {
        if (approvalRequest.type === 'STREAM_TRANSFER') {
          if (!approvalRequest.targetClassId) {
            throw new DomainError(
              400,
              'VALIDATION_ERROR',
              'Stream transfer request is missing targetClassId'
            );
          }

          if (
            !approvalRequest.requester.isActive ||
            (approvalRequest.requester.studentProfile &&
              approvalRequest.requester.studentProfile.academicStatus !== 'ACTIVE')
          ) {
            throw new DomainError(
              409,
              'STUDENT_NOT_ACTIVE',
              'Only active students can complete a stream transfer'
            );
          }

          const activeTerm = await tx.term.findFirst({
            where: { isActive: true },
            select: { id: true },
          });
          if (!activeTerm) {
            throw new DomainError(
              409,
              'TERM_INACTIVE',
              'No active term found to execute stream transfer'
            );
          }

          const [existingPlacement, targetClass] = await Promise.all([
            tx.classPlacement.findUnique({
              where: {
                studentId_termId: {
                  studentId: approvalRequest.requesterId,
                  termId: activeTerm.id,
                },
              },
              select: {
                id: true,
                status: true,
                schoolClassId: true,
                schoolClass: { select: { id: true, level: true } },
              },
            }),
            tx.schoolClass.findUnique({
              where: { id: approvalRequest.targetClassId },
              select: {
                id: true,
                name: true,
                level: true,
                termId: true,
                capacity: true,
                placements: {
                  where: { status: 'ACTIVE' },
                  select: { studentId: true },
                },
                subjects: {
                  where: { isCompulsory: true, termId: activeTerm.id },
                  select: { id: true },
                  orderBy: { code: 'asc' },
                },
              },
            }),
          ]);

          if (!existingPlacement || existingPlacement.status !== 'ACTIVE') {
            throw new DomainError(
              409,
              'NO_ACTIVE_PLACEMENT',
              'Student does not have an active class placement in the active term'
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
          if (targetClass.id === existingPlacement.schoolClassId) {
            throw new DomainError(
              400,
              'SAME_CLASS',
              'Student is already placed in the target class'
            );
          }
          if (targetClass.level !== existingPlacement.schoolClass.level) {
            throw new DomainError(
              400,
              'INVALID_TRANSFER_LEVEL',
              'Target class level does not match the student current class level'
            );
          }
          if (targetClass.placements.length >= targetClass.capacity) {
            throw new DomainError(
              409,
              'CLASS_CAPACITY_EXCEEDED',
              `Target class ${targetClass.name} capacity (${targetClass.capacity}) has been reached`
            );
          }

          const oldClassId = existingPlacement.schoolClassId;

          // Update existing (studentId, termId) ClassPlacement row in-place
          await tx.classPlacement.update({
            where: { id: existingPlacement.id },
            data: {
              schoolClassId: targetClass.id,
              status: 'ACTIVE',
              placedAt: now,
            },
          });

          // Soft-drop all ACTIVE enrollments on the old stream's subjects
          await tx.enrollment.updateMany({
            where: {
              studentId: approvalRequest.requesterId,
              status: 'ACTIVE',
              course: { schoolClassId: oldClassId },
            },
            data: {
              status: 'DROPPED',
              droppedAt: now,
            },
          });

          // Enroll/upsert compulsory subjects of the target class with conflict/capacity checks
          for (const subject of targetClass.subjects) {
            await assertStudentCanEnrollInCourse(
              tx,
              approvalRequest.requesterId,
              subject.id
            );
            await tx.enrollment.upsert({
              where: {
                courseId_studentId: {
                  courseId: subject.id,
                  studentId: approvalRequest.requesterId,
                },
              },
              update: {
                status: 'ACTIVE',
                droppedAt: null,
              },
              create: {
                courseId: subject.id,
                studentId: approvalRequest.requesterId,
                status: 'ACTIVE',
                droppedAt: null,
              },
            });
          }
        } else if (approvalRequest.type === 'SUBJECT_CHANGE') {
          if (
            !approvalRequest.requester.isActive ||
            (approvalRequest.requester.studentProfile &&
              approvalRequest.requester.studentProfile.academicStatus !== 'ACTIVE')
          ) {
            throw new DomainError(
              409,
              'STUDENT_NOT_ACTIVE',
              'Only active students can complete a subject change'
            );
          }
          if (!approvalRequest.course || !approvalRequest.subjectAction) {
            throw new DomainError(
              400,
              'VALIDATION_ERROR',
              'Subject change request is missing course or subjectAction'
            );
          }
          if (!approvalRequest.course.term.isActive) {
            throw new DomainError(
              409,
              'TERM_INACTIVE',
              'Subject belongs to an inactive term'
            );
          }
          if (approvalRequest.course.isCompulsory) {
            throw new DomainError(
              400,
              'COMPULSORY_SUBJECT',
              'Compulsory subjects cannot be changed via subject change approval'
            );
          }

          const existingEnrollment = await tx.enrollment.findUnique({
            where: {
              courseId_studentId: {
                courseId: approvalRequest.course.id,
                studentId: approvalRequest.requesterId,
              },
            },
            select: { id: true, status: true },
          });

          if (approvalRequest.subjectAction === 'ADD') {
            if (existingEnrollment?.status === 'ACTIVE') {
              throw new DomainError(
                409,
                'ALREADY_ENROLLED',
                'Student is already actively enrolled in this subject'
              );
            }
            await assertStudentCanEnrollInCourse(
              tx,
              approvalRequest.requesterId,
              approvalRequest.course.id
            );
            await tx.enrollment.upsert({
              where: {
                courseId_studentId: {
                  courseId: approvalRequest.course.id,
                  studentId: approvalRequest.requesterId,
                },
              },
              update: {
                status: 'ACTIVE',
                droppedAt: null,
              },
              create: {
                courseId: approvalRequest.course.id,
                studentId: approvalRequest.requesterId,
                status: 'ACTIVE',
                droppedAt: null,
              },
            });
          } else {
            if (!existingEnrollment || existingEnrollment.status !== 'ACTIVE') {
              throw new DomainError(
                409,
                'NOT_ENROLLED',
                'Student is not actively enrolled in this subject'
              );
            }
            await tx.enrollment.update({
              where: { id: existingEnrollment.id },
              data: {
                status: 'DROPPED',
                droppedAt: now,
              },
            });
          }
        } else if (approvalRequest.type === 'TEACHER_LEAVE') {
          if (approvalRequest.course && !approvalRequest.course.term.isActive) {
            throw new DomainError(
              409,
              'TERM_INACTIVE',
              'Cannot approve leave coverage for a subject in an inactive term'
            );
          }

          finalSubstituteTeacherId =
            parsed.substituteTeacherId !== undefined
              ? parsed.substituteTeacherId
              : approvalRequest.substituteTeacherId;

          if (finalSubstituteTeacherId !== null && finalSubstituteTeacherId !== undefined) {
            if (finalSubstituteTeacherId === approvalRequest.requesterId) {
              throw new DomainError(
                400,
                'INVALID_SUBSTITUTE_TEACHER',
                'A teacher cannot be assigned as their own relief teacher'
              );
            }

            const substitute = await tx.user.findUnique({
              where: { id: finalSubstituteTeacherId },
              select: { id: true, role: true, isActive: true },
            });
            if (!substitute) {
              throw new DomainError(404, 'NOT_FOUND', 'Substitute teacher was not found');
            }
            if (substitute.role !== 'TEACHER') {
              throw new DomainError(
                400,
                'INVALID_TEACHER',
                'Substitute user must have the TEACHER role'
              );
            }
            if (!substitute.isActive) {
              throw new DomainError(
                400,
                'INACTIVE_TEACHER',
                'Substitute teacher account must be active'
              );
            }

            let termId: string;
            if (approvalRequest.course) {
              termId = approvalRequest.course.termId;
            } else {
              const activeTerm = await tx.term.findFirst({
                where: { isActive: true },
                select: { id: true },
              });
              if (!activeTerm) {
                throw new DomainError(
                  409,
                  'TERM_INACTIVE',
                  'No active term found to verify relief schedule'
                );
              }
              termId = activeTerm.id;
            }

            await assertReliefTeacherHasNoConflict(
              tx,
              finalSubstituteTeacherId,
              approvalRequest.requesterId,
              termId,
              approvalRequest.courseId,
              approvalRequest.leaveStartDate,
              approvalRequest.leaveEndDate
            );
          }
        }
      }

      const guard = await tx.approvalRequest.updateMany({
        where: { id: requestId, status: 'PENDING' },
        data: {
          status: parsed.status,
          decisionNote: parsed.decisionNote ?? null,
          reviewedById: admin.id,
          reviewedAt: now,
          ...(approvalRequest.type === 'TEACHER_LEAVE' && parsed.status === 'APPROVED'
            ? { substituteTeacherId: finalSubstituteTeacherId ?? null }
            : {}),
        },
      });

      if (guard.count !== 1) {
        throw new DomainError(
          409,
          'REQUEST_ALREADY_DECIDED',
          'This approval request has already been decided'
        );
      }

      return tx.approvalRequest.findUniqueOrThrow({
        where: { id: requestId },
        include: APPROVAL_REQUEST_INCLUDE,
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 }
    );

    await writeAuditLog({
      actorId: admin.id,
      action: 'APPROVAL_REQUEST_DECIDED',
      entityType: 'ApprovalRequest',
      entityId: updated.id,
      metadata: {
        type: updated.type,
        status: updated.status,
        requesterId: updated.requesterId,
        courseId: updated.courseId,
        subjectAction: updated.subjectAction,
        targetClassId: updated.targetClassId,
        substituteTeacherId: updated.substituteTeacherId,
        decisionNote: updated.decisionNote,
      },
    });

    return NextResponse.json({ request: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
