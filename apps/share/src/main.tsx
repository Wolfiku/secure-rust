import { start } from '@sr/shell';
import { LinkArt, createShare, receive } from '@sr/view-share';

const brand = {
  name: 'Share',
  logo: 'M1 4h17l9 10-9 10H1zM10.4 14.27A3.2 3.2 0 1 1 13.6 14.27L14.6 19.9H9.4z',
};

if (!receive(brand)) {
  start((session) => {
    const share = createShare(session);
    return {
      ...brand,
      short: 'srs',
      nav: [
        { path: '/', label: 'Teilen', icon: 'send', owns: ['/link/'] },
        { path: '/links', label: 'Meine Links', icon: 'link' },
      ],
      art: { login: <LinkArt /> },
      modules: [{ id: 'share', label: 'Links', one: 'aktiver Link', many: 'aktive Links' }],
      texts: {
        headline: 'Der Schlüssel bleibt im Link.',
        intro: 'Texte und Dateien verschicken, die nach dem Öffnen verschwinden.',
        forgotLead:
          'Zum Öffnen eines Links brauchst du kein Konto. Passwort vergessen? Nimm deinen',
        forgot: '.',
        recoverIntro: 'Der Schlüssel öffnet dein Konto, danach gilt das neue Passwort.',
        recoveryLoss: 'deine geteilten Inhalte',
        continue: 'Weiter zum Teilen',
        passwordHint: 'Deine aktiven Links funktionieren weiter.',
        dataHint: 'Alle deine Links werden sofort ungültig, ihre Inhalte gelöscht.',
        adminHint:
          'Namen und Inhalte der Links kannst du nicht sehen. Passwörter lassen sich hier nicht zurücksetzen, dafür hat jeder Benutzer seinen Wiederherstellungsschlüssel.',
        deleteHint:
          'Dein Konto wird vom Server gelöscht. Alle deine Links werden sofort ungültig und ihre Inhalte gelöscht. Das lässt sich nicht rückgängig machen.',
      },
      view: share.view,
    };
  }, 'srs');
}
