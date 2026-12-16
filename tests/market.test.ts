import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { checkSnapshotTime } from '../src/indexer/fetch.ts';
import { createMarketCache, MARKET, readOfficialCatalog } from '../src/compass/official.ts';
import { mergeLiveMarket } from '../src/compass/live-market.ts';
import { prepareRankingIssue, prepareRankingPreview } from '../src/compass/ranking-issue.ts';
import { createRankingDownloadCache } from '../src/world/ranking-downloads.ts';
import { buildRanking } from '../src/compass/rankings.ts';
import type { Catalog } from '../src/compass/types.ts';

const catalog: Catalog = JSON.parse(await readFile(new URL('../data/enhanced-catalog.json', import.meta.url), 'utf8'));
const get = (id: string) => catalog.packages.find(p => p.id === id)!;
const wx = get('cortico-world-wechat-claw');
const qq = get('cortico-world-qq');
const now = new Date('2026-12-12T23:00:00Z');
const at = now.getTime();
const signal = new AbortController().signal;
const source = {
  schema: 1, official: { githubOwners: ['org'], maintainers: ['team'] },
  blocked: { packages: { 'blocked-package': true }, publishers: { 'blocked-publisher': true } },
  newDays: 14, tags: { unsafe: { style: 'warning' } },
};
const listing = { kind: 'world', version: '5.2.1', description: 'example', links: {},
  created: '2026-01-05T12:00:00Z', published: '2026-12-10T12:00:00Z', downloads: { month: 140, week: 0 } };
const latest = { schema: 1, packages: {
  [wx.id]: { ...listing, version: wx.version, locales: { zh: { displayName: '微信测试' } } },
  [qq.id]: { ...listing, version: qq.version + '-fixture', declaredTags: ['unsafe'] },
  'blocked-package': listing, 'hidden': { ...listing, publisher: 'blocked-publisher' },
  'fresh-world': { ...listing, created: '2026-12-07T12:00:00Z', downloads: { month: 2, week: 1 } },
} };
const read: typeof fetch = async uri => Response.json(String(uri).endsWith('index.json') ? source : latest);

test('the official index applies exclusions, same-version evidence, true first releases and real zero counts', async () => {
  const merged = await readOfficialCatalog(catalog, signal, read, now);
  assert.equal(merged.source, 'official');
  assert.deepEqual(merged.packages.map(p => p.id), [wx.id, qq.id, 'fresh-world']);
  const [same, next] = merged.packages;
  assert.equal(same.name, '微信测试');
  assert.deepEqual(same.tools, wx.tools);
  assert.equal(next.tools, null);
  assert.equal(next.context.toolTokens, undefined);
  assert.equal(next.score.weekly, 0);
  assert.equal(next.score.window, null);
  assert.deepEqual(next.fresh, []);
  const rising = buildRanking(merged, 'rising', { platform: 'unknown', compatibleOnly: false });
  assert.deepEqual(rising.entries.map(row => row.id), ['fresh-world']);
  assert.equal(rising.window, null);
  await assert.rejects(() => readOfficialCatalog(catalog, signal, async () => Response.json({ schema: 1, packages: {} })));
});

test('catalog refresh coalesces, never sends a query, keeps the last good catalog but does not notify from a failed read', async () => {
  let time = at;
  let failed = false;
  const requests: [string, string | undefined][] = [];
  const life = new AbortController();
  const cache = createMarketCache(catalog, life.signal, async (uri, init) => {
    requests.push([String(uri), init?.credentials]);
    return failed ? new Response(null, { status: 503 }) : read(uri, init);
  }, () => time);
  assert.equal(cache.get(), catalog);
  const [a, b] = await Promise.all([cache.refresh(), cache.refresh()]);
  assert.equal(a, b);
  assert.equal(a.source, 'official');
  assert.equal(cache.get(), a);
  assert.deepEqual(requests, [[MARKET + '/index.json', 'omit'], [MARKET + '/catalog.json', 'omit']]);
  time += 5 * 3_600_000;
  assert.equal(await cache.refresh(), a);
  assert.equal(requests.length, 2);
  failed = true;
  assert.equal(await cache.forUpdates(), null);
  assert.equal(cache.get(), a);
  assert.equal(requests.length, 4);
  failed = false;
  time += 300_001;
  assert.notEqual(await cache.refresh(), a);
  life.abort();
  assert.equal(await cache.forUpdates(), null);
  assert.equal(requests.length, 6);
});

test('a forced refresh cannot relabel a cached count. Failed batches and mismatched windows stay missing', async () => {
  const load = createRankingDownloadCache();
  const valid = async () => Response.json({ downloads: 5, package: 'demo', start: '2026-12-05', end: '2026-12-11' });
  assert.deepEqual((await load(['demo'], 'week', now, valid)).counts, { demo: 5 });
  for (const point of [{ downloads: -1 }, { downloads: 0.5 }, { downloads: 9, package: 'other' },
    { downloads: 8, start: '2026-12-04', end: '2026-12-10' }]) {
    assert.deepEqual((await load(['demo'], 'week', now, async () => Response.json(point), true)).counts, {});
  }
  assert.deepEqual((await load(['demo'], 'week', now, async () => new Response(null, { status: 429 }), true)).counts, {});
  const complete = mergeLiveMarket([{ hits: [{ ...listing, name: 'demo', kind: 'world', installed: false, dependents: 0 }] }], null, now);
  assert.ok(prepareRankingIssue(complete, 'hot', at, {}));
  assert.equal(prepareRankingIssue(complete, 'hot', at, {}, undefined, true), null);
  assert.equal(prepareRankingIssue(complete, 'hot', at, {}, { demo: 155 }, true)?.source, 'registry');
  assert.equal(prepareRankingIssue(complete, 'hot', at, { demo: 1 }, undefined, true)?.catalog.packages[0].score.downloads, 1);
});

test('catalog, point and rolling counts are never combined into one apparently complete issue', () => {
  const rows = [{ ...wx, score: { ...wx.score, downloads: null } }, { ...qq, score: { ...qq.score, downloads: 0 } }];
  const sample = { ...catalog, packages: rows };
  const single = { [wx.id]: 4 };
  assert.equal(prepareRankingIssue(sample, 'hot', at, single, { [qq.id]: 3 }), null);
  assert.ok(prepareRankingPreview(sample, 'hot', at, single, { [qq.id]: 3 }).catalog.packages.some(p => p.score.downloads === null));
  const cached = prepareRankingIssue(catalog, 'hot', at, {})!;
  assert.equal(cached.publishedAt, Date.parse(catalog.generatedAt));
  assert.equal(cached.source, 'catalog');
});

test('the same build ships a versioned standalone app and the host bundle, with an editable selection', async () => {
  const file = (relative: string) => readFile(new URL('../' + relative, import.meta.url), 'utf8');
  const manifest = JSON.parse(await file('package.json'));
  for (const name of [manifest.cortico.webUiClient, manifest.cortico.webUiStyle,
    'dist/index.html', 'dist/client.js', 'dist/style.css', 'data/author-picks.json', 'src/indexer/sources.ts']) {
    assert.ok(manifest.files.includes(name));
    assert.ok((await file(name)).length > 0);
  }
  const html = await file('dist/index.html');
  for (const name of ['client.js', 'style.css']) assert.ok(html.includes(name + '?v=' + manifest.version));
  for (const name of ['enhanced-catalog.json', 'release-history.json', 'discussions.json']) {
    assert.ok(await file('dist/' + name) === await file('data/' + name));
  }
  const client = await file('dist/client.js');
  assert.match(client, /messageHandlers/);
  assert.match(client, /x-compass-session/);
  assert.ok(!/\bfrom\s*['"]cortico\//.test(client));
});

test('a stale index cache cannot overwrite a newer snapshot after a code update', async () => {
  const file = new URL('../data/enhanced-catalog.json', import.meta.url);
  const current = Date.parse(catalog.generatedAt);
  await assert.rejects(checkSnapshotTime(file, current - 1), /早于已有快照/);
  await assert.rejects(checkSnapshotTime(file, NaN), /无法确定/);
  await checkSnapshotTime(file, current);
  await checkSnapshotTime(file, current + 1);
  await checkSnapshotTime(new URL('./nonexistent-catalog.json', import.meta.url), current);
});
