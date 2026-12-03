'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { AIErrorBanner } from '@/components/AIErrorBanner';
import type { FeedbackDraft } from '@/lib/ai/schemas';
import type { CourseStudentMetric } from '@/lib/analytics/studentMetrics';
import {
  ASSIGNMENT_CATEGORIES,
  ASSIGNMENT_CATEGORY_LABELS,
  type AssignmentCategory,
} from '@/lib/teacher/assignments';
import {
  formatDateTime,
  formatShortDate,
  type TeacherAssignmentItem,
  type TeacherSubmissionItem,
} from './types';

export interface AssignmentsTabProps {
  courseId: string;
  isReadOnly: boolean;
  assignments: TeacherAssignmentItem[];
  roster: CourseStudentMetric[];
  onRefresh: () => Promise<void>;
}

type DerivedSubmissionState = 'GRADED' | 'SUBMITTED' | 'MISSING' | 'PENDING';

function getDefaultDueDateInput(): string {
  const target = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}T23:59`;
}

function toLocalDateTimeValue(iso: string): string {
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return getDefaultDueDateInput();
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  const hours = String(target.getHours()).padStart(2, '0');
  const minutes = String(target.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function getCategoryLabel(cat?: string): string {
  if (cat && cat in ASSIGNMENT_CATEGORY_LABELS) {
    return ASSIGNMENT_CATEGORY_LABELS[cat as AssignmentCategory];
  }
  return 'Homework';
}

function getSubmissionState(
  submission: TeacherSubmissionItem | undefined,
  dueDateIso: string
): DerivedSubmissionState {
  if (submission?.status === 'GRADED') return 'GRADED';
  if (submission?.status === 'SUBMITTED') return 'SUBMITTED';
  const isPastDue = new Date(dueDateIso).getTime() < Date.now();
  return isPastDue ? 'MISSING' : 'PENDING';
}

const STATUS_BADGE_MAP: Record<DerivedSubmissionState, { label: string; className: string }> = {
  GRADED: {
    label: 'Graded',
    className: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
  },
  SUBMITTED: {
    label: 'Needs Grading',
    className: 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200',
  },
  MISSING: {
    label: 'Missing (Past Due)',
    className: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
  },
  PENDING: {
    label: 'Not Submitted',
    className: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200',
  },
};

export function AssignmentsTab({
  courseId,
  isReadOnly,
  assignments,
  roster,
  onRefresh,
}: AssignmentsTabProps) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [category, setCategory] = useState<AssignmentCategory>('HOMEWORK');
  const [maxScore, setMaxScore] = useState('100');
  const [weight, setWeight] = useState('10');
  const [dueDate, setDueDate] = useState(getDefaultDueDateInput);
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  // Edit / Delete selected assignment state
  const [showEditForm, setShowEditForm] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editTopic, setEditTopic] = useState('');
  const [editCategory, setEditCategory] = useState<AssignmentCategory>('HOMEWORK');
  const [editMaxScore, setEditMaxScore] = useState('100');
  const [editWeight, setEditWeight] = useState('10');
  const [editDueDate, setEditDueDate] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [updatingAssignment, setUpdatingAssignment] = useState(false);
  const [deletingAssignment, setDeletingAssignment] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);

  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(
    assignments[0]?.id ?? null
  );
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(
    roster[0]?.studentId ?? null
  );

  const [scoreInput, setScoreInput] = useState('');
  const [feedbackInput, setFeedbackInput] = useState('');
  const [teacherNotes, setTeacherNotes] = useState('');
  const [savingGrade, setSavingGrade] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [gradeSuccess, setGradeSuccess] = useState<string | null>(null);

  const [draftingAI, setDraftingAI] = useState(false);
  const [aiError, setAiError] = useState<{ code: string | null; message: string } | null>(null);
  const [aiDraftMeta, setAiDraftMeta] = useState<{
    strengths: string[];
    improvements: string[];
    provider: string;
    model: string;
  } | null>(null);

  // Keep selected assignment valid when assignments change
  useEffect(() => {
    if (assignments.length === 0) {
      setSelectedAssignmentId(null);
      return;
    }
    if (!selectedAssignmentId || !assignments.some((a) => a.id === selectedAssignmentId)) {
      const firstNeedsGrading = assignments.find((a) =>
        a.submissions.some((s) => s.status === 'SUBMITTED')
      );
      setSelectedAssignmentId((firstNeedsGrading ?? assignments[0]).id);
    }
  }, [assignments, selectedAssignmentId]);

  // Keep selected student valid when roster changes
  useEffect(() => {
    if (roster.length === 0) {
      setSelectedStudentId(null);
      return;
    }
    if (!selectedStudentId || !roster.some((r) => r.studentId === selectedStudentId)) {
      setSelectedStudentId(roster[0].studentId);
    }
  }, [roster, selectedStudentId]);

  const selectedAssignment = useMemo(
    () => assignments.find((a) => a.id === selectedAssignmentId) ?? null,
    [assignments, selectedAssignmentId]
  );

  const submissionByStudent = useMemo(() => {
    const map = new Map<string, TeacherSubmissionItem>();
    if (!selectedAssignment) return map;
    for (const sub of selectedAssignment.submissions) {
      map.set(sub.studentId, sub);
    }
    return map;
  }, [selectedAssignment]);

  const selectedStudent = useMemo(
    () => roster.find((r) => r.studentId === selectedStudentId) ?? null,
    [roster, selectedStudentId]
  );

  const selectedSubmission = selectedStudent
    ? submissionByStudent.get(selectedStudent.studentId)
    : undefined;

  // Reset transient grading messages and AI draft state only when switching assignment or student
  useEffect(() => {
    setTeacherNotes('');
    setGradeError(null);
    setGradeSuccess(null);
    setAiError(null);
    setAiDraftMeta(null);
    setShowEditForm(false);
    setManageError(null);
  }, [selectedAssignmentId, selectedStudentId]);

  // Populate score and feedback inputs from the active submission
  useEffect(() => {
    if (!selectedAssignmentId || !selectedStudentId) {
      setScoreInput('');
      setFeedbackInput('');
      return;
    }

    setScoreInput(
      selectedSubmission?.score !== null && selectedSubmission?.score !== undefined
        ? String(selectedSubmission.score)
        : ''
    );
    setFeedbackInput(selectedSubmission?.feedback ?? '');
  }, [
    selectedAssignmentId,
    selectedStudentId,
    selectedSubmission?.score,
    selectedSubmission?.feedback,
  ]);

  async function handleCreateAssignment(event: FormEvent) {
    event.preventDefault();
    if (isReadOnly) return;

    setCreateError(null);
    setCreateSuccess(null);

    const parsedMaxScore = Number(maxScore);
    const parsedWeight = Number(weight);
    if (!Number.isFinite(parsedMaxScore) || parsedMaxScore <= 0) {
      setCreateError('Max score must be a number greater than 0.');
      return;
    }
    if (!Number.isFinite(parsedWeight) || parsedWeight <= 0 || parsedWeight > 100) {
      setCreateError('Weight must be a number between 0 and 100.');
      return;
    }
    if (!dueDate || Number.isNaN(Date.parse(dueDate))) {
      setCreateError('Please provide a valid due date.');
      return;
    }

    setCreating(true);
    try {
      const response = await fetch(`/api/teacher/courses/${courseId}/assignments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          topic: topic.trim(),
          category,
          maxScore: parsedMaxScore,
          weight: parsedWeight,
          dueDate: new Date(dueDate).toISOString(),
          description: description.trim(),
        }),
      });

      const json = (await response.json().catch(() => ({}))) as {
        assignment?: TeacherAssignmentItem;
        error?: string;
      };

      if (!response.ok) {
        setCreateError(json.error ?? 'Failed to create assignment.');
        return;
      }

      setTitle('');
      setTopic('');
      setCategory('HOMEWORK');
      setMaxScore('100');
      setWeight('10');
      setDueDate(getDefaultDueDateInput());
      setDescription('');
      setShowCreateForm(false);
      setCreateSuccess('Assignment created successfully.');
      await onRefresh();
      if (json.assignment?.id) {
        setSelectedAssignmentId(json.assignment.id);
      }
    } catch {
      setCreateError('Network error while creating assignment.');
    } finally {
      setCreating(false);
    }
  }

  function openEditAssignment() {
    if (!selectedAssignment) return;
    setEditTitle(selectedAssignment.title);
    setEditTopic(selectedAssignment.topic);
    setEditCategory(
      selectedAssignment.category &&
        selectedAssignment.category in ASSIGNMENT_CATEGORY_LABELS
        ? (selectedAssignment.category as AssignmentCategory)
        : 'HOMEWORK'
    );
    setEditMaxScore(String(selectedAssignment.maxScore));
    setEditWeight(String(selectedAssignment.weight));
    setEditDueDate(toLocalDateTimeValue(selectedAssignment.dueDate));
    setEditDescription(selectedAssignment.description ?? '');
    setManageError(null);
    setShowEditForm((prev) => !prev);
  }

  async function handleUpdateAssignment(event: FormEvent) {
    event.preventDefault();
    if (isReadOnly || !selectedAssignment) return;
    setManageError(null);

    const parsedMax = Number(editMaxScore);
    const parsedWeight = Number(editWeight);
    if (!Number.isFinite(parsedMax) || parsedMax <= 0) {
      setManageError('Max score must be greater than 0.');
      return;
    }
    if (!Number.isFinite(parsedWeight) || parsedWeight <= 0 || parsedWeight > 100) {
      setManageError('Weight must be between 0 and 100.');
      return;
    }
    if (!editDueDate || Number.isNaN(Date.parse(editDueDate))) {
      setManageError('Please provide a valid due date.');
      return;
    }

    setUpdatingAssignment(true);
    try {
      const response = await fetch(
        `/api/teacher/courses/${courseId}/assignments/${selectedAssignment.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: editTitle.trim(),
            topic: editTopic.trim(),
            category: editCategory,
            maxScore: parsedMax,
            weight: parsedWeight,
            dueDate: new Date(editDueDate).toISOString(),
            description: editDescription.trim(),
          }),
        }
      );
      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setManageError(json.error ?? 'Failed to update assignment.');
        return;
      }
      setShowEditForm(false);
      setCreateSuccess('Assessment updated.');
      await onRefresh();
    } catch {
      setManageError('Network error while updating assessment.');
    } finally {
      setUpdatingAssignment(false);
    }
  }

  async function handleDeleteAssignment() {
    if (isReadOnly || !selectedAssignment || deletingAssignment) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Delete "${selectedAssignment.title}"? This cannot be undone.`)
    ) {
      return;
    }
    setManageError(null);
    setDeletingAssignment(true);
    try {
      const response = await fetch(
        `/api/teacher/courses/${courseId}/assignments/${selectedAssignment.id}`,
        { method: 'DELETE' }
      );
      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setManageError(json.error ?? 'Failed to delete assessment.');
        return;
      }
      setCreateSuccess(`Deleted "${selectedAssignment.title}".`);
      setSelectedAssignmentId(null);
      await onRefresh();
    } catch {
      setManageError('Network error while deleting assessment.');
    } finally {
      setDeletingAssignment(false);
    }
  }

  async function handleDraftAIFeedback() {
    if (!selectedAssignment || !selectedStudent) return;

    setAiError(null);
    setGradeError(null);

    let parsedScore: number | null = null;
    if (scoreInput.trim() !== '') {
      const n = Number(scoreInput);
      if (!Number.isFinite(n) || n < 0 || n > selectedAssignment.maxScore) {
        setGradeError(
          `Score must be between 0 and ${selectedAssignment.maxScore} before drafting feedback.`
        );
        return;
      }
      parsedScore = n;
    }

    setDraftingAI(true);
    try {
      const response = await fetch(`/api/teacher/courses/${courseId}/ai/draft-feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentId: selectedAssignment.id,
          studentId: selectedStudent.studentId,
          score: parsedScore,
          teacherNotes: teacherNotes.trim(),
        }),
      });

      const json = (await response.json().catch(() => ({}))) as {
        draft?: FeedbackDraft;
        provider?: string;
        model?: string;
        error?: string;
        code?: string;
      };

      if (!response.ok || !json.draft) {
        setAiError({
          code: json.code ?? null,
          message: json.error ?? 'Unable to draft AI feedback.',
        });
        return;
      }

      setFeedbackInput(json.draft.draftFeedback);
      setAiDraftMeta({
        strengths: json.draft.strengths ?? [],
        improvements: json.draft.improvements ?? [],
        provider: json.provider ?? 'ai',
        model: json.model ?? '',
      });
    } catch {
      setAiError({
        code: 'NETWORK_ERROR',
        message: 'Network error while requesting AI feedback draft.',
      });
    } finally {
      setDraftingAI(false);
    }
  }

  async function handleSaveGrade(event: FormEvent) {
    event.preventDefault();
    if (isReadOnly || !selectedAssignment || !selectedStudent) return;

    setGradeError(null);
    setGradeSuccess(null);

    if (scoreInput.trim() === '') {
      setGradeError('Please enter a numeric score before saving.');
      return;
    }

    const numericScore = Number(scoreInput);
    if (
      !Number.isFinite(numericScore) ||
      numericScore < 0 ||
      numericScore > selectedAssignment.maxScore
    ) {
      setGradeError(`Score must be between 0 and ${selectedAssignment.maxScore}.`);
      return;
    }

    setSavingGrade(true);
    try {
      const response = await fetch(
        `/api/teacher/courses/${courseId}/submissions/${selectedAssignment.id}/${selectedStudent.studentId}/grade`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            score: numericScore,
            feedback: feedbackInput.trim() === '' ? null : feedbackInput.trim(),
          }),
        }
      );

      const json = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        setGradeError(json.error ?? 'Failed to save grade.');
        return;
      }

      setGradeSuccess(`Saved grade (${numericScore}/${selectedAssignment.maxScore}) for ${selectedStudent.studentName}.`);
      await onRefresh();
    } catch {
      setGradeError('Network error while saving grade.');
    } finally {
      setSavingGrade(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Create Assignment Header & Collapsible Form */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Assignments</h2>
            <p className="text-xs text-slate-500">
              Create weighted topic assignments and grade submitted or past-due missing work.
            </p>
          </div>

          {isReadOnly ? (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
              <Lock className="h-3.5 w-3.5" />
              Past term · Assignment creation disabled
            </span>
          ) : (
            <button
              type="button"
              onClick={() => {
                setShowCreateForm((prev) => !prev);
                setCreateError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              {showCreateForm ? 'Close Form' : 'New Assignment'}
            </button>
          )}
        </div>

        {createSuccess ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {createSuccess}
          </div>
        ) : null}

        {showCreateForm && !isReadOnly ? (
          <form
            onSubmit={handleCreateAssignment}
            className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Assignment Title *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Problem Set 4: Quadratic Functions"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Topic *</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Quadratics"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Max Score *</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={10000}
                  step="any"
                  value={maxScore}
                  onChange={(e) => setMaxScore(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Weight (%) *</label>
                <input
                  type="number"
                  required
                  min={0.5}
                  max={100}
                  step="any"
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Category *</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as AssignmentCategory)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                >
                  {ASSIGNMENT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {ASSIGNMENT_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Due Date *</label>
                <input
                  type="datetime-local"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Description / Instructions
                </label>
                <textarea
                  rows={2}
                  maxLength={4000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Instructions, rubric expectations, or submission guidelines..."
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>
            </div>

            {createError ? (
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                {createError}
              </div>
            ) : null}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {creating ? 'Creating...' : 'Create Assignment'}
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* Main Split: Assignment Selector + Submission Grading Panel */}
      {assignments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <FileText className="mx-auto h-9 w-9 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-800">No assignments yet</p>
          <p className="mt-1 text-xs text-slate-500">
            {isReadOnly
              ? 'This archived course has no recorded assignments.'
              : 'Click "New Assignment" above to create the first assignment for this course.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Assignment List */}
          <div className="space-y-2.5 lg:col-span-4">
            <h3 className="px-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Course Assignments ({assignments.length})
            </h3>
            <div className="space-y-2.5">
              {assignments.map((assignment) => {
                const isSelected = assignment.id === selectedAssignment?.id;
                const isPastDue = new Date(assignment.dueDate).getTime() < Date.now();
                const subMap = new Map(assignment.submissions.map((s) => [s.studentId, s]));

                let gradedCount = 0;
                let needsGradingCount = 0;
                let missingCount = 0;
                for (const student of roster) {
                  const state = getSubmissionState(
                    subMap.get(student.studentId),
                    assignment.dueDate
                  );
                  if (state === 'GRADED') gradedCount += 1;
                  else if (state === 'SUBMITTED') needsGradingCount += 1;
                  else if (state === 'MISSING') missingCount += 1;
                }

                return (
                  <button
                    key={assignment.id}
                    type="button"
                    onClick={() => setSelectedAssignmentId(assignment.id)}
                    className={`w-full rounded-2xl border p-4 text-left transition ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-500/15'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {getCategoryLabel(assignment.category)}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {assignment.topic}
                        </span>
                      </div>
                      <span className="text-[11px] font-medium text-slate-500">
                        {assignment.maxScore} pts · {assignment.weight}% wt
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-bold text-slate-900">{assignment.title}</p>
                    <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      Due {formatShortDate(assignment.dueDate)}
                      {isPastDue ? (
                        <span className="ml-1 font-medium text-amber-700">· Past due</span>
                      ) : null}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-medium">
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">
                        {gradedCount}/{roster.length} graded
                      </span>
                      {needsGradingCount > 0 ? (
                        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-indigo-800">
                          {needsGradingCount} to grade
                        </span>
                      ) : null}
                      {missingCount > 0 ? (
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">
                          {missingCount} missing
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Submission Grading Panel */}
          <div className="space-y-4 lg:col-span-8">
            {selectedAssignment ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="border-b border-slate-200 pb-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-bold text-slate-900">
                          {selectedAssignment.title}
                        </h3>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                          {getCategoryLabel(selectedAssignment.category)}
                        </span>
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                          {selectedAssignment.topic}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Due {formatDateTime(selectedAssignment.dueDate)} · Max Score:{' '}
                        {selectedAssignment.maxScore} · Weight: {selectedAssignment.weight}%
                      </p>
                    </div>

                    {!isReadOnly ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={openEditAssignment}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAssignment()}
                          disabled={deletingAssignment}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {deletingAssignment ? 'Deleting...' : 'Delete'}
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {manageError ? (
                    <div
                      role="alert"
                      className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      <span>{manageError}</span>
                    </div>
                  ) : null}

                  {showEditForm && !isReadOnly ? (
                    <form
                      onSubmit={handleUpdateAssignment}
                      className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5"
                    >
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-700">
                            Title *
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={160}
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700">
                            Category *
                          </label>
                          <select
                            value={editCategory}
                            onChange={(e) => setEditCategory(e.target.value as AssignmentCategory)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          >
                            {ASSIGNMENT_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {ASSIGNMENT_CATEGORY_LABELS[cat]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700">
                            Topic *
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={100}
                            value={editTopic}
                            onChange={(e) => setEditTopic(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          />
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700">
                            Max Score *
                          </label>
                          <input
                            type="number"
                            required
                            min={1}
                            max={10000}
                            step="any"
                            value={editMaxScore}
                            onChange={(e) => setEditMaxScore(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700">
                            Weight (%) *
                          </label>
                          <input
                            type="number"
                            required
                            min={0.5}
                            max={100}
                            step="any"
                            value={editWeight}
                            onChange={(e) => setEditWeight(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700">
                            Due Date *
                          </label>
                          <input
                            type="datetime-local"
                            required
                            value={editDueDate}
                            onChange={(e) => setEditDueDate(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Description
                        </label>
                        <textarea
                          rows={2}
                          maxLength={4000}
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowEditForm(false)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={updatingAssignment}
                          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                        >
                          {updatingAssignment ? 'Saving...' : 'Save Assessment'}
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {selectedAssignment.description ? (
                    <p className="mt-2.5 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                      {selectedAssignment.description}
                    </p>
                  ) : null}
                </div>

                {roster.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    No active students enrolled in this course yet.
                  </div>
                ) : (
                  <div className="mt-4 grid gap-5 md:grid-cols-12">
                    {/* Roster Submissions List */}
                    <div className="space-y-1.5 md:col-span-5">
                      <p className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                        Student Submissions
                      </p>
                      <div className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
                        {roster.map((student) => {
                          const sub = submissionByStudent.get(student.studentId);
                          const state = getSubmissionState(sub, selectedAssignment.dueDate);
                          const badge = STATUS_BADGE_MAP[state];
                          const isActiveStudent = student.studentId === selectedStudentId;

                          return (
                            <button
                              key={student.studentId}
                              type="button"
                              onClick={() => setSelectedStudentId(student.studentId)}
                              className={`w-full rounded-xl border p-3 text-left transition ${
                                isActiveStudent
                                  ? 'border-indigo-500 bg-indigo-50/50 ring-1 ring-indigo-500/20'
                                  : 'border-slate-200 bg-white hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-slate-900">
                                    {student.studentName}
                                  </p>
                                  <p className="truncate text-[11px] text-slate-500">
                                    {student.studentEmail}
                                  </p>
                                </div>
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                              </div>
                              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                                <span>
                                  {sub?.score !== null && sub?.score !== undefined
                                    ? `Score: ${sub.score}/${selectedAssignment.maxScore}`
                                    : state === 'MISSING'
                                      ? 'Past-due · Gradeable as 0 or override'
                                      : 'Not graded'}
                                </span>
                                {sub?.isLate ? (
                                  <span className="font-semibold text-amber-700">Late</span>
                                ) : null}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Grading & AI Feedback Editor */}
                    <div className="md:col-span-7">
                      {selectedStudent ? (
                        <form
                          onSubmit={handleSaveGrade}
                          className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <UserCheck className="h-4 w-4 text-indigo-600" />
                              <div>
                                <p className="text-sm font-bold text-slate-900">
                                  {selectedStudent.studentName}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {selectedSubmission?.submittedAt
                                    ? `Submitted ${formatDateTime(selectedSubmission.submittedAt)}${
                                        selectedSubmission.isLate ? ' (Late)' : ''
                                      }`
                                    : getSubmissionState(
                                          selectedSubmission,
                                          selectedAssignment.dueDate
                                        ) === 'MISSING'
                                      ? 'Past-due missing entry (no submission uploaded)'
                                      : 'No submission uploaded yet'}
                                </p>
                              </div>
                            </div>
                          </div>

                          {/* Student Submission Text */}
                          <div className="rounded-xl border border-slate-200 bg-white p-3">
                            <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                              Submission Content
                            </p>
                            {selectedSubmission?.content ? (
                              <p className="mt-1.5 max-h-36 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-800">
                                {selectedSubmission.content}
                              </p>
                            ) : (
                              <p className="mt-1.5 text-xs italic text-slate-400">
                                {getSubmissionState(
                                  selectedSubmission,
                                  selectedAssignment.dueDate
                                ) === 'MISSING'
                                  ? 'No submission recorded. You can still record a score (e.g., 0) and feedback for this past-due assignment.'
                                  : 'Student has not submitted work yet.'}
                              </p>
                            )}
                          </div>

                          {/* Score + Teacher AI Notes */}
                          <div className="grid gap-3 sm:grid-cols-3">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                Score (0–{selectedAssignment.maxScore}) *
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={selectedAssignment.maxScore}
                                step="any"
                                disabled={isReadOnly}
                                value={scoreInput}
                                onChange={(e) => setScoreInput(e.target.value)}
                                placeholder={`0 - ${selectedAssignment.maxScore}`}
                                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                              />
                            </div>

                            <div className="sm:col-span-2">
                              <label className="block text-xs font-semibold text-slate-700">
                                Teacher Notes for AI (optional)
                              </label>
                              <input
                                type="text"
                                maxLength={2000}
                                disabled={isReadOnly}
                                value={teacherNotes}
                                onChange={(e) => setTeacherNotes(e.target.value)}
                                placeholder="e.g. Strong setup, check sign error on step 3"
                                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                              />
                            </div>
                          </div>

                          {/* AI Draft Feedback Action & Error Banner */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="text-xs font-semibold text-slate-700">
                              Student Feedback
                            </label>
                            <button
                              type="button"
                              onClick={() => void handleDraftAIFeedback()}
                              disabled={isReadOnly || draftingAI}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              {draftingAI ? 'Drafting AI Feedback...' : 'Draft AI Feedback'}
                            </button>
                          </div>

                          {aiError ? (
                            <AIErrorBanner
                              errorCode={aiError.code}
                              message={aiError.message}
                              onRetry={() => void handleDraftAIFeedback()}
                            />
                          ) : null}

                          <textarea
                            rows={5}
                            maxLength={4000}
                            disabled={isReadOnly}
                            value={feedbackInput}
                            onChange={(e) => setFeedbackInput(e.target.value)}
                            placeholder="Write constructive feedback or click 'Draft AI Feedback' to generate an editable draft..."
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs leading-relaxed text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                          />

                          {aiDraftMeta ? (
                            <div className="rounded-xl border border-indigo-100 bg-white p-3 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-indigo-700">
                                  AI Draft Notes (Editable above before saving)
                                </span>
                                <span className="font-mono text-[10px] text-slate-500">
                                  {aiDraftMeta.provider} / {aiDraftMeta.model}
                                </span>
                              </div>
                              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                {aiDraftMeta.strengths.length > 0 ? (
                                  <div>
                                    <p className="font-semibold text-emerald-700">Strengths</p>
                                    <ul className="mt-1 list-inside list-disc space-y-0.5 text-slate-600">
                                      {aiDraftMeta.strengths.map((item, idx) => (
                                        <li key={idx}>{item}</li>
                                      ))}
                                    </ul>
                                  </div>
                                ) : null}
                                {aiDraftMeta.improvements.length > 0 ? (
                                  <div>
                                    <p className="font-semibold text-amber-700">Improvements</p>
                                    <ul className="mt-1 list-inside list-disc space-y-0.5 text-slate-600">
                                      {aiDraftMeta.improvements.map((item, idx) => (
                                        <li key={idx}>{item}</li>
                                      ))}
                                    </ul>
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          ) : null}

                          {gradeError ? (
                            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                              {gradeError}
                            </div>
                          ) : null}

                          {gradeSuccess ? (
                            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                              {gradeSuccess}
                            </div>
                          ) : null}

                          <div className="flex items-center justify-between gap-2 pt-1">
                            {selectedSubmission?.gradedAt ? (
                              <span className="text-[11px] text-slate-500">
                                Last graded {formatDateTime(selectedSubmission.gradedAt)}
                              </span>
                            ) : (
                              <span />
                            )}

                            <button
                              type="submit"
                              disabled={isReadOnly || savingGrade}
                              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {isReadOnly
                                ? 'Read-Only Term'
                                : savingGrade
                                  ? 'Saving Grade...'
                                  : 'Save Grade'}
                            </button>
                          </div>
                        </form>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
