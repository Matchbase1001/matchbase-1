import "server-only";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

/** Plain PDF of text the candidate already saved or edited. No score is printed. */
export async function renderTextPdf(title: string, blocks: { heading: string; body: string }[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([595, 842]);
  let y = 800;
  const draw = (text: string, size: number, face: typeof font) => {
    const lines = wrap(text, size === 11 ? 90 : 80);
    for (const line of lines) {
      if (y < 56) {
        page = doc.addPage([595, 842]);
        y = 800;
      }
      page.drawText(line, { x: 48, y, size, font: face, color: rgb(0.08, 0.13, 0.24) });
      y -= size + 4;
    }
  };
  draw(title, 16, bold);
  y -= 8;
  for (const block of blocks) {
    draw(block.heading, 12, bold);
    draw(block.body || "—", 11, font);
    y -= 8;
  }
  return doc.save();
}

function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (next.length > width) {
        if (line) lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
  }
  return lines;
}
