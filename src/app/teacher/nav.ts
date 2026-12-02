import type { NavItem } from '@/components/AppShell';

export const TEACHER_NAV_ITEMS: readonly NavItem[] = [
  { href: '/teacher', label: 'Class Subjects', icon: 'courses' },
  { href: '/teacher/schedule', label: 'Timetable', icon: 'schedule' },
  { href: '/teacher/requests', label: 'Leave Requests', icon: 'requests' },
] as const;
