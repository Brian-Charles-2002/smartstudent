'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  Lock,
  RefreshCw,
  Send,
  Target,
} from 'lucide-react';
import type { StudentCourseProgress } from '@/lib/analytics/studentMetrics';

type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
type SubmissionStatus = 'MISSING' | 'SUBMITTED' | 'GRADED';

interface CourseDetail {
  id: string;
  code: string;
  title: string;
  department: string;
  description: string;
  termId: string;
  teacherId: string;
  createdAt: string;
  term: {
    id: string;
    name: string;
    startDate: string;
    endDate: string;
    isActive: boolean;
  };
  teacher: {
    id: string;
    name: string;
    email: string;
  };
}

interface CourseSubmission {
  id: string;
  assignmentId: string;
  studentId: string;
  content: string;
  status: SubmissionStatus;
  isLate: boolean;
  score: number | null;
  feedback: string | null;
  submittedAt: string | null;
  gradedAt: string | null;
}

interface CourseAssignment {
  id: string;
  courseId: string;
  title: string;
  description: string;
  topic: string;
  maxScore: number;
  weight: number;
  dueDate: string;
  createdAt: string;
  submissionStatus: SubmissionStatus;
  isLate: boolean;
  score: number | null;
  feedback: string | null;
  submission: CourseSubmission | null;
}

interface CourseAttendanceRecord {
  id: string;
  courseId: string;
  studentId: string;
  date: string;
  status: AttendanceStatus;
  note: string | null;
}

interface CourseDetailResponse {
  course: CourseDetail;
  enrollment: {
    id: string;
    status: string;
    enrolledAt: string;
    droppedAt: string | null;
  };
  metrics: StudentCourseProgress | null;
  assignments: CourseAssignment[];
  attendance: CourseAttendanceRecord[];
}

const SUBMISSION_STATUS_BADGE: Record<SubmissionStatus, string> = {
  MISSING: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
  SUBMITTED: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200',
  GRADED: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
};

const ATTENDANCE_STATUS_BADGE: Record<AttendanceStatus, string> = {
  PRESENT: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
  ABSENT: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
  LATE: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
  EXCUSED: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200',
};

function formatPct(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function StudentCourseWorkspacePage() {
  const params = useParams<{ courseId: string }>();
  const courseId = params?.courseId ?? '';

  const [data, setData] = useState<CourseDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [submitErrors, setSubmitErrors] = useState<Record<string, string>>({});
  const [submitSuccess, setSubmitSuccess] = useState<Record<string, string>>({});

  const loadCourse = useCallback(async () => {
    if (!courseId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch(`/api/student/courses/${courseId}`, {
        cache: 'no-store',
      });
      const json = (await response.json().catch(() => ({}))) as CourseDetailResponse & {
        error?: string;
      };
      if (!response.ok || !json.course) {
        setLoadError(json.error ?? 'Failed to load course details.');
        return;
      }

      const assignments = Array.isArray(json.assignments) ? json.assignments : [];
      setData({
        ...json,
        assignments,
        attendance: Array.isArray(json.attendance) ? json.attendance : [],
      });

      setDrafts((prev) => {
        const next = { ...prev };
        for (const item of assignments) {
          if (item.submissionStatus === 'GRADED' || next[item.id] === undefined) {
            next[item.id] = item.submission?.content ?? '';
          }
        }
        return next;
      });
    } catch {
      setLoadError('Unable to reach the server while loading course details.');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void loadCourse();
  }, [loadCourse]);

  async function handleSubmitAssignment(assignmentId: string) {
    const content = (drafts[assignmentId] ?? '').trim();
    if (!content) {
      setSubmitErrors((prev) => ({
        ...prev,
        [assignmentId]: 'Please enter your response before submitting.',
      }));
      return;
    }

    setSubmittingId(assignmentId);
    setSubmitErrors((prev) => {
      const copy = { ...prev };
      delete copy[assignmentId];
      return copy;
    });
    setSubmitSuccess((prev) => {
      const copy = { ...prev };
      delete copy[assignmentId];
      return copy;
    });

    try {
      const response = await fetch(`/api/student/assignments/${assignmentId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });

      const json = (await response.json().catch(() => ({}))) as {
        submission?: CourseSubmission;
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        let message = json.error ?? 'Unable to submit assignment.';
        if (json.code === 'ALREADY_GRADED') {
          message = 'This assignment has already been graded and is locked.';
        } else if (json.code === 'TERM_INACTIVE') {
          message = 'This course belongs to an inactive term; submissions are closed.';
        }
        setSubmitErrors((prev) => ({ ...prev, [assignmentId]: message }));
        return;
      }

      if (json.submission) {
        setDrafts((prev) => ({
          ...prev,
          [assignmentId]: json.submission?.content ?? content,
        }));
      }

      setSubmitSuccess((prev) => ({
        ...prev,
        [assignmentId]: json.submission?.isLate
          ? 'Submission saved (marked Late).'
          : 'Submission saved successfully.',
      }));

      await loadCourse();
    } catch {
      setSubmitErrors((prev) => ({
        ...prev,
        [assignmentId]: 'Network error while submitting assignment.',
      }));
    } finally {
      setSubmittingId(null);
    }
  }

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

  if (loadError && !data) {
    return (
      <div className="space-y-4">
        <Link
          href="/student"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Dashboard
        </Link>

        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div className="space-y-2">
              <p className="font-semibold">Could not load course</p>
              <p className="text-sm">{loadError}</p>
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

  const { course, metrics, assignments, attendance } = data;
  const isTermActive = course.term.isActive;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/student"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Dashboard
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

      {/* Course Header */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-bold tracking-wide text-indigo-700">
                {course.code}
              </span>
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                {course.department}
              </span>
              {isTermActive ? (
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

            <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              {course.title}
            </h1>
            {course.description ? (
              <p className="mt-1 text-sm text-slate-600">{course.description}</p>
            ) : null}
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-xs">
            <p className="font-semibold text-slate-900">Instructor</p>
            <p className="mt-0.5 text-slate-700">{course.teacher.name}</p>
            <p className="text-slate-500">{course.teacher.email}</p>
          </div>
        </div>

        {!isTermActive ? (
          <div
            role="status"
            className="mt-4 flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900"
          >
            <Lock className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              This course belongs to an inactive term ({course.term.name}). Coursework submissions
              are closed and displayed in read-only mode.
            </span>
          </div>
        ) : null}
      </section>

      {/* Course Metrics Summary */}
      {metrics ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Course Effective Avg
            </p>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {formatPct(metrics.effectiveAverage)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Graded avg: {formatPct(metrics.gradedAverage)}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Attendance Rate
            </p>
            <p className="mt-2 text-2xl font-bold text-emerald-700">
              {formatPct(metrics.attendanceRate)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {metrics.attendanceCounts.present} present · {metrics.attendanceCounts.late} late ·{' '}
              {metrics.attendanceCounts.absent} absent
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Weight Completed
            </p>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {metrics.completedWeight}%{' '}
              <span className="text-sm font-medium text-slate-500">/ {metrics.totalWeight}%</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {metrics.remainingWeight}% weight remaining
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Target Benchmarks
              </p>
              <Target className="h-4 w-4 text-indigo-500" />
            </div>
            <div className="mt-2 space-y-1 text-xs">
              {metrics.targetFeasibility.map((target) => (
                <div key={target.targetPct} className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">{target.targetPct}% goal</span>
                  <span
                    className={
                      target.alreadyAchieved
                        ? 'font-medium text-emerald-700'
                        : target.isAchievable
                          ? 'font-medium text-indigo-700'
                          : 'font-medium text-rose-700'
                    }
                  >
                    {target.alreadyAchieved
                      ? 'Achieved'
                      : target.requiredAvgOnRemainingPct === null
                        ? 'Closed'
                        : target.isAchievable
                          ? `Need ${target.requiredAvgOnRemainingPct.toFixed(1)}%`
                          : `Need ${target.requiredAvgOnRemainingPct.toFixed(1)}% (>100%)`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Assignments & Inline Submissions */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Assignments &amp; Submissions</h2>
            <p className="text-xs text-slate-500">
              Submit text or markdown responses inline. Graded submissions are locked.
            </p>
          </div>
          <FileText className="h-5 w-5 text-slate-400" />
        </div>

        {assignments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            No assignments have been posted for this course yet.
          </div>
        ) : (
          <div className="space-y-4">
            {assignments.map((assignment) => {
              const isGraded = assignment.submissionStatus === 'GRADED';
              const isLocked = isGraded || !isTermActive;
              const isSubmitting = submittingId === assignment.id;
              const draftValue = drafts[assignment.id] ?? '';
              const pct =
                assignment.score !== null && assignment.maxScore > 0
                  ? (assignment.score / assignment.maxScore) * 100
                  : null;

              return (
                <article
                  key={assignment.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900">
                          {assignment.title}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${SUBMISSION_STATUS_BADGE[assignment.submissionStatus]}`}
                        >
                          {assignment.submissionStatus}
                        </span>
                        {assignment.isLate ? (
                          <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200">
                            Late
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                          Topic: {assignment.topic}
                        </span>
                        <span>Weight: {assignment.weight}%</span>
                        <span>Max Score: {assignment.maxScore}</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          Due {formatDateTime(assignment.dueDate)}
                        </span>
                      </div>
                    </div>

                    {isGraded && assignment.score !== null ? (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-right">
                        <p className="text-[11px] font-semibold text-emerald-700 uppercase">
                          Score
                        </p>
                        <p className="text-lg font-bold text-emerald-950">
                          {assignment.score} / {assignment.maxScore}
                          {pct !== null ? (
                            <span className="ml-1.5 text-xs font-semibold text-emerald-700">
                              ({pct.toFixed(1)}%)
                            </span>
                          ) : null}
                        </p>
                      </div>
                    ) : null}
                  </div>

                  {assignment.description ? (
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                      {assignment.description}
                    </p>
                  ) : null}

                  {assignment.feedback ? (
                    <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5 text-xs text-slate-800">
                      <p className="font-semibold text-indigo-900">Teacher Feedback</p>
                      <p className="mt-1 whitespace-pre-wrap leading-relaxed">
                        {assignment.feedback}
                      </p>
                    </div>
                  ) : null}

                  <div className="mt-4 border-t border-slate-100 pt-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor={`submission-${assignment.id}`}
                        className="text-xs font-semibold text-slate-700"
                      >
                        Your Submission (Text / Markdown)
                      </label>
                      {assignment.submission?.submittedAt ? (
                        <span className="text-[11px] text-slate-500">
                          Last submitted {formatDateTime(assignment.submission.submittedAt)}
                        </span>
                      ) : null}
                    </div>

                    <textarea
                      id={`submission-${assignment.id}`}
                      rows={4}
                      value={draftValue}
                      disabled={isLocked || isSubmitting}
                      onChange={(event) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [assignment.id]: event.target.value,
                        }))
                      }
                      placeholder={
                        isGraded
                          ? 'No submission text recorded.'
                          : isTermActive
                            ? 'Write or paste your assignment response here...'
                            : 'Term is inactive — submissions are closed.'
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600"
                    />

                    {submitErrors[assignment.id] ? (
                      <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
                        {submitErrors[assignment.id]}
                      </p>
                    ) : null}

                    {submitSuccess[assignment.id] ? (
                      <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {submitSuccess[assignment.id]}
                      </p>
                    ) : null}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      {isGraded ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                          <Lock className="h-3.5 w-3.5" />
                          Graded submissions are locked and cannot be edited.
                        </span>
                      ) : !isTermActive ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                          <Lock className="h-3.5 w-3.5" />
                          Read-only term — submissions disabled.
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          {assignment.submissionStatus === 'SUBMITTED'
                            ? 'You can update your submission until it is graded.'
                            : 'Submit before the due date to avoid a Late flag.'}
                        </span>
                      )}

                      {!isLocked ? (
                        <button
                          type="button"
                          onClick={() => void handleSubmitAssignment(assignment.id)}
                          disabled={isSubmitting}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {isSubmitting
                            ? 'Submitting...'
                            : assignment.submissionStatus === 'SUBMITTED'
                              ? 'Update Submission'
                              : 'Submit Assignment'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Personal Attendance History */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Personal Attendance History
            </h2>
            <p className="text-xs text-slate-500">
              Session-by-session attendance recorded for {course.code}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {metrics ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                <CalendarCheck className="h-3.5 w-3.5" />
                {formatPct(metrics.attendanceRate)} overall
              </span>
            ) : null}
            <ClipboardList className="h-5 w-5 text-slate-400" />
          </div>
        </div>

        {attendance.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500">
            No attendance records have been logged for this course yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">Date</th>
                  <th className="px-3.5 py-2.5 font-semibold">Status</th>
                  <th className="px-3.5 py-2.5 font-semibold">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {attendance.map((record) => (
                  <tr key={record.id} className="hover:bg-slate-50/70">
                    <td className="px-3.5 py-2.5 font-medium text-slate-900">
                      {formatDate(record.date)}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ATTENDANCE_STATUS_BADGE[record.status]}`}
                      >
                        {record.status}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600">
                      {record.note || '—'}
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
