'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import {
  parseChatBlocks,
  type InlineSpan,
} from '@/lib/admin/chatFormatting';

function renderInlineSpans(spans: InlineSpan[]) {
  return spans.map((span, idx) => {
    if (span.type === 'bold') {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {span.text}
        </strong>
      );
    }
    if (span.type === 'italic') {
      return (
        <em key={idx} className="italic">
          {span.text}
        </em>
      );
    }
    if (span.type === 'code') {
      return (
        <code
          key={idx}
          className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] text-slate-900"
        >
          {span.text}
        </code>
      );
    }
    if (
      span.type === 'admin-link' ||
      span.type === 'teacher-link' ||
      span.type === 'student-link'
    ) {
      return (
        <Link
          key={idx}
          href={span.href}
          className={`inline-flex items-center rounded-md bg-indigo-50 px-1.5 py-0.5 text-indigo-700 underline decoration-indigo-300 underline-offset-2 transition hover:bg-indigo-100 ${
            span.bold ? 'font-semibold' : 'font-medium'
          }`}
        >
          {span.text}
        </Link>
      );
    }
    return <span key={idx}>{span.text}</span>;
  });
}

/**
 * Renders AI assistant replies with clean headings, nested lists, and clickable
 * portal route links with zero raw markdown asterisks or backticks.
 */
export function FormattedChatMessage({ content }: { content: string }) {
  const blocks = useMemo(() => parseChatBlocks(content), [content]);

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2 text-xs leading-relaxed text-slate-800">
      {blocks.map((block, blockIdx) => {
        if (block.type === 'heading') {
          return (
            <h3
              key={blockIdx}
              className="pt-1 text-xs font-semibold text-slate-900 first:pt-0"
            >
              {renderInlineSpans(block.spans)}
            </h3>
          );
        }

        if (block.type === 'bullet-list') {
          return (
            <ul key={blockIdx} className="space-y-1">
              {block.items.map((item, itemIdx) => (
                <li
                  key={itemIdx}
                  className={`flex items-start gap-2 ${item.depth === 1 ? 'pl-4' : ''}`}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                      item.depth === 1
                        ? 'border border-slate-400 bg-transparent'
                        : 'bg-slate-400'
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    {renderInlineSpans(item.spans)}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'numbered-list') {
          return (
            <ol key={blockIdx} className="list-decimal space-y-1 pl-4">
              {block.items.map((item, itemIdx) => (
                <li
                  key={itemIdx}
                  className={item.depth === 1 ? 'ml-3' : undefined}
                >
                  {renderInlineSpans(item.spans)}
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={blockIdx} className="whitespace-pre-wrap">
            {renderInlineSpans(block.spans)}
          </p>
        );
      })}
    </div>
  );
}
