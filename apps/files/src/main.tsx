import { start } from '@sr/shell';
import { createFiles } from '@sr/view-files';
import { LoginArt } from './login';

start((session) => {
  const files = createFiles(session);
  return {
    short: 'srf',
    name: 'Files',
    logo: 'M1 4h10l3 4h13v16H1zM12.4 16.27A3.2 3.2 0 1 1 15.6 16.27L16.6 21.9H11.4z',
    nav: [
      { path: '/', label: 'Dateien', icon: 'folder', owns: ['/ordner/', '/datei/'] },
      { path: '/papierkorb', label: 'Papierkorb', icon: 'trash' },
    ],
    art: { login: <LoginArt /> },
    modules: [{ id: 'files', label: 'Dateien', one: 'Datei', many: 'Dateien' }],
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
      importFiles: files.importFiles,
      importAccept: '.zip',
    },
  };
}, 'srf');
