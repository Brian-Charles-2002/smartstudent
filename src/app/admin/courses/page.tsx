'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Edit3,
  Plus,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

interface TermRow {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  _count: {
    courses: number;
  };
}

interface SimpleUser {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
}

interface EnrollmentRow {
  id: string;
  studentId: string;
  status: string;
  enrolledAt: string;
  student: SimpleUser;
}

interface CourseRow {
  id: string;
  code: string;
  title: string;
  department: string;
  description: string;
  termId: string;
  teacherId: string;
  term: {
    id: string;
    name: string;
    isActive: boolean;
    startDate: string;
    endDate: string;
  };
  teacher: SimpleUser;
  enrollments: EnrollmentRow[];
  activeEnrollmentCount: number;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function AdminCoursesPage() {
  const [terms, setTerms] = useState<TermRow[]>([]);
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [teachers, setTeachers] = useState<SimpleUser[]>([]);
  const [students, setStudents] = useState<SimpleUser[]>([]);
  const [selectedTermId, setSelectedTermId] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Term creation modal
  const [termModalOpen, setTermModalOpen] = useState(false);
  const [termName, setTermName] = useState('');
  const [termStart, setTermStart] = useState('');
  const [termEnd, setTermEnd] = useState('');
  const [termActive, setTermActive] = useState(false);
  const [termSubmitting, setTermSubmitting] = useState(false);
  const [termError, setTermError] = useState<string | null>(null);
  const [activatingTermId, setActivatingTermId] = useState<string | null>(null);

  // Course creation modal
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [courseCode, setCourseCode] = useState('');
  const [courseTitle, setCourseTitle] = useState('');
  const [courseDept, setCourseDept] = useState('');
  const [courseDesc, setCourseDesc] = useState('');
  const [courseTermId, setCourseTermId] = useState('');
  const [courseTeacherId, setCourseTeacherId] = useState('');
  const [courseSubmitting, setCourseSubmitting] = useState(false);
  const [courseError, setCourseError] = useState<string | null>(null);

  // Course edit modal
  const [editingCourse, setEditingCourse] = useState<CourseRow | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editDept, setEditDept] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editTermId, setEditTermId] = useState('');
  const [editTeacherId, setEditTeacherId] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Roster drawer/modal
  const [rosterCourseId, setRosterCourseId] = useState<string | null>(null);
  const [enrollStudentId, setEnrollStudentId] = useState('');
  const [rosterSubmitting, setRosterSubmitting] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const courseQuery =
        selectedTermId !== 'ALL' ? `?termId=${encodeURIComponent(selectedTermId)}` : '';

      const [termsRes, coursesRes, teachersRes, studentsRes] = await Promise.all([
        fetch('/api/admin/terms', { cache: 'no-store' }),
        fetch(`/api/admin/courses${courseQuery}`, { cache: 'no-store' }),
        fetch('/api/admin/users?role=TEACHER&isActive=true', { cache: 'no-store' }),
        fetch('/api/admin/users?role=STUDENT&isActive=true', { cache: 'no-store' }),
      ]);

      const [termsJson, coursesJson, teachersJson, studentsJson] = (await Promise.all([
        termsRes.json().catch(() => ({})),
        coursesRes.json().catch(() => ({})),
        teachersRes.json().catch(() => ({})),
        studentsRes.json().catch(() => ({})),
      ])) as [
        { terms?: TermRow[]; error?: string },
        { courses?: CourseRow[]; error?: string },
        { users?: SimpleUser[] },
        { users?: SimpleUser[] },
      ];

      if (!termsRes.ok || !coursesRes.ok) {
        setBanner({
          type: 'error',
          message: termsJson.error ?? coursesJson.error ?? 'Failed to load terms and courses.',
        });
        return;
      }

      const loadedTerms = termsJson.terms ?? [];
      const loadedTeachers = teachersJson.users ?? [];
      setTerms(loadedTerms);
      setCourses(coursesJson.courses ?? []);
      setTeachers(loadedTeachers);
      setStudents(studentsJson.users ?? []);

      if (loadedTerms.length > 0) {
        const active = loadedTerms.find((t) => t.isActive) ?? loadedTerms[0];
        setCourseTermId((prev) => prev || active.id);
      }
      if (loadedTeachers.length > 0) {
        setCourseTeacherId((prev) => prev || loadedTeachers[0].id);
      }
    } catch {
      setBanner({
        type: 'error',
        message: 'Network error while loading terms and courses.',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedTermId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const rosterCourse = courses.find((c) => c.id === rosterCourseId) ?? null;

  async function handleCreateTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTermError(null);
    setTermSubmitting(true);

    try {
      const response = await fetch('/api/admin/terms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: termName.trim(),
          startDate: termStart,
          endDate: termEnd,
          isActive: termActive,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        term?: TermRow;
        error?: string;
      };
      if (!response.ok) {
        setTermError(json.error ?? 'Failed to create term.');
        return;
      }

      setTermModalOpen(false);
      setTermName('');
      setTermStart('');
      setTermEnd('');
      setTermActive(false);
      setBanner({
        type: 'success',
        message: `Created term "${json.term?.name ?? termName}".`,
      });
      await loadAll();
    } catch {
      setTermError('Network error while creating term.');
    } finally {
      setTermSubmitting(false);
    }
  }

  async function handleActivateTerm(term: TermRow) {
    setActivatingTermId(term.id);
    setBanner(null);

    try {
      const response = await fetch(`/api/admin/terms/${term.id}/activate`, {
        method: 'POST',
      });
      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setBanner({ type: 'error', message: json.error ?? 'Failed to activate term.' });
        return;
      }
      setBanner({ type: 'success', message: `Term "${term.name}" is now active.` });
      await loadAll();
    } catch {
      setBanner({ type: 'error', message: 'Network error while activating term.' });
    } finally {
      setActivatingTermId(null);
    }
  }

  async function handleCreateCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCourseError(null);
    setCourseSubmitting(true);

    try {
      const response = await fetch('/api/admin/courses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: courseCode.trim(),
          title: courseTitle.trim(),
          department: courseDept.trim(),
          description: courseDesc.trim(),
          termId: courseTermId,
          teacherId: courseTeacherId,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        course?: CourseRow;
        error?: string;
      };
      if (!response.ok) {
        setCourseError(json.error ?? 'Failed to create course.');
        return;
      }

      setCourseModalOpen(false);
      setCourseCode('');
      setCourseTitle('');
      setCourseDept('');
      setCourseDesc('');
      setBanner({
        type: 'success',
        message: `Created course ${json.course?.code ?? courseCode}.`,
      });
      await loadAll();
    } catch {
      setCourseError('Network error while creating course.');
    } finally {
      setCourseSubmitting(false);
    }
  }

  function openEditCourse(course: CourseRow) {
    setEditingCourse(course);
    setEditCode(course.code);
    setEditTitle(course.title);
    setEditDept(course.department);
    setEditDesc(course.description);
    setEditTermId(course.termId);
    setEditTeacherId(course.teacherId);
    setEditError(null);
  }

  async function handleEditCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingCourse) return;
    setEditError(null);
    setEditSubmitting(true);

    try {
      const response = await fetch(`/api/admin/courses/${editingCourse.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: editCode.trim(),
          title: editTitle.trim(),
          department: editDept.trim(),
          description: editDesc.trim(),
          termId: editTermId,
          teacherId: editTeacherId,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        course?: CourseRow;
        error?: string;
      };
      if (!response.ok) {
        setEditError(json.error ?? 'Failed to update course.');
        return;
      }

      setEditingCourse(null);
      setBanner({
        type: 'success',
        message: `Updated course ${json.course?.code ?? editCode}.`,
      });
      await loadAll();
    } catch {
      setEditError('Network error while updating course.');
    } finally {
      setEditSubmitting(false);
    }
  }

  function openRosterModal(course: CourseRow) {
    setRosterCourseId(course.id);
    setRosterError(null);
    const enrolledIds = new Set(course.enrollments.map((e) => e.studentId));
    const firstAvailable = students.find((s) => !enrolledIds.has(s.id));
    setEnrollStudentId(firstAvailable?.id ?? '');
  }

  async function handleEnrollStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rosterCourse || !enrollStudentId) return;
    setRosterError(null);
    setRosterSubmitting(true);

    try {
      const response = await fetch('/api/admin/enrollments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId: rosterCourse.id,
          studentId: enrollStudentId,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setRosterError(json.error ?? 'Failed to enroll student.');
        return;
      }
      setEnrollStudentId('');
      await loadAll();
    } catch {
      setRosterError('Network error while enrolling student.');
    } finally {
      setRosterSubmitting(false);
    }
  }

  async function handleDropEnrollment(enrollmentId: string) {
    setRosterError(null);
    setRosterSubmitting(true);

    try {
      const response = await fetch(`/api/admin/enrollments/${enrollmentId}`, {
        method: 'DELETE',
      });
      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setRosterError(json.error ?? 'Failed to drop student.');
        return;
      }
      await loadAll();
    } catch {
      setRosterError('Network error while dropping student.');
    } finally {
      setRosterSubmitting(false);
    }
  }

  const availableStudentsForRoster = rosterCourse
    ? students.filter(
        (s) => !rosterCourse.enrollments.some((enrollment) => enrollment.studentId === s.id)
      )
    : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Terms, Courses &amp; Enrollments
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure academic terms, assign course instructors, and manage student rosters.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setTermError(null);
              setTermModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Calendar className="h-4 w-4 text-slate-500" />
            New Term
          </button>
          <button
            type="button"
            onClick={() => {
              setCourseError(null);
              setCourseModalOpen(true);
            }}
            disabled={terms.length === 0 || teachers.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            New Course
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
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

      {/* Academic Terms Section */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Academic Terms</h2>
            <p className="text-xs text-slate-500">
              Only one term can be active at a time. Dashboards and AI insights scope to the active
              term.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1].map((idx) => (
              <div key={idx} className="h-24 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : terms.length === 0 ? (
          <p className="text-sm text-slate-500">No academic terms created yet.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {terms.map((term) => (
              <div
                key={term.id}
                className={`flex flex-col justify-between rounded-xl border p-4 ${
                  term.isActive
                    ? 'border-emerald-300 bg-emerald-50/40'
                    : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">{term.name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatDate(term.startDate)} – {formatDate(term.endDate)}
                    </p>
                  </div>
                  {term.isActive ? (
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                      Active
                    </span>
                  ) : (
                    <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                      Inactive
                    </span>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-slate-200/70 pt-3">
                  <span className="text-xs text-slate-600">{term._count.courses} courses</span>
                  {!term.isActive ? (
                    <button
                      type="button"
                      disabled={activatingTermId === term.id}
                      onClick={() => void handleActivateTerm(term)}
                      className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                    >
                      {activatingTermId === term.id ? 'Activating...' : 'Set Active'}
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-emerald-700">Current Scope</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Courses Section */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">Course Catalog &amp; Rosters</h2>
          </div>

          <select
            value={selectedTermId}
            onChange={(e) => setSelectedTermId(e.target.value)}
            aria-label="Filter courses by term"
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Terms</option>
            {terms.map((term) => (
              <option key={term.id} value={term.id}>
                {term.name} {term.isActive ? '(Active)' : ''}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="h-14 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : courses.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No courses found for the selected term.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Course</th>
                  <th className="px-5 py-3">Department</th>
                  <th className="px-5 py-3">Term</th>
                  <th className="px-5 py-3">Assigned Teacher</th>
                  <th className="px-5 py-3 text-right">Enrolled</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {courses.map((course) => (
                  <tr key={course.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">
                        {course.code} — {course.title}
                      </p>
                      {course.description ? (
                        <p className="mt-0.5 line-clamp-1 max-w-md text-xs text-slate-500">
                          {course.description}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{course.department}</td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          course.term.isActive
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {course.term.name}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="text-xs font-semibold text-slate-800">{course.teacher.name}</p>
                      <p className="text-[11px] text-slate-500">{course.teacher.email}</p>
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs font-semibold text-slate-900">
                      {course.activeEnrollmentCount}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditCourse(course)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => openRosterModal(course)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Users className="h-3.5 w-3.5" />
                          Roster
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

      {/* New Term Modal */}
      {termModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Create Academic Term</h2>
              <button
                type="button"
                onClick={() => setTermModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTerm} className="mt-4 space-y-4">
              {termError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {termError}
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-semibold text-slate-700">Term Name</label>
                <input
                  type="text"
                  required
                  value={termName}
                  onChange={(e) => setTermName(e.target.value)}
                  placeholder="Spring 2027"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Start Date</label>
                  <input
                    type="date"
                    required
                    value={termStart}
                    onChange={(e) => setTermStart(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">End Date</label>
                  <input
                    type="date"
                    required
                    value={termEnd}
                    onChange={(e) => setTermEnd(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={termActive}
                  onChange={(e) => setTermActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                Activate this term immediately
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTermModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={termSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {termSubmitting ? 'Creating...' : 'Create Term'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* New Course Modal */}
      {courseModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Create Course</h2>
              <button
                type="button"
                onClick={() => setCourseModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCourse} className="mt-4 space-y-4">
              {courseError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {courseError}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Course Code</label>
                  <input
                    type="text"
                    required
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value)}
                    placeholder="CS-301"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Department</label>
                  <input
                    type="text"
                    required
                    value={courseDept}
                    onChange={(e) => setCourseDept(e.target.value)}
                    placeholder="Computer Science"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Course Title</label>
                <input
                  type="text"
                  required
                  value={courseTitle}
                  onChange={(e) => setCourseTitle(e.target.value)}
                  placeholder="Distributed Systems"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Term</label>
                  <select
                    required
                    value={courseTermId}
                    onChange={(e) => setCourseTermId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {terms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.isActive ? '(Active)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Teacher</label>
                  <select
                    required
                    value={courseTeacherId}
                    onChange={(e) => setCourseTeacherId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Description</label>
                <textarea
                  rows={2}
                  value={courseDesc}
                  onChange={(e) => setCourseDesc(e.target.value)}
                  placeholder="Syllabus overview and learning outcomes..."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCourseModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={courseSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {courseSubmitting ? 'Creating...' : 'Create Course'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Edit Course Modal */}
      {editingCourse ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                Edit Course ({editingCourse.code})
              </h2>
              <button
                type="button"
                onClick={() => setEditingCourse(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleEditCourse} className="mt-4 space-y-4">
              {editError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {editError}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Course Code</label>
                  <input
                    type="text"
                    required
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Department</label>
                  <input
                    type="text"
                    required
                    value={editDept}
                    onChange={(e) => setEditDept(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Course Title</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Term</label>
                  <select
                    required
                    value={editTermId}
                    onChange={(e) => setEditTermId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {terms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.isActive ? '(Active)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Assigned Teacher
                  </label>
                  <select
                    required
                    value={editTeacherId}
                    onChange={(e) => setEditTeacherId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {!teachers.some((t) => t.id === editingCourse.teacherId) ? (
                      <option value={editingCourse.teacherId}>
                        {editingCourse.teacher.name} (Inactive)
                      </option>
                    ) : null}
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  {!teachers.some((t) => t.id === editingCourse.teacherId) ? (
                    <p className="mt-1 text-[11px] text-amber-700">
                      Current teacher is inactive. Keep as-is for metadata edits or choose an active
                      teacher to reassign.
                    </p>
                  ) : null}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Description</label>
                <textarea
                  rows={2}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCourse(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {editSubmitting ? 'Saving...' : 'Save Course'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Roster / Enrollment Modal */}
      {rosterCourse ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {rosterCourse.code} — Student Roster
                </h2>
                <p className="text-xs text-slate-500">
                  {rosterCourse.title} · {rosterCourse.term.name} ·{' '}
                  {rosterCourse.activeEnrollmentCount} enrolled
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRosterCourseId(null)}
                aria-label="Close roster"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6">
              {rosterError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {rosterError}
                </div>
              ) : null}

              <form onSubmit={handleEnrollStudent} className="flex flex-col gap-2 sm:flex-row">
                <select
                  value={enrollStudentId}
                  onChange={(e) => setEnrollStudentId(e.target.value)}
                  aria-label="Select student to enroll"
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">
                    {availableStudentsForRoster.length === 0
                      ? 'All active students are enrolled'
                      : 'Select an active student to enroll...'}
                  </option>
                  {availableStudentsForRoster.map((student) => (
                    <option key={student.id} value={student.id}>
                      {student.name} ({student.email})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={!enrollStudentId || rosterSubmitting}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  Enroll
                </button>
              </form>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {rosterCourse.enrollments.length === 0 ? (
                  <p className="p-6 text-center text-sm text-slate-500">
                    No active students enrolled in this course yet.
                  </p>
                ) : (
                  rosterCourse.enrollments.map((enrollment) => (
                    <div
                      key={enrollment.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {enrollment.student.name}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {enrollment.student.email}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={rosterSubmitting}
                        onClick={() => void handleDropEnrollment(enrollment.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <UserMinus className="h-3.5 w-3.5" />
                        Drop
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
