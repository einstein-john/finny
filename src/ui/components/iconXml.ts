/** Pure builder (no React Native imports) turning Lineicons data into an SVG XML string. Unit-tested. */
export interface IconData {
  readonly svg: string;
  readonly viewBox: string;
  readonly hasFill: boolean;
  readonly hasStroke: boolean;
  readonly hasStrokeWidth: boolean;
  readonly defaultFill: string | null;
  readonly defaultStroke: string | null;
}

export const DEFAULT_STROKE_WIDTH = 1.5;

const escapeAttr = (v: string): string => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * Mirrors @lineiconshq/react-lineicons' substitution: replace {color}/{strokeWidth} placeholders, and when the
 * markup carries no fill/stroke/stroke-width of its own, set them on the <svg> root instead.
 */
export function buildIconXml(icon: IconData, color: string, strokeWidth: number = DEFAULT_STROKE_WIDTH): string {
  const c = escapeAttr(color);
  let inner = icon.svg.replace(/\/\/>/g, '/>'); // the package ships some tags as `//>`, which is invalid XML
  if (icon.hasFill) inner = inner.replace(/fill="{color}"/g, `fill="${c}"`);
  if (icon.hasStroke) inner = inner.replace(/stroke="{color}"/g, `stroke="${c}"`);
  if (strokeWidth && icon.hasStrokeWidth) inner = inner.replace(/stroke-width="{strokeWidth}"/g, `stroke-width="${strokeWidth}"`);

  let fill = icon.defaultFill || 'none';
  let stroke = icon.defaultStroke || 'none';
  let rootStrokeWidth: number | null = null;
  if (icon.hasFill && !inner.includes('fill=')) fill = c;
  else if (icon.hasStroke && !inner.includes('stroke=')) stroke = c;
  if (strokeWidth && icon.hasStrokeWidth && !inner.includes('stroke-width=')) rootStrokeWidth = strokeWidth;

  const sw = rootStrokeWidth !== null ? ` stroke-width="${rootStrokeWidth}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${icon.viewBox}" fill="${fill}" stroke="${stroke}"${sw}>${inner}</svg>`;
}
