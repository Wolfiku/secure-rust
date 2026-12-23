import { ApiError, OfflineError } from './api';
import { bytes, duration } from './format';
import { VaultError } from './vault';

const TEXTS: Record<string, string> = {
  wrong_login: 'Benutzername oder Passwort stimmt nicht.',
  wrong_password: 'Das Passwort stimmt nicht.',
  wrong_recovery: 'Benutzername oder Wiederherstellungsschlüssel stimmt nicht.',
  blocked: 'Dieses Konto ist gesperrt. Wende dich an die Verwaltung dieses Servers.',
  setup_code_wrong: 'Der Einrichtungscode stimmt nicht.',
  setup_code_expired:
    'Dieser Einrichtungscode gilt nicht mehr. Einen neuen bekommst du auf dem Server im Terminal.',
  invite_invalid:
    'Diese Einladung gilt nicht mehr. Sie wurde schon benutzt oder ist abgelaufen. Lass dir eine neue schicken.',
  registration_closed: 'Auf diesem Server sind gerade keine neuen Konten möglich.',
  name_taken: 'Diesen Benutzernamen gibt es schon.',
  invalid_name:
    'Der Benutzername braucht 2 bis 32 Zeichen: Kleinbuchstaben, Ziffern, Punkt, Bindestrich oder Unterstrich, am Anfang ein Buchstabe oder eine Ziffer.',
  last_admin:
    'Das geht nicht, weil sonst niemand mehr den Server verwalten kann. Mach zuerst jemand anderen zum Verwalter.',
  own_account: 'Dein eigenes Konto löschst du unter Konto.',
  module_unavailable: 'Diese App ist für dein Konto nicht freigegeben.',
  not_admin: 'Dafür brauchst du Zugang zur Verwaltung.',
  not_found: 'Das gibt es nicht mehr.',
  signed_out: 'Du bist nicht mehr angemeldet.',
  server_full: 'Auf dem Server ist kein Platz mehr. Es wurde nichts gespeichert.',
  too_large: 'Das ist zu groß.',
  damaged: 'Dieser Inhalt ist auf dem Server beschädigt.',
  backup_failed:
    'Die Sicherung ist fehlgeschlagen. Prüfe, ob der Ordner erreichbar ist und genug Platz hat.',
  wrong_origin: 'Diese Adresse passt nicht zur Einstellung des Servers.',
  wrong_share_password: 'Dieses Passwort stimmt nicht. Der Link gilt weiter.',
  share_limits:
    'Der Server erlaubt diese Einstellung nicht mehr. Sieh dir die Auswahl noch einmal an.',
  weak_kdf:
    'Der Server verlangt eine zu schwache Verschlüsselung. Aus Sicherheitsgründen geht es hier nicht weiter.',
  decrypt: 'Dieser Inhalt ist beschädigt oder lässt sich nicht entschlüsseln.',
  locked: 'Die App ist gesperrt.',
  unsaved:
    'Es ist noch nicht alles gespeichert. Warte einen Moment oder entsperre die App, dann wird es nachgeholt.',
};

export const OFFLINE_TEXT = 'Keine Verbindung zum Server.';

export function messageFor(error: unknown): string {
  if (error instanceof OfflineError) return `${OFFLINE_TEXT} Versuch es gleich noch einmal.`;
  if (error instanceof ApiError) {
    if (error.code === 'paused') {
      const minutes = Math.max(1, Math.ceil(Number(error.details.retryAfter) / 60));
      return `Zu viele Fehlversuche. In ${duration(minutes)} geht es weiter.`;
    }
    if (error.code === 'quota_exceeded') {
      const used = bytes(Number(error.details.used));
      const quota = bytes(Number(error.details.quota));
      return `Dein Speicher ist voll: ${used} von ${quota} belegt. Es wurde nichts gespeichert.`;
    }
  }
  const code = error instanceof ApiError || error instanceof VaultError ? error.code : '';
  return TEXTS[code] ?? 'Das hat nicht geklappt. Versuch es noch einmal.';
}
