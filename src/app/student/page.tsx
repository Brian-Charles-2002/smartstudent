'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CalendarCheck,
  Clock,
  GraduationCap,
  RefreshCw,
  ShieldAlert,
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
import type {
  RiskLevel,
  StudentProgressSnapshot,
} from '@/lib/analytics/studentMetrics';

interface DashboardResponse {
  snapshot: StudentProgressSnapshot;
  upcomingAssignments: StudentProgressSnapshot['upcomingDeadlines'];
  gradeTrend: StudentProgressSnapshot['gradeTrend'];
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
      const response = await fetch('/api/student/dashboard', { cache: 'no-store' });
      const json = (await response.json().catch(() => ({}))) as DashboardResponse & {
        error?: string;
      };
      if (!response.ok || !json.snapshot) {
        setError(json.error ?? 'Failed to load your academic progress.');
        return;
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
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Welcome back, {snapshot.studentName}. Track course averages, upcoming deadlines, and
            personalized study recommendations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {formatPct(snapshot.overallAverage)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Equal-weighted across {snapshot.courses.length} active-term courses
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
              : 'Based on grades, attendance & due work'}
          </p>
        </div>
      </div>

      {/* Grade Trend Chart & Upcoming Deadlines */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Grade Trend</h2>
              <p className="text-xs text-slate-500">
                Chronological scores (0–100%) across graded assignments this term
              </p>
            </div>
            <GraduationCap className="h-5 w-5 text-slate-400" />
          </div>

          {chartData.length === 0 ? (
            <div className="flex h-72 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
              No graded assignments yet to plot your grade trend.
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

      {/* Enrolled Courses */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Enrolled Courses</h2>
            <p className="text-xs text-slate-500">
              Select a course to view assignments, submit work, and review attendance
            </p>
          </div>
          <BookOpen className="h-5 w-5 text-slate-400" />
        </div>

        {snapshot.courses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <GraduationCap className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              No active-term enrollments
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              You are not currently enrolled in any courses for the active term.
            </p>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {snapshot.courses.map((course) => (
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
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${RISK_BADGE_STYLES[course.riskLevel]}`}
                    >
                      {RISK_LABEL[course.riskLevel]}
                    </span>
                  </div>

                  <h3 className="mt-3 text-lg font-bold text-slate-900">{course.courseTitle}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Instructor: {course.teacherName}
                  </p>

                  <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5">
                      <p className="text-[11px] font-medium text-slate-500">Course Avg</p>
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
                    awaiting grade
                  </span>
                  <Link
                    href={`/student/courses/${course.courseId}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
                  >
                    Open Course
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
