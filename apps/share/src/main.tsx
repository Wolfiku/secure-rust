import { start } from '@sr/shell';
import { LinkArt, SHARE, SHARE_NAV, createShare, receive } from '@sr/view-share';

const brand = {
  name: 'Share',
  logo: 'share' as const,
};

if (!receive(brand)) {
  start((session) => {
    const share = createShare(session);
    return {
      ...brand,
      short: 'srs',
      nav: SHARE_NAV,
      art: { login: <LinkArt /> },
      modules: [SHARE],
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
