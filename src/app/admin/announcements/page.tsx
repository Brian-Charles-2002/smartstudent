'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Megaphone,
  Pin,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AIErrorBanner } from '@/components/AIErrorBanner';
import { formatDateTime } from '@/lib/admin/formatters';

type AudienceType = 'ALL' | 'TEACHERS' | 'STUDENTS' | 'DIVISION' | 'CLASS';
type PriorityType = 'NORMAL' | 'IMPORTANT' | 'URGENT';
type DivisionType = 'PRIMARY' | 'SECONDARY';

interface SchoolClassOption {
  id: string;
  name: string;
  level: string;
  division: string;
  term: { id: string; name: string; isActive: boolean };
}

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  audience: AudienceType;
  targetDivision: DivisionType | null;
  targetClassId: string | null;
  priority: PriorityType;
  isPinned: boolean;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  isExpired: boolean;
  targetClass: { id: string; name: string } | null;
  publishedBy: { id: string; name: string; email: string; role: string };
}

const PRIORITY_BADGE: Record<PriorityType, string> = {
  NORMAL: 'bg-slate-100 text-slate-700 ring-slate-200',
  IMPORTANT: 'bg-amber-50 text-amber-800 ring-amber-200',
  URGENT: 'bg-rose-50 text-rose-700 ring-rose-200',
};

function toLocalDateTimeInput(isoString: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function formatAudienceLabel(item: AnnouncementRow): string {
  if (item.audience === 'DIVISION') {
    return item.targetDivision === 'PRIMARY'
      ? 'Primary Division (Grade 1–7)'
      : 'Secondary Division (Form 1–6)';
  }
  if (item.audience === 'CLASS') {
    return `Class: ${item.targetClass?.name ?? item.targetClassId ?? 'Unknown'}`;
  }
  if (item.audience === 'TEACHERS') return 'All Teachers';
  if (item.audience === 'STUDENTS') return 'All Scholars';
  return 'Whole School';
}

export default function AdminAnnouncementsPage() {
  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);
  const [classes, setClasses] = useState<SchoolClassOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Composer / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AnnouncementRow | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<AudienceType>('ALL');
  const [targetDivision, setTargetDivision] = useState<DivisionType>('SECONDARY');
  const [targetClassId, setTargetClassId] = useState('');
  const [priority, setPriority] = useState<PriorityType>('NORMAL');
  const [isPinned, setIsPinned] = useState(false);
  const [expiresAt, setExpiresAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // AI Draft state
  const [aiTopic, setAiTopic] = useState('');
  const [aiTone, setAiTone] = useState('clear, respectful, and authoritative');
  const [aiDrafting, setAiDrafting] = useState(false);
  const [aiError, setAiError] = useState<{ code: string | null; message: string } | null>(null);
  const [aiMeta, setAiMeta] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [annRes, classesRes] = await Promise.all([
        fetch('/api/admin/announcements', { cache: 'no-store' }),
        fetch('/api/admin/classes', { cache: 'no-store' }),
      ]);
      const [annJson, classesJson] = (await Promise.all([
        annRes.json().catch(() => ({})),
        classesRes.json().catch(() => ({})),
      ])) as [
        { announcements?: AnnouncementRow[]; error?: string },
        { classes?: SchoolClassOption[] },
      ];

      if (!annRes.ok) {
        setBanner({ type: 'error', message: annJson.error ?? 'Failed to load announcements.' });
        return;
      }

      const loadedClasses = classesJson.classes ?? [];
      setAnnouncements(annJson.announcements ?? []);
      setClasses(loadedClasses);
      if (loadedClasses.length > 0) {
        setTargetClassId((prev) => prev || loadedClasses[0].id);
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error while loading announcements.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function openCreateModal() {
    setEditingItem(null);
    setTitle('');
    setBody('');
    setAudience('ALL');
    setTargetDivision('SECONDARY');
    setTargetClassId(classes[0]?.id ?? '');
    setPriority('NORMAL');
    setIsPinned(false);
    setExpiresAt('');
    setFormError(null);
    setAiTopic('');
    setAiError(null);
    setAiMeta(null);
    setModalOpen(true);
  }

  function openEditModal(item: AnnouncementRow) {
    setEditingItem(item);
    setTitle(item.title);
    setBody(item.body);
    setAudience(item.audience);
    setTargetDivision(item.targetDivision ?? 'SECONDARY');
    setTargetClassId(item.targetClassId ?? classes[0]?.id ?? '');
    setPriority(item.priority);
    setIsPinned(item.isPinned);
    setExpiresAt(toLocalDateTimeInput(item.expiresAt));
    setFormError(null);
    setAiTopic('');
    setAiError(null);
    setAiMeta(null);
    setModalOpen(true);
  }

  async function handleDraftWithAI() {
    if (!aiTopic.trim()) {
      setAiError({
        code: 'VALIDATION_ERROR',
        message: 'Enter a notice topic first (e.g. Term 3 ZIMSEC mock exam timetable & fee reminder).',
      });
      return;
    }
    setAiDrafting(true);
    setAiError(null);
    setAiMeta(null);

    try {
      const response = await fetch('/api/admin/announcements/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: aiTopic.trim(),
          audience,
          priority,
          tone: aiTone.trim() || undefined,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        draft?: { title: string; body: string; suggestedPriority: PriorityType };
        provider?: string;
        model?: string;
        error?: string;
        code?: string;
      };

      if (!response.ok || !json.draft) {
        setAiError({
          code: json.code ?? null,
          message: json.error ?? 'Failed to draft announcement with AI.',
        });
        return;
      }

      setTitle(json.draft.title);
      setBody(json.draft.body);
      setPriority(json.draft.suggestedPriority);
      setAiMeta(`Drafted via ${json.provider ?? 'AI'} / ${json.model ?? 'model'}`);
    } catch {
      setAiError({
        code: 'NETWORK_ERROR',
        message: 'Network error while drafting announcement with AI.',
      });
    } finally {
      setAiDrafting(false);
    }
  }

  async function handleSaveAnnouncement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const endpoint = editingItem
        ? `/api/admin/announcements/${editingItem.id}`
        : '/api/admin/announcements';
      const method = editingItem ? 'PATCH' : 'POST';

      const response = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          body: body.trim(),
          audience,
          targetDivision: audience === 'DIVISION' ? targetDivision : null,
          targetClassId: audience === 'CLASS' ? targetClassId : null,
          priority,
          isPinned,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        }),
      });

      const json = (await response.json().catch(() => ({}))) as {
        announcement?: AnnouncementRow;
        error?: string;
      };
      if (!response.ok) {
        setFormError(json.error ?? 'Failed to save announcement.');
        return;
      }

      setModalOpen(false);
      setBanner({
        type: 'success',
        message: `${editingItem ? 'Updated' : 'Published'} notice "${json.announcement?.title ?? title}".`,
      });
      await loadAll();
    } catch {
      setFormError('Network error while saving announcement.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTogglePin(item: AnnouncementRow) {
    setBanner(null);
    try {
      const response = await fetch(`/api/admin/announcements/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPinned: !item.isPinned }),
      });
      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setBanner({ type: 'error', message: json.error ?? 'Failed to update pin status.' });
        return;
      }
      await loadAll();
    } catch {
      setBanner({ type: 'error', message: 'Network error while toggling pin.' });
    }
  }

  async function handleDelete(item: AnnouncementRow) {
    setBanner(null);
    try {
      const response = await fetch(`/api/admin/announcements/${item.id}`, {
        method: 'DELETE',
      });
      const json = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setBanner({ type: 'error', message: json.error ?? 'Failed to delete announcement.' });
        return;
      }
      setBanner({ type: 'success', message: `Deleted "${item.title}".` });
      await loadAll();
    } catch {
      setBanner({ type: 'error', message: 'Network error while deleting announcement.' });
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            School Announcements
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Publish targeted notices to the whole school, teachers, scholars, divisions, or specific
            classes — with optional AI drafting.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          New Announcement
        </button>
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

      {/* Announcements List */}
      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="h-28 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
      ) : announcements.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <Megaphone className="mx-auto h-7 w-7 text-slate-400" />
          <p className="mt-2 text-sm font-semibold text-slate-800">No announcements yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Click &ldquo;New Announcement&rdquo; to publish a notice or draft one with AI.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {announcements.map((item) => (
            <article
              key={item.id}
              className={`rounded-2xl border bg-white p-5 shadow-xs ${
                item.isPinned ? 'border-indigo-300 bg-indigo-50/20' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.isPinned ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                        <Pin className="h-3 w-3" />
                        Pinned
                      </span>
                    ) : null}
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${PRIORITY_BADGE[item.priority]}`}
                    >
                      {item.priority}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                      {formatAudienceLabel(item)}
                    </span>
                    {item.isExpired ? (
                      <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                        Expired
                      </span>
                    ) : null}
                  </div>
                  <h2 className="text-base font-bold text-slate-900">{item.title}</h2>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleTogglePin(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Pin className="h-3.5 w-3.5" />
                    {item.isPinned ? 'Unpin' : 'Pin'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>

              <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                {item.body}
              </p>

              <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                Published by {item.publishedBy.name} · {formatDateTime(item.createdAt)}
                {item.expiresAt ? ` · Expires ${formatDateTime(item.expiresAt)}` : ''}
              </p>
            </article>
          ))}
        </div>
      )}

      {/* Create / Edit Announcement Modal */}
      {modalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editingItem ? 'Edit Announcement' : 'New School Announcement'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* AI Assistant Box */}
            <div className="mt-4 space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-900">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  AI Notice Drafting Assistant
                </div>
                {aiMeta ? <span className="text-[11px] text-indigo-700">{aiMeta}</span> : null}
              </div>

              {aiError ? (
                <AIErrorBanner
                  errorCode={aiError.code}
                  message={aiError.message}
                  onRetry={() => void handleDraftWithAI()}
                />
              ) : null}

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  placeholder="Topic (e.g. Term 3 ZIMSEC exam prep & boarding exeat weekend)"
                  className="flex-1 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={aiDrafting}
                  onClick={() => void handleDraftWithAI()}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {aiDrafting ? 'Drafting...' : 'Draft with AI'}
                </button>
              </div>
              <input
                type="text"
                value={aiTone}
                onChange={(e) => setAiTone(e.target.value)}
                placeholder="Optional tone (e.g. warm, concise, urgent)"
                className="w-full rounded-xl border border-indigo-200/80 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <form onSubmit={handleSaveAnnouncement} className="mt-4 space-y-4">
              {formError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {formError}
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Audience</label>
                  <select
                    value={audience}
                    onChange={(e) => setAudience(e.target.value as AudienceType)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="ALL">Whole School (Teachers &amp; Scholars)</option>
                    <option value="TEACHERS">Teachers Only</option>
                    <option value="STUDENTS">Scholars Only</option>
                    <option value="DIVISION">Specific Division (Primary / Secondary)</option>
                    <option value="CLASS">Specific Class / Stream</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as PriorityType)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="NORMAL">Normal</option>
                    <option value="IMPORTANT">Important</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </div>
              </div>

              {audience === 'DIVISION' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Target Division
                  </label>
                  <select
                    value={targetDivision}
                    onChange={(e) => setTargetDivision(e.target.value as DivisionType)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="PRIMARY">Primary (Grade 1–7)</option>
                    <option value="SECONDARY">Secondary (Form 1–6)</option>
                  </select>
                </div>
              ) : null}

              {audience === 'CLASS' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Target Class / Stream
                  </label>
                  <select
                    required
                    value={targetClassId}
                    onChange={(e) => setTargetClassId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {classes.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.name} ({sc.term.name})
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-semibold text-slate-700">Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Term 3 ZIMSEC Consultation & Assembly Notice"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Message Body</label>
                <textarea
                  rows={5}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write the official school announcement..."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Expires At (Optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={isPinned}
                      onChange={(e) => setIsPinned(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                    />
                    Pin notice to top of boards
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {submitting
                    ? 'Saving...'
                    : editingItem
                      ? 'Save Changes'
                      : 'Publish Announcement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
