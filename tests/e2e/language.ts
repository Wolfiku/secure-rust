// The tests name everything by its German text. With SR_LANG=en, zh or es the servers run in another
// language and the same text is looked up in the catalogs of the apps.
import en from '../../packages/text/src/en';
import es from '../../packages/text/src/es';
import zh from '../../packages/text/src/zh';

export const LANGUAGE = process.env.SR_LANG ?? 'de';
process.env.SR_LANG = LANGUAGE;

const CATALOGS: Record<string, Record<string, string>> = { en, zh, es };
const texts = CATALOGS[LANGUAGE] ?? {};

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fill = (text: string, values: string[]): string =>
  text.replace(/\{(\d)\}/g, (_, n: string) => values[Number(n)]!);

/** Texts with values, those with the most fixed letters first. */
const patterns = Object.keys(en)
  .filter((german) => /\{\d\}/.test(german) && /[a-zäöü]{2}/.test(german))
  .sort((a, b) => b.replace(/\{\d\}/g, '').length - a.replace(/\{\d\}/g, '').length)
  .map((german) => ({
    german,
    order: [...german.matchAll(/\{(\d)\}/g)].map(([, n]) => Number(n)),
    pattern: new RegExp(
      `^${german
        .split(/\{\d\}/)
        .map(escape)
        .join('(.+)')}$`,
    ),
  }));

/** Counts like "2 Dateien" are translated inside, titles and names of files stay as they are. */
const value = (text: string): string =>
  /^\d+ \D+$/.test(text)
    ? (find(text) ?? text)
    : /\.\w+$/.test(text)
      ? text
      : (texts[text] ?? text);

function find(german: string): string | null {
  if (Object.hasOwn(texts, german)) return texts[german]!;
  if (german.length > 8) {
    const beginning = findBeginning(german);
    if (beginning) return beginning;
  }
  for (const { german: key, order, pattern } of patterns) {
    const found = pattern.exec(german);
    if (!found) continue;
    const values: string[] = [];
    order.forEach((n, i) => (values[n] = value(found[i + 1]!)));
    return fill(texts[key]!, values);
  }
  return null;
}

function findBeginning(german: string): string | null {
  const longer = Object.keys(texts).find((key) => key.startsWith(german));
  if (!longer) return null;
  const sentences = (text: string): string[] => text.split(/(?<=[.。])\s*/).filter(Boolean);
  return sentences(texts[longer]!)
    .slice(0, sentences(german).length)
    .join(LANGUAGE === 'zh' ? '' : ' ');
}

export function say(german: string): string {
  if (LANGUAGE === 'de') return german;
  const found = find(german);
  if (found === null) throw new Error(`no text in ${LANGUAGE}: ${german}`);
  return found.replace(/::.*$/, '');
}

/** A text with regular expressions in the places of its values. */
export const sayPattern = (german: string, ...values: string[]): RegExp => {
  const text = LANGUAGE === 'de' ? german : texts[german]!;
  return new RegExp(`^${fill(escape(text).replace(/\\\{(\d)\\\}/g, '{$1}'), values)}$`);
};

/** One of several texts and nothing else. */
export const oneOf = (...german: string[]): RegExp =>
  new RegExp(`^(${german.map((text) => escape(say(text))).join('|')})$`);
