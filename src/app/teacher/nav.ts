import type { NavItem } from '@/components/AppShell';

export const TEACHER_NAV_ITEMS: readonly NavItem[] = [
  { href: '/teacher', label: 'My Courses', icon: 'courses' },
] as const;
