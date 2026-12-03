'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Award,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Home,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { AIErrorBanner } from '@/components/AIErrorBanner';
import type { HomeroomClassOption } from '@/components/teacher/TeacherDashboardClient';
import type { AttendanceStatus } from '@/components/teacher/attendanceHelpers';
import { formatPct } from '@/components/teacher/types';
import { readApiJson } from '@/lib/admin/formatters';
import type { TermReportCard } from '@/lib/admin/transcripts';
import type { ClassTeacherRemarkDraft } from '@/lib/ai/schemas';
import { formatGradeLevelLabel } from '@/lib/analytics/zimsecGrading';
import {
  CONDUCT_CATEGORIES,
  CONDUCT_CATEGORY_LABELS,
  CONDUCT_NOTE_TYPES,
  type ConductNoteType,
} from '@/lib/teacher/homeroom';

type HomeroomTab = 'register' | 'conduct' | 'directory' | 'remarks';

interface HomeroomPupil {
  placementId: string;
  placedAt: string;
  id: string;
  name: string;
  email: string;
  profile: {
    studentNumber: string;
    gradeLevel: string;
    scholarType: string;
    boardingHouse: string | null;
    guardianName: string | null;
    guardianEmail: string | null;
    guardianPhone: string | null;
    emergencyContact: string | null;
    academicStatus: string;
  } | null;
  conductSummary: {
    meritCount: number;
    demeritCount: number;
    pastoralCount: number;
    totalPoints: number;
  };
}

interface HomeroomAttendanceRow {
  id: string;
  studentId: string;
  date: string;
  status: AttendanceStatus;
  note: string | null;
}

interface ConductNoteRow {
  id: string;
  studentId: string;
  type: ConductNoteType | string;
  category: string;
  points: number;
  note: string;
  createdAt: string;
  student: { id: string; name: string; email: string };
  recordedBy: { id: string; name: string };
}

interface HomeroomPayload {
  schoolClass: HomeroomClassOption & { capacity: number; termId: string };
  term: { id: string; name: string; isActive: boolean };
  pupils: HomeroomPupil[];
  attendance: {
    dates: string[];
    records: HomeroomAttendanceRow[];
  };
  conductNotes: ConductNoteRow[];
}

function getTodayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

const ATTENDANCE_OPTIONS: Array<{ value: AttendanceStatus; label: string }> = [
  { value: 'PRESENT', label: 'Present' },
  { value: 'ABSENT', label: 'Absent' },
  { value: 'LATE', label: 'Late' },
  { value: 'EXCUSED', label: 'Excused' },
];

export function HomeroomHubClient({
  homeroomClasses,
}: {
  homeroomClasses: HomeroomClassOption[];
}) {
  const [selectedClassId, setSelectedClassId] = useState(
    homeroomClasses[0]?.id ?? ''
  );
  const [activeTab, setActiveTab] = useState<HomeroomTab>('register');
  const [homeroom, setHomeroom] = useState<HomeroomPayload | null>(null);
  const [reportCards, setReportCards] = useState<TermReportCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Morning register state
  const [registerDate, setRegisterDate] = useState(getTodayDateString);
  const [registerRows, setRegisterRows] = useState<
    Record<string, { status: AttendanceStatus; note: string }>
  >({});
  const [savingRegister, setSavingRegister] = useState(false);
  const [registerStatus, setRegisterStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Conduct note form state
  const [conductStudentId, setConductStudentId] = useState('');
  const [conductType, setConductType] = useState<ConductNoteType>('MERIT');
  const [conductCategory, setConductCategory] = useState<string>(
    CONDUCT_CATEGORIES[0]
  );
  const [conductPoints, setConductPoints] = useState('1');
  const [conductNoteText, setConductNoteText] = useState('');
  const [savingConduct, setSavingConduct] = useState(false);
  const [conductError, setConductError] = useState<string | null>(null);
  const [conductSuccess, setConductSuccess] = useState<string | null>(null);

  // Termly remarks & AI draft state
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});
  const [savingStudentId, setSavingStudentId] = useState<string | null>(null);
  const [draftingStudentId, setDraftingStudentId] = useState<string | null>(null);
  const [remarkAiError, setRemarkAiError] = useState<{
    studentId: string;
    code: string | null;
    message: string;
  } | null>(null);
  const [remarkStatusByStudent, setRemarkStatusByStudent] = useState<
    Record<string, { type: 'success' | 'error'; message: string }>
  >({});

  const loadHomeroom = useCallback(async (classId: string) => {
    if (!classId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [hubRes, reportsRes] = await Promise.all([
        fetch(`/api/teacher/homeroom/${encodeURIComponent(classId)}`, {
          cache: 'no-store',
        }),
        fetch(`/api/teacher/classes/${encodeURIComponent(classId)}/report-cards`, {
          cache: 'no-store',
        }),
      ]);

      const hubJson = await readApiJson<HomeroomPayload & { error?: string }>(hubRes);
      const reportsJson = await readApiJson<{
        reportCards?: TermReportCard[];
        error?: string;
      }>(reportsRes);

      if (!hubRes.ok) {
        setError(hubJson.error ?? 'Failed to load homeroom workspace.');
        return;
      }

      setHomeroom(hubJson);
      if (hubJson.pupils.length > 0 && !conductStudentId) {
        setConductStudentId(hubJson.pupils[0].id);
      }

      if (reportsRes.ok && Array.isArray(reportsJson.reportCards)) {
        setReportCards(reportsJson.reportCards);
        const initialDrafts: Record<string, string> = {};
        for (const card of reportsJson.reportCards) {
          initialDrafts[card.student.id] = card.remarks.classTeacherRemark ?? '';
        }
        setRemarkDrafts(initialDrafts);
      }
    } catch {
      setError('Unable to reach server while loading My Homeroom.');
    } finally {
      setLoading(false);
    }
  }, [conductStudentId]);

  useEffect(() => {
    if (selectedClassId) {
      void loadHomeroom(selectedClassId);
    } else {
      setLoading(false);
    }
  }, [selectedClassId, loadHomeroom]);

  // Synchronize morning register draft rows when date or pupils change
  useEffect(() => {
    if (!homeroom) return;
    const byStudentForDate = new Map<string, HomeroomAttendanceRow>();
    for (const rec of homeroom.attendance.records) {
      if (rec.date === registerDate) {
        byStudentForDate.set(rec.studentId, rec);
      }
    }
    const next: Record<string, { status: AttendanceStatus; note: string }> = {};
    for (const pupil of homeroom.pupils) {
      const existing = byStudentForDate.get(pupil.id);
      next[pupil.id] = {
        status: existing?.status ?? 'PRESENT',
        note: existing?.note ?? '',
      };
    }
    setRegisterRows(next);
    setRegisterStatus(null);
  }, [homeroom, registerDate]);

  const registerCounts = useMemo(() => {
    const counts = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
    for (const row of Object.values(registerRows)) {
      counts[row.status] += 1;
    }
    return counts;
  }, [registerRows]);

  async function handleSaveRegister(event: FormEvent) {
    event.preventDefault();
    if (!homeroom || savingRegister || homeroom.pupils.length === 0) return;

    setSavingRegister(true);
    setRegisterStatus(null);
    try {
      const response = await fetch(
        `/api/teacher/homeroom/${encodeURIComponent(homeroom.schoolClass.id)}/attendance`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            date: registerDate,
            records: homeroom.pupils.map((pupil) => ({
              studentId: pupil.id,
              status: registerRows[pupil.id]?.status ?? 'PRESENT',
              note: registerRows[pupil.id]?.note.trim() || null,
            })),
          }),
        }
      );
      const json = await readApiJson<{ date?: string; error?: string }>(response);
      if (!response.ok) {
        setRegisterStatus({
          type: 'error',
          message: json.error ?? 'Failed to save morning register.',
        });
        return;
      }
      setRegisterStatus({
        type: 'success',
        message: `Saved morning register for ${json.date ?? registerDate}.`,
      });
      await loadHomeroom(homeroom.schoolClass.id);
    } catch {
      setRegisterStatus({
        type: 'error',
        message: 'Network error while saving morning register.',
      });
    } finally {
      setSavingRegister(false);
    }
  }

  async function handleCreateConductNote(event: FormEvent) {
    event.preventDefault();
    if (!homeroom || savingConduct) return;
    setConductError(null);
    setConductSuccess(null);

    const parsedPoints = Number.parseInt(conductPoints, 10);
    if (!Number.isInteger(parsedPoints) || parsedPoints < -50 || parsedPoints > 50) {
      setConductError('Points must be a whole number between -50 and 50.');
      return;
    }

    setSavingConduct(true);
    try {
      const response = await fetch(
        `/api/teacher/homeroom/${encodeURIComponent(homeroom.schoolClass.id)}/conduct`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId: conductStudentId,
            type: conductType,
            category: conductCategory,
            points: parsedPoints,
            note: conductNoteText.trim(),
          }),
        }
      );
      const json = await readApiJson<{ error?: string }>(response);
      if (!response.ok) {
        setConductError(json.error ?? 'Failed to record conduct note.');
        return;
      }
      setConductNoteText('');
      setConductSuccess('Recorded conduct/pastoral note.');
      await loadHomeroom(homeroom.schoolClass.id);
    } catch {
      setConductError('Network error while recording conduct note.');
    } finally {
      setSavingConduct(false);
    }
  }

  async function handleDeleteConductNote(noteId: string) {
    if (!homeroom) return;
    setConductError(null);
    try {
      const response = await fetch(
        `/api/teacher/homeroom/${encodeURIComponent(homeroom.schoolClass.id)}/conduct?noteId=${encodeURIComponent(noteId)}`,
        { method: 'DELETE' }
      );
      const json = await readApiJson<{ error?: string }>(response);
      if (!response.ok) {
        setConductError(json.error ?? 'Failed to delete conduct note.');
        return;
      }
      await loadHomeroom(homeroom.schoolClass.id);
    } catch {
      setConductError('Network error while deleting conduct note.');
    }
  }

  async function handleDraftRemarkWithAI(studentId: string) {
    if (!homeroom || draftingStudentId) return;
    setDraftingStudentId(studentId);
    setRemarkAiError(null);
    try {
      const response = await fetch(
        `/api/teacher/homeroom/${encodeURIComponent(homeroom.schoolClass.id)}/ai/draft-remark`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentId }),
        }
      );
      const json = await readApiJson<{
        draft?: ClassTeacherRemarkDraft;
        code?: string;
        error?: string;
      }>(response);
      if (!response.ok || !json.draft) {
        setRemarkAiError({
          studentId,
          code: json.code ?? null,
          message: json.error ?? 'Unable to draft remark with AI.',
        });
        return;
      }
      setRemarkDrafts((prev) => ({ ...prev, [studentId]: json.draft!.remark }));
    } catch {
      setRemarkAiError({
        studentId,
        code: 'NETWORK_ERROR',
        message: 'Network error while requesting AI remark draft.',
      });
    } finally {
      setDraftingStudentId(null);
    }
  }

  async function handleSaveRemark(studentId: string) {
    if (!homeroom || savingStudentId) return;
    setSavingStudentId(studentId);
    setRemarkStatusByStudent((prev) => {
      const next = { ...prev };
      delete next[studentId];
      return next;
    });

    try {
      const draft = remarkDrafts[studentId] ?? '';
      const response = await fetch(
        `/api/teacher/classes/${encodeURIComponent(homeroom.schoolClass.id)}/report-cards`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId,
            classTeacherRemark: draft.trim() || null,
          }),
        }
      );
      const json = await readApiJson<{
        remark?: { classTeacherRemark: string | null };
        error?: string;
      }>(response);

      if (!response.ok) {
        setRemarkStatusByStudent((prev) => ({
          ...prev,
          [studentId]: {
            type: 'error',
            message: json.error ?? 'Failed to save remark.',
          },
        }));
        return;
      }

      setRemarkStatusByStudent((prev) => ({
        ...prev,
        [studentId]: {
          type: 'success',
          message: 'Saved official termly remark.',
        },
      }));
      await loadHomeroom(homeroom.schoolClass.id);
    } catch {
      setRemarkStatusByStudent((prev) => ({
        ...prev,
        [studentId]: {
          type: 'error',
          message: 'Network error while saving remark.',
        },
      }));
    } finally {
      setSavingStudentId(null);
    }
  }

  if (homeroomClasses.length === 0) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <Users className="mx-auto h-10 w-10 text-slate-300" />
          <h1 className="mt-3 text-base font-bold text-slate-900">
            No Homeroom Class Assigned
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            You are not assigned as the Class Teacher for any homeroom stream in the active term.
          </p>
          <Link
            href="/teacher"
            className="mt-4 inline-flex items-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Back to Class Subjects
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            My Homeroom Hub
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Daily morning register, behaviour &amp; pastoral log, guardian contact directory, and ZIMSEC termly remarks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {homeroomClasses.length > 1 ? (
            <select
              aria-label="Select homeroom class"
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
            >
              {homeroomClasses.map((hc) => (
                <option key={hc.id} value={hc.id}>
                  {hc.name} ({formatGradeLevelLabel(hc.level)})
                </option>
              ))}
            </select>
          ) : (
            <span className="rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700">
              {homeroomClasses[0].name} · {formatGradeLevelLabel(homeroomClasses[0].level)}
            </span>
          )}

          <button
            type="button"
            onClick={() => void loadHomeroom(selectedClassId)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      ) : null}

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Homeroom sections"
        className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs"
      >
        {[
          { id: 'register' as const, label: 'Morning Register', icon: CalendarCheck },
          { id: 'conduct' as const, label: 'Conduct & Pastoral Log', icon: Award },
          { id: 'directory' as const, label: 'Pupil & Guardian Directory', icon: Users },
          { id: 'remarks' as const, label: 'Termly Remarks', icon: MessageSquare },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeTab === id
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {loading && !homeroom ? (
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/70" />
      ) : homeroom ? (
        <>
          {/* TAB 1: Morning Register */}
          {activeTab === 'register' ? (
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <form onSubmit={handleSaveRegister} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        Register Date
                      </label>
                      <input
                        type="date"
                        value={registerDate}
                        onChange={(e) => setRegisterDate(e.target.value)}
                        className="mt-0.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-4 text-[11px] font-semibold">
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700">
                        Present: {registerCounts.PRESENT}
                      </span>
                      <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-rose-700">
                        Absent: {registerCounts.ABSENT}
                      </span>
                      <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-800">
                        Late: {registerCounts.LATE}
                      </span>
                      <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-sky-700">
                        Excused: {registerCounts.EXCUSED}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingRegister || homeroom.pupils.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingRegister ? 'Saving Register...' : 'Save Morning Register'}
                  </button>
                </div>

                {registerStatus ? (
                  <div
                    role="status"
                    className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      registerStatus.type === 'error'
                        ? 'border-rose-200 bg-rose-50 text-rose-800'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    }`}
                  >
                    {registerStatus.type === 'error' ? (
                      <AlertCircle className="h-4 w-4 shrink-0" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                    )}
                    <span>{registerStatus.message}</span>
                  </div>
                ) : null}

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {homeroom.pupils.map((pupil) => {
                    const row = registerRows[pupil.id] ?? {
                      status: 'PRESENT' as AttendanceStatus,
                      note: '',
                    };
                    return (
                      <div
                        key={pupil.id}
                        className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900">{pupil.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {pupil.profile?.studentNumber ?? 'No ID'} ·{' '}
                            {pupil.profile?.scholarType === 'BOARDING'
                              ? `Boarding (${pupil.profile?.boardingHouse ?? 'Hostel'})`
                              : 'Day Scholar'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                            {ATTENDANCE_OPTIONS.map((opt) => (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  setRegisterRows((prev) => ({
                                    ...prev,
                                    [pupil.id]: { ...row, status: opt.value },
                                  }))
                                }
                                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                                  row.status === opt.value
                                    ? 'bg-indigo-600 text-white shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            maxLength={500}
                            value={row.note}
                            onChange={(e) =>
                              setRegisterRows((prev) => ({
                                ...prev,
                                [pupil.id]: { ...row, note: e.target.value },
                              }))
                            }
                            placeholder="Reason / parent call note..."
                            className="w-48 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-900"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </form>
            </section>
          ) : null}

          {/* TAB 2: Conduct & Pastoral Log */}
          {activeTab === 'conduct' ? (
            <div className="grid gap-6 lg:grid-cols-12">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
                <h2 className="text-sm font-bold text-slate-900">
                  Log Merit, Demerit or Pastoral Note
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Conduct records are visible to you and school administrators on termly report cards.
                </p>

                <form onSubmit={handleCreateConductNote} className="mt-4 space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Pupil *
                    </label>
                    <select
                      required
                      value={conductStudentId}
                      onChange={(e) => setConductStudentId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    >
                      {homeroom.pupils.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.profile?.studentNumber ?? 'No ID'})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Type *
                      </label>
                      <select
                        value={conductType}
                        onChange={(e) => {
                          const nextType = e.target.value as ConductNoteType;
                          setConductType(nextType);
                          if (nextType === 'MERIT') setConductPoints('2');
                          else if (nextType === 'DEMERIT') setConductPoints('-2');
                          else setConductPoints('0');
                        }}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      >
                        {CONDUCT_NOTE_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Points
                      </label>
                      <input
                        type="number"
                        min={-50}
                        max={50}
                        value={conductPoints}
                        onChange={(e) => setConductPoints(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Category *
                    </label>
                    <select
                      value={conductCategory}
                      onChange={(e) => setConductCategory(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    >
                      {CONDUCT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {CONDUCT_CATEGORY_LABELS[c]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Observation / Action Taken *
                    </label>
                    <textarea
                      required
                      rows={3}
                      maxLength={1000}
                      value={conductNoteText}
                      onChange={(e) => setConductNoteText(e.target.value)}
                      placeholder="Describe commendation, uniform/lateness issue, or guardian follow-up..."
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    />
                  </div>

                  {conductError ? (
                    <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
                      {conductError}
                    </p>
                  ) : null}
                  {conductSuccess ? (
                    <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                      {conductSuccess}
                    </p>
                  ) : null}

                  <button
                    type="submit"
                    disabled={savingConduct}
                    className="w-full rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {savingConduct ? 'Recording...' : 'Record Conduct Note'}
                  </button>
                </form>
              </section>

              <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
                <h2 className="text-sm font-bold text-slate-900">
                  Termly Conduct &amp; Pastoral Feed ({homeroom.conductNotes.length})
                </h2>

                {homeroom.conductNotes.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    No conduct or pastoral notes recorded this term yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {homeroom.conductNotes.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3.5 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                item.type === 'MERIT'
                                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                                  : item.type === 'DEMERIT'
                                    ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                                    : 'bg-sky-50 text-sky-700 ring-1 ring-sky-200'
                              }`}
                            >
                              {item.type} ({item.points >= 0 ? `+${item.points}` : item.points})
                            </span>
                            <span className="font-bold text-slate-900">
                              {item.student.name}
                            </span>
                            <span className="text-slate-500">
                              · {CONDUCT_CATEGORY_LABELS[item.category] ?? item.category}
                            </span>
                          </div>
                          <p className="text-slate-700">{item.note}</p>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleDeleteConductNote(item.id)}
                          aria-label="Delete conduct note"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          ) : null}

          {/* TAB 3: Pupil & Guardian Directory */}
          {activeTab === 'directory' ? (
            <section className="grid gap-4 md:grid-cols-2">
              {homeroom.pupils.map((pupil) => (
                <article
                  key={pupil.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{pupil.name}</h3>
                      <p className="text-slate-500">
                        {pupil.profile?.studentNumber ?? 'No Student Number'} · {pupil.email}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                      <Home className="h-3 w-3" />
                      {pupil.profile?.scholarType === 'BOARDING'
                        ? `Boarding (${pupil.profile?.boardingHouse ?? 'Hostel'})`
                        : 'Day Scholar'}
                    </span>
                  </div>

                  <div className="mt-3 grid gap-1.5 rounded-xl bg-slate-50 p-3 text-slate-700">
                    <p className="font-semibold text-slate-900">
                      Guardian: {pupil.profile?.guardianName ?? 'Not recorded'}
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-slate-400" />
                      {pupil.profile?.guardianPhone ?? 'No phone on file'}
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5 text-slate-400" />
                      {pupil.profile?.guardianEmail ?? 'No email on file'}
                    </p>
                    {pupil.profile?.emergencyContact ? (
                      <p className="flex items-center gap-1.5 text-rose-800">
                        <ShieldAlert className="h-3.5 w-3.5 text-rose-500" />
                        Emergency: {pupil.profile.emergencyContact}
                      </p>
                    ) : null}
                  </div>
                </article>
              ))}
            </section>
          ) : null}

          {/* TAB 4: Termly Remarks + AI Draft */}
          {activeTab === 'remarks' ? (
            <section className="space-y-4">
              {remarkAiError ? (
                <AIErrorBanner
                  errorCode={remarkAiError.code}
                  message={remarkAiError.message}
                  onRetry={() => void handleDraftRemarkWithAI(remarkAiError.studentId)}
                />
              ) : null}

              {reportCards.map((card) => {
                const sid = card.student.id;
                const status = remarkStatusByStudent[sid];
                const isSaving = savingStudentId === sid;
                const isDrafting = draftingStudentId === sid;
                return (
                  <div
                    key={sid}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {card.student.name}{' '}
                          <span className="font-normal text-xs text-slate-500">
                            ({card.student.studentNumber ?? 'No ID'})
                          </span>
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          Avg: <span className="font-semibold">{formatPct(card.summary.overallAverage)}</span> ·
                          ZIMSEC: <span className="font-semibold">{card.summary.overallZimsecGrade.label}</span> ·
                          Attendance: <span className="font-semibold">{formatPct(card.summary.overallAttendanceRate)}</span> ·
                          Conduct Points: <span className="font-semibold">{card.conductSummary.totalPoints}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleDraftRemarkWithAI(sid)}
                          disabled={Boolean(draftingStudentId)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          {isDrafting ? 'Drafting...' : 'Draft with AI'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveRemark(sid)}
                          disabled={isSaving}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          {isSaving ? 'Saving...' : 'Save Remark'}
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={remarkDrafts[sid] ?? ''}
                      onChange={(e) =>
                        setRemarkDrafts((prev) => ({ ...prev, [sid]: e.target.value }))
                      }
                      placeholder="Enter Class Teacher termly comment or click Draft with AI..."
                      aria-label={`Class teacher remark for ${card.student.name}`}
                      className="mt-3 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />

                    {status ? (
                      <p
                        className={`mt-1.5 text-[11px] font-medium ${
                          status.type === 'error' ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {status.message}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
