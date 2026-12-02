'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { formatDateTime } from '@/lib/admin/formatters';
import { formatGradeLevelLabel } from '@/lib/analytics/zimsecGrading';

type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
type ApprovalType = 'STREAM_TRANSFER' | 'SUBJECT_CHANGE' | 'TEACHER_LEAVE';

interface TeacherOption {
  id: string;
  name: string;
  email: string;
}

interface ApprovalRequestRow {
  id: string;
  type: ApprovalType;
  status: ApprovalStatus;
  requesterId: string;
  courseId: string | null;
  subjectAction: string | null;
  targetClassId: string | null;
  leaveStartDate: string | null;
  leaveEndDate: string | null;
  substituteTeacherId: string | null;
  reason: string;
  decisionNote: string | null;
  reviewedById: string | null;
  reviewedAt: string | null;
  createdAt: string;
  requester: {
    id: string;
    name: string;
    email: string;
    role: string;
    isActive: boolean;
    studentProfile: {
      studentNumber: string;
      gradeLevel: string;
      academicStatus: string;
    } | null;
  };
  course: {
    id: string;
    code: string;
    title: string;
    subjectName: string;
    department: string;
    isCompulsory: boolean;
    term: { id: string; name: string; isActive: boolean };
    schoolClass: { id: string; name: string; level: string } | null;
    teacher: { id: string; name: string; email: string };
  } | null;
  targetClass: {
    id: string;
    name: string;
    level: string;
    division: string;
    stream: string;
    capacity: number;
    term: { id: string; name: string; isActive: boolean };
    _count: { placements: number };
  } | null;
  substituteTeacher: {
    id: string;
    name: string;
    email: string;
    isActive: boolean;
  } | null;
  reviewedBy: {
    id: string;
    name: string;
    email: string;
  } | null;
}

const TYPE_BADGE: Record<ApprovalType, { label: string; className: string }> = {
  STREAM_TRANSFER: {
    label: 'Stream Transfer',
    className: 'bg-sky-50 text-sky-700 ring-sky-200',
  },
  SUBJECT_CHANGE: {
    label: 'Subject Change',
    className: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  },
  TEACHER_LEAVE: {
    label: 'Teacher Leave & Relief',
    className: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
};

const STATUS_BADGE: Record<ApprovalStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-800 ring-amber-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  REJECTED: 'bg-rose-50 text-rose-700 ring-rose-200',
};

export default function AdminApprovalsPage() {
  const [requests, setRequests] = useState<ApprovalRequestRow[]>([]);
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | ApprovalStatus>('PENDING');
  const [typeFilter, setTypeFilter] = useState<'ALL' | ApprovalType>('ALL');
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    code?: string;
    message: string;
  } | null>(null);

  // Decision modal
  const [reviewing, setReviewing] = useState<ApprovalRequestRow | null>(null);
  const [decisionStatus, setDecisionStatus] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [decisionNote, setDecisionNote] = useState('');
  const [substituteTeacherId, setSubstituteTeacherId] = useState('');
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState<{ code?: string; message: string } | null>(
    null
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (typeFilter !== 'ALL') params.set('type', typeFilter);
      const qs = params.toString();

      const [reqRes, teachersRes] = await Promise.all([
        fetch(`/api/admin/approvals${qs ? `?${qs}` : ''}`, { cache: 'no-store' }),
        fetch('/api/admin/users?role=TEACHER&isActive=true', { cache: 'no-store' }),
      ]);
      const [reqJson, teachersJson] = (await Promise.all([
        reqRes.json().catch(() => ({})),
        teachersRes.json().catch(() => ({})),
      ])) as [
        { requests?: ApprovalRequestRow[]; error?: string },
        { users?: TeacherOption[] },
      ];

      if (!reqRes.ok) {
        setBanner({ type: 'error', message: reqJson.error ?? 'Failed to load approvals queue.' });
        return;
      }

      setRequests(reqJson.requests ?? []);
      setTeachers(teachersJson.users ?? []);
    } catch {
      setBanner({ type: 'error', message: 'Network error while loading approval requests.' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function openReviewModal(request: ApprovalRequestRow, initialDecision: 'APPROVED' | 'REJECTED') {
    setReviewing(request);
    setDecisionStatus(initialDecision);
    setDecisionNote(request.decisionNote ?? '');
    setSubstituteTeacherId(request.substituteTeacherId ?? '');
    setDecisionError(null);
  }

  async function handleSubmitDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reviewing) return;
    setDecisionError(null);
    setDeciding(true);

    try {
      const payload: Record<string, unknown> = {
        status: decisionStatus,
        decisionNote: decisionNote.trim() || null,
      };
      if (reviewing.type === 'TEACHER_LEAVE' && decisionStatus === 'APPROVED') {
        payload.substituteTeacherId = substituteTeacherId || null;
      }

      const response = await fetch(`/api/admin/approvals/${reviewing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await response.json().catch(() => ({}))) as {
        request?: ApprovalRequestRow;
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        setDecisionError({
          code: json.code,
          message: json.error ?? 'Failed to record approval decision.',
        });
        return;
      }

      setReviewing(null);
      setBanner({
        type: 'success',
        message: `Request from ${reviewing.requester.name} marked ${decisionStatus}.`,
      });
      await loadAll();
    } catch {
      setDecisionError({ message: 'Network error while saving approval decision.' });
    } finally {
      setDeciding(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-indigo-600" />
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Approvals Queue
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Review and execute scholar stream transfers, elective subject changes, and teacher
            leave with timetable-checked relief assignments.
          </p>
        </div>
      </div>

      {/* Banner */}
      {banner ? (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            banner.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'error' ? (
              <AlertTriangle className="h-4 w-4 text-rose-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            )}
            <span className="font-medium">{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss message"
            className="rounded-md p-1 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {/* Filters */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-1.5">
          {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                statusFilter === status
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {status === 'ALL' ? 'All Requests' : status}
            </button>
          ))}
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'ALL' | ApprovalType)}
          aria-label="Filter by request type"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="ALL">All Request Types</option>
          <option value="STREAM_TRANSFER">Stream Transfers</option>
          <option value="SUBJECT_CHANGE">Subject Changes</option>
          <option value="TEACHER_LEAVE">Teacher Leave</option>
        </select>
      </div>

      {/* Queue Cards */}
      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="h-32 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
      ) : requests.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <Clock className="mx-auto h-7 w-7 text-slate-400" />
          <p className="mt-2 text-sm font-semibold text-slate-800">
            No {statusFilter === 'ALL' ? '' : statusFilter.toLowerCase()} approval requests
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Switch status or type filters above to inspect historical decisions.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((req) => {
            const typeMeta = TYPE_BADGE[req.type];
            return (
              <div
                key={req.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${typeMeta.className}`}
                      >
                        {typeMeta.label}
                      </span>
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${STATUS_BADGE[req.status]}`}
                      >
                        {req.status}
                      </span>
                      <span className="text-xs text-slate-500">
                        Submitted {formatDateTime(req.createdAt)}
                      </span>
                    </div>

                    <div>
                      <p className="text-base font-bold text-slate-900">
                        {req.requester.name}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          ({req.requester.email}
                          {req.requester.studentProfile
                            ? ` · ${req.requester.studentProfile.studentNumber} · ${formatGradeLevelLabel(req.requester.studentProfile.gradeLevel)}`
                            : ''}
                          )
                        </span>
                      </p>

                      {req.type === 'STREAM_TRANSFER' && req.targetClass ? (
                        <p className="mt-1 text-xs font-medium text-slate-700">
                          Target Stream:{' '}
                          <span className="font-semibold text-indigo-700">
                            {req.targetClass.name}
                          </span>{' '}
                          ({formatGradeLevelLabel(req.targetClass.level)} ·{' '}
                          {req.targetClass._count.placements}/{req.targetClass.capacity} seats filled)
                        </p>
                      ) : null}

                      {req.type === 'SUBJECT_CHANGE' && req.course ? (
                        <p className="mt-1 text-xs font-medium text-slate-700">
                          Action:{' '}
                          <span className="font-semibold text-indigo-700">
                            {req.subjectAction} {req.course.code} — {req.course.title}
                          </span>{' '}
                          ({req.course.term.name})
                        </p>
                      ) : null}

                      {req.type === 'TEACHER_LEAVE' ? (
                        <p className="mt-1 text-xs font-medium text-slate-700">
                          Leave Dates:{' '}
                          <span className="font-semibold text-slate-900">
                            {req.leaveStartDate ?? '—'} to {req.leaveEndDate ?? '—'}
                          </span>
                          {req.course ? ` · Subject: ${req.course.code}` : ' · All assigned classes'}
                          {req.substituteTeacher
                            ? ` · Relief Teacher: ${req.substituteTeacher.name}`
                            : ''}
                        </p>
                      ) : null}
                    </div>

                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-700">
                      <span className="font-semibold text-slate-900">Reason: </span>
                      {req.reason}
                    </div>

                    {req.status !== 'PENDING' ? (
                      <p className="text-xs text-slate-500">
                        Decided by {req.reviewedBy?.name ?? 'Admin'} on{' '}
                        {req.reviewedAt ? formatDateTime(req.reviewedAt) : '—'}
                        {req.decisionNote ? ` · Note: "${req.decisionNote}"` : ''}
                      </p>
                    ) : null}
                  </div>

                  {req.status === 'PENDING' ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openReviewModal(req, 'APPROVED')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
                      >
                        <ThumbsUp className="h-3.5 w-3.5" />
                        Review &amp; Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => openReviewModal(req, 'REJECTED')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <ThumbsDown className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Decision Modal */}
      {reviewing ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {decisionStatus === 'APPROVED' ? 'Approve Request' : 'Reject Request'}
              </h2>
              <button
                type="button"
                onClick={() => setReviewing(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {TYPE_BADGE[reviewing.type].label} · {reviewing.requester.name}
            </p>

            <form onSubmit={handleSubmitDecision} className="mt-4 space-y-4">
              {decisionError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {decisionError.code ? `[${decisionError.code}] ` : ''}
                  {decisionError.message}
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-semibold text-slate-700">Decision</label>
                <select
                  value={decisionStatus}
                  onChange={(e) => setDecisionStatus(e.target.value as 'APPROVED' | 'REJECTED')}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  <option value="APPROVED">APPROVE (Execute operational change)</option>
                  <option value="REJECTED">REJECT</option>
                </select>
              </div>

              {reviewing.type === 'TEACHER_LEAVE' && decisionStatus === 'APPROVED' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Relief Teacher (Optional — checked for timetable conflicts)
                  </label>
                  <select
                    value={substituteTeacherId}
                    onChange={(e) => setSubstituteTeacherId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">No relief teacher assigned</option>
                    {teachers
                      .filter((t) => t.id !== reviewing.requesterId)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.email})
                        </option>
                      ))}
                  </select>
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Decision Note (Optional)
                </label>
                <textarea
                  rows={3}
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="Record administrative note or reason for decision..."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReviewing(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deciding}
                  className={`rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
                    decisionStatus === 'APPROVED'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {deciding
                    ? 'Saving...'
                    : decisionStatus === 'APPROVED'
                      ? 'Confirm Approval'
                      : 'Confirm Rejection'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
