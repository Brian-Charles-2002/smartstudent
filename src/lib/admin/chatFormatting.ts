export type InlineSpan =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string }
  | { type: 'code'; text: string }
  | { type: 'admin-link'; text: string; href: string; bold?: boolean }
  | { type: 'teacher-link'; text: string; href: string; bold?: boolean }
  | { type: 'student-link'; text: string; href: string; bold?: boolean };

export interface ChatListItem {
  depth: 0 | 1;
  spans: InlineSpan[];
}

export type ChatBlock =
  | { type: 'heading'; spans: InlineSpan[] }
  | { type: 'paragraph'; spans: InlineSpan[] }
  | { type: 'bullet-list'; items: ChatListItem[] }
  | { type: 'numbered-list'; items: ChatListItem[] };

const PORTAL_ROUTE_EXACT_RE = /^\/(?:admin|teacher|student)(?:\/[a-zA-Z0-9_-]+)*$/;

function toPortalLinkSpan(href: string, bold?: boolean): InlineSpan {
  const type = href.startsWith('/teacher')
    ? 'teacher-link'
    : href.startsWith('/student')
      ? 'student-link'
      : 'admin-link';
  return { type, text: href, href, ...(bold ? { bold: true } : {}) };
}

function cleanUnmatchedMarkers(raw: string): string {
  // Remove leftover markdown emphasis/code delimiters without mangling normal prose
  return raw.replace(/\*{1,3}/g, '').replace(/`/g, '');
}

function pushTextOrPortalLinks(out: InlineSpan[], text: string, bold = false): void {
  const cleaned = cleanUnmatchedMarkers(text);
  if (!cleaned) return;

  const routeFinder = /\/(?:admin|teacher|student)(?:\/[a-zA-Z0-9_-]+)*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = routeFinder.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      const slice = cleaned.slice(lastIndex, match.index);
      out.push(bold ? { type: 'bold', text: slice } : { type: 'text', text: slice });
    }
    const href = match[0];
    out.push(toPortalLinkSpan(href, bold));
    lastIndex = match.index + href.length;
  }

  if (lastIndex < cleaned.length) {
    const tail = cleaned.slice(lastIndex);
    out.push(bold ? { type: 'bold', text: tail } : { type: 'text', text: tail });
  }
}

/**
 * Tokenizes bold (`**...**`), italic (`*...*`), inline code (`` `...` ``),
 * and clickable `/admin/...` or `/teacher/...` links while ensuring no raw asterisks or backticks leak.
 */
export function parseInlineSpans(input: string): InlineSpan[] {
  const spans: InlineSpan[] = [];
  let cursor = 0;

  while (cursor < input.length) {
    // 1. Bold wrapped span: **...** (may wrap backticked /admin/... or /teacher/... paths)
    if (input.startsWith('**', cursor)) {
      const end = input.indexOf('**', cursor + 2);
      if (end !== -1) {
        const inner = input.slice(cursor + 2, end).replace(/`/g, '');
        pushTextOrPortalLinks(spans, inner, true);
        cursor = end + 2;
        continue;
      }
    }

    // 2. Inline code span: `...`
    if (input[cursor] === '`') {
      const end = input.indexOf('`', cursor + 1);
      if (end !== -1) {
        const inner = cleanUnmatchedMarkers(input.slice(cursor + 1, end));
        const trimmed = inner.trim();
        if (PORTAL_ROUTE_EXACT_RE.test(trimmed)) {
          spans.push(toPortalLinkSpan(trimmed));
        } else if (inner.length > 0) {
          spans.push({ type: 'code', text: inner });
        }
        cursor = end + 1;
        continue;
      }
    }

    // 3. Italic span: *...* (single asterisk not followed by space or another asterisk)
    if (
      input[cursor] === '*' &&
      cursor + 1 < input.length &&
      input[cursor + 1] !== '*' &&
      input[cursor + 1] !== ' '
    ) {
      const end = input.indexOf('*', cursor + 1);
      if (end !== -1 && end > cursor + 1) {
        const inner = cleanUnmatchedMarkers(input.slice(cursor + 1, end));
        if (inner.length > 0) {
          const trimmed = inner.trim();
          if (PORTAL_ROUTE_EXACT_RE.test(trimmed)) {
            spans.push(toPortalLinkSpan(trimmed));
          } else {
            spans.push({ type: 'italic', text: inner });
          }
        }
        cursor = end + 1;
        continue;
      }
    }

    // 4. Plain text run up to the next special token
    const nextStar = input.indexOf('*', cursor + 1);
    const nextTick = input.indexOf('`', cursor + 1);
    let nextSpecial = input.length;
    if (nextStar !== -1) nextSpecial = Math.min(nextSpecial, nextStar);
    if (nextTick !== -1) nextSpecial = Math.min(nextSpecial, nextTick);

    const chunk = input.slice(cursor, nextSpecial);
    pushTextOrPortalLinks(spans, chunk, false);
    cursor = nextSpecial;
  }

  return spans;
}

/**
 * Parses model chat text into clean heading, paragraph, and nested list blocks
 * with zero HTML injection and zero raw Markdown symbols.
 */
export function parseChatBlocks(rawText: string): ChatBlock[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const blocks: ChatBlock[] = [];
  let paragraphLines: string[] = [];
  let sawBlankLine = true;

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const joined = paragraphLines.join('\n').trim();
    if (joined.length > 0) {
      blocks.push({
        type: 'paragraph',
        spans: parseInlineSpans(joined),
      });
    }
    paragraphLines = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      flushParagraph();
      sawBlankLine = true;
      continue;
    }

    // Heading (# Heading, ## Heading, ### Heading)
    const headingMatch = /^#{1,6}\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushParagraph();
      sawBlankLine = false;
      blocks.push({
        type: 'heading',
        spans: parseInlineSpans(headingMatch[1].trim()),
      });
      continue;
    }

    // Bullet item (* item, - item, • item, with optional indentation for nested sub-bullets)
    const bulletMatch = /^(\s*)([*\-•])\s+(.+)$/.exec(line);
    if (bulletMatch) {
      flushParagraph();
      sawBlankLine = false;
      const depth: 0 | 1 = bulletMatch[1].length >= 1 ? 1 : 0;
      const item: ChatListItem = {
        depth,
        spans: parseInlineSpans(bulletMatch[3].trim()),
      };
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'bullet-list') {
        prev.items.push(item);
      } else {
        blocks.push({ type: 'bullet-list', items: [item] });
      }
      continue;
    }

    // Numbered item (1. item)
    const numberedMatch = /^(\s*)\d+[.)]\s+(.+)$/.exec(line);
    if (numberedMatch) {
      flushParagraph();
      sawBlankLine = false;
      const depth: 0 | 1 = numberedMatch[1].length >= 1 ? 1 : 0;
      const item: ChatListItem = {
        depth,
        spans: parseInlineSpans(numberedMatch[2].trim()),
      };
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'numbered-list') {
        prev.items.push(item);
      } else {
        blocks.push({ type: 'numbered-list', items: [item] });
      }
      continue;
    }

    // CommonMark-style continuation line inside an active list item
    const prevBlock = blocks[blocks.length - 1];
    if (
      !sawBlankLine &&
      paragraphLines.length === 0 &&
      prevBlock &&
      (prevBlock.type === 'bullet-list' || prevBlock.type === 'numbered-list') &&
      prevBlock.items.length > 0
    ) {
      const lastItem = prevBlock.items[prevBlock.items.length - 1];
      const continuationSpans = parseInlineSpans(trimmed);
      if (continuationSpans.length > 0) {
        lastItem.spans.push({ type: 'text', text: ' ' }, ...continuationSpans);
      }
      continue;
    }

    sawBlankLine = false;
    paragraphLines.push(trimmed);
  }

  flushParagraph();
  return blocks;
}
