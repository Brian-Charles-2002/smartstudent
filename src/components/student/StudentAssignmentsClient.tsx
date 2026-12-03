'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import {
  ASSIGNMENT_CATEGORIES,
  ASSIGNMENT_CATEGORY_LABELS,
  type AssignmentCategory,
} from '@/lib/teacher/assignments';

type EffectiveStatus =
  | 'OVERDUE'
  | 'DUE_SOON'
  | 'UPCOMING'
  | 'SUBMITTED'
  | 'GRADED';

interface UnifiedAssignmentRow {
  id: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  department: string;
  teacherName: string;
  title: string;
  description: string;
  topic: string;
  category: string;
  maxScore: number;
  weight: number;
  dueDate: string;
  effectiveStatus: EffectiveStatus;
  pct: number | null;
  submission: {
    id: string;
    status: string;
    content: string;
    isLate: boolean;
    score: number | null;
    feedback: string | null;
    submittedAt: string | null;
    gradedAt: string | null;
  } | null;
}

interface AssignmentsApiResponse {
  activeTerm: { id: string; name: string; isActive: boolean } | null;
  assignments: UnifiedAssignmentRow[];
  counts: {
    total: number;
    dueSoon: number;
    overdue: number;
    submitted: number;
    graded: number;
    upcoming: number;
  };
  error?: string;
}

const STATUS_BADGE: Record<EffectiveStatus, { label: string; style: string }> = {
  OVERDUE: {
    label: 'Overdue',
    style: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
  },
  DUE_SOON: {
    label: 'Due Soon',
    style: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
  },
  UPCOMING: {
    label: 'Upcoming',
    style: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200',
  },
  SUBMITTED: {
    label: 'Submitted',
    style: 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200',
  },
  GRADED: {
    label: 'Graded',
    style: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
  },
};

const CATEGORY_BADGE_STYLES: Record<string, string> = {
  HOMEWORK: 'bg-slate-100 text-slate-700',
  CLASS_TEST: 'bg-amber-50 text-amber-800',
  MIDTERM: 'bg-indigo-50 text-indigo-700',
  END_OF_TERM: 'bg-purple-50 text-purple-700',
  PRACTICAL_CALA: 'bg-teal-50 text-teal-800',
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function getCategoryLabel(category: string): string {
  return (
    ASSIGNMENT_CATEGORY_LABELS[category as AssignmentCategory] ?? category
  );
}

export function StudentAssignmentsClient() {
  const [data, setData] = useState<AssignmentsApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'ALL' | EffectiveStatus>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | string>('ALL');
  const [courseFilter, setCourseFilter] = useState<'ALL' | string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [draftById, setDraftById] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/student/assignments', {
        cache: 'no-store',
      });
      const json = (await response.json().catch(() => ({}))) as AssignmentsApiResponse;
      if (!response.ok) {
        setError(json.error ?? 'Failed to load homework and assessments.');
        return;
      }
      setData(json);
    } catch {
      setError('Unable to reach server while loading homework.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAssignments();
  }, [loadAssignments]);

  const courseOptions = useMemo(() => {
    const map = new Map<string, { courseId: string; code: string; title: string }>();
    for (const item of data?.assignments ?? []) {
      if (!map.has(item.courseId)) {
        map.set(item.courseId, {
          courseId: item.courseId,
          code: item.courseCode,
          title: item.courseTitle,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
  }, [data]);

  const filteredAssignments = useMemo(() => {
    const list = data?.assignments ?? [];
    const q = searchQuery.trim().toLowerCase();

    return list.filter((item) => {
      if (statusFilter !== 'ALL' && item.effectiveStatus !== statusFilter) {
        return false;
      }
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) {
        return false;
      }
      if (courseFilter !== 'ALL' && item.courseId !== courseFilter) {
        return false;
      }
      if (q) {
        const hay = `${item.title} ${item.topic} ${item.courseCode} ${item.courseTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, statusFilter, categoryFilter, courseFilter, searchQuery]);

  function toggleExpand(item: UnifiedAssignmentRow) {
    if (expandedId === item.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(item.id);
    setDraftById((prev) => ({
      ...prev,
      [item.id]: prev[item.id] ?? item.submission?.content ?? '',
    }));
  }

  async function handleSubmitWork(event: FormEvent, item: UnifiedAssignmentRow) {
    event.preventDefault();
    const content = (draftById[item.id] ?? '').trim();
    if (!content) {
      setActionMessage({
        type: 'error',
        text: 'Please write or paste your submission response before sending.',
      });
      return;
    }

    setSubmittingId(item.id);
    setActionMessage(null);
    try {
      const response = await fetch(`/api/student/assignments/${item.id}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setActionMessage({
          type: 'error',
          text: json.error ?? 'Failed to submit work.',
        });
        return;
      }
      setActionMessage({
        type: 'success',
        text: `Submitted "${item.title}" (${item.courseCode}) successfully.`,
      });
      setExpandedId(null);
      await loadAssignments();
    } catch {
      setActionMessage({
        type: 'error',
        text: 'Network error while submitting work.',
      });
    } finally {
      setSubmittingId(null);
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-2xl bg-slate-200/70" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div className="space-y-2">
            <p className="font-semibold">Could not load Homework &amp; Assessments</p>
            <p className="text-sm">{error}</p>
            <button
              type="button"
              onClick={() => void loadAssignments()}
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Homework &amp; Assessments Hub
            </h1>
            {data.activeTerm ? (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                {data.activeTerm.name}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Track homework, class tests, mid-terms, and CALA tasks across every subject in one place.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadAssignments()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'DUE_SOON' ? 'ALL' : 'DUE_SOON')}
          className={`rounded-2xl border p-4 text-left shadow-xs transition ${
            statusFilter === 'DUE_SOON'
              ? 'border-amber-400 bg-amber-50/70'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Due Within 7 Days</p>
          <p className="mt-1.5 text-2xl font-bold text-amber-700">{data.counts.dueSoon}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'OVERDUE' ? 'ALL' : 'OVERDUE')}
          className={`rounded-2xl border p-4 text-left shadow-xs transition ${
            statusFilter === 'OVERDUE'
              ? 'border-rose-400 bg-rose-50/70'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Overdue Unsubmitted</p>
          <p className="mt-1.5 text-2xl font-bold text-rose-700">{data.counts.overdue}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'SUBMITTED' ? 'ALL' : 'SUBMITTED')}
          className={`rounded-2xl border p-4 text-left shadow-xs transition ${
            statusFilter === 'SUBMITTED'
              ? 'border-indigo-400 bg-indigo-50/70'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Submitted (Awaiting Mark)</p>
          <p className="mt-1.5 text-2xl font-bold text-indigo-700">{data.counts.submitted}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'GRADED' ? 'ALL' : 'GRADED')}
          className={`rounded-2xl border p-4 text-left shadow-xs transition ${
            statusFilter === 'GRADED'
              ? 'border-emerald-400 bg-emerald-50/70'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Graded &amp; Returned</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700">{data.counts.graded}</p>
        </button>
      </div>

      {actionMessage ? (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            actionMessage.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {actionMessage.text}
        </div>
      ) : null}

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['ALL', `All (${data.counts.total})`],
              ['OVERDUE', `Overdue (${data.counts.overdue})`],
              ['DUE_SOON', `Due Soon (${data.counts.dueSoon})`],
              ['UPCOMING', `Upcoming (${data.counts.upcoming})`],
              ['SUBMITTED', `Submitted (${data.counts.submitted})`],
              ['GRADED', `Graded (${data.counts.graded})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                statusFilter === key
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title or topic..."
              aria-label="Search homework or assessment"
              className="rounded-lg border border-slate-200 py-1.5 pr-3 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by subject"
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="ALL">All Subjects</option>
            {courseOptions.map((c) => (
              <option key={c.courseId} value={c.courseId}>
                {c.code} · {c.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by assessment category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="ALL">All Categories</option>
            {ASSIGNMENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {ASSIGNMENT_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Assignments List */}
      {filteredAssignments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <BookOpen className="mx-auto h-7 w-7 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-700">
            No homework or assessments match these filters.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredAssignments.map((item) => {
            const badge = STATUS_BADGE[item.effectiveStatus];
            const isExpanded = expandedId === item.id;
            const canSubmit = item.effectiveStatus !== 'GRADED';
            const catStyle =
              CATEGORY_BADGE_STYLES[item.category] ?? 'bg-slate-100 text-slate-700';

            return (
              <article
                key={item.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                        {item.courseCode}
                      </span>
                      <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${catStyle}`}>
                        {getCategoryLabel(item.category)}
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.style}`}>
                        {badge.label}
                      </span>
                      {item.submission?.isLate ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                          Late
                        </span>
                      ) : null}
                    </div>

                    <h2 className="mt-2 text-base font-bold text-slate-900">
                      {item.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {item.courseTitle} · Topic: <span className="font-medium text-slate-700">{item.topic}</span> · Teacher: {item.teacherName}
                    </p>
                    {item.description ? (
                      <p className="mt-2 text-xs leading-relaxed text-slate-600">
                        {item.description}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                    <div className="flex items-center gap-1.5 text-xs text-slate-600">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      <span>Due {formatDate(item.dueDate)}</span>
                      <span className="text-slate-300">·</span>
                      <span>Weight {item.weight}%</span>
                    </div>

                    {item.effectiveStatus === 'GRADED' && item.submission ? (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-right">
                        <p className="text-xs font-bold text-emerald-800">
                          {item.submission.score} / {item.maxScore} (
                          {item.pct !== null ? `${item.pct.toFixed(1)}%` : '—'})
                        </p>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/student/courses/${item.courseId}`}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Open Subject
                      </Link>
                      {canSubmit ? (
                        <button
                          type="button"
                          onClick={() => toggleExpand(item)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                        >
                          {item.submission ? 'Edit Submission' : 'Submit Work'}
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                {item.effectiveStatus === 'GRADED' && item.submission?.feedback ? (
                  <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-3 text-xs text-slate-700">
                    <p className="flex items-center gap-1.5 font-semibold text-emerald-900">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Teacher Feedback
                    </p>
                    <p className="mt-1 whitespace-pre-wrap">{item.submission.feedback}</p>
                  </div>
                ) : null}

                {isExpanded && canSubmit ? (
                  <form
                    onSubmit={(e) => void handleSubmitWork(e, item)}
                    className="mt-4 space-y-3 border-t border-slate-200 pt-4"
                  >
                    <label
                      htmlFor={`submit-${item.id}`}
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Your Answer / Work Notes
                    </label>
                    <textarea
                      id={`submit-${item.id}`}
                      rows={4}
                      value={draftById[item.id] ?? ''}
                      onChange={(e) =>
                        setDraftById((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Write or paste your homework response..."
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedId(null)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submittingId === item.id}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {submittingId === item.id
                          ? 'Submitting...'
                          : item.submission
                            ? 'Update Submission'
                            : 'Submit Homework'}
                      </button>
                    </div>
                  </form>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
