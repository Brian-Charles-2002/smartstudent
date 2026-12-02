'use client';

import type { ReactNode } from 'react';
import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Banknote,
  BookOpen,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  FileSpreadsheet,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  ScrollText,
  Sparkles,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/lib/auth/session';

export type NavIconName =
  | 'dashboard'
  | 'users'
  | 'courses'
  | 'audit'
  | 'attendance'
  | 'coach'
  | 'calendar'
  | 'schedule'
  | 'announcements'
  | 'approvals'
  | 'records'
  | 'fees'
  | 'requests';

export interface NavItem {
  href: string;
  label: string;
  icon?: NavIconName;
}

export interface ShellUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface AppShellProps {
  user: ShellUser;
  navItems: readonly NavItem[];
  children: ReactNode;
}

const ICON_MAP: Record<NavIconName, LucideIcon> = {
  dashboard: LayoutDashboard,
  users: Users,
  courses: BookOpen,
  audit: ScrollText,
  attendance: ClipboardList,
  coach: Sparkles,
  calendar: CalendarDays,
  schedule: CalendarClock,
  announcements: Megaphone,
  approvals: ClipboardCheck,
  records: FileSpreadsheet,
  fees: Banknote,
  requests: Inbox,
};

const ROLE_BADGE_STYLES: Record<Role, string> = {
  ADMIN: 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200',
  TEACHER: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
  STUDENT: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200',
};

const ROLE_PORTAL_LABEL: Record<Role, string> = {
  ADMIN: 'Admin Portal',
  TEACHER: 'Teacher Portal',
  STUDENT: 'Student Portal',
};

function isRouteActive(pathname: string, href: string, allHrefs: string[]): boolean {
  if (pathname === href) return true;
  if (href === '/') return false;
  // Exact match for portal roots (e.g. /admin) when deeper sibling routes exist
  const hasMoreSpecificSibling = allHrefs.some(
    (other) => other !== href && other.startsWith(`${href}/`)
  );
  if (hasMoreSpecificSibling) {
    return pathname === href;
  }
  return pathname.startsWith(`${href}/`);
}

export function AppShell({ user, navItems, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const allHrefs = navItems.map((item) => item.href);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
      setLoggingOut(false);
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <Link
          href={navItems[0]?.href ?? '/'}
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2.5"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <GraduationCap className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-base font-bold tracking-tight text-slate-900">EduPulse</p>
            <p className="text-[11px] font-medium text-slate-500">
              {ROLE_PORTAL_LABEL[user.role]}
            </p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav aria-label="Portal navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navItems.map((item) => {
          const active = isRouteActive(pathname, item.href, allHrefs);
          const Icon = item.icon ? ICON_MAP[item.icon] : LayoutDashboard;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                active
                  ? 'bg-indigo-50 text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400'}`}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-4">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
              <p className="truncate text-xs text-slate-500">{user.email}</p>
            </div>
            <span
              className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold tracking-wide ${ROLE_BADGE_STYLES[user.role]}`}
            >
              {user.role}
            </span>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            {loggingOut ? 'Signing out...' : 'Sign out'}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 lg:flex print:block print:bg-white">
      {/* Desktop sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:block lg:h-screen lg:w-64 lg:shrink-0 lg:border-r lg:border-slate-200 print:hidden">
        {sidebarContent}
      </aside>

      {/* Mobile drawer overlay */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] border-r border-slate-200 shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-sm lg:hidden print:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            <Menu className="h-4 w-4" />
            <span>Menu</span>
          </button>

          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-slate-900">EduPulse</span>
            <span
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${ROLE_BADGE_STYLES[user.role]}`}
            >
              {user.role}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 print:max-w-none print:p-0">
          {children}
        </main>
      </div>
    </div>
  );
}
