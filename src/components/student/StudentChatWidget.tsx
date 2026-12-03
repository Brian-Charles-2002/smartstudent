'use client';

import { usePathname } from 'next/navigation';
import { FloatingPortalChat } from '@/components/FloatingPortalChat';

const STUDENT_PAGE_LABELS: Record<string, string> = {
  '/student': 'Dashboard & My School Day',
  '/student/assignments': 'Homework & Assessments Hub',
  '/student/report-card': 'ZIMSEC Report Cards & Target Calculator',
  '/student/schedule': 'Weekly Timetable',
  '/student/requests': 'Leave & Subject Requests',
  '/student/fees': 'USD & ZWG Fee Statements',
};

function getStudentPageLabel(pathname: string): string {
  if (STUDENT_PAGE_LABELS[pathname]) {
    return STUDENT_PAGE_LABELS[pathname];
  }
  if (pathname.startsWith('/student/courses/')) {
    return 'Subject Workspace';
  }
  return 'Student Portal';
}

function getStudentStarterPrompts(pathname: string): string[] {
  if (pathname.startsWith('/student/assignments')) {
    return [
      'Which homework or assessments should I submit first?',
      'Which overdue tasks are pulling down my average most?',
      'How do I improve on my weakest subject topic this week?',
    ];
  }
  if (pathname.startsWith('/student/report-card')) {
    return [
      'What do I need on remaining work to reach my target ZIMSEC grade?',
      'Which subject needs the most urgent revision before term exams?',
      'Summarize my strengths and weak topics across all subjects.',
    ];
  }
  if (pathname.startsWith('/student/courses/')) {
    return [
      'What score do I need on remaining work in this subject?',
      'Which topic in this subject is hurting my average most?',
      'Give me a 3-step revision plan for my weakest topic.',
    ];
  }
  if (pathname.startsWith('/student/fees')) {
    return [
      'What homework deadlines are coming up this week?',
      'What should I focus on studying tonight?',
      'How is my overall term attendance looking?',
    ];
  }
  return [
    'What should I focus on studying this week?',
    'What do I need on remaining work to reach 75% (Grade A)?',
    'Which topic is hurting my average most right now?',
  ];
}

export function StudentChatWidget() {
  const pathname = usePathname() || '/student';

  // Dedicated AI Study Coach page already hosts the full chat & quiz experience
  if (pathname === '/student/coach') {
    return null;
  }

  return (
    <FloatingPortalChat
      endpoint="/api/student/coach/chat"
      defaultPath="/student"
      badgeLabel="Study Coach"
      welcomeTitle="EduPulse AI Study Coach"
      welcomeDescription="Ask about your homework deadlines, weak topics, or ZIMSEC target grades while browsing"
      inputAriaLabel="Message AI Study Coach"
      getPageLabel={getStudentPageLabel}
      getStarterPrompts={getStudentStarterPrompts}
    />
  );
}
