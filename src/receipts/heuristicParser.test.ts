/// <reference types="jest" />
/**
 * SYNTHETIC FIXTURES ONLY. These receipts were written by hand to cover layouts and OCR noise.
 * They are NOT a real-receipt benchmark; accuracy on real OCR output is unknown until the ADR-002 spike.
 */
import type { OcrResult, ParseContext } from '../contracts/receipts';
import { createHeuristicParser } from './heuristicParser';
import { createStubOcrEngine } from './stubOcrEngine';

const US: ParseContext = { locale: 'en-US', defaultCurrency: 'USD', today: '2026-12-07' };
const DE: ParseContext = { locale: 'de-DE', defaultCurrency: 'EUR', today: '2026-12-07' };

const parser = createHeuristicParser();

function ocr(lines: string[]): OcrResult {
  return { lines: lines.map((text) => ({ text })) };
}

interface Fixture {
  readonly name: string;
  readonly ctx: ParseContext;
  readonly lines: string[];
  readonly expect: {
    readonly merchant?: string | null;
    readonly date?: string | null;
    readonly totalMinor?: number | null;
    readonly currency?: string;
    readonly items?: number;
    /** 'trusted' means total confidence >= 0.5; 'low' means < 0.5. */
    readonly totalTrust?: 'trusted' | 'low';
  };
}

const FIXTURES: Fixture[] = [
  {
    name: 'US supermarket with subtotal, tax, card line and US date',
    ctx: US,
    lines: [
      'FRESH MARKET',
      '123 Main Street',
      'Springfield, IL 62701',
      '(217) 555-0142',
      'Receipt #88421',
      '03/12/2026 14:32',
      'Milk 2%            3.49',
      'Bread              2.99',
      'Eggs 12CT          4.25',
      'SUBTOTAL          10.73',
      'TAX                0.80',
      'TOTAL            $11.53',
      'VISA **** 1234    11.53',
      'Thank you for shopping',
    ],
    expect: { merchant: 'FRESH MARKET', date: '2026-03-12', totalMinor: 1153, currency: 'USD', items: 3, totalTrust: 'trusted' },
  },
  {
    name: 'restaurant with tip, day-first-invalid US date',
    ctx: US,
    lines: [
      "LUIGI'S TRATTORIA",
      'Table 12   Guests 2',
      'Pasta Carbonara     16.00',
      'House Red            9.50',
      'Tiramisu             7.00',
      'Subtotal            32.50',
      'Tip (18%)            5.85',
      'Total               38.35',
      'Visa ending 4421    38.35',
      '05/14/2026',
    ],
    expect: { merchant: "LUIGI'S TRATTORIA", date: '2026-05-14', totalMinor: 3835, currency: 'USD', items: 3, totalTrust: 'trusted' },
  },
  {
    name: 'German bakery with comma decimals and day-first date',
    ctx: DE,
    lines: [
      'BÄCKEREI MÜLLER',
      'Hauptstraße 5',
      '12.03.2026 08:14',
      'Brötchen 6x        2,40',
      'Croissant          1,80',
      'Kaffee             2,10',
      'TOTAL EUR          6,30',
    ],
    expect: { merchant: 'BÄCKEREI MÜLLER', date: '2026-03-12', totalMinor: 630, currency: 'EUR', items: 3, totalTrust: 'trusted' },
  },
  {
    name: 'US thousands separator with grand total',
    ctx: US,
    lines: [
      'Furniture Depot',
      'Desk Chair         899.00',
      'Lamp                45.99',
      'Shipping            0.00',
      'GRAND TOTAL     $1,234.56',
    ],
    expect: { merchant: 'Furniture Depot', totalMinor: 123456, currency: 'USD', totalTrust: 'trusted' },
  },
  {
    name: 'EU dot thousands and comma decimal',
    ctx: DE,
    lines: ['Elektro Markt', 'Kabel   12,00', 'Stecker   1,50', 'TOTAL 1.234,56 EUR'],
    expect: { merchant: 'Elektro Markt', totalMinor: 123456, currency: 'EUR', totalTrust: 'trusted' },
  },
  {
    name: 'space thousands separator with euro symbol',
    ctx: DE,
    lines: ['Reisebüro Nord', 'Flug           1 200,00', 'TOTAL 1 234,56 €'],
    expect: { merchant: 'Reisebüro Nord', totalMinor: 123456, currency: 'EUR', totalTrust: 'trusted' },
  },
  {
    name: 'fuel receipt with unit prices and no date',
    ctx: US,
    lines: [
      'SHELL STATION #204',
      'PUMP 3   UNLEADED',
      'LITERS  27.410',
      'PRICE/L 1.659',
      'TOTAL   45.47',
      'CARD ****9981',
    ],
    expect: { merchant: 'SHELL STATION #204', date: null, totalMinor: 4547, currency: 'USD', items: 0, totalTrust: 'trusted' },
  },
  {
    name: 'hardware store with subtotal, tax, cash and change',
    ctx: US,
    lines: [
      'CORNER HARDWARE',
      'Hammer              12.99',
      'Nails 100ct          4.49',
      'SUBTOTAL            17.48',
      'SALES TAX 7.25%      1.27',
      'TOTAL               18.75',
      'CASH                20.00',
      'CHANGE               1.25',
      '03/15/2026',
    ],
    expect: { merchant: 'CORNER HARDWARE', date: '2026-03-15', totalMinor: 1875, currency: 'USD', items: 2, totalTrust: 'trusted' },
  },
  {
    name: 'noisy OCR: O for 0, l for 1, T0TAL keyword',
    ctx: DE,
    lines: [
      'S0UTH MARKET',
      'Mi1k 2%          3.l9',
      'Bread            O.99',
      'Eggs             4.23',
      'T0TAL            8.4l',
    ],
    // The noisy date is not a date, so it must come back null rather than guessed.
    expect: { merchant: 'S0UTH MARKET', date: null, totalMinor: 841, currency: 'EUR', items: 3, totalTrust: 'trusted' },
  },
  {
    name: 'missing date',
    ctx: US,
    lines: ['Corner Cafe', 'Latte              3.50', 'Total              3.50'],
    expect: { merchant: 'Corner Cafe', date: null, totalMinor: 350, currency: 'USD', totalTrust: 'trusted' },
  },
  {
    name: 'conflicting strong totals',
    ctx: US,
    lines: ['ACME MART', 'Apples              2.50', 'Pears               3.10', 'TOTAL               5.60', 'CARD                5.60', 'Amount due           6.10'],
    expect: { merchant: 'ACME MART', totalMinor: 610, totalTrust: 'low' },
  },
  {
    name: 'only a subtotal, no total label',
    ctx: US,
    lines: ['DELI CORNER', 'Ham                 4.00', 'Subtotal            4.00', 'Tax                 0.32'],
    expect: { merchant: 'DELI CORNER', totalMinor: 400, totalTrust: 'low' },
  },
  {
    name: 'future date is not returned',
    ctx: US,
    lines: ['Hall Books', 'Date 2027-01-05', 'Total 10.00'],
    expect: { merchant: 'Hall Books', date: null, totalMinor: 1000, totalTrust: 'trusted' },
  },
  {
    name: 'impossible date is rejected',
    ctx: US,
    lines: ['Hall Books', 'Date 31/02/2026', 'Total 10.00'],
    expect: { date: null, totalMinor: 1000 },
  },
  {
    name: 'two-digit year with month name',
    ctx: US,
    lines: ['Book Nook', '12 Mar 26', 'Total 14.00'],
    expect: { merchant: 'Book Nook', date: '2026-03-12', totalMinor: 1400, totalTrust: 'trusted' },
  },
  {
    name: 'month name, day, comma, four-digit year',
    ctx: US,
    lines: ['Book Nook', 'Mar 12, 2026', 'Total 14.00'],
    expect: { date: '2026-03-12', totalMinor: 1400 },
  },
  {
    name: 'ISO date',
    ctx: DE,
    lines: ['Bäckerei Berg', '2026-03-12', 'TOTAL 3,20'],
    expect: { date: '2026-03-12', totalMinor: 320, totalTrust: 'trusted' },
  },
  {
    name: 'dotted day-first date under a German locale',
    ctx: DE,
    lines: ['Kiosk Eck', '05.11.2026', 'TOTAL 2,00'],
    expect: { date: '2026-11-05', totalMinor: 200, totalTrust: 'trusted' },
  },
  {
    name: 'GBP symbol on the total line',
    ctx: US,
    lines: ['Tea Room', 'Scone               4.50', 'TOTAL £12.00'],
    expect: { totalMinor: 1200, currency: 'GBP', totalTrust: 'trusted' },
  },
  {
    name: 'currency code at the end of the total line',
    ctx: US,
    lines: ['Tea Room', 'TOTAL 12.00 GBP'],
    expect: { totalMinor: 1200, currency: 'GBP' },
  },
  {
    name: 'quantity times unit price row',
    ctx: US,
    lines: ['Bean Bar', 'Coffee  2 x 2.50  5.00', 'TOTAL 5.00'],
    expect: { merchant: 'Bean Bar', totalMinor: 500, items: 1, totalTrust: 'trusted' },
  },
  {
    name: 'zero-decimal currency (JPY)',
    ctx: { locale: 'ja-JP', defaultCurrency: 'JPY', today: '2026-12-07' },
    lines: ['Ramen Ya', 'Gyoza      480', 'TOTAL 1,480'],
    expect: { totalMinor: 1480, currency: 'JPY', totalTrust: 'trusted' },
  },
  {
    name: 'total appears twice with the same value',
    ctx: US,
    lines: ['Pet Shop', 'Dog food          20.00', 'TOTAL               20.00', 'GRAND TOTAL          20.00'],
    expect: { totalMinor: 2000, totalTrust: 'trusted' },
  },
  {
    name: 'no lines at all',
    ctx: US,
    lines: [],
    expect: { merchant: null, date: null, totalMinor: null, items: 0 },
  },
];

describe('heuristic receipt parser (synthetic fixtures)', () => {
  it.each(FIXTURES.map((fixture) => [fixture.name, fixture] as const))('%s', (_name, fixture) => {
    const draft = parser.parse(ocr(fixture.lines), fixture.ctx);
    const { expect: want } = fixture;

    if (want.merchant !== undefined) expect(draft.merchant).toBe(want.merchant);
    if (want.date !== undefined) expect(draft.date).toBe(want.date);
    if (want.totalMinor !== undefined) expect(draft.totalMinor).toBe(want.totalMinor);
    if (want.currency !== undefined) expect(draft.currency).toBe(want.currency);
    if (want.items !== undefined) expect(draft.items).toHaveLength(want.items);
    if (want.totalTrust === 'trusted') expect(draft.confidence.total).toBeGreaterThanOrEqual(0.5);
    if (want.totalTrust === 'low') expect(draft.confidence.total).toBeLessThan(0.5);

    for (const value of Object.values(draft.confidence)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('reads item rows with descriptions, quantities and integer minor amounts', () => {
    const draft = parser.parse(ocr(['Bean Bar', 'Coffee  2 x 2.50  5.00', 'Muffin  3.25', 'TOTAL 8.25']), US);
    expect(draft.items).toEqual([
      { description: 'Coffee', quantity: 2, totalMinor: 500 },
      { description: 'Muffin', quantity: 1, totalMinor: 325 },
    ]);
  });

  it('is deterministic for the same input', () => {
    const input = ocr(FIXTURES[0].lines);
    expect(parser.parse(input, US)).toEqual(parser.parse(input, US));
  });

  it('never returns a future date, even when it is the only date', () => {
    const draft = parser.parse(ocr(['Shop', 'Date 2030-01-01', 'Total 1.00']), US);
    expect(draft.date).toBeNull();
    expect(draft.confidence.date).toBeLessThan(0.5);
  });

  it('keeps the total and lowers its confidence when a bigger amount sits elsewhere', () => {
    const draft = parser.parse(ocr(['Shop', 'Sofa 500.00', 'Total 12.00']), US);
    expect(draft.totalMinor).toBe(1200);
    expect(draft.confidence.total).toBeLessThan(0.5);
  });

  it('returns a stub-engine result through the same parser', async () => {
    const engine = createStubOcrEngine(['STUB STORE', '03/12/2026', 'TOTAL 9.99']);
    expect(engine.id).toBe('stub');
    const result = await engine.recognize('file:///not-read.jpg');
    const draft = parser.parse(result, US);
    expect(draft.merchant).toBe('STUB STORE');
    expect(draft.totalMinor).toBe(999);
  });
});
