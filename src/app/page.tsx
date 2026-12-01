import { redirect } from 'next/navigation';
import { requireSession, type Role } from '@/lib/auth/guards';

export const dynamic = 'force-dynamic';

const ROLE_HOME: Record<Role, string> = {
  ADMIN: '/admin',
  TEACHER: '/teacher',
  STUDENT: '/student',
};

export default async function HomePage() {
  let destination = '/login';

  try {
    const user = await requireSession();
    destination = ROLE_HOME[user.role] ?? '/login';
  } catch {
    destination = '/login';
  }

  redirect(destination);
}
