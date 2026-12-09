import { NextResponse } from 'next/server';
import {
  formatStudentInvoice,
  STUDENT_INVOICE_INCLUDE,
  summarizeInvoicesByCurrency,
} from '@/lib/admin/fees';
import { SCHEDULE_SLOT_INCLUDE } from '@/lib/admin/scheduling';
import { formatGradeLevelLabel } from '@/lib/analytics/zimsecGrading';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import {
  getSchoolCurrentHm,
  getSchoolDateString,
  getSchoolDayOfWeek,
} from '@/lib/time/schoolTime';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const now = new Date();
    const todayUtc = getSchoolDateString(now);
    const todayDayOfWeek = getSchoolDayOfWeek(now);
    const currentHm = getSchoolCurrentHm(now);

    const [activeTerm, studentUser, todaySlots, activeLeaves, lessonAttendance, invoiceRecords] =
      await Promise.all([
        prisma.term.findFirst({
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            academicYear: true,
            termNumber: true,
            startDate: true,
            endDate: true,
            isActive: true,
          },
        }),
        prisma.user.findUniqueOrThrow({
          where: { id: student.id },
          select: {
            id: true,
            name: true,
            email: true,
            studentProfile: {
              select: {
                studentNumber: true,
                gradeLevel: true,
                scholarType: true,
                boardingHouse: true,
                guardianName: true,
                guardianEmail: true,
                guardianPhone: true,
                emergencyContact: true,
                academicStatus: true,
              },
            },
          },
        }),
        prisma.scheduleSlot.findMany({
          where: {
            dayOfWeek: todayDayOfWeek,
            course: {
              term: { isActive: true },
              enrollments: {
                some: {
                  studentId: student.id,
                  status: 'ACTIVE',
                },
              },
            },
          },
          include: SCHEDULE_SLOT_INCLUDE,
          orderBy: [{ startTime: 'asc' }, { room: { code: 'asc' } }],
        }),
        prisma.approvalRequest.findMany({
          where: {
            type: 'TEACHER_LEAVE',
            status: 'APPROVED',
            substituteTeacherId: { not: null },
            leaveStartDate: { lte: todayUtc },
            leaveEndDate: { gte: todayUtc },
          },
          select: {
            requesterId: true,
            courseId: true,
            substituteTeacher: {
              select: { id: true, name: true },
            },
          },
        }),
        prisma.attendanceRecord.findMany({
          where: {
            studentId: student.id,
            course: { term: { isActive: true } },
          },
          select: { status: true },
        }),
        prisma.studentInvoice.findMany({
          where: { studentId: student.id },
          include: STUDENT_INVOICE_INCLUDE,
          orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
        }),
      ]);

    const [placement, conductNotesRaw, recentGradedRaw] = await Promise.all([
      activeTerm
        ? prisma.classPlacement.findUnique({
            where: {
              studentId_termId: {
                studentId: student.id,
                termId: activeTerm.id,
              },
            },
            select: {
              id: true,
              status: true,
              schoolClass: {
                select: {
                  id: true,
                  name: true,
                  level: true,
                  division: true,
                  stream: true,
                  classTeacher: {
                    select: { id: true, name: true, email: true },
                  },
                },
              },
            },
          })
        : Promise.resolve(null),
      activeTerm
        ? prisma.studentConductNote.findMany({
            where: {
              studentId: student.id,
              termId: activeTerm.id,
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 25,
            select: {
              id: true,
              type: true,
              category: true,
              points: true,
              note: true,
              createdAt: true,
              recordedBy: {
                select: { name: true },
              },
            },
          })
        : Promise.resolve([]),
      activeTerm
        ? prisma.submission.findMany({
            where: {
              studentId: student.id,
              status: 'GRADED',
              assignment: { course: { termId: activeTerm.id } },
            },
            orderBy: [{ gradedAt: 'desc' }, { id: 'desc' }],
            take: 5,
            select: {
              id: true,
              score: true,
              feedback: true,
              gradedAt: true,
              assignment: {
                select: {
                  id: true,
                  title: true,
                  category: true,
                  maxScore: true,
                  course: {
                    select: {
                      id: true,
                      code: true,
                      title: true,
                    },
                  },
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const homeroomRecords = placement
      ? await prisma.homeroomAttendanceRecord.findMany({
          where: {
            schoolClassId: placement.schoolClass.id,
            studentId: student.id,
          },
          orderBy: [{ date: 'desc' }],
          select: {
            date: true,
            status: true,
            note: true,
          },
        })
      : [];

    const todayHomeroom = homeroomRecords.find((r) => r.date === todayUtc) ?? null;
    const homeroomCounts = {
      present: 0,
      late: 0,
      absent: 0,
      excused: 0,
      total: homeroomRecords.length,
    };
    for (const r of homeroomRecords) {
      if (r.status === 'PRESENT') homeroomCounts.present += 1;
      else if (r.status === 'LATE') homeroomCounts.late += 1;
      else if (r.status === 'ABSENT') homeroomCounts.absent += 1;
      else if (r.status === 'EXCUSED') homeroomCounts.excused += 1;
    }

    const lessonCounts = {
      present: 0,
      late: 0,
      absent: 0,
      excused: 0,
      total: lessonAttendance.length,
    };
    for (const r of lessonAttendance) {
      if (r.status === 'PRESENT') lessonCounts.present += 1;
      else if (r.status === 'LATE') lessonCounts.late += 1;
      else if (r.status === 'ABSENT') lessonCounts.absent += 1;
      else if (r.status === 'EXCUSED') lessonCounts.excused += 1;
    }

    let nextPeriodMarked = false;
    const todayLessons = todaySlots.map((slot) => {
      const matchingLeave = activeLeaves.find(
        (leave) =>
          leave.courseId === slot.courseId ||
          (leave.courseId === null && leave.requesterId === slot.course.teacherId)
      );
      const isNext = !nextPeriodMarked && slot.endTime >= currentHm;
      if (isNext) {
        nextPeriodMarked = true;
      }
      return {
        slotId: slot.id,
        courseId: slot.courseId,
        courseCode: slot.course.code,
        courseTitle: slot.course.title,
        teacherName: slot.course.teacher.name,
        reliefTeacherName: matchingLeave?.substituteTeacher?.name ?? null,
        roomCode: slot.room.code,
        roomName: slot.room.name,
        building: slot.room.building,
        dayOfWeek: slot.dayOfWeek,
        startTime: slot.startTime,
        endTime: slot.endTime,
        isNext,
      };
    });

    let meritPoints = 0;
    let demeritPoints = 0;
    let meritCount = 0;
    let demeritCount = 0;
    let pastoralCount = 0;

    for (const note of conductNotesRaw) {
      if (note.type === 'MERIT') {
        meritCount += 1;
        meritPoints += Math.abs(note.points);
      } else if (note.type === 'DEMERIT') {
        demeritCount += 1;
        demeritPoints += Math.abs(note.points);
      } else {
        pastoralCount += 1;
      }
    }

    const conductSummary = {
      meritPoints,
      demeritPoints,
      netPoints: meritPoints - demeritPoints,
      meritCount,
      demeritCount,
      pastoralCount,
      recentNotes: conductNotesRaw.slice(0, 8).map((n) => ({
        id: n.id,
        type: n.type,
        category: n.category,
        points: n.points,
        note: n.note,
        createdAt: n.createdAt.toISOString(),
        recordedByName: n.recordedBy.name,
      })),
    };

    // Strict USD vs ZWG currency separation for Parent Digest
    const formattedInvoices = invoiceRecords.map((inv) => formatStudentInvoice(inv, now));
    const feeSummary = summarizeInvoicesByCurrency(formattedInvoices, now);

    const profile = studentUser.studentProfile;
    const gradeLevelCode =
      profile?.gradeLevel ?? placement?.schoolClass.level ?? 'FORM_1';

    return NextResponse.json({
      todayDate: todayUtc,
      todayDayOfWeek,
      activeTerm,
      todayLessons,
      homeroom: placement
        ? {
            schoolClassId: placement.schoolClass.id,
            className: placement.schoolClass.name,
            level: placement.schoolClass.level,
            levelLabel: formatGradeLevelLabel(placement.schoolClass.level),
            stream: placement.schoolClass.stream,
            classTeacher: placement.schoolClass.classTeacher,
            todayStatus: todayHomeroom?.status ?? null,
            todayNote: todayHomeroom?.note ?? null,
            termCounts: homeroomCounts,
          }
        : null,
      lessonAttendance: lessonCounts,
      conduct: conductSummary,
      parentDigest: {
        generatedAt: now.toISOString(),
        student: {
          name: studentUser.name,
          email: studentUser.email,
          studentNumber: profile?.studentNumber ?? null,
          gradeLevel: gradeLevelCode,
          gradeLevelLabel: formatGradeLevelLabel(gradeLevelCode),
          scholarType: profile?.scholarType ?? null,
          boardingHouse: profile?.boardingHouse ?? null,
          guardianName: profile?.guardianName ?? null,
          guardianEmail: profile?.guardianEmail ?? null,
          guardianPhone: profile?.guardianPhone ?? null,
          emergencyContact: profile?.emergencyContact ?? null,
        },
        fees: {
          usd: feeSummary.usd,
          zwg: feeSummary.zwg,
        },
        recentGraded: recentGradedRaw.map((g) => ({
          id: g.id,
          courseId: g.assignment.course.id,
          courseCode: g.assignment.course.code,
          courseTitle: g.assignment.course.title,
          assignmentTitle: g.assignment.title,
          category: g.assignment.category,
          score: g.score,
          maxScore: g.assignment.maxScore,
          pct:
            g.score !== null && g.assignment.maxScore > 0
              ? Number(((g.score / g.assignment.maxScore) * 100).toFixed(1))
              : null,
          feedback: g.feedback,
          gradedAt: g.gradedAt?.toISOString() ?? null,
        })),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
