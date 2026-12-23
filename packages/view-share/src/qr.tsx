import qrcode from 'qrcode-generator';
import { useMemo } from 'preact/hooks';

/** Drawn as one path, so that nothing about the link leaves the page. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { path, size } = useMemo(() => {
    const code = qrcode(0, 'M');
    code.addData(text, 'Byte');
    code.make();
    const count = code.getModuleCount();
    let dark = '';
    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) if (code.isDark(y, x)) dark += `M${x} ${y}h1v1h-1z`;
    }
    return { path: dark, size: count };
  }, [text]);
  // Scanners need four empty modules around the code.
  return (
    <svg class="qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label={label}>
      <path d={path} shape-rendering="crispEdges" />
    </svg>
  );
}
