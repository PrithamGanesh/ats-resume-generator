import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { Document, Packer, Paragraph, TextRun, TabStopType, BorderStyle } from 'docx';

//            size  bold  gap-before
const STYLE = { name: [20, true, 0], contact: [9, false, 2], h: [11, true, 12], job: [10.5, true, 6], sub: [10, false, 1], p: [10, false, 3], li: [10, false, 2] };
const label = b => (b.type === 'h' ? b.text.toUpperCase() : b.text);

export async function toPdf(blocks) {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(regular.getCharacterSet());
  // Standard PDF fonts crash on characters such as → or ₹, so replace or drop them.
  const clean = s => [...String(s).replace(/→/g, '->').replace(/₹\s*/g, 'Rs ').replace(/\s+/g, ' ')].filter(c => supported.has(c.codePointAt(0))).join('');
  const W = 595, H = 842, M = 54; // A4
  let page = doc.addPage([W, H]), y = H - M;
  const room = need => { if (y - need < M) { page = doc.addPage([W, H]); y = H - M; } };

  for (const b of blocks) {
    const [size, isBold, gap] = STYLE[b.type];
    const font = isBold ? bold : regular;
    const indent = b.type === 'li' ? 12 : 0;
    const right = b.right ? clean(b.right) : '';
    const rightW = right ? regular.widthOfTextAtSize(right, 9) : 0;
    const max = W - 2 * M - indent - (right ? rightW + 10 : 0);
    const rows = [''];
    for (const word of clean(label(b)).split(' ')) {
      const next = rows.at(-1) ? `${rows.at(-1)} ${word}` : word;
      if (rows.at(-1) && font.widthOfTextAtSize(next, size) > max) rows.push(word);
      else rows[rows.length - 1] = next;
    }
    y -= gap;
    if (b.type === 'h' || b.type === 'job') room(size * 4); // keep headings with their content
    rows.forEach((row, i) => {
      room(size * 1.3);
      y -= size * 1.3;
      if (!i && b.type === 'li') page.drawText('•', { x: M + 2, y, size, font: regular });
      if (!i && right) page.drawText(right, { x: W - M - rightW, y, size: 9, font: regular });
      page.drawText(row, { x: M + indent, y, size, font });
    });
    if (b.type === 'h') {
      y -= 4;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: rgb(0.77, 0.6, 0.1) });
    }
  }
  return doc.save();
}

export function toDocx(blocks) {
  const children = blocks.map(b => {
    const [size, bold, gap] = STYLE[b.type];
    const runs = [new TextRun({ text: label(b), bold, size: Math.round(size * 2) })];
    if (b.right) runs.push(new TextRun({ text: `\t${b.right}`, size: 18 }));
    return new Paragraph({
      children: runs,
      spacing: { before: gap * 20 },
      bullet: b.type === 'li' ? { level: 0 } : undefined,
      tabStops: b.right ? [{ type: TabStopType.RIGHT, position: 9746 }] : undefined,
      border: b.type === 'h' ? { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'C49A1A' } } : undefined,
    });
  });
  return Packer.toBuffer(new Document({
    styles: { default: { document: { run: { font: 'Calibri' } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 } } }, children }],
  }));
}
