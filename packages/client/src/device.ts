import { t } from '@sr/text';

/** Label for the list of signed-in devices, built here so the server stores no full user agent. */
export function deviceName(agent = navigator.userAgent, touchPoints = navigator.maxTouchPoints) {
  const browser =
    [
      ['Edg', 'Edge'],
      ['OPR/', 'Opera'],
      ['SamsungBrowser', 'Samsung Internet'],
      ['FxiOS', 'Firefox'],
      ['Firefox', 'Firefox'],
      ['CriOS', 'Chrome'],
      ['Chrome', 'Chrome'],
      ['Safari', 'Safari'],
    ].find(([token]) => agent.includes(token!))?.[1] ?? 'Browser';
  if (agent.includes('iPhone')) return t('{0} auf dem iPhone', browser);
  // iPads pretend to be Macs, but no Mac has a touch screen.
  if (agent.includes('iPad') || (agent.includes('Macintosh') && touchPoints > 1)) {
    return t('{0} auf dem iPad', browser);
  }
  const system = [
    ['Android', 'Android'],
    ['Windows', 'Windows'],
    ['Macintosh', t('dem Mac')],
    ['CrOS', 'ChromeOS'],
    ['Linux', 'Linux'],
  ].find(([token]) => agent.includes(token!))?.[1];
  return system ? t('{0} auf {1}', browser, system) : browser;
}
