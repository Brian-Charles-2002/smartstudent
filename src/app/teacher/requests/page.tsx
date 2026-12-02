'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Inbox,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type { TeacherCourseListItem } from '@/components/teacher/types';
import { formatDateTime, readApiJson } from '@/lib/admin/formatters';

interface TeacherLeaveRequestRow {
  id: string;
  type: 'TEACHER_LEAVE' | string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  courseId: string | null;
  leaveStartDate: string | null;
  leaveEndDate: string | null;
  reason: string;
  decisionNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  course: {
    id: string;
    code: string;
    title: string;
    subjectName: string;
  } | null;
  substituteTeacher: {
    id: string;
    name: string;
    email: string;
  } | null;
  reviewedBy: {
    id: string;
    name: string;
    email: string;
  } | null;
}

const STATUS_BADGE: Record<string, string> = {
  PENDING: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
  REJECTED: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
};

export default function TeacherRequestsPage() {
  const [requests, setRequests] = useState<TeacherLeaveRequestRow[]>([]);
  const [ownedCourses, setOwnedCourses] = useState<TeacherCourseListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Leave submission form state
  const [leaveStartDate, setLeaveStartDate] = useState('');
  const [leaveEndDate, setLeaveEndDate] = useState('');
  const [courseId, setCourseId] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [reqRes, coursesRes] = await Promise.all([
        fetch('/api/teacher/requests', { cache: 'no-store' }),
        fetch('/api/teacher/courses', { cache: 'no-store' }),
      ]);

      const reqJson = await readApiJson<{
        requests?: TeacherLeaveRequestRow[];
        error?: string;
      }>(reqRes);
      const coursesJson = await readApiJson<{
        courses?: TeacherCourseListItem[];
        error?: string;
      }>(coursesRes);

      if (!reqRes.ok) {
        setLoadError(reqJson.error ?? 'Failed to load leave requests.');
        return;
      }

      setRequests(Array.isArray(reqJson.requests) ? reqJson.requests : []);
      if (coursesRes.ok && Array.isArray(coursesJson.courses)) {
        setOwnedCourses(
          coursesJson.courses.filter((c) => !c.isReliefCoverage && c.term.isActive)
        );
      }
    } catch {
      setLoadError('Unable to reach the server while loading leave requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormFeedback(null);

    if (!leaveStartDate || !leaveEndDate) {
      setFormFeedback({
        type: 'error',
        message: 'Please select both start and end dates for your leave request.',
      });
      return;
    }

    if (!reason.trim()) {
      setFormFeedback({
        type: 'error',
        message: 'Please provide a reason for your leave request.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/teacher/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'TEACHER_LEAVE',
          courseId: courseId || null,
          leaveStartDate,
          leaveEndDate,
          reason: reason.trim(),
        }),
      });

      const json = await readApiJson<{
        request?: TeacherLeaveRequestRow;
        error?: string;
      }>(response);

      if (!response.ok) {
        setFormFeedback({
          type: 'error',
          message: json.error ?? 'Failed to submit leave request.',
        });
        return;
      }

      setLeaveStartDate('');
      setLeaveEndDate('');
      setCourseId('');
      setReason('');
      setFormFeedback({
        type: 'success',
        message:
          'Leave request submitted for School Head / Admin review and Relief Coverage assignment.',
      });
      await loadData();
    } catch {
      setFormFeedback({
        type: 'error',
        message: 'Network error while submitting leave request.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Teacher Leave &amp; Relief Requests
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Submit leave requests for School Head approval. Approved leave automatically grants Relief Coverage to the assigned substitute teacher.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Submit Leave Form */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
          <h2 className="text-base font-bold text-slate-900">Request Leave</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Specify leave dates and whether leave covers all your active Class Subjects or a single subject.
          </p>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="leaveStartDate"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Start Date
                </label>
                <input
                  id="leaveStartDate"
                  type="date"
                  required
                  value={leaveStartDate}
                  onChange={(event) => setLeaveStartDate(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="leaveEndDate"
                  className="block text-xs font-semibold text-slate-700"
                >
                  End Date
                </label>
                <input
                  id="leaveEndDate"
                  type="date"
                  required
                  min={leaveStartDate || undefined}
                  value={leaveEndDate}
                  onChange={(event) => setLeaveEndDate(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="leaveCourseId"
                className="block text-xs font-semibold text-slate-700"
              >
                Coverage Scope
              </label>
              <select
                id="leaveCourseId"
                value={courseId}
                onChange={(event) => setCourseId(event.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">All Assigned Class Subjects (Full Leave)</option>
                {ownedCourses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.code} — {course.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="leaveReason"
                className="block text-xs font-semibold text-slate-700"
              >
                Reason for Leave
              </label>
              <textarea
                id="leaveReason"
                rows={4}
                required
                maxLength={1000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="e.g. Attending ZIMSEC subject moderation workshop or medical leave..."
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {formFeedback ? (
              <div
                className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                  formFeedback.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {formFeedback.type === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                )}
                <span>{formFeedback.message}</span>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting ? 'Submitting Request...' : 'Submit Leave Request'}
            </button>
          </form>
        </section>

        {/* Submitted Requests Tracker */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">My Leave History</h2>
              <p className="text-xs text-slate-500">
                Track pending approvals, relief teacher assignments, and administrator remarks
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {requests.length}
            </span>
          </div>

          {loadError ? (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
              {loadError}
            </div>
          ) : loading && requests.length === 0 ? (
            <div className="mt-4 space-y-3">
              {[0, 1].map((idx) => (
                <div key={idx} className="h-24 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : requests.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-10 text-center">
              <Inbox className="mx-auto h-9 w-9 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-800">
                No leave requests submitted
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Your submitted leave requests and Relief Coverage decisions will appear here.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {requests.map((req) => (
                <article
                  key={req.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          STATUS_BADGE[req.status] ?? STATUS_BADGE.PENDING
                        }`}
                      >
                        {req.status}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                        <CalendarDays className="h-3 w-3 text-slate-400" />
                        {req.leaveStartDate} → {req.leaveEndDate}
                      </span>
                      <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        {req.course
                          ? `${req.course.code} (${req.course.subjectName})`
                          : 'Full Leave (All Subjects)'}
                      </span>
                    </div>

                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <Clock className="h-3 w-3" />
                      {formatDateTime(req.createdAt)}
                    </span>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-slate-700">{req.reason}</p>

                  {req.substituteTeacher || req.decisionNote || req.reviewedBy ? (
                    <div className="mt-3 space-y-1 rounded-lg border border-slate-200/80 bg-white p-2.5 text-xs">
                      {req.substituteTeacher ? (
                        <p className="flex items-center gap-1.5 font-semibold text-amber-800">
                          <ShieldCheck className="h-3.5 w-3.5 text-amber-700" />
                          Relief Coverage Assigned: {req.substituteTeacher.name} (
                          {req.substituteTeacher.email})
                        </p>
                      ) : null}
                      {req.decisionNote ? (
                        <p className="text-slate-700">
                          <strong>Admin Note:</strong> {req.decisionNote}
                        </p>
                      ) : null}
                      {req.reviewedBy && req.reviewedAt ? (
                        <p className="text-[11px] text-slate-500">
                          Reviewed by {req.reviewedBy.name} on {formatDateTime(req.reviewedAt)}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
