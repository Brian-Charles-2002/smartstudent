import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { TeacherChatWidget } from '@/components/teacher/TeacherChatWidget';
import { requireSession, type AuthUser, type Role } from '@/lib/auth/guards';
import { TEACHER_NAV_ITEMS } from './nav';

export const dynamic = 'force-dynamic';

const ROLE_HOME: Record<Role, string> = {
  ADMIN: '/admin',
  TEACHER: '/teacher',
  STUDENT: '/student',
};

export default async function TeacherLayout({ children }: { children: ReactNode }) {
  let user: AuthUser;
  try {
    user = await requireSession();
  } catch {
    redirect('/login');
  }

  if (user.role !== 'TEACHER') {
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
      navItems={TEACHER_NAV_ITEMS}
    >
      {children}
      <TeacherChatWidget />
    </AppShell>
  );
}
