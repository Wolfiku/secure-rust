import { start } from '@sr/shell';
import { createNotes } from '@sr/view-notes';

start((session) => {
  const notes = createNotes(session);
  return {
    short: 'srn',
    name: 'Notes',
    logo: 'M3 2h16l6 6v18H3zM12.4 15.27A3.2 3.2 0 1 1 15.6 15.27L16.6 20.9H11.4z',
    nav: [{ path: '/', label: 'Notizen', icon: 'note', owns: ['/notiz/'] }],
    modules: [{ id: 'notes', label: 'Notizen', one: 'Notiz', many: 'Notizen' }],
    texts: {
      headline: 'Mehr sieht der Server nicht.',
      intro: 'Deine Notizen werden im Browser verschlüsselt, bevor sie gespeichert werden.',
      forgot: ' kommst du wieder an deine Notizen.',
      recoverIntro: 'Der Schlüssel öffnet deine Notizen, danach gilt das neue Passwort.',
      recoveryLoss: 'deine Notizen',
      continue: 'Weiter zu den Notizen',
      passwordHint: 'Deine Notizen bleiben erhalten, nur ihr Schlüssel wird neu verpackt.',
      dataHint: 'Der Export enthält alle Notizen lesbar als Markdown-Dateien.',
      exportLabel: 'Notizen exportieren',
      adminHint:
        'Titel und Inhalte der Notizen kannst du nicht sehen. Passwörter lassen sich hier nicht zurücksetzen, dafür hat jeder Benutzer seinen Wiederherstellungsschlüssel.',
      deleteHint:
        'Dein Konto und alle Notizen werden vom Server gelöscht. Das lässt sich nicht rückgängig machen. In älteren Sicherungen des Servers bleiben sie verschlüsselt, bis diese gelöscht werden.',
    },
    view: notes.view,
    bare: notes.isEditor,
    data: {
      exportAll: notes.exportAll,
      importFiles: notes.importFiles,
      importAccept: '.md,.markdown,.txt,.zip',
    },
  };
}, 'srn');
