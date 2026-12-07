import { describe, it, expect } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Colour gate (ADR-019): no hex / rgb(a) colour literals in app/ or src/ui/ outside the theme tokens, so no screen can
 * silently stay light-only. Colours come from useTheme().
 */
const ROOT = path.resolve(__dirname, '..', '..', '..');
const SCAN = ['app', path.join('src', 'ui')];

/** Documented exceptions (paths relative to the repo root, forward slashes). */
const ALLOWED: Record<string, string> = {
  'src/ui/theme/tokens.ts': 'the one home of colour literals',
  'src/ui/components/iconData.generated.ts': 'generated icon data (colour placeholders only)',
  'src/ui/features/categories/categoryMeta.ts': 'user-selectable category colours: stored data, the same in both schemes (swatches get a themed ring)',
};

const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/;

function files(dir: string, out: string[]): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules' && e.name !== '.expo') files(full, out);
    } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(full);
  }
  return out;
}

describe('no colour literals outside the theme', () => {
  const all = SCAN.flatMap((d) => files(path.join(ROOT, d), []));

  it('finds the UI sources', () => {
    expect(all.length).toBeGreaterThan(30);
  });

  it('has no hex or rgb(a) literal in app/ or src/ui/ (except documented files)', () => {
    const offenders: string[] = [];
    for (const f of all) {
      const rel = path.relative(ROOT, f).split(path.sep).join('/');
      if (rel in ALLOWED) continue;
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (COLOR_LITERAL.test(line)) offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the exception list honest (every listed file exists)', () => {
    for (const rel of Object.keys(ALLOWED)) expect(fs.existsSync(path.join(ROOT, rel))).toBe(true);
  });
});
