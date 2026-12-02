'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, Megaphone, Pin } from 'lucide-react';
import { formatShortDate } from '@/lib/admin/formatters';

export interface AnnouncementNotice {
  id: string;
  title: string;
  body: string;
  audience: string;
  targetDivision: string | null;
  targetClassId: string | null;
  priority: string;
  isPinned: boolean;
  expiresAt: string | null;
  createdAt: string;
  targetClass?: {
    id: string;
    name: string;
    level: string;
    division: string;
    stream: string;
  } | null;
  publishedBy?: {
    id: string;
    name: string;
    role: string;
  } | null;
}

const PRIORITY_BADGE: Record<string, string> = {
  URGENT: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
  IMPORTANT: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
  NORMAL: 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200',
};

function formatAudienceBadge(notice: AnnouncementNotice): string {
  if (notice.audience === 'ALL') return 'All School';
  if (notice.audience === 'TEACHERS') return 'Teachers';
  if (notice.audience === 'STUDENTS') return 'Scholars';
  if (notice.audience === 'DIVISION' && notice.targetDivision) {
    return notice.targetDivision === 'PRIMARY' ? 'Primary Division' : 'Secondary Division';
  }
  if (notice.audience === 'CLASS' && notice.targetClass?.name) {
    return notice.targetClass.name;
  }
  return notice.audience;
}

export function AnnouncementsBanner({
  announcements,
  heading = 'School Notices & Announcements',
}: {
  announcements: AnnouncementNotice[];
  heading?: string;
}) {
  const [expanded, setExpanded] = useState(false);

  if (announcements.length === 0) {
    return null;
  }

  const visibleNotices = expanded ? announcements : announcements.slice(0, 2);
  const hasMore = announcements.length > 2;

  return (
    <section
      aria-label={heading}
      className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/60 via-white to-white p-5 shadow-xs"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
            <Megaphone className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">{heading}</h2>
            <p className="text-xs text-slate-500">
              {announcements.length} active notice{announcements.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        {hasMore ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {expanded ? (
              <>
                Show fewer
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                View all ({announcements.length})
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        ) : null}
      </div>

      <div className="space-y-2.5">
        {visibleNotices.map((notice) => {
          const priorityClass = PRIORITY_BADGE[notice.priority] ?? PRIORITY_BADGE.NORMAL;
          return (
            <article
              key={notice.id}
              className={`rounded-xl border p-3.5 ${
                notice.isPinned || notice.priority === 'URGENT'
                  ? 'border-indigo-200 bg-white shadow-2xs'
                  : 'border-slate-200/80 bg-white/90'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {notice.isPinned ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                      <Pin className="h-3 w-3" aria-hidden="true" />
                      Pinned
                    </span>
                  ) : null}
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${priorityClass}`}
                  >
                    {notice.priority}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {formatAudienceBadge(notice)}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500">
                  {formatShortDate(notice.createdAt)}
                  {notice.publishedBy?.name ? ` · ${notice.publishedBy.name}` : ''}
                </span>
              </div>

              <h3 className="mt-2 text-sm font-bold text-slate-900">{notice.title}</h3>
              <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">
                {notice.body}
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
