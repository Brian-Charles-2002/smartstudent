'use client';

import Link from 'next/link';
import { Clock, MapPin, ShieldCheck, UserCheck } from 'lucide-react';

export const TIMETABLE_DAYS: ReadonlyArray<{ day: number; label: string; short: string }> = [
  { day: 1, label: 'Monday', short: 'Mon' },
  { day: 2, label: 'Tuesday', short: 'Tue' },
  { day: 3, label: 'Wednesday', short: 'Wed' },
  { day: 4, label: 'Thursday', short: 'Thu' },
  { day: 5, label: 'Friday', short: 'Fri' },
  { day: 6, label: 'Saturday', short: 'Sat' },
];

export interface TimetableSlotItem {
  id: string;
  courseId: string;
  roomId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isReliefCoverage?: boolean;
  course: {
    id: string;
    code: string;
    title: string;
    subjectName?: string;
    department: string;
    teacher?: { id: string; name: string; email: string } | null;
    schoolClass?: {
      id: string;
      name: string;
      division: string;
      level: string;
      stream: string;
    } | null;
  };
  room: {
    id: string;
    code: string;
    name: string;
    building: string;
    capacity: number;
  };
}

export function WeeklyTimetableGrid({
  slots,
  roleView,
}: {
  slots: TimetableSlotItem[];
  roleView: 'TEACHER' | 'STUDENT';
}) {
  const courseLinkPrefix = roleView === 'TEACHER' ? '/teacher/courses' : '/student/courses';

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
      {TIMETABLE_DAYS.map((dayInfo) => {
        const daySlots = slots
          .filter((slot) => slot.dayOfWeek === dayInfo.day)
          .sort((a, b) => a.startTime.localeCompare(b.startTime));

        return (
          <section
            key={dayInfo.day}
            className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs"
          >
            <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-3 rounded-t-2xl">
              <h2 className="text-sm font-bold text-slate-900">{dayInfo.label}</h2>
              <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                {daySlots.length} {daySlots.length === 1 ? 'period' : 'periods'}
              </span>
            </header>

            <div className="flex-1 space-y-2.5 p-3">
              {daySlots.length === 0 ? (
                <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 text-center text-xs text-slate-400">
                  No scheduled periods
                </div>
              ) : (
                daySlots.map((slot) => {
                  const isRelief = Boolean(slot.isReliefCoverage);
                  return (
                    <article
                      key={slot.id}
                      className={`rounded-xl border p-3 transition hover:shadow-xs ${
                        isRelief
                          ? 'border-amber-200 bg-amber-50/40'
                          : 'border-slate-200/90 bg-slate-50/50 hover:border-indigo-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                          <Clock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                          {slot.startTime} – {slot.endTime}
                        </span>
                        <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                          {slot.course.code}
                        </span>
                      </div>

                      {isRelief ? (
                        <div className="mt-1.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900 ring-1 ring-inset ring-amber-300">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            Relief Coverage
                          </span>
                        </div>
                      ) : null}

                      <Link
                        href={`${courseLinkPrefix}/${slot.course.id}`}
                        className="mt-1.5 block text-sm font-bold text-slate-900 hover:text-indigo-700"
                      >
                        {slot.course.subjectName || slot.course.title}
                      </Link>

                      {slot.course.schoolClass?.name ? (
                        <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                          {slot.course.schoolClass.name}
                        </p>
                      ) : null}

                      <div className="mt-2 space-y-1 border-t border-slate-200/70 pt-2 text-[11px] text-slate-600">
                        <p className="flex items-center gap-1">
                          <MapPin className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                          <span className="truncate">
                            {slot.room.code} · {slot.room.name}
                          </span>
                        </p>
                        {slot.course.teacher?.name ? (
                          <p className="flex items-center gap-1">
                            <UserCheck className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                            <span className="truncate">
                              {roleView === 'TEACHER' && isRelief
                                ? `Covering for ${slot.course.teacher.name}`
                                : slot.course.teacher.name}
                            </span>
                          </p>
                        ) : null}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
