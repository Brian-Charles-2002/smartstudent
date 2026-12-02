import { NextResponse } from 'next/server';
import { z } from 'zod';
import { strictDateSchema } from '@/lib/admin/dateSchema';
import { parseJsonBody } from '@/lib/admin/helpers';
import {
  getNextGradeLevel,
  GRADE_LEVELS,
  type GradeLevel,
} from '@/lib/analytics/zimsecGrading';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const targetTermInputSchema = z.object({
  name: z.string().trim().min(1, 'Target term name is required').max(100),
  academicYear: z.number().int().min(2000).max(2100),
  termNumber: z.number().int().min(1).max(3),
  startDate: strictDateSchema('startDate'),
  endDate: strictDateSchema('endDate'),
});

const rawRolloverSchema = z.object({
  mode: z.enum(['INTRA_YEAR', 'YEAR_END']),
  sourceTermId: z.string().trim().min(1, 'sourceTermId is required'),
  targetTermId: z.string().trim().min(1).optional(),
  targetTerm: targetTermInputSchema.optional(),
  // Optional flat destination fields if caller omits nested targetTerm
  name: z.string().trim().min(1).max(100).optional(),
  academicYear: z.number().int().min(2000).max(2100).optional(),
  termNumber: z.number().int().min(1).max(3).optional(),
  startDate: strictDateSchema('startDate').optional(),
  endDate: strictDateSchema('endDate').optional(),
  activateTargetTerm: z.boolean().optional().default(false),
  cloneClassesAndSubjects: z.boolean().optional().default(true),
  carryPlacements: z.boolean().optional().default(false),
  promoteGradeLevels: z.array(z.enum(GRADE_LEVELS)).optional(),
});

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = rawRolloverSchema.parse(rawBody);

    const flatTargetProvided =
      parsed.name !== undefined ||
      parsed.academicYear !== undefined ||
      parsed.termNumber !== undefined ||
      parsed.startDate !== undefined ||
      parsed.endDate !== undefined;

    const resolvedNewTerm =
      parsed.targetTerm ??
      (flatTargetProvided
        ? targetTermInputSchema.parse({
            name: parsed.name,
            academicYear: parsed.academicYear,
            termNumber: parsed.termNumber,
            startDate: parsed.startDate,
            endDate: parsed.endDate,
          })
        : undefined);

    if (parsed.targetTermId && resolvedNewTerm) {
      throw new DomainError(
        400,
        'VALIDATION_ERROR',
        'Provide either targetTermId or targetTerm, not both'
      );
    }
    if (!parsed.targetTermId && !resolvedNewTerm) {
      throw new DomainError(
        400,
        'VALIDATION_ERROR',
        'Either targetTermId or targetTerm details must be provided'
      );
    }

    if (parsed.targetTermId && parsed.targetTermId === parsed.sourceTermId) {
      throw new DomainError(
        400,
        'VALIDATION_ERROR',
        'Target term must be different from source term'
      );
    }

    if (resolvedNewTerm && resolvedNewTerm.endDate.getTime() <= resolvedNewTerm.startDate.getTime()) {
      throw new DomainError(
        400,
        'VALIDATION_ERROR',
        'Target term endDate must be after startDate'
      );
    }

    const sourceTerm = await prisma.term.findUnique({
      where: { id: parsed.sourceTermId },
      select: {
        id: true,
        name: true,
        academicYear: true,
        termNumber: true,
      },
    });
    if (!sourceTerm) {
      throw new DomainError(404, 'NOT_FOUND', 'Source term was not found');
    }

    if (parsed.targetTermId) {
      const existingTarget = await prisma.term.findUnique({
        where: { id: parsed.targetTermId },
        select: { id: true },
      });
      if (!existingTarget) {
        throw new DomainError(404, 'NOT_FOUND', 'Target term was not found');
      }
    } else if (resolvedNewTerm) {
      const duplicate = await prisma.term.findUnique({
        where: {
          academicYear_termNumber: {
            academicYear: resolvedNewTerm.academicYear,
            termNumber: resolvedNewTerm.termNumber,
          },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new DomainError(
          409,
          'DUPLICATE_TERM',
          `A term for academic year ${resolvedNewTerm.academicYear} Term ${resolvedNewTerm.termNumber} already exists`
        );
      }
    }

    const levelsToPromote: GradeLevel[] =
      parsed.mode === 'YEAR_END'
        ? parsed.promoteGradeLevels ?? [...GRADE_LEVELS]
        : [];

    const txResult = await prisma.$transaction(
      async (tx) => {
        let targetTerm;
        let createdNewTerm = false;

        if (parsed.targetTermId) {
          targetTerm = await tx.term.findUniqueOrThrow({
            where: { id: parsed.targetTermId },
          });
        } else {
          const dupInTx = await tx.term.findUnique({
            where: {
              academicYear_termNumber: {
                academicYear: resolvedNewTerm!.academicYear,
                termNumber: resolvedNewTerm!.termNumber,
              },
            },
            select: { id: true },
          });
          if (dupInTx) {
            throw new DomainError(
              409,
              'DUPLICATE_TERM',
              `A term for academic year ${resolvedNewTerm!.academicYear} Term ${resolvedNewTerm!.termNumber} already exists`
            );
          }

          targetTerm = await tx.term.create({
            data: {
              name: resolvedNewTerm!.name,
              academicYear: resolvedNewTerm!.academicYear,
              termNumber: resolvedNewTerm!.termNumber,
              startDate: resolvedNewTerm!.startDate,
              endDate: resolvedNewTerm!.endDate,
              isActive: false,
            },
          });
          createdNewTerm = true;
        }

        if (parsed.activateTargetTerm) {
          await tx.term.updateMany({
            where: { id: { not: targetTerm.id }, isActive: true },
            data: { isActive: false },
          });
          targetTerm = await tx.term.update({
            where: { id: targetTerm.id },
            data: { isActive: true },
          });
        }

        let promotedStudentsCount = 0;
        let graduatedStudentsCount = 0;

        if (parsed.mode === 'YEAR_END' && levelsToPromote.length > 0) {
          const profilesToPromote = await tx.studentProfile.findMany({
            where: {
              academicStatus: 'ACTIVE',
              gradeLevel: { in: levelsToPromote },
              user: { isActive: true, role: 'STUDENT' },
            },
            select: {
              id: true,
              gradeLevel: true,
            },
          });

          for (const profile of profilesToPromote) {
            const nextLevel = getNextGradeLevel(profile.gradeLevel as GradeLevel);
            if (nextLevel === 'GRADUATED') {
              await tx.studentProfile.update({
                where: { id: profile.id },
                data: {
                  gradeLevel: 'GRADUATED',
                  academicStatus: 'GRADUATED',
                },
              });
              graduatedStudentsCount += 1;
            } else {
              await tx.studentProfile.update({
                where: { id: profile.id },
                data: { gradeLevel: nextLevel },
              });
            }
            promotedStudentsCount += 1;
          }
        }

        let clonedClassesCount = 0;
        let clonedSubjectsCount = 0;
        let carriedPlacementsCount = 0;
        let carriedEnrollmentsCount = 0;

        const classIdMap = new Map<string, string>();
        const courseIdMap = new Map<string, string>();
        const shouldCarryPlacements =
          parsed.mode === 'INTRA_YEAR' && parsed.carryPlacements;

        if (parsed.cloneClassesAndSubjects || shouldCarryPlacements) {
          const sourceClasses = await tx.schoolClass.findMany({
            where: { termId: sourceTerm.id },
            select: {
              id: true,
              name: true,
              level: true,
              division: true,
              stream: true,
              classTeacherId: true,
              capacity: true,
            },
            orderBy: { name: 'asc' },
          });

          const existingTargetClasses = await tx.schoolClass.findMany({
            where: { termId: targetTerm.id },
            select: { id: true, name: true },
          });
          const targetClassByName = new Map(
            existingTargetClasses.map((c) => [c.name, c.id])
          );

          for (const srcClass of sourceClasses) {
            const existingId = targetClassByName.get(srcClass.name);
            if (existingId) {
              classIdMap.set(srcClass.id, existingId);
              continue;
            }
            if (!parsed.cloneClassesAndSubjects) {
              continue;
            }
            const createdClass = await tx.schoolClass.create({
              data: {
                name: srcClass.name,
                level: srcClass.level,
                division: srcClass.division,
                stream: srcClass.stream,
                termId: targetTerm.id,
                classTeacherId: srcClass.classTeacherId,
                capacity: srcClass.capacity,
              },
              select: { id: true },
            });
            classIdMap.set(srcClass.id, createdClass.id);
            clonedClassesCount += 1;
          }

          // Match/clone subjects (Course shells only — never ScheduleSlot, Assignment, Submission, Attendance)
          const sourceCourses = await tx.course.findMany({
            where: { termId: sourceTerm.id },
            select: {
              id: true,
              code: true,
              title: true,
              subjectName: true,
              department: true,
              description: true,
              teacherId: true,
              schoolClassId: true,
              isCompulsory: true,
            },
            orderBy: { code: 'asc' },
          });

          const existingTargetCourses = await tx.course.findMany({
            where: { termId: targetTerm.id },
            select: { id: true, code: true },
          });
          const targetCourseByCode = new Map(
            existingTargetCourses.map((c) => [c.code, c.id])
          );

          for (const srcCourse of sourceCourses) {
            const existingId = targetCourseByCode.get(srcCourse.code);
            if (existingId) {
              courseIdMap.set(srcCourse.id, existingId);
              continue;
            }
            if (!parsed.cloneClassesAndSubjects) {
              continue;
            }
            const mappedClassId = srcCourse.schoolClassId
              ? classIdMap.get(srcCourse.schoolClassId) ?? null
              : null;
            const createdCourse = await tx.course.create({
              data: {
                code: srcCourse.code,
                title: srcCourse.title,
                subjectName: srcCourse.subjectName,
                department: srcCourse.department,
                description: srcCourse.description,
                termId: targetTerm.id,
                teacherId: srcCourse.teacherId,
                schoolClassId: mappedClassId,
                isCompulsory: srcCourse.isCompulsory,
              },
              select: { id: true },
            });
            courseIdMap.set(srcCourse.id, createdCourse.id);
            clonedSubjectsCount += 1;
          }
        }

        if (shouldCarryPlacements) {
          const activePlacements = await tx.classPlacement.findMany({
            where: {
              termId: sourceTerm.id,
              status: 'ACTIVE',
              student: {
                isActive: true,
                role: 'STUDENT',
              },
            },
            select: {
              schoolClassId: true,
              studentId: true,
              student: {
                select: {
                  studentProfile: {
                    select: { academicStatus: true },
                  },
                },
              },
            },
          });

          for (const placement of activePlacements) {
            const profileStatus = placement.student.studentProfile?.academicStatus;
            if (profileStatus && profileStatus !== 'ACTIVE') continue;

            const targetClassId = classIdMap.get(placement.schoolClassId);
            if (!targetClassId) continue;

            await tx.classPlacement.upsert({
              where: {
                studentId_termId: {
                  studentId: placement.studentId,
                  termId: targetTerm.id,
                },
              },
              update: {
                schoolClassId: targetClassId,
                status: 'ACTIVE',
              },
              create: {
                schoolClassId: targetClassId,
                studentId: placement.studentId,
                termId: targetTerm.id,
                status: 'ACTIVE',
              },
            });
            carriedPlacementsCount += 1;
          }

          if (courseIdMap.size > 0) {
            const activeEnrollments = await tx.enrollment.findMany({
              where: {
                status: 'ACTIVE',
                courseId: { in: Array.from(courseIdMap.keys()) },
                student: {
                  isActive: true,
                  role: 'STUDENT',
                },
              },
              select: {
                courseId: true,
                studentId: true,
                student: {
                  select: {
                    studentProfile: {
                      select: { academicStatus: true },
                    },
                  },
                },
              },
            });

            for (const enrollment of activeEnrollments) {
              const profileStatus = enrollment.student.studentProfile?.academicStatus;
              if (profileStatus && profileStatus !== 'ACTIVE') continue;

              const targetCourseId = courseIdMap.get(enrollment.courseId);
              if (!targetCourseId) continue;

              await tx.enrollment.upsert({
                where: {
                  courseId_studentId: {
                    courseId: targetCourseId,
                    studentId: enrollment.studentId,
                  },
                },
                update: {
                  status: 'ACTIVE',
                  droppedAt: null,
                },
                create: {
                  courseId: targetCourseId,
                  studentId: enrollment.studentId,
                  status: 'ACTIVE',
                },
              });
              carriedEnrollmentsCount += 1;
            }
          }
        }

        return {
          createdNewTerm,
          targetTerm,
          summary: {
            clonedClassesCount,
            clonedSubjectsCount,
            carriedPlacementsCount,
            carriedEnrollmentsCount,
            promotedStudentsCount,
            graduatedStudentsCount,
          },
        };
      },
      { timeout: 30000 }
    );

    await writeAuditLog({
      actorId: admin.id,
      action: 'TERM_ROLLOVER',
      entityType: 'Term',
      entityId: txResult.targetTerm.id,
      metadata: {
        mode: parsed.mode,
        sourceTermId: sourceTerm.id,
        targetTermId: txResult.targetTerm.id,
        activateTargetTerm: parsed.activateTargetTerm,
        cloneClassesAndSubjects: parsed.cloneClassesAndSubjects,
        carryPlacements: parsed.mode === 'INTRA_YEAR' ? parsed.carryPlacements : false,
        promoteGradeLevels: levelsToPromote,
        ...txResult.summary,
      },
    });

    return NextResponse.json(
      {
        mode: parsed.mode,
        sourceTerm: { id: sourceTerm.id, name: sourceTerm.name },
        targetTerm: txResult.targetTerm,
        summary: txResult.summary,
      },
      { status: txResult.createdNewTerm ? 201 : 200 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
