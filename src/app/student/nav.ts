import type { NavItem } from '@/components/AppShell';

export const STUDENT_NAV_ITEMS: readonly NavItem[] = [
  { href: '/student', label: 'Dashboard', icon: 'dashboard' },
  { href: '/student/coach', label: 'AI Study Coach', icon: 'coach' },
] as const;
