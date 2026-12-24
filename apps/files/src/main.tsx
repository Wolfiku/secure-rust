import { start } from '@sr/shell';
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
      headline: 'Ordnung für dich, Blöcke für den Server.',
      intro: 'Dateien, Namen und Ordner werden im Browser verschlüsselt.',
      forgot: ' kommst du wieder an deine Dateien.',
      recoverIntro: 'Der Schlüssel öffnet deine Dateien, danach gilt das neue Passwort.',
      recoveryLoss: 'deine Dateien',
      continue: 'Weiter zu den Dateien',
      passwordHint: 'Deine Dateien bleiben erhalten, nur ihr Schlüssel wird neu verpackt.',
      dataHint: 'Der Export enthält alle Ordner und Dateien entschlüsselt als ZIP-Datei.',
      exportLabel: 'Alles exportieren',
      adminHint:
        'Namen, Ordner und Inhalte anderer kannst du nicht sehen. Passwörter lassen sich hier nicht zurücksetzen, dafür hat jeder Benutzer seinen Wiederherstellungsschlüssel.',
      deleteHint:
        'Dein Konto und alle Dateien werden vom Server gelöscht. Das lässt sich nicht rückgängig machen. In älteren Sicherungen des Servers bleiben sie verschlüsselt, bis diese gelöscht werden.',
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
