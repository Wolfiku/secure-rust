import { start } from '@sr/shell';
import { t } from '@sr/text';
import { NOTES, NOTES_NAV, createNotes } from '@sr/view-notes';

start((session) => {
  const notes = createNotes(session);
  return {
    short: 'srn',
    name: 'Notes',
    logo: 'notes',
    nav: NOTES_NAV,
    modules: [NOTES],
    texts: {
      headline: t('Mehr sieht der Server nicht.'),
      intro: t('Deine Notizen werden im Browser verschlüsselt, bevor sie gespeichert werden.'),
      forgot: t(' kommst du wieder an deine Notizen.'),
      recoverIntro: t('Der Schlüssel öffnet deine Notizen, danach gilt das neue Passwort.'),
      recoveryLoss: t('deine Notizen'),
      continue: t('Weiter zu den Notizen'),
      passwordHint: t('Deine Notizen bleiben erhalten, nur ihr Schlüssel wird neu verpackt.'),
      dataHint: t('Der Export enthält alle Notizen lesbar als Markdown-Dateien.'),
      exportLabel: t('Notizen exportieren'),
      adminHint: t(
        'Titel und Inhalte der Notizen kannst du nicht sehen. Passwörter lassen sich hier nicht zurücksetzen, dafür hat jeder Benutzer seinen Wiederherstellungsschlüssel.',
      ),
      deleteHint: t(
        'Dein Konto und alle Notizen werden vom Server gelöscht. Das lässt sich nicht rückgängig machen. In älteren Sicherungen des Servers bleiben sie verschlüsselt, bis diese gelöscht werden.',
      ),
    },
    view: notes.view,
    data: {
      exportAll: notes.exportAll,
      importFiles: notes.importFiles,
      importAccept: '.md,.markdown,.txt,.zip',
    },
  };
}, 'srn');
