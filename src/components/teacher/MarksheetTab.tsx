'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Lock,
  Printer,
  Save,
  Table2,
} from 'lucide-react';
import type { CourseStudentMetric } from '@/lib/analytics/studentMetrics';
import {
  computeZimsecGrade,
  resolveZimsecLevel,
} from '@/lib/analytics/zimsecGrading';
import {
  ASSIGNMENT_CATEGORY_LABELS,
  type AssignmentCategory,
} from '@/lib/teacher/assignments';
import type { TeacherAssignmentItem } from './types';

export interface MarksheetTabProps {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  schoolClassLevel?: string | null;
  isReadOnly: boolean;
  assignments: TeacherAssignmentItem[];
  roster: CourseStudentMetric[];
  onRefresh: () => Promise<void>;
}

function getCategoryLabel(cat?: string): string {
  if (cat && cat in ASSIGNMENT_CATEGORY_LABELS) {
    return ASSIGNMENT_CATEGORY_LABELS[cat as AssignmentCategory];
  }
  return 'Homework';
}

export function MarksheetTab({
  courseId,
  courseCode,
  courseTitle,
  schoolClassLevel,
  isReadOnly,
  assignments,
  roster,
  onRefresh,
}: MarksheetTabProps) {
  const [cellValues, setCellValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const savedValues = useMemo(() => {
    const map: Record<string, string> = {};
    for (const assignment of assignments) {
      for (const sub of assignment.submissions) {
        if (sub.score !== null && sub.score !== undefined) {
          map[`${assignment.id}:${sub.studentId}`] = String(sub.score);
        }
      }
    }
    return map;
  }, [assignments]);

  useEffect(() => {
    setCellValues(savedValues);
  }, [savedValues]);

  const assignmentById = useMemo(
    () => new Map(assignments.map((a) => [a.id, a])),
    [assignments]
  );

  const dirtyEntries = useMemo(() => {
    const entries: Array<{ assignmentId: string; studentId: string; score: number }> = [];
    for (const [key, rawVal] of Object.entries(cellValues)) {
      const trimmed = rawVal.trim();
      const prev = savedValues[key] ?? '';
      if (trimmed === '' || trimmed === prev) continue;
      const numeric = Number(trimmed);
      if (!Number.isFinite(numeric)) continue;
      const [assignmentId, studentId] = key.split(':');
      if (assignmentId && studentId) {
        entries.push({ assignmentId, studentId, score: numeric });
      }
    }
    return entries;
  }, [cellValues, savedValues]);

  const zimsecLevel = useMemo(
    () => resolveZimsecLevel(schoolClassLevel),
    [schoolClassLevel]
  );

  async function handleSaveAll() {
    if (isReadOnly || saving || dirtyEntries.length === 0) return;

    setError(null);
    setSuccess(null);

    for (const entry of dirtyEntries) {
      const assignment = assignmentById.get(entry.assignmentId);
      if (!assignment) continue;
      if (!Number.isFinite(entry.score) || entry.score < 0 || entry.score > assignment.maxScore) {
        setError(
          `Invalid score ${entry.score} for "${assignment.title}" (allowed 0–${assignment.maxScore}).`
        );
        return;
      }
    }

    setSaving(true);
    try {
      const response = await fetch(`/api/teacher/courses/${courseId}/marksheet`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: dirtyEntries }),
      });

      const json = (await response.json().catch(() => ({}))) as {
        updatedCount?: number;
        error?: string;
      };

      if (!response.ok) {
        setError(json.error ?? 'Failed to save marksheet updates.');
        return;
      }

      setSuccess(`Saved ${json.updatedCount ?? dirtyEntries.length} mark entries.`);
      await onRefresh();
    } catch {
      setError('Network error while saving marksheet.');
    } finally {
      setSaving(false);
    }
  }

  if (assignments.length === 0 || roster.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <Table2 className="mx-auto h-9 w-9 text-slate-300" />
        <p className="mt-2 text-sm font-semibold text-slate-800">
          {assignments.length === 0
            ? 'No assessments created yet'
            : 'No active pupils enrolled'}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {assignments.length === 0
            ? 'Create at least one assessment in Assignments & Grading to open the class marksheet grid.'
            : 'Wait until scholars are enrolled in this class subject.'}
        </p>
      </div>
    );
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Class Marksheet Grid — {courseCode}
          </h2>
          <p className="text-xs text-slate-500">
            Tab across cells to enter raw scores, then save all modified marks at once. Live
            ZIMSEC grades reflect saved marks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <a
            href={`/api/teacher/courses/${courseId}/marksheet`}
            download
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </a>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>

          {isReadOnly ? (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
              <Lock className="h-3.5 w-3.5" />
              Read-Only Term
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={saving || dirtyEntries.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-500"
            >
              <Save className="h-3.5 w-3.5" />
              {saving
                ? 'Saving...'
                : dirtyEntries.length > 0
                  ? `Save All Marks (${dirtyEntries.length})`
                  : 'All Saved'}
            </button>
          )}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      ) : null}

      {success ? (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      ) : null}

      <div className="hidden text-xs text-slate-600 print:block">
        <p className="font-semibold">
          {courseCode} — {courseTitle}
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 bg-slate-50 px-3.5 py-2.5 text-left font-semibold text-slate-700"
              >
                Pupil
              </th>
              {assignments.map((assignment) => (
                <th
                  key={assignment.id}
                  scope="col"
                  className="min-w-[115px] px-3 py-2.5 text-center font-semibold text-slate-700"
                >
                  <div className="truncate max-w-[130px] mx-auto" title={assignment.title}>
                    {assignment.title}
                  </div>
                  <div className="mt-0.5 text-[10px] font-medium text-slate-500">
                    {getCategoryLabel(assignment.category)} · /{assignment.maxScore}
                  </div>
                </th>
              ))}
              <th
                scope="col"
                className="px-3 py-2.5 text-right font-semibold text-slate-700"
              >
                Average
              </th>
              <th
                scope="col"
                className="px-3.5 py-2.5 text-center font-semibold text-slate-700"
              >
                ZIMSEC
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {roster.map((pupil) => {
              const zimsec = computeZimsecGrade(zimsecLevel, pupil.effectiveAverage);
              return (
                <tr key={pupil.studentId} className="hover:bg-slate-50/70">
                  <td className="sticky left-0 z-10 bg-white px-3.5 py-2 font-medium text-slate-900">
                    <p className="truncate max-w-[170px]">{pupil.studentName}</p>
                    <p className="truncate max-w-[170px] text-[10px] text-slate-500">
                      {pupil.studentEmail}
                    </p>
                  </td>
                  {assignments.map((assignment) => {
                    const key = `${assignment.id}:${pupil.studentId}`;
                    const value = cellValues[key] ?? '';
                    const isDirty = value.trim() !== (savedValues[key] ?? '') && value.trim() !== '';
                    return (
                      <td key={assignment.id} className="px-2 py-1.5 text-center">
                        <input
                          type="number"
                          min={0}
                          max={assignment.maxScore}
                          step="any"
                          disabled={isReadOnly || saving}
                          aria-label={`${pupil.studentName} score for ${assignment.title}`}
                          value={value}
                          onChange={(e) => {
                            setSuccess(null);
                            setError(null);
                            const nextVal = e.target.value;
                            setCellValues((prev) => ({ ...prev, [key]: nextVal }));
                          }}
                          placeholder="—"
                          className={`w-20 rounded-lg border px-2 py-1 text-center text-xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-50 ${
                            isDirty
                              ? 'border-amber-400 bg-amber-50 font-semibold text-amber-900'
                              : 'border-slate-200 bg-white text-slate-900'
                          }`}
                        />
                      </td>
                    );
                  })}
                  <td className="px-3 py-2 text-right font-semibold text-slate-900">
                    {pupil.effectiveAverage === null
                      ? '—'
                      : `${pupil.effectiveAverage.toFixed(1)}%`}
                  </td>
                  <td className="px-3.5 py-2 text-center">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        zimsec.passed === true
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : zimsec.passed === false
                            ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                            : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {zimsec.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
