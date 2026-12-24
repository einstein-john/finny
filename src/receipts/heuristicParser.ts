import type { OcrLine, OcrResult, ParseContext, ReceiptDraft, ReceiptParser } from '../contracts/receipts';
import { AMOUNT_SOURCE, extractAmountTokens, fixOcrDigits, isMoney, toMinorUnits } from './amount';
import { documentCurrency, findCurrencies, minorExponent, stripCurrencyTokens } from './currency';
import { type ResolvedDate, scanDates } from './date';
import { foldLatin } from './fold';
import { ALL_KEYWORDS } from './keywords';

/**
 * Heuristic receipt parser (ADR-003). Pure and deterministic: no I/O, no clock (uses ctx.today only).
 * Rule of thumb: a field is returned only when it is supported by the text. Doubt lowers confidence.
 */

type Strength = 'strong' | 'weak';
type Item = ReceiptDraft['items'][number];

const KEYWORDS = ALL_KEYWORDS;
const MERCHANT_SCAN_LINES = 5;

const TIME_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
const PHONE_WORD_RE = /\b(?:tel|telephone|phone|fax|mob)\b/i;
const PHONE_RUN_RE = /\+?\(?\d[\d\s().-]{5,}\d/g;
const STREET_RE = /\b(?:street|avenue|road|boulevard|lane|drive|suite|floor)\b|\b\d+\s+\w+\.?\s+(?:st|ave|rd|blvd|ln|dr)\b/i;
const POSTAL_RE = /\b\d{5}(?:-\d{4})?\b/;
const URL_RE = /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|co|app|dev|tr|de|fr|uk|au|us)\b/i;

// Item rows: "description  qty x unit  total" and "description  total".
const ROW_QTY_RE = new RegExp(
  `^(.*[A-Za-z].*?)\\s+(\\d+(?:[.,]\\d+)?)\\s*[xX×*]\\s*((?:${AMOUNT_SOURCE}))\\s+((?:${AMOUNT_SOURCE}))$`,
);
const ROW_SIMPLE_RE = new RegExp(`^(.*[A-Za-z].*?)\\s+((?:${AMOUNT_SOURCE}))$`);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileTerm(term: string): RegExp {
  return new RegExp(`(?<![a-z])${escapeRegExp(term)}(?![a-z])`);
}

const compileTerms = (terms: readonly string[]): RegExp[] => terms.map(compileTerm);
const EXCLUDE_RES = compileTerms(KEYWORDS.totalExcludeTerms);
const TENDER_RES = compileTerms(KEYWORDS.tenderTerms);
const IDENTIFIER_RES = compileTerms(KEYWORDS.identifierTerms);
const ITEM_SKIP_RES = compileTerms(KEYWORDS.itemSkipTerms);
const GENERIC_RES = compileTerms(KEYWORDS.genericMerchantWords);
const TOTAL_RES = KEYWORDS.totalTerms.map(({ term, strength }) => ({ re: compileTerm(term), strength }));

/**
 * Matching form for keywords only. Digits that OCR often confuses with letters are mapped to letters
 * ("T0TAL" -> "total"). Amounts are always read from the original text, never from this form.
 */
function keywordForm(text: string): string {
  return foldLatin(text).toLowerCase().replace(/0/g, 'o').replace(/[1|]/g, 'l');
}

function anyMatch(form: string, res: readonly RegExp[]): boolean {
  return res.some((re) => re.test(form));
}

function strongestTotal(form: string): Strength | null {
  let found: Strength | null = null;
  for (const { re, strength } of TOTAL_RES) {
    if (!re.test(form)) continue;
    if (strength === 'strong') return 'strong';
    found = 'weak';
  }
  return found;
}

interface LineInfo {
  readonly index: number;
  readonly text: string;
  readonly dates: readonly ResolvedDate[];
  /** Raw amount tokens, with dates, times and phone numbers removed. */
  readonly amounts: readonly string[];
  /** Null when the line is not a total line. */
  readonly totalStrength: Strength | null;
  readonly excluded: boolean;
  readonly tender: boolean;
  readonly identifier: boolean;
  readonly identifierTerm: boolean;
  readonly phone: boolean;
  readonly address: boolean;
}

function isPhoneLine(maskedText: string): boolean {
  if (PHONE_WORD_RE.test(maskedText)) return true;
  const runs = maskedText.match(PHONE_RUN_RE) ?? [];
  return runs.some((run) => run.replace(/\D/g, '').length >= 8);
}

const blankOut = (match: string): string => ' '.repeat(match.length);

function analyseLine(text: string, index: number, ctx: ParseContext): LineInfo {
  const form = keywordForm(text);
  const scan = scanDates(text, ctx.locale, KEYWORDS.months);
  const maskedText = scan.masked;
  const phone = isPhoneLine(maskedText);
  const excluded = anyMatch(form, EXCLUDE_RES);
  const identifierTerm = anyMatch(form, IDENTIFIER_RES);
  const amountText = fixOcrDigits(maskedText.replace(TIME_RE, blankOut));
  return {
    index,
    text,
    dates: scan.dates,
    amounts: phone ? [] : extractAmountTokens(amountText),
    totalStrength: excluded ? null : strongestTotal(form),
    excluded,
    tender: anyMatch(form, TENDER_RES),
    identifierTerm,
    identifier: text.includes('#') || identifierTerm,
    phone,
    address: STREET_RE.test(text) || POSTAL_RE.test(text),
  };
}

function normalizeSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** OCR lines in reading order. Boxes, when present on every line, order the lines top to bottom. */
function orderedTexts(lines: readonly OcrLine[]): string[] {
  const hasBoxes = lines.length > 0 && lines.every((line) => line.box !== undefined);
  const ordered = hasBoxes
    ? [...lines].sort((a, b) => (a.box?.y ?? 0) - (b.box?.y ?? 0) || (a.box?.x ?? 0) - (b.box?.x ?? 0))
    : lines;
  return ordered.map((line) => normalizeSpaces(line.text)).filter((text) => text.length > 0);
}

function toSafeNumber(minor: string): number | null {
  const value = Number(minor);
  return Number.isSafeInteger(value) ? value : null;
}

function maxMinor(a: string, b: string): string {
  return BigInt(b) > BigInt(a) ? b : a;
}

/** Largest valid amount among the tokens, as minor units. */
function largestOf(tokens: readonly string[], exponent: number): string | null {
  let best: string | null = null;
  for (const token of tokens) {
    const minor = toMinorUnits(token, exponent);
    if (minor !== null) best = best === null ? minor : maxMinor(best, minor);
  }
  return best;
}

/** Lines whose money can be compared with the total: not tender, change, identifiers, phones, addresses or dates. */
function isCheckable(line: LineInfo): boolean {
  return !line.excluded && !line.tender && !line.identifier && !line.phone && !line.address && line.dates.length === 0;
}

function largestMoney(lines: readonly LineInfo[], exponent: number): string | null {
  const tokens = lines.filter(isCheckable).flatMap((line) => line.amounts.filter(isMoney));
  return largestOf(tokens, exponent);
}

interface TotalCandidate {
  readonly index: number;
  readonly minor: string;
  readonly strength: Strength;
  readonly fromNextLine: boolean;
}

interface TotalPick {
  readonly minor: string | null;
  readonly confidence: number;
  /** Index of the keyword line the total came from, or -1 for a fallback. Items stop above it. */
  readonly keywordIndex: number;
}

function totalCandidates(lines: readonly LineInfo[], exponent: number): TotalCandidate[] {
  const candidates: TotalCandidate[] = [];
  for (const line of lines) {
    if (line.totalStrength === null) continue;
    // Some OCR engines put the amount one line below its label; accept only money from that line.
    const next: LineInfo | undefined = lines[line.index + 1];
    const sameLine = line.amounts.length > 0;
    const source = sameLine
      ? line.amounts
      : next !== undefined && !next.excluded && next.totalStrength === null
        ? next.amounts.filter(isMoney)
        : [];
    const minor = largestOf(source, exponent);
    if (minor === null) continue;
    candidates.push({ index: line.index, minor, strength: line.totalStrength, fromNextLine: !sameLine });
  }
  return candidates;
}

function pickTotal(lines: readonly LineInfo[], exponent: number): TotalPick {
  const candidates = totalCandidates(lines, exponent);
  const strong = candidates.filter((candidate) => candidate.strength === 'strong');
  const pool = strong.length > 0 ? strong : candidates;

  if (pool.length === 0) {
    // No labelled total. The largest money amount is offered at low confidence so the user must check it.
    const fallback = largestMoney(lines, exponent);
    return { minor: fallback, confidence: fallback === null ? 0 : 0.25, keywordIndex: -1 };
  }

  const chosen = pool[pool.length - 1];
  let confidence = chosen.fromNextLine ? 0.7 : 0.9;
  if (chosen.strength === 'weak') confidence = Math.min(confidence, 0.5);
  // Two different labelled totals: the last one is a guess, so flag it.
  if (new Set(pool.map((candidate) => candidate.minor)).size > 1) confidence = Math.min(confidence, 0.35);
  // A bigger money amount elsewhere on the receipt means the chosen total may be the wrong line.
  const largest = largestMoney(lines, exponent);
  if (largest !== null && BigInt(largest) > BigInt(chosen.minor)) confidence = Math.min(confidence, 0.45);
  return { minor: chosen.minor, confidence, keywordIndex: chosen.index };
}

interface MerchantPick {
  readonly name: string | null;
  readonly confidence: number;
  readonly index: number;
}

function isMerchantCandidate(line: LineInfo): boolean {
  const letters = (line.text.match(/\p{L}/gu) ?? []).length;
  if (letters < 3) return false;
  if (line.excluded || line.tender || line.totalStrength !== null || line.identifierTerm) return false;
  if (line.phone || line.address || line.dates.length > 0) return false;
  if (line.amounts.some(isMoney) || URL_RE.test(line.text)) return false;
  if (anyMatch(keywordForm(line.text), GENERIC_RES)) return false;
  const nonSpace = line.text.replace(/\s/g, '').length;
  return letters / nonSpace >= 0.6;
}

function pickMerchant(lines: readonly LineInfo[]): MerchantPick {
  for (const [position, line] of lines.entries()) {
    if (!isMerchantCandidate(line)) continue;
    const base = position === 0 ? 0.8 : position <= 2 ? 0.6 : 0.4;
    const confidence = line.text.length > 40 ? Math.min(base, 0.4) : base;
    return { name: line.text, confidence, index: line.index };
  }
  return { name: null, confidence: 0, index: -1 };
}

function pickDate(lines: readonly LineInfo[], today: string): { iso: string | null; confidence: number } {
  const found = lines.flatMap((line) => line.dates);
  if (found.length === 0) return { iso: null, confidence: 0 };
  // ISO dates compare correctly as strings. Future dates are never returned.
  const plausible = found.filter((date) => date.iso <= today);
  if (plausible.length === 0) return { iso: null, confidence: 0.1 };
  const first = plausible[0];
  let confidence = first.ambiguous ? 0.6 : 0.9;
  if (new Set(plausible.map((date) => date.iso)).size > 1) confidence = Math.min(confidence, 0.45);
  return { iso: first.iso, confidence };
}

const CELL_SEPARATOR_RE = /[\s.:–-]+$/u;

function cleanDescription(text: string): string {
  return text.replace(CELL_SEPARATOR_RE, '').replace(/\s+/g, ' ').trim();
}

function letterCount(text: string): number {
  return (text.match(/\p{L}/gu) ?? []).length;
}

/** One item row. A row with quantity and unit price must multiply out to its line total, or it is dropped. */
function parseItemRow(text: string, exponent: number): Item | null {
  // Turkish receipts print prices as "*12,50".
  const fixed = fixOcrDigits(text.replace(/\*(?=\d)/g, ' '));
  const qtyMatch = ROW_QTY_RE.exec(fixed);
  const match = qtyMatch ?? ROW_SIMPLE_RE.exec(fixed);
  if (match === null) return null;

  const description = cleanDescription(match[1]);
  const totalToken = qtyMatch !== null ? match[4] : match[2];
  const quantityText = qtyMatch !== null ? match[2] : '1';
  if (letterCount(description) < 2 || !isMoney(totalToken)) return null;

  const totalMinor = toMinorUnits(totalToken, exponent);
  if (totalMinor === null) return null;

  if (qtyMatch !== null && /^\d+$/.test(quantityText)) {
    const unitMinor = toMinorUnits(qtyMatch[3], exponent);
    if (unitMinor === null || BigInt(quantityText) * BigInt(unitMinor) !== BigInt(totalMinor)) return null;
  }

  const quantity = Number(quantityText.replace(',', '.'));
  const total = toSafeNumber(totalMinor);
  if (!(quantity > 0) || total === null) return null;
  return { description, quantity, totalMinor: total };
}

function isItemCandidate(line: LineInfo): boolean {
  return (
    !line.excluded &&
    !line.tender &&
    line.totalStrength === null &&
    !line.identifier &&
    !line.phone &&
    !line.address &&
    line.dates.length === 0 &&
    !anyMatch(keywordForm(line.text), ITEM_SKIP_RES) &&
    line.amounts.some(isMoney)
  );
}

function extractItems(
  lines: readonly LineInfo[],
  merchantIndex: number,
  totalIndex: number,
  exponent: number,
): Item[] {
  const end = totalIndex >= 0 ? totalIndex : lines.length;
  const items: Item[] = [];
  for (const line of lines.slice(merchantIndex + 1, end)) {
    if (!isItemCandidate(line)) continue;
    const item = parseItemRow(stripCurrencyTokens(line.text), exponent);
    if (item !== null) items.push(item);
  }
  return items;
}

function parseReceipt(ocr: OcrResult, ctx: ParseContext): ReceiptDraft {
  const texts = orderedTexts(ocr.lines);
  const lines = texts.map((text, index) => analyseLine(text, index, ctx));
  const currency = documentCurrency(
    texts.flatMap((text) => findCurrencies(text, ctx.defaultCurrency)),
    ctx.defaultCurrency,
  );
  const exponent = minorExponent(currency);

  const total = pickTotal(lines, exponent);
  const merchant = pickMerchant(lines.slice(0, MERCHANT_SCAN_LINES));
  const date = pickDate(lines, ctx.today);
  const items = extractItems(lines, merchant.index, total.keywordIndex, exponent);

  const totalMinor = total.minor === null ? null : toSafeNumber(total.minor);
  return {
    merchant: merchant.name,
    date: date.iso,
    totalMinor,
    currency,
    items,
    confidence: {
      merchant: merchant.name === null ? 0 : merchant.confidence,
      date: date.confidence,
      total: totalMinor === null ? 0 : total.confidence,
    },
  };
}

export function createHeuristicParser(): ReceiptParser {
  return { parse: parseReceipt };
}
