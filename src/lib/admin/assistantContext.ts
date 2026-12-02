import {
  computeTermFeeSummary,
  createEmptyCurrencySummary,
  type CurrencyCollectionSummary,
} from '@/lib/admin/fees';
import {
  computeSchoolAggregateMetrics,
  type SchoolAggregateMetrics,
} from '@/lib/analytics/studentMetrics';
import { prisma } from '@/lib/db';

const ADMIN_PAGE_LABELS: Record<string, string> = {
  '/admin': 'Admin Overview Dashboard',
  '/admin/users': 'Users, Scholars, Guardians & Bulk CSV Import',
  '/admin/courses': 'Homeroom Classes, Placements & Subject Assignments',
  '/admin/schedule': 'Rooms & Mon-Sat School Timetables',
  '/admin/announcements': 'Targeted School Announcements & Notice Drafting',
  '/admin/approvals': 'Approvals Queue (Stream Transfers, Subject Changes & Leave)',
  '/admin/records': 'ZIMSEC Report Cards, CSV Exports & Smart Term Rollover',
  '/admin/fees': 'Dual-Currency USD & ZWG Fees and Levies',
  '/admin/audit-logs': 'System Audit Logs',
};

function resolveCurrentPageInfo(rawPath?: string): {
  path: string;
  label: string;
} {
  const trimmed = rawPath?.trim() ?? '';
  const path = trimmed.startsWith('/admin') ? trimmed : '/admin';
  if (ADMIN_PAGE_LABELS[path]) {
    return { path, label: ADMIN_PAGE_LABELS[path] };
  }
  if (path.startsWith('/admin/records/report-card/')) {
    return { path, label: 'Individual Scholar ZIMSEC Termly Report Card' };
  }
  return { path, label: 'Admin Portal' };
}

function formatCentsSummary(summary: CurrencyCollectionSummary) {
  const formatAmount = (cents: number) => (cents / 100).toFixed(2);
  return {
    currency: summary.currency,
    invoiceCount: summary.invoiceCount,
    billedCents: summary.billedCents,
    billedFormatted: `${summary.currency} ${formatAmount(summary.billedCents)}`,
    collectedCents: summary.collectedCents,
    collectedFormatted: `${summary.currency} ${formatAmount(summary.collectedCents)}`,
    outstandingCents: summary.outstandingCents,
    outstandingFormatted: `${summary.currency} ${formatAmount(summary.outstandingCents)}`,
    overdueCents: summary.overdueCents,
    overdueFormatted: `${summary.currency} ${formatAmount(summary.overdueCents)}`,
    paidCount: summary.paidCount,
    partialCount: summary.partialCount,
    unpaidCount: summary.unpaidCount,
    overdueCount: summary.overdueCount,
    collectionRatePct: summary.collectionRatePct,
  };
}

export interface AdminAssistantContext {
  generatedAtIso: string;
  admin: {
    id: string;
    name: string;
    email: string;
  };
  currentPage: {
    path: string;
    label: string;
  };
  activeTerm: {
    id: string;
    name: string;
    academicYear: number;
    termNumber: number;
    startDate: string;
    endDate: string;
  } | null;
  totalTermsCount: number;
  userCounts: {
    total: number;
    active: number;
    byRole: { ADMIN: number; TEACHER: number; STUDENT: number };
    activeByRole: { ADMIN: number; TEACHER: number; STUDENT: number };
  };
  scholarProfiles: {
    activeDayScholars: number;
    activeBoardingScholars: number;
  };
  schoolMetrics: SchoolAggregateMetrics;
  classes: Array<{
    name: string;
    level: string;
    division: string;
    stream: string;
    capacity: number;
    activePlacements: number;
    classTeacherName: string | null;
  }>;
  fees: {
    note: string;
    usd: ReturnType<typeof formatCentsSummary>;
    zwg: ReturnType<typeof formatCentsSummary>;
  };
  pendingApprovals: {
    total: number;
    byType: {
      STREAM_TRANSFER: number;
      SUBJECT_CHANGE: number;
      TEACHER_LEAVE: number;
    };
    recentItems: Array<{
      id: string;
      type: string;
      requesterName: string;
      requesterRole: string;
      subjectAction: string | null;
      courseCode: string | null;
      targetClassName: string | null;
      leaveStartDate: string | null;
      leaveEndDate: string | null;
      reason: string;
    }>;
  };
  timetable: {
    activeRoomsCount: number;
    activeTermSlotsCount: number;
  };
  recentAnnouncements: Array<{
    title: string;
    audience: string;
    targetDivision: string | null;
    priority: string;
    isPinned: boolean;
  }>;
}

/**
 * Builds an aggregated, privacy-safe live snapshot of Zimbabwean Grade 1–Form 6
 * school operations for the floating Admin AI assistant. Never selects
 * Submission.content, Submission.feedback, or User.passwordHash.
 */
export async function buildAdminAssistantContext(
  admin: { id: string; name: string; email: string },
  currentPage?: string
): Promise<AdminAssistantContext> {
  const now = new Date();
  const pageInfo = resolveCurrentPageInfo(currentPage);

  const [
    activeTerm,
    totalTermsCount,
    schoolMetrics,
    groupedUsers,
    scholarTypeCounts,
    pendingGroups,
    recentPendingApprovals,
    activeRoomsCount,
    recentAnnouncements,
  ] = await Promise.all([
    prisma.term.findFirst({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        academicYear: true,
        termNumber: true,
        startDate: true,
        endDate: true,
      },
    }),
    prisma.term.count(),
    computeSchoolAggregateMetrics(),
    prisma.user.groupBy({
      by: ['role', 'isActive'],
      _count: { _all: true },
    }),
    prisma.studentProfile.groupBy({
      by: ['scholarType'],
      where: {
        academicStatus: 'ACTIVE',
        user: { isActive: true, role: 'STUDENT' },
      },
      _count: { _all: true },
    }),
    prisma.approvalRequest.groupBy({
      by: ['type'],
      where: { status: 'PENDING' },
      _count: { _all: true },
    }),
    prisma.approvalRequest.findMany({
      where: { status: 'PENDING' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 10,
      select: {
        id: true,
        type: true,
        subjectAction: true,
        leaveStartDate: true,
        leaveEndDate: true,
        reason: true,
        requester: {
          select: { name: true, role: true },
        },
        targetClass: {
          select: { name: true },
        },
        course: {
          select: { code: true },
        },
      },
    }),
    prisma.room.count({ where: { isActive: true } }),
    prisma.announcement.findMany({
      where: {
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
      take: 5,
      select: {
        title: true,
        audience: true,
        targetDivision: true,
        priority: true,
        isPinned: true,
      },
    }),
  ]);

  const [classes, feeSummary, activeTermSlotsCount] = activeTerm
    ? await Promise.all([
        prisma.schoolClass.findMany({
          where: { termId: activeTerm.id },
          orderBy: [{ division: 'asc' }, { name: 'asc' }],
          select: {
            name: true,
            level: true,
            division: true,
            stream: true,
            capacity: true,
            classTeacher: { select: { name: true } },
            _count: {
              select: { placements: { where: { status: 'ACTIVE' } } },
            },
          },
        }),
        computeTermFeeSummary(prisma, activeTerm.id, now),
        prisma.scheduleSlot.count({
          where: { course: { termId: activeTerm.id } },
        }),
      ])
    : [
        [],
        {
          usd: createEmptyCurrencySummary('USD'),
          zwg: createEmptyCurrencySummary('ZWG'),
        },
        0,
      ];

  const byRole = { ADMIN: 0, TEACHER: 0, STUDENT: 0 };
  const activeByRole = { ADMIN: 0, TEACHER: 0, STUDENT: 0 };
  let totalUsers = 0;
  let activeUsers = 0;
  for (const row of groupedUsers) {
    const count = row._count._all;
    totalUsers += count;
    if (row.isActive) activeUsers += count;
    if (row.role === 'ADMIN' || row.role === 'TEACHER' || row.role === 'STUDENT') {
      byRole[row.role] += count;
      if (row.isActive) activeByRole[row.role] += count;
    }
  }

  let activeDayScholars = 0;
  let activeBoardingScholars = 0;
  for (const row of scholarTypeCounts) {
    if (row.scholarType === 'DAY') activeDayScholars = row._count._all;
    if (row.scholarType === 'BOARDING') activeBoardingScholars = row._count._all;
  }

  const approvalsByType = {
    STREAM_TRANSFER: 0,
    SUBJECT_CHANGE: 0,
    TEACHER_LEAVE: 0,
  };
  let pendingTotal = 0;
  for (const row of pendingGroups) {
    const count = row._count._all;
    pendingTotal += count;
    if (
      row.type === 'STREAM_TRANSFER' ||
      row.type === 'SUBJECT_CHANGE' ||
      row.type === 'TEACHER_LEAVE'
    ) {
      approvalsByType[row.type] += count;
    }
  }

  return {
    generatedAtIso: now.toISOString(),
    admin: {
      id: admin.id,
      name: admin.name,
      email: admin.email,
    },
    currentPage: pageInfo,
    activeTerm: activeTerm
      ? {
          id: activeTerm.id,
          name: activeTerm.name,
          academicYear: activeTerm.academicYear,
          termNumber: activeTerm.termNumber,
          startDate: activeTerm.startDate.toISOString().slice(0, 10),
          endDate: activeTerm.endDate.toISOString().slice(0, 10),
        }
      : null,
    totalTermsCount,
    userCounts: {
      total: totalUsers,
      active: activeUsers,
      byRole,
      activeByRole,
    },
    scholarProfiles: {
      activeDayScholars,
      activeBoardingScholars,
    },
    schoolMetrics,
    classes: classes.map((cls) => ({
      name: cls.name,
      level: cls.level,
      division: cls.division,
      stream: cls.stream,
      capacity: cls.capacity,
      activePlacements: cls._count.placements,
      classTeacherName: cls.classTeacher?.name ?? null,
    })),
    fees: {
      note: 'USD and ZWG totals are strictly separated and must never be summed or converted.',
      usd: formatCentsSummary(feeSummary.usd),
      zwg: formatCentsSummary(feeSummary.zwg),
    },
    pendingApprovals: {
      total: pendingTotal,
      byType: approvalsByType,
      recentItems: recentPendingApprovals.map((reqItem) => ({
        id: reqItem.id,
        type: reqItem.type,
        requesterName: reqItem.requester.name,
        requesterRole: reqItem.requester.role,
        subjectAction: reqItem.subjectAction,
        courseCode: reqItem.course?.code ?? null,
        targetClassName: reqItem.targetClass?.name ?? null,
        leaveStartDate: reqItem.leaveStartDate,
        leaveEndDate: reqItem.leaveEndDate,
        reason: reqItem.reason,
      })),
    },
    timetable: {
      activeRoomsCount,
      activeTermSlotsCount,
    },
    recentAnnouncements,
  };
}

/**
 * Formats the system instruction grounding the Admin AI assistant in live Zimbabwean school data.
 */
export function buildAdminAssistantSystemPrompt(
  context: AdminAssistantContext
): string {
  const { courses: _omittedCourses, ...compactSchoolMetrics } = context.schoolMetrics;
  const compactContext = {
    ...context,
    schoolMetrics: compactSchoolMetrics,
  };

  return [
    `You are the EduPulse Admin AI Copilot assisting school administrator ${context.admin.name} (${context.admin.email}).`,
    `Current portal screen: ${context.currentPage.label} (${context.currentPage.path}).`,
    'School structure: Zimbabwean Primary (Grade 1-Grade 7) and Secondary (Form 1-Form 6 / Lower 6 & Upper 6) school using a 3-term academic calendar (Term 1, Term 2, Term 3) and ZIMSEC grading (PRIMARY_UNITS 1-9, ZJC_OLEVEL A-U, ALEVEL A-F with 5-0 points).',
    '',
    'Strict Rules:',
    '1. Ground every metric, term name, class name, approval item, and fee figure strictly in the live JSON snapshot below. Never fabricate numbers, scholars, or records.',
    '2. Keep USD and ZWG ledgers strictly separated. NEVER combine, sum, or apply an invented exchange rate between USD and ZWG.',
    '3. You are a read-only advisor and drafting assistant: you cannot directly mutate the database, approve requests, record payments, or edit coursework/submissions.',
    '4. When the administrator asks to perform an action, name the exact Admin portal route and steps (for example /admin/approvals, /admin/fees, /admin/users, /admin/courses, /admin/schedule, /admin/announcements, /admin/records, /admin/audit-logs), or draft clean ready-to-copy notices/checklists.',
    '5. Keep replies concise, crisp, and scannable for a compact chat panel. Write clean plain text with simple "- " bullets when listing items — avoid decorative asterisks (*), bold (**), markdown headings (###), or tables.',
    '',
    'Live School Operations Snapshot JSON:',
    JSON.stringify(compactContext),
  ].join('\n');
}
