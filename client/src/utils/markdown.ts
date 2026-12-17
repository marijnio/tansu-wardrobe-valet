export type InlineNode =
  | { type: 'text'; value: string }
  | { type: 'break' }
  | { type: 'strong'; children: InlineNode[] }
  | { type: 'em'; children: InlineNode[] }
  | { type: 'del'; children: InlineNode[] }
  | { type: 'code'; value: string }
  | { type: 'link'; href: string; children: InlineNode[] };

export interface ListItemNode {
  children: BlockNode[];
}

export type BlockNode =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: InlineNode[] }
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'code_block'; language?: string; value: string }
  | { type: 'blockquote'; children: BlockNode[] }
  | { type: 'list'; ordered: boolean; start?: number; items: ListItemNode[] }
  | { type: 'hr' }
  | {
      type: 'table';
      headers: InlineNode[][];
      alignments: Array<'left' | 'center' | 'right' | null>;
      rows: InlineNode[][][];
    };

const SAFE_URL_RE = /^(https?:\/\/|mailto:|\/(?!\/))/i;

export function isSafeUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return SAFE_URL_RE.test(trimmed);
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  let inCode = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (ch === '\\' && i + 1 < trimmed.length) {
      current += trimmed[i + 1]!;
      i++;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignment(
  line: string
): Array<'left' | 'center' | 'right' | null> | null {
  if (!line.includes('|')) return null;
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;

  const alignments: Array<'left' | 'center' | 'right' | null> = [];
  for (const cell of cells) {
    if (!/^:?-{2,}:?$/.test(cell)) return null;
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) alignments.push('center');
    else if (right) alignments.push('right');
    else if (left) alignments.push('left');
    else alignments.push(null);
  }
  return alignments;
}

function isHorizontalRule(line: string): boolean {
  const trimmed = line.trim();
  return /^([-*_])(?:\s*\1){2,}$/.test(trimmed);
}

function parseHeading(
  line: string
): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  const match = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
  if (!match) return null;
  return {
    level: match[1]!.length as 1 | 2 | 3 | 4 | 5 | 6,
    text: match[2]!,
  };
}

function parseFenceOpen(line: string): { fence: string; language?: string } | null {
  const match = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
  if (!match) return null;
  const fence = match[1]!;
  const info = match[2]!.trim();
  // Backtick fences cannot contain backticks in the info string.
  if (fence.startsWith('`') && info.includes('`')) return null;
  return {
    fence,
    language: info ? info.split(/\s+/)[0] : undefined,
  };
}

interface ListMarker {
  indent: number;
  ordered: boolean;
  start: number;
  content: string;
}

function parseListMarker(line: string): ListMarker | null {
  const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
  if (ulMatch) {
    return {
      indent: ulMatch[1]!.length,
      ordered: false,
      start: 1,
      content: ulMatch[2]!,
    };
  }
  const olMatch = line.match(/^(\s*)(\d{1,9})[.)]\s+(.*)$/);
  if (olMatch) {
    return {
      indent: olMatch[1]!.length,
      ordered: true,
      start: Number.parseInt(olMatch[2]!, 10),
      content: olMatch[3]!,
    };
  }
  return null;
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index]!;
  if (!line.trim()) return true;
  if (parseFenceOpen(line)) return true;
  if (parseHeading(line)) return true;
  if (isHorizontalRule(line)) return true;
  if (/^\s{0,3}>/.test(line)) return true;
  if (parseListMarker(line)) return true;
  if (
    line.includes('|') &&
    index + 1 < lines.length &&
    parseTableAlignment(lines[index + 1]!)
  ) {
    return true;
  }
  return false;
}

function findClosingDelimiter(
  text: string,
  start: number,
  delimiter: string
): number {
  let idx = start;
  while (idx < text.length) {
    if (text[idx] === '\\' && idx + 1 < text.length) {
      idx += 2;
      continue;
    }
    if (text[idx] === '`') {
      // Skip inline code spans when looking for emphasis delimiters.
      const tickMatch = text.slice(idx).match(/^`+/);
      if (tickMatch) {
        const closeTick = text.indexOf(tickMatch[0], idx + tickMatch[0].length);
        if (closeTick !== -1) {
          idx = closeTick + tickMatch[0].length;
          continue;
        }
      }
    }
    if (text.startsWith(delimiter, idx)) {
      // Avoid matching an empty delimiter pair like ****.
      if (idx > start) {
        return idx;
      }
    }
    idx++;
  }
  return -1;
}

export function parseInline(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let buffer = '';
  let i = 0;

  const flushBuffer = () => {
    if (buffer) {
      nodes.push({ type: 'text', value: buffer });
      buffer = '';
    }
  };

  while (i < text.length) {
    const ch = text[i]!;

    // Newline -> explicit break node
    if (ch === '\n') {
      flushBuffer();
      nodes.push({ type: 'break' });
      i++;
      continue;
    }

    // Backslash escape for punctuation
    if (ch === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!~|>]/.test(text[i + 1]!)) {
      buffer += text[i + 1]!;
      i += 2;
      continue;
    }

    // Inline code (`...` or ``...``)
    if (ch === '`') {
      const tickMatch = text.slice(i).match(/^`+/);
      const ticks = tickMatch ? tickMatch[0] : '`';
      const closeIdx = text.indexOf(ticks, i + ticks.length);
      if (closeIdx !== -1) {
        flushBuffer();
        let code = text.slice(i + ticks.length, closeIdx);
        if (code.length >= 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim().length > 0) {
          code = code.slice(1, -1);
        }
        nodes.push({ type: 'code', value: code });
        i = closeIdx + ticks.length;
        continue;
      }
    }

    // Links: [label](url)
    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          const label = text.slice(i + 1, closeBracket);
          const rawUrl = text.slice(closeBracket + 2, closeParen).trim();
          const href = rawUrl.replace(/^<(.+)>$/, '$1').split(/\s+/)[0] ?? '';
          if (isSafeUrl(href)) {
            flushBuffer();
            nodes.push({
              type: 'link',
              href,
              children: parseInline(label),
            });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // Bold + Italic: ***...*** or ___...___
    if (text.startsWith('***', i) || text.startsWith('___', i)) {
      const delim = text.slice(i, i + 3);
      const closeIdx = findClosingDelimiter(text, i + 3, delim);
      if (closeIdx !== -1) {
        flushBuffer();
        nodes.push({
          type: 'strong',
          children: [
            {
              type: 'em',
              children: parseInline(text.slice(i + 3, closeIdx)),
            },
          ],
        });
        i = closeIdx + 3;
        continue;
      }
    }

    // Bold: **...** or __...__
    if (text.startsWith('**', i) || text.startsWith('__', i)) {
      const delim = text.slice(i, i + 2);
      const closeIdx = findClosingDelimiter(text, i + 2, delim);
      if (closeIdx !== -1) {
        flushBuffer();
        nodes.push({
          type: 'strong',
          children: parseInline(text.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Strikethrough: ~~...~~
    if (text.startsWith('~~', i)) {
      const closeIdx = findClosingDelimiter(text, i + 2, '~~');
      if (closeIdx !== -1) {
        flushBuffer();
        nodes.push({
          type: 'del',
          children: parseInline(text.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic: *...* or _..._ (avoid snake_case underscores inside words)
    if (ch === '*' || ch === '_') {
      const prev = i > 0 ? text[i - 1]! : '';
      const next = i + 1 < text.length ? text[i + 1]! : '';
      const isWordBoundaryOk =
        ch === '*' || (!/[a-zA-Z0-9]/.test(prev) && !/\s/.test(next));
      if (isWordBoundaryOk && next && !/\s/.test(next)) {
        const closeIdx = findClosingDelimiter(text, i + 1, ch);
        if (closeIdx !== -1) {
          const beforeClose = text[closeIdx - 1] ?? '';
          const afterClose = text[closeIdx + 1] ?? '';
          const closeBoundaryOk =
            ch === '*' || (!/\s/.test(beforeClose) && !/[a-zA-Z0-9]/.test(afterClose));
          if (closeBoundaryOk) {
            flushBuffer();
            nodes.push({
              type: 'em',
              children: parseInline(text.slice(i + 1, closeIdx)),
            });
            i = closeIdx + 1;
            continue;
          }
        }
      }
    }

    buffer += ch;
    i++;
  }

  flushBuffer();
  return nodes;
}

function parseBlocks(lines: string[]): BlockNode[] {
  const blocks: BlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    // Skip blank lines
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = parseFenceOpen(line);
    if (fence) {
      const fenceChar = fence.fence[0]!;
      const fenceLen = fence.fence.length;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length) {
        const closeMatch = lines[i]!.match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
        if (
          closeMatch &&
          closeMatch[1]![0] === fenceChar &&
          closeMatch[1]!.length >= fenceLen
        ) {
          i++;
          break;
        }
        codeLines.push(lines[i]!);
        i++;
      }
      blocks.push({
        type: 'code_block',
        language: fence.language,
        value: codeLines.join('\n'),
      });
      continue;
    }

    // Horizontal rule (check before list since `---` or `* * *` can look similar)
    if (isHorizontalRule(line)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Heading
    const heading = parseHeading(line);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading.level,
        children: parseInline(heading.text),
      });
      i++;
      continue;
    }

    // Blockquote
    if (/^\s{0,3}>/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i]!)) {
        quoteLines.push(lines[i]!.replace(/^\s{0,3}>\s?/, ''));
        i++;
      }
      blocks.push({
        type: 'blockquote',
        children: parseBlocks(quoteLines),
      });
      continue;
    }

    // Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      parseTableAlignment(lines[i + 1]!)
    ) {
      const alignments = parseTableAlignment(lines[i + 1]!)!;
      const headerCells = splitTableRow(line).map((cell) => parseInline(cell));
      i += 2;
      const rows: InlineNode[][][] = [];
      while (i < lines.length && lines[i]!.trim() && lines[i]!.includes('|')) {
        const rowCells = splitTableRow(lines[i]!).map((cell) => parseInline(cell));
        rows.push(rowCells);
        i++;
      }
      blocks.push({
        type: 'table',
        headers: headerCells,
        alignments,
        rows,
      });
      continue;
    }

    // List (ordered or unordered)
    const firstMarker = parseListMarker(line);
    if (firstMarker) {
      const listOrdered = firstMarker.ordered;
      const baseIndent = firstMarker.indent;
      const items: ListItemNode[] = [];

      while (i < lines.length) {
        const marker = parseListMarker(lines[i]!);
        if (!marker || marker.ordered !== listOrdered || marker.indent !== baseIndent) {
          break;
        }

        const itemLines: string[] = [marker.content];
        i++;

        while (i < lines.length) {
          const nextLine = lines[i]!;
          if (!nextLine.trim()) {
            // Blank line: continue if the next non-blank line is an indented continuation or same-level list item.
            let peek = i + 1;
            while (peek < lines.length && !lines[peek]!.trim()) peek++;
            if (peek >= lines.length) break;
            const peekMarker = parseListMarker(lines[peek]!);
            if (peekMarker && peekMarker.ordered === listOrdered && peekMarker.indent === baseIndent) {
              i = peek;
              break;
            }
            const peekIndent = lines[peek]!.match(/^(\s*)/)?.[1]?.length ?? 0;
            if (peekIndent > baseIndent) {
              itemLines.push('');
              i++;
              continue;
            }
            break;
          }

          const nextMarker = parseListMarker(nextLine);
          if (nextMarker && nextMarker.indent <= baseIndent) {
            break;
          }

          const nextIndent = nextLine.match(/^(\s*)/)?.[1]?.length ?? 0;
          if (nextMarker && nextIndent > baseIndent) {
            // Nested list item: strip baseIndent so recursive parseBlocks sees relative indentation
            itemLines.push(nextLine.slice(Math.min(baseIndent + 2, nextIndent)));
            i++;
            continue;
          }

          if (nextIndent > baseIndent || !isBlockStart(lines, i)) {
            itemLines.push(nextLine.trimStart());
            i++;
            continue;
          }

          break;
        }

        items.push({
          children: parseBlocks(itemLines),
        });
      }

      blocks.push({
        type: 'list',
        ordered: listOrdered,
        start: listOrdered && firstMarker.start !== 1 ? firstMarker.start : undefined,
        items,
      });
      continue;
    }

    // Paragraph: collect contiguous non-block-start lines
    const paraLines: string[] = [line];
    i++;
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i]!);
      i++;
    }
    blocks.push({
      type: 'paragraph',
      children: parseInline(paraLines.join('\n')),
    });
  }

  return blocks;
}

export function parseMarkdown(markdown: string): BlockNode[] {
  const normalized = markdown.replace(/\r\n?/g, '\n');
  if (!normalized.trim()) return [];
  return parseBlocks(normalized.split('\n'));
}
