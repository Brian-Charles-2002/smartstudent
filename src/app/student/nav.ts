import type { NavItem } from '@/components/AppShell';

export const STUDENT_NAV_ITEMS: readonly NavItem[] = [
  { href: '/student', label: 'Dashboard', icon: 'dashboard' },
  { href: '/student/assignments', label: 'Homework', icon: 'courses' },
  { href: '/student/report-card', label: 'Report Cards', icon: 'records' },
  { href: '/student/coach', label: 'AI Study Coach', icon: 'coach' },
  { href: '/student/schedule', label: 'Timetable', icon: 'schedule' },
  { href: '/student/requests', label: 'Requests', icon: 'requests' },
  { href: '/student/fees', label: 'Fees & Statements', icon: 'fees' },
] as const;
