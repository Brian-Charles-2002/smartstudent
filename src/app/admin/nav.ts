import type { NavItem } from '@/components/AppShell';

export const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  { href: '/admin', label: 'Overview', icon: 'dashboard' },
  { href: '/admin/users', label: 'Users', icon: 'users' },
  { href: '/admin/courses', label: 'Terms & Courses', icon: 'courses' },
  { href: '/admin/audit-logs', label: 'Audit Logs', icon: 'audit' },
] as const;
