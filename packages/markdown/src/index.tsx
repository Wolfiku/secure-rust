import { t } from '@sr/text';
import MarkdownIt from 'markdown-it';
import { Fragment, h, type ComponentChildren } from 'preact';
import './markdown.css';

type Token = ReturnType<InstanceType<typeof MarkdownIt>['parse']>[number];

const parser = new MarkdownIt({ html: false, linkify: true, breaks: true });
// Without this, a file name like "liste.md" would turn into a link to a website.
parser.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
parser.validateLink = (url) => /^(https?:\/\/|mailto:)/i.test(url.trim());

const PLAIN_TAGS = new Set([
  'p',
  'ul',
  'ol',
  'li',
  'blockquote',
  'strong',
  'em',
  's',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
]);

function link(href: string | number | null, children: ComponentChildren): ComponentChildren {
  return h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, children);
}

function open(token: Token, children: ComponentChildren[]): ComponentChildren {
  if (token.tag === 'a') return link(token.attrGet('href'), children);
  const heading = /^h([1-6])$/.exec(token.tag);
  if (heading) {
    // The title of the page is the only first-level heading on the page.
    const level = Number(heading[1]);
    return h(level <= 2 ? 'h2' : token.tag, { class: `md-h${level}` }, children);
  }
  if (token.tag === 'ol') return h('ol', { start: token.attrGet('start') ?? undefined }, children);
  // Tight lists mark their paragraphs as hidden.
  if (token.hidden || !PLAIN_TAGS.has(token.tag)) return h(Fragment, null, children);
  return h(token.tag, null, children);
}

function leaf(token: Token): ComponentChildren {
  switch (token.type) {
    case 'text':
      return token.content;
    case 'inline':
      return build(token.children ?? []);
    case 'code_inline':
      return h('code', null, token.content);
    case 'code_block':
    case 'fence':
      return h('pre', { tabIndex: 0 }, h('code', null, token.content));
    case 'softbreak':
    case 'hardbreak':
      return h('br', null);
    case 'hr':
      return h('hr', null);
    case 'image':
      // Loading it would tell a foreign server who reads this and when.
      return link(token.attrGet('src'), token.content || t('Bild'));
    default:
      return token.content;
  }
}

/** Turns tokens into elements. No HTML text is involved, so nothing in it can become code. */
function build(tokens: Token[]): ComponentChildren[] {
  const root: ComponentChildren[] = [];
  const stack: { token: Token; children: ComponentChildren[] }[] = [];
  const target = () => stack.at(-1)?.children ?? root;
  for (const token of tokens) {
    if (token.nesting === 1) stack.push({ token, children: [] });
    else if (token.nesting === -1) {
      const done = stack.pop();
      if (done) target().push(open(done.token, done.children));
    } else target().push(leaf(token));
  }
  return root;
}

export const Markdown = ({ text }: { text: string }) => (
  <div class="md">{build(parser.parse(text, {}))}</div>
);

/** First line of real text, without markup. */
export function teaser(text: string): string {
  for (const line of text.slice(0, 5000).split('\n')) {
    if (/^\s*(#|```|---|\*\*\*$)/.test(line)) continue;
    const plain = line
      .replace(/^\s*(>\s*)*([-*+]|\d+[.)])?\s+/, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[*_`~]+/g, '')
      .trim();
    if (plain) return plain.slice(0, 200);
  }
  return '';
}
