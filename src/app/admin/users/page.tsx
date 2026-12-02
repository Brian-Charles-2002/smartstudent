'use client';

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Plus,
  Search,
  Upload,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { formatGradeLevelLabel, GRADE_LEVELS } from '@/lib/analytics/zimsecGrading';
import type { Role } from '@/lib/auth/session';

const ALL_GRADE_OPTIONS = [...GRADE_LEVELS, 'GRADUATED'] as const;
const ACADEMIC_STATUSES = [
  'ACTIVE',
  'SUSPENDED',
  'WITHDRAWN',
  'TRANSFERRED',
  'GRADUATED',
] as const;

interface StudentProfileRow {
  id: string;
  userId: string;
  studentNumber: string;
  gradeLevel: string;
  scholarType: 'DAY' | 'BOARDING';
  boardingHouse: string | null;
  guardianName: string | null;
  guardianEmail: string | null;
  guardianPhone: string | null;
  emergencyContact: string | null;
  academicStatus: string;
}

interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  studentProfile: StudentProfileRow | null;
  _count: {
    coursesTaught: number;
    enrollments: number;
  };
}

interface ApiErrorPayload {
  error?: string;
  code?: string;
}

interface CsvValidationError {
  row: number;
  field?: string;
  message: string;
}

interface CsvPreviewRow {
  rowNumber: number;
  name: string;
  email: string;
  studentNumber: string;
  gradeLevel: string;
  scholarType: 'DAY' | 'BOARDING';
  boardingHouse: string | null;
  guardianName: string | null;
  guardianEmail: string | null;
  guardianPhone: string | null;
  emergencyContact: string | null;
  hasCustomPassword: boolean;
}

interface CsvImportResponse extends ApiErrorPayload {
  dryRun: boolean;
  validCount: number;
  importedCount?: number;
  errors: CsvValidationError[];
  previewRows: CsvPreviewRow[];
}

const SAMPLE_STUDENT_CSV = [
  'name,email,studentNumber,gradeLevel,scholarType,boardingHouse,guardianName,guardianEmail,guardianPhone,emergencyContact,password',
  'Farisai Chikomo,farisai.chikomo@edupulse.local,ZIM-2026-101,FORM_1,DAY,,Rumbidzai Chikomo,rumbidzai.chikomo@zimmail.local,+263772101010,Rumbidzai Chikomo (+263712101010),DemoPass123!',
  'Tafara Ncube,tafara.ncube@edupulse.local,ZIM-2026-102,FORM_3,BOARDING,Nyanga House,Bhekinkosi Ncube,b.ncube@zimmail.local,+263773202020,Bhekinkosi Ncube (+263713202020),DemoPass123!',
].join('\n');

const ROLE_BADGE_CLASS: Record<Role, string> = {
  ADMIN: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  TEACHER: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  STUDENT: 'bg-sky-50 text-sky-700 ring-sky-200',
};

const ACADEMIC_STATUS_BADGE: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  SUSPENDED: 'bg-amber-50 text-amber-800 ring-amber-200',
  WITHDRAWN: 'bg-rose-50 text-rose-700 ring-rose-200',
  TRANSFERRED: 'bg-slate-100 text-slate-700 ring-slate-200',
  GRADUATED: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
};

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | Role>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'true' | 'false'>('ALL');
  const [gradeFilter, setGradeFilter] = useState<string>('ALL');
  const [scholarFilter, setScholarFilter] = useState<'ALL' | 'DAY' | 'BOARDING'>('ALL');
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    code?: string;
    message: string;
  } | null>(null);

  // Create user modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createRole, setCreateRole] = useState<Role>('STUDENT');
  const [createPassword, setCreatePassword] = useState('');
  const [createActive, setCreateActive] = useState(true);
  const [createIncludeProfile, setCreateIncludeProfile] = useState(false);
  const [createStudentNumber, setCreateStudentNumber] = useState('');
  const [createGradeLevel, setCreateGradeLevel] = useState<string>('FORM_1');
  const [createScholarType, setCreateScholarType] = useState<'DAY' | 'BOARDING'>('DAY');
  const [createBoardingHouse, setCreateBoardingHouse] = useState('');
  const [createGuardianName, setCreateGuardianName] = useState('');
  const [createGuardianEmail, setCreateGuardianEmail] = useState('');
  const [createGuardianPhone, setCreateGuardianPhone] = useState('');
  const [createEmergencyContact, setCreateEmergencyContact] = useState('');
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Edit user + Student Profile / Guardian modal state
  const [editingUser, setEditingUser] = useState<AdminUserRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<Role>('STUDENT');
  const [editIncludeProfile, setEditIncludeProfile] = useState(false);
  const [editStudentNumber, setEditStudentNumber] = useState('');
  const [editGradeLevel, setEditGradeLevel] = useState<string>('FORM_1');
  const [editScholarType, setEditScholarType] = useState<'DAY' | 'BOARDING'>('DAY');
  const [editBoardingHouse, setEditBoardingHouse] = useState('');
  const [editAcademicStatus, setEditAcademicStatus] = useState<string>('ACTIVE');
  const [editGuardianName, setEditGuardianName] = useState('');
  const [editGuardianEmail, setEditGuardianEmail] = useState('');
  const [editGuardianPhone, setEditGuardianPhone] = useState('');
  const [editEmergencyContact, setEditEmergencyContact] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<{ code?: string; message: string } | null>(null);

  // Password reset modal state
  const [resetUser, setResetUser] = useState<AdminUserRow | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  // CSV Bulk Import modal state
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importResult, setImportResult] = useState<CsvImportResponse | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Per-row toggle loading
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (roleFilter !== 'ALL') params.set('role', roleFilter);
      if (statusFilter !== 'ALL') params.set('isActive', statusFilter);
      if (gradeFilter !== 'ALL') params.set('gradeLevel', gradeFilter);
      if (scholarFilter !== 'ALL') params.set('scholarType', scholarFilter);
      if (search.trim()) params.set('search', search.trim());

      const qs = params.toString();
      const response = await fetch(`/api/admin/users${qs ? `?${qs}` : ''}`, {
        cache: 'no-store',
      });
      const json = (await response.json().catch(() => ({}))) as {
        users?: AdminUserRow[];
        error?: string;
      };
      if (!response.ok) {
        setBanner({
          type: 'error',
          message: json.error ?? 'Failed to load users.',
        });
        return;
      }
      setUsers(json.users ?? []);
    } catch {
      setBanner({
        type: 'error',
        message: 'Network error while loading users.',
      });
    } finally {
      setLoading(false);
    }
  }, [roleFilter, statusFilter, gradeFilter, scholarFilter, search]);

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  function resetCreateForm() {
    setCreateName('');
    setCreateEmail('');
    setCreateRole('STUDENT');
    setCreatePassword('');
    setCreateActive(true);
    setCreateIncludeProfile(false);
    setCreateStudentNumber('');
    setCreateGradeLevel('FORM_1');
    setCreateScholarType('DAY');
    setCreateBoardingHouse('');
    setCreateGuardianName('');
    setCreateGuardianEmail('');
    setCreateGuardianPhone('');
    setCreateEmergencyContact('');
  }

  async function handleCreateUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);

    const hasCreateProfileDetails =
      createIncludeProfile ||
      createScholarType === 'BOARDING' ||
      createGradeLevel !== 'FORM_1' ||
      createBoardingHouse.trim().length > 0 ||
      createGuardianName.trim().length > 0 ||
      createGuardianEmail.trim().length > 0 ||
      createGuardianPhone.trim().length > 0 ||
      createEmergencyContact.trim().length > 0;

    if (createRole === 'STUDENT' && hasCreateProfileDetails && !createStudentNumber.trim()) {
      setCreateError(
        'Student Number is required when saving student profile, boarding, or guardian details.'
      );
      return;
    }

    setCreateSubmitting(true);

    try {
      const hasStudentProfileFields =
        createRole === 'STUDENT' && createStudentNumber.trim().length > 0;

      const response = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: createName.trim(),
          email: createEmail.trim(),
          role: createRole,
          password: createPassword,
          isActive: createActive,
          ...(hasStudentProfileFields
            ? {
                studentProfile: {
                  studentNumber: createStudentNumber.trim(),
                  gradeLevel: createGradeLevel,
                  scholarType: createScholarType,
                  boardingHouse:
                    createScholarType === 'BOARDING' ? createBoardingHouse.trim() || null : null,
                  guardianName: createGuardianName.trim() || null,
                  guardianEmail: createGuardianEmail.trim() || null,
                  guardianPhone: createGuardianPhone.trim() || null,
                  emergencyContact: createEmergencyContact.trim() || null,
                  academicStatus: 'ACTIVE',
                },
              }
            : {}),
        }),
      });
      const json = (await response.json().catch(() => ({}))) as ApiErrorPayload & {
        user?: AdminUserRow;
      };
      if (!response.ok) {
        setCreateError(json.error ?? 'Failed to create user.');
        return;
      }

      setCreateOpen(false);
      resetCreateForm();
      setBanner({
        type: 'success',
        message: `Created account for ${json.user?.name ?? 'user'}.`,
      });
      await fetchUsers();
    } catch {
      setCreateError('Network error while creating user.');
    } finally {
      setCreateSubmitting(false);
    }
  }

  function openEditModal(user: AdminUserRow) {
    setEditingUser(user);
    setEditName(user.name);
    setEditRole(user.role);
    setEditIncludeProfile(Boolean(user.studentProfile));
    setEditStudentNumber(user.studentProfile?.studentNumber ?? '');
    setEditGradeLevel(user.studentProfile?.gradeLevel ?? 'FORM_1');
    setEditScholarType(user.studentProfile?.scholarType ?? 'DAY');
    setEditBoardingHouse(user.studentProfile?.boardingHouse ?? '');
    setEditAcademicStatus(user.studentProfile?.academicStatus ?? 'ACTIVE');
    setEditGuardianName(user.studentProfile?.guardianName ?? '');
    setEditGuardianEmail(user.studentProfile?.guardianEmail ?? '');
    setEditGuardianPhone(user.studentProfile?.guardianPhone ?? '');
    setEditEmergencyContact(user.studentProfile?.emergencyContact ?? '');
    setEditError(null);
  }

  async function handleEditUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingUser) return;
    setEditError(null);

    const hasEditProfileDetails =
      editIncludeProfile ||
      editScholarType === 'BOARDING' ||
      editGradeLevel !== 'FORM_1' ||
      editAcademicStatus !== 'ACTIVE' ||
      editBoardingHouse.trim().length > 0 ||
      editGuardianName.trim().length > 0 ||
      editGuardianEmail.trim().length > 0 ||
      editGuardianPhone.trim().length > 0 ||
      editEmergencyContact.trim().length > 0;

    if (
      editRole === 'STUDENT' &&
      !editingUser.studentProfile &&
      hasEditProfileDetails &&
      !editStudentNumber.trim()
    ) {
      setEditError({
        message:
          'Student Number is required when saving student profile, boarding, or guardian details.',
      });
      return;
    }

    setEditSubmitting(true);

    try {
      const includeStudentProfile =
        editRole === 'STUDENT' &&
        (Boolean(editingUser.studentProfile) || editStudentNumber.trim().length > 0);

      const response = await fetch(`/api/admin/users/${editingUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          role: editRole,
          ...(includeStudentProfile
            ? {
                studentProfile: {
                  studentNumber: editStudentNumber.trim(),
                  gradeLevel: editGradeLevel,
                  scholarType: editScholarType,
                  boardingHouse:
                    editScholarType === 'BOARDING' ? editBoardingHouse.trim() || null : null,
                  guardianName: editGuardianName.trim() || null,
                  guardianEmail: editGuardianEmail.trim() || null,
                  guardianPhone: editGuardianPhone.trim() || null,
                  emergencyContact: editEmergencyContact.trim() || null,
                  academicStatus: editAcademicStatus,
                },
              }
            : {}),
        }),
      });
      const json = (await response.json().catch(() => ({}))) as ApiErrorPayload & {
        user?: AdminUserRow;
      };
      if (!response.ok) {
        setEditError({
          code: json.code,
          message: json.error ?? 'Failed to update user.',
        });
        return;
      }

      setEditingUser(null);
      setBanner({
        type: 'success',
        message: `Updated ${json.user?.name ?? editingUser.name}.`,
      });
      await fetchUsers();
    } catch {
      setEditError({ message: 'Network error while updating user.' });
    } finally {
      setEditSubmitting(false);
    }
  }

  function openResetModal(user: AdminUserRow) {
    setResetUser(user);
    setNewPassword('');
    setResetError(null);
  }

  async function handleResetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetUser) return;
    setResetError(null);
    setResetSubmitting(true);

    try {
      const response = await fetch(`/api/admin/users/${resetUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: newPassword }),
      });
      const json = (await response.json().catch(() => ({}))) as ApiErrorPayload;
      if (!response.ok) {
        setResetError(json.error ?? 'Failed to reset password.');
        return;
      }

      setResetUser(null);
      setNewPassword('');
      setBanner({
        type: 'success',
        message: `Password reset for ${resetUser.email}.`,
      });
    } catch {
      setResetError('Network error while resetting password.');
    } finally {
      setResetSubmitting(false);
    }
  }

  async function handleToggleActive(user: AdminUserRow) {
    setTogglingUserId(user.id);
    setBanner(null);

    try {
      const response = await fetch(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      const json = (await response.json().catch(() => ({}))) as ApiErrorPayload & {
        user?: AdminUserRow;
      };

      if (!response.ok) {
        setBanner({
          type: 'error',
          code: json.code,
          message: json.error ?? 'Could not update account status.',
        });
        return;
      }

      setBanner({
        type: 'success',
        message: `${user.name} is now ${json.user?.isActive ? 'active' : 'inactive'}.`,
      });
      await fetchUsers();
    } catch {
      setBanner({
        type: 'error',
        message: 'Network error while updating user status.',
      });
    } finally {
      setTogglingUserId(null);
    }
  }

  function handleCsvFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        setImportResult(null);
        setImportError(null);
      }
    };
    reader.readAsText(file);
  }

  function handleDownloadSampleCsv() {
    const blob = new Blob([SAMPLE_STUDENT_CSV], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'zim-students-import-template.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  async function runCsvImport(dryRun: boolean) {
    if (!csvText.trim()) {
      setImportError('Paste CSV text or upload a .csv file first.');
      return;
    }
    setImportLoading(true);
    setImportError(null);

    try {
      const response = await fetch('/api/admin/users/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csvText, dryRun }),
      });
      const json = (await response.json().catch(() => ({}))) as Partial<CsvImportResponse>;

      if (!response.ok && !Array.isArray(json.errors)) {
        setImportError(json.error ?? 'CSV import failed.');
        return;
      }

      if (!response.ok && response.status !== 400) {
        setImportError(json.error ?? 'CSV import request failed.');
        return;
      }

      const normalized: CsvImportResponse = {
        ...json,
        dryRun: Boolean(json.dryRun),
        validCount: typeof json.validCount === 'number' ? json.validCount : 0,
        importedCount: json.importedCount,
        errors: Array.isArray(json.errors) ? json.errors : [],
        previewRows: Array.isArray(json.previewRows) ? json.previewRows : [],
      };

      setImportResult(normalized);

      if (!dryRun && response.ok) {
        setImportOpen(false);
        setCsvText('');
        setImportResult(null);
        setBanner({
          type: 'success',
          message: `Imported ${normalized.importedCount ?? normalized.validCount} pupil accounts.`,
        });
        await fetchUsers();
      } else if (!dryRun && !response.ok) {
        setImportError(json.error ?? 'Import blocked due to validation errors.');
      }
    } catch {
      setImportError('Network error while importing CSV.');
    } finally {
      setImportLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            User &amp; Pupil Directory
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage staff and Grade 1–Form 6 scholar profiles, guardian contacts, Day/Boarding
            status, and CSV bulk intake.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setImportError(null);
              setImportResult(null);
              setImportOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Upload className="h-4 w-4 text-slate-500" />
            CSV Bulk Import
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              resetCreateForm();
              setCreateOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            New User
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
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
              {banner.code === 'TEACHER_HAS_ACTIVE_COURSES' ? (
                <p className="mt-0.5 text-xs text-rose-700">
                  Reassign this teacher&apos;s active-term class subjects in Classes, Terms &amp;
                  Subjects before deactivating or changing their role.
                </p>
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

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, or student number (ZIM-2026-...)..."
            aria-label="Search users"
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | Role)}
            aria-label="Filter by role"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Roles</option>
            <option value="ADMIN">Admin</option>
            <option value="TEACHER">Teacher</option>
            <option value="STUDENT">Student</option>
          </select>

          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            aria-label="Filter by grade level"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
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
            aria-label="Filter by scholar type"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">Day &amp; Boarding</option>
            <option value="DAY">Day Scholars</option>
            <option value="BOARDING">Boarders</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'true' | 'false')}
            aria-label="Filter by account status"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Accounts</option>
            <option value="true">Active Only</option>
            <option value="false">Inactive Only</option>
          </select>
        </div>
      </div>

      {/* Users Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No users match the current filters.
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-label="Users directory table" className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">User</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Scholar / Academic Profile</th>
                  <th className="px-5 py-3">Guardian Contact</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((user) => {
                  const sp = user.studentProfile;
                  return (
                    <tr key={user.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{user.name}</p>
                        <p className="text-xs text-slate-500">{user.email}</p>
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${ROLE_BADGE_CLASS[user.role]}`}
                        >
                          {user.role}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600">
                        {user.role === 'TEACHER' ? (
                          <span>{user._count.coursesTaught} class subjects taught</span>
                        ) : user.role === 'STUDENT' ? (
                          sp ? (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-semibold text-slate-800">
                                  {sp.studentNumber}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                                  {formatGradeLevelLabel(sp.gradeLevel)}
                                </span>
                                <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-medium text-indigo-700">
                                  {sp.scholarType === 'BOARDING'
                                    ? `Boarding${sp.boardingHouse ? ` · ${sp.boardingHouse}` : ''}`
                                    : 'Day'}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span
                                  className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
                                    ACADEMIC_STATUS_BADGE[sp.academicStatus] ??
                                    'bg-slate-100 text-slate-700 ring-slate-200'
                                  }`}
                                >
                                  {sp.academicStatus}
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  {user._count.enrollments} active subjects
                                </span>
                              </div>
                            </div>
                          ) : (
                            <span className="text-amber-700">
                              No scholar profile yet · {user._count.enrollments} subjects
                            </span>
                          )
                        ) : (
                          'School administrator'
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600">
                        {sp?.guardianName ? (
                          <div>
                            <p className="font-medium text-slate-800">{sp.guardianName}</p>
                            <p className="text-[11px] text-slate-500">
                              {sp.guardianPhone ?? sp.guardianEmail ?? sp.emergencyContact ?? '—'}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            user.isActive
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              user.isActive ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          {user.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {user.role === 'STUDENT' ? (
                            <Link
                              href={`/admin/records/report-card/${user.id}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Report
                            </Link>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => openEditModal(user)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => openResetModal(user)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            Password
                          </button>
                          <button
                            type="button"
                            disabled={togglingUserId === user.id}
                            onClick={() => void handleToggleActive(user)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                              user.isActive
                                ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            {user.isActive ? (
                              <>
                                <UserX className="h-3.5 w-3.5" />
                                Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" />
                                Activate
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create User Modal */}
      {createOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Create New User</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="mt-4 space-y-4">
              {createError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {createError}
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Full Name</label>
                  <input
                    type="text"
                    required
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder="Tendai Moyo"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Email</label>
                  <input
                    type="email"
                    required
                    value={createEmail}
                    onChange={(e) => setCreateEmail(e.target.value)}
                    placeholder="tendai.moyo@edupulse.local"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Role</label>
                  <select
                    value={createRole}
                    onChange={(e) => setCreateRole(e.target.value as Role)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="STUDENT">Student</option>
                    <option value="TEACHER">Teacher</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Initial Password (min 6 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={createPassword}
                    onChange={(e) => setCreatePassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              {createRole === 'STUDENT' ? (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                      Scholar &amp; Guardian Profile
                    </p>
                    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={
                          createIncludeProfile ||
                          createStudentNumber.trim().length > 0 ||
                          createScholarType === 'BOARDING' ||
                          createGradeLevel !== 'FORM_1' ||
                          createBoardingHouse.trim().length > 0 ||
                          createGuardianName.trim().length > 0 ||
                          createGuardianEmail.trim().length > 0 ||
                          createGuardianPhone.trim().length > 0 ||
                          createEmergencyContact.trim().length > 0
                        }
                        onChange={(e) => setCreateIncludeProfile(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                      />
                      Include Student Profile
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Student Number
                      </label>
                      <input
                        type="text"
                        value={createStudentNumber}
                        onChange={(e) => setCreateStudentNumber(e.target.value)}
                        placeholder="ZIM-2026-099"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Grade / Form Level
                      </label>
                      <select
                        value={createGradeLevel}
                        onChange={(e) => setCreateGradeLevel(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      >
                        {ALL_GRADE_OPTIONS.map((lvl) => (
                          <option key={lvl} value={lvl}>
                            {formatGradeLevelLabel(lvl)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Scholar Type
                      </label>
                      <select
                        value={createScholarType}
                        onChange={(e) =>
                          setCreateScholarType(e.target.value as 'DAY' | 'BOARDING')
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="DAY">Day Scholar</option>
                        <option value="BOARDING">Boarding Scholar</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Boarding House
                      </label>
                      <input
                        type="text"
                        disabled={createScholarType !== 'BOARDING'}
                        value={createBoardingHouse}
                        onChange={(e) => setCreateBoardingHouse(e.target.value)}
                        placeholder={
                          createScholarType === 'BOARDING' ? 'Nyanga House' : 'Day scholar'
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Guardian Name
                      </label>
                      <input
                        type="text"
                        value={createGuardianName}
                        onChange={(e) => setCreateGuardianName(e.target.value)}
                        placeholder="Grace Moyo"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Guardian Phone
                      </label>
                      <input
                        type="text"
                        value={createGuardianPhone}
                        onChange={(e) => setCreateGuardianPhone(e.target.value)}
                        placeholder="+263772000111"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Guardian Email
                      </label>
                      <input
                        type="email"
                        value={createGuardianEmail}
                        onChange={(e) => setCreateGuardianEmail(e.target.value)}
                        placeholder="guardian@zimmail.local"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Emergency Contact
                      </label>
                      <input
                        type="text"
                        value={createEmergencyContact}
                        onChange={(e) => setCreateEmergencyContact(e.target.value)}
                        placeholder="Grace Moyo (+263712000111)"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              ) : null}

              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={createActive}
                  onChange={(e) => setCreateActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                Account is active immediately
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {createSubmitting ? 'Creating...' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Edit User & Student Profile / Guardian Modal */}
      {editingUser ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                Edit User &amp; Scholar Profile
              </h2>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">{editingUser.email}</p>

            <form onSubmit={handleEditUser} className="mt-4 space-y-4">
              {editError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  <p className="font-medium">{editError.message}</p>
                  {editError.code === 'TEACHER_HAS_ACTIVE_COURSES' ? (
                    <p className="mt-1">
                      Reassign this teacher&apos;s active class subjects before changing their role.
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Full Name</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Role</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as Role)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="STUDENT">Student</option>
                    <option value="TEACHER">Teacher</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                </div>
              </div>

              {editRole === 'STUDENT' ? (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                      Scholar &amp; Guardian Details
                    </p>
                    {!editingUser.studentProfile ? (
                      <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={
                            editIncludeProfile ||
                            editStudentNumber.trim().length > 0 ||
                            editScholarType === 'BOARDING' ||
                            editGradeLevel !== 'FORM_1' ||
                            editAcademicStatus !== 'ACTIVE' ||
                            editBoardingHouse.trim().length > 0 ||
                            editGuardianName.trim().length > 0 ||
                            editGuardianEmail.trim().length > 0 ||
                            editGuardianPhone.trim().length > 0 ||
                            editEmergencyContact.trim().length > 0
                          }
                          onChange={(e) => setEditIncludeProfile(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                        />
                        Include Student Profile
                      </label>
                    ) : null}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Student Number
                      </label>
                      <input
                        type="text"
                        required={Boolean(editingUser.studentProfile)}
                        value={editStudentNumber}
                        onChange={(e) => setEditStudentNumber(e.target.value)}
                        placeholder="ZIM-2026-..."
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Grade / Form Level
                      </label>
                      <select
                        value={editGradeLevel}
                        onChange={(e) => setEditGradeLevel(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      >
                        {ALL_GRADE_OPTIONS.map((lvl) => (
                          <option key={lvl} value={lvl}>
                            {formatGradeLevelLabel(lvl)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Academic Status
                      </label>
                      <select
                        value={editAcademicStatus}
                        onChange={(e) => setEditAcademicStatus(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      >
                        {ACADEMIC_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Scholar Type
                      </label>
                      <select
                        value={editScholarType}
                        onChange={(e) => setEditScholarType(e.target.value as 'DAY' | 'BOARDING')}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="DAY">Day Scholar</option>
                        <option value="BOARDING">Boarding Scholar</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Boarding House
                      </label>
                      <input
                        type="text"
                        disabled={editScholarType !== 'BOARDING'}
                        value={editBoardingHouse}
                        onChange={(e) => setEditBoardingHouse(e.target.value)}
                        placeholder={
                          editScholarType === 'BOARDING' ? 'Nyanga House / Matopos House' : 'N/A'
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Guardian Name
                      </label>
                      <input
                        type="text"
                        value={editGuardianName}
                        onChange={(e) => setEditGuardianName(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Guardian Phone
                      </label>
                      <input
                        type="text"
                        value={editGuardianPhone}
                        onChange={(e) => setEditGuardianPhone(e.target.value)}
                        placeholder="+26377..."
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Guardian Email
                      </label>
                      <input
                        type="email"
                        value={editGuardianEmail}
                        onChange={(e) => setEditGuardianEmail(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Emergency Contact
                      </label>
                      <input
                        type="text"
                        value={editEmergencyContact}
                        onChange={(e) => setEditEmergencyContact(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {editSubmitting ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Reset Password Modal */}
      {resetUser ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Reset Password</h2>
              <button
                type="button"
                onClick={() => setResetUser(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Set a new password for {resetUser.name} ({resetUser.email}).
            </p>

            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              {resetError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {resetError}
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  New Password (min 6 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetUser(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {resetSubmitting ? 'Updating...' : 'Reset Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* CSV Bulk Import Modal */}
      {importOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-5 w-5 text-indigo-600" />
                  <h2 className="text-lg font-semibold text-slate-900">
                    Bulk Import Pupils (CSV)
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Required headers: name, email, studentNumber, gradeLevel (GRADE_1..FORM_6),
                  scholarType (DAY/BOARDING), boardingHouse, guardianName, guardianEmail,
                  guardianPhone, emergencyContact (optional: password).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6">
              {importError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {importError}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                  <Upload className="h-3.5 w-3.5" />
                  Upload .csv file
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleCsvFileChange}
                    className="sr-only"
                  />
                </label>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCsvText(SAMPLE_STUDENT_CSV);
                      setImportResult(null);
                      setImportError(null);
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Load Sample Rows
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSampleCsv}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Template
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">CSV Content</label>
                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => {
                    setCsvText(e.target.value);
                    setImportResult(null);
                  }}
                  placeholder="Paste CSV text here..."
                  className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {importResult ? (
                <div className="space-y-3">
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                      importResult.errors.length === 0
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                    }`}
                  >
                    <span className="font-semibold">Dry-Run Result:</span>{' '}
                    {importResult.validCount} valid row(s) · {importResult.errors.length} validation
                    error(s).
                  </div>

                  {importResult.errors.length > 0 ? (
                    <div className="overflow-x-auto rounded-xl border border-rose-200">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-rose-50 font-semibold text-rose-900">
                          <tr>
                            <th className="px-3 py-2">Row</th>
                            <th className="px-3 py-2">Field</th>
                            <th className="px-3 py-2">Validation Error</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-rose-100 bg-white">
                          {importResult.errors.map((err, idx) => (
                            <tr key={idx}>
                              <td className="px-3 py-2 font-mono">{err.row}</td>
                              <td className="px-3 py-2 font-mono">{err.field ?? '—'}</td>
                              <td className="px-3 py-2 text-rose-800">{err.message}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}

                  {importResult.previewRows.length > 0 ? (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 font-semibold text-slate-700">
                          <tr>
                            <th className="px-3 py-2">Row</th>
                            <th className="px-3 py-2">Pupil</th>
                            <th className="px-3 py-2">Number</th>
                            <th className="px-3 py-2">Level</th>
                            <th className="px-3 py-2">Type</th>
                            <th className="px-3 py-2">Guardian</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {importResult.previewRows.map((row) => (
                            <tr key={row.rowNumber}>
                              <td className="px-3 py-2 font-mono">{row.rowNumber}</td>
                              <td className="px-3 py-2">
                                <p className="font-semibold text-slate-900">{row.name}</p>
                                <p className="text-slate-500">{row.email}</p>
                              </td>
                              <td className="px-3 py-2 font-mono">{row.studentNumber}</td>
                              <td className="px-3 py-2">{formatGradeLevelLabel(row.gradeLevel)}</td>
                              <td className="px-3 py-2">
                                {row.scholarType}
                                {row.boardingHouse ? ` (${row.boardingHouse})` : ''}
                              </td>
                              <td className="px-3 py-2">{row.guardianName ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-6 py-4">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={importLoading || !csvText.trim()}
                onClick={() => void runCsvImport(true)}
                className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                {importLoading ? 'Validating...' : 'Validate & Preview'}
              </button>
              <button
                type="button"
                disabled={
                  importLoading ||
                  !importResult ||
                  importResult.validCount === 0 ||
                  importResult.errors.length > 0
                }
                onClick={() => void runCsvImport(false)}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {importLoading ? 'Importing...' : `Commit Import (${importResult?.validCount ?? 0})`}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
