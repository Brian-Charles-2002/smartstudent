'use client';

import { Printer, ShieldCheck, Wallet, X } from 'lucide-react';
import type { CurrencyCollectionSummary } from '@/lib/admin/fees';
import type { StudentProgressSnapshot } from '@/lib/analytics/studentMetrics';

export interface StudentTodayPayload {
  todayDate: string;
  todayDayOfWeek: number;
  activeTerm: { id: string; name: string; isActive: boolean } | null;
  todayLessons: Array<{
    slotId: string;
    courseId: string;
    courseCode: string;
    courseTitle: string;
    teacherName: string;
    reliefTeacherName: string | null;
    roomCode: string;
    roomName: string;
    building: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    isNext: boolean;
  }>;
  homeroom: {
    schoolClassId: string;
    className: string;
    level: string;
    levelLabel: string;
    stream: string;
    classTeacher: { id: string; name: string; email: string };
    todayStatus: string | null;
    todayNote: string | null;
    termCounts: {
      present: number;
      late: number;
      absent: number;
      excused: number;
      total: number;
    };
  } | null;
  lessonAttendance: {
    present: number;
    late: number;
    absent: number;
    excused: number;
    total: number;
  };
  conduct: {
    meritPoints: number;
    demeritPoints: number;
    netPoints: number;
    meritCount: number;
    demeritCount: number;
    pastoralCount: number;
    recentNotes: Array<{
      id: string;
      type: string;
      category: string;
      points: number;
      note: string;
      createdAt: string;
      recordedByName: string;
    }>;
  };
  parentDigest: {
    generatedAt: string;
    student: {
      name: string;
      email: string;
      studentNumber: string | null;
      gradeLevel: string;
      gradeLevelLabel: string;
      scholarType: string | null;
      boardingHouse: string | null;
      guardianName: string | null;
      guardianEmail: string | null;
      guardianPhone: string | null;
      emergencyContact: string | null;
    };
    fees: {
      usd: CurrencyCollectionSummary;
      zwg: CurrencyCollectionSummary;
    };
    recentGraded: Array<{
      id: string;
      courseId: string;
      courseCode: string;
      courseTitle: string;
      assignmentTitle: string;
      category: string;
      score: number | null;
      maxScore: number;
      pct: number | null;
      feedback: string | null;
      gradedAt: string | null;
    }>;
  };
}

function formatMoney(currency: 'USD' | 'ZWG', cents: number): string {
  const amount = (cents / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === 'USD' ? `USD $${amount}` : `ZWG ${amount}`;
}

export function ParentDigestModal({
  todayData,
  snapshot,
  onClose,
}: {
  todayData: StudentTodayPayload;
  snapshot: StudentProgressSnapshot;
  onClose: () => void;
}) {
  const { parentDigest, homeroom, conduct, lessonAttendance } = todayData;
  const student = parentDigest.student;
  const usd = parentDigest.fees.usd;
  const zwg = parentDigest.fees.zwg;
  const overdueOrUpcoming = snapshot.upcomingDeadlines.slice(0, 6);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="parent-digest-title"
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 sm:p-6 print:static print:bg-white print:p-0"
    >
      <div className="w-full max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl print:max-w-none print:border-0 print:p-0 print:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <p className="text-[11px] font-bold tracking-wider text-indigo-600 uppercase">
              EduPulse Zimbabwe · Guardian Summary
            </p>
            <h2
              id="parent-digest-title"
              className="mt-0.5 text-xl font-bold text-slate-900"
            >
              Parent / Guardian Weekly Digest
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {todayData.activeTerm?.name ?? 'Current Term'} · Generated{' '}
              {new Date(parentDigest.generatedAt).toLocaleDateString()}
            </p>
          </div>

          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close parent digest"
              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scholar & Guardian Header Grid */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <p className="font-semibold text-slate-500 uppercase">Scholar Details</p>
            <p className="mt-1 text-sm font-bold text-slate-900">{student.name}</p>
            <p className="text-slate-600">
              {student.gradeLevelLabel}
              {homeroom ? ` · ${homeroom.className}` : ''}
              {student.studentNumber ? ` · No: ${student.studentNumber}` : ''}
            </p>
            <p className="mt-0.5 text-slate-600">
              Status: {student.scholarType === 'BOARDING' ? 'Boarding Scholar' : 'Day Scholar'}
              {student.boardingHouse ? ` (${student.boardingHouse})` : ''}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <p className="font-semibold text-slate-500 uppercase">
              Guardian &amp; Homeroom Contact
            </p>
            <p className="mt-1 text-slate-700">
              Guardian: <span className="font-semibold">{student.guardianName ?? 'On file'}</span>
              {student.guardianPhone ? ` · ${student.guardianPhone}` : ''}
            </p>
            {homeroom ? (
              <p className="mt-1 text-slate-700">
                Class Teacher:{' '}
                <span className="font-semibold">{homeroom.classTeacher.name}</span> (
                {homeroom.classTeacher.email})
              </p>
            ) : (
              <p className="mt-1 text-slate-500">No homeroom placement on record.</p>
            )}
          </div>
        </div>

        {/* Fees in Strict Separate Currencies (USD vs ZWG) */}
        <div className="mt-4">
          <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-700 uppercase">
            <Wallet className="h-3.5 w-3.5 text-indigo-600" />
            Term Fee Ledger Summary (Separate Currencies)
          </h3>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
              <p className="font-semibold text-slate-500">USD Ledger</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                Balance: {formatMoney('USD', usd.outstandingCents)}
              </p>
              <p className="mt-0.5 text-slate-600">
                Billed {formatMoney('USD', usd.billedCents)} · Paid{' '}
                {formatMoney('USD', usd.collectedCents)}
                {usd.overdueCount > 0 ? ` · ${usd.overdueCount} overdue` : ''}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
              <p className="font-semibold text-slate-500">ZWG Ledger</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                Balance: {formatMoney('ZWG', zwg.outstandingCents)}
              </p>
              <p className="mt-0.5 text-slate-600">
                Billed {formatMoney('ZWG', zwg.billedCents)} · Paid{' '}
                {formatMoney('ZWG', zwg.collectedCents)}
                {zwg.overdueCount > 0 ? ` · ${zwg.overdueCount} overdue` : ''}
              </p>
            </div>
          </div>
        </div>

        {/* Attendance & Conduct */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
            <p className="font-semibold text-slate-700 uppercase">
              Attendance &amp; Morning Register
            </p>
            <p className="mt-1.5 text-slate-700">
              Morning Register:{' '}
              {homeroom ? (
                <span className="font-semibold">
                  {homeroom.termCounts.present} present, {homeroom.termCounts.late} late,{' '}
                  {homeroom.termCounts.absent} absent ({homeroom.termCounts.total} days)
                </span>
              ) : (
                'No homeroom register data yet'
              )}
            </p>
            <p className="mt-1 text-slate-700">
              Subject Lessons:{' '}
              <span className="font-semibold">
                {snapshot.overallAttendanceRate !== null
                  ? `${snapshot.overallAttendanceRate.toFixed(1)}%`
                  : '—'}
              </span>{' '}
              ({lessonAttendance.present} present / {lessonAttendance.total} lessons)
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-slate-700 uppercase">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Conduct &amp; Merits
            </p>
            <p className="mt-1.5 text-slate-700">
              Net Conduct Points:{' '}
              <span className="font-bold text-slate-900">
                {conduct.netPoints >= 0 ? `+${conduct.netPoints}` : conduct.netPoints}
              </span>{' '}
              ({conduct.meritCount} merits / {conduct.demeritCount} demerits)
            </p>
            <p className="mt-1 text-slate-500">
              Overall Academic Average:{' '}
              <span className="font-semibold text-slate-800">
                {snapshot.overallAverage !== null
                  ? `${snapshot.overallAverage.toFixed(1)}%`
                  : 'Pending'}
              </span>{' '}
              · Missing Past-Due Work: {snapshot.totalMissingPastDue}
            </p>
          </div>
        </div>

        {/* Recent Graded Work & Upcoming Homework */}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-3.5">
            <p className="text-xs font-bold text-slate-700 uppercase">
              Recent Graded Marks
            </p>
            {parentDigest.recentGraded.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No graded marks recorded yet this term.</p>
            ) : (
              <ul className="mt-2 space-y-2 text-xs">
                {parentDigest.recentGraded.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5 last:border-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-800">
                        {item.courseCode} · {item.assignmentTitle}
                      </p>
                    </div>
                    <span className="shrink-0 font-bold text-indigo-700">
                      {item.score}/{item.maxScore}
                      {item.pct !== null ? ` (${item.pct.toFixed(0)}%)` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 p-3.5">
            <p className="text-xs font-bold text-slate-700 uppercase">
              Upcoming Homework &amp; Assessments
            </p>
            {overdueOrUpcoming.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No upcoming deadlines queued.</p>
            ) : (
              <ul className="mt-2 space-y-2 text-xs">
                {overdueOrUpcoming.map((item) => (
                  <li
                    key={item.assignmentId}
                    className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5 last:border-0 last:pb-0"
                  >
                    <span className="truncate font-medium text-slate-800">
                      {item.courseCode}: {item.title}
                    </span>
                    <span className="shrink-0 text-slate-500">
                      {new Date(item.dueDate).toLocaleDateString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
