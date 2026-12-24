import { t } from '@sr/text';
import './login.css';

const ROWS: [name: string, cipher: string, level: number][] = [
  [t('Dokumente'), '8c41e07bd952', 0],
  [t('Verträge'), 'f2a96d3310be', 1],
  [t('Mietvertrag.pdf'), '47d0b8e61c9f', 1],
  [t('Zeugnis.pdf'), '0be57a92f4d3', 1],
  [t('Projekte'), 'd16f3c88a705', 0],
  [t('Funkuhr'), '93ea20c7b51d', 1],
  [t('Packliste.md'), '5f78d4016eac', 0],
];
const MARKED = t('Mietvertrag.pdf');
/** Enough to understand it on a small screen. */
const SHORT = new Set([t('Dokumente'), MARKED, t('Zeugnis.pdf')]);

/** The same folder as its owner and as the server sees it. */
export const LoginArt = () => (
  <div class="compare">
    <div class="compare-side">
      <p class="compare-head">{t('Das siehst du')}</p>
      <ul>
        {ROWS.map(([name, , level]) => (
          <li
            key={name}
            class={[level > 0 && 'inner', name === MARKED && 'marked', !SHORT.has(name) && 'long']
              .filter(Boolean)
              .join(' ')}
          >
            {name}
          </li>
        ))}
      </ul>
    </div>
    <div class="compare-side server">
      <p class="compare-head">{t('Das sieht der Server')}</p>
      <ul>
        {ROWS.map(([name, cipher]) => (
          <li
            key={cipher}
            class={[name === MARKED && 'marked', !SHORT.has(name) && 'long']
              .filter(Boolean)
              .join(' ')}
          >
            {cipher}
          </li>
        ))}
      </ul>
    </div>
  </div>
);
