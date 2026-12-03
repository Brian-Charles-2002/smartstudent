import { describe, expect, it } from 'vitest';
import {
  parseChatBlocks,
  parseInlineSpans,
  type InlineSpan,
} from '@/lib/admin/chatFormatting';

function flattenBlockText(spans: InlineSpan[]): string {
  return spans.map((s) => s.text).join('');
}

describe('Admin Chat Rich Text Formatting', () => {
  it('parses the exact reported reply cleanly without leaving asterisks, hashes, or backticks', () => {
    const sample = [
      'You currently have **16 active students** in',
      '**Term 3 2026** (all 16 are enrolled in courses).',
      '',
      '### Breakdown',
      '* **Residency:** 8 Day Scholars, 8 Boarding',
      'Scholars',
      '* **By Class Placement:**',
      ' * **Grade 6 East:** 4 students',
      ' * **Form 2A:** 4 students',
      ' * **Form 4 Science:** 4 students',
      ' * **Form 4 Arts:** 0 students',
      ' * **Upper 6 Commercials:** 4 students',
      '',
      'To view or manage individual student accounts and placements, go to **`/admin/users`**.',
    ].join('\n');

    const blocks = parseChatBlocks(sample);

    // Every block should be completely free of raw markdown characters
    for (const block of blocks) {
      if (block.type === 'bullet-list' || block.type === 'numbered-list') {
        for (const item of block.items) {
          const text = flattenBlockText(item.spans);
          expect(text).not.toContain('*');
          expect(text).not.toContain('#');
          expect(text).not.toContain('`');
        }
      } else {
        const text = flattenBlockText(block.spans);
        expect(text).not.toContain('*');
        expect(text).not.toContain('#');
        expect(text).not.toContain('`');
      }
    }

    const heading = blocks.find((b) => b.type === 'heading');
    expect(heading).toBeDefined();
    expect(flattenBlockText(heading!.spans)).toBe('Breakdown');

    const bulletList = blocks.find((b) => b.type === 'bullet-list');
    expect(bulletList).toBeDefined();
    expect(bulletList!.type).toBe('bullet-list');
    if (bulletList && bulletList.type === 'bullet-list') {
      expect(bulletList.items[0].depth).toBe(0);
      expect(bulletList.items[2].depth).toBe(1);
      expect(bulletList.items[2].spans[0]).toEqual({
        type: 'bold',
        text: 'Grade 6 East:',
      });
    }

    const lastParagraph = blocks[blocks.length - 1];
    expect(lastParagraph.type).toBe('paragraph');
    const linkSpan = lastParagraph.type === 'paragraph'
      ? lastParagraph.spans.find((s) => s.type === 'admin-link')
      : undefined;
    expect(linkSpan).toEqual({
      type: 'admin-link',
      text: '/admin/users',
      href: '/admin/users',
      bold: true,
    });
  });

  it('handles partial unclosed bold markers during streaming and numbered lists cleanly', () => {
    const partialSpans = parseInlineSpans('Total **16 active');
    expect(flattenBlockText(partialSpans)).toBe('Total 16 active');
    expect(flattenBlockText(partialSpans)).not.toContain('*');

    const numbered = parseChatBlocks('1. Open `/admin/fees`\n2. Record a *USD* payment');
    expect(numbered).toHaveLength(1);
    expect(numbered[0].type).toBe('numbered-list');
    if (numbered[0].type === 'numbered-list') {
      expect(numbered[0].items).toHaveLength(2);
      expect(numbered[0].items[0].spans[1]).toEqual({
        type: 'admin-link',
        text: '/admin/fees',
        href: '/admin/fees',
      });
      expect(numbered[0].items[1].spans[1]).toEqual({
        type: 'italic',
        text: 'USD',
      });
    }
  });

  it('parses /teacher/... routes as clickable teacher-link spans without raw asterisks or backticks', () => {
    const input = 'Open **`/teacher/homeroom`** or `/teacher/courses/abc`';
    const spans = parseInlineSpans(input);

    expect(flattenBlockText(spans)).not.toContain('*');
    expect(flattenBlockText(spans)).not.toContain('`');

    const teacherLinks = spans.filter((s) => s.type === 'teacher-link');
    expect(teacherLinks).toEqual([
      {
        type: 'teacher-link',
        text: '/teacher/homeroom',
        href: '/teacher/homeroom',
        bold: true,
      },
      {
        type: 'teacher-link',
        text: '/teacher/courses/abc',
        href: '/teacher/courses/abc',
      },
    ]);
  });

  it('parses /student/... routes as clickable student-link spans without raw asterisks or backticks', () => {
    const input = 'Check **`/student/assignments`** or `/student/report-card`';
    const spans = parseInlineSpans(input);

    expect(flattenBlockText(spans)).not.toContain('*');
    expect(flattenBlockText(spans)).not.toContain('`');

    const studentLinks = spans.filter((s) => s.type === 'student-link');
    expect(studentLinks).toEqual([
      {
        type: 'student-link',
        text: '/student/assignments',
        href: '/student/assignments',
        bold: true,
      },
      {
        type: 'student-link',
        text: '/student/report-card',
        href: '/student/report-card',
      },
    ]);
  });
});
