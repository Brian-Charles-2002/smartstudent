'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  CalendarCheck,
  Clock,
  FileText,
  GraduationCap,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AnnouncementsBanner,
  type AnnouncementNotice,
} from '@/components/AnnouncementsBanner';
import {
  ParentDigestModal,
  type StudentTodayPayload,
} from '@/components/student/ParentDigestModal';
import type { TermReportCard } from '@/lib/admin/transcripts';
import type {
  RiskLevel,
  StudentProgressSnapshot,
} from '@/lib/analytics/studentMetrics';
import {
  computeZimsecGrade,
  formatGradeLevelLabel,
} from '@/lib/analytics/zimsecGrading';

interface DashboardResponse {
  snapshot: StudentProgressSnapshot;
  upcomingAssignments: StudentProgressSnapshot['upcomingDeadlines'];
  gradeTrend: StudentProgressSnapshot['gradeTrend'];
}

interface AnnouncementsResponse {
  announcements?: AnnouncementNotice[];
}

interface ReportCardResponse {
  reportCard?: TermReportCard;
}

const RISK_BADGE_STYLES: Record<RiskLevel, string> = {
  HIGH: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
  MEDIUM: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
  WATCH: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200',
  NONE: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
};

const RISK_LABEL: Record<RiskLevel, string> = {
  HIGH: 'High Risk',
  MEDIUM: 'Medium Risk',
  WATCH: 'Watch',
  NONE: 'On Track',
};

function formatPct(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function formatDueDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

interface TrendChartPoint {
  label: string;
  shortDate: string;
  pct: number;
  courseCode: string;
  title: string;
  score: number;
  maxScore: number;
  isLate: boolean;
}

function GradeTrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: TrendChartPoint }>;
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const point = payload[0].payload;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-slate-900">
        {point.courseCode}: {point.title}
      </p>
      <p className="mt-0.5 text-slate-600">
        Due {point.shortDate} · {point.score}/{point.maxScore} ({point.pct.toFixed(1)}%)
      </p>
      {point.isLate ? (
        <p className="mt-0.5 font-medium text-amber-700">Submitted late</p>
      ) : null}
    </div>
  );
}

export default function StudentDashboardPage() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementNotice[]>([]);
  const [reportCard, setReportCard] = useState<TermReportCard | null>(null);
  const [todayData, setTodayData] = useState<StudentTodayPayload | null>(null);
  const [showParentDigest, setShowParentDigest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chartsMounted, setChartsMounted] = useState(false);

  useEffect(() => {
    setChartsMounted(true);
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashboardRes, announcementsRes, reportCardRes, todayRes] =
        await Promise.all([
          fetch('/api/student/dashboard', { cache: 'no-store' }),
          fetch('/api/student/announcements', { cache: 'no-store' }),
          fetch('/api/student/report-card', { cache: 'no-store' }),
          fetch('/api/student/today', { cache: 'no-store' }),
        ]);

      const json = (await dashboardRes.json().catch(() => ({}))) as DashboardResponse & {
        error?: string;
      };
      if (!dashboardRes.ok || !json.snapshot) {
        setError(json.error ?? 'Failed to load your academic progress.');
        return;
      }

      const announcementsJson = (await announcementsRes
        .json()
        .catch(() => ({}))) as AnnouncementsResponse;
      if (announcementsRes.ok && Array.isArray(announcementsJson.announcements)) {
        setAnnouncements(announcementsJson.announcements);
      }

      const reportJson = (await reportCardRes
        .json()
        .catch(() => ({}))) as ReportCardResponse;
      if (reportCardRes.ok && reportJson.reportCard) {
        setReportCard(reportJson.reportCard);
      } else {
        setReportCard(null);
      }

      if (todayRes.ok) {
        const todayJson = (await todayRes.json().catch(() => null)) as StudentTodayPayload | null;
        setTodayData(todayJson);
      }

      setData({
        snapshot: json.snapshot,
        upcomingAssignments: Array.isArray(json.upcomingAssignments)
          ? json.upcomingAssignments
          : json.snapshot.upcomingDeadlines ?? [],
        gradeTrend: Array.isArray(json.gradeTrend)
          ? json.gradeTrend
          : json.snapshot.gradeTrend ?? [],
      });
    } catch {
      setError('Unable to reach the server while loading your progress.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-28 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
        <div className="h-80 animate-pulse rounded-2xl bg-slate-200/70" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div className="space-y-2">
            <p className="font-semibold">Could not load Student Portal</p>
            <p className="text-sm">{error}</p>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-900 hover:bg-rose-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { snapshot, upcomingAssignments, gradeTrend } = data;
  const chartData: TrendChartPoint[] = gradeTrend.map((item) => ({
    label: `${item.courseCode} · ${formatShortDate(item.dueDate)}`,
    shortDate: formatShortDate(item.dueDate),
    pct: item.pct,
    courseCode: item.courseCode,
    title: item.title,
    score: item.score,
    maxScore: item.maxScore,
    isLate: item.isLate,
  }));

  const reportSubjectsByCourseId = new Map(
    (reportCard?.subjects ?? []).map((subj) => [subj.courseId, subj])
  );
  const zimsecLevel = reportCard?.student.zimsecLevel ?? null;
  const overallZimsec =
    reportCard?.summary.overallZimsecGrade ??
    (zimsecLevel ? computeZimsecGrade(zimsecLevel, snapshot.overallAverage) : null);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              My Academic Progress
            </h1>
            {snapshot.termName ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Active Term: {snapshot.termName}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                No Active Term Selected
              </span>
            )}
            {reportCard?.schoolClass ? (
              <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200">
                {reportCard.schoolClass.name} ·{' '}
                {formatGradeLevelLabel(reportCard.student.gradeLevel)}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Welcome back, {snapshot.studentName}. Track subject averages, ZIMSEC unit/grade standings, upcoming deadlines, and personalized study recommendations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/student/assignments"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Homework
          </Link>
          <Link
            href="/student/report-card"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <FileText className="h-3.5 w-3.5" />
            Report Cards
          </Link>
          {todayData ? (
            <button
              type="button"
              onClick={() => setShowParentDigest(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Parent Digest
            </button>
          ) : null}
          <Link
            href="/student/coach"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI Study Coach
          </Link>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Announcements Banner */}
      <AnnouncementsBanner
        announcements={announcements}
        heading="School & Class Notices"
      />

      {/* My School Day Strip */}
      {todayData ? (
        <section className="grid gap-4 lg:grid-cols-3">
          {/* Today's Lessons */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-indigo-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  My School Day · Today&apos;s Lessons
                </h2>
              </div>
              <Link
                href="/student/schedule"
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
              >
                Full Timetable →
              </Link>
            </div>

            {todayData.todayLessons.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-500">
                No timetable periods scheduled for today ({todayData.todayDate}).
              </p>
            ) : (
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {todayData.todayLessons.map((lesson) => (
                  <Link
                    key={lesson.slotId}
                    href={`/student/courses/${lesson.courseId}`}
                    className={`rounded-xl border p-3 transition ${
                      lesson.isNext
                        ? 'border-indigo-300 bg-indigo-50/50 hover:bg-indigo-50'
                        : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-slate-800">
                        {lesson.startTime} – {lesson.endTime}
                      </span>
                      <div className="flex items-center gap-1">
                        {lesson.isNext ? (
                          <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                            Next Period
                          </span>
                        ) : null}
                        {lesson.reliefTeacherName ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            Relief
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-slate-900">
                      {lesson.courseCode} · {lesson.courseTitle}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      Room {lesson.roomCode} ({lesson.building}) ·{' '}
                      {lesson.reliefTeacherName
                        ? `Relief: ${lesson.reliefTeacherName}`
                        : lesson.teacherName}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Morning Register + Conduct & Merits */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold tracking-wide text-slate-500 uppercase">
                  Homeroom &amp; Attendance
                </p>
                <CalendarCheck className="h-4 w-4 text-emerald-600" />
              </div>
              {todayData.homeroom ? (
                <div className="mt-2 space-y-1 text-xs text-slate-700">
                  <p className="font-semibold text-slate-900">
                    {todayData.homeroom.className} · Class Teacher:{' '}
                    {todayData.homeroom.classTeacher.name}
                  </p>
                  <p>
                    Today&apos;s Roll Call:{' '}
                    <span className="font-semibold">
                      {todayData.homeroom.todayStatus ?? 'Pending'}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Morning Register: {todayData.homeroom.termCounts.present} present ·{' '}
                    {todayData.homeroom.termCounts.late} late ·{' '}
                    {todayData.homeroom.termCounts.absent} absent
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">
                  No homeroom placement recorded yet this term.
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold tracking-wide text-slate-500 uppercase">
                  Conduct &amp; Merits
                </p>
                <ShieldCheck className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900">
                  {todayData.conduct.netPoints >= 0
                    ? `+${todayData.conduct.netPoints}`
                    : todayData.conduct.netPoints}
                </span>
                <span className="text-xs text-slate-500">net conduct pts</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                {todayData.conduct.meritCount} merit(s) (+{todayData.conduct.meritPoints}) ·{' '}
                {todayData.conduct.demeritCount} demerit(s) (-{todayData.conduct.demeritPoints})
              </p>
              {todayData.conduct.recentNotes[0] ? (
                <p className="mt-2 truncate rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                  Latest: {todayData.conduct.recentNotes[0].category} —{' '}
                  {todayData.conduct.recentNotes[0].note}
                </p>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {error}
        </div>
      ) : null}

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Overall Average
            </span>
            <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <p className="text-3xl font-bold text-slate-900">
              {formatPct(snapshot.overallAverage)}
            </p>
            {overallZimsec ? (
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                {overallZimsec.label}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Equal-weighted across {snapshot.courses.length} active-term subjects
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Attendance Rate
            </span>
            <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
              <CalendarCheck className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {formatPct(snapshot.overallAttendanceRate)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Across recorded sessions this term
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Upcoming Deadlines
            </span>
            <div className="rounded-xl bg-sky-50 p-2 text-sky-600">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{upcomingAssignments.length}</p>
          <p className="mt-1 text-xs text-slate-500">
            {snapshot.totalMissingPastDue > 0
              ? `${snapshot.totalMissingPastDue} missing past-due assignment(s)`
              : 'No missing past-due work'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Academic Standing
            </span>
            <div className="rounded-xl bg-amber-50 p-2 text-amber-600">
              <ShieldAlert className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-bold ${RISK_BADGE_STYLES[snapshot.highestRiskLevel]}`}
            >
              {RISK_LABEL[snapshot.highestRiskLevel]}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {snapshot.weakestTopics.length > 0 && snapshot.weakestTopics[0].averagePct !== null
              ? `Lowest topic: ${snapshot.weakestTopics[0].courseCode} (${snapshot.weakestTopics[0].topic})`
              : 'Based on marks, attendance & due work'}
          </p>
        </div>
      </div>

      {/* Grade Trend Chart & Upcoming Deadlines */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Assessment Score Trend</h2>
              <p className="text-xs text-slate-500">
                Chronological scores (0–100%) across graded assessments this term
              </p>
            </div>
            <GraduationCap className="h-5 w-5 text-slate-400" />
          </div>

          {chartData.length === 0 ? (
            <div className="flex h-72 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
              No graded assignments yet to plot your score trend.
            </div>
          ) : (
            <div className="h-72 w-full min-w-0">
              {chartsMounted ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 10, right: 16, left: -12, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 12, fill: '#475569' }}
                      unit="%"
                    />
                    <Tooltip content={<GradeTrendTooltip />} />
                    <Line
                      type="monotone"
                      dataKey="pct"
                      name="Score (%)"
                      stroke="#4f46e5"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#4f46e5', strokeWidth: 2, stroke: '#ffffff' }}
                      activeDot={{ r: 6 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full w-full animate-pulse rounded-xl bg-slate-100" />
              )}
            </div>
          )}
        </section>

        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Upcoming Deadlines</h2>
              <p className="text-xs text-slate-500">
                Assignments due soon in the active term
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {upcomingAssignments.length}
            </span>
          </div>

          {upcomingAssignments.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">
              No upcoming deadlines remaining in the active term.
            </div>
          ) : (
            <ul className="space-y-2.5 overflow-y-auto">
              {upcomingAssignments.map((item) => {
                const isSubmitted = item.submissionStatus === 'SUBMITTED';
                return (
                  <li key={item.assignmentId}>
                    <Link
                      href={`/student/courses/${item.courseId}`}
                      className="flex items-start justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 transition hover:border-indigo-200 hover:bg-indigo-50/40"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                            {item.courseCode}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500">
                            {item.topic} · {item.weight}% weight
                          </span>
                        </div>
                        <p className="mt-1 truncate text-sm font-semibold text-slate-900">
                          {item.title}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Due {formatDueDate(item.dueDate)}
                        </p>
                      </div>

                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          isSubmitted
                            ? 'bg-sky-50 text-sky-700 ring-1 ring-sky-200'
                            : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                        }`}
                      >
                        {isSubmitted ? 'SUBMITTED' : 'PENDING'}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Enrolled Class Subjects with ZIMSEC Unit/Grade Badges */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">My Class Subjects</h2>
            <p className="text-xs text-slate-500">
              Select a subject to view assignments, submit work, and review attendance
            </p>
          </div>
          <BookOpen className="h-5 w-5 text-slate-400" />
        </div>

        {snapshot.courses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <GraduationCap className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              No active-term subject enrollments
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              You are not currently enrolled in any Class Subjects for the active term.
            </p>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {snapshot.courses.map((course) => {
              const reportSubject = reportSubjectsByCourseId.get(course.courseId);
              const zimsecBadge =
                reportSubject?.zimsecGrade ??
                (zimsecLevel
                  ? computeZimsecGrade(zimsecLevel, course.effectiveAverage)
                  : null);

              return (
                <article
                  key={course.courseId}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-indigo-200 hover:shadow-sm"
                >
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-bold tracking-wide text-indigo-700">
                          {course.courseCode}
                        </span>
                        <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                          {course.department}
                        </span>
                        {zimsecBadge ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ring-inset ${
                              zimsecBadge.passed === true
                                ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                                : zimsecBadge.passed === false
                                  ? 'bg-rose-50 text-rose-700 ring-rose-200'
                                  : 'bg-slate-100 text-slate-600 ring-slate-200'
                            }`}
                          >
                            <Award className="h-3 w-3" aria-hidden="true" />
                            ZIMSEC {zimsecBadge.label}
                          </span>
                        ) : null}
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${RISK_BADGE_STYLES[course.riskLevel]}`}
                      >
                        {RISK_LABEL[course.riskLevel]}
                      </span>
                    </div>

                    <h3 className="mt-3 text-lg font-bold text-slate-900">
                      {course.courseTitle}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Teacher: {course.teacherName}
                    </p>

                    <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5">
                        <p className="text-[11px] font-medium text-slate-500">Subject Avg</p>
                        <p className="mt-0.5 text-base font-bold text-slate-900">
                          {formatPct(course.effectiveAverage)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5">
                        <p className="text-[11px] font-medium text-slate-500">Attendance</p>
                        <p className="mt-0.5 text-base font-bold text-emerald-700">
                          {formatPct(course.attendanceRate)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5">
                        <p className="text-[11px] font-medium text-slate-500">Missing</p>
                        <p
                          className={`mt-0.5 text-base font-bold ${
                            course.missingPastDueCount > 0 ? 'text-rose-700' : 'text-slate-900'
                          }`}
                        >
                          {course.missingPastDueCount}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5">
                        <p className="text-[11px] font-medium text-slate-500">Remaining</p>
                        <p className="mt-0.5 text-base font-bold text-slate-900">
                          {course.remainingWeight}%
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
                    <span className="text-xs text-slate-500">
                      {course.upcomingAssignmentCount} upcoming · {course.ungradedSubmittedCount}{' '}
                      awaiting mark
                    </span>
                    <Link
                      href={`/student/courses/${course.courseId}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
                    >
                      Open Subject
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Read-Only Termly Report Card Summary */}
      {reportCard ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Termly Report Card Summary (Read-Only)
                </h2>
                <p className="text-xs text-slate-500">
                  {reportCard.term.name} · {reportCard.student.gradeLevelLabel}
                  {reportCard.schoolClass ? ` · ${reportCard.schoolClass.name}` : ''}
                  {reportCard.student.studentNumber
                    ? ` · Scholar No: ${reportCard.student.studentNumber}`
                    : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {reportCard.schoolClass?.classTeacher ? (
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                  Class Teacher: {reportCard.schoolClass.classTeacher.name}
                </span>
              ) : null}
              <span className="rounded-lg bg-indigo-50 px-2.5 py-1 font-bold text-indigo-700">
                Class Position:{' '}
                {reportCard.summary.position !== null
                  ? `${reportCard.summary.position} / ${reportCard.summary.classSize}`
                  : '—'}
              </span>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700 uppercase">
                <tr>
                  <th className="px-4 py-2.5">Subject</th>
                  <th className="px-4 py-2.5">Teacher</th>
                  <th className="px-4 py-2.5 text-right">Mark %</th>
                  <th className="px-4 py-2.5 text-center">ZIMSEC Unit / Grade</th>
                  <th className="px-4 py-2.5 text-right">Attendance</th>
                  <th className="px-4 py-2.5 text-center">Standing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reportCard.subjects.map((subj) => (
                  <tr key={subj.courseId}>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {subj.subjectName}{' '}
                      <span className="font-normal text-slate-500">({subj.courseCode})</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{subj.teacherName}</td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900">
                      {formatPct(subj.effectiveAverage)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className="inline-flex items-center rounded-md bg-indigo-50 px-2 py-0.5 font-bold text-indigo-700">
                        {subj.zimsecGrade.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {formatPct(subj.attendanceRate)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {subj.zimsecGrade.passed === true ? (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                          Pass
                        </span>
                      ) : subj.zimsecGrade.passed === false ? (
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                          Below Target
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                          Pending
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">
                Class Teacher Remark
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-700">
                {reportCard.remarks.classTeacherRemark ?? 'No Class Teacher remark recorded yet.'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">
                Head&apos;s Remark
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-700">
                {reportCard.remarks.headRemark ?? "No Head's remark recorded yet."}
              </p>
            </div>
          </div>
        </section>
      ) : null}
      {showParentDigest && todayData ? (
        <ParentDigestModal
          todayData={todayData}
          snapshot={snapshot}
          onClose={() => setShowParentDigest(false)}
        />
      ) : null}
    </div>
  );
}
