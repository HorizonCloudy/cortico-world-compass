import { compatibility, receipt } from './search.ts';
import type { Catalog, Package, Platform } from './types.ts';

export type RankingId = 'hot' | 'rising';
export type RankingOptions = { platform: Platform; compatibleOnly: boolean };

export type RankedEntry = ReturnType<typeof receipt> & {
  rank: number;
  metricValue: number;
  freshNote?: string;
};

export type RankingBoard = {
  id: RankingId;
  window: { start: string; end: string } | null;
  officialNewDays: number;
  entries: RankedEntry[];
};

function latestWindow(items: Package[]): { start: string; end: string } | null {
  for (const item of items) {
    if (item.score.window) return item.score.window;
  }
  return null;
}

export function isRisingCandidate(item: Package, catalog: Pick<Catalog, 'generatedAt' | 'officialNewDays'>): boolean {
  const now = Date.parse(catalog.generatedAt);
  return item.fresh.some(({ date, reason }) => {
    if (/首个.*正式版/.test(reason)) return false;
    const age = now - Date.parse(date);
    return age >= 0 && age <= (catalog.officialNewDays ?? 14) * 86_400_000;
  });
}

export function buildRanking(catalog: Catalog, id: RankingId, options: RankingOptions, limit = 50): RankingBoard {
  const eligible = catalog.packages.filter(item =>
    !options.compatibleOnly || compatibility(item, options.platform).allowed,
  );
  const window = latestWindow(eligible) ?? latestWindow(catalog.packages);
  const officialNewDays = catalog.officialNewDays ?? 14;

  if (id === 'hot') {
    const sorted = eligible
      .filter(item => Number.isSafeInteger(item.score.downloads) && (item.score.downloads ?? 0) > 0)
      .sort((a, b) => (b.score.downloads ?? 0) - (a.score.downloads ?? 0) || a.id.localeCompare(b.id))
      .slice(0, limit);
    return {
      id,
      window,
      officialNewDays,
      entries: sorted.map((item, index) => {
        const published = item.metadata?.published ?? item.metadata?.created;
        return {
          ...receipt(item, options.platform),
          rank: index + 1,
          metricValue: item.score.downloads ?? 0,
          freshNote: published ? `${published.slice(5, 10)} 发布` : undefined,
        };
      }),
    };
  }

  const risingMetric = (item: Package) => item.score.weekly ?? 0;
  const sorted = eligible
    .filter(item => isRisingCandidate(item, catalog) && Number.isSafeInteger(risingMetric(item)) && risingMetric(item) > 0)
    .sort((a, b) => risingMetric(b) - risingMetric(a) || a.id.localeCompare(b.id))
    .slice(0, limit);

  return {
    id,
    window: window ? { start: new Date(Date.parse(window.end) - 6 * 86_400_000).toISOString().slice(0, 10), end: window.end } : null,
    officialNewDays,
    entries: sorted.map((item, index) => {
      const latestFresh = item.fresh
        .slice()
        .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))[0];
      const releaseDate = latestFresh?.date ?? item.metadata?.published ?? item.metadata?.created;
      return {
        ...receipt(item, options.platform),
        rank: index + 1,
        metricValue: risingMetric(item),
        freshNote: releaseDate ? `${releaseDate.slice(5, 10)} 发布` : undefined,
      };
    }),
  };
}

export function useRegistryRanking(
  candidates: readonly Package[],
  id: RankingId,
  registry: Readonly<Record<string, number>>,
): boolean {
  const observed = candidates.filter(pkg => (id === 'hot' ? pkg.score.downloads : pkg.score.weekly) !== null).length;
  return candidates.filter(pkg => Object.hasOwn(registry, pkg.id)).length > observed;
}


export function withRegistryCounts(candidates: readonly Package[], id: RankingId, registry: Readonly<Record<string, number>>): Package[] {
  return candidates.map(pkg => {
    const count = Object.hasOwn(registry, pkg.id) ? registry[pkg.id]! : null;
    return { ...pkg, score: {
      ...pkg.score,
      ...(id === 'hot' ? { downloads: count } : { weekly: count }),
      window: null,
    } };
  });
}

export function matchRankingCandidates(candidates: readonly Package[], query: string): Package[] {
  const normalize = (text: string) => text.normalize('NFKC').toLowerCase();
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  return candidates.filter(pkg => {
    const fields = [pkg.name, pkg.id, pkg.metadata?.author, ...(pkg.metadata?.maintainers ?? [])]
      .filter((field): field is string => Boolean(field)).map(normalize);
    return terms.every(term => fields.some(field => field.includes(term)));
  });
}
