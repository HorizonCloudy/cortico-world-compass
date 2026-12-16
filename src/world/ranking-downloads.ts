const DAY = 86_400_000;
const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9_.-]*\/)?[a-z0-9][a-z0-9_.-]*$/i;

export type DownloadWindow = 'week' | 'month';
export type DownloadCounts = Record<string, number>;
export type RankingDownloadResult = {
  counts: DownloadCounts;
  failures: number;
  rateLimited: boolean;
};

export function createRankingDownloadCache() {
  const cache = new Map<DownloadWindow, { day: string; counts: Map<string, number> }>();
  return async (names: readonly string[], window: DownloadWindow, now: Date, fetcher: typeof fetch = fetch, force = false) => {
    const day = now.toISOString().slice(0, 10);
    let entry = cache.get(window);
    if (entry?.day !== day) {
      entry = { day, counts: new Map() };
      cache.set(window, entry);
    }
    const unique = [...new Set(names)];
    const missing = force ? unique : unique.filter(name => !entry.counts.has(name));
    const fresh = await fetchRankingDownloads(missing, window, now, fetcher);
    // Concurrent refreshes may have added other results while this request was in flight.
    for (const [name, count] of Object.entries(fresh.counts)) entry.counts.set(name, count);
    if (force) return { ...fresh, counts: { ...fresh.counts } };
    return {
      ...fresh,
      counts: Object.fromEntries(names.flatMap(name => {
        const count = entry.counts.get(name);
        return count === undefined ? [] : [[name, count]];
      })),
    };
  };
}

export async function rankingDownloads(
  names: readonly string[],
  window: DownloadWindow,
  now: Date,
  fetcher: typeof fetch = fetch,
): Promise<DownloadCounts> {
  return (await fetchRankingDownloads(names, window, now, fetcher)).counts;
}

async function fetchRankingDownloads(
  names: readonly string[], window: DownloadWindow, now: Date, fetcher: typeof fetch,
): Promise<RankingDownloadResult> {
  const plain = names.filter(name => !name.startsWith('@'));
  const groups = [
    ...Array.from({ length: Math.ceil(plain.length / 40) }, (_, i) => plain.slice(i * 40, i * 40 + 40)),
    ...names.filter(name => name.startsWith('@')).map(name => [name]),
  ];
  const end = Math.floor(now.getTime() / DAY) * DAY - DAY;
  const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const range = `${date(end - (window === 'week' ? 6 : 29) * DAY)}:${date(end)}`;
  const result: DownloadCounts = Object.create(null);
  const deadline = AbortSignal.timeout(24_000);
  let failures = 0;
  let rateLimited = false;
  async function worker() {
    while (groups.length && !deadline.aborted && !rateLimited) {
      const group = groups.shift()!;
      let retry = group;
      for (let attempt = 0; attempt < 2 && retry.length && !deadline.aborted && !rateLimited; attempt++) {
        try {
          const response = await fetcher(`https://api.npmjs.org/downloads/point/${range}/${retry.join(',')}`, {
            signal: AbortSignal.any([deadline, AbortSignal.timeout(4_000)]),
          });
          if (!response.ok) {
            failures++;
            if (response.status === 429) rateLimited = true;
            if (response.status < 500) break;
            continue;
          }
          type Point = { downloads?: number; start?: string; end?: string; package?: string };
          const data = await response.json() as Record<string, Point | null> & Point;
          retry = retry.filter(name => {
            const point = retry.length === 1 ? data : data?.[name];
            if (!point || (point.package !== undefined && point.package !== name)
              || ((point.start || point.end) && point.start + ':' + point.end !== range)) return true;
            const count = point.downloads;
            if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return true;
            result[name] = count;
            return false;
          });
        } catch {
          failures++;
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, groups.length) }, worker));
  return { counts: result, failures, rateLimited };
}

export function validRankingNames(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 1000
    && value.every(name => typeof name === 'string' && name.length <= 214 && PACKAGE_NAME.test(name));
}
