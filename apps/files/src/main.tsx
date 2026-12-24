import { start } from '@sr/shell';
import { t } from '@sr/text';
import { FILES, FILES_NAV, createFiles } from '@sr/view-files';
import { LoginArt } from './login';

start((session) => {
  const files = createFiles(session);
  return {
    short: 'srf',
    name: 'Files',
    logo: 'files',
    nav: FILES_NAV,
    art: { login: <LoginArt /> },
    modules: [FILES],
    texts: {
      headline: t('Ordnung für dich, Blöcke für den Server.'),
      intro: t('Dateien, Namen und Ordner werden im Browser verschlüsselt.'),
      forgot: t(' kommst du wieder an deine Dateien.'),
      recoverIntro: t('Der Schlüssel öffnet deine Dateien, danach gilt das neue Passwort.'),
      recoveryLoss: t('deine Dateien'),
      continue: t('Weiter zu den Dateien'),
      passwordHint: t('Deine Dateien bleiben erhalten, nur ihr Schlüssel wird neu verpackt.'),
      dataHint: t('Der Export enthält alle Ordner und Dateien entschlüsselt als ZIP-Datei.'),
      exportLabel: t('Alles exportieren'),
      adminHint: t(
        'Namen, Ordner und Inhalte anderer kannst du nicht sehen. Passwörter lassen sich hier nicht zurücksetzen, dafür hat jeder Benutzer seinen Wiederherstellungsschlüssel.',
      ),
      deleteHint: t(
        'Dein Konto und alle Dateien werden vom Server gelöscht. Das lässt sich nicht rückgängig machen. In älteren Sicherungen des Servers bleiben sie verschlüsselt, bis diese gelöscht werden.',
      ),
    },
    view: files.view,
    bare: files.isBare,
    data: {
      exportAll: files.exportAll,
      importFiles: (chosen) => files.importFiles(chosen),
      importAccept: '.zip',
    },
  };
}, 'srf');
