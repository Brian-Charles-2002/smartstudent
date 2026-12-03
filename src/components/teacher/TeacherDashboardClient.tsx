'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  GraduationCap,
  Lock,
  MapPin,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  AnnouncementsBanner,
  type AnnouncementNotice,
} from '@/components/AnnouncementsBanner';
import {
  formatPct,
  formatShortDate,
  type TeacherCourseListItem,
  type TermSummary,
} from '@/components/teacher/types';
import { readApiJson } from '@/lib/admin/formatters';
import type { TermReportCard } from '@/lib/admin/transcripts';
import { formatGradeLevelLabel } from '@/lib/analytics/zimsecGrading';

export interface HomeroomClassOption {
  id: string;
  name: string;
  level: string;
  division: string;
  stream: string;
}

interface CoursesResponse {
  courses: TeacherCourseListItem[];
  activeTerm: TermSummary | null;
}

interface AnnouncementsResponse {
  announcements: AnnouncementNotice[];
}

interface ClassReportCardsResponse {
  schoolClass?: HomeroomClassOption & { termId: string };
  term?: TermSummary;
  reportCards?: TermReportCard[];
  error?: string;
}

interface TodayLessonItem {
  slotId: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  schoolClassName: string | null;
  roomCode: string;
  roomName: string;
  building: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isReliefCoverage: boolean;
  attendanceTakenToday: boolean;
}

interface PendingSubmissionQueueItem {
  submissionId: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  assignmentId: string;
  assignmentTitle: string;
  maxScore: number;
  studentId: string;
  studentName: string;
  submittedAt: string | null;
  isLate: boolean;
}

interface TodayAtRiskItem {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  studentId: string;
  studentName: string;
  riskLevel: string;
  effectiveAverage: number | null;
  attendanceRate: number | null;
  missingPastDueCount: number;
}

interface TeacherTodayResponse {
  todayDate: string;
  todayDayOfWeek: number;
  todayLessons: TodayLessonItem[];
  pendingSubmissions: PendingSubmissionQueueItem[];
  unmarkedTodayCount: number;
  atRiskPupils: TodayAtRiskItem[];
  homeroomClasses: Array<
    HomeroomClassOption & {
      capacity: number;
      activePupils: number;
      registerMarkedToday: boolean;
    }
  >;
}

export function TeacherDashboardClient({
  homeroomClasses,
}: {
  homeroomClasses: HomeroomClassOption[];
}) {
  const [data, setData] = useState<CoursesResponse | null>(null);
  const [todayData, setTodayData] = useState<TeacherTodayResponse | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementNotice[]>([]);
  const [includePast, setIncludePast] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Homeroom Class Teacher Report Cards state
  const [selectedClassId, setSelectedClassId] = useState<string>(
    homeroomClasses[0]?.id ?? ''
  );
  const [reportCards, setReportCards] = useState<TermReportCard[]>([]);
  const [homeroomLoading, setHomeroomLoading] = useState(false);
  const [homeroomError, setHomeroomError] = useState<string | null>(null);
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});
  const [savingStudentId, setSavingStudentId] = useState<string | null>(null);
  const [remarkStatusByStudent, setRemarkStatusByStudent] = useState<
    Record<string, { type: 'success' | 'error'; message: string }>
  >({});

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = includePast ? '?includePast=true' : '';
      const [coursesRes, announcementsRes, todayRes] = await Promise.all([
        fetch(`/api/teacher/courses${query}`, { cache: 'no-store' }),
        fetch('/api/teacher/announcements', { cache: 'no-store' }),
        fetch('/api/teacher/today', { cache: 'no-store' }),
      ]);

      const coursesJson = await readApiJson<CoursesResponse & { error?: string }>(coursesRes);
      const announcementsJson = await readApiJson<
        AnnouncementsResponse & { error?: string }
      >(announcementsRes);
      const todayJson = await readApiJson<TeacherTodayResponse & { error?: string }>(
        todayRes
      );

      if (!coursesRes.ok) {
        setError(coursesJson.error ?? 'Failed to load assigned class subjects.');
        return;
      }

      setData({
        courses: Array.isArray(coursesJson.courses) ? coursesJson.courses : [],
        activeTerm: coursesJson.activeTerm ?? null,
      });

      if (announcementsRes.ok && Array.isArray(announcementsJson.announcements)) {
        setAnnouncements(announcementsJson.announcements);
      }
      if (todayRes.ok && Array.isArray(todayJson.todayLessons)) {
        setTodayData(todayJson);
      }
    } catch {
      setError('Unable to reach the server while loading your class subjects.');
    } finally {
      setLoading(false);
    }
  }, [includePast]);

  const loadHomeroomReportCards = useCallback(async (classId: string) => {
    if (!classId) {
      setReportCards([]);
      return;
    }
    setHomeroomLoading(true);
    setHomeroomError(null);
    try {
      const response = await fetch(
        `/api/teacher/classes/${encodeURIComponent(classId)}/report-cards`,
        { cache: 'no-store' }
      );
      const json = await readApiJson<ClassReportCardsResponse>(response);

      if (!response.ok) {
        setHomeroomError(json.error ?? 'Failed to load homeroom pupil progress.');
        return;
      }

      const cards = Array.isArray(json.reportCards) ? json.reportCards : [];
      setReportCards(cards);

      const drafts: Record<string, string> = {};
      for (const card of cards) {
        drafts[card.student.id] = card.remarks.classTeacherRemark ?? '';
      }
      setRemarkDrafts(drafts);
      setRemarkStatusByStudent({});
    } catch {
      setHomeroomError('Unable to reach the server while loading homeroom report cards.');
    } finally {
      setHomeroomLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (selectedClassId) {
      void loadHomeroomReportCards(selectedClassId);
    }
  }, [selectedClassId, loadHomeroomReportCards]);

  async function handleSaveRemark(studentId: string) {
    if (!selectedClassId || savingStudentId) return;
    setSavingStudentId(studentId);
    setRemarkStatusByStudent((prev) => {
      const next = { ...prev };
      delete next[studentId];
      return next;
    });

    try {
      const draft = remarkDrafts[studentId] ?? '';
      const response = await fetch(
        `/api/teacher/classes/${encodeURIComponent(selectedClassId)}/report-cards`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId,
            classTeacherRemark: draft.trim() || null,
          }),
        }
      );

      const json = await readApiJson<{
        remark?: { classTeacherRemark: string | null; updatedAt: string };
        error?: string;
      }>(response);

      if (!response.ok) {
        setRemarkStatusByStudent((prev) => ({
          ...prev,
          [studentId]: {
            type: 'error',
            message: json.error ?? 'Failed to save class teacher remark.',
          },
        }));
        return;
      }

      const savedRemark = json.remark?.classTeacherRemark ?? null;
      setReportCards((prev) =>
        prev.map((card) =>
          card.student.id === studentId
            ? {
                ...card,
                remarks: {
                  ...card.remarks,
                  classTeacherRemark: savedRemark,
                  updatedAt: json.remark?.updatedAt ?? card.remarks.updatedAt,
                },
              }
            : card
        )
      );
      setRemarkDrafts((prev) => ({
        ...prev,
        [studentId]: savedRemark ?? '',
      }));
      setRemarkStatusByStudent((prev) => ({
        ...prev,
        [studentId]: {
          type: 'success',
          message: 'Saved remark.',
        },
      }));
    } catch {
      setRemarkStatusByStudent((prev) => ({
        ...prev,
        [studentId]: {
          type: 'error',
          message: 'Network error while saving remark.',
        },
      }));
    } finally {
      setSavingStudentId(null);
    }
  }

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

  const courses = data?.courses ?? [];
  const activeTerm = data?.activeTerm ?? null;
  const activeTermCourses = courses.filter((course) => course.term.isActive);
  const kpiCourses = activeTermCourses.length > 0 ? activeTermCourses : courses;

  const totalSeats = kpiCourses.reduce((sum, c) => sum + c.enrolledCount, 0);
  const totalUngraded = kpiCourses.reduce((sum, c) => sum + c.ungradedSubmissionCount, 0);
  const totalAtRisk = kpiCourses.reduce((sum, c) => sum + c.flaggedAtRiskCount, 0);
  const reliefCount = kpiCourses.filter((c) => c.isReliefCoverage).length;
  const selectedClass =
    homeroomClasses.find((c) => c.id === selectedClassId) ?? homeroomClasses[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Header & Term Status */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              My Class Subjects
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
              ? `${formatShortDate(activeTerm.startDate)} – ${formatShortDate(activeTerm.endDate)} · Manage continuous assessments, ZIMSEC progress, attendance, and homeroom remarks.`
              : 'No term is currently active. Toggle past terms below to review historical subjects.'}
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
            onClick={() => void loadDashboard()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Announcements Banner */}
      <AnnouncementsBanner
        announcements={announcements}
        heading="Staff & School Notices"
      />

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {error}
        </div>
      ) : null}

      {/* My Teaching Day Operational Strip */}
      {todayData ? (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CalendarClock className="h-4 w-4 text-indigo-600" />
                <h2 className="text-base font-bold text-slate-900">My Teaching Day</h2>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                  {todayData.todayDate}
                </span>
                {todayData.unmarkedTodayCount > 0 ? (
                  <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                    {todayData.unmarkedTodayCount} roll call
                    {todayData.unmarkedTodayCount === 1 ? '' : 's'} due today
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Today&apos;s timetable periods, ungraded submission queue, and at-risk scholars across your subjects.
              </p>
            </div>

            {todayData.homeroomClasses.length > 0 ? (
              <Link
                href="/teacher/homeroom"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 transition hover:bg-indigo-100"
              >
                <Users className="h-3.5 w-3.5" />
                Open My Homeroom (
                {todayData.homeroomClasses.some((h) => !h.registerMarkedToday)
                  ? 'Register Due'
                  : 'Register Marked'}
                )
              </Link>
            ) : null}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Today's Lessons */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                  Today&apos;s Lessons ({todayData.todayLessons.length})
                </h3>
                <Link
                  href="/teacher/schedule"
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  Full Timetable
                </Link>
              </div>
              {todayData.todayLessons.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">
                  No timetable slots scheduled for today.
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {todayData.todayLessons.map((lesson) => (
                    <li
                      key={lesson.slotId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">
                            {lesson.startTime}–{lesson.endTime}
                          </span>
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                            {lesson.courseCode}
                          </span>
                          {lesson.isReliefCoverage ? (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              Relief
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate font-medium text-slate-700">
                          {lesson.courseTitle}
                          {lesson.schoolClassName ? ` · ${lesson.schoolClassName}` : ''}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                          <MapPin className="h-3 w-3 shrink-0" />
                          {lesson.roomCode} ({lesson.building})
                        </p>
                      </div>
                      <Link
                        href={`/teacher/courses/${lesson.courseId}?tab=attendance`}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          lesson.attendanceTakenToday
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100'
                            : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100'
                        }`}
                      >
                        <Clock className="h-3 w-3" />
                        {lesson.attendanceTakenToday ? 'Roll Marked' : 'Take Roll Call'}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Pending Marking Queue */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                  Pending Marking Queue ({todayData.pendingSubmissions.length})
                </h3>
              </div>
              {todayData.pendingSubmissions.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">
                  All submitted work across your active subjects has been graded.
                </p>
              ) : (
                <ul className="mt-3 max-h-60 space-y-2 overflow-y-auto pr-1">
                  {todayData.pendingSubmissions.slice(0, 8).map((item) => (
                    <li
                      key={item.submissionId}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">
                          {item.studentName}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          {item.courseCode} · {item.assignmentTitle}
                          {item.isLate ? ' (Late)' : ''}
                        </p>
                      </div>
                      <Link
                        href={`/teacher/courses/${item.courseId}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                      >
                        Grade
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {todayData.atRiskPupils.length > 0 ? (
            <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-900">
                <ShieldAlert className="h-4 w-4 text-rose-600" />
                Scholars Flagged At-Risk ({todayData.atRiskPupils.length})
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {todayData.atRiskPupils.slice(0, 8).map((pupil) => (
                  <Link
                    key={`${pupil.courseId}:${pupil.studentId}`}
                    href={`/teacher/courses/${pupil.courseId}?tab=insights`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-900 hover:bg-rose-50"
                  >
                    <span className="font-semibold">{pupil.studentName}</span>
                    <span className="text-rose-700">
                      ({pupil.courseCode} ·{' '}
                      {pupil.effectiveAverage === null
                        ? 'No marks'
                        : `${pupil.effectiveAverage.toFixed(0)}%`}
                      )
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Summary KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Class Subjects
            </span>
            <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <BookOpen className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{courses.length}</p>
          <p className="mt-1 text-xs text-slate-500">
            {activeTermCourses.length} active
            {reliefCount > 0 ? ` · ${reliefCount} relief coverage` : ''}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Enrolled Scholars
            </span>
            <div className="rounded-xl bg-sky-50 p-2 text-sky-600">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{totalSeats}</p>
          <p className="mt-1 text-xs text-slate-500">Scholars in active-term subjects</p>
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
          <p className="mt-1 text-xs text-slate-500">Subject enrollments needing attention</p>
        </div>
      </div>

      {/* Assigned & Relief Coverage Class Subject Cards */}
      {courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <GraduationCap className="mx-auto h-10 w-10 text-slate-300" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            No assigned class subjects found
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {includePast
              ? 'You are not assigned to any subjects yet. Contact an administrator to be assigned to a class subject.'
              : 'No subjects are assigned to you in the active term. Try toggling "Show past terms" above.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {courses.map((course) => {
            const isPastTerm = !course.term.isActive;
            const isRelief = Boolean(course.isReliefCoverage);
            return (
              <article
                key={course.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs transition hover:shadow-sm ${
                  isRelief
                    ? 'border-amber-200 hover:border-amber-300'
                    : 'border-slate-200 hover:border-indigo-200'
                }`}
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
                      {isRelief ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          Relief Coverage
                        </span>
                      ) : null}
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
                      <p className="text-[11px] font-medium text-slate-500">Subject Avg</p>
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
                    {isPastTerm
                      ? 'Archived term · View metrics & insights'
                      : isRelief
                        ? 'Temporary relief access · Assignments, grading & register'
                        : 'Open classroom workspace'}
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

      {/* Homeroom Class Teacher Progress & Report Card Remarks */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                Homeroom Class Teacher Report Cards
              </h2>
              {selectedClass ? (
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                  {selectedClass.name} · {formatGradeLevelLabel(selectedClass.level)}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Review aggregated scholar attainment, ZIMSEC grades/units, class position, and record Class Teacher remarks for your homeroom stream.
            </p>
          </div>

          {homeroomClasses.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {homeroomClasses.length > 1 ? (
                <select
                  aria-label="Select homeroom class"
                  value={selectedClassId}
                  onChange={(event) => setSelectedClassId(event.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  {homeroomClasses.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} ({formatGradeLevelLabel(cls.level)})
                    </option>
                  ))}
                </select>
              ) : null}
              <button
                type="button"
                onClick={() => void loadHomeroomReportCards(selectedClassId)}
                disabled={homeroomLoading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${homeroomLoading ? 'animate-spin' : ''}`}
                />
                Reload Class
              </button>
            </div>
          ) : null}
        </div>

        {homeroomClasses.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">
            You are not assigned as the Homeroom Class Teacher for any active-term class stream.
          </div>
        ) : homeroomError ? (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            {homeroomError}
          </div>
        ) : homeroomLoading ? (
          <div className="mt-4 space-y-3">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="h-24 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : reportCards.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">
            No active scholars are currently placed in {selectedClass?.name ?? 'this homeroom class'}.
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {reportCards.map((card) => {
              const draft = remarkDrafts[card.student.id] ?? '';
              const status = remarkStatusByStudent[card.student.id];
              const isSaving = savingStudentId === card.student.id;

              return (
                <article
                  key={card.student.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                >
                  <div className="flex flex-col justify-between gap-3 border-b border-slate-200/80 pb-3 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-900">
                          {card.student.name}
                        </h3>
                        <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                          {card.student.studentNumber ?? 'No ID'}
                        </span>
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                          {card.summary.overallZimsecGrade.label}
                        </span>
                        {card.summary.totalAlevelPoints !== null ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                            {card.summary.totalAlevelPoints} A-Level pts
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Overall Avg: <strong className="text-slate-800">{formatPct(card.summary.overallAverage)}</strong>
                        {' · '}
                        Position:{' '}
                        <strong className="text-slate-800">
                          {card.summary.position !== null
                            ? `${card.summary.position} / ${card.summary.classSize}`
                            : '—'}
                        </strong>
                        {' · '}
                        Attendance:{' '}
                        <strong className="text-emerald-700">
                          {formatPct(card.summary.overallAttendanceRate)}
                        </strong>
                      </p>
                    </div>
                  </div>

                  {/* Subject ZIMSEC Summary Chips */}
                  {card.subjects.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {card.subjects.map((subj) => (
                        <div
                          key={subj.courseId}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
                        >
                          <span className="font-semibold text-slate-800">
                            {subj.subjectName}
                          </span>
                          <span className="text-slate-500">
                            {formatPct(subj.effectiveAverage)}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              subj.zimsecGrade.passed === true
                                ? 'bg-emerald-50 text-emerald-700'
                                : subj.zimsecGrade.passed === false
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {subj.zimsecGrade.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {/* Class Teacher Remark Editor */}
                  <div className="mt-3 grid gap-3 lg:grid-cols-12">
                    <div className="lg:col-span-8">
                      <label
                        htmlFor={`remark-${card.student.id}`}
                        className="block text-[11px] font-semibold text-slate-600 uppercase"
                      >
                        Class Teacher Remark
                      </label>
                      <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-start">
                        <textarea
                          id={`remark-${card.student.id}`}
                          rows={2}
                          maxLength={1000}
                          value={draft}
                          onChange={(event) =>
                            setRemarkDrafts((prev) => ({
                              ...prev,
                              [card.student.id]: event.target.value,
                            }))
                          }
                          placeholder="Enter Term 3 homeroom report card remark for this scholar..."
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveRemark(card.student.id)}
                          disabled={isSaving}
                          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {isSaving ? 'Saving...' : 'Save Remark'}
                        </button>
                      </div>
                      {status ? (
                        <p
                          className={`mt-1 inline-flex items-center gap-1 text-xs font-medium ${
                            status.type === 'success' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {status.type === 'success' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <AlertCircle className="h-3.5 w-3.5" />
                          )}
                          {status.message}
                        </p>
                      ) : null}
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-3 lg:col-span-4">
                      <p className="text-[11px] font-semibold text-slate-500 uppercase">
                        Head&apos;s Remark (Read-Only)
                      </p>
                      <p className="mt-1 text-xs text-slate-700">
                        {card.remarks.headRemark ?? 'Not yet entered by School Head.'}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
