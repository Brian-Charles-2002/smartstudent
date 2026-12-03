'use client';

import { FloatingPortalChat } from '@/components/FloatingPortalChat';

const TEACHER_PAGE_LABELS: Record<string, string> = {
  '/teacher': 'My Teaching Day & Subjects',
  '/teacher/homeroom': 'My Homeroom Hub',
  '/teacher/schedule': 'Weekly Timetable',
  '/teacher/requests': 'Leave Requests',
};

function getTeacherPageLabel(pathname: string): string {
  if (TEACHER_PAGE_LABELS[pathname]) {
    return TEACHER_PAGE_LABELS[pathname];
  }
  if (pathname.startsWith('/teacher/courses/')) {
    return 'Classroom & Marksheet';
  }
  return 'Teacher Portal';
}

function getTeacherStarterPrompts(pathname: string): string[] {
  if (pathname.startsWith('/teacher/homeroom')) {
    return [
      'Summarize conduct points and attendance status for my homeroom class.',
      'Which homeroom pupils need a follow-up with guardians this week?',
      'Suggest balanced ZIMSEC termly remark starters based on pupil trends.',
    ];
  }
  if (pathname.startsWith('/teacher/courses/')) {
    return [
      'Which topics in my subjects have the weakest averages right now?',
      'Which pupils are flagged at-risk and what intervention should I try first?',
      'Draft a 5-question ZIMSEC revision starter on my weakest class topic.',
    ];
  }
  if (pathname.startsWith('/teacher/schedule')) {
    return [
      'List my scheduled lessons for today including any relief coverage.',
      'How do I request Subject or Full Leave with temporary Relief coverage?',
      'Which of my classes still need roll call or marking attention?',
    ];
  }
  return [
    'Brief me on my lessons today, pending marking queue, and at-risk pupils.',
    'Which topics need reteaching across my subjects right now?',
    'Summarize my homeroom morning register and conduct status.',
  ];
}

export function TeacherChatWidget() {
  return (
    <FloatingPortalChat
      endpoint="/api/teacher/assistant/chat"
      defaultPath="/teacher"
      badgeLabel="Teacher AI"
      welcomeTitle="EduPulse Teacher AI Copilot"
      welcomeDescription="Ask questions about your subjects, weak topics, pending marking queue, or homeroom pupils while you work on"
      inputAriaLabel="Message Teacher AI assistant"
      getPageLabel={getTeacherPageLabel}
      getStarterPrompts={getTeacherStarterPrompts}
    />
  );
}
