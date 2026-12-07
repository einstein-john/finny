const ACCENTS = new Map<string, string>([
  ['a', 'á'], ['b', 'ƀ'], ['c', 'ç'], ['d', 'đ'], ['e', 'é'], ['f', 'ƒ'], ['g', 'ğ'], ['h', 'ĥ'],
  ['i', 'í'], ['j', 'ĵ'], ['k', 'ķ'], ['l', 'ļ'], ['m', 'ɱ'], ['n', 'ñ'], ['o', 'ö'], ['p', 'ƥ'],
  ['q', 'q'], ['r', 'ŕ'], ['s', 'š'], ['t', 'ţ'], ['u', 'ú'], ['v', 'ṽ'], ['w', 'ŵ'], ['x', 'x'],
  ['y', 'ý'], ['z', 'ž'],
  ['A', 'Á'], ['B', 'Ɓ'], ['C', 'Ç'], ['D', 'Đ'], ['E', 'É'], ['F', 'Ƒ'], ['G', 'Ğ'], ['H', 'Ĥ'],
  ['I', 'Í'], ['J', 'Ĵ'], ['K', 'Ķ'], ['L', 'Ļ'], ['M', 'Ṁ'], ['N', 'Ñ'], ['O', 'Ö'], ['P', 'Ƥ'],
  ['Q', 'Q'], ['R', 'Ŕ'], ['S', 'Š'], ['T', 'Ţ'], ['U', 'Ú'], ['V', 'Ṽ'], ['W', 'Ŵ'], ['X', 'X'],
  ['Y', 'Ý'], ['Z', 'Ž'],
]);

const PLACEHOLDER = /(\{\w+\})/;
const PAD_RATIO = 0.3;

/**
 * Pseudo-localization for layout testing: accents Latin letters, keeps `{name}` placeholders intact,
 * wraps the text in brackets and appends ~30% padding so truncation and overflow show up early.
 */
export function pseudoLocalize(text: string): string {
  const body = text
    .split(PLACEHOLDER)
    .map((part) => (PLACEHOLDER.test(part) ? part : [...part].map((ch) => ACCENTS.get(ch) ?? ch).join('')))
    .join('');
  const padding = '~'.repeat(Math.ceil([...text].length * PAD_RATIO));
  return `[${body}${padding}]`;
}
