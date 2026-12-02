'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BookOpen,
  Calendar,
  CheckCircle2,
  Edit3,
  Layers,
  Plus,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { formatShortDate } from '@/lib/admin/formatters';
import { formatGradeLevelLabel, GRADE_LEVELS } from '@/lib/analytics/zimsecGrading';

const LEARNING_AREAS = [
  'Primary Core',
  'Languages',
  'Mathematics',
  'Sciences',
  'Arts & Humanities',
  'Commercials',
  'Technology & Computing',
  'Physical Education & Practicals',
] as const;

interface TermRow {
  id: string;
  name: string;
  academicYear: number;
  termNumber: number;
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
  studentProfile?: {
    studentNumber: string;
    gradeLevel: string;
    scholarType: string;
    academicStatus: string;
  } | null;
}

interface SchoolClassSummary {
  id: string;
  name: string;
  level: string;
  division: string;
  stream: string;
  termId: string;
}

interface SchoolClassRow {
  id: string;
  name: string;
  level: string;
  division: string;
  stream: string;
  termId: string;
  classTeacherId: string;
  capacity: number;
  term: {
    id: string;
    name: string;
    isActive: boolean;
    academicYear: number;
    termNumber: number;
  };
  classTeacher: SimpleUser;
  subjects: Array<{
    id: string;
    code: string;
    title: string;
    subjectName: string;
    department: string;
    isCompulsory: boolean;
    teacherId: string;
  }>;
  placements: Array<{
    id: string;
    schoolClassId: string;
    studentId: string;
    termId: string;
    status: string;
    student: SimpleUser;
  }>;
  activePlacementCount: number;
  subjectCount: number;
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
  subjectName: string;
  department: string;
  description: string;
  termId: string;
  teacherId: string;
  schoolClassId: string | null;
  isCompulsory: boolean;
  term: {
    id: string;
    name: string;
    isActive: boolean;
    startDate: string;
    endDate: string;
  };
  teacher: SimpleUser;
  schoolClass: SchoolClassSummary | null;
  enrollments: EnrollmentRow[];
  activeEnrollmentCount: number;
}

interface PlaceResultSummary {
  placedCount: number;
  enrollmentSummary: {
    compulsorySubjectCount: number;
    enrolledCount: number;
    skippedCount: number;
  };
  skippedStudents: Array<{
    studentId: string;
    studentName: string;
    courseCode: string;
    code: string;
    reason: string;
  }>;
}

interface RolloverSummary {
  mode: string;
  sourceTerm: { id: string; name: string };
  targetTerm: { id: string; name: string };
  summary: {
    clonedClassesCount: number;
    clonedSubjectsCount: number;
    carriedPlacementsCount: number;
    carriedEnrollmentsCount: number;
    promotedStudentsCount: number;
    graduatedStudentsCount: number;
  };
}

export default function AdminCoursesPage() {
  const [terms, setTerms] = useState<TermRow[]>([]);
  const [classes, setClasses] = useState<SchoolClassRow[]>([]);
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [teachers, setTeachers] = useState<SimpleUser[]>([]);
  const [students, setStudents] = useState<SimpleUser[]>([]);
  const [selectedTermId, setSelectedTermId] = useState<string>('ALL');
  const [divisionFilter, setDivisionFilter] = useState<'ALL' | 'PRIMARY' | 'SECONDARY'>('ALL');
  const [classFilterId, setClassFilterId] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Term creation modal
  const [termModalOpen, setTermModalOpen] = useState(false);
  const [termName, setTermName] = useState('');
  const [termAcademicYear, setTermAcademicYear] = useState('2027');
  const [termNumber, setTermNumber] = useState('1');
  const [termStart, setTermStart] = useState('');
  const [termEnd, setTermEnd] = useState('');
  const [termActive, setTermActive] = useState(false);
  const [termSubmitting, setTermSubmitting] = useState(false);
  const [termError, setTermError] = useState<string | null>(null);
  const [activatingTermId, setActivatingTermId] = useState<string | null>(null);

  // Term Rollover & Promotion wizard modal
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const [rolloverMode, setRolloverMode] = useState<'INTRA_YEAR' | 'YEAR_END'>('INTRA_YEAR');
  const [rolloverSourceId, setRolloverSourceId] = useState('');
  const [rolloverTargetMode, setRolloverTargetMode] = useState<'NEW' | 'EXISTING'>('NEW');
  const [rolloverTargetTermId, setRolloverTargetTermId] = useState('');
  const [rolloverNewName, setRolloverNewName] = useState('');
  const [rolloverNewYear, setRolloverNewYear] = useState('2027');
  const [rolloverNewTermNumber, setRolloverNewTermNumber] = useState('1');
  const [rolloverNewStart, setRolloverNewStart] = useState('');
  const [rolloverNewEnd, setRolloverNewEnd] = useState('');
  const [rolloverActivate, setRolloverActivate] = useState(false);
  const [rolloverCloneClasses, setRolloverCloneClasses] = useState(true);
  const [rolloverCarryPlacements, setRolloverCarryPlacements] = useState(true);
  const [rolloverPromoteLevels, setRolloverPromoteLevels] = useState<string[]>([...GRADE_LEVELS]);
  const [rolloverSubmitting, setRolloverSubmitting] = useState(false);
  const [rolloverError, setRolloverError] = useState<string | null>(null);
  const [rolloverResult, setRolloverResult] = useState<RolloverSummary | null>(null);

  // SchoolClass creation modal
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [className, setClassName] = useState('');
  const [classLevel, setClassLevel] = useState<string>('FORM_1');
  const [classStream, setClassStream] = useState('');
  const [classTermId, setClassTermId] = useState('');
  const [classTeacherId, setClassTeacherId] = useState('');
  const [classCapacity, setClassCapacity] = useState('35');
  const [classSubmitting, setClassSubmitting] = useState(false);
  const [classError, setClassError] = useState<string | null>(null);

  // SchoolClass edit modal
  const [editingClass, setEditingClass] = useState<SchoolClassRow | null>(null);
  const [editClassName, setEditClassName] = useState('');
  const [editClassLevel, setEditClassLevel] = useState<string>('FORM_1');
  const [editClassStream, setEditClassStream] = useState('');
  const [editClassTeacherId, setEditClassTeacherId] = useState('');
  const [editClassCapacity, setEditClassCapacity] = useState('35');
  const [editClassSubmitting, setEditClassSubmitting] = useState(false);
  const [editClassError, setEditClassError] = useState<string | null>(null);

  // Class Placement modal
  const [placingClass, setPlacingClass] = useState<SchoolClassRow | null>(null);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [autoEnrollCompulsory, setAutoEnrollCompulsory] = useState(true);
  const [placeSubmitting, setPlaceSubmitting] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [placeResult, setPlaceResult] = useState<PlaceResultSummary | null>(null);

  // Class Subject (Course) creation modal
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [courseCode, setCourseCode] = useState('');
  const [courseTitle, setCourseTitle] = useState('');
  const [courseSubjectName, setCourseSubjectName] = useState('');
  const [courseDept, setCourseDept] = useState<string>('Sciences');
  const [courseDesc, setCourseDesc] = useState('');
  const [courseTermId, setCourseTermId] = useState('');
  const [courseClassId, setCourseClassId] = useState('');
  const [courseTeacherId, setCourseTeacherId] = useState('');
  const [courseCompulsory, setCourseCompulsory] = useState(true);
  const [courseSubmitting, setCourseSubmitting] = useState(false);
  const [courseError, setCourseError] = useState<string | null>(null);

  // Class Subject edit modal
  const [editingCourse, setEditingCourse] = useState<CourseRow | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editDept, setEditDept] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editTermId, setEditTermId] = useState('');
  const [editTeacherId, setEditTeacherId] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Roster modal
  const [rosterCourseId, setRosterCourseId] = useState<string | null>(null);
  const [enrollStudentId, setEnrollStudentId] = useState('');
  const [rosterSubmitting, setRosterSubmitting] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const termQuery =
        selectedTermId !== 'ALL' ? `termId=${encodeURIComponent(selectedTermId)}` : '';
      const coursesQs = termQuery ? `?${termQuery}` : '';

      const [termsRes, classesRes, coursesRes, teachersRes, studentsRes] = await Promise.all([
        fetch('/api/admin/terms', { cache: 'no-store' }),
        fetch('/api/admin/classes', { cache: 'no-store' }),
        fetch(`/api/admin/courses${coursesQs}`, { cache: 'no-store' }),
        fetch('/api/admin/users?role=TEACHER&isActive=true', { cache: 'no-store' }),
        fetch('/api/admin/users?role=STUDENT&isActive=true', { cache: 'no-store' }),
      ]);

      const [termsJson, classesJson, coursesJson, teachersJson, studentsJson] = (await Promise.all([
        termsRes.json().catch(() => ({})),
        classesRes.json().catch(() => ({})),
        coursesRes.json().catch(() => ({})),
        teachersRes.json().catch(() => ({})),
        studentsRes.json().catch(() => ({})),
      ])) as [
        { terms?: TermRow[]; error?: string },
        { classes?: SchoolClassRow[]; error?: string },
        { courses?: CourseRow[]; error?: string },
        { users?: SimpleUser[] },
        { users?: SimpleUser[] },
      ];

      if (!termsRes.ok || !classesRes.ok || !coursesRes.ok) {
        setBanner({
          type: 'error',
          message:
            termsJson.error ??
            classesJson.error ??
            coursesJson.error ??
            'Failed to load classes, terms, and subjects.',
        });
        return;
      }

      const loadedTerms = termsJson.terms ?? [];
      const loadedTeachers = teachersJson.users ?? [];
      setTerms(loadedTerms);
      setClasses(classesJson.classes ?? []);
      setCourses(coursesJson.courses ?? []);
      setTeachers(loadedTeachers);
      setStudents(studentsJson.users ?? []);

      if (loadedTerms.length > 0) {
        const active = loadedTerms.find((t) => t.isActive) ?? loadedTerms[0];
        setCourseTermId((prev) => prev || active.id);
        setClassTermId((prev) => prev || active.id);
        setRolloverSourceId((prev) => prev || active.id);
      }
      if (loadedTeachers.length > 0) {
        setCourseTeacherId((prev) => prev || loadedTeachers[0].id);
        setClassTeacherId((prev) => prev || loadedTeachers[0].id);
      }
    } catch {
      setBanner({
        type: 'error',
        message: 'Network error while loading classes, terms, and subjects.',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedTermId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const rosterCourse = courses.find((c) => c.id === rosterCourseId) ?? null;

  const visibleClasses = classes.filter(
    (c) =>
      (selectedTermId === 'ALL' || c.termId === selectedTermId) &&
      (divisionFilter === 'ALL' || c.division === divisionFilter)
  );

  const visibleCourses = courses.filter((c) =>
    classFilterId === 'ALL' ? true : c.schoolClassId === classFilterId
  );

  async function handleCreateTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTermError(null);

    const parsedYear = Number.parseInt(termAcademicYear, 10);
    const parsedTermNumber = Number.parseInt(termNumber, 10);
    if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
      setTermError('Academic Year must be between 2000 and 2100.');
      return;
    }
    if (!Number.isInteger(parsedTermNumber) || parsedTermNumber < 1 || parsedTermNumber > 3) {
      setTermError('Term Number must be 1, 2, or 3.');
      return;
    }

    setTermSubmitting(true);

    try {
      const response = await fetch('/api/admin/terms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: termName.trim(),
          academicYear: parsedYear,
          termNumber: parsedTermNumber,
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
      setTermAcademicYear('2027');
      setTermNumber('1');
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

  function openRolloverModal() {
    const active = terms.find((t) => t.isActive) ?? terms[0];
    setRolloverSourceId(active?.id ?? '');
    const otherTerm = terms.find((t) => t.id !== active?.id);
    setRolloverTargetTermId(otherTerm?.id ?? '');
    setRolloverTargetMode('NEW');
    setRolloverMode('INTRA_YEAR');
    setRolloverNewName('');
    setRolloverNewYear(String((active?.academicYear ?? 2026) + 1));
    setRolloverNewTermNumber('1');
    setRolloverNewStart('');
    setRolloverNewEnd('');
    setRolloverActivate(false);
    setRolloverCloneClasses(true);
    setRolloverCarryPlacements(true);
    setRolloverPromoteLevels([...GRADE_LEVELS]);
    setRolloverError(null);
    setRolloverResult(null);
    setRolloverOpen(true);
  }

  function togglePromoteLevel(level: string) {
    setRolloverPromoteLevels((prev) =>
      prev.includes(level) ? prev.filter((l) => l !== level) : [...prev, level]
    );
  }

  async function handleRolloverSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRolloverError(null);
    setRolloverResult(null);
    setRolloverSubmitting(true);

    try {
      const payload: Record<string, unknown> = {
        mode: rolloverMode,
        sourceTermId: rolloverSourceId,
        activateTargetTerm: rolloverActivate,
        cloneClassesAndSubjects: rolloverCloneClasses,
        carryPlacements: rolloverMode === 'INTRA_YEAR' ? rolloverCarryPlacements : false,
      };

      if (rolloverTargetMode === 'EXISTING') {
        payload.targetTermId = rolloverTargetTermId;
      } else {
        payload.targetTerm = {
          name: rolloverNewName.trim(),
          academicYear: Number.parseInt(rolloverNewYear, 10),
          termNumber: Number.parseInt(rolloverNewTermNumber, 10),
          startDate: rolloverNewStart,
          endDate: rolloverNewEnd,
        };
      }

      if (rolloverMode === 'YEAR_END') {
        payload.promoteGradeLevels = rolloverPromoteLevels;
      }

      const response = await fetch('/api/admin/terms/rollover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await response.json().catch(() => ({}))) as RolloverSummary & {
        error?: string;
      };
      if (!response.ok) {
        setRolloverError(json.error ?? 'Term rollover failed.');
        return;
      }

      setRolloverResult(json);
      setBanner({
        type: 'success',
        message: `Completed ${json.mode} rollover from ${json.sourceTerm.name} to ${json.targetTerm.name}.`,
      });
      await loadAll();
    } catch {
      setRolloverError('Network error during term rollover.');
    } finally {
      setRolloverSubmitting(false);
    }
  }

  async function handleCreateClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setClassError(null);
    setClassSubmitting(true);

    try {
      const parsedCap = Number.parseInt(classCapacity, 10);
      const response = await fetch('/api/admin/classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: className.trim(),
          level: classLevel,
          stream: classStream.trim(),
          termId: classTermId,
          classTeacherId,
          capacity: Number.isFinite(parsedCap) ? parsedCap : 35,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        schoolClass?: SchoolClassRow;
        error?: string;
      };
      if (!response.ok) {
        setClassError(json.error ?? 'Failed to create class.');
        return;
      }

      setClassModalOpen(false);
      setClassName('');
      setClassStream('');
      setClassCapacity('35');
      setBanner({
        type: 'success',
        message: `Created class "${json.schoolClass?.name ?? className}".`,
      });
      await loadAll();
    } catch {
      setClassError('Network error while creating class.');
    } finally {
      setClassSubmitting(false);
    }
  }

  function openEditClassModal(schoolClass: SchoolClassRow) {
    setEditingClass(schoolClass);
    setEditClassName(schoolClass.name);
    setEditClassLevel(schoolClass.level);
    setEditClassStream(schoolClass.stream);
    setEditClassTeacherId(schoolClass.classTeacherId);
    setEditClassCapacity(String(schoolClass.capacity));
    setEditClassError(null);
  }

  async function handleEditClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingClass) return;
    setEditClassError(null);
    setEditClassSubmitting(true);

    try {
      const parsedCap = Number.parseInt(editClassCapacity, 10);
      const response = await fetch(`/api/admin/classes/${editingClass.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editClassName.trim(),
          level: editClassLevel,
          stream: editClassStream.trim(),
          classTeacherId: editClassTeacherId,
          capacity: Number.isFinite(parsedCap) ? parsedCap : editingClass.capacity,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        schoolClass?: SchoolClassRow;
        error?: string;
      };
      if (!response.ok) {
        setEditClassError(json.error ?? 'Failed to update class.');
        return;
      }

      setEditingClass(null);
      setBanner({
        type: 'success',
        message: `Updated class "${json.schoolClass?.name ?? editClassName}".`,
      });
      await loadAll();
    } catch {
      setEditClassError('Network error while updating class.');
    } finally {
      setEditClassSubmitting(false);
    }
  }

  function openPlaceModal(schoolClass: SchoolClassRow) {
    setPlacingClass(schoolClass);
    setSelectedStudentIds([]);
    setAutoEnrollCompulsory(true);
    setPlaceError(null);
    setPlaceResult(null);
  }

  function toggleStudentSelection(studentId: string) {
    setSelectedStudentIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  }

  async function handlePlaceStudents(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!placingClass || selectedStudentIds.length === 0) return;
    setPlaceError(null);
    setPlaceResult(null);
    setPlaceSubmitting(true);

    try {
      const response = await fetch(`/api/admin/classes/${placingClass.id}/place`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentIds: selectedStudentIds,
          autoEnrollCompulsory,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as PlaceResultSummary & {
        error?: string;
      };
      if (!response.ok) {
        setPlaceError(json.error ?? 'Failed to place scholars in class.');
        return;
      }

      setPlaceResult(json);
      setSelectedStudentIds([]);
      setBanner({
        type: 'success',
        message: `Placed ${json.placedCount} scholar(s) into ${placingClass.name} (${json.enrollmentSummary.enrolledCount} compulsory subject enrollments).`,
      });
      await loadAll();
    } catch {
      setPlaceError('Network error while placing scholars.');
    } finally {
      setPlaceSubmitting(false);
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
          subjectName: courseSubjectName.trim(),
          department: courseDept.trim(),
          description: courseDesc.trim(),
          termId: courseTermId,
          teacherId: courseTeacherId,
          schoolClassId: courseClassId || null,
          isCompulsory: courseCompulsory,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        course?: CourseRow;
        error?: string;
      };
      if (!response.ok) {
        setCourseError(json.error ?? 'Failed to create class subject.');
        return;
      }

      setCourseModalOpen(false);
      setCourseCode('');
      setCourseTitle('');
      setCourseSubjectName('');
      setCourseDesc('');
      setCourseClassId('');
      setCourseCompulsory(true);
      setBanner({
        type: 'success',
        message: `Created class subject ${json.course?.code ?? courseCode}.`,
      });
      await loadAll();
    } catch {
      setCourseError('Network error while creating class subject.');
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
        setEditError(json.error ?? 'Failed to update class subject.');
        return;
      }

      setEditingCourse(null);
      setBanner({
        type: 'success',
        message: `Updated subject ${json.course?.code ?? editCode}.`,
      });
      await loadAll();
    } catch {
      setEditError('Network error while updating class subject.');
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
        setRosterError(json.error ?? 'Failed to enroll scholar.');
        return;
      }
      setEnrollStudentId('');
      await loadAll();
    } catch {
      setRosterError('Network error while enrolling scholar.');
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
        setRosterError(json.error ?? 'Failed to drop scholar.');
        return;
      }
      await loadAll();
    } catch {
      setRosterError('Network error while dropping scholar.');
    } finally {
      setRosterSubmitting(false);
    }
  }

  const availableStudentsForRoster = rosterCourse
    ? students.filter(
        (s) => !rosterCourse.enrollments.some((enrollment) => enrollment.studentId === s.id)
      )
    : [];

  const classesForCourseTerm = classes.filter((c) => c.termId === courseTermId);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Classes, Terms &amp; Subjects
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage Zimbabwean school terms, Grade 1–Form 6 homeroom streams, compulsory &amp;
            elective subjects, and term rollover promotions.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openRolloverModal}
            disabled={terms.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
          >
            <ArrowRightLeft className="h-4 w-4" />
            Term Rollover
          </button>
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
              setClassError(null);
              setClassModalOpen(true);
            }}
            disabled={terms.length === 0 || teachers.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Layers className="h-4 w-4 text-slate-500" />
            New Class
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
            New Subject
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
        <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Academic Terms</h2>
            <p className="text-xs text-slate-500">
              Only one term can be active at a time. Overview KPIs, timetables, and class
              placements scope to the active term.
            </p>
          </div>
          <select
            value={selectedTermId}
            onChange={(e) => {
              setSelectedTermId(e.target.value);
              setClassFilterId('ALL');
            }}
            aria-label="Scope classes and subjects by term"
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
                      {formatShortDate(term.startDate)} – {formatShortDate(term.endDate)}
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
                  <span className="text-xs text-slate-600">{term._count.courses} subjects</span>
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

      {/* Classes / Streams Section */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-indigo-600" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Classes &amp; Streams (Grade 1–Form 6)
              </h2>
              <p className="text-xs text-slate-500">
                Homeroom classes with form/class teachers, stream capacity, and compulsory subject
                auto-enrollment
              </p>
            </div>
          </div>

          <select
            value={divisionFilter}
            onChange={(e) =>
              setDivisionFilter(e.target.value as 'ALL' | 'PRIMARY' | 'SECONDARY')
            }
            aria-label="Filter classes by division"
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Divisions</option>
            <option value="PRIMARY">Primary (Grade 1–7)</option>
            <option value="SECONDARY">Secondary (Form 1–6)</option>
          </select>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1].map((idx) => (
              <div key={idx} className="h-14 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : visibleClasses.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No classes/streams found for the selected filters.
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-label="Classes and streams table" className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Class / Stream</th>
                  <th className="px-5 py-3">Level &amp; Division</th>
                  <th className="px-5 py-3">Term</th>
                  <th className="px-5 py-3">Class Teacher</th>
                  <th className="px-5 py-3 text-right">Placed / Cap</th>
                  <th className="px-5 py-3 text-right">Subjects</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleClasses.map((sc) => (
                  <tr key={sc.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">{sc.name}</p>
                      <p className="text-xs text-slate-500">Stream {sc.stream}</p>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <p className="font-medium text-slate-800">
                        {formatGradeLevelLabel(sc.level)}
                      </p>
                      <p className="text-slate-500">{sc.division}</p>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 font-medium ${
                          sc.term.isActive
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {sc.term.name}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <p className="font-semibold text-slate-800">{sc.classTeacher.name}</p>
                      <p className="text-[11px] text-slate-500">{sc.classTeacher.email}</p>
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs font-semibold text-slate-900">
                      {sc.activePlacementCount} / {sc.capacity}
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs text-slate-700">
                      {sc.subjectCount}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditClassModal(sc)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => openPlaceModal(sc)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Place Scholars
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

      {/* Class Subjects Section */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Class Subjects &amp; Subject Rosters
            </h2>
          </div>

          <select
            value={classFilterId}
            onChange={(e) => setClassFilterId(e.target.value)}
            aria-label="Filter subjects by class"
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Classes / Streams</option>
            {classes
              .filter((sc) => selectedTermId === 'ALL' || sc.termId === selectedTermId)
              .map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.name} ({sc.term.name})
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
        ) : visibleCourses.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No class subjects found for the selected filters.
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-label="Class subjects table" className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Class Subject</th>
                  <th className="px-5 py-3">Class &amp; Type</th>
                  <th className="px-5 py-3">Learning Area</th>
                  <th className="px-5 py-3">Term</th>
                  <th className="px-5 py-3">Assigned Teacher</th>
                  <th className="px-5 py-3 text-right">Enrolled</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleCourses.map((course) => (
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
                    <td className="px-5 py-3.5 text-xs">
                      <p className="font-medium text-slate-800">
                        {course.schoolClass?.name ?? 'Unlinked'}
                      </p>
                      <span
                        className={`mt-0.5 inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          course.isCompulsory
                            ? 'bg-indigo-50 text-indigo-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {course.isCompulsory ? 'Compulsory' : 'Elective'}
                      </span>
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
                  placeholder="Term 1 2027"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Academic Year
                  </label>
                  <input
                    type="number"
                    required
                    min={2000}
                    max={2100}
                    value={termAcademicYear}
                    onChange={(e) => setTermAcademicYear(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Term Number
                  </label>
                  <select
                    value={termNumber}
                    onChange={(e) => setTermNumber(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="1">Term 1</option>
                    <option value="2">Term 2</option>
                    <option value="3">Term 3</option>
                  </select>
                </div>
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

      {/* Term / Year-End Rollover & Promotion Wizard Modal */}
      {rolloverOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Term &amp; Year-End Rollover Wizard
                </h2>
                <p className="text-xs text-slate-500">
                  Clone classes and subject shells cleanly without copying historical marks,
                  submissions, or timetables.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRolloverOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleRolloverSubmit} className="mt-4 space-y-4">
              {rolloverError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {rolloverError}
                </div>
              ) : null}

              {rolloverResult ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
                  <p className="font-semibold">
                    Rollover Complete: {rolloverResult.sourceTerm.name} →{' '}
                    {rolloverResult.targetTerm.name}
                  </p>
                  <ul className="mt-2 grid grid-cols-2 gap-1.5">
                    <li>Cloned classes: {rolloverResult.summary.clonedClassesCount}</li>
                    <li>Cloned subjects: {rolloverResult.summary.clonedSubjectsCount}</li>
                    <li>Carried placements: {rolloverResult.summary.carriedPlacementsCount}</li>
                    <li>Carried enrollments: {rolloverResult.summary.carriedEnrollmentsCount}</li>
                    <li>Promoted scholars: {rolloverResult.summary.promotedStudentsCount}</li>
                    <li>Graduated Form 6: {rolloverResult.summary.graduatedStudentsCount}</li>
                  </ul>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Rollover Mode
                  </label>
                  <select
                    value={rolloverMode}
                    onChange={(e) =>
                      setRolloverMode(e.target.value as 'INTRA_YEAR' | 'YEAR_END')
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="INTRA_YEAR">Intra-Year (Term 1→2 or Term 2→3)</option>
                    <option value="YEAR_END">Year-End Promotion (Promote Grade 1–Form 6)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">Source Term</label>
                  <select
                    required
                    value={rolloverSourceId}
                    onChange={(e) => setRolloverSourceId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {terms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.isActive ? '(Active)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 uppercase">
                    Target Term
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setRolloverTargetMode('NEW')}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                        rolloverTargetMode === 'NEW'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white text-slate-600 ring-1 ring-slate-200'
                      }`}
                    >
                      Create New Term
                    </button>
                    <button
                      type="button"
                      disabled={terms.length < 2}
                      onClick={() => setRolloverTargetMode('EXISTING')}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold disabled:opacity-50 ${
                        rolloverTargetMode === 'EXISTING'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white text-slate-600 ring-1 ring-slate-200'
                      }`}
                    >
                      Existing Term
                    </button>
                  </div>
                </div>

                {rolloverTargetMode === 'EXISTING' ? (
                  <select
                    required
                    value={rolloverTargetTermId}
                    onChange={(e) => setRolloverTargetTermId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">Select destination term...</option>
                    {terms
                      .filter((t) => t.id !== rolloverSourceId)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.academicYear} Term {t.termNumber})
                        </option>
                      ))}
                  </select>
                ) : (
                  <div className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-1">
                        <label className="block text-xs font-semibold text-slate-700">
                          Term Name
                        </label>
                        <input
                          type="text"
                          required
                          value={rolloverNewName}
                          onChange={(e) => setRolloverNewName(e.target.value)}
                          placeholder="Term 1 2027"
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Academic Year
                        </label>
                        <input
                          type="number"
                          required
                          min={2000}
                          max={2100}
                          value={rolloverNewYear}
                          onChange={(e) => setRolloverNewYear(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Term # (1–3)
                        </label>
                        <select
                          value={rolloverNewTermNumber}
                          onChange={(e) => setRolloverNewTermNumber(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                        >
                          <option value="1">Term 1</option>
                          <option value="2">Term 2</option>
                          <option value="3">Term 3</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Start Date
                        </label>
                        <input
                          type="date"
                          required
                          value={rolloverNewStart}
                          onChange={(e) => setRolloverNewStart(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          End Date
                        </label>
                        <input
                          type="date"
                          required
                          value={rolloverNewEnd}
                          onChange={(e) => setRolloverNewEnd(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2 text-sm text-slate-700">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={rolloverCloneClasses}
                    onChange={(e) => setRolloverCloneClasses(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  Clone Classes/Streams &amp; Subject shells into target term
                </label>

                {rolloverMode === 'INTRA_YEAR' ? (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={rolloverCarryPlacements}
                      onChange={(e) => setRolloverCarryPlacements(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                    />
                    Carry active scholar class placements &amp; subject enrollments forward
                  </label>
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                    <p className="text-xs font-semibold text-amber-900">
                      Levels to Promote (Form 6 / Upper 6 advances to GRADUATED):
                    </p>
                    <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                      {GRADE_LEVELS.map((lvl) => (
                        <label key={lvl} className="flex items-center gap-1.5 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={rolloverPromoteLevels.includes(lvl)}
                            onChange={() => togglePromoteLevel(lvl)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                          />
                          {formatGradeLevelLabel(lvl).replace(' (Lower 6)', '').replace(' (Upper 6)', '')}
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={rolloverActivate}
                    onChange={(e) => setRolloverActivate(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  Activate target term immediately after rollover
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRolloverOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={rolloverSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {rolloverSubmitting ? 'Running Rollover...' : 'Execute Rollover'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* New Class / Stream Modal */}
      {classModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Create Class / Stream</h2>
              <button
                type="button"
                onClick={() => setClassModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateClass} className="mt-4 space-y-4">
              {classError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {classError}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Class Name</label>
                  <input
                    type="text"
                    required
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                    placeholder="Form 1B"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Stream</label>
                  <input
                    type="text"
                    required
                    value={classStream}
                    onChange={(e) => setClassStream(e.target.value)}
                    placeholder="East / B / Science"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Grade / Form Level
                  </label>
                  <select
                    value={classLevel}
                    onChange={(e) => setClassLevel(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {GRADE_LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {formatGradeLevelLabel(lvl)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Capacity</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={200}
                    value={classCapacity}
                    onChange={(e) => setClassCapacity(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Term</label>
                  <select
                    required
                    value={classTermId}
                    onChange={(e) => setClassTermId(e.target.value)}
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
                    Class Teacher
                  </label>
                  <select
                    required
                    value={classTeacherId}
                    onChange={(e) => setClassTeacherId(e.target.value)}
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

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setClassModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={classSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {classSubmitting ? 'Creating...' : 'Create Class'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Edit Class Modal */}
      {editingClass ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                Edit Class ({editingClass.name})
              </h2>
              <button
                type="button"
                onClick={() => setEditingClass(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleEditClass} className="mt-4 space-y-4">
              {editClassError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {editClassError}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Class Name</label>
                  <input
                    type="text"
                    required
                    value={editClassName}
                    onChange={(e) => setEditClassName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Stream</label>
                  <input
                    type="text"
                    required
                    value={editClassStream}
                    onChange={(e) => setEditClassStream(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Grade / Form Level
                  </label>
                  <select
                    value={editClassLevel}
                    onChange={(e) => setEditClassLevel(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {GRADE_LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {formatGradeLevelLabel(lvl)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Capacity</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={200}
                    value={editClassCapacity}
                    onChange={(e) => setEditClassCapacity(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Class Teacher</label>
                <select
                  required
                  value={editClassTeacherId}
                  onChange={(e) => setEditClassTeacherId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingClass(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editClassSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {editClassSubmitting ? 'Saving...' : 'Save Class'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Class Placement Modal */}
      {placingClass ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Place Scholars in {placingClass.name}
                </h2>
                <p className="text-xs text-slate-500">
                  {formatGradeLevelLabel(placingClass.level)} · {placingClass.term.name} ·{' '}
                  {placingClass.activePlacementCount}/{placingClass.capacity} placed ·{' '}
                  {placingClass.subjects.filter((s) => s.isCompulsory).length} compulsory subjects
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPlacingClass(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handlePlaceStudents} className="flex flex-1 flex-col overflow-hidden">
              <div className="space-y-4 overflow-y-auto p-6">
                {placeError ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {placeError}
                  </div>
                ) : null}

                {placeResult ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-950">
                    <p className="font-semibold">
                      Placed {placeResult.placedCount} scholar(s) · Auto-enrolled{' '}
                      {placeResult.enrollmentSummary.enrolledCount} compulsory subject seats (
                      {placeResult.enrollmentSummary.skippedCount} skipped).
                    </p>
                    {placeResult.skippedStudents.length > 0 ? (
                      <ul className="mt-2 list-inside list-disc space-y-0.5 text-amber-900">
                        {placeResult.skippedStudents.map((s, idx) => (
                          <li key={idx}>
                            {s.studentName} ({s.courseCode}): {s.reason}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}

                <label className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3.5 py-2.5 text-xs font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={autoEnrollCompulsory}
                    onChange={(e) => setAutoEnrollCompulsory(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  Auto-enroll placed scholars in all compulsory subjects of {placingClass.name}
                </label>

                <div>
                  <p className="mb-2 text-xs font-semibold text-slate-700 uppercase">
                    Select Active Scholars ({selectedStudentIds.length} selected)
                  </p>
                  <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                    {students.map((student) => {
                      const alreadyInClass = placingClass.placements.some(
                        (p) => p.studentId === student.id
                      );
                      const checked = selectedStudentIds.includes(student.id);
                      return (
                        <label
                          key={student.id}
                          className="flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-slate-50"
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleStudentSelection(student.id)}
                              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                            />
                            <div>
                              <p className="font-semibold text-slate-900">{student.name}</p>
                              <p className="text-slate-500">
                                {student.studentProfile?.studentNumber ?? student.email} ·{' '}
                                {student.studentProfile
                                  ? formatGradeLevelLabel(student.studentProfile.gradeLevel)
                                  : 'Unassigned level'}
                              </p>
                            </div>
                          </div>
                          {alreadyInClass ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Currently in {placingClass.name}
                            </span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">
                <button
                  type="button"
                  onClick={() => setPlacingClass(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={placeSubmitting || selectedStudentIds.length === 0}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {placeSubmitting
                    ? 'Placing...'
                    : `Place ${selectedStudentIds.length} Scholar(s)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* New Class Subject Modal */}
      {courseModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Create Class Subject</h2>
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
                  <label className="block text-xs font-semibold text-slate-700">
                    Subject Code
                  </label>
                  <input
                    type="text"
                    required
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value)}
                    placeholder="F2A-SCI"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Learning Area
                  </label>
                  <select
                    value={courseDept}
                    onChange={(e) => setCourseDept(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {LEARNING_AREAS.map((area) => (
                      <option key={area} value={area}>
                        {area}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Subject Title
                  </label>
                  <input
                    type="text"
                    required
                    value={courseTitle}
                    onChange={(e) => setCourseTitle(e.target.value)}
                    placeholder="Form 2A Integrated Science"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Short Subject Name
                  </label>
                  <input
                    type="text"
                    value={courseSubjectName}
                    onChange={(e) => setCourseSubjectName(e.target.value)}
                    placeholder="Integrated Science"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Term</label>
                  <select
                    required
                    value={courseTermId}
                    onChange={(e) => {
                      setCourseTermId(e.target.value);
                      setCourseClassId('');
                    }}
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
                    Homeroom Class (Optional)
                  </label>
                  <select
                    value={courseClassId}
                    onChange={(e) => setCourseClassId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">No class linked</option>
                    {classesForCourseTerm.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Assigned Teacher
                </label>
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

              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={courseCompulsory}
                  onChange={(e) => setCourseCompulsory(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                Compulsory core subject for this stream
              </label>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Description</label>
                <textarea
                  rows={2}
                  value={courseDesc}
                  onChange={(e) => setCourseDesc(e.target.value)}
                  placeholder="ZIMSEC syllabus topics and learning outcomes..."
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
                  {courseSubmitting ? 'Creating...' : 'Create Subject'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Edit Class Subject Modal */}
      {editingCourse ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                Edit Class Subject ({editingCourse.code})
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
                  <label className="block text-xs font-semibold text-slate-700">
                    Subject Code
                  </label>
                  <input
                    type="text"
                    required
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Learning Area
                  </label>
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
                <label className="block text-xs font-semibold text-slate-700">
                  Subject Title
                </label>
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
                  {editSubmitting ? 'Saving...' : 'Save Subject'}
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
                  {rosterCourse.code} — Scholar Roster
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
                  aria-label="Select scholar to enroll"
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">
                    {availableStudentsForRoster.length === 0
                      ? 'All active scholars are enrolled'
                      : 'Select an active scholar to enroll...'}
                  </option>
                  {availableStudentsForRoster.map((student) => (
                    <option key={student.id} value={student.id}>
                      {student.name} ({student.studentProfile?.studentNumber ?? student.email})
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
                    No active scholars enrolled in this subject yet.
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
