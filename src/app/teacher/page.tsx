'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CalendarCheck,
  ClipboardCheck,
  GraduationCap,
  Lock,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  formatPct,
  formatShortDate,
  type TeacherCourseListItem,
  type TermSummary,
} from '@/components/teacher/types';

interface CoursesResponse {
  courses: TeacherCourseListItem[];
  activeTerm: TermSummary | null;
}

export default function TeacherDashboardPage() {
  const [data, setData] = useState<CoursesResponse | null>(null);
  const [includePast, setIncludePast] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCourses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = includePast ? '?includePast=true' : '';
      const response = await fetch(`/api/teacher/courses${query}`, {
        cache: 'no-store',
      });
      const json = (await response.json().catch(() => ({}))) as CoursesResponse & {
        error?: string;
      };

      if (!response.ok) {
        setError(json.error ?? 'Failed to load assigned courses.');
        return;
      }

      setData({
        courses: Array.isArray(json.courses) ? json.courses : [],
        activeTerm: json.activeTerm ?? null,
      });
    } catch {
      setError('Unable to reach the server while loading your courses.');
    } finally {
      setLoading(false);
    }
  }, [includePast]);

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-28 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map((idx) => (
            <div key={idx} className="h-52 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div className="space-y-2">
            <p className="font-semibold">Could not load Teacher Portal</p>
            <p className="text-sm">{error}</p>
            <button
              type="button"
              onClick={() => void loadCourses()}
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

  const courses = data?.courses ?? [];
  const activeTerm = data?.activeTerm ?? null;
  const activeTermCourses = courses.filter((course) => course.term.isActive);
  const kpiCourses = activeTermCourses.length > 0 ? activeTermCourses : courses;

  const totalSeats = kpiCourses.reduce((sum, c) => sum + c.enrolledCount, 0);
  const totalUngraded = kpiCourses.reduce((sum, c) => sum + c.ungradedSubmissionCount, 0);
  const totalAtRisk = kpiCourses.reduce((sum, c) => sum + c.flaggedAtRiskCount, 0);

  return (
    <div className="space-y-6">
      {/* Header & Term Status */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              My Classrooms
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
              ? `${formatShortDate(activeTerm.startDate)} – ${formatShortDate(activeTerm.endDate)} · Manage assignments, grading, attendance, and AI classroom insights.`
              : 'No term is currently active. Toggle past terms below to review historical courses.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
            <input
              type="checkbox"
              checked={includePast}
              onChange={(event) => setIncludePast(event.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Show past terms
          </label>
          <button
            type="button"
            onClick={() => void loadCourses()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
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

      {/* Summary KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Assigned Courses
            </span>
            <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <BookOpen className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{courses.length}</p>
          <p className="mt-1 text-xs text-slate-500">
            {activeTermCourses.length} in active term
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Active Enrollments
            </span>
            <div className="rounded-xl bg-sky-50 p-2 text-sky-600">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{totalSeats}</p>
          <p className="mt-1 text-xs text-slate-500">Students across displayed courses</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Ungraded Submissions
            </span>
            <div className="rounded-xl bg-amber-50 p-2 text-amber-600">
              <ClipboardCheck className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{totalUngraded}</p>
          <p className="mt-1 text-xs text-slate-500">Submitted work awaiting review</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Flagged At-Risk
            </span>
            <div className="rounded-xl bg-rose-50 p-2 text-rose-600">
              <ShieldAlert className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{totalAtRisk}</p>
          <p className="mt-1 text-xs text-slate-500">Course enrollments needing attention</p>
        </div>
      </div>

      {/* Assigned Course Cards */}
      {courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <GraduationCap className="mx-auto h-10 w-10 text-slate-300" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            No assigned courses found
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {includePast
              ? 'You are not assigned to any courses yet. Contact an administrator to be assigned to a course.'
              : 'No courses are assigned to you in the active term. Try toggling "Show past terms" above.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {courses.map((course) => {
            const isPastTerm = !course.term.isActive;
            return (
              <article
                key={course.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-indigo-200 hover:shadow-sm"
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-bold tracking-wide text-indigo-700">
                        {course.code}
                      </span>
                      <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                        {course.department}
                      </span>
                    </div>

                    {isPastTerm ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                        <Lock className="h-3 w-3" />
                        {course.term.name} (Read-Only)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                        {course.term.name}
                      </span>
                    )}
                  </div>

                  <h2 className="mt-3 text-lg font-bold text-slate-900">{course.title}</h2>
                  {course.description ? (
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                      {course.description}
                    </p>
                  ) : null}

                  <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5">
                      <p className="text-[11px] font-medium text-slate-500">Enrolled</p>
                      <p className="mt-0.5 text-base font-bold text-slate-900">
                        {course.enrolledCount}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5">
                      <p className="text-[11px] font-medium text-slate-500">Course Avg</p>
                      <p className="mt-0.5 text-base font-bold text-slate-900">
                        {formatPct(course.courseAverage)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5">
                      <p className="text-[11px] font-medium text-slate-500">Attendance</p>
                      <p className="mt-0.5 flex items-center gap-1 text-base font-bold text-emerald-700">
                        <CalendarCheck className="h-3.5 w-3.5 shrink-0" />
                        {formatPct(course.attendanceRate)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5">
                      <p className="text-[11px] font-medium text-slate-500">Ungraded</p>
                      <p
                        className={`mt-0.5 text-base font-bold ${
                          course.ungradedSubmissionCount > 0 ? 'text-amber-700' : 'text-slate-900'
                        }`}
                      >
                        {course.ungradedSubmissionCount}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5">
                      <p className="text-[11px] font-medium text-slate-500">At-Risk</p>
                      <p
                        className={`mt-0.5 text-base font-bold ${
                          course.flaggedAtRiskCount > 0 ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {course.flaggedAtRiskCount}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
                  <span className="text-xs text-slate-500">
                    {isPastTerm ? 'Archived term · View metrics & insights' : 'Open classroom workspace'}
                  </span>
                  <Link
                    href={`/teacher/courses/${course.id}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
                  >
                    Open Classroom
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
