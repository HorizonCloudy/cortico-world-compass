import published from '../../data/author-picks.json' with { type: 'json' };
import type { Package } from './types.ts';

export type PickEntry = { id: string; reason: string };
export const authorPicks: readonly PickEntry[] = published;
const eligible = (pkg: Package) => !pkg.signals.some(s => s.label === '已弃用' || s.label === '官方指定替代');

export function curated(packages: readonly Package[], list = authorPicks) {
  const byId = new Map(packages.filter(eligible).map(pkg => [pkg.id, pkg]));
  const seen = new Set<string>();
  return list.flatMap(({ id, reason }, index) => {
    const pkg = byId.get(id);
    if (!pkg || seen.has(id) || !reason?.trim()) return [];
    seen.add(id);
    return [{ pkg, reason: reason.trim(), rank: index + 1 }];
  });
}

export function footprint(pkg: Package) {
  const { toolTokens, envPromptTokens } = pkg.context;
  if (toolTokens == null || envPromptTokens == null || !Number.isSafeInteger(toolTokens)
    || !Number.isSafeInteger(envPromptTokens) || toolTokens < 0 || envPromptTokens < 0) return null;
  const total = toolTokens + envPromptTokens;
  return Number.isSafeInteger(total) ? total : null;
}

export function lightest(packages: readonly Package[]) {
  return packages.flatMap(pkg => {
    const tokens = footprint(pkg);
    return eligible(pkg) && pkg.kind === 'world' && !pkg.tags.includes('high-cost')
      && tokens !== null && tokens > 0 && (pkg.context.tools ?? 0) > 0 ? [{ pkg, tokens }] : [];
  }).sort((a, b) => a.tokens - b.tokens || a.pkg.id.localeCompare(b.pkg.id))
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}
