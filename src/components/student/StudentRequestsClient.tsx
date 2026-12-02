'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  BookPlus,
  CheckCircle2,
  Clock,
  Inbox,
  RefreshCw,
  Send,
} from 'lucide-react';
import { formatDateTime, readApiJson } from '@/lib/admin/formatters';
import { formatGradeLevelLabel } from '@/lib/analytics/zimsecGrading';

export interface TargetClassOption {
  id: string;
  name: string;
  level: string;
  stream: string;
  capacity: number;
  activePlacedCount: number;
}

export interface ElectiveCourseOption {
  id: string;
  code: string;
  title: string;
  subjectName: string;
  department: string;
  schoolClassName: string | null;
  isEnrolled: boolean;
}

interface StudentRequestRow {
  id: string;
  type: 'STREAM_TRANSFER' | 'SUBJECT_CHANGE' | string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  courseId: string | null;
  subjectAction: 'ADD' | 'DROP' | string | null;
  targetClassId: string | null;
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
  targetClass: {
    id: string;
    name: string;
    level: string;
    stream: string;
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

const ELIGIBLE_SUBJECT_LEVELS = new Set(['FORM_3', 'FORM_4', 'FORM_5', 'FORM_6']);

export function StudentRequestsClient({
  activeTermName,
  studentLevel,
  currentClassName,
  targetClasses,
  electiveCourses,
}: {
  activeTermName: string | null;
  studentLevel: string | null;
  currentClassName: string | null;
  targetClasses: TargetClassOption[];
  electiveCourses: ElectiveCourseOption[];
}) {
  const [requests, setRequests] = useState<StudentRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [requestType, setRequestType] = useState<'STREAM_TRANSFER' | 'SUBJECT_CHANGE'>(
    'STREAM_TRANSFER'
  );
  const [targetClassId, setTargetClassId] = useState(targetClasses[0]?.id ?? '');
  const [subjectAction, setSubjectAction] = useState<'ADD' | 'DROP'>('ADD');
  const [courseId, setCourseId] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const isSubjectChangeEligible =
    studentLevel !== null && ELIGIBLE_SUBJECT_LEVELS.has(studentLevel);

  const filteredElectives = useMemo(
    () =>
      electiveCourses.filter((c) =>
        subjectAction === 'ADD' ? !c.isEnrolled : c.isEnrolled
      ),
    [electiveCourses, subjectAction]
  );

  useEffect(() => {
    if (filteredElectives.length > 0) {
      if (!filteredElectives.some((c) => c.id === courseId)) {
        setCourseId(filteredElectives[0].id);
      }
    } else {
      setCourseId('');
    }
  }, [subjectAction, filteredElectives, courseId]);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch('/api/student/requests', { cache: 'no-store' });
      const json = await readApiJson<{
        requests?: StudentRequestRow[];
        error?: string;
      }>(response);
      if (!response.ok) {
        setLoadError(json.error ?? 'Failed to load your requests.');
        return;
      }
      setRequests(Array.isArray(json.requests) ? json.requests : []);
    } catch {
      setLoadError('Unable to reach the server while loading your requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormFeedback(null);

    if (!reason.trim()) {
      setFormFeedback({
        type: 'error',
        message: 'Please provide a reason for your request.',
      });
      return;
    }

    let payload: Record<string, string>;
    if (requestType === 'STREAM_TRANSFER') {
      if (!targetClassId) {
        setFormFeedback({
          type: 'error',
          message: 'Please select a target class stream.',
        });
        return;
      }
      payload = {
        type: 'STREAM_TRANSFER',
        targetClassId,
        reason: reason.trim(),
      };
    } else {
      if (!courseId) {
        setFormFeedback({
          type: 'error',
          message: 'Please select an elective subject for your combination change.',
        });
        return;
      }
      payload = {
        type: 'SUBJECT_CHANGE',
        courseId,
        subjectAction,
        reason: reason.trim(),
      };
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/student/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const json = await readApiJson<{
        request?: StudentRequestRow;
        error?: string;
      }>(response);

      if (!response.ok) {
        setFormFeedback({
          type: 'error',
          message: json.error ?? 'Failed to submit request.',
        });
        return;
      }

      setReason('');
      setFormFeedback({
        type: 'success',
        message:
          requestType === 'STREAM_TRANSFER'
            ? 'Stream Transfer request submitted for administration review.'
            : 'Subject Combination Change request submitted for administration review.',
      });
      await loadRequests();
    } catch {
      setFormFeedback({
        type: 'error',
        message: 'Network error while submitting your request.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Stream Transfer &amp; Subject Combination Requests
            </h1>
            {activeTermName ? (
              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                {activeTermName}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Current placement:{' '}
            <strong className="text-slate-900">
              {currentClassName ?? 'Not placed'}
            </strong>
            {studentLevel ? ` (${formatGradeLevelLabel(studentLevel)})` : ''} · Submit Stream Transfer or Form 3–6 Subject Combination Change requests for School Head approval.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadRequests()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Request Submission Form */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
          <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setRequestType('STREAM_TRANSFER');
                setFormFeedback(null);
              }}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 transition ${
                requestType === 'STREAM_TRANSFER'
                  ? 'bg-white text-indigo-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Stream Transfer
            </button>
            <button
              type="button"
              onClick={() => {
                setRequestType('SUBJECT_CHANGE');
                setFormFeedback(null);
              }}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 transition ${
                requestType === 'SUBJECT_CHANGE'
                  ? 'bg-white text-indigo-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookPlus className="h-3.5 w-3.5" />
              Subject Combination Change
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {requestType === 'STREAM_TRANSFER' ? (
              <div>
                <label
                  htmlFor="targetClassId"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Target Class Stream (Same Level)
                </label>
                {targetClasses.length === 0 ? (
                  <p className="mt-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                    No alternative class streams are currently available at your grade level for the active term.
                  </p>
                ) : (
                  <select
                    id="targetClassId"
                    value={targetClassId}
                    onChange={(event) => setTargetClassId(event.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                  >
                    {targetClasses.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} ({cls.activePlacedCount}/{cls.capacity} placed)
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ) : !isSubjectChangeEligible ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
                Subject Combination Change requests are only available for Form 3 to Form 6 (O-Level &amp; A-Level) scholars.
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Combination Action
                  </label>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSubjectAction('ADD')}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                        subjectAction === 'ADD'
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Add Elective Subject
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubjectAction('DROP')}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                        subjectAction === 'DROP'
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Drop Elective Subject
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="subjectCourseId"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Elective Class Subject (Non-Compulsory)
                  </label>
                  {filteredElectives.length === 0 ? (
                    <p className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                      {subjectAction === 'ADD'
                        ? 'No additional elective subjects at your level are available to add.'
                        : 'You are not currently enrolled in any elective subjects eligible to drop.'}
                    </p>
                  ) : (
                    <select
                      id="subjectCourseId"
                      value={courseId}
                      onChange={(event) => setCourseId(event.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                    >
                      {filteredElectives.map((course) => (
                        <option key={course.id} value={course.id}>
                          {course.code} — {course.title} ({course.department})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </>
            )}

            <div>
              <label
                htmlFor="studentRequestReason"
                className="block text-xs font-semibold text-slate-700"
              >
                Reason
              </label>
              <textarea
                id="studentRequestReason"
                rows={4}
                required
                maxLength={1000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={
                  requestType === 'STREAM_TRANSFER'
                    ? 'Explain why you are requesting a transfer to this class stream...'
                    : 'Explain how this elective aligns with your O-Level or A-Level subject combination...'
                }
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
              disabled={
                submitting ||
                (requestType === 'STREAM_TRANSFER' && targetClasses.length === 0) ||
                (requestType === 'SUBJECT_CHANGE' &&
                  (!isSubjectChangeEligible || filteredElectives.length === 0))
              }
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting
                ? 'Submitting...'
                : requestType === 'STREAM_TRANSFER'
                  ? 'Submit Stream Transfer Request'
                  : 'Submit Subject Combination Change'}
            </button>
          </form>
        </section>

        {/* Submitted Requests History */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">My Request Status</h2>
              <p className="text-xs text-slate-500">
                Track pending approvals and administrator decisions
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
                No requests submitted yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Submitted Stream Transfer and Subject Combination Change requests appear here.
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
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                        {req.type === 'STREAM_TRANSFER'
                          ? 'Stream Transfer'
                          : 'Subject Combination Change'}
                      </span>
                      {req.targetClass ? (
                        <span className="rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                          Target: {req.targetClass.name}
                        </span>
                      ) : null}
                      {req.course ? (
                        <span className="rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                          {req.subjectAction}: {req.course.code} — {req.course.subjectName}
                        </span>
                      ) : null}
                    </div>

                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <Clock className="h-3 w-3" />
                      {formatDateTime(req.createdAt)}
                    </span>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-slate-700">{req.reason}</p>

                  {req.decisionNote || req.reviewedBy ? (
                    <div className="mt-3 rounded-lg border border-slate-200/80 bg-white p-2.5 text-xs">
                      {req.decisionNote ? (
                        <p className="text-slate-700">
                          <strong>Decision Note:</strong> {req.decisionNote}
                        </p>
                      ) : null}
                      {req.reviewedBy && req.reviewedAt ? (
                        <p className="mt-0.5 text-[11px] text-slate-500">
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
