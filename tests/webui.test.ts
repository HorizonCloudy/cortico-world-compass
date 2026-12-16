import { mergeLiveMarket } from '../src/compass/live-market.ts';
import { catalogPurposeGroups, sharedPurpose } from '../src/compass/purposes.ts';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { qqPurposeGroups } from '../src/compass/evidence.ts';
import { searchCatalogGroups, searchCatalogMatches } from '../src/compass/search.ts';
import type { Catalog } from '../src/compass/types.ts';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  classifyPackage,
  extractOfficialTags,
  resolveOsCompat,
} from '../src/webui/catalog-view.ts';
import world from '../src/world/index.ts';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')) as {
  name: string;
  files: string[];
  cortico: {
    webUiClient?: string;
    webUiStyle?: string;
    locales?: Record<string, unknown>;
  };
};
const catalog = JSON.parse(readFileSync(new URL('data/enhanced-catalog.json', root), 'utf8')) as Catalog;

test('world webUi declares localized panel metadata, badges, coexistence identity, and read-only getMethods', async () => {
  assert.equal(pkg.name, 'cortico-world-compass');
  assert.equal(world.id, 'compass');

  const instance = world.create({} as Parameters<typeof world.create>[0]);
  assert.equal(instance.id, 'compass');
  assert.deepEqual(
    instance.tools().map((t) => t.name),
    ['compass_recommend', 'compass_compare', 'compass_check_idea', 'compass_open_overlay'],
  );

  await instance.start({ store: { latestCursor: () => 0 } } as Parameters<typeof instance.start>[0]);

  const zhUi = instance.webUi?.('zh');
  assert.ok(zhUi);
  assert.equal(zhUi.panels?.[0]?.id, 'compass');
  assert.equal(zhUi.panels?.[0]?.title, '扩展指南针');
  assert.ok(zhUi.panels?.[0]?.description);
  assert.deepEqual(zhUi.panels?.[0]?.getMethods, ['platform', 'snapshot', 'notify-updates']);
  assert.deepEqual(zhUi.badges?.map(badge => badge.label), ['宿主']);

  const enUi = instance.webUi?.('en');
  assert.ok(enUi);
  assert.equal(enUi.panels?.[0]?.title, 'Extension Compass');
  assert.ok(enUi.panels?.[0]?.description);

  await instance.stop();
});

test('official OS semantics treat undeclared os as cross-platform without warning', () => {
  for (const platform of ['win32', 'darwin', 'linux'] as const) {
    const res = resolveOsCompat({ os: [], implicitWinOnly: false }, platform);
    assert.equal(res.allowed, true);
    assert.equal(res.restricted, false);
    assert.equal(res.included, null);
  }
  const winOnly = resolveOsCompat({ os: ['win32'], implicitWinOnly: false }, 'darwin');
  assert.equal(winOnly.allowed, false);
  assert.equal(winOnly.restricted, true);
  assert.deepEqual(winOnly.included, ['win32']);

  const noMac = resolveOsCompat({ os: ['!darwin'], implicitWinOnly: false }, 'win32');
  assert.equal(noMac.allowed, true);
  assert.equal(noMac.restricted, true);
  assert.deepEqual(noMac.excluded, ['darwin']);
});

test('official-tags-first classification fixes regex misclassifications and exposes official tags', () => {
  const byId = new Map(catalog.packages.map((p) => [p.id, p]));
  const expected: Record<string, string> = {
    'coopani-world-journey': 'daily',
    'coopani-world-life': 'daily',
    'cortico-world-aigc': 'creative',
    'cortico-world-ets2-dafeiyu': 'game',
    '@lily-cooperative/custom-farm': 'game',
    'cortico-world-bloom-kpect': 'game',
    '@wocwang/cortico-world-gpt-sovits-for-coopanion': 'media',
    'cortico-world-deepseek-usage': 'infra',
    'cortico-world-qq2': 'chat',
  };
  for (const [id, want] of Object.entries(expected)) {
    const item = byId.get(id);
    assert.ok(item, `Missing fixture package ${id}`);
    assert.equal(classifyPackage(item), want, `${id} misclassified`);
  }

  const qq2Tags = extractOfficialTags(byId.get('cortico-world-qq2')!).map((t) => t.id);
  assert.ok(qq2Tags.includes('external-setup'));
  assert.ok(qq2Tags.includes('unofficial-api'));
  assert.deepEqual(extractOfficialTags({ tags: ['local', 'external-setup', 'unsafe', 'unofficial-api'] })
    .filter(tag => tag.onCard).slice(0, 2).map(tag => tag.id), ['unsafe', 'unofficial-api']);

});

test('all category pills have unique non-colliding tones', () => {
  const tones = CATEGORY_ORDER.map((key) => CATEGORY_META[key].tone);
  assert.equal(new Set(tones).size, CATEGORY_ORDER.length, `Duplicate category tones found: ${tones.join(', ')}`);
});

test('host-first WebUI bundle uses content hashes, zero Shadow DOM, zero innerHTML, and zero runtime cortico imports', () => {
  const clientRel = pkg.cortico.webUiClient ?? '';
  const styleRel = pkg.cortico.webUiStyle ?? '';
  assert.match(clientRel, /^dist\/webui-[a-f0-9]{12}\.js$/);
  assert.match(styleRel, /^dist\/webui-[a-f0-9]{12}\.css$/);

  const jsPath = new URL(clientRel, root);
  const cssPath = new URL(styleRel, root);
  assert.equal(existsSync(jsPath), true, `Missing built JS: ${clientRel}`);
  assert.equal(existsSync(cssPath), true, `Missing built CSS: ${styleRel}`);

  const js = readFileSync(jsPath, 'utf8');
  const css = readFileSync(cssPath, 'utf8');

  assert.equal(/\bfrom\s*['"]cortico\//.test(js), false, 'Bundle must not import cortico/* at runtime');
  assert.equal(/\battachShadow\b/.test(js), false, 'Host-first panel must not wrap in Shadow DOM');
  assert.equal(/\.innerHTML\s*=/.test(js), false, 'Panel must not assign innerHTML');
  assert.equal(/\bdocument\.body\b/.test(js), false, 'Panel must not touch document.body');
  assert.ok(css.includes('.un-cmp-deck'), 'CSS must include bespoke Compass Deck shell');
  assert.ok(css.includes('.un-cmp-compare-tray'), 'CSS must include Compare Tray styles');
  assert.ok(css.includes('var(--sheet'), 'CSS must inherit host theme CSS variables');
});

test('bundled Phosphor SVG icons ship with MIT LICENSE.txt covered by package files', () => {
  assert.equal(existsSync(new URL('assets/icons/phosphor/LICENSE.txt', root)), true);
  assert.equal(existsSync(new URL('ASSETS_LICENSE.md', root)), true);
  assert.ok(pkg.files.includes('assets/icons/phosphor'));
  assert.ok(pkg.files.includes('ASSETS_LICENSE.md'));
});

test('search prioritizes exact packages and recognizes a conversational game query', () => {
  const options = { platform: 'darwin', compatibleOnly: false } as const;
  const exact = searchCatalogMatches(catalog, 'cortico-world-gamebook', options);
  assert.equal(exact[0]?.item.id, 'cortico-world-gamebook');
  assert.ok(exact.length < 10);
  const games = searchCatalogMatches(catalog, '我想找个能陪我打游戏的', options);
  assert.ok(games.slice(0, 5).some(hit => hit.item.id === 'cortico-world-gamebook'));
});

test('combined QQ and transcription searches prioritize both declarations and retain partial matches', () => {
  const options = { platform: 'darwin', compatibleOnly: false } as const;
  for (const query of ['QQ 语音 转文字', 'QQ群里别人发的语音能不能变成文字']) {
    const hits = searchCatalogMatches(catalog, query, options);
    assert.deepEqual(hits[0]?.evidence.map(feature => feature.label), ['QQ 群聊接入', '语音转写']);
    const voiceOnly = hits.find(hit => hit.item.id === 'cortico-world-local-voice-studio');
    assert.deepEqual(voiceOnly?.missing, ['QQ 群聊接入']);
  }
});

test('explicit system filtering also applies to an exact package match', () => {
  const item = catalog.packages.find(item => item.id === 'cortico-world-gamebook')!;
  const restricted = { ...catalog, packages: [{ ...item, os: ['win32'] }] };
  assert.deepEqual(searchCatalogMatches(restricted, item.id, { platform: 'darwin', compatibleOnly: true }), []);
});

test('ordinary tarot terms and daily draw phrasing find Daily Tarot', () => {
  const options = { platform: 'darwin', compatibleOnly: false } as const;
  for (const query of ['塔罗牌', '塔罗', 'Tarot', '每天抽一张牌', '我想找个可以抽塔罗牌的扩展']) {
    assert.equal(searchCatalogMatches(catalog, query, options)[0]?.item.id, 'cortico-world-daily-tarot', query);
  }
});

test('voice-message subtitle phrasing finds transcription evidence', () => {
  const options = { platform: 'darwin', compatibleOnly: false } as const;
  const hits = searchCatalogMatches(catalog, '群里的语音条能出字幕吗', options);
  assert.equal(hits[0]?.evidence[0]?.label, '语音转写');
});

test('repeated queries are stable and blank or punctuation-only input has no hits', () => {
  const options = { platform: 'darwin', compatibleOnly: false } as const;
  const run = (query: string) => searchCatalogMatches(catalog, query, options).map(hit => hit.item.id);
  const original = run('塔罗牌');
  assert.ok(original.length > 0);
  assert.notDeepEqual(run('  CORTICO-WORLD-GAMEBOOK  '), original);
  assert.deepEqual(run('塔罗牌'), original);
  for (const query of ['', '   ', '！！！', '；；；']) assert.deepEqual(run(query), []);
});

test('every catalog package has an exact lookup ahead of scoped name collisions', () => {
  const options = { platform: 'darwin', compatibleOnly: false } as const;
  for (const item of catalog.packages) {
    assert.equal(searchCatalogMatches(catalog, item.id, options)[0]?.item.id, item.id);
  }
});

test('natural-language queries retrieve relevant packages across the catalog categories', () => {
  const options = { platform: 'darwin', compatibleOnly: false } as const;
  const scenarios = [
    // The Windows notifier has no outbound tool. The ClawBot declaration includes wechat_send.
    ['发消息到微信', 'cortico-world-wechat-claw'],
    ['找个可以陪我看B站视频的', 'cortico-world-bili-video-pro'],
    ['把文字读出来', 'cortico-world-doubao-tts'],
    ['看看今天天气怎么样', 'coopani-world-weather'],
    ['今天抽一张牌', 'cortico-world-daily-tarot'],
    ['想跑个团', 'cortico-world-qiqi-mini-games'],
    ['陪我玩 Minecraft', 'cortico-world-minecraft'],
    ['给我画张图', 'cortico-world-draw-alont1'],
    ['网页搜索 浏览器', 'cortico-world-browser'],
    ['帮我查本地文件', 'cortico-world-office'],
    ['模型接入', 'cortico-provider-deepseek'],
    ['压缩上下文', 'cortico-world-slim'],
  ];
  for (const [query, id] of scenarios) {
    const hits = searchCatalogMatches(catalog, query!, options);
    assert.ok(hits.length <= 12, query);
    assert.ok(hits.slice(0, 5).some(hit => hit.item.id === id), query);
  }
});

test('unverified games only get a short, clearly identified related list', () => {
  const options = { platform: 'darwin', compatibleOnly: false } as const;
  const hits = searchCatalogMatches(catalog, '陪我玩原神', options);
  assert.equal(hits.length, 3);
  assert.ok(hits.every(hit => hit.fallbackGame === '原神' && hit.item.section === 'game'));
});

test('web search results prioritize both site capabilities and exclude video-only matches', () => {
  const options = { platform: 'darwin', compatibleOnly: false } as const;
  const hits = searchCatalogMatches(catalog, '网页搜索 浏览器', options);
  assert.ok(hits.length <= 12);
  assert.equal(hits[0]?.item.id, 'cortico-world-browser');
  assert.equal(hits[0]?.evidence.length, 2);
  assert.ok(hits.every(hit => !hit.item.id.includes('bili-video')));
});

test('explicit groups use the same ranking and result limits as independent searches', () => {
  const options = { platform: 'darwin', compatibleOnly: false } as const;
  const qq = 'QQ群里的语音变成文字';
  const reminder = '找个日程提醒';
  for (const separator of ['；', '还想', '\n']) {
    const groups = searchCatalogGroups(catalog, qq + separator + reminder, options);
    assert.deepEqual(groups.map(group => group.query), [qq, reminder]);
    assert.deepEqual(groups[0]?.hits, searchCatalogMatches(catalog, qq, options));
    assert.equal(groups[0]?.hits[0]?.evidence.length, 2);
    assert.equal(groups[1]?.hits[0]?.evidence[0]?.label, '日程提醒');
  }
});

test('specific QQ searches require the requested function instead of generic group access', () => {
  const options = { platform: 'darwin', compatibleOnly: true } as const;
  for (const [query, expected, label] of [
    ['QQ 群消息整理', 'cortico-world-qq-digest', 'QQ 群消息整理'],
    ['QQ 聊天历史', 'cortico-world-qq-final', 'QQ 聊天历史'],
    ['QQ 合并转发', 'cortico-world-forward-reader', 'QQ 合并转发'],
  ] as const) {
    const hits = searchCatalogMatches(catalog, query, options);
    assert.ok(hits.some(hit => hit.item.id === expected), query);
    assert.ok(hits.every(hit => hit.evidence.some(feature => feature.label === label)), query);
  }
});

test('QQ purpose groups separate integrations, specialist tools and undeclared uses', () => {
  const groups = new Map(qqPurposeGroups(catalog.packages).map(group => [group.id, group.packages.map(pkg => pkg.id)]));
  assert.ok(groups.get('bridge')?.includes('cortico-world-private-companion'));
  assert.ok(groups.get('bridge')?.includes('cortico-world-qq'));
  assert.ok(groups.get('voice')?.includes('cortico-world-qq-audio-input'));
  assert.ok(groups.get('messages')?.includes('cortico-world-qq-digest'));
  assert.ok(groups.get('extras')?.includes('cortico-world-sticker-album'));
  for (const id of ['coopani-world-music', 'cortico-world-mail', '@wocwang/cortico-world-gpt-sovits-for-coopanion']) {
    assert.ok(!groups.get('bridge')?.includes(id), id);
  }
  const assigned = [...groups.values()].flat();
  assert.ok(!assigned.includes('coopani-world-music'));
  assert.equal(assigned.length, new Set(assigned).size);
});

test('broad category searches group each catalog result once across eleven topics', () => {
  for (const query of ['语音', '视频', '音乐', '网页', '创作', '聊天', '游戏', '视听', '陪伴', '效率', '系统']) {
    const groups = catalogPurposeGroups(catalog.packages, query);
    assert.ok(groups && groups.length >= 2, query);
    const ids = groups.flatMap(group => group.packages.map(pkg => pkg.id));
    assert.equal(ids.length, new Set(ids).size, query);
  }
  assert.equal(catalogPurposeGroups(catalog.packages, 'QQ群语音转文字'), null);
  assert.equal(catalogPurposeGroups(catalog.packages, '陪我玩 Minecraft'), null);
});

test('same-purpose comparisons get relevant rows while unrelated candidates only have the overview', () => {
  const get = (id: string) => catalog.packages.find(pkg => pkg.id === id)!;
  assert.deepEqual(sharedPurpose([get('cortico-world-doubao-tts'), get('cortico-world-stt')])?.rows, ['语音转写', '语音合成']);
  assert.deepEqual(sharedPurpose([get('cortico-world-browser'), get('cortico-world-websearch')])?.rows, ['网页搜索', '浏览网页']);
  assert.equal(sharedPurpose([get('cortico-world-minecraft'), get('cortico-world-daily-tarot')]), null);
});

test('the live market defines membership, versions and download counts', () => {
  const old = catalog.packages.find(pkg => pkg.id === 'cortico-world-gamebook')!;
  const hit = { name: old.id, version: old.version, description: 'current description', kind: 'world', date: '2026-12-06T12:00:00Z',
    downloads: { month: 21, week: 9 }, installed: false, dependents: 0, links: {}, isNew: true } as const;
  const now = new Date('2026-12-07T08:00:00Z');
  const live = mergeLiveMarket([{ hits: [hit, { ...hit, name: 'cortico-world-new', version: '1.0.0', downloads: {} }] }], catalog, now);
  assert.equal(live.generatedAt, now.toISOString());
  assert.deepEqual(live.packages.map(pkg => pkg.id), [old.id, 'cortico-world-new']);
  assert.equal(live.packages[0]?.score.downloads, 21);
  assert.equal(live.packages[0]?.score.weekly, 9);
  assert.deepEqual(live.packages[0]?.tools, old.tools);
  assert.equal(live.packages[1]?.score.downloads, null);
  const updated = mergeLiveMarket([{ hits: [{ ...hit, version: '99.0.0' }] }], catalog, now);
  assert.equal(updated.packages[0]?.version, '99.0.0');
  assert.equal(updated.packages[0]?.tools, null);
});

test('idea results preserve all candidates, with a separate limit for tool output', async () => {
  const { checkIdea } = await import('../src/compass/search.ts');
  const broad = checkIdea(catalog, 'QQ', 'darwin');
  assert.equal(broad.overview, true);
  assert.ok(broad.matched > 6);
  assert.equal(broad.candidates.length, broad.matched);
  assert.equal(checkIdea(catalog, 'QQ', 'darwin', 6).candidates.length, 6);
  const specific = checkIdea(catalog, 'QQ 群消息整理成待办并导出到飞书', 'darwin');
  assert.ok(specific.requirements.includes('导出到飞书'));
  const digest = specific.candidates.find(candidate => candidate.id === 'cortico-world-qq-digest');
  assert.ok(digest?.covered.some(entry => entry.label === '待办记录'));
  assert.ok(digest?.missing.includes('导出到飞书'));
});

test('memory warning is based on declared identity rather than incidental mentions', async () => {
  const { isMemoryExtension } = await import('../src/compass/memory.ts');
  assert.ok(isMemoryExtension({ id: 'memory-core', name: 'Core', group: null, tags: [], tools: null }));
  assert.ok(!isMemoryExtension({ id: 'daily-chat', name: 'Daily Chat', group: null, tags: ['memory'], tools: null }));
});

test('update reminders suppress already announced, prerelease and incompatible versions', async () => {
  const { newStableUpdates } = await import('../src/world/update-watcher.ts');
  const update = (name: string, latestVersion: string, problems: string[] = []) =>
    ({ name, latestVersion, installedVersion: '1.0.0', problems });
  assert.deepEqual(newStableUpdates([
    update('a', '2.0.0'), update('b', '2.0.0-beta.1'), update('c', '2.0.0', ['contract']),
    update('d', '2.1.0'),
  ], new Map([['a', '2.0.0'], ['d', '2.0.0']])).map(row => row.name), ['d']);
});

test('update reminder interval accepts whole hours in the supported range', async () => {
  const { isUpdateInterval } = await import('../src/world/update-watcher.ts');
  for (const hours of [1, 24, 168]) assert.equal(isUpdateInterval(hours), true);
  for (const hours of [0, 169, 2.5, NaN, '24']) assert.equal(isUpdateInterval(hours), false);
});

test('CI publisher does not replace the Tarot author when the package version changes', () => {
  const now = new Date('2026-12-07T08:00:00Z');
  const live = mergeLiveMarket([{ hits: [{
    name: 'cortico-world-daily-tarot', version: '0.3.21', description: 'Tarot',
    author: 'GitHub Actions', publisher: 'github-actions[bot]', downloads: {},
    installed: false, dependents: 0, links: {},
  }] }], catalog, now);
  assert.match(live.packages[0]?.metadata?.author ?? '', /^moyuntong$/i);
});

test('memory extensions have their own category even if marked as a game', () => {
  assert.equal(classifyPackage({ id: 'memory-core', name: 'Memory', group: null,
    tags: ['game'], tools: null, kind: 'world', section: 'game' }), 'memory');
});

test('missing market counts can be fetched live and failed batches stay missing', async () => {
  const { rankingDownloads } = await import('../src/world/ranking-downloads.ts');
  const stats = await rankingDownloads(['alpha', 'beta', '@scope/demo'], 'month', new Date('2026-12-07T08:00:00Z'), async input => {
    const path = decodeURIComponent(new URL(String(input)).pathname);
    assert.ok(path.includes('2026-12-06/'));
    if (path.endsWith('@scope/demo')) return new Response(null, { status: 503 });
    assert.ok(path.endsWith('/alpha,beta'));
    return Response.json({ alpha: { downloads: 7 }, beta: { downloads: 0 } });
  });
  assert.deepEqual({ ...stats }, { alpha: 7, beta: 0 });
});



test('black horse uses the market window and ranks a verified first release with weekly counts only', async () => {
  const { buildRanking } = await import('../src/compass/rankings.ts');
  const now = new Date('2026-12-07T08:00:00Z');
  const hit = { name: 'cortico-world-daily-tarot', version: '0.3.21', description: 'Tarot',
    installed: false, dependents: 0, links: {}, downloads: { week: 601 } };
  const live = mergeLiveMarket([{ hits: [hit] }], catalog, now);
  const options = { platform: 'win32', compatibleOnly: false } as const;
  assert.equal(buildRanking(live, 'rising', options).entries[0]?.metricValue, 601);
  assert.equal(buildRanking(live, 'hot', options).entries.length, 0);
});



test('partial refresh retains verified counts for the same UTC window only', async () => {
  const { retainRankingCounts } = await import('../src/compass/live-market.ts');
  const now = new Date('2026-12-07T08:00:00Z');
  const hit = { name: 'alpha', version: '1.0.0', description: '', installed: false, dependents: 0, links: {} };
  const prior = mergeLiveMarket([{ hits: [{ ...hit, downloads: { month: 90, week: 18 } }] }], null, now);
  const same = { ...hit, version: '1.0.1', downloads: { week: 0 } };
  retainRankingCounts([{ hits: [same] }], prior, now);
  assert.deepEqual(same.downloads, { month: 90, week: 0 });
  const tomorrow = { ...hit, downloads: {} };
  retainRankingCounts([{ hits: [tomorrow] }], prior, new Date('2026-12-08T00:00:00Z'));
  assert.deepEqual(tomorrow.downloads, {});
});

test('each ranking fetches only its own metric and one board can succeed while the other retries', async () => {
  const { rankingDownloads } = await import('../src/world/ranking-downloads.ts');
  const now = new Date('2026-12-07T08:00:00Z');
  let attempts = 0;
  const fetcher: typeof fetch = async input => {
    const path = new URL(String(input)).pathname;
    if (path.includes('2026-11-30')) return new Response(null, { status: 503 });
    return ++attempts === 1 ? new Response(null, { status: 502 }) : Response.json({ downloads: 81 });
  };
  const [month, week] = await Promise.all([
    rankingDownloads(['demo'], 'month', now, fetcher),
    rankingDownloads(['demo'], 'week', now, fetcher),
  ]);
  assert.equal(month.demo, 81);
  assert.equal(week.demo, undefined);
  assert.equal(attempts, 2);
});

test('host cache survives reopening, does not mix dates or windows, and identifies npm rate limiting', async () => {
  const { createRankingDownloadCache } = await import('../src/world/ranking-downloads.ts');
  const load = createRankingDownloadCache();
  const today = new Date('2026-12-07T08:00:00Z');
  const ok: typeof fetch = async () => Response.json({ downloads: 83 });
  const unavailable: typeof fetch = async () => new Response(null, { status: 429 });
  assert.deepEqual((await load(['demo'], 'month', today, ok)).counts, { demo: 83 });
  const reopened = await load(['demo', 'other'], 'month', today, unavailable);
  assert.deepEqual(reopened.counts, { demo: 83 });
  assert.equal(reopened.rateLimited, true);
  assert.deepEqual((await load(['demo'], 'week', today, unavailable)).counts, {});
  assert.deepEqual((await load(['demo'], 'month', new Date('2026-12-08T00:00:00Z'), unavailable)).counts, {});
});

test('live search fallback covers both boards under downloads API rate limiting without mixing sources', async () => {
  const { readRegistryRanking } = await import('../src/world/registry-ranking.ts');
  const { useRegistryRanking, withRegistryCounts, buildRanking } = await import('../src/compass/rankings.ts');
  const { createRankingDownloadCache } = await import('../src/world/ranking-downloads.ts');
  const now = new Date('2026-12-08T08:00:00Z');
  const hits = ['a', 'b', 'c'].map(name => ({ name, version: '1.0.0', description: '', links: {}, installed: false,
    dependents: 0, isNew: true, date: '2026-12-07T08:00:00Z', downloads: name === 'c' ? { month: 999, week: 999 } : {} }));
  const market = mergeLiveMarket([{ hits }], null, now);
  const load = createRankingDownloadCache();
  const source = await readRegistryRanking(async () => Response.json({ objects: [
    { package: { name: 'a' }, downloads: { monthly: 50, weekly: 4 } },
    { package: { name: 'b' }, downloads: { monthly: 20, weekly: 7 } },
    { package: { name: 'outside-market' }, downloads: { monthly: 100, weekly: 100 } },
  ] }));
  for (const [id, window, expected] of [['hot', 'month', ['a', 'b']], ['rising', 'week', ['b', 'a']]] as const) {
    assert.equal((await load(['a', 'b'], window, now, async () => new Response(null, { status: 429 }))).rateLimited, true);
    assert.ok(useRegistryRanking(market.packages, id, source[window]));
    const packages = withRegistryCounts(market.packages, id, source[window]);
    const board = buildRanking({ ...market, packages }, id, { platform: 'win32', compatibleOnly: true });
    assert.deepEqual(board.entries.map(item => item.id), expected);
    assert.equal(board.window, null);
  }
});

test('a ranking issue requires complete coverage from one source and keeps zero downloads as known', async () => {
  const { prepareRankingIssue } = await import('../src/compass/ranking-issue.ts');
  const now = new Date('2026-12-07T08:00:00Z');
  const hits = ['a', 'b'].map(name => ({ name, version: '1.0.0', description: '', links: {},
    installed: false, dependents: 0, downloads: name === 'a' ? { month: 10 } : {} }));
  const live = mergeLiveMarket([{ hits }], null, now);
  assert.equal(prepareRankingIssue(live, 'hot', +now, {}, { b: 8 }), null);
  const primary = prepareRankingIssue(live, 'hot', +now, { b: 0 });
  assert.equal(primary?.source, 'downloads');
  assert.deepEqual(primary?.catalog.packages.map(pkg => pkg.score.downloads), [10, 0]);
  const fallback = prepareRankingIssue(live, 'hot', +now, {}, { a: 11, b: 8 });
  assert.equal(fallback?.source, 'registry');
  assert.deepEqual(fallback?.catalog.packages.map(pkg => pkg.score.downloads), [11, 8]);
  assert.equal(prepareRankingIssue(live, 'hot', +now + 86_400_000, { b: 8 }), null);
});

test('idea checks can use the developer’s corrected capability list', async () => {
  const { checkIdea } = await import('../src/compass/search.ts');
  const result = checkIdea(catalog, 'QQ群消息整理成待办', 'darwin', Infinity, ['待办记录', '导出到飞书']);
  assert.deepEqual(result.requirements, ['待办记录', '导出到飞书']);
  assert.ok(result.candidates.some(row => row.covered.some(feature => feature.label === '待办记录')));
  assert.ok(result.uncovered.includes('导出到飞书'));
});

test('incomplete first black horse issue still has unranked candidates with known and missing counts', async () => {
  const { prepareRankingIssue, prepareRankingPreview } = await import('../src/compass/ranking-issue.ts');
  const now = new Date('2026-12-08T08:00:00Z');
  const hits = ['a', 'b', 'c'].map(name => ({ name, version: '1.0.0', description: '', links: {}, installed: false,
    dependents: 0, downloads: {}, isNew: true, date: '2026-12-07T08:00:00Z' }));
  const market = mergeLiveMarket([{ hits }], null, now);
  assert.equal(prepareRankingIssue(market, 'rising', +now, { a: 8 }, { b: 0, c: 5 }), null);
  const preview = prepareRankingPreview(market, 'rising', +now, { a: 8 }, { b: 0, c: 5 });
  assert.deepEqual(preview.catalog.packages.map(pkg => [pkg.id, pkg.score.weekly]), [['a', null], ['b', 0], ['c', 5]]);
  assert.equal(preview.source, 'registry');
});

test('ranking search finds candidates beyond the displayed top 60 by name, package, or author', async () => {
  const { matchRankingCandidates } = await import('../src/compass/rankings.ts');
  const packages = Array.from({ length: 85 }, (_, i) => ({
    ...catalog.packages[0]!, id: `compass-demo-${i}`, name: `候选 ${i}`,
    metadata: { author: i === 84 ? 'Demo Author' : 'Publisher' },
  }));
  for (const query of ['compass-demo-84', '候选 84', 'demo author']) {
    assert.deepEqual(matchRankingCandidates(packages, query).map(pkg => pkg.id), ['compass-demo-84']);
  }
  assert.deepEqual(matchRankingCandidates(packages, '不存在'), []);
});
