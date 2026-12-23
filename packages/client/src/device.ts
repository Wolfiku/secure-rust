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
  if (agent.includes('iPhone')) return `${browser} auf dem iPhone`;
  // iPads pretend to be Macs, but no Mac has a touch screen.
  if (agent.includes('iPad') || (agent.includes('Macintosh') && touchPoints > 1)) {
    return `${browser} auf dem iPad`;
  }
  const system = [
    ['Android', 'Android'],
    ['Windows', 'Windows'],
    ['Macintosh', 'dem Mac'],
    ['CrOS', 'ChromeOS'],
    ['Linux', 'Linux'],
  ].find(([token]) => agent.includes(token!))?.[1];
  return system ? `${browser} auf ${system}` : browser;
}
