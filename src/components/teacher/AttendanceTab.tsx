'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCheck,
  CheckCircle2,
  Lock,
  Save,
} from 'lucide-react';
import type { CourseStudentMetric } from '@/lib/analytics/studentMetrics';
import {
  ATTENDANCE_STATUS_OPTIONS,
  buildAttendanceBatchPayload,
  getTodayLocalDateString,
  toAttendancePutBody,
  type AttendanceDraftEntry,
  type AttendanceStatus,
} from './attendanceHelpers';
import { formatPct, type TeacherAttendanceRecord } from './types';

export interface AttendanceTabProps {
  courseId: string;
  isReadOnly: boolean;
  roster: CourseStudentMetric[];
  attendance: {
    dates: string[];
    records: TeacherAttendanceRecord[];
  };
  onRefresh: () => Promise<void>;
}

const STATUS_BUTTON_ACTIVE: Record<AttendanceStatus, string> = {
  PRESENT: 'border-emerald-500 bg-emerald-50 text-emerald-800 font-semibold',
  LATE: 'border-amber-500 bg-amber-50 text-amber-800 font-semibold',
  ABSENT: 'border-rose-500 bg-rose-50 text-rose-800 font-semibold',
  EXCUSED: 'border-sky-500 bg-sky-50 text-sky-800 font-semibold',
};

export function AttendanceTab({
  courseId,
  isReadOnly,
  roster,
  attendance,
  onRefresh,
}: AttendanceTabProps) {
  const [selectedDate, setSelectedDate] = useState<string>(getTodayLocalDateString);
  const [entries, setEntries] = useState<Record<string, AttendanceDraftEntry>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const recordsForSelectedDate = useMemo(() => {
    const map = new Map<string, TeacherAttendanceRecord>();
    for (const record of attendance.records) {
      if (record.date === selectedDate) {
        map.set(record.studentId, record);
      }
    }
    return map;
  }, [attendance.records, selectedDate]);

  const hasSavedRecordsForDate = recordsForSelectedDate.size > 0;

  // Synchronize draft entries whenever selected date, roster, or saved records change
  useEffect(() => {
    const next: Record<string, AttendanceDraftEntry> = {};
    for (const student of roster) {
      const existing = recordsForSelectedDate.get(student.studentId);
      next[student.studentId] = {
        status: existing?.status ?? 'PRESENT',
        note: existing?.note ?? '',
      };
    }
    setEntries(next);
    setSaveError(null);
  }, [roster, recordsForSelectedDate]);

  function handleStatusChange(studentId: string, status: AttendanceStatus) {
    if (isReadOnly) return;
    setSaveSuccess(null);
    setEntries((prev) => ({
      ...prev,
      [studentId]: {
        status,
        note: prev[studentId]?.note ?? '',
      },
    }));
  }

  function handleNoteChange(studentId: string, note: string) {
    if (isReadOnly) return;
    setSaveSuccess(null);
    setEntries((prev) => ({
      ...prev,
      [studentId]: {
        status: prev[studentId]?.status ?? 'PRESENT',
        note,
      },
    }));
  }

  function handleMarkAllPresent() {
    if (isReadOnly) return;
    setSaveSuccess(null);
    setEntries((prev) => {
      const next: Record<string, AttendanceDraftEntry> = {};
      for (const student of roster) {
        next[student.studentId] = {
          status: 'PRESENT',
          note: prev[student.studentId]?.note ?? '',
        };
      }
      return next;
    });
  }

  async function handleSaveAttendance() {
    if (isReadOnly || roster.length === 0) return;

    setSaveError(null);
    setSaveSuccess(null);

    let payload;
    try {
      payload = buildAttendanceBatchPayload(selectedDate, entries);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Invalid attendance date.');
      return;
    }

    if (payload.records.length === 0) {
      setSaveError('No active students on the roster to record attendance for.');
      return;
    }

    setSaving(true);
    try {
      const response = await fetch(`/api/teacher/courses/${courseId}/attendance`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toAttendancePutBody(payload)),
      });

      const json = (await response.json().catch(() => ({}))) as {
        date?: string;
        records?: TeacherAttendanceRecord[];
        error?: string;
      };

      if (!response.ok) {
        setSaveError(json.error ?? 'Failed to save attendance.');
        return;
      }

      setSaveSuccess(
        `Saved attendance for ${json.records?.length ?? payload.records.length} students on ${
          json.date ?? payload.date
        }.`
      );
      await onRefresh();
    } catch {
      setSaveError('Network error while saving attendance.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Date Selector & Batch Actions */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <label
                htmlFor="attendance-date-input"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                <CalendarDays className="h-3.5 w-3.5 text-indigo-600" />
                Session Date
              </label>
              <input
                id="attendance-date-input"
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  setSaveSuccess(null);
                }}
                className="mt-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              />
            </div>

            <div className="pb-1">
              {hasSavedRecordsForDate ? (
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                  Saved session ({recordsForSelectedDate.size} records)
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-200">
                  New session (unsaved)
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isReadOnly ? (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                <Lock className="h-3.5 w-3.5" />
                Past term · Attendance is read-only
              </span>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleMarkAllPresent}
                  disabled={roster.length === 0 || saving}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
                >
                  <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                  Mark All Present
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveAttendance()}
                  disabled={roster.length === 0 || saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Saving...' : 'Save Attendance'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Recorded Dates Quick Switcher */}
        {attendance.dates.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
            <span className="mr-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
              Recorded Sessions:
            </span>
            {attendance.dates.slice(0, 12).map((dateStr) => {
              const active = dateStr === selectedDate;
              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => {
                    setSelectedDate(dateStr);
                    setSaveSuccess(null);
                  }}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[11px] transition ${
                    active
                      ? 'bg-indigo-600 font-semibold text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {dateStr}
                </button>
              );
            })}
          </div>
        ) : null}

        {saveError ? (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            {saveError}
          </div>
        ) : null}

        {saveSuccess ? (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {saveSuccess}
          </div>
        ) : null}
      </section>

      {/* Roster Attendance Grid */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {roster.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No active students are enrolled in this course yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3">Status ({selectedDate})</th>
                  <th className="px-5 py-3">Optional Note</th>
                  <th className="px-5 py-3 text-right">Live Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {roster.map((student) => {
                  const draft = entries[student.studentId] ?? {
                    status: 'PRESENT' as AttendanceStatus,
                    note: '',
                  };
                  const lowAtt =
                    student.attendanceRate !== null && student.attendanceRate < 80;

                  return (
                    <tr key={student.studentId} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{student.studentName}</p>
                        <p className="text-xs text-slate-500">{student.studentEmail}</p>
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap gap-1.5">
                          {ATTENDANCE_STATUS_OPTIONS.map((option) => {
                            const selected = draft.status === option.value;
                            return (
                              <button
                                key={option.value}
                                type="button"
                                disabled={isReadOnly}
                                onClick={() =>
                                  handleStatusChange(student.studentId, option.value)
                                }
                                className={`rounded-lg border px-2.5 py-1 text-xs transition disabled:cursor-not-allowed disabled:opacity-70 ${
                                  selected
                                    ? STATUS_BUTTON_ACTIVE[option.value]
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {option.label}
                              </button>
                            );
                          })}
                        </div>
                      </td>

                      <td className="px-5 py-3.5">
                        <input
                          type="text"
                          maxLength={500}
                          disabled={isReadOnly}
                          value={draft.note}
                          onChange={(e) =>
                            handleNoteChange(student.studentId, e.target.value)
                          }
                          placeholder="Optional note..."
                          className="w-full min-w-[12rem] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        <p
                          className={`text-sm font-bold ${
                            lowAtt ? 'text-rose-700' : 'text-slate-900'
                          }`}
                        >
                          {formatPct(student.attendanceRate)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {student.attendanceCounts.present}P · {student.attendanceCounts.late}L ·{' '}
                          {student.attendanceCounts.absent}A · {student.attendanceCounts.excused}E
                        </p>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
