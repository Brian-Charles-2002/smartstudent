import { redirect } from 'next/navigation';
import { HomeroomHubClient } from '@/components/teacher/HomeroomHubClient';
import type { HomeroomClassOption } from '@/components/teacher/TeacherDashboardClient';
import { requireSession, type Role } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

const ROLE_HOME: Record<Role, string> = {
  ADMIN: '/admin',
  TEACHER: '/teacher',
  STUDENT: '/student',
};

export default async function TeacherHomeroomPage() {
  let user;
  try {
    user = await requireSession();
  } catch {
    redirect('/login');
  }

  if (user.role !== 'TEACHER') {
    redirect(ROLE_HOME[user.role] ?? '/login');
  }

  const homeroomClasses: HomeroomClassOption[] = await prisma.schoolClass.findMany({
    where: {
      classTeacherId: user.id,
      term: { isActive: true },
    },
    select: {
      id: true,
      name: true,
      level: true,
      division: true,
      stream: true,
    },
    orderBy: [{ name: 'asc' }],
  });

  return <HomeroomHubClient homeroomClasses={homeroomClasses} />;
}
