/**
 * Accent folding for keyword and month matching ("ÖDENECEK" -> "ODENECEK", "Aralık" -> "Aralik"). OCR often drops
 * diacritics, so both sides are compared without them. The result has the same length as the input, which lets
 * date scanning mask spans by offset.
 */
export function foldLatin(text: string): string {
  return text.normalize('NFC').replace(/[^\x00-\x7F]/g, (char) => {
    if (char === 'ı') return 'i';
    const base = char.normalize('NFD')[0];
    return base.length === char.length ? base : char;
  });
}
