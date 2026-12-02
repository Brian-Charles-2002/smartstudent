'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Banknote,
  BookOpen,
  CalendarCheck,
  ClipboardCheck,
  GraduationCap,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AIErrorBanner } from '@/components/AIErrorBanner';
import {
  formatCurrencyCents,
  formatDateTime,
  formatPct,
  formatShortDate,
} from '@/lib/admin/formatters';
import type { CurrencyCollectionSummary } from '@/lib/admin/fees';
import type { SchoolSummary } from '@/lib/ai/schemas';
import type { SchoolAggregateMetrics } from '@/lib/analytics/studentMetrics';

interface ActiveTermInfo {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  createdAt: string;
}

interface SchoolSummaryInsight {
  id: string;
  scope: string;
  targetId: string;
  type: string;
  provider: string;
  model: string;
  generatedAt: string;
  createdBy: {
    id: string;
    name: string;
    email: string;
  };
  payload: SchoolSummary;
}

interface OverviewResponse {
  kpis: SchoolAggregateMetrics;
  activeTerm: ActiveTermInfo | null;
  userCounts: {
    total: number;
    active: number;
    byRole: { ADMIN: number; TEACHER: number; STUDENT: number };
    activeByRole: { ADMIN: number; TEACHER: number; STUDENT: number };
  };
  latestInsight: SchoolSummaryInsight | null;
  pendingApprovalsCount: number;
  usdCollection: CurrencyCollectionSummary;
  zwgCollection: CurrencyCollectionSummary;
}

export default function AdminOverviewPage() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [generatingAI, setGeneratingAI] = useState(false);
  const [aiError, setAiError] = useState<{ code: string | null; message: string } | null>(null);
  const [chartsMounted, setChartsMounted] = useState(false);

  useEffect(() => {
    setChartsMounted(true);
  }, []);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch('/api/admin/overview', { cache: 'no-store' });
      const json = (await response.json().catch(() => ({}))) as OverviewResponse & {
        error?: string;
      };
      if (!response.ok) {
        setLoadError(json.error ?? 'Failed to load school overview');
        return;
      }
      setData(json);
    } catch {
      setLoadError('Unable to reach the server while loading overview metrics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  async function handleGenerateInsight() {
    setGeneratingAI(true);
    setAiError(null);
    try {
      const response = await fetch('/api/admin/insights/school-summary', {
        method: 'POST',
      });
      const json = (await response.json().catch(() => ({}))) as {
        insight?: SchoolSummaryInsight;
        metrics?: SchoolAggregateMetrics;
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        setAiError({
          code: json.code ?? null,
          message: json.error ?? 'Failed to generate AI school summary.',
        });
        return;
      }

      if (json.insight) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                latestInsight: json.insight ?? prev.latestInsight,
                kpis: json.metrics ?? prev.kpis,
              }
            : prev
        );
      }
    } catch {
      setAiError({
        code: 'NETWORK_ERROR',
        message: 'Network error while generating school summary.',
      });
    } finally {
      setGeneratingAI(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-20 animate-pulse rounded-2xl bg-slate-200/70" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-28 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="h-36 animate-pulse rounded-2xl bg-slate-200/70" />
          <div className="h-36 animate-pulse rounded-2xl bg-slate-200/70" />
        </div>
        <div className="h-80 animate-pulse rounded-2xl bg-slate-200/70" />
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div className="space-y-2">
            <p className="font-semibold">Could not load Admin Overview</p>
            <p className="text-sm">{loadError ?? 'Unknown error'}</p>
            <button
              type="button"
              onClick={() => void fetchOverview()}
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

  const {
    kpis,
    activeTerm,
    userCounts,
    latestInsight,
    pendingApprovalsCount,
    usdCollection,
    zwgCollection,
  } = data;

  const chartData = kpis.departments.map((area) => ({
    learningArea: area.department,
    averageGrade: area.averageGrade ?? 0,
    attendanceRate: area.attendanceRate ?? 0,
    atRiskCount: area.atRiskCount,
    courseCount: area.courseCount,
  }));

  const feeCards: Array<{
    label: string;
    badge: string;
    accentClass: string;
    summary: CurrencyCollectionSummary;
  }> = [
    {
      label: 'USD Collection',
      badge: 'USD Ledger',
      accentClass: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
      summary: usdCollection,
    },
    {
      label: 'ZWG Collection',
      badge: 'ZWG Ledger',
      accentClass: 'bg-sky-50 text-sky-700 ring-sky-200',
      summary: zwgCollection,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Active Term Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              School Operations Overview
            </h1>
            {activeTerm ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Active Term: {activeTerm.name}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                No Active Term Selected
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {activeTerm
              ? `${formatShortDate(activeTerm.startDate)} – ${formatShortDate(activeTerm.endDate)} · Grade 1–Form 6 · ${userCounts.active} active accounts (${userCounts.activeByRole.ADMIN} admin, ${userCounts.activeByRole.TEACHER} teachers, ${userCounts.activeByRole.STUDENT} scholars)`
              : 'Activate a term in Classes, Terms & Subjects to scope school-wide KPIs and AI insights.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/courses"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Classes &amp; Terms
          </Link>
          <Link
            href="/admin/fees"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Fee Ledger
          </Link>
          <button
            type="button"
            onClick={() => void fetchOverview()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Operational KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Enrolled Scholars
            </span>
            <div className="rounded-xl bg-sky-50 p-2 text-sky-600">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{kpis.enrolledStudentCount}</p>
          <p className="mt-1 text-xs text-slate-500">
            {kpis.activeStudentCount} active pupil accounts · {kpis.activeEnrollmentCount} subject
            seats
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Class Subjects
            </span>
            <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <BookOpen className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{kpis.activeCourseCount}</p>
          <p className="mt-1 text-xs text-slate-500">
            {kpis.activeTeacherCount} active teachers · {kpis.departments.length} learning areas
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              School Avg &amp; Attendance
            </span>
            <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-3">
            <p className="text-3xl font-bold text-slate-900">
              {formatPct(kpis.schoolAverageGrade)}
            </p>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <CalendarCheck className="h-3.5 w-3.5" />
              {formatPct(kpis.schoolAttendanceRate)} att.
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">0–100% scale across active-term subjects</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              At-Risk Scholars
            </span>
            <div className="rounded-xl bg-rose-50 p-2 text-rose-600">
              <ShieldAlert className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <p className="text-3xl font-bold text-slate-900">{kpis.atRiskStudentCount}</p>
            {kpis.highRiskStudentCount > 0 ? (
              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">
                {kpis.highRiskStudentCount} high risk
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Flagged by ZIMSEC mark, attendance &amp; missing-work thresholds
          </p>
        </div>

        <Link
          href="/admin/approvals"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-indigo-300 hover:bg-indigo-50/20"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Pending Approvals
            </span>
            <div
              className={`rounded-xl p-2 ${
                pendingApprovalsCount > 0
                  ? 'bg-amber-50 text-amber-600'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              <ClipboardCheck className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <p className="text-3xl font-bold text-slate-900">{pendingApprovalsCount}</p>
            {pendingApprovalsCount > 0 ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                Needs review
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-slate-500 group-hover:text-indigo-700">
            Stream transfers, subject changes &amp; leave →
          </p>
        </Link>
      </div>

      {/* Strictly Separated Dual-Currency Fee Collection (USD & ZWG) */}
      <div className="grid gap-4 md:grid-cols-2">
        {feeCards.map(({ label, badge, accentClass, summary }) => (
          <section
            key={summary.currency}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-slate-100 p-2 text-slate-700">
                  <Banknote className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{label}</h2>
                  <p className="text-xs text-slate-500">
                    {summary.invoiceCount} term invoices · {summary.collectionRatePct.toFixed(1)}%
                    collected
                  </p>
                </div>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${accentClass}`}
              >
                {badge}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <div>
                <p className="text-[11px] font-medium text-slate-500 uppercase">Collected</p>
                <p className="mt-0.5 text-base font-bold text-emerald-700">
                  {formatCurrencyCents(summary.currency, summary.collectedCents)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500 uppercase">Billed</p>
                <p className="mt-0.5 text-base font-bold text-slate-900">
                  {formatCurrencyCents(summary.currency, summary.billedCents)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500 uppercase">Outstanding</p>
                <p className="mt-0.5 text-base font-bold text-amber-700">
                  {formatCurrencyCents(summary.currency, summary.outstandingCents)}
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                {summary.paidCount} paid · {summary.partialCount} partial · {summary.unpaidCount}{' '}
                unpaid ·{' '}
                <span className={summary.overdueCount > 0 ? 'font-semibold text-rose-700' : ''}>
                  {summary.overdueCount} overdue (
                  {formatCurrencyCents(summary.currency, summary.overdueCents)})
                </span>
              </span>
              <Link
                href="/admin/fees"
                className="font-semibold text-indigo-600 hover:text-indigo-700"
              >
                Manage {summary.currency} Fees →
              </Link>
            </div>
          </section>
        ))}
      </div>

      {/* Learning Area Chart + AI Executive Summary */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Learning Area Performance Comparison
              </h2>
              <p className="text-xs text-slate-500">
                Average mark (%) and attendance rate (%) across Zimbabwean learning areas
              </p>
            </div>
            <GraduationCap className="h-5 w-5 text-slate-400" />
          </div>

          {chartData.length === 0 ? (
            <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
              No active-term learning area metrics available yet.
            </div>
          ) : (
            <div className="h-72 w-full min-w-0">
              {chartsMounted ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 10, right: 16, left: -12, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="learningArea" tick={{ fontSize: 12, fill: '#475569' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} unit="%" />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '0.75rem',
                        borderColor: '#e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar
                      dataKey="averageGrade"
                      name="Average Mark (%)"
                      fill="#4f46e5"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      dataKey="attendanceRate"
                      name="Attendance Rate (%)"
                      fill="#10b981"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full w-full animate-pulse rounded-xl bg-slate-100" />
              )}
            </div>
          )}

          {kpis.departments.length > 0 ? (
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {kpis.departments.map((area) => (
                <div
                  key={area.department}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{area.department}</p>
                    <p className="text-slate-500">
                      {area.courseCount} class subjects · {area.enrollmentCount} seats
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-slate-800">{formatPct(area.averageGrade)}</p>
                    <p className="text-rose-600">{area.atRiskCount} at-risk</p>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        {/* AI School-Wide Insights Card */}
        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                <h2 className="text-base font-semibold text-slate-900">AI School Summary</h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Executive synthesis grounded in aggregated term metrics
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleGenerateInsight()}
              disabled={generatingAI || !activeTerm}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${generatingAI ? 'animate-spin' : ''}`} />
              {generatingAI
                ? 'Generating...'
                : latestInsight
                  ? 'Regenerate Summary'
                  : 'Generate Summary'}
            </button>
          </div>

          <div className="mt-4 flex-1 space-y-4">
            {aiError ? (
              <AIErrorBanner
                errorCode={aiError.code}
                message={aiError.message}
                onRetry={() => void handleGenerateInsight()}
              />
            ) : null}

            {latestInsight ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5">
                  <p className="text-xs leading-relaxed text-slate-800">
                    {latestInsight.payload.executiveSummary}
                  </p>
                </div>

                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    Highlights
                  </h3>
                  <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                    {latestInsight.payload.highlights.map((item, idx) => (
                      <li key={idx} className="flex gap-2">
                        <span className="font-bold text-emerald-600">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    Risks &amp; Priorities
                  </h3>
                  <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                    {latestInsight.payload.risksAndPriorities.map((item, idx) => (
                      <li key={idx} className="flex gap-2">
                        <span className="font-bold text-amber-600">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {latestInsight.payload.departmentNotes.length > 0 ? (
                  <div>
                    <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                      Learning Area Notes
                    </h3>
                    <div className="mt-1.5 space-y-1.5">
                      {latestInsight.payload.departmentNotes.map((note, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs"
                        >
                          <span className="font-semibold text-slate-900">{note.department}: </span>
                          <span className="text-slate-600">{note.observation}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <p className="border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                  Generated {formatDateTime(latestInsight.generatedAt)} via{' '}
                  <span className="font-medium text-slate-700">
                    {latestInsight.provider} / {latestInsight.model}
                  </span>{' '}
                  by {latestInsight.createdBy.name}
                </p>
              </div>
            ) : (
              <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
                <Sparkles className="h-6 w-6 text-slate-400" />
                <p className="mt-2 text-sm font-medium text-slate-700">
                  No cached school summary yet
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Click &ldquo;Generate Summary&rdquo; to synthesize active-term KPIs using your
                  configured AI provider.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Class Subject Aggregate Snapshot Table (zero assignment/grading controls) */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Active-Term Class Subject Snapshot
            </h2>
            <p className="text-xs text-slate-500">
              Aggregate enrollment, mark average, attendance rate, and risk counts per subject
            </p>
          </div>
          <Link
            href="/admin/courses"
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
          >
            Manage Subjects →
          </Link>
        </div>

        {kpis.courses.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No class subjects found for the active term.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label="Active-term class subject snapshot table"
            className="overflow-x-auto"
          >
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Class Subject</th>
                  <th className="px-5 py-3">Learning Area</th>
                  <th className="px-5 py-3">Teacher</th>
                  <th className="px-5 py-3 text-right">Enrolled</th>
                  <th className="px-5 py-3 text-right">Avg Mark</th>
                  <th className="px-5 py-3 text-right">Attendance</th>
                  <th className="px-5 py-3 text-right">At-Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {kpis.courses.map((course) => (
                  <tr key={course.courseId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">{course.courseCode}</p>
                      <p className="text-xs text-slate-500">{course.courseTitle}</p>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{course.department}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-700">{course.teacherName}</td>
                    <td className="px-5 py-3.5 text-right text-xs font-medium text-slate-800">
                      {course.enrolledCount}
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs font-semibold text-slate-900">
                      {formatPct(course.averageGrade)}
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs font-medium text-slate-700">
                      {formatPct(course.attendanceRate)}
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs">
                      {course.atRiskCount > 0 ? (
                        <span className="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 font-semibold text-rose-700 ring-1 ring-rose-200">
                          {course.atRiskCount}
                        </span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
