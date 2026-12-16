import type { CompassContext } from './context.ts';
export {
  CATEGORY_META,
  CATEGORY_ORDER,
  type CategoryKey,
  type CategoryMeta,
  type CategoryTone,
  type CuratedSection,
} from './catalog-view.ts';

function parseRgbChannels(raw: string): [number, number, number] | null {
  const s = raw.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)/.exec(s);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.722 * lin(b);
}

/**
 * Matches Cortico primary button ink contrast across all host schemes
 * (Mint, Navigator, Crab-Daisy, Coopanion): white on warm/standard accents,
 * dark `--on-accent` only when `--accent` luminance exceeds 0.44.
 */
export function syncHostAccentContrast(doc: Document, target: HTMLElement): void {
  const win = doc.defaultView;
  if (!win) return;
  const accent = win.getComputedStyle(doc.documentElement).getPropertyValue('--accent');
  const rgb = parseRgbChannels(accent);
  target.style.setProperty(
    '--un-cmp-on-accent',
    rgb && relativeLuminance(rgb) > 0.44 ? 'var(--on-accent, #111820)' : '#ffffff',
  );
}

export function observeHostTheme(doc: Document, targets: () => readonly HTMLElement[], ctx: CompassContext): void {
  const apply = () => {
    for (const el of targets()) syncHostAccentContrast(doc, el);
  };
  apply();
  if (typeof MutationObserver === 'undefined') return;
  const observer = new MutationObserver(apply);
  observer.observe(doc.documentElement, {
    attributes: true,
    attributeFilter: ['data-color-mode', 'data-theme-scheme', 'style'],
  });
  ctx.own({ dispose: () => observer.disconnect() });
}
