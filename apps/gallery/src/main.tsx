import { start } from '@sr/shell';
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
      headline: 'Der Server sieht nur Rauschen.',
      intro: 'Deine Bilder werden im Browser verschlüsselt, bevor sie hochgeladen werden.',
      forgot: ' kommst du wieder an deine Bilder.',
      recoverIntro: 'Der Schlüssel öffnet deine Bilder, danach gilt das neue Passwort.',
      recoveryLoss: 'deine Bilder',
      continue: 'Weiter zu den Bildern',
      passwordHint: 'Deine Bilder bleiben erhalten, nur ihr Schlüssel wird neu verpackt.',
      dataHint: 'Der Export enthält alle Bilder entschlüsselt als ZIP-Datei.',
      exportLabel: 'Bilder exportieren',
      adminHint:
        'Bilder, Titel und Alben anderer kannst du nicht sehen. Passwörter lassen sich hier nicht zurücksetzen, dafür hat jeder Benutzer seinen Wiederherstellungsschlüssel.',
      deleteHint:
        'Dein Konto und alle Bilder werden vom Server gelöscht. Das lässt sich nicht rückgängig machen. In älteren Sicherungen des Servers bleiben sie verschlüsselt, bis diese gelöscht werden.',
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
