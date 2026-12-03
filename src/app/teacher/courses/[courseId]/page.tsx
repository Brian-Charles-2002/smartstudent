'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CalendarCheck,
  ClipboardList,
  FileSpreadsheet,
  Lock,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Table2,
  Users,
} from 'lucide-react';
import { AssignmentsTab } from '@/components/teacher/AssignmentsTab';
import { AttendanceTab } from '@/components/teacher/AttendanceTab';
import { CourseInsightsTab } from '@/components/teacher/CourseInsightsTab';
import { MarksheetTab } from '@/components/teacher/MarksheetTab';
import {
  formatPct,
  formatShortDate,
  type TeacherCourseDetailResponse,
} from '@/components/teacher/types';

type ClassroomTab = 'assignments' | 'marksheet' | 'attendance' | 'insights';

export default function TeacherCourseWorkspacePage() {
  const params = useParams<{ courseId: string }>();
  const searchParams = useSearchParams();
  const courseId = typeof params?.courseId === 'string' ? params.courseId : '';
  const initialTab = searchParams?.get('tab');

  const [data, setData] = useState<TeacherCourseDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ClassroomTab>(
    initialTab === 'marksheet' ||
      initialTab === 'attendance' ||
      initialTab === 'insights'
      ? initialTab
      : 'assignments'
  );

  const loadCourse = useCallback(async () => {
    if (!courseId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/teacher/courses/${courseId}`, {
        cache: 'no-store',
      });
      const json = (await response.json().catch(() => ({}))) as TeacherCourseDetailResponse & {
        error?: string;
      };

      if (!response.ok) {
        setError(json.error ?? 'Failed to load course workspace.');
        return;
      }

      setData(json);
    } catch {
      setError('Unable to reach the server while loading this course.');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void loadCourse();
  }, [loadCourse]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-28 animate-pulse rounded-2xl bg-slate-200/70" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
        <div className="h-96 animate-pulse rounded-2xl bg-slate-200/70" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="space-y-4">
        <Link
          href="/teacher"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to My Classrooms
        </Link>
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div className="space-y-2">
              <p className="font-semibold">Unable to open classroom</p>
              <p className="text-sm">{error}</p>
              <button
                type="button"
                onClick={() => void loadCourse()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-900 hover:bg-rose-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { course, summary, roster, assignments, attendance, weakSpots, insights } = data;
  const isReadOnly = !course.term.isActive;

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Course Header */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/teacher"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to My Classrooms
          </Link>

          <button
            type="button"
            onClick={() => void loadCourse()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadCourse()}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-900 hover:bg-rose-100"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          </div>
        ) : null}

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-bold tracking-wide text-indigo-700">
                  {course.code}
                </span>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                  {course.department}
                </span>
                {course.term.isActive ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {course.term.name}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                    <Lock className="h-3 w-3" />
                    {course.term.name} (Read-Only)
                  </span>
                )}
              </div>

              <h1 className="mt-2.5 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                {course.title}
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                {formatShortDate(course.term.startDate)} – {formatShortDate(course.term.endDate)}
                {course.description ? ` · ${course.description}` : ''}
              </p>
            </div>
          </div>

          {isReadOnly ? (
            <div
              role="status"
              className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950"
            >
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">Past-Term Read-Only Mode</p>
                <p className="mt-0.5 text-amber-900">
                  This course belongs to an inactive term ({course.term.name}). You can review
                  grades, attendance history, and AI insights, but creating assignments, saving
                  grades, and modifying attendance are disabled.
                </p>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Classroom KPI Summary */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Enrolled Students
            </span>
            <Users className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{summary.enrolledCount}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Subject Average
            </span>
            <FileSpreadsheet className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatPct(summary.courseAverage)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Attendance Rate
            </span>
            <CalendarCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatPct(summary.attendanceRate)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Queue &amp; Risk
            </span>
            <ShieldAlert className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-3">
            <span className="text-2xl font-bold text-slate-900">
              {summary.ungradedSubmissionCount}
            </span>
            <span className="text-xs text-slate-500">ungraded</span>
            <span className="text-sm font-bold text-rose-700">
              · {summary.flaggedAtRiskCount} at-risk
            </span>
          </div>
        </div>
      </div>

      {/* Workspace Tabs */}
      <div
        role="tablist"
        aria-label="Classroom workspace sections"
        className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'assignments'}
          onClick={() => setActiveTab('assignments')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            activeTab === 'assignments'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <FileSpreadsheet className="h-4 w-4" />
          Assignments &amp; Grading
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] ${
              activeTab === 'assignments'
                ? 'bg-indigo-500 text-white'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {assignments.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'marksheet'}
          onClick={() => setActiveTab('marksheet')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            activeTab === 'marksheet'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Table2 className="h-4 w-4" />
          Marksheet
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] ${
              activeTab === 'marksheet'
                ? 'bg-indigo-500 text-white'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {roster.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'attendance'}
          onClick={() => setActiveTab('attendance')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            activeTab === 'attendance'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <ClipboardList className="h-4 w-4" />
          Attendance
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] ${
              activeTab === 'attendance'
                ? 'bg-indigo-500 text-white'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {attendance.dates.length} days
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'insights'}
          onClick={() => setActiveTab('insights')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            activeTab === 'insights'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Sparkles className="h-4 w-4" />
          Early Warning &amp; Weak Spots
          {summary.flaggedAtRiskCount > 0 ? (
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] ${
                activeTab === 'insights'
                  ? 'bg-rose-500 text-white'
                  : 'bg-rose-100 text-rose-700'
              }`}
            >
              {summary.flaggedAtRiskCount} flagged
            </span>
          ) : null}
        </button>
      </div>

      {/* Active Tab Content */}
      {activeTab === 'assignments' ? (
        <AssignmentsTab
          courseId={course.id}
          isReadOnly={isReadOnly}
          assignments={assignments}
          roster={roster}
          onRefresh={loadCourse}
        />
      ) : null}

      {activeTab === 'marksheet' ? (
        <MarksheetTab
          courseId={course.id}
          courseCode={course.code}
          courseTitle={course.title}
          schoolClassLevel={course.schoolClass?.level ?? null}
          isReadOnly={isReadOnly}
          assignments={assignments}
          roster={roster}
          onRefresh={loadCourse}
        />
      ) : null}

      {activeTab === 'attendance' ? (
        <AttendanceTab
          courseId={course.id}
          isReadOnly={isReadOnly}
          roster={roster}
          attendance={attendance}
          onRefresh={loadCourse}
        />
      ) : null}

      {activeTab === 'insights' ? (
        <CourseInsightsTab
          courseId={course.id}
          roster={roster}
          weakSpots={weakSpots}
          insights={insights}
          onRefresh={loadCourse}
        />
      ) : null}
    </div>
  );
}
