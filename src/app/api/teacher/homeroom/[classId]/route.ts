import { NextResponse } from 'next/server';
import { STUDENT_PROFILE_SELECT } from '@/lib/admin/helpers';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { requireClassTeacher } from '@/lib/teacher/guards';

export async function GET(
  req: Request,
  context: { params: Promise<{ classId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { classId } = await context.params;
    const schoolClass = await requireClassTeacher(classId, teacher.id);

    const [placements, attendanceRecords, conductNotes] = await Promise.all([
      prisma.classPlacement.findMany({
        where: {
          schoolClassId: schoolClass.id,
          termId: schoolClass.termId,
          status: 'ACTIVE',
          student: { isActive: true, role: 'STUDENT' },
        },
        select: {
          id: true,
          placedAt: true,
          student: {
            select: {
              id: true,
              name: true,
              email: true,
              studentProfile: {
                select: STUDENT_PROFILE_SELECT,
              },
            },
          },
        },
        orderBy: { student: { name: 'asc' } },
      }),
      prisma.homeroomAttendanceRecord.findMany({
        where: { schoolClassId: schoolClass.id },
        orderBy: [{ date: 'desc' }, { studentId: 'asc' }],
        select: {
          id: true,
          schoolClassId: true,
          studentId: true,
          date: true,
          status: true,
          note: true,
          recordedById: true,
          updatedAt: true,
        },
      }),
      prisma.studentConductNote.findMany({
        where: {
          schoolClassId: schoolClass.id,
          termId: schoolClass.termId,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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
      }),
    ]);

    const dates = Array.from(
      new Set(attendanceRecords.map((r) => r.date))
    ).sort((a, b) => b.localeCompare(a));

    const conductByStudent = new Map<
      string,
      { meritCount: number; demeritCount: number; pastoralCount: number; totalPoints: number }
    >();
    for (const n of conductNotes) {
      let bucket = conductByStudent.get(n.studentId);
      if (!bucket) {
        bucket = { meritCount: 0, demeritCount: 0, pastoralCount: 0, totalPoints: 0 };
        conductByStudent.set(n.studentId, bucket);
      }
      if (n.type === 'MERIT') bucket.meritCount += 1;
      else if (n.type === 'DEMERIT') bucket.demeritCount += 1;
      else bucket.pastoralCount += 1;
      bucket.totalPoints += n.points;
    }

    return NextResponse.json({
      schoolClass: {
        id: schoolClass.id,
        name: schoolClass.name,
        level: schoolClass.level,
        division: schoolClass.division,
        stream: schoolClass.stream,
        capacity: schoolClass.capacity,
        termId: schoolClass.termId,
      },
      term: schoolClass.term,
      pupils: placements.map((p) => ({
        placementId: p.id,
        placedAt: p.placedAt,
        id: p.student.id,
        name: p.student.name,
        email: p.student.email,
        profile: p.student.studentProfile,
        conductSummary: conductByStudent.get(p.student.id) ?? {
          meritCount: 0,
          demeritCount: 0,
          pastoralCount: 0,
          totalPoints: 0,
        },
      })),
      attendance: {
        dates,
        records: attendanceRecords,
      },
      conductNotes,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
