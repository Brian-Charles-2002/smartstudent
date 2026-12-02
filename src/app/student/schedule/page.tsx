'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CalendarClock, RefreshCw } from 'lucide-react';
import {
  WeeklyTimetableGrid,
  type TimetableSlotItem,
} from '@/components/WeeklyTimetableGrid';
import { readApiJson } from '@/lib/admin/formatters';

interface StudentScheduleResponse {
  slots?: TimetableSlotItem[];
  activeTerm?: {
    id: string;
    name: string;
    startDate: string;
    endDate: string;
    isActive: boolean;
  } | null;
  error?: string;
}

export default function StudentSchedulePage() {
  const [slots, setSlots] = useState<TimetableSlotItem[]>([]);
  const [activeTerm, setActiveTerm] = useState<StudentScheduleResponse['activeTerm']>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSchedule = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/student/schedule', { cache: 'no-store' });
      const json = await readApiJson<StudentScheduleResponse>(response);
      if (!response.ok) {
        setError(json.error ?? 'Failed to load your weekly timetable.');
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              My Weekly Timetable
            </h1>
            {activeTerm ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                {activeTerm.name}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Monday–Saturday lesson periods, assigned classrooms, and subject teachers for your active enrollments.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadSchedule()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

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
            Timetable slots for your enrolled Class Subjects will appear here once scheduled by the school administration.
          </p>
        </div>
      ) : (
        <WeeklyTimetableGrid slots={slots} roleView="STUDENT" />
      )}
    </div>
  );
}
