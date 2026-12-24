import type { OcrLine } from '../contracts/receipts';

type Box = NonNullable<OcrLine['box']>;
type BoxedLine = OcrLine & { box: Box };

/** Fragments whose vertical centres differ by less than this share of the text height are on one printed row. */
const SAME_ROW_RATIO = 0.6;
/** Fragments that overlap horizontally by more than this share of the narrower one are stacked, not side by side. */
const MAX_OVERLAP_RATIO = 0.3;

const centreY = (box: Box): number => box.y + box.h / 2;

function sideBySide(a: Box, b: Box): boolean {
  const overlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  return overlap <= Math.min(a.w, b.w) * MAX_OVERLAP_RATIO;
}

function joinRow(row: readonly BoxedLine[]): BoxedLine {
  const x = Math.min(...row.map((l) => l.box.x));
  const y = Math.min(...row.map((l) => l.box.y));
  const right = Math.max(...row.map((l) => l.box.x + l.box.w));
  const bottom = Math.max(...row.map((l) => l.box.y + l.box.h));
  return { text: row.map((l) => l.text).join('  '), box: { x, y, w: right - x, h: bottom - y } };
}

/**
 * OCR engines often return a receipt's labels and prices as separate columns ("TOTAL" ... "12.50"). This puts
 * the fragments of one printed row back together, top to bottom, so the parser sees what the user sees.
 * Each fragment is compared with its nearest left neighbour, not the row average, so a tilted photo still works.
 * Lines without boxes are returned unchanged.
 */
export function layoutRows(lines: readonly OcrLine[]): OcrLine[] {
  if (!lines.every((l): l is BoxedLine => l.box !== undefined)) return [...lines];

  const rows: BoxedLine[][] = [];
  for (const line of [...(lines as readonly BoxedLine[])].sort((a, b) => a.box.x - b.box.x)) {
    let best: BoxedLine[] | undefined;
    let bestDistance = Infinity;
    for (const row of rows) {
      const last = row[row.length - 1];
      const distance = Math.abs(centreY(last.box) - centreY(line.box));
      const limit = Math.min(last.box.h, line.box.h) * SAME_ROW_RATIO;
      if (distance < limit && distance < bestDistance && sideBySide(last.box, line.box)) {
        best = row;
        bestDistance = distance;
      }
    }
    if (best) best.push(line);
    else rows.push([line]);
  }
  return rows.map(joinRow).sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
}
