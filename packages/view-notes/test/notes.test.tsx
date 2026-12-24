import { describe, expect, test } from 'vitest';
import type { ComponentChildren, VNode } from 'preact';
import { formatChange, type Format } from '../src/format';
import { Markdown, teaser } from '@sr/markdown';
import { buildZip } from '@sr/client/zip';
import { fromMarkdown, toFiles, toMarkdown, unpack } from '../src/transfer';

/** Flattens elements to something readable, without needing a browser. */
function show(node: ComponentChildren): string {
  if (Array.isArray(node)) return node.map(show).join('');
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node !== 'object') return String(node);
  const { type, props } = node as VNode<Record<string, unknown>>;
  const inner = show(props.children as ComponentChildren);
  if (typeof type !== 'string') return inner;
  const href = typeof props.href === 'string' ? ` ${props.href}` : '';
  return `<${type}${href}>${inner}</${type}>`;
}

const render = (text: string) =>
  show((Markdown({ text }) as VNode<{ children: VNode[] }>).props.children);

describe('Markdown', () => {
  test('structure', () => {
    expect(render('## Vorher\n- eins\n- **zwei**\n\nEnde')).toBe(
      '<h2>Vorher</h2><ul><li>eins</li><li><strong>zwei</strong></li></ul><p>Ende</p>',
    );
    expect(render('`a<b`\n\n```\n<x>\n```')).toBe(
      '<p><code>a<b</code></p><pre><code><x>\n</code></pre>',
    );
  });

  test('raw HTML stays text', () => {
    expect(render('<img src=x onerror=alert(1)>')).toBe('<p><img src=x onerror=alert(1)></p>');
    const node = (Markdown({ text: '<script>x</script>' }) as VNode<{ children: VNode[] }>).props;
    expect(JSON.stringify(node.children)).not.toContain('"type":"script"');
  });

  test('only harmless links', () => {
    expect(render('[a](https://x.example) https://y.example')).toBe(
      '<p><a https://x.example>a</a> <a https://y.example>https://y.example</a></p>',
    );
    expect(render('[a](mailto:a@x.example)')).toContain('<a mailto:');
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,x',
      'JaVaScRiPt:x',
      '//x',
      'blob:x',
    ]) {
      expect(render(`[a](${bad})`)).not.toContain('<a');
    }
    expect(render('siehe liste.md und x.example')).not.toContain('<a');
  });

  test('images are links and never loaded', () => {
    expect(render('![Katze](https://x.example/a.png)')).toBe(
      '<p><a https://x.example/a.png>Katze</a></p>',
    );
  });

  test('teaser', () => {
    expect(teaser('# Einpacken\n\n- **Ausweis** und [Karte](https://x)')).toBe('Ausweis und Karte');
    expect(teaser('')).toBe('');
  });
});

describe('formatting buttons', () => {
  /** `[` and `]` mark the selection. */
  function run(kind: Format, marked: string): string {
    const start = marked.indexOf('[');
    const end = marked.indexOf(']') - 1;
    const value = marked.replace(/[[\]]/g, '');
    const change = formatChange(kind, value, start, end);
    const next = value.slice(0, change.from) + change.text + value.slice(change.to);
    return `${next.slice(0, change.start)}[${next.slice(change.start, change.end)}]${next.slice(change.end)}`;
  }

  test('add and remove', () => {
    expect(run('bold', 'a [b] c')).toBe('a **[b]** c');
    expect(run('bold', 'a **[b]** c')).toBe('a [b] c');
    expect(run('code', '[]')).toBe('`[]`');
    expect(run('heading', 'eins\nzw[]ei')).toBe('eins\n## zw[]ei');
    expect(run('heading', '## zw[]ei')).toBe('zw[]ei');
    expect(run('list', 'x\n[a\nb]\ny')).toBe('x\n[- a\n- b]\ny');
    expect(run('list', '[- a\n- b]')).toBe('[a\nb]');
  });
});

describe('export and import', () => {
  const note = (title: string, text: string, pinned = false) => ({
    v: 1 as const,
    title,
    text,
    pinned,
  });

  test('round trip', () => {
    for (const original of [
      note('Titel', 'Text\n\n# noch eine\n'),
      note('', 'ohne Titel'),
      note('Nur Titel', ''),
      note('Leerzeile', '\nmit Abstand'.trimStart()),
    ]) {
      expect(fromMarkdown(toMarkdown(original), 'x.md')).toEqual(original);
    }
    expect(fromMarkdown('kein Titel\r\nzwei', 'Einkauf.txt')).toEqual(
      note('Einkauf', 'kein Titel\nzwei'),
    );
  });

  test('archive', async () => {
    const notes = [
      note('Gleich', 'a'),
      note('gleich', 'b', true),
      note('gleich', 'c'),
      note('../x', 'd'),
    ];
    const dated = notes.map((entry) => ({ note: entry, updatedAt: Date.now() }));
    const data = await buildZip(toFiles(dated, ''));
    const result = await unpack([
      new File([data], 'notizen.zip'),
      new File(['x'], 'bild.png'),
      new File(['kein zip'], 'kaputt.zip'),
    ]);
    expect(result.skipped).toBe(2);
    const sort = (list: typeof notes) => [...list].sort((a, b) => (a.text < b.text ? -1 : 1));
    expect(sort(result.notes as typeof notes)).toEqual(notes);
  });
});
