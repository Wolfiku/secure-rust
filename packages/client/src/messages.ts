import { t } from '@sr/text';
import { ApiError, OfflineError } from './api';
import { bytes, duration } from './format';
import { VaultError } from './vault';

const TEXTS: Record<string, string> = {
  wrong_login: t('Benutzername oder Passwort stimmt nicht.'),
  wrong_password: t('Das Passwort stimmt nicht.'),
  wrong_recovery: t('Benutzername oder Wiederherstellungsschlüssel stimmt nicht.'),
  blocked: t('Dieses Konto ist gesperrt. Wende dich an die Verwaltung dieses Servers.'),
  setup_code_wrong: t('Der Einrichtungscode stimmt nicht.'),
  setup_code_expired: t(
    'Dieser Einrichtungscode gilt nicht mehr. Einen neuen bekommst du auf dem Server im Terminal.',
  ),
  invite_invalid: t(
    'Diese Einladung gilt nicht mehr. Sie wurde schon benutzt oder ist abgelaufen. Lass dir eine neue schicken.',
  ),
  registration_closed: t('Auf diesem Server sind gerade keine neuen Konten möglich.'),
  name_taken: t('Diesen Benutzernamen gibt es schon.'),
  invalid_name: t(
    'Der Benutzername braucht 2 bis 32 Zeichen: Kleinbuchstaben, Ziffern, Punkt, Bindestrich oder Unterstrich, am Anfang ein Buchstabe oder eine Ziffer.',
  ),
  last_admin: t(
    'Das geht nicht, weil sonst niemand mehr den Server verwalten kann. Mach zuerst jemand anderen zum Verwalter.',
  ),
  own_account: t('Dein eigenes Konto löschst du unter Konto.'),
  module_unavailable: t('Diese App ist für dein Konto nicht freigegeben.'),
  not_admin: t('Dafür brauchst du Zugang zur Verwaltung.'),
  not_found: t('Das gibt es nicht mehr.'),
  signed_out: t('Du bist nicht mehr angemeldet.'),
  server_full: t('Auf dem Server ist kein Platz mehr. Es wurde nichts gespeichert.'),
  too_large: t('Das ist zu groß.'),
  damaged: t('Dieser Inhalt ist auf dem Server beschädigt.'),
  backup_failed: t(
    'Die Sicherung ist fehlgeschlagen. Prüfe, ob der Ordner erreichbar ist und genug Platz hat.',
  ),
  wrong_origin: t('Diese Adresse passt nicht zur Einstellung des Servers.'),
  wrong_share_password: t('Dieses Passwort stimmt nicht. Der Link gilt weiter.'),
  share_limits: t(
    'Der Server erlaubt diese Einstellung nicht mehr. Sieh dir die Auswahl noch einmal an.',
  ),
  weak_kdf: t(
    'Der Server verlangt eine zu schwache Verschlüsselung. Aus Sicherheitsgründen geht es hier nicht weiter.',
  ),
  decrypt: t('Dieser Inhalt ist beschädigt oder lässt sich nicht entschlüsseln.'),
  locked: t('Die App ist gesperrt.'),
  unsaved: t(
    'Es ist noch nicht alles gespeichert. Warte einen Moment oder entsperre die App, dann wird es nachgeholt.',
  ),
};

export function messageFor(error: unknown): string {
  if (error instanceof OfflineError)
    return t('Keine Verbindung zum Server. Versuch es gleich noch einmal.');
  if (error instanceof ApiError) {
    if (error.code === 'paused') {
      const minutes = Math.max(1, Math.ceil(Number(error.details.retryAfter) / 60));
      return t('Zu viele Fehlversuche. In {0} geht es weiter.', duration(minutes));
    }
    if (error.code === 'quota_exceeded') {
      const used = bytes(Number(error.details.used));
      const quota = bytes(Number(error.details.quota));
      return t(
        'Dein Speicher ist voll: {0} von {1} belegt. Es wurde nichts gespeichert.',
        used,
        quota,
      );
    }
  }
  const code = error instanceof ApiError || error instanceof VaultError ? error.code : '';
  return TEXTS[code] ?? t('Das hat nicht geklappt. Versuch es noch einmal.');
}
