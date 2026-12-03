'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Calculator,
  FileText,
  Printer,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { TermReportCard } from '@/lib/admin/transcripts';
import type { StudentProgressSnapshot } from '@/lib/analytics/studentMetrics';
import { resolveZimsecLevel } from '@/lib/analytics/zimsecGrading';
import {
  computeTargetGradeRequirement,
  getZimsecTargetPresets,
} from '@/lib/student/targetCalculator';

interface AvailableTerm {
  id: string;
  name: string;
  academicYear: number;
  termNumber: number;
  startDate: string;
  endDate: string;
  isActive: boolean;
}

interface ReportCardResponse {
  reportCard?: TermReportCard;
  availableTerms?: AvailableTerm[];
  error?: string;
}

interface DashboardResponse {
  snapshot?: StudentProgressSnapshot;
}

function formatPct(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

export function StudentReportCardClient() {
  const [selectedTermId, setSelectedTermId] = useState<string>('');
  const [reportCard, setReportCard] = useState<TermReportCard | null>(null);
  const [availableTerms, setAvailableTerms] = useState<AvailableTerm[]>([]);
  const [snapshot, setSnapshot] = useState<StudentProgressSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [calcCourseId, setCalcCourseId] = useState<string>('');
  const [calcTargetPct, setCalcTargetPct] = useState<number>(75);

  const loadData = useCallback(async (termId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = termId ? `?termId=${encodeURIComponent(termId)}` : '';
      const [reportRes, dashRes] = await Promise.all([
        fetch(`/api/student/report-card${qs}`, { cache: 'no-store' }),
        fetch('/api/student/dashboard', { cache: 'no-store' }),
      ]);

      const reportJson = (await reportRes.json().catch(() => ({}))) as ReportCardResponse;
      if (!reportRes.ok || !reportJson.reportCard) {
        setError(reportJson.error ?? 'Failed to load term report card.');
        return;
      }

      setReportCard(reportJson.reportCard);
      setAvailableTerms(reportJson.availableTerms ?? []);
      setSelectedTermId(reportJson.reportCard.term.id);

      const dashJson = (await dashRes.json().catch(() => ({}))) as DashboardResponse;
      if (dashRes.ok && dashJson.snapshot) {
        setSnapshot(dashJson.snapshot);
        setCalcCourseId((prev) => prev || dashJson.snapshot!.courses[0]?.courseId || '');
      }
    } catch {
      setError('Unable to reach server while loading report card.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const zimsecLevel = useMemo(
    () =>
      resolveZimsecLevel(
        reportCard?.student.zimsecLevel ?? null,
        reportCard?.schoolClass?.level ?? null
      ),
    [reportCard]
  );

  const presets = useMemo(() => getZimsecTargetPresets(zimsecLevel), [zimsecLevel]);

  const selectedCourse = useMemo(
    () =>
      snapshot?.courses.find((c) => c.courseId === calcCourseId) ??
      snapshot?.courses[0] ??
      null,
    [snapshot, calcCourseId]
  );

  const calcResult = useMemo(() => {
    if (!selectedCourse) return null;
    return computeTargetGradeRequirement({
      currentAvgPct: selectedCourse.effectiveAverage,
      gradedWeight: selectedCourse.completedWeight,
      remainingWeight: selectedCourse.remainingWeight,
      targetPct: calcTargetPct,
      zimsecLevel,
    });
  }, [selectedCourse, calcTargetPct, zimsecLevel]);

  if (loading && !reportCard) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />
        <div className="h-96 animate-pulse rounded-2xl bg-slate-200/70" />
      </div>
    );
  }

  if (error && !reportCard) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div className="space-y-2">
            <p className="font-semibold">Could not load Termly Report Card</p>
            <p className="text-sm">{error}</p>
            <button
              type="button"
              onClick={() => void loadData(selectedTermId || undefined)}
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

  if (!reportCard) return null;

  return (
    <div className="space-y-6">
      {/* Screen-only Toolbar */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center print:hidden">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            ZIMSEC Termly Report Cards
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Compare academic terms, print your official term report, and simulate target ZIMSEC grades.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {availableTerms.length > 0 ? (
            <select
              aria-label="Select academic term"
              value={selectedTermId}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedTermId(next);
                void loadData(next);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800"
            >
              {availableTerms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name}
                  {term.isActive ? ' (Active)' : ''}
                </option>
              ))}
            </select>
          ) : null}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Report Card
          </button>
        </div>
      </div>

      {/* Printable Official Report Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs print:border-0 print:p-0 print:shadow-none">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-start">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 print:hidden">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold tracking-wider text-indigo-600 uppercase">
                EduPulse Zimbabwe · Academic Term Report
              </p>
              <h2 className="mt-0.5 text-lg font-bold text-slate-900">
                {reportCard.student.name}
              </h2>
              <p className="text-xs text-slate-600">
                {reportCard.term.name} · {reportCard.student.gradeLevelLabel}
                {reportCard.schoolClass ? ` · ${reportCard.schoolClass.name}` : ''}
                {reportCard.student.studentNumber
                  ? ` · Scholar No: ${reportCard.student.studentNumber}`
                  : ''}
              </p>
              {reportCard.schoolClass?.classTeacher ? (
                <p className="mt-0.5 text-xs text-slate-500">
                  Class Teacher: {reportCard.schoolClass.classTeacher.name} (
                  {reportCard.schoolClass.classTeacher.email})
                </p>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center">
              <p className="text-[10px] font-semibold text-slate-500 uppercase">
                Overall Avg
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900">
                {formatPct(reportCard.summary.overallAverage)}
              </p>
            </div>
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-center">
              <p className="text-[10px] font-semibold text-indigo-600 uppercase">
                ZIMSEC Band
              </p>
              <p className="mt-0.5 text-sm font-bold text-indigo-800">
                {reportCard.summary.overallZimsecGrade.label}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center">
              <p className="text-[10px] font-semibold text-slate-500 uppercase">
                Position
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900">
                {reportCard.summary.position !== null
                  ? `${reportCard.summary.position} / ${reportCard.summary.classSize}`
                  : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center">
              <p className="text-[10px] font-semibold text-slate-500 uppercase">
                Attendance
              </p>
              <p className="mt-0.5 text-sm font-bold text-emerald-700">
                {formatPct(reportCard.summary.overallAttendanceRate)}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700 uppercase">
              <tr>
                <th className="px-4 py-2.5">Subject</th>
                <th className="px-4 py-2.5">Teacher</th>
                <th className="px-4 py-2.5 text-right">Mark %</th>
                <th className="px-4 py-2.5 text-center">ZIMSEC Grade / Unit</th>
                <th className="px-4 py-2.5 text-right">Attendance</th>
                <th className="px-4 py-2.5 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportCard.subjects.map((subj) => (
                <tr key={subj.courseId}>
                  <td className="px-4 py-3 font-semibold text-slate-900">
                    <Link
                      href={`/student/courses/${subj.courseId}`}
                      className="hover:text-indigo-600 print:pointer-events-none"
                    >
                      {subj.subjectName}{' '}
                      <span className="font-normal text-slate-500">({subj.courseCode})</span>
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{subj.teacherName}</td>
                  <td className="px-4 py-3 text-right font-bold text-slate-900">
                    {formatPct(subj.effectiveAverage)}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className="inline-flex items-center rounded-md bg-indigo-50 px-2 py-0.5 font-bold text-indigo-700">
                      {subj.zimsecGrade.label}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right text-slate-700">
                    {formatPct(subj.attendanceRate)}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {subj.zimsecGrade.passed === true ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                        Pass
                      </span>
                    ) : subj.zimsecGrade.passed === false ? (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                        Needs Support
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                        Pending
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Conduct & Remarks */}
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-slate-600 uppercase">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Conduct &amp; Merits
            </p>
            <p className="mt-1.5 font-bold text-slate-900">
              Net Score:{' '}
              {reportCard.conductSummary.totalPoints >= 0
                ? `+${reportCard.conductSummary.totalPoints}`
                : reportCard.conductSummary.totalPoints}{' '}
              pts
            </p>
            <p className="mt-0.5 text-slate-600">
              {reportCard.conductSummary.meritCount} merit(s) ·{' '}
              {reportCard.conductSummary.demeritCount} demerit(s) ·{' '}
              {reportCard.conductSummary.pastoralCount} pastoral note(s)
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <p className="font-semibold text-slate-500 uppercase">Class Teacher Remark</p>
            <p className="mt-1.5 leading-relaxed text-slate-700">
              {reportCard.remarks.classTeacherRemark ??
                'No Class Teacher remark recorded yet.'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <p className="font-semibold text-slate-500 uppercase">Head&apos;s Remark</p>
            <p className="mt-1.5 leading-relaxed text-slate-700">
              {reportCard.remarks.headRemark ?? "No Head's remark recorded yet."}
            </p>
          </div>
        </div>
      </section>

      {/* Interactive ZIMSEC Target Grade Calculator (Screen-only) */}
      {snapshot && snapshot.courses.length > 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Calculator className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                ZIMSEC &ldquo;What-If&rdquo; Target Calculator
              </h2>
              <p className="text-xs text-slate-500">
                Pick an active-term subject and target band to calculate the exact mark needed on remaining assessments.
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <div>
              <label
                htmlFor="calc-subject"
                className="block text-xs font-semibold text-slate-700"
              >
                Subject
              </label>
              <select
                id="calc-subject"
                value={selectedCourse?.courseId ?? ''}
                onChange={(e) => setCalcCourseId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
              >
                {snapshot.courses.map((course) => (
                  <option key={course.courseId} value={course.courseId}>
                    {course.courseCode} · {course.courseTitle} (
                    {formatPct(course.effectiveAverage)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="calc-preset"
                className="block text-xs font-semibold text-slate-700"
              >
                ZIMSEC Target Band
              </label>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setCalcTargetPct(preset.targetPct)}
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      calcTargetPct === preset.targetPct
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="calc-custom-pct"
                className="block text-xs font-semibold text-slate-700"
              >
                Custom Target % ({calcTargetPct}%)
              </label>
              <input
                id="calc-custom-pct"
                type="number"
                min={1}
                max={100}
                value={calcTargetPct}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isNaN(val)) {
                    setCalcTargetPct(Math.max(1, Math.min(100, val)));
                  }
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
              />
            </div>
          </div>

          {selectedCourse && calcResult ? (
            <div
              className={`mt-4 rounded-xl border p-4 text-xs ${
                calcResult.alreadyMet
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : calcResult.achievable
                    ? 'border-indigo-200 bg-indigo-50 text-indigo-900'
                    : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold">
                  Target: {calcResult.targetGrade.label} ({calcResult.targetPct}%)
                </p>
                <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  Graded Weight: {calcResult.gradedWeight.toFixed(0)}% · Remaining:{' '}
                  {calcResult.remainingWeight.toFixed(0)}%
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed">{calcResult.statusMessage}</p>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
