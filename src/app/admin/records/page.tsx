'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Search,
  X,
} from 'lucide-react';
import { formatGradeLevelLabel, GRADE_LEVELS } from '@/lib/analytics/zimsecGrading';

const ALL_GRADE_OPTIONS = [...GRADE_LEVELS, 'GRADUATED'] as const;

interface TermOption {
  id: string;
  name: string;
  academicYear: number;
  termNumber: number;
  isActive: boolean;
}

interface StudentRow {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  studentProfile: {
    studentNumber: string;
    gradeLevel: string;
    scholarType: 'DAY' | 'BOARDING';
    boardingHouse: string | null;
    academicStatus: string;
  } | null;
  _count: {
    enrollments: number;
  };
}

const EXPORT_CARDS: Array<{
  type: 'rosters' | 'attendance' | 'at-risk' | 'fees';
  title: string;
  description: string;
}> = [
  {
    type: 'rosters',
    title: 'Scholar Rosters & Guardians',
    description:
      'Class placements, grade levels, Day/Boarding houses, subject codes, and guardian contacts.',
  },
  {
    type: 'attendance',
    title: 'Attendance Register Summary',
    description:
      'Present, absent, late, and excused session counts and rates per scholar and class subject.',
  },
  {
    type: 'at-risk',
    title: 'At-Risk ZIMSEC Early Warning',
    description:
      'Flagged scholars with effective mark %, ZIMSEC grade/unit, attendance %, and risk flags.',
  },
  {
    type: 'fees',
    title: 'USD & ZWG Fee Ledger Export',
    description:
      'Term invoices, paid amounts, balances, and statuses with USD and ZWG kept strictly separate.',
  },
];

export default function AdminRecordsPage() {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [selectedTermId, setSelectedTermId] = useState('');
  const [search, setSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [scholarFilter, setScholarFilter] = useState<'ALL' | 'DAY' | 'BOARDING'>('ALL');
  const [loading, setLoading] = useState(true);
  const [downloadingType, setDownloadingType] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const userParams = new URLSearchParams({ role: 'STUDENT' });
      if (gradeFilter !== 'ALL') userParams.set('gradeLevel', gradeFilter);
      if (scholarFilter !== 'ALL') userParams.set('scholarType', scholarFilter);
      if (search.trim()) userParams.set('search', search.trim());

      const [termsRes, studentsRes] = await Promise.all([
        fetch('/api/admin/terms', { cache: 'no-store' }),
        fetch(`/api/admin/users?${userParams.toString()}`, { cache: 'no-store' }),
      ]);

      const [termsJson, studentsJson] = (await Promise.all([
        termsRes.json().catch(() => ({})),
        studentsRes.json().catch(() => ({})),
      ])) as [
        { terms?: TermOption[]; error?: string },
        { users?: StudentRow[]; error?: string },
      ];

      if (!termsRes.ok || !studentsRes.ok) {
        setBanner({
          type: 'error',
          message: termsJson.error ?? studentsJson.error ?? 'Failed to load academic records.',
        });
        return;
      }

      const loadedTerms = termsJson.terms ?? [];
      setTerms(loadedTerms);
      setStudents(studentsJson.users ?? []);
      if (loadedTerms.length > 0) {
        const active = loadedTerms.find((t) => t.isActive) ?? loadedTerms[0];
        setSelectedTermId((prev) => prev || active.id);
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error while loading records.' });
    } finally {
      setLoading(false);
    }
  }, [gradeFilter, scholarFilter, search]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleExportCsv(type: 'rosters' | 'attendance' | 'at-risk' | 'fees') {
    setDownloadingType(type);
    setBanner(null);
    try {
      const params = new URLSearchParams({ type });
      if (selectedTermId) params.set('termId', selectedTermId);

      const response = await fetch(`/api/admin/records/export?${params.toString()}`, {
        cache: 'no-store',
      });
      if (!response.ok) {
        const json = (await response.json().catch(() => ({}))) as { error?: string };
        setBanner({ type: 'error', message: json.error ?? `Failed to export ${type} CSV.` });
        return;
      }

      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') ?? '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? `edupulse-${type}.csv`;

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);

      setBanner({ type: 'success', message: `Downloaded ${filename}.` });
    } catch {
      setBanner({ type: 'error', message: `Network error while exporting ${type} CSV.` });
    } finally {
      setDownloadingType(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Records, Report Cards &amp; CSV Exports
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Generate official printable ZIMSEC Termly Report Cards and download formula-safe
            operational CSV exports.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="records-term-select" className="text-xs font-semibold text-slate-600">
            Term Scope:
          </label>
          <select
            id="records-term-select"
            value={selectedTermId}
            onChange={(e) => setSelectedTermId(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} {t.isActive ? '(Active)' : ''}
              </option>
            ))}
          </select>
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

      {/* 4 CSV Export Cards */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-indigo-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Operational CSV Exports (RFC-4180 · Formula-Safe)
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {EXPORT_CARDS.map((card) => (
            <div
              key={card.type}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">{card.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{card.description}</p>
              </div>
              <button
                type="button"
                disabled={downloadingType === card.type || !selectedTermId}
                onClick={() => void handleExportCsv(card.type)}
                className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {downloadingType === card.type ? 'Exporting...' : `Export ${card.type}.csv`}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Scholar Report Cards Directory */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-indigo-600" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Official ZIMSEC Termly Report Cards
              </h2>
              <p className="text-xs text-slate-500">
                Open any scholar&apos;s report card to review ZIMSEC grades/units/points, record
                Head&apos;s Remarks, or print/save PDF.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by scholar name or student number..."
                aria-label="Search scholars"
                className="rounded-xl border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              aria-label="Filter scholars by level"
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ALL">All Levels</option>
              {ALL_GRADE_OPTIONS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {formatGradeLevelLabel(lvl)}
                </option>
              ))}
            </select>
            <select
              value={scholarFilter}
              onChange={(e) => setScholarFilter(e.target.value as 'ALL' | 'DAY' | 'BOARDING')}
              aria-label="Filter by Day or Boarding"
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ALL">Day &amp; Boarding</option>
              <option value="DAY">Day</option>
              <option value="BOARDING">Boarding</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : students.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No scholars match the current filters.
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-label="Scholars report card table" className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Scholar</th>
                  <th className="px-5 py-3">Student Number</th>
                  <th className="px-5 py-3">Level</th>
                  <th className="px-5 py-3">Day / Boarding</th>
                  <th className="px-5 py-3">Academic Status</th>
                  <th className="px-5 py-3 text-right">Termly Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((student) => {
                  const sp = student.studentProfile;
                  const reportHref = selectedTermId
                    ? `/admin/records/report-card/${student.id}?termId=${encodeURIComponent(selectedTermId)}`
                    : `/admin/records/report-card/${student.id}`;
                  return (
                    <tr key={student.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{student.name}</p>
                        <p className="text-xs text-slate-500">{student.email}</p>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-700">
                        {sp?.studentNumber ?? '—'}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-700">
                        {sp ? formatGradeLevelLabel(sp.gradeLevel) : 'Unassigned'}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-700">
                        {sp
                          ? sp.scholarType === 'BOARDING'
                            ? `Boarding${sp.boardingHouse ? ` · ${sp.boardingHouse}` : ''}`
                            : 'Day'
                          : '—'}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                          {sp?.academicStatus ?? (student.isActive ? 'ACTIVE' : 'INACTIVE')}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Link
                          href={reportHref}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Open Report Card
                        </Link>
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
