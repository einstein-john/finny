import { describe, it, expect } from '@jest/globals';
import { ICON_DATA } from './iconData.generated';
import { resolveIconData } from './iconLookup';
import { buildIconXml } from './iconXml';

const names = Object.keys(ICON_DATA);

describe('icons', () => {
  it('has generated data for the original icon names', () => {
    for (const n of ['back', 'chevron', 'plus', 'check', 'close', 'down', 'lock', 'fingerprint', 'info', 'backspace', 'food', 'bus', 'home2', 'bolt', 'ticket', 'tag', 'bank', 'card', 'cash', 'savings', 'other', 'trash', 'file']) {
      expect(names).toContain(n);
    }
  });

  it('substitutes placeholders for every icon', () => {
    for (const n of names) {
      const xml = buildIconXml(resolveIconData(n), '#123456', 2);
      expect(xml).not.toContain('{color}');
      expect(xml).not.toContain('{strokeWidth}');
      expect(xml).not.toContain('//>');
      expect(xml.startsWith('<svg ')).toBe(true);
      expect(xml).toContain('#123456');
    }
  });

  it('applies strokeWidth where the markup uses it', () => {
    const data = { svg: '<path d="M0 0" stroke="{color}" stroke-width="{strokeWidth}"/>', viewBox: '0 0 24 24', hasFill: false, hasStroke: true, hasStrokeWidth: true, defaultFill: 'none', defaultStroke: null };
    const xml = buildIconXml(data, '#abc', 3);
    expect(xml).toContain('stroke="#abc"');
    expect(xml).toContain('stroke-width="3"');
    expect(xml).not.toContain('{');
  });

  it('puts fill on the root when the markup has none', () => {
    const data = { svg: '<path d="M0 0"/>', viewBox: '0 0 24 24', hasFill: true, hasStroke: false, hasStrokeWidth: false, defaultFill: 'none', defaultStroke: null };
    expect(buildIconXml(data, '#abc')).toContain('fill="#abc"');
  });

  it('falls back to other for unknown names', () => {
    expect(resolveIconData('does-not-exist')).toBe(ICON_DATA.other);
  });
});
