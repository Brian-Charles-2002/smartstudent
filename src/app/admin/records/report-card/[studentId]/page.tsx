'use client';

import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  GraduationCap,
  Printer,
  RefreshCw,
  Save,
} from 'lucide-react';
import { formatDateTime, formatPct, formatShortDate } from '@/lib/admin/formatters';
import type { TermReportCard } from '@/lib/admin/transcripts';

interface TermOption {
  id: string;
  name: string;
  isActive: boolean;
}

function getScaleDescription(scale: string): string {
  if (scale === 'PRIMARY_UNITS') {
    return 'ZIMSEC Primary Units (1 = 90–100% Distinction · 1–6 Pass · 7–9 Below Target)';
  }
  if (scale === 'ALEVEL') {
    return 'ZIMSEC A-Level Points (A=5, B=4, C=3, D=2, E=1, O=0, F=0)';
  }
  return 'ZIMSEC ZJC / O-Level Scale (A 75%+, B 65–74%, C 50–64% Pass, D 40–49%, E 30–39%, U <30%)';
}

function ReportCardContent() {
  const params = useParams<{ studentId: string }>();
  const searchParams = useSearchParams();
  const studentId = params.studentId;
  const initialTermId = searchParams.get('termId') ?? '';

  const [terms, setTerms] = useState<TermOption[]>([]);
  const [selectedTermId, setSelectedTermId] = useState(initialTermId);
  const skipTermSyncRef = useRef(false);
  const [reportCard, setReportCard] = useState<TermReportCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [headRemarkInput, setHeadRemarkInput] = useState('');
  const [savingRemark, setSavingRemark] = useState(false);
  const [remarkStatus, setRemarkStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const qs = selectedTermId ? `?termId=${encodeURIComponent(selectedTermId)}` : '';
      const [termsRes, reportRes] = await Promise.all([
        fetch('/api/admin/terms', { cache: 'no-store' }),
        fetch(`/api/admin/records/report-card/${encodeURIComponent(studentId)}${qs}`, {
          cache: 'no-store',
        }),
      ]);

      const [termsJson, reportJson] = (await Promise.all([
        termsRes.json().catch(() => ({})),
        reportRes.json().catch(() => ({})),
      ])) as [
        { terms?: TermOption[] },
        { reportCard?: TermReportCard; error?: string },
      ];

      if (termsJson.terms) {
        setTerms(termsJson.terms);
      }

      if (!reportRes.ok || !reportJson.reportCard) {
        setLoadError(reportJson.error ?? 'Failed to load termly report card.');
        return;
      }

      setReportCard(reportJson.reportCard);
      setHeadRemarkInput(reportJson.reportCard.remarks.headRemark ?? '');
      if (!selectedTermId) {
        skipTermSyncRef.current = true;
        setSelectedTermId(reportJson.reportCard.term.id);
      }
    } catch {
      setLoadError('Network error while loading termly report card.');
    } finally {
      setLoading(false);
    }
  }, [studentId, selectedTermId]);

  useEffect(() => {
    if (skipTermSyncRef.current) {
      skipTermSyncRef.current = false;
      return;
    }
    void loadData();
  }, [loadData]);

  async function handleSaveHeadRemark(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportCard) return;
    setSavingRemark(true);
    setRemarkStatus(null);

    try {
      const response = await fetch(
        `/api/admin/records/report-card/${encodeURIComponent(studentId)}/remark`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            termId: reportCard.term.id,
            headRemark: headRemarkInput.trim() || null,
          }),
        }
      );
      const json = (await response.json().catch(() => ({}))) as {
        remark?: {
          headRemark: string | null;
          updatedAt: string;
          updatedBy?: { name: string } | null;
        };
        error?: string;
      };
      if (!response.ok) {
        setRemarkStatus({
          type: 'error',
          message: json.error ?? "Failed to update Head's remark.",
        });
        return;
      }

      setReportCard((prev) =>
        prev
          ? {
              ...prev,
              remarks: {
                ...prev.remarks,
                headRemark: json.remark?.headRemark ?? null,
                updatedAt: json.remark?.updatedAt ?? prev.remarks.updatedAt,
                updatedByName: json.remark?.updatedBy?.name ?? prev.remarks.updatedByName,
              },
            }
          : prev
      );
      setRemarkStatus({
        type: 'success',
        message: "Saved Head's remark.",
      });
    } catch {
      setRemarkStatus({
        type: 'error',
        message: "Network error while saving Head's remark.",
      });
    } finally {
      setSavingRemark(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-12 animate-pulse rounded-2xl bg-slate-200/70" />
        <div className="h-96 animate-pulse rounded-2xl bg-slate-200/70" />
      </div>
    );
  }

  if (loadError || !reportCard) {
    return (
      <div className="space-y-4">
        <Link
          href="/admin/records"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:text-indigo-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Records &amp; Exports
        </Link>
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div className="space-y-2">
              <p className="font-semibold">Unable to load report card</p>
              <p className="text-sm">{loadError ?? 'Unknown error'}</p>
              <button
                type="button"
                onClick={() => void loadData()}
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

  const { term, student, schoolClass, summary, subjects, remarks } = reportCard;

  return (
    <div className="space-y-5">
      {/* Screen-Only Action Bar */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/admin/records"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Records
          </Link>

          <select
            value={selectedTermId}
            onChange={(e) => setSelectedTermId(e.target.value)}
            aria-label="Select report card term"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} {t.isActive ? '(Active)' : ''}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
        >
          <Printer className="h-4 w-4" />
          Print / Save Official PDF
        </button>
      </div>

      {/* Printable Official Zimbabwean Termly Report Card */}
      <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8 print:rounded-none print:border-0 print:p-0 print:shadow-none">
        {/* School Crest & Header */}
        <header className="flex flex-col justify-between gap-4 border-b-2 border-slate-900 pb-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-white print:border print:border-slate-800 print:bg-white print:text-slate-900">
              <GraduationCap className="h-7 w-7" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-bold tracking-widest text-indigo-700 uppercase print:text-slate-700">
                EduPulse Zimbabwe School
              </p>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Official Termly Academic Report Card
              </h1>
              <p className="text-xs text-slate-600">
                {student.division} Division · {getScaleDescription(summary.overallZimsecGrade.scale)}
              </p>
            </div>
          </div>

          <div className="text-left sm:text-right">
            <p className="text-sm font-bold text-slate-900">{term.name}</p>
            <p className="text-xs text-slate-600">
              Academic Year {term.academicYear} · Term {term.termNumber}
            </p>
            <p className="text-[11px] text-slate-500">
              {formatShortDate(term.startDate)} – {formatShortDate(term.endDate)}
            </p>
          </div>
        </header>

        {/* Scholar & Guardian Metadata Grid */}
        <section className="mt-5 grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-3 print:bg-white">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Scholar Details</p>
            <p className="text-sm font-bold text-slate-900">{student.name}</p>
            <p className="text-slate-700">
              Student No:{' '}
              <span className="font-mono font-semibold">{student.studentNumber ?? '—'}</span>
            </p>
            <p className="text-slate-700">
              Level: <span className="font-semibold">{student.gradeLevelLabel}</span>
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">
              Class &amp; Boarding
            </p>
            <p className="text-sm font-bold text-slate-900">
              {schoolClass ? schoolClass.name : 'Not Placed in Stream'}
            </p>
            <p className="text-slate-700">
              Class Teacher: {schoolClass?.classTeacher.name ?? '—'}
            </p>
            <p className="text-slate-700">
              Residence:{' '}
              {student.scholarType === 'BOARDING'
                ? `Boarding (${student.boardingHouse ?? 'Hostel'})`
                : student.scholarType === 'DAY'
                  ? 'Day Scholar'
                  : '—'}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Parent / Guardian</p>
            <p className="text-sm font-bold text-slate-900">{student.guardianName ?? '—'}</p>
            <p className="text-slate-700">{student.guardianPhone ?? '—'}</p>
            <p className="text-slate-700">{student.guardianEmail ?? student.emergencyContact ?? '—'}</p>
          </div>
        </section>

        {/* Overall Summary Strip */}
        <section className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Overall Average</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {formatPct(summary.overallAverage)}
            </p>
            <p className="text-xs text-slate-500">{summary.subjectCount} assessed subjects</p>
          </div>

          <div className="rounded-xl border border-slate-200 p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">
              Overall ZIMSEC Standing
            </p>
            <p className="mt-1 text-2xl font-bold text-indigo-700">
              {summary.overallZimsecGrade.symbol}
            </p>
            <p className="text-xs text-slate-600">
              {summary.overallZimsecGrade.label}
              {summary.totalAlevelPoints !== null
                ? ` · ${summary.totalAlevelPoints} A-Level pts`
                : ''}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Class Position</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {summary.position !== null ? `${summary.position} / ${summary.classSize}` : '—'}
            </p>
            <p className="text-xs text-slate-500">
              {schoolClass ? `Within ${schoolClass.name}` : 'No stream ranking'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">
              Term Attendance Rate
            </p>
            <p className="mt-1 text-2xl font-bold text-emerald-700">
              {formatPct(summary.overallAttendanceRate)}
            </p>
            <p className="text-xs text-slate-500">
              {summary.attendanceCounts.present} present · {summary.attendanceCounts.absent} absent ·{' '}
              {summary.attendanceCounts.total} sessions
            </p>
          </div>
        </section>

        {/* Subject Breakdown Table */}
        <section className="mt-6">
          <h2 className="mb-2.5 text-sm font-bold tracking-wide text-slate-900 uppercase">
            Subject Attainment &amp; Attendance Breakdown
          </h2>

          {subjects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
              No active subject enrollments recorded for this term.
            </div>
          ) : (
            <div tabIndex={0} role="region" aria-label="Report card subject breakdown" className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700 uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5">Learning Area</th>
                    <th className="px-4 py-2.5">Teacher</th>
                    <th className="px-4 py-2.5 text-right">Mark %</th>
                    <th className="px-4 py-2.5 text-center">ZIMSEC Grade / Unit</th>
                    <th className="px-4 py-2.5 text-right">Graded</th>
                    <th className="px-4 py-2.5 text-right">Attendance</th>
                    <th className="px-4 py-2.5 text-center">Standing</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {subjects.map((subj) => (
                    <tr key={subj.courseId}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">
                          {subj.subjectName} ({subj.courseCode})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {subj.isCompulsory ? 'Compulsory' : 'Elective'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{subj.department}</td>
                      <td className="px-4 py-3 text-slate-700">{subj.teacherName}</td>
                      <td className="px-4 py-3 text-right font-bold text-slate-900">
                        {formatPct(subj.effectiveAverage)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 font-bold text-indigo-800 print:border print:border-slate-300 print:bg-white print:text-slate-900">
                          {subj.zimsecGrade.symbol}
                        </span>
                        <span className="ml-1.5 text-[11px] text-slate-500">
                          {subj.zimsecGrade.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600">
                        {subj.gradedCount} / {subj.totalAssignmentCount}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-slate-700">
                        {formatPct(subj.attendanceRate)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {subj.zimsecGrade.passed === true ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                            Pass
                          </span>
                        ) : subj.zimsecGrade.passed === false ? (
                          <span className="rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                            Below Target
                          </span>
                        ) : (
                          <span className="text-slate-400">Pending</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Conduct & Pastoral Overview (when recorded by Class Teacher) */}
        {reportCard.recentConductNotes && reportCard.recentConductNotes.length > 0 ? (
          <section className="mt-6 rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold tracking-wide text-slate-600 uppercase">
                Conduct &amp; Pastoral Summary
              </h3>
              <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">
                  Merits: {reportCard.conductSummary.meritCount}
                </span>
                <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">
                  Demerits: {reportCard.conductSummary.demeritCount}
                </span>
                <span className="rounded-full bg-sky-50 px-2 py-0.5 text-sky-700">
                  Pastoral: {reportCard.conductSummary.pastoralCount}
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-800">
                  Net Points: {reportCard.conductSummary.totalPoints}
                </span>
              </div>
            </div>
            <ul className="mt-2.5 space-y-1 text-xs text-slate-700">
              {reportCard.recentConductNotes.map((note) => (
                <li key={note.id}>
                  <span className="font-semibold text-slate-900">{note.type}:</span>{' '}
                  {note.note}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* Remarks Section */}
        <section className="mt-6 space-y-2">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="text-xs font-bold tracking-wide text-slate-600 uppercase">
                Class Teacher&apos;s Remark
              </h3>
              <p className="mt-2 min-h-[3rem] text-sm leading-relaxed text-slate-800">
                {remarks.classTeacherRemark ?? 'No class teacher remark recorded yet.'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="text-xs font-bold tracking-wide text-slate-600 uppercase">
                Head&apos;s / Principal&apos;s Remark
              </h3>
              <p className="mt-2 min-h-[3rem] text-sm leading-relaxed text-slate-800">
                {remarks.headRemark ?? "No Head's remark recorded yet."}
              </p>

              {/* Screen-only Head's Remark Editor */}
              <form onSubmit={handleSaveHeadRemark} className="mt-3 space-y-2 border-t border-slate-100 pt-3 print:hidden">
                {remarkStatus ? (
                  <div
                    className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs ${
                      remarkStatus.type === 'error'
                        ? 'bg-rose-50 text-rose-800'
                        : 'bg-emerald-50 text-emerald-800'
                    }`}
                  >
                    {remarkStatus.type === 'success' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5" />
                    )}
                    <span>{remarkStatus.message}</span>
                  </div>
                ) : null}
                <textarea
                  rows={2}
                  value={headRemarkInput}
                  onChange={(e) => setHeadRemarkInput(e.target.value)}
                  placeholder="Enter official Head's termly remark (leave blank to clear)..."
                  aria-label="Head's remark"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingRemark}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingRemark ? 'Saving...' : "Save Head's Remark"}
                  </button>
                </div>
              </form>
            </div>
          </div>

          {remarks.updatedAt ? (
            <p className="text-[11px] text-slate-500">
              Remarks updated {formatDateTime(remarks.updatedAt)}
              {remarks.updatedByName ? ` by ${remarks.updatedByName}` : ''}
            </p>
          ) : null}
        </section>

        {/* Print Signature Strip */}
        <footer className="mt-8 grid grid-cols-3 gap-6 border-t border-slate-300 pt-6 text-xs text-slate-600">
          <div>
            <div className="h-8 border-b border-slate-400" />
            <p className="mt-1 font-medium">Class Teacher Signature</p>
          </div>
          <div>
            <div className="h-8 border-b border-slate-400" />
            <p className="mt-1 font-medium">School Head Signature</p>
          </div>
          <div>
            <div className="h-8 border-b border-slate-400" />
            <p className="mt-1 font-medium">Official School Stamp &amp; Date</p>
          </div>
        </footer>
      </article>
    </div>
  );
}

export default function AdminReportCardPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-12 animate-pulse rounded-2xl bg-slate-200/70" />
          <div className="h-96 animate-pulse rounded-2xl bg-slate-200/70" />
        </div>
      }
    >
      <ReportCardContent />
    </Suspense>
  );
}
