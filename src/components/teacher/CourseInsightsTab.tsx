'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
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
import type { ClassWeakSpots, EarlyWarningReport } from '@/lib/ai/schemas';
import type {
  CourseStudentMetric,
  CourseWeakSpotMetrics,
  RiskFlag,
} from '@/lib/analytics/studentMetrics';
import {
  formatDateTime,
  formatPct,
  RISK_LEVEL_BADGE_CLASS,
  type CourseInsightRecord,
} from './types';

export interface CourseInsightsTabProps {
  courseId: string;
  roster: CourseStudentMetric[];
  weakSpots: CourseWeakSpotMetrics;
  insights: {
    earlyWarning: CourseInsightRecord<EarlyWarningReport> | null;
    weakSpots: CourseInsightRecord<ClassWeakSpots> | null;
  };
  onRefresh: () => Promise<void>;
}

const RISK_FLAG_LABELS: Record<RiskFlag, string> = {
  LOW_AVERAGE: 'Avg < 70%',
  LOW_ATTENDANCE: 'Attendance < 80%',
  MISSING_WORK: '2+ Missing Past Due',
  SCORE_DROP: 'Score Drop ≥ 12%',
};

function formatDelta(delta: number | null): string {
  if (delta === null) return '—';
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(1)}%`;
}

export function CourseInsightsTab({
  courseId,
  roster,
  weakSpots,
  insights,
  onRefresh,
}: CourseInsightsTabProps) {
  const [chartsMounted, setChartsMounted] = useState(false);

  const [generatingEW, setGeneratingEW] = useState(false);
  const [ewError, setEwError] = useState<{ code: string | null; message: string } | null>(null);

  const [generatingWS, setGeneratingWS] = useState(false);
  const [wsError, setWsError] = useState<{ code: string | null; message: string } | null>(null);

  useEffect(() => {
    setChartsMounted(true);
  }, []);

  const studentById = useMemo(() => {
    const map = new Map<string, CourseStudentMetric>();
    for (const student of roster) {
      map.set(student.studentId, student);
    }
    return map;
  }, [roster]);

  const deterministicAtRisk = useMemo(
    () => roster.filter((student) => student.riskLevel !== 'NONE'),
    [roster]
  );

  const topicChartData = useMemo(
    () =>
      weakSpots.topics.map((t) => ({
        topic: t.topic,
        effectiveAveragePct: t.effectiveAveragePct ?? 0,
        gradedAveragePct: t.averagePct ?? 0,
        missingPastDueCount: t.missingPastDueCount,
      })),
    [weakSpots.topics]
  );

  async function handleGenerateEarlyWarning() {
    setGeneratingEW(true);
    setEwError(null);
    try {
      const response = await fetch(`/api/teacher/courses/${courseId}/ai/early-warning`, {
        method: 'POST',
      });
      const json = (await response.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        setEwError({
          code: json.code ?? null,
          message: json.error ?? 'Failed to generate early-warning report.',
        });
        return;
      }

      await onRefresh();
    } catch {
      setEwError({
        code: 'NETWORK_ERROR',
        message: 'Network error while generating early-warning report.',
      });
    } finally {
      setGeneratingEW(false);
    }
  }

  async function handleGenerateWeakSpots() {
    setGeneratingWS(true);
    setWsError(null);
    try {
      const response = await fetch(`/api/teacher/courses/${courseId}/ai/weak-spots`, {
        method: 'POST',
      });
      const json = (await response.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        setWsError({
          code: json.code ?? null,
          message: json.error ?? 'Failed to analyze class weak spots.',
        });
        return;
      }

      await onRefresh();
    } catch {
      setWsError({
        code: 'NETWORK_ERROR',
        message: 'Network error while analyzing class weak spots.',
      });
    } finally {
      setGeneratingWS(false);
    }
  }

  const ewInsight = insights.earlyWarning;
  const wsInsight = insights.weakSpots;

  return (
    <div className="space-y-6">
      {/* Section 1: Early Warning Student Risk Analysis */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-rose-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Student Early Warning &amp; Interventions
              </h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                {deterministicAtRisk.length} flagged
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Deterministic risk flags (&lt;70% avg, &lt;80% attendance, 2+ missing past-due, or
              ≥12% score drop) paired with AI plain-English rationale &amp; interventions.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleGenerateEarlyWarning()}
            disabled={generatingEW || roster.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${generatingEW ? 'animate-spin' : ''}`} />
            {generatingEW
              ? 'Generating...'
              : ewInsight
                ? 'Regenerate Early Warning'
                : 'Generate Early Warning'}
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {ewError ? (
            <AIErrorBanner
              errorCode={ewError.code}
              message={ewError.message}
              onRetry={() => void handleGenerateEarlyWarning()}
            />
          ) : null}

          {ewInsight ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-800">
                  <Sparkles className="h-3.5 w-3.5" />
                  AI Early Warning Summary
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-800">
                  {ewInsight.payload.summary}
                </p>
              </div>

              {ewInsight.payload.flaggedStudents.length === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs text-emerald-800">
                  All enrolled students are currently on track according to the latest AI analysis.
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {ewInsight.payload.flaggedStudents.map((flagged) => {
                    const metric = studentById.get(flagged.studentId);
                    return (
                      <article
                        key={flagged.studentId}
                        className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-bold text-slate-900">
                                {metric?.studentName ?? flagged.studentName}
                              </h3>
                              {metric?.studentEmail ? (
                                <p className="text-[11px] text-slate-500">{metric.studentEmail}</p>
                              ) : null}
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${RISK_LEVEL_BADGE_CLASS[flagged.severity]}`}
                            >
                              {flagged.severity}
                            </span>
                          </div>

                          {/* Exact Deterministic Metrics */}
                          {metric ? (
                            <div className="grid grid-cols-4 gap-2 rounded-lg border border-slate-200/80 bg-white p-2.5 text-center">
                              <div>
                                <p className="text-[10px] font-medium text-slate-500">Avg</p>
                                <p className="text-xs font-bold text-slate-900">
                                  {formatPct(metric.effectiveAverage)}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10px] font-medium text-slate-500">Attend.</p>
                                <p className="text-xs font-bold text-slate-900">
                                  {formatPct(metric.attendanceRate)}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10px] font-medium text-slate-500">Missing</p>
                                <p className="text-xs font-bold text-rose-700">
                                  {metric.missingPastDueCount}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10px] font-medium text-slate-500">Delta</p>
                                <p className="text-xs font-bold text-slate-900">
                                  {formatDelta(metric.recentDelta)}
                                </p>
                              </div>
                            </div>
                          ) : null}

                          {metric && metric.riskFlags.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {metric.riskFlags.map((flag) => (
                                <span
                                  key={flag}
                                  className="rounded-md bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200/70"
                                >
                                  {RISK_FLAG_LABELS[flag]}
                                </span>
                              ))}
                            </div>
                          ) : null}

                          <div>
                            <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                              Rationale
                            </p>
                            <p className="mt-1 text-xs leading-relaxed text-slate-700">
                              {flagged.rationale}
                            </p>
                          </div>

                          {flagged.recommendedActions.length > 0 ? (
                            <div>
                              <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                                Recommended Interventions
                              </p>
                              <ul className="mt-1 space-y-1 text-xs text-slate-700">
                                {flagged.recommendedActions.map((action, idx) => (
                                  <li key={idx} className="flex gap-1.5">
                                    <span className="font-bold text-indigo-600">•</span>
                                    <span>{action}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <p className="border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                Generated {formatDateTime(ewInsight.generatedAt)} via{' '}
                <span className="font-medium text-slate-700">
                  {ewInsight.provider} / {ewInsight.model}
                </span>
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600">
                No AI early-warning narrative generated yet. Click{' '}
                <span className="font-semibold text-slate-800">Generate Early Warning</span> above
                to produce plain-English rationales and concrete interventions grounded in the
                deterministic student metrics below.
              </div>

              {deterministicAtRisk.length > 0 ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {deterministicAtRisk.map((student) => (
                    <div
                      key={student.studentId}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{student.studentName}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${RISK_LEVEL_BADGE_CLASS[student.riskLevel]}`}
                        >
                          {student.riskLevel}
                        </span>
                      </div>
                      <p className="mt-1.5 text-slate-600">
                        Avg {formatPct(student.effectiveAverage)} · Attendance{' '}
                        {formatPct(student.attendanceRate)} · Missing {student.missingPastDueCount}{' '}
                        · Delta {formatDelta(student.recentDelta)}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {student.riskFlags.map((flag) => (
                          <span
                            key={flag}
                            className="rounded-md bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700"
                          >
                            {RISK_FLAG_LABELS[flag]}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Zero students currently trigger deterministic risk thresholds.
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Section 2: Class Weak-Spot Topic Chart & AI Reteach Plan */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Class Weak-Spot Topics &amp; Reteach Plan
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Topic mastery averages across active students (including 0% weight for past-due
              missing work) and AI-recommended reteaching strategies.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleGenerateWeakSpots()}
            disabled={generatingWS || weakSpots.topics.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${generatingWS ? 'animate-spin' : ''}`} />
            {generatingWS
              ? 'Analyzing...'
              : wsInsight
                ? 'Regenerate Weak Spots'
                : 'Analyze Weak Spots'}
          </button>
        </div>

        <div className="mt-4 space-y-5">
          {wsError ? (
            <AIErrorBanner
              errorCode={wsError.code}
              message={wsError.message}
              onRetry={() => void handleGenerateWeakSpots()}
            />
          ) : null}

          {/* Recharts Topic Bar Chart */}
          {topicChartData.length === 0 ? (
            <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
              Create topic-tagged assignments to visualize class weak spots.
            </div>
          ) : (
            <div className="h-72 w-full min-w-0">
              {chartsMounted ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={topicChartData}
                    margin={{ top: 10, right: 16, left: -12, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="topic" tick={{ fontSize: 12, fill: '#475569' }} />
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
                      dataKey="effectiveAveragePct"
                      name="Effective Avg (%)"
                      fill="#4f46e5"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      dataKey="gradedAveragePct"
                      name="Graded-Only Avg (%)"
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

          {/* Deterministic Topic Metrics Summary */}
          {weakSpots.topics.length > 0 ? (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {weakSpots.topics.map((topic) => (
                <div
                  key={topic.topic}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{topic.topic}</span>
                    <span
                      className={`font-bold ${
                        topic.effectiveAveragePct !== null && topic.effectiveAveragePct < 70
                          ? 'text-rose-700'
                          : 'text-slate-800'
                      }`}
                    >
                      {formatPct(topic.effectiveAveragePct)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {topic.assignmentCount} assignments · {topic.gradedCount} graded ·{' '}
                    {topic.missingPastDueCount} missing · {topic.lowScoreCount} &lt;70%
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          {/* AI Reteach Plan */}
          {wsInsight ? (
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-800">
                  <Sparkles className="h-3.5 w-3.5" />
                  AI Topic Synthesis
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-800">
                  {wsInsight.payload.summary}
                </p>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                  <BookOpenCheck className="h-4 w-4 text-amber-700" />
                  Recommended Next Class Focus
                </div>
                <p className="mt-1 text-xs leading-relaxed text-amber-950">
                  {wsInsight.payload.nextClassFocus}
                </p>
              </div>

              {wsInsight.payload.weakTopics.length > 0 ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {wsInsight.payload.weakTopics.map((item, idx) => (
                    <article
                      key={`${item.topic}-${idx}`}
                      className="rounded-xl border border-slate-200 bg-white p-4 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">{item.topic}</h3>
                        <span className="rounded-full bg-rose-50 px-2.5 py-0.5 font-semibold text-rose-700 ring-1 ring-rose-200">
                          {item.averagePct.toFixed(1)}%
                        </span>
                      </div>
                      <p className="mt-2 flex items-start gap-1.5 text-slate-700">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                        <span>{item.concern}</span>
                      </p>
                      <div className="mt-2.5 rounded-lg bg-slate-50 p-2.5">
                        <p className="text-[11px] font-semibold text-slate-600 uppercase">
                          Reteach Strategy
                        </p>
                        <p className="mt-1 leading-relaxed text-slate-800">
                          {item.reteachStrategy}
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              ) : null}

              <p className="text-[11px] text-slate-500">
                Generated {formatDateTime(wsInsight.generatedAt)} via{' '}
                <span className="font-medium text-slate-700">
                  {wsInsight.provider} / {wsInsight.model}
                </span>
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600">
              Click <span className="font-semibold text-slate-800">Analyze Weak Spots</span> above
              to generate concrete topic reteaching strategies and next-class focus guidance.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
