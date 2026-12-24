import { start } from '@sr/shell';
import { t } from '@sr/text';
import { receive } from '@sr/view-share';
import { Frame, Panes } from './frame';
import { LoginArt } from './login';
import { StartPage } from './start';
import './tools.css';
import { createTools } from './tools';
import { KEEPING, exportEverything, type Keeping } from './transfer';
import { readPlaces, type AppId } from './workspace';

const brand = {
  name: 'Tools',
  logo: 'tools' as const,
};

if (!receive(brand)) {
  start((session) => {
    const tools = createTools(session);
    const allowed = () => session.account.modules as AppId[];
    return {
      ...brand,
      short: 'srt',
      nav: [],
      art: { login: <LoginArt modules={tools.modules} /> },
      modules: tools.modules,
      texts: {
        headline: t('Ein Schlüssel für alle deine Werkzeuge.'),
        intro: t('Einmal anmelden, alles offen. Verschlüsselt wird weiterhin in deinem Browser.'),
        forgot: t(' kommst du wieder an alle Apps.'),
        recoverIntro: t('Der Schlüssel öffnet alle Apps, danach gilt das neue Passwort.'),
        recoveryLoss: t('die Inhalte aller Apps'),
        continue: t('Weiter zur Übersicht'),
        passwordHint: t(
          'Gilt für alle Apps. Deine Inhalte bleiben erhalten, nur ihr Schlüssel wird neu verpackt.',
        ),
        lockHint: t('Sperrt alle Apps gleichzeitig.'),
        dataHint: t(
          'Der Export enthält die Inhalte aller Apps entschlüsselt, nach Apps sortiert. Links aus Share sind nicht dabei.',
        ),
        exportLabel: t('Alles exportieren'),
        adminHint: t(
          'Nimmst du jemandem eine App weg, bleiben seine Inhalte verschlüsselt gespeichert. Sehen kannst du sie nicht, und Passwörter lassen sich hier nicht zurücksetzen.',
        ),
        deleteHint: t(
          'Dein Konto und die Inhalte aller Apps werden vom Server gelöscht, deine Links werden sofort ungültig. Das lässt sich nicht rückgängig machen. In älteren Sicherungen des Servers bleiben die Inhalte verschlüsselt, bis diese gelöscht werden.',
        ),
      },
      frame: ({ path, children }) => (
        <Frame tools={tools} path={path}>
          {children}
        </Frame>
      ),
      view: (path) =>
        readPlaces(path).length > 0 ? <Panes tools={tools} /> : <StartPage tools={tools} />,
      data: {
        exportAll: (progress) => exportEverything(tools.exporters, allowed(), progress),
        importFiles: (files, target) =>
          tools.importFiles(files, (target ?? 'sorted') as Keeping | 'sorted'),
        importAccept: '',
        importTargets: () => [
          ['sorted', t('Automatisch'), t('Für einen Export aus Tools und für einzelne Dateien')],
          ...tools.modules
            .filter(({ id }) => KEEPING.includes(id as Keeping) && allowed().includes(id as AppId))
            .map(({ id, name, about }): [string, string, string] => [id, name, about]),
        ],
      },
    };
  }, 'srt');
}
