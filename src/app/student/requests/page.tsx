import { redirect } from 'next/navigation';
import {
  StudentRequestsClient,
  type ElectiveCourseOption,
  type TargetClassOption,
} from '@/components/student/StudentRequestsClient';
import { requireSession, type Role } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

const ROLE_HOME: Record<Role, string> = {
  ADMIN: '/admin',
  TEACHER: '/teacher',
  STUDENT: '/student',
};

export default async function StudentRequestsPage() {
  let user;
  try {
    user = await requireSession();
  } catch {
    redirect('/login');
  }

  if (user.role !== 'STUDENT') {
    redirect(ROLE_HOME[user.role] ?? '/login');
  }

  const [profile, activeTerm] = await Promise.all([
    prisma.studentProfile.findUnique({
      where: { userId: user.id },
      select: { gradeLevel: true },
    }),
    prisma.term.findFirst({
      where: { isActive: true },
      select: { id: true, name: true },
    }),
  ]);

  let currentClassName: string | null = null;
  let studentLevel = profile?.gradeLevel ?? null;
  let targetClasses: TargetClassOption[] = [];
  let electiveCourses: ElectiveCourseOption[] = [];

  if (activeTerm) {
    const placement = await prisma.classPlacement.findUnique({
      where: {
        studentId_termId: { studentId: user.id, termId: activeTerm.id },
      },
      select: {
        status: true,
        schoolClassId: true,
        schoolClass: {
          select: { id: true, name: true, level: true },
        },
      },
    });

    if (placement && placement.status === 'ACTIVE') {
      currentClassName = placement.schoolClass.name;
      if (!studentLevel) {
        studentLevel = placement.schoolClass.level;
      }

      const candidateClasses = await prisma.schoolClass.findMany({
        where: {
          termId: activeTerm.id,
          level: placement.schoolClass.level,
          id: { not: placement.schoolClassId },
        },
        select: {
          id: true,
          name: true,
          level: true,
          stream: true,
          capacity: true,
          _count: {
            select: {
              placements: { where: { status: 'ACTIVE' } },
            },
          },
        },
        orderBy: [{ name: 'asc' }],
      });

      targetClasses = candidateClasses.map((cls) => ({
        id: cls.id,
        name: cls.name,
        level: cls.level,
        stream: cls.stream,
        capacity: cls.capacity,
        activePlacedCount: cls._count.placements,
      }));
    }

    const [candidateCourses, activeEnrollments] = await Promise.all([
      prisma.course.findMany({
        where: {
          termId: activeTerm.id,
          isCompulsory: false,
          ...(studentLevel
            ? {
                OR: [
                  { schoolClassId: null },
                  { schoolClass: { level: studentLevel } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          code: true,
          title: true,
          subjectName: true,
          department: true,
          schoolClass: { select: { name: true } },
        },
        orderBy: [{ code: 'asc' }],
      }),
      prisma.enrollment.findMany({
        where: {
          studentId: user.id,
          status: 'ACTIVE',
          course: { termId: activeTerm.id },
        },
        select: { courseId: true },
      }),
    ]);

    const enrolledSet = new Set(activeEnrollments.map((e) => e.courseId));
    electiveCourses = candidateCourses.map((c) => ({
      id: c.id,
      code: c.code,
      title: c.title,
      subjectName: c.subjectName || c.title,
      department: c.department,
      schoolClassName: c.schoolClass?.name ?? null,
      isEnrolled: enrolledSet.has(c.id),
    }));
  }

  return (
    <StudentRequestsClient
      activeTermName={activeTerm?.name ?? null}
      studentLevel={studentLevel}
      currentClassName={currentClassName}
      targetClasses={targetClasses}
      electiveCourses={electiveCourses}
    />
  );
}
