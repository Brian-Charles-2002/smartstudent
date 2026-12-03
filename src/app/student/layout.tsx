import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { StudentChatWidget } from '@/components/student/StudentChatWidget';
import { requireSession, type AuthUser, type Role } from '@/lib/auth/guards';
import { STUDENT_NAV_ITEMS } from './nav';

export const dynamic = 'force-dynamic';

const ROLE_HOME: Record<Role, string> = {
  ADMIN: '/admin',
  TEACHER: '/teacher',
  STUDENT: '/student',
};

export default async function StudentLayout({ children }: { children: ReactNode }) {
  let user: AuthUser;
  try {
    user = await requireSession();
  } catch {
    redirect('/login');
  }

  if (user.role !== 'STUDENT') {
    redirect(ROLE_HOME[user.role] ?? '/login');
  }

  return (
    <AppShell
      user={{
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      }}
      navItems={STUDENT_NAV_ITEMS}
    >
      {children}
      <StudentChatWidget />
    </AppShell>
  );
}
