import { validCount } from './live-market.ts';
import { isRisingCandidate, type RankingId } from './rankings.ts';
import type { Catalog, Package } from './types.ts';
import type { DownloadCounts } from '../world/ranking-downloads.ts';

export const RANKING_INTERVAL_MS = 6 * 60 * 60_000;
export const RANKING_RETRY_MS = 5 * 60_000;
export type RankingIssue = { catalog: Catalog; publishedAt: number; source: 'downloads' | 'registry' | 'catalog' };

function observed(counts: DownloadCounts | undefined, id: string) {
  return counts && Object.hasOwn(counts, id) && validCount(counts[id]) ? counts[id] : null;
}

function assemble(catalog: Catalog, board: RankingId, now: number,
  primary: DownloadCounts, alternative: DownloadCounts | undefined, preview: boolean, force = false) {
  const month = board === 'hot';
  const date = (time: number) => new Date(time).toISOString().slice(0, 10);
  const snapshot = catalog.source === 'snapshot' || catalog.source === 'official';
  const sameDay = catalog.generatedAt.slice(0, 10) === date(now);
  const rows = catalog.packages.filter(pkg => month || isRisingCandidate(pkg, catalog));
  const metric = (pkg: Package) => {
    const count = month ? pkg.score.downloads : pkg.score.weekly;
    return (snapshot || sameDay) && validCount(count) ? count : null;
  };
  // The official catalog has no UTC bounds. Never combine it with a point or rolling feed.
  const feeds = [
    { source: 'downloads' as const, get: (pkg: Package) => observed(primary, pkg.id) ?? (!snapshot && !force ? metric(pkg) : null) },
    ...(snapshot && !force ? [{ source: 'catalog' as const, get: metric }] : []),
    { source: 'registry' as const, get: (pkg: Package) => observed(alternative, pkg.id) },
  ];
  const best = feeds.map(feed => ({ ...feed, coverage: rows.filter(pkg => feed.get(pkg) !== null).length }))
    .sort((a, b) => b.coverage - a.coverage)[0];
  const window = best.source === 'downloads' ? {
    start: date(now - (month ? 30 : 7) * 86_400_000), end: date(now - 86_400_000),
  } : null;
  const packages = rows.map(pkg => ({
    ...pkg, ...(!preview ? { tools: null, events: null } : {}),
    score: { ...pkg.score, ...(month ? { downloads: best.get(pkg) } : { weekly: best.get(pkg) }), window },
  }));
  const issue: RankingIssue = { catalog: { ...catalog, packages }, source: best.source,
    publishedAt: best.source === 'catalog' ? Date.parse(catalog.generatedAt) : now };
  return { issue, complete: catalog.packages.length > 0 && best.coverage === rows.length };
}

export function prepareRankingPreview(catalog: Catalog, board: RankingId, now: number,
  primary: DownloadCounts = {}, alternative?: DownloadCounts): RankingIssue {
  return assemble(catalog, board, now, primary, alternative, true).issue;
}

export function prepareRankingIssue(catalog: Catalog, board: RankingId, now: number,
  primary: DownloadCounts, alternative?: DownloadCounts, force = false): RankingIssue | null {
  const { issue, complete } = assemble(catalog, board, now, primary, alternative, false, force);
  return complete ? issue : null;
}
