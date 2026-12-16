import { mergeLiveMarket, npmArchiveFor, type MarketResponse } from './live-market.ts';
import type { Catalog } from './types.ts';
import type { Index, OfficialCatalog } from '../indexer/sources.ts';

export const MARKET = 'https://raw.githubusercontent.com/Pal-AI-Lab/cortico-extensions/main';

// Fetch two public files, never the operator's query, library, credentials, or installed package list.
export async function readOfficialCatalog(base: Catalog, signal: AbortSignal, fetcher = fetch, now = new Date()) {
  const read = async <T>(file: string) => {
    const init = { signal, credentials: 'omit', cache: 'no-store' } as const;
    const response = await fetcher(MARKET + '/' + file, init);
    if (!response.ok) throw new Error('market HTTP ' + response.status);
    return await response.json() as T;
  };
  const [index, catalog] = await Promise.all([read<Index>('index.json'), read<OfficialCatalog>('catalog.json')]);
  if (index?.schema !== 1 || catalog?.schema !== 1 || !index.tags || !index.official || !catalog.packages) {
    throw new Error('不支持的市场目录');
  }
  const hits: MarketResponse['hits'] = [];
  const entries = Object.entries(catalog.packages);
  for (const [name, item] of entries) {
    if (Object.hasOwn(index.blocked?.packages ?? {}, name)) continue;
    const publishers = item.publisher ? [item.publisher] : item.maintainers ?? [];
    if (publishers.some(author => Object.hasOwn(index.blocked?.publishers ?? {}, author))) continue;
    const kind = item.kind;
    if (kind !== 'world' && kind !== 'provider' && kind !== 'bot') continue;
    if (!npmArchiveFor(name, item.version) || name.length > 214 || item.version.length > 128) throw new Error('无效的市场条目');
    const zh = item.locales?.zh;
    const override = index.overrides?.[name];
    const tags = [...new Set([
      ...(item.declaredTags ?? []).filter(t => index.tags[t] && index.tags[t].style !== 'official'),
      ...(item.keywords ?? []).filter(t => index.tags[t] && !index.tags[t].style),
      ...(catalog.sticky?.[name] ?? []).filter(t => index.tags[t]?.style === 'warning'),
      ...(override?.addTags ?? []).filter(t => index.tags[t]),
    ])].filter(t => !override?.removeTags?.includes(t));
    const repository = item.links?.repository?.replace(/^git\+/, '').toLowerCase();
    hits.push({
      name, kind, tags, version: item.version, displayName: zh?.displayName ?? item.displayName,
      description: zh?.description ?? item.description ?? item.locales?.en?.description ?? '',
      os: item.os, author: item.author, maintainers: item.maintainers, publisher: item.publisher,
      keywords: item.keywords, created: item.created, date: item.published, summary: item.summary,
      official: !!item.maintainers?.some(m => index.official.maintainers.includes(m))
        && index.official.githubOwners.some(o => repository?.startsWith('https://github.com/' + o.toLowerCase() + '/')),
      certified: index.certified?.includes(name), supersededBy: override?.supersededBy,
      links: item.links ?? {}, license: item.license, installed: false, dependents: 0, downloads: item.downloads ?? {},
      icon: item.icon && MARKET + '/' + item.icon, screenshots: item.screenshots?.map(path => MARKET + '/' + path),
      rating: item.discussion && { ...item.discussion, discussion: item.discussion.url }, changelog: item.changelog,
    });
  }
  if (!hits.length) throw new Error('市场目录为空');
  const result = mergeLiveMarket([{ hits, index: { tags: {}, newDays: index.newDays } }], base, now);
  result.source = 'official';
  result.universe = entries.length;
  for (const pkg of result.packages) {
    pkg.score.window = null;
    const listing = catalog.packages[pkg.id];
    if (listing.deprecated && !pkg.signals.some(s => s.label === '已弃用')) {
      pkg.signals.push({ label: '已弃用', evidence: String(listing.deprecated), penalty: 0 });
    }
    const note = index.overrides?.[pkg.id]?.note;
    if (note && !pkg.signals.some(s => s.label === '市场备注')) {
      pkg.signals.push({ label: '市场备注', evidence: typeof note === 'string' ? note : note.zh ?? note.en ?? '', penalty: 0 });
    }
  }
  return result;
}

// Stale-while-revalidate keeps tool latency independent of upstream availability.
// Concurrent lookups and the update watcher share one fetch. Retry failures after five minutes.
export function createMarketCache(base: Catalog, signal: AbortSignal, fetcher = fetch, clock = Date.now) {
  let current = base;
  let next = 0;
  let lastReadOk = false;
  let pending: Promise<Catalog> | undefined;
  function refresh(force = false): Promise<Catalog> {
    if (pending) return pending;
    if (signal.aborted || (!force && clock() < next)) return Promise.resolve(current);
    pending = readOfficialCatalog(base, AbortSignal.any([signal, AbortSignal.timeout(10_000)]), fetcher, new Date(clock()))
      .then(catalog => {
        lastReadOk = !signal.aborted;
        if (lastReadOk) current = catalog;
        next = clock() + 6 * 3_600_000;
        return current;
      }, () => {
        lastReadOk = false;
        next = clock() + 300_000;
        return current;
      }).finally(() => { pending = undefined; });
    return pending;
  }
  return {
    refresh,
    get() { void refresh(); return current; },
    async forUpdates() {
      const catalog = await refresh(true);
      return !signal.aborted && lastReadOk ? catalog : null;
    },
  };
}
