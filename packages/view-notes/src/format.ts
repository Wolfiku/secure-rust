export interface Change {
  /** Range to replace. */
  from: number;
  to: number;
  text: string;
  /** Selection afterwards. */
  start: number;
  end: number;
}

const MARK = '**';
const SIZE = MARK.length;

/** What Ctrl+B does. A second time takes the marks away. */
export function boldChange(value: string, start: number, end: number): Change {
  const text = value.slice(start, end);
  if (value.slice(start - SIZE, start) === MARK && value.slice(end, end + SIZE) === MARK) {
    return { from: start - SIZE, to: end + SIZE, text, start: start - SIZE, end: end - SIZE };
  }
  return { from: start, to: end, text: MARK + text + MARK, start: start + SIZE, end: end + SIZE };
}

/** Goes through the browser's own editing, so that undo keeps working. */
export function toggleBold(area: HTMLTextAreaElement): void {
  const change = boldChange(area.value, area.selectionStart, area.selectionEnd);
  area.setSelectionRange(change.from, change.to);
  if (!document.execCommand('insertText', false, change.text)) {
    area.setRangeText(change.text);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }
  area.setSelectionRange(change.start, change.end);
}
