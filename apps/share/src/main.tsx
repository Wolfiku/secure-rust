import { start } from '@sr/shell';
import { t } from '@sr/text';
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
        headline: t('Der Schlüssel bleibt im Link.'),
        intro: t('Texte und Dateien verschicken, die nach dem Öffnen verschwinden.'),
        forgotLead: t(
          'Zum Öffnen eines Links brauchst du kein Konto. Passwort vergessen? Nimm deinen',
        ),
        forgot: '.',
        recoverIntro: t('Der Schlüssel öffnet dein Konto, danach gilt das neue Passwort.'),
        recoveryLoss: t('deine geteilten Inhalte'),
        continue: t('Weiter zum Teilen'),
        passwordHint: t('Deine aktiven Links funktionieren weiter.'),
        dataHint: t('Alle deine Links werden sofort ungültig, ihre Inhalte gelöscht.'),
        adminHint: t(
          'Namen und Inhalte der Links kannst du nicht sehen. Passwörter lassen sich hier nicht zurücksetzen, dafür hat jeder Benutzer seinen Wiederherstellungsschlüssel.',
        ),
        deleteHint: t(
          'Dein Konto wird vom Server gelöscht. Alle deine Links werden sofort ungültig und ihre Inhalte gelöscht. Das lässt sich nicht rückgängig machen.',
        ),
      },
      view: share.view,
    };
  }, 'srs');
}
