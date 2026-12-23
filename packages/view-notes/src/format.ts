export type Format = 'heading' | 'bold' | 'list' | 'code';

export interface Change {
  /** Range to replace. */
  from: number;
  to: number;
  text: string;
  /** Selection afterwards. */
  start: number;
  end: number;
}

const MARKS = { bold: '**', code: '`' } as const;

/** What a click on a formatting button does. Clicking again takes the format away. */
export function formatChange(kind: Format, value: string, start: number, end: number): Change {
  if (kind === 'bold' || kind === 'code') {
    const mark = MARKS[kind];
    const size = mark.length;
    const selected = value.slice(start, end);
    if (value.slice(start - size, start) === mark && value.slice(end, end + size) === mark) {
      return {
        from: start - size,
        to: end + size,
        text: selected,
        start: start - size,
        end: end - size,
      };
    }
    return {
      from: start,
      to: end,
      text: mark + selected + mark,
      start: start + size,
      end: end + size,
    };
  }
  const prefix = kind === 'heading' ? '## ' : '- ';
  const from = value.lastIndexOf('\n', start - 1) + 1;
  const next = value.indexOf('\n', end);
  const to = next < 0 ? value.length : next;
  const lines = value.slice(from, to).split('\n');
  const on = lines.every((line) => line.startsWith(prefix));
  const changed = lines.map((line) => {
    if (on) return line.slice(prefix.length);
    if (line.startsWith(prefix)) return line;
    return prefix + (kind === 'heading' ? line.replace(/^#+\s*/, '') : line);
  });
  const text = changed.join('\n');
  if (start !== end) return { from, to, text, start: from, end: from + text.length };
  const moved = Math.max(from, start + text.length - (to - from));
  return { from, to, text, start: moved, end: moved };
}

/** Goes through the browser's own editing, so that undo keeps working. */
export function applyFormat(area: HTMLTextAreaElement, kind: Format): void {
  const change = formatChange(kind, area.value, area.selectionStart, area.selectionEnd);
  area.focus();
  area.setSelectionRange(change.from, change.to);
  if (!document.execCommand('insertText', false, change.text)) {
    area.setRangeText(change.text);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }
  area.setSelectionRange(change.start, change.end);
}
