'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Plus,
  Trash2,
  X,
} from 'lucide-react';

const DAYS: Array<{ day: number; label: string; short: string }> = [
  { day: 1, label: 'Monday', short: 'Mon' },
  { day: 2, label: 'Tuesday', short: 'Tue' },
  { day: 3, label: 'Wednesday', short: 'Wed' },
  { day: 4, label: 'Thursday', short: 'Thu' },
  { day: 5, label: 'Friday', short: 'Fri' },
  { day: 6, label: 'Saturday', short: 'Sat' },
];

interface RoomRow {
  id: string;
  code: string;
  name: string;
  building: string;
  capacity: number;
  isActive: boolean;
  activeSlotCount: number;
}

interface TermOption {
  id: string;
  name: string;
  isActive: boolean;
}

interface CourseOption {
  id: string;
  code: string;
  title: string;
  termId: string;
  teacherId: string;
  term: { id: string; name: string; isActive: boolean };
  teacher: { id: string; name: string };
  schoolClass: { id: string; name: string } | null;
  activeEnrollmentCount: number;
}

interface TeacherOption {
  id: string;
  name: string;
  email: string;
}

interface ScheduleSlotRow {
  id: string;
  courseId: string;
  roomId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  course: {
    id: string;
    code: string;
    title: string;
    subjectName: string;
    department: string;
    termId: string;
    teacherId: string;
    term: { id: string; name: string; isActive: boolean };
    teacher: { id: string; name: string; email: string };
    schoolClass: { id: string; name: string; division: string; level: string; stream: string } | null;
  };
  room: {
    id: string;
    code: string;
    name: string;
    building: string;
    capacity: number;
    isActive: boolean;
  };
}

export default function AdminSchedulePage() {
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [slots, setSlots] = useState<ScheduleSlotRow[]>([]);
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterTermId, setFilterTermId] = useState('');
  const [filterRoomId, setFilterRoomId] = useState('');
  const [filterTeacherId, setFilterTeacherId] = useState('');
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    code?: string;
    message: string;
  } | null>(null);

  // Add Slot Modal
  const [slotModalOpen, setSlotModalOpen] = useState(false);
  const [slotCourseId, setSlotCourseId] = useState('');
  const [slotRoomId, setSlotRoomId] = useState('');
  const [slotDay, setSlotDay] = useState('1');
  const [slotStart, setSlotStart] = useState('08:00');
  const [slotEnd, setSlotEnd] = useState('09:00');
  const [slotSubmitting, setSlotSubmitting] = useState(false);
  const [slotError, setSlotError] = useState<{ code?: string; message: string } | null>(null);
  const [deletingSlotId, setDeletingSlotId] = useState<string | null>(null);

  // Create / Edit Room Modal
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomRow | null>(null);
  const [roomCode, setRoomCode] = useState('');
  const [roomName, setRoomName] = useState('');
  const [roomBuilding, setRoomBuilding] = useState('');
  const [roomCapacity, setRoomCapacity] = useState('40');
  const [roomActive, setRoomActive] = useState(true);
  const [roomSubmitting, setRoomSubmitting] = useState(false);
  const [roomError, setRoomError] = useState<{ code?: string; message: string } | null>(null);
  const [togglingRoomId, setTogglingRoomId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const scheduleParams = new URLSearchParams();
      if (filterTermId) scheduleParams.set('termId', filterTermId);
      if (filterRoomId) scheduleParams.set('roomId', filterRoomId);
      if (filterTeacherId) scheduleParams.set('teacherId', filterTeacherId);
      const scheduleQs = scheduleParams.toString();

      const [roomsRes, slotsRes, termsRes, coursesRes, teachersRes] = await Promise.all([
        fetch('/api/admin/rooms', { cache: 'no-store' }),
        fetch(`/api/admin/schedule${scheduleQs ? `?${scheduleQs}` : ''}`, {
          cache: 'no-store',
        }),
        fetch('/api/admin/terms', { cache: 'no-store' }),
        fetch('/api/admin/courses', { cache: 'no-store' }),
        fetch('/api/admin/users?role=TEACHER&isActive=true', { cache: 'no-store' }),
      ]);

      const [roomsJson, slotsJson, termsJson, coursesJson, teachersJson] = (await Promise.all([
        roomsRes.json().catch(() => ({})),
        slotsRes.json().catch(() => ({})),
        termsRes.json().catch(() => ({})),
        coursesRes.json().catch(() => ({})),
        teachersRes.json().catch(() => ({})),
      ])) as [
        { rooms?: RoomRow[]; error?: string },
        { slots?: ScheduleSlotRow[]; error?: string },
        { terms?: TermOption[]; error?: string },
        { courses?: CourseOption[]; error?: string },
        { users?: TeacherOption[] },
      ];

      if (!roomsRes.ok || !slotsRes.ok) {
        setBanner({
          type: 'error',
          message: roomsJson.error ?? slotsJson.error ?? 'Failed to load timetable and rooms.',
        });
        return;
      }

      const loadedRooms = roomsJson.rooms ?? [];
      const loadedTerms = termsJson.terms ?? [];
      const loadedCourses = coursesJson.courses ?? [];

      setRooms(loadedRooms);
      setSlots(slotsJson.slots ?? []);
      setTerms(loadedTerms);
      setCourses(loadedCourses);
      setTeachers(teachersJson.users ?? []);

      const activeCourses = loadedCourses.filter((c) => c.term.isActive);
      if (activeCourses.length > 0) {
        setSlotCourseId((prev) => prev || activeCourses[0].id);
      }
      const activeRooms = loadedRooms.filter((r) => r.isActive);
      if (activeRooms.length > 0) {
        setSlotRoomId((prev) => prev || activeRooms[0].id);
      }
    } catch {
      setBanner({
        type: 'error',
        message: 'Network error while loading timetable and rooms.',
      });
    } finally {
      setLoading(false);
    }
  }, [filterTermId, filterRoomId, filterTeacherId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeTermCourses = courses.filter((c) => c.term.isActive);
  const activeRooms = rooms.filter((r) => r.isActive);

  function openCreateRoomModal() {
    setEditingRoom(null);
    setRoomCode('');
    setRoomName('');
    setRoomBuilding('');
    setRoomCapacity('40');
    setRoomActive(true);
    setRoomError(null);
    setRoomModalOpen(true);
  }

  function openEditRoomModal(room: RoomRow) {
    setEditingRoom(room);
    setRoomCode(room.code);
    setRoomName(room.name);
    setRoomBuilding(room.building);
    setRoomCapacity(String(room.capacity));
    setRoomActive(room.isActive);
    setRoomError(null);
    setRoomModalOpen(true);
  }

  async function handleSaveRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRoomError(null);
    setRoomSubmitting(true);

    try {
      const parsedCap = Number.parseInt(roomCapacity, 10);
      const endpoint = editingRoom ? `/api/admin/rooms/${editingRoom.id}` : '/api/admin/rooms';
      const method = editingRoom ? 'PATCH' : 'POST';

      const response = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: roomCode.trim(),
          name: roomName.trim(),
          building: roomBuilding.trim(),
          capacity: Number.isFinite(parsedCap) ? parsedCap : 35,
          isActive: roomActive,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        room?: RoomRow;
        error?: string;
        code?: string;
      };
      if (!response.ok) {
        setRoomError({ code: json.code, message: json.error ?? 'Failed to save room.' });
        return;
      }

      setRoomModalOpen(false);
      setBanner({
        type: 'success',
        message: `${editingRoom ? 'Updated' : 'Created'} room ${json.room?.code ?? roomCode}.`,
      });
      await loadAll();
    } catch {
      setRoomError({ message: 'Network error while saving room.' });
    } finally {
      setRoomSubmitting(false);
    }
  }

  async function handleToggleRoomActive(room: RoomRow) {
    setTogglingRoomId(room.id);
    setBanner(null);
    try {
      const response = await fetch(`/api/admin/rooms/${room.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !room.isActive }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        room?: RoomRow;
        error?: string;
        code?: string;
      };
      if (!response.ok) {
        setBanner({
          type: 'error',
          code: json.code,
          message: json.error ?? 'Could not update room status.',
        });
        return;
      }
      setBanner({
        type: 'success',
        message: `Room ${room.code} is now ${json.room?.isActive ? 'active' : 'inactive'}.`,
      });
      await loadAll();
    } catch {
      setBanner({ type: 'error', message: 'Network error while updating room status.' });
    } finally {
      setTogglingRoomId(null);
    }
  }

  async function handleCreateSlot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSlotError(null);
    setSlotSubmitting(true);

    try {
      const response = await fetch('/api/admin/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId: slotCourseId,
          roomId: slotRoomId,
          dayOfWeek: Number.parseInt(slotDay, 10),
          startTime: slotStart,
          endTime: slotEnd,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        slot?: ScheduleSlotRow;
        error?: string;
        code?: string;
      };
      if (!response.ok) {
        setSlotError({
          code: json.code,
          message: json.error ?? 'Failed to schedule timetable slot.',
        });
        return;
      }

      setSlotModalOpen(false);
      setBanner({
        type: 'success',
        message: `Scheduled ${json.slot?.course.code ?? 'subject'} in ${json.slot?.room.code ?? 'room'}.`,
      });
      await loadAll();
    } catch {
      setSlotError({ message: 'Network error while creating timetable slot.' });
    } finally {
      setSlotSubmitting(false);
    }
  }

  async function handleDeleteSlot(slot: ScheduleSlotRow) {
    setDeletingSlotId(slot.id);
    setBanner(null);
    try {
      const response = await fetch(`/api/admin/schedule/${slot.id}`, {
        method: 'DELETE',
      });
      const json = (await response.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
      };
      if (!response.ok) {
        setBanner({
          type: 'error',
          code: json.code,
          message: json.error ?? 'Failed to remove timetable slot.',
        });
        return;
      }
      setBanner({
        type: 'success',
        message: `Removed ${slot.course.code} (${slot.startTime}–${slot.endTime}) slot.`,
      });
      await loadAll();
    } catch {
      setBanner({ type: 'error', message: 'Network error while removing slot.' });
    } finally {
      setDeletingSlotId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Timetable &amp; Rooms Management
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage classrooms, laboratories, and conflict-free Monday–Saturday weekly timetable
            slots.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openCreateRoomModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Building2 className="h-4 w-4 text-slate-500" />
            New Room
          </button>
          <button
            type="button"
            disabled={activeTermCourses.length === 0 || activeRooms.length === 0}
            onClick={() => {
              setSlotError(null);
              setSlotModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Add Timetable Slot
          </button>
        </div>
      </div>

      {/* Banner */}
      {banner ? (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            banner.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {banner.type === 'error' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            )}
            <div>
              <p className="font-medium">{banner.message}</p>
              {banner.code ? (
                <p className="mt-0.5 font-mono text-xs opacity-80">Code: {banner.code}</p>
              ) : null}
            </div>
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

      {/* Timetable Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase">
          <CalendarClock className="h-4 w-4 text-indigo-600" />
          Timetable Filters
        </div>
        <select
          value={filterTermId}
          onChange={(e) => setFilterTermId(e.target.value)}
          aria-label="Filter timetable by term"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">Active Term (Default)</option>
          {terms.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} {t.isActive ? '(Active)' : ''}
            </option>
          ))}
        </select>
        <select
          value={filterRoomId}
          onChange={(e) => setFilterRoomId(e.target.value)}
          aria-label="Filter timetable by room"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Rooms</option>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.code} — {r.name}
            </option>
          ))}
        </select>
        <select
          value={filterTeacherId}
          onChange={(e) => setFilterTeacherId(e.target.value)}
          aria-label="Filter timetable by teacher"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Teachers</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>

      {/* Mon–Sat Weekly Timetable Grid */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Monday–Saturday Weekly Timetable
            </h2>
            <p className="text-xs text-slate-500">
              Automatic checks enforce room booking, teacher clash, scholar clash, and room
              capacity limits.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
            {slots.length} scheduled slot(s)
          </span>
        </div>

        {loading ? (
          <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
            {DAYS.map((d) => (
              <div key={d.day} className="h-44 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
            {DAYS.map((dayInfo) => {
              const daySlots = slots.filter((s) => s.dayOfWeek === dayInfo.day);
              return (
                <div
                  key={dayInfo.day}
                  className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3.5 py-2.5 rounded-t-xl">
                    <span className="text-xs font-bold text-slate-900">{dayInfo.label}</span>
                    <span className="text-[11px] font-medium text-slate-500">
                      {daySlots.length}
                    </span>
                  </div>
                  <div className="flex-1 space-y-2 p-2.5">
                    {daySlots.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">No periods</p>
                    ) : (
                      daySlots.map((slot) => (
                        <div
                          key={slot.id}
                          className="rounded-lg border border-slate-200 bg-white p-2.5 shadow-2xs"
                        >
                          <div className="flex items-start justify-between gap-1">
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                              {slot.startTime}–{slot.endTime}
                            </span>
                            {slot.course.term.isActive ? (
                              <button
                                type="button"
                                disabled={deletingSlotId === slot.id}
                                onClick={() => void handleDeleteSlot(slot)}
                                aria-label={`Delete ${slot.course.code} slot`}
                                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </div>
                          <p className="mt-1.5 text-xs font-bold text-slate-900">
                            {slot.course.code}
                          </p>
                          <p className="line-clamp-1 text-[11px] text-slate-600">
                            {slot.course.schoolClass?.name ?? slot.course.title}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {slot.course.teacher.name}
                          </p>
                          <p className="mt-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                            Room {slot.room.code} ({slot.room.building})
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Rooms Directory */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">Rooms &amp; Laboratories</h2>
          </div>
          <span className="text-xs text-slate-500">{rooms.length} total rooms</span>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : rooms.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No rooms configured yet.</div>
        ) : (
          <div tabIndex={0} role="region" aria-label="Rooms directory table" className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Room Code</th>
                  <th className="px-5 py-3">Name</th>
                  <th className="px-5 py-3">Block / Building</th>
                  <th className="px-5 py-3 text-right">Capacity</th>
                  <th className="px-5 py-3 text-right">Active Slots</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rooms.map((room) => (
                  <tr key={room.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-900">
                      {room.code}
                    </td>
                    <td className="px-5 py-3.5 text-sm font-medium text-slate-900">{room.name}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{room.building}</td>
                    <td className="px-5 py-3.5 text-right text-xs font-semibold text-slate-900">
                      {room.capacity} seats
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs text-slate-600">
                      {room.activeSlotCount}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          room.isActive
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                            : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
                        }`}
                      >
                        {room.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditRoomModal(room)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={togglingRoomId === room.id}
                          onClick={() => void handleToggleRoomActive(room)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium disabled:opacity-50 ${
                            room.isActive
                              ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          {room.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add Timetable Slot Modal */}
      {slotModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Add Timetable Slot</h2>
              <button
                type="button"
                onClick={() => setSlotModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSlot} className="mt-4 space-y-4">
              {slotError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  <p className="font-semibold">
                    {slotError.code ? `[${slotError.code}] ` : ''}
                    {slotError.message}
                  </p>
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Active-Term Class Subject
                </label>
                <select
                  required
                  value={slotCourseId}
                  onChange={(e) => setSlotCourseId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  {activeTermCourses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.title} ({c.teacher.name} · {c.activeEnrollmentCount} scholars)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Room</label>
                  <select
                    required
                    value={slotRoomId}
                    onChange={(e) => setSlotRoomId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {activeRooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.code} — {r.name} (cap {r.capacity})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Day</label>
                  <select
                    value={slotDay}
                    onChange={(e) => setSlotDay(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {DAYS.map((d) => (
                      <option key={d.day} value={d.day}>
                        {d.label}
                      </option>
                    ))}
                    <option value="7">Sunday</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Start Time (24h)
                  </label>
                  <input
                    type="time"
                    required
                    value={slotStart}
                    onChange={(e) => setSlotStart(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    End Time (24h)
                  </label>
                  <input
                    type="time"
                    required
                    value={slotEnd}
                    onChange={(e) => setSlotEnd(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSlotModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={slotSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {slotSubmitting ? 'Checking Conflicts...' : 'Schedule Slot'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Create / Edit Room Modal */}
      {roomModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editingRoom ? `Edit Room (${editingRoom.code})` : 'Create Room'}
              </h2>
              <button
                type="button"
                onClick={() => setRoomModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRoom} className="mt-4 space-y-4">
              {roomError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {roomError.code ? `[${roomError.code}] ` : ''}
                  {roomError.message}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Room Code</label>
                  <input
                    type="text"
                    required
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value)}
                    placeholder="SCI-LAB-1"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Capacity</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={1000}
                    value={roomCapacity}
                    onChange={(e) => setRoomCapacity(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Room Name</label>
                <input
                  type="text"
                  required
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="Senior Physics Laboratory"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Block / Building
                </label>
                <input
                  type="text"
                  required
                  value={roomBuilding}
                  onChange={(e) => setRoomBuilding(e.target.value)}
                  placeholder="Science Block"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={roomActive}
                  onChange={(e) => setRoomActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                Room is active for scheduling
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRoomModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={roomSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {roomSubmitting ? 'Saving...' : editingRoom ? 'Save Room' : 'Create Room'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
