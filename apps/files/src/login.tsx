import './login.css';

const ROWS: [name: string, cipher: string, level: number][] = [
  ['Dokumente', '8c41e07bd952', 0],
  ['Verträge', 'f2a96d3310be', 1],
  ['Mietvertrag.pdf', '47d0b8e61c9f', 1],
  ['Zeugnis.pdf', '0be57a92f4d3', 1],
  ['Projekte', 'd16f3c88a705', 0],
  ['Funkuhr', '93ea20c7b51d', 1],
  ['Packliste.md', '5f78d4016eac', 0],
];
const MARKED = 'Mietvertrag.pdf';
/** Enough to understand it on a small screen. */
const SHORT = new Set(['Dokumente', MARKED, 'Zeugnis.pdf']);

/** The same folder as its owner and as the server sees it. */
export const LoginArt = () => (
  <div class="compare">
    <div class="compare-side">
      <p class="compare-head">Das siehst du</p>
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
      <p class="compare-head">Das sieht der Server</p>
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
