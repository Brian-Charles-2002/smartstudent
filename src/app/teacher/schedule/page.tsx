'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CalendarClock, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  WeeklyTimetableGrid,
  type TimetableSlotItem,
} from '@/components/WeeklyTimetableGrid';
import type { TermSummary } from '@/components/teacher/types';
import { readApiJson } from '@/lib/admin/formatters';

interface TeacherScheduleResponse {
  slots?: TimetableSlotItem[];
  activeTerm?: TermSummary | null;
  error?: string;
}

export default function TeacherSchedulePage() {
  const [slots, setSlots] = useState<TimetableSlotItem[]>([]);
  const [activeTerm, setActiveTerm] = useState<TermSummary | null>(null);
  const [filter, setFilter] = useState<'ALL' | 'OWNED' | 'RELIEF'>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSchedule = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/teacher/schedule', { cache: 'no-store' });
      const json = await readApiJson<TeacherScheduleResponse>(response);
      if (!response.ok) {
        setError(json.error ?? 'Failed to load weekly timetable.');
        return;
      }
      setSlots(Array.isArray(json.slots) ? json.slots : []);
      setActiveTerm(json.activeTerm ?? null);
    } catch {
      setError('Unable to reach the server while loading your timetable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  const ownedCount = slots.filter((s) => !s.isReliefCoverage).length;
  const reliefCount = slots.filter((s) => Boolean(s.isReliefCoverage)).length;
  const filteredSlots = slots.filter((slot) => {
    if (filter === 'OWNED') return !slot.isReliefCoverage;
    if (filter === 'RELIEF') return Boolean(slot.isReliefCoverage);
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Weekly Teaching Timetable
            </h1>
            {activeTerm ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                {activeTerm.name}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Monday–Saturday teaching periods across your assigned Class Subjects and active Relief Coverage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setFilter('ALL')}
              className={`rounded-lg px-2.5 py-1 transition ${
                filter === 'ALL'
                  ? 'bg-white text-indigo-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({slots.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('OWNED')}
              className={`rounded-lg px-2.5 py-1 transition ${
                filter === 'OWNED'
                  ? 'bg-white text-indigo-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              My Subjects ({ownedCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('RELIEF')}
              className={`rounded-lg px-2.5 py-1 transition ${
                filter === 'RELIEF'
                  ? 'bg-white text-amber-800 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Relief Coverage ({reliefCount})
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadSchedule()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {reliefCount > 0 ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <ShieldCheck className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            You currently have <strong>{reliefCount}</strong> active Relief Coverage period
            {reliefCount === 1 ? '' : 's'} assigned for today&apos;s approved leave dates.
          </span>
        </div>
      ) : null}

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="h-4 w-4 text-rose-600" />
            <span>{error}</span>
          </div>
        </div>
      ) : loading && slots.length === 0 ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="h-64 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
      ) : slots.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <CalendarClock className="mx-auto h-10 w-10 text-slate-300" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            No timetable periods scheduled
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            No active-term timetable slots are currently scheduled for your Class Subjects or Relief Coverage.
          </p>
        </div>
      ) : (
        <WeeklyTimetableGrid slots={filteredSlots} roleView="TEACHER" />
      )}
    </div>
  );
}
