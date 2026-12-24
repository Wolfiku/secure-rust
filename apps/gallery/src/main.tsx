import { start } from '@sr/shell';
import { t } from '@sr/text';
import { GALLERY, GALLERY_NAV, createGallery } from '@sr/view-gallery';
import locked from './locked.png';
import login from './login.jpg';

start((session) => {
  const gallery = createGallery(session);
  return {
    short: 'srg',
    name: 'Gallery',
    logo: 'gallery',
    nav: GALLERY_NAV,
    art: { login, locked },
    modules: [GALLERY],
    texts: {
      headline: t('Der Server sieht nur Rauschen.'),
      intro: t('Deine Bilder werden im Browser verschlüsselt, bevor sie hochgeladen werden.'),
      forgot: t(' kommst du wieder an deine Bilder.'),
      recoverIntro: t('Der Schlüssel öffnet deine Bilder, danach gilt das neue Passwort.'),
      recoveryLoss: t('deine Bilder'),
      continue: t('Weiter zu den Bildern'),
      passwordHint: t('Deine Bilder bleiben erhalten, nur ihr Schlüssel wird neu verpackt.'),
      dataHint: t('Der Export enthält alle Bilder entschlüsselt als ZIP-Datei.'),
      exportLabel: t('Bilder exportieren'),
      adminHint: t(
        'Bilder, Titel und Alben anderer kannst du nicht sehen. Passwörter lassen sich hier nicht zurücksetzen, dafür hat jeder Benutzer seinen Wiederherstellungsschlüssel.',
      ),
      deleteHint: t(
        'Dein Konto und alle Bilder werden vom Server gelöscht. Das lässt sich nicht rückgängig machen. In älteren Sicherungen des Servers bleiben sie verschlüsselt, bis diese gelöscht werden.',
      ),
    },
    view: gallery.view,
    bare: gallery.isBare,
    data: {
      exportAll: gallery.exportAll,
      importFiles: (chosen) => gallery.importFiles(chosen),
      importAccept: '.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.avif,.zip',
    },
  };
}, 'srg');
