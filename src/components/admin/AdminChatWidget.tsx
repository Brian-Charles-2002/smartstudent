'use client';

import { FloatingPortalChat } from '@/components/FloatingPortalChat';

const PAGE_LABELS: Record<string, string> = {
  '/admin': 'Overview',
  '/admin/users': 'Users & Guardians',
  '/admin/courses': 'Classes & Subjects',
  '/admin/schedule': 'Rooms & Timetables',
  '/admin/announcements': 'Announcements',
  '/admin/approvals': 'Approvals',
  '/admin/records': 'Records & Rollover',
  '/admin/fees': 'Fees (USD / ZWG)',
  '/admin/audit-logs': 'Audit Logs',
};

function getAdminPageLabel(pathname: string): string {
  if (PAGE_LABELS[pathname]) {
    return PAGE_LABELS[pathname];
  }
  if (pathname.startsWith('/admin/records/report-card/')) {
    return 'Report Card';
  }
  return 'Admin Portal';
}

function getAdminStarterPrompts(pathname: string): string[] {
  if (pathname.startsWith('/admin/fees')) {
    return [
      'Summarize our USD vs ZWG fee collection rates and overdue invoices this term.',
      'How do I bulk-generate Form 4 USD tuition invoices without duplicating existing ones?',
      'Which fee payment methods are supported for recording receipts?',
    ];
  }
  if (pathname.startsWith('/admin/approvals')) {
    return [
      'Summarize all currently pending approval requests by type.',
      'Explain what happens when I approve a Stream Transfer vs Teacher Leave.',
      'Does Relief Teacher approval change permanent subject ownership?',
    ];
  }
  if (pathname.startsWith('/admin/records')) {
    return [
      'Summarize active school classes, scholars, and exam readiness this term.',
      'Explain ZIMSEC Primary Units vs O-Level vs A-Level grading scales.',
      'Walk me through running an Intra-Year vs Year-End term rollover safely.',
    ];
  }
  if (pathname.startsWith('/admin/schedule')) {
    return [
      'How many rooms and timetable slots are scheduled in the active term?',
      'What conflict rules does EduPulse enforce when scheduling lessons?',
      'Summarize pending Teacher Leave requests affecting classes right now.',
    ];
  }
  if (pathname.startsWith('/admin/announcements')) {
    return [
      'Draft a concise Term 3 closing & ZIMSEC exam readiness notice for parents/scholars.',
      'What announcements are currently active or pinned?',
      'How does Division vs Class announcement targeting work?',
    ];
  }
  if (pathname.startsWith('/admin/users')) {
    return [
      'Break down active Admins, Teachers, Scholars (Day vs Boarding) right now.',
      'What CSV columns are required for bulk scholar import?',
      'How do I capture emergency & guardian contacts when onboarding scholars?',
    ];
  }
  if (pathname.startsWith('/admin/courses')) {
    return [
      'List active homeroom classes, teachers, and capacities for this term.',
      'What happens when I place scholars into a homeroom class stream?',
      'How do compulsory vs elective subjects work across Grade 1 to Form 6?',
    ];
  }
  return [
    'Give me a quick operational briefing for this term (scholars, fees, approvals).',
    'Which approvals or overdue fee ledgers need attention right now?',
    'Draft a short staff & scholar notice reminding everyone about term deadlines.',
  ];
}

export function AdminChatWidget() {
  return (
    <FloatingPortalChat
      endpoint="/api/admin/assistant/chat"
      defaultPath="/admin"
      badgeLabel="Admin AI"
      welcomeTitle="EduPulse Admin AI Assistant"
      welcomeDescription="Ask questions about active term classes, ZIMSEC report workflows, pending approvals, or strictly separated USD & ZWG fee ledgers while you work on"
      inputAriaLabel="Message Admin AI assistant"
      getPageLabel={getAdminPageLabel}
      getStarterPrompts={getAdminStarterPrompts}
    />
  );
}
