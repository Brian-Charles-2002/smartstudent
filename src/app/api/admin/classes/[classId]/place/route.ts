import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody } from '@/lib/admin/helpers';
import { assertStudentCanEnrollInCourse } from '@/lib/admin/scheduling';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const placeStudentsSchema = z.object({
  studentIds: z
    .array(z.string().trim().min(1, 'studentId cannot be empty'))
    .min(1, 'At least one studentId is required')
    .max(200, 'Cannot place more than 200 students in a single request'),
  autoEnrollCompulsory: z.boolean().optional().default(true),
});

interface SkippedCompulsoryEnrollment {
  studentId: string;
  studentName: string;
  courseId: string;
  courseCode: string;
  code: string;
  reason: string;
}

export async function POST(
  req: Request,
  context: { params: Promise<{ classId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { classId } = await context.params;
    const rawBody = await parseJsonBody(req);
    const parsed = placeStudentsSchema.parse(rawBody);

    const uniqueStudentIds = Array.from(new Set(parsed.studentIds));

    const schoolClass = await prisma.schoolClass.findUnique({
      where: { id: classId },
      select: {
        id: true,
        name: true,
        level: true,
        division: true,
        stream: true,
        termId: true,
        capacity: true,
        term: { select: { id: true, name: true, isActive: true } },
        subjects: {
          where: { isCompulsory: true },
          select: { id: true, code: true, title: true, termId: true },
          orderBy: { code: 'asc' },
        },
      },
    });

    if (!schoolClass) {
      throw new DomainError(404, 'NOT_FOUND', 'School class not found');
    }
    if (!schoolClass.term.isActive) {
      throw new DomainError(
        409,
        'TERM_INACTIVE',
        'Students can only be placed into classes belonging to the active term'
      );
    }

    const students = await prisma.user.findMany({
      where: { id: { in: uniqueStudentIds } },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        studentProfile: { select: { academicStatus: true, studentNumber: true } },
      },
    });

    const studentsById = new Map(students.map((s) => [s.id, s]));
    for (const studentId of uniqueStudentIds) {
      const student = studentsById.get(studentId);
      if (!student) {
        throw new DomainError(404, 'NOT_FOUND', `Student user "${studentId}" not found`);
      }
      if (student.role !== 'STUDENT') {
        throw new DomainError(
          400,
          'INVALID_STUDENT',
          `User "${student.name}" must have the STUDENT role to be placed in a class`
        );
      }
      if (!student.isActive) {
        throw new DomainError(
          409,
          'STUDENT_NOT_ACTIVE',
          `Student "${student.name}" is inactive and cannot be placed`
        );
      }
      if (student.studentProfile && student.studentProfile.academicStatus !== 'ACTIVE') {
        throw new DomainError(
          409,
          'STUDENT_NOT_ACTIVE',
          `Student "${student.name}" academic status is ${student.studentProfile.academicStatus}; only ACTIVE students can be placed`
        );
      }
    }

    const compulsorySubjects = schoolClass.subjects.filter(
      (subj) => subj.termId === schoolClass.termId
    );

    const result = await prisma.$transaction(
      async (tx) => {
        const existingActivePlacements = await tx.classPlacement.findMany({
          where: { schoolClassId: schoolClass.id, status: 'ACTIVE' },
          select: { studentId: true },
        });
        const existingActiveIds = new Set(existingActivePlacements.map((p) => p.studentId));
        const newAdditions = uniqueStudentIds.filter((id) => !existingActiveIds.has(id)).length;
        const projectedActiveCount = existingActiveIds.size + newAdditions;

        if (projectedActiveCount > schoolClass.capacity) {
          throw new DomainError(
            409,
            'CLASS_CAPACITY_EXCEEDED',
            `Class ${schoolClass.name} capacity (${schoolClass.capacity}) would be exceeded (${projectedActiveCount} active placements)`
          );
        }

        const placements = [];
        const movedNow = new Date();
        const priorPlacements = await tx.classPlacement.findMany({
          where: {
            termId: schoolClass.termId,
            studentId: { in: uniqueStudentIds },
            status: 'ACTIVE',
          },
          select: { studentId: true, schoolClassId: true },
        });
        const oldClassByStudentId = new Map(
          priorPlacements.map((p) => [p.studentId, p.schoolClassId])
        );

        for (const studentId of uniqueStudentIds) {
          const oldClassId = oldClassByStudentId.get(studentId);
          if (oldClassId && oldClassId !== schoolClass.id) {
            await tx.enrollment.updateMany({
              where: {
                studentId,
                status: 'ACTIVE',
                course: { schoolClassId: oldClassId, termId: schoolClass.termId },
              },
              data: {
                status: 'DROPPED',
                droppedAt: movedNow,
              },
            });
          }

          const placement = await tx.classPlacement.upsert({
            where: {
              studentId_termId: { studentId, termId: schoolClass.termId },
            },
            update: {
              schoolClassId: schoolClass.id,
              status: 'ACTIVE',
              placedAt: movedNow,
            },
            create: {
              schoolClassId: schoolClass.id,
              studentId,
              termId: schoolClass.termId,
              status: 'ACTIVE',
            },
            select: {
              id: true,
              schoolClassId: true,
              studentId: true,
              termId: true,
              status: true,
              placedAt: true,
            },
          });
          placements.push(placement);
        }

        const skippedStudents: SkippedCompulsoryEnrollment[] = [];
        let enrolledCount = 0;

        if (parsed.autoEnrollCompulsory && compulsorySubjects.length > 0) {
          for (const studentId of uniqueStudentIds) {
            const student = studentsById.get(studentId)!;
            for (const subject of compulsorySubjects) {
              try {
                await assertStudentCanEnrollInCourse(tx, studentId, subject.id);
                await tx.enrollment.upsert({
                  where: {
                    courseId_studentId: { courseId: subject.id, studentId },
                  },
                  update: {
                    status: 'ACTIVE',
                    droppedAt: null,
                  },
                  create: {
                    courseId: subject.id,
                    studentId,
                    status: 'ACTIVE',
                    droppedAt: null,
                  },
                });
                enrolledCount += 1;
              } catch (err) {
                if (err instanceof DomainError) {
                  skippedStudents.push({
                    studentId,
                    studentName: student.name,
                    courseId: subject.id,
                    courseCode: subject.code,
                    code: err.code,
                    reason: err.message,
                  });
                } else {
                  throw err;
                }
              }
            }
          }
        }

        return { placements, skippedStudents, enrolledCount };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 }
    );

    await writeAuditLog({
      actorId: admin.id,
      action: 'CLASS_PLACEMENTS_UPDATED',
      entityType: 'SchoolClass',
      entityId: schoolClass.id,
      metadata: {
        className: schoolClass.name,
        termId: schoolClass.termId,
        placedCount: result.placements.length,
        studentIds: uniqueStudentIds,
        enrolledCount: result.enrolledCount,
        skippedCount: result.skippedStudents.length,
      },
    });

    return NextResponse.json({
      schoolClass: {
        id: schoolClass.id,
        name: schoolClass.name,
        level: schoolClass.level,
        division: schoolClass.division,
        stream: schoolClass.stream,
        termId: schoolClass.termId,
        capacity: schoolClass.capacity,
      },
      placedCount: result.placements.length,
      placements: result.placements,
      skippedStudents: result.skippedStudents,
      enrollmentSummary: {
        compulsorySubjectCount: compulsorySubjects.length,
        enrolledCount: result.enrolledCount,
        skippedCount: result.skippedStudents.length,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
