export interface PassphraseStrength {
  /** 0 = unacceptable (below minimum or very common) ... 4 = strong. Heuristic guidance, not a guarantee. */
  score: 0 | 1 | 2 | 3 | 4;
  /** Short English hints (the UI may map them to translated copy by index/content). */
  hints: string[];
}

/** Tiny deny-list of the most common passwords/phrases; a real list would be too big for the bundle. */
const COMMON = new Set([
  'password', 'password1', 'password123', 'passw0rd', 'qwertyuiop', 'qwerty123', 'qwerty', '12345678', '123456789',
  '1234567890', '11111111', '00000000', 'iloveyou', 'letmein', 'welcome1', 'welcome123', 'admin123', 'abc12345',
  'abcd1234', 'monkey123', 'football', 'baseball', 'dragon123', 'sunshine', 'princess', 'trustno1', 'changeme',
  'backup123', 'finny123', 'budget123', 'secretpassword', 'asdfghjkl', 'zxcvbnm123',
]);

const MIN_LENGTH = 8;

/** Collapses l33t substitutions and trailing digits/symbols so 'P@ssw0rd!' matches 'password'. */
function skeleton(p: string): string {
  const map: Record<string, string> = { '@': 'a', '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '$': 's' };
  return p.toLowerCase().replace(/[^a-z@$]+$/g, '').replace(/[@013457$]/g, (c) => map[c] ?? c);
}

export function passphraseStrength(passphrase: string): PassphraseStrength {
  const hints: string[] = [];
  const p = typeof passphrase === 'string' ? passphrase.normalize('NFKC') : '';
  const chars = [...p];
  const len = chars.length;
  if (len < MIN_LENGTH) {
    return { score: 0, hints: [`Use at least ${MIN_LENGTH} characters`] };
  }
  const lower = p.toLowerCase();
  if (COMMON.has(lower) || COMMON.has(skeleton(p)) || [...COMMON].some((c) => c.length >= 8 && skeleton(p) === skeleton(c))) {
    return { score: 0, hints: ['This is a very common password; choose something unique'] };
  }
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  const unique = new Set(chars).size;
  const allSame = unique <= 2;
  const sequential = /(?:0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|asdf|zxcv)/i.test(p);

  let score = 0;
  if (len >= 8) score = 1;
  if (len >= 12) score = 2;
  if (len >= 16) score = 3;
  if (len >= 20 && classes >= 2) score = 4;
  if (classes >= 3 && len >= 12) score = Math.min(4, score + 1);
  if (classes === 1 && score > 2) score = 2; // one character class (e.g. only lowercase) caps at 2 unless very long
  if (len >= 24 && unique >= 10) score = Math.max(score, 4); // long passphrase of words
  if (allSame || unique < len / 3) score = Math.min(score, 1);
  if (sequential) score = Math.max(0, Math.min(score, 2) - 1);

  if (len < 12) hints.push('Longer is stronger: aim for 12 or more characters, or a phrase of several words');
  if (classes < 3 && len < 20) hints.push('Mix upper and lower case letters, digits and symbols, or use a longer phrase');
  if (allSame || unique < len / 3) hints.push('Avoid repeated characters');
  if (sequential) hints.push('Avoid keyboard or number sequences');
  return { score: score as PassphraseStrength['score'], hints };
}
