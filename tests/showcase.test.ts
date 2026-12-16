import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { approvedMedia, exhibits, FEED_URL, fetchShowcase, MAX_FEED_BYTES, officialImages,
  readShowcase, readSubmission, requireListing, videoUrl } from '../src/compass/showcase.ts';
import { buildRanking } from '../src/compass/rankings.ts';
import { mergeLiveMarket, type MarketResponse } from '../src/compass/live-market.ts';
import { retired, searchCatalog } from '../src/compass/search.ts';
import type { Catalog } from '../src/compass/types.ts';
const catalog: Catalog = JSON.parse(await readFile(new URL('../data/enhanced-catalog.json', import.meta.url), 'utf8'));
const pkg = catalog.packages.find(p => !retired(p) && officialImages(p).length > 0)!;
const other = catalog.packages.find(p => !retired(p) && !p.metadata?.screenshots?.length)!;
const repo = 'https://raw.githubusercontent.com/demo/project/' + 'e'.repeat(40) + '/docs/';
const story = { id: pkg.id, headline: '一个测试标题', summary: '投稿审核测试', images: [repo + 'preview.jpg'], video: repo + 'demo.webm' };
const blank = { schema: 1 as const, entries: [], hidden: [] };

test('official media belongs to the same listing and only active, visible packages are shown', () => {
  const original = officialImages(pkg)[0];
  assert.ok(original);
  const tampered = [original, original, original + '?q=test', original.replace(pkg.id, other.id),
    original.replace('screenshot-', '../screenshot-'), original.replace('raw.githubusercontent.com', 'example.com')];
  const item = { ...pkg, metadata: { screenshots: tampered } };
  assert.deepEqual(officialImages(item), [original]);
  assert.deepEqual(exhibits([item,other], blank).map(e => e.pkg.id), [pkg.id]);
  assert.deepEqual(exhibits([item], { ...blank, hidden: [pkg.id] }), []);
  const gone = { ...item, signals: [{label: '官方指定替代', penalty: 0, evidence: 'test'}] };
  assert.deepEqual(exhibits([gone], { ...blank, entries: [story] }), []);
  assert.throws(() => requireListing(story, [gone]));
  assert.throws(() => requireListing(story, []));
  assert.throws(() => requireListing({ ...story, id: other.id, video: undefined, images: [] }, [other]));
});

test('reviewed media augments a listing once, without affecting search or charts', () => {
  const query = () => searchCatalog(catalog, pkg.id, {platform: 'unknown', compatibleOnly: false}).map(p => p.id);
  const ranking = () => buildRanking(catalog, 'hot', {platform: 'unknown',compatibleOnly:false}).entries.map(p => p.id);
  const baseline = { order: ranking(), search: query(), photos: [...officialImages(pkg)] };
  const videoOnly = { ...story, id: other.id, images: [] };
  const feed = readShowcase({ ...blank, entries: [story,videoOnly] });
  const result = exhibits([pkg,other], feed);
  assert.equal(result.length, 2);
  assert.equal(result[0].summary, story.summary);
  assert.deepEqual(result[0].images, [...story.images, ...baseline.photos]);
  assert.equal(result[1].submission?.video, videoOnly.video);
  assert.equal(result[1].images.length, 0);
  assert.deepEqual({ order: ranking(), search: query(), photos: officialImages(pkg) }, baseline);
  assert.equal(exhibits([pkg],blank)[0].submission,undefined);
});

test('submissions accept pinned media and canonical video links only, not active content or impersonation fields', () => {
  assert.equal(approvedMedia(repo + '中文.jpg','image'),repo+'中文.jpg');
  assert.equal(approvedMedia(repo.replace('raw.githubusercontent.com/demo/project/', 'github.com/demo/project/blob/') + 'a.png','image'), repo+'a.png');
  assert.equal(videoUrl('https://www.bilibili.com/video/BV1234567890/?share=none'), 'https://www.bilibili.com/video/BV1234567890/');
  assert.equal(videoUrl('https://youtu.be/2pZcwsVfcxE?ref=app'), 'https://www.youtube.com/watch?v=2pZcwsVfcxE');
  for (const bad of ['http://example.org/a.jpg', 'data:text/html,abc', 'javascript:alert(1)', 'file:///tmp/demo',
    'https://www.youtube.com@evil.test/watch?v=2pZcwsVfcxE', 'https://www.bilibili.com.evil.test/video/BV1234567890',
    repo+'a.svg',repo+'a.jpg?id=1',repo+'../x.png',repo.replace('e'.repeat(40), 'main')+'dynamic.mp4',repo+'a.html']) {
    assert.equal(videoUrl(bad),null,bad);
    assert.equal(approvedMedia(bad, 'image'),null,bad);
  }
  for (const patch of [{ author: 'someone' }, { rank: 1 }, { hidden: [] }, { html: 'fake' }, { summary: '<img>' },
    { headline: 'x'.repeat(37) }, { headline: '  ' }, { summary: 'text\u202e' }, { images: [...story.images,...story.images] },
    { images: Array(6).fill(repo+'a.jpg') }, { video: 'https://youtube.com.invalid/' }, { id: '../pkg' }]) {
    assert.throws(() => readSubmission({ ...story, ...patch }));
  }
  assert.throws(() => readShowcase({ ...blank, entries: [story,story] }));
  assert.throws(() => readShowcase({ ...blank, entries: [story], hidden: [pkg.id] }));
  assert.throws(() => readShowcase({ ...blank, schema: 2 }));
});

test('only same-version enrichment restores omitted screenshots, while an explicit empty list retracts them', () => {
  const hit = {name: pkg.id, kind: pkg.kind, displayName: pkg.name, description: '', version: pkg.version, tags: [], links: {}};
  function images(extra: object) {
    const response = { hits: [{...hit, ...extra}] } as unknown as MarketResponse;
    return officialImages(mergeLiveMarket([response],catalog,new Date()).packages[0]);
  }
  assert.deepEqual(images({}),officialImages(pkg));
  assert.deepEqual(images({screenshots: []}),[]);
  assert.deepEqual(images({version:'999.9.9'}),[]);
});

test('the public feed request is fixed, anonymous, bounded, and validated before display',async () => {
  const signal = new AbortController().signal;
  const fetcher: typeof fetch = async (url,opts) => {
    assert.equal(url, FEED_URL);
    assert.equal(opts?.credentials,'omit');
    assert.equal(opts?.referrerPolicy,'no-referrer');
    assert.equal(opts?.redirect,'error');
    assert.equal(opts?.body,undefined);
    return new Response(JSON.stringify({ ...blank, entries: [story] }));
  };
  assert.deepEqual((await fetchShowcase(signal, fetcher)).entries, [story]);
  for (const bad of [new Response('[]'),new Response('{'),new Response('bad',{status:503}),
    new Response(' '.repeat(MAX_FEED_BYTES+1)+JSON.stringify(blank)),new Response('{}',{headers:{'content-length':String(MAX_FEED_BYTES+1)}})]) {
    await assert.rejects(fetchShowcase(signal,async () => bad));
  }
});
