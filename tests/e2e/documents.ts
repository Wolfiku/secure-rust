import type { TestFile } from './pictures';

type Line = [text: string, size: number, bold?: boolean];

/** A small PDF that names a standard font without bringing it along, like many real ones do. */
export function pdf(name: string, pages: Line[][]): TestFile {
  const objects: Buffer[] = [];
  const add = (text: string): number => objects.push(Buffer.from(text, 'latin1'));
  add('<< /Type /Catalog /Pages 2 0 R >>');
  const kids = pages.map((_, index) => `${5 + index * 2} 0 R`).join(' ');
  add(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  for (const font of ['Helvetica', 'Helvetica-Bold']) {
    add(`<< /Type /Font /Subtype /Type1 /BaseFont /${font} /Encoding /WinAnsiEncoding >>`);
  }
  pages.forEach((lines, index) => {
    let at = 780;
    const content = lines
      .map(([text, size, bold]) => {
        at -= size * 1.8;
        const safe = text.replace(/[\\()]/g, '\\$&');
        return `BT /${bold ? 'B' : 'F'} ${size} Tf 60 ${at.toFixed(1)} Td (${safe}) Tj ET`;
      })
      .join('\n');
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${6 + index * 2} 0 R ` +
        '/Resources << /Font << /F 3 0 R /B 4 0 R >> >> >>',
    );
    add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  let length = parts[0]!.length;
  const offsets = objects.map((object, index) => {
    const start = length;
    const whole = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      object,
      Buffer.from('\nendobj\n'),
    ]);
    parts.push(whole);
    length += whole.length;
    return start;
  });
  const table = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}` +
        `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`,
    ),
  );
  return { name, mimeType: 'application/pdf', buffer: Buffer.concat(parts) };
}

export const text = (name: string, content: string): TestFile => ({
  name,
  mimeType: 'text/plain',
  buffer: Buffer.from(content),
});
