'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Filter, RefreshCw, RotateCcw, ScrollText } from 'lucide-react';

interface AuditActor {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface AuditLogRow {
  id: string;
  actorId: string;
  actor: AuditActor | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

interface SimpleUserOption {
  id: string;
  name: string;
  email: string;
  role: string;
}

const KNOWN_ACTIONS = [
  'USER_LOGIN',
  'USER_CREATED',
  'USER_UPDATED',
  'USERS_BULK_IMPORTED',
  'TERM_CREATED',
  'TERM_ACTIVATED',
  'TERM_ROLLOVER',
  'CLASS_CREATED',
  'CLASS_UPDATED',
  'CLASS_PLACEMENTS_UPDATED',
  'COURSE_CREATED',
  'COURSE_UPDATED',
  'ENROLLMENT_ADDED',
  'ENROLLMENT_DROPPED',
  'ROOM_CREATED',
  'ROOM_UPDATED',
  'SCHEDULE_SLOT_CREATED',
  'SCHEDULE_SLOT_DELETED',
  'ANNOUNCEMENT_CREATED',
  'ANNOUNCEMENT_UPDATED',
  'ANNOUNCEMENT_DELETED',
  'AI_ANNOUNCEMENT_DRAFTED',
  'APPROVAL_REQUEST_SUBMITTED',
  'APPROVAL_REQUEST_DECIDED',
  'REPORT_REMARK_UPDATED',
  'DATA_EXPORTED',
  'FEE_TEMPLATE_CREATED',
  'INVOICES_GENERATED',
  'INVOICE_CREATED',
  'INVOICE_PAYMENT_RECORDED',
  'AI_INSIGHT_GENERATED',
  'AI_ADMIN_CHAT',
  'AI_ADMIN_CHAT_CLEARED',
  'AI_COACH_CHAT',
  'AI_COACH_CHAT_CLEARED',
  'AI_PRACTICE_QUIZ',
  'PRACTICE_QUIZ_COMPLETED',
  'ASSIGNMENT_CREATED',
  'ASSIGNMENT_UPDATED',
  'ASSIGNMENT_DELETED',
  'MARKSHEET_BATCH_GRADED',
  'SUBMISSION_SUBMITTED',
  'SUBMISSION_GRADED',
  'ATTENDANCE_RECORDED',
  'HOMEROOM_ATTENDANCE_RECORDED',
  'CONDUCT_NOTE_CREATED',
  'CONDUCT_NOTE_DELETED',
  'AI_TEACHER_REMARK_DRAFTED',
  'AI_TEACHER_CHAT',
  'AI_TEACHER_CHAT_CLEARED',
];

const KNOWN_ENTITY_TYPES = [
  'User',
  'Term',
  'SchoolClass',
  'Course',
  'Enrollment',
  'Room',
  'ScheduleSlot',
  'Announcement',
  'ApprovalRequest',
  'TermReportRemark',
  'FeeTemplate',
  'StudentInvoice',
  'InvoicePayment',
  'AIInsight',
  'AdminChatMessage',
  'TeacherChatMessage',
  'StudyCoachMessage',
  'Assignment',
  'Submission',
  'HomeroomAttendanceRecord',
  'StudentConductNote',
];

const PAGE_LIMIT = 25;

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [users, setUsers] = useState<SimpleUserOption[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [entityTypeFilter, setEntityTypeFilter] = useState('');
  const [actorIdFilter, setActorIdFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/admin/users', { cache: 'no-store' });
        const json = (await res.json().catch(() => ({}))) as { users?: SimpleUserOption[] };
        if (res.ok && json.users) {
          setUsers(json.users);
        }
      } catch {
        // Actor dropdown is an optional enhancement; ignore transient fetch failure
      }
    })();
  }, []);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('limit', String(PAGE_LIMIT));
      params.set('offset', String(offset));
      if (actionFilter) params.set('action', actionFilter);
      if (entityTypeFilter) params.set('entityType', entityTypeFilter);
      if (actorIdFilter) params.set('actorId', actorIdFilter);

      const response = await fetch(`/api/admin/audit-logs?${params.toString()}`, {
        cache: 'no-store',
      });
      const json = (await response.json().catch(() => ({}))) as {
        logs?: AuditLogRow[];
        total?: number;
        error?: string;
      };

      if (!response.ok) {
        setError(json.error ?? 'Failed to load audit logs.');
        return;
      }

      setLogs(json.logs ?? []);
      setTotal(json.total ?? 0);
    } catch {
      setError('Network error while loading audit logs.');
    } finally {
      setLoading(false);
    }
  }, [offset, actionFilter, entityTypeFilter, actorIdFilter]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  function resetFilters() {
    setActionFilter('');
    setEntityTypeFilter('');
    setActorIdFilter('');
    setOffset(0);
  }

  const startItem = total === 0 ? 0 : offset + 1;
  const endItem = Math.min(offset + logs.length, total);
  const hasPrev = offset > 0;
  const hasNext = offset + PAGE_LIMIT < total;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <ScrollText className="h-5 w-5 text-indigo-600" />
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              System Audit Logs
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Immutable trail of authentication, administrative, academic, and AI generation events.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchLogs()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
          <Filter className="h-3.5 w-3.5" />
          Filter Events
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setOffset(0);
            }}
            aria-label="Filter by action"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">All Actions</option>
            {KNOWN_ACTIONS.map((action) => (
              <option key={action} value={action}>
                {action}
              </option>
            ))}
          </select>

          <select
            value={entityTypeFilter}
            onChange={(e) => {
              setEntityTypeFilter(e.target.value);
              setOffset(0);
            }}
            aria-label="Filter by entity type"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">All Entity Types</option>
            {KNOWN_ENTITY_TYPES.map((entity) => (
              <option key={entity} value={entity}>
                {entity}
              </option>
            ))}
          </select>

          <select
            value={actorIdFilter}
            onChange={(e) => {
              setActorIdFilter(e.target.value);
              setOffset(0);
            }}
            aria-label="Filter by actor"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">All Actors</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.role})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Filters
          </button>
        </div>
      </div>

      {/* Error */}
      {error ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {error}
        </div>
      ) : null}

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No audit log entries match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Timestamp</th>
                  <th className="px-5 py-3">Actor</th>
                  <th className="px-5 py-3">Action</th>
                  <th className="px-5 py-3">Target Entity</th>
                  <th className="px-5 py-3">Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="align-top hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 whitespace-nowrap text-xs text-slate-600">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="px-5 py-3.5">
                      {log.actor ? (
                        <div>
                          <p className="text-xs font-semibold text-slate-900">{log.actor.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {log.actor.email} · {log.actor.role}
                          </p>
                        </div>
                      ) : (
                        <span className="font-mono text-xs text-slate-500">{log.actorId}</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="text-xs font-semibold text-slate-800">{log.entityType}</p>
                      <p className="max-w-[180px] truncate font-mono text-[11px] text-slate-500">
                        {log.entityId}
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <pre className="max-w-md overflow-x-auto rounded-lg bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-700">
                        {JSON.stringify(log.metadata)}
                      </pre>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/60 px-5 py-3 text-xs text-slate-600">
          <span>
            Showing {startItem}–{endItem} of {total} events
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!hasPrev || loading}
              onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_LIMIT))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Previous
            </button>
            <button
              type="button"
              disabled={!hasNext || loading}
              onClick={() => setOffset((prev) => prev + PAGE_LIMIT)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
