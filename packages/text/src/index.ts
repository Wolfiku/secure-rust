/** The German text is written where it is used and is the key to the other languages. */
export type Texts = Record<string, string>;

const LOCALES = { de: 'de-DE', en: 'en-GB', zh: 'zh-CN', es: 'es-ES' } as const;
export type Language = keyof typeof LOCALES;

const isLanguage = (code: string): code is Language => Object.hasOwn(LOCALES, code);

/** The server writes the language of its installation into the page. */
const written = typeof document === 'undefined' ? '' : document.documentElement.lang;
export const language: Language = isLanguage(written) ? written : 'de';
export const locale = LOCALES[language];

const CATALOGS: Record<Exclude<Language, 'de'>, () => Promise<{ default: Texts }>> = {
  en: () => import('./en'),
  zh: () => import('./zh'),
  es: () => import('./es'),
};

let texts: Texts = {};

/** Has to be done before anything else of the app is loaded, many texts are constants. */
export async function loadTexts(): Promise<void> {
  if (language !== 'de') texts = (await CATALOGS[language]()).default;
}

/** "{0}" stands for the first value. What follows "::" is not shown, it only tells two uses of the
 *  same German word apart. */
export function t(german: string, ...values: (string | number)[]): string {
  const text = Object.hasOwn(texts, german) ? texts[german]! : german.replace(/::.*$/, '');
  return text.replace(/\{(\d)\}/g, (mark, n: string) => String(values[Number(n)] ?? mark));
}

const whole = new Intl.NumberFormat(locale);

export const number = (value: number): string => whole.format(value);

/** Both texts have "{0}" where the number belongs. */
export const count = (amount: number, one: string, many: string): string =>
  t(amount === 1 ? one : many, number(amount));
