import type { NavItem } from '@/components/AppShell';

export const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  { href: '/admin', label: 'Overview', icon: 'dashboard' },
  { href: '/admin/users', label: 'Users', icon: 'users' },
  { href: '/admin/courses', label: 'Classes, Terms & Subjects', icon: 'courses' },
  { href: '/admin/schedule', label: 'Schedule & Rooms', icon: 'schedule' },
  { href: '/admin/announcements', label: 'Announcements', icon: 'announcements' },
  { href: '/admin/approvals', label: 'Approvals', icon: 'approvals' },
  { href: '/admin/records', label: 'Records & Reports', icon: 'records' },
  { href: '/admin/fees', label: 'Fees & Invoices', icon: 'fees' },
  { href: '/admin/audit-logs', label: 'Audit Logs', icon: 'audit' },
] as const;
