import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { chatReceipt, MAX_RECEIPT_CHARS } from '../src/compass/chat.ts';
import { catalogIndex, key } from '../src/compass/catalog-index.ts';
import { planNeeds } from '../src/compass/intent.ts';
import { detectPlatform, queryPlatform, searchCatalogGroups } from '../src/compass/search.ts';
import type { Catalog, Package } from '../src/compass/types.ts';

const data: Catalog = JSON.parse(await readFile(new URL('../data/enhanced-catalog.json', import.meta.url), 'utf8'));
const all = { platform: 'unknown', compatibleOnly: false } as const;
const fixture = (slug: string, name: string, kind = 'world'): Package => ({
  ...data.packages[0], name, kind, id: 'cortico-' + kind + '-' + slug, group: null, topics: [], tags: [],
  tools: [], events: [], metadata: {}, signals: [], os: [], description: '', implicitWinOnly: false,
});
function call(query: string, interpreted: string[]) {
  const text = chatReceipt(data, 'compass_recommend', query, 'darwin', true, interpreted);
  assert.ok(text.length <= MAX_RECEIPT_CHARS);
  return JSON.parse(text).needs as { need: string; candidates: {id: string}[] }[];
}

test('new display names and providers are available on the next catalog without tokenizer changes', () => {
  const one = fixture('nebulalink', '星云连线');
  const two = fixture('pinetalk', 'PineTalk');
  const three = fixture('nimbus', 'Nimbus', 'provider');
  const four = { ...fixture('nimbus-dashboard', '花费仪表'), description: 'Nimbus 余额统计' };
  const catalog = { ...data, packages: [one, two, three, four, fixture('harmony', '云和山')] };
  for (const q of ['想接入星云连线和PineTalk', '请接入星云连线 PineTalk', '星云连线PineTalk', '星云连线 / PineTalk']) {
    assert.deepEqual(searchCatalogGroups(catalog, q, all).map(group => group.hits[0]?.item.id), [one.id, two.id], q);
  }
  assert.deepEqual(searchCatalogGroups(catalog, '我要接入 Nimbus', all)[0].hits.map(h => h.item.id), [three.id]);
  assert.equal(planNeeds(catalog, '我想接入云和山').needs[0]?.term, '云和山');
  const replacement = { ...catalog, packages: [fixture('comet', '天边彗星')] };
  assert.ok(!catalogIndex(replacement).ids.has(one.id));
  assert.equal(searchCatalogGroups(replacement, '我想接入天边彗星', all)[0].hits[0]?.item.name, '天边彗星');
});

test('Coo can resolve nicknames in one tool call while the local browser never guesses external synonyms', () => {
  const raw = '接入vx和企鹅';
  assert.deepEqual(planNeeds(data, raw).needs.map(n => n.term), ['vx', '企鹅']);
  const rows = call(raw, ['微信', 'QQ']);
  assert.deepEqual(rows.map(g => g.candidates[0].id), ['cortico-world-wechat-claw', 'cortico-world-qq']);
  assert.deepEqual(call('我想接入微信和 QQ', ['QQ']).map(g => g.need).sort(), ['QQ', '微信']);
  assert.deepEqual(call('不要微信，只想接入QQ', ['微信', 'QQ']).map(g => g.need), ['QQ']);
  assert.deepEqual(call('不要微信', ['微信']), []);
  assert.deepEqual(call('接入微信和企业微信', ['企业微信']).map(g => g.need), ['微信','企业微信']);
  assert.deepEqual(call('接入微信和QQ', ['飞书']).map(g => g.need), ['微信','QQ']);
  assert.equal(call('cortico-world-qq', ['飞书'])[0].candidates[0].id, 'cortico-world-qq');
  assert.equal(call('我想接入微信', ['x'.repeat(97)])[0].candidates[0].id, 'cortico-world-wechat-claw');
  assert.equal(call('我想接入微信', [' ', 'QQ'])[0].candidates[0].id, 'cortico-world-wechat-claw');
  assert.ok(call('给我找个能和企鹅聊天的，只要官方', ['QQ'])[0].candidates.every(c => data.packages.find(p => p.id === c.id)?.score.official));
});

test('a partial match cannot be presented as proof for a more specific request', () => {
  const sample = { ...data, packages: [fixture('movie', '看视频')] };
  const result = JSON.parse(chatReceipt(sample, 'compass_recommend', '剪视频', 'darwin', true));
  assert.ok(!result.needs[0].candidates.length || result.needs[0].note.includes('部分匹配'));
  const creative = call('在微信上把语音转文字', ['微信语音转文字']);
  assert.equal(creative.length, 1);
  assert.ok(creative[0].candidates.length > 0);
});

test('every package and display name survives conversational framing, punctuation and internal conjunctions', () => {
  for (const { id, name } of data.packages) {
    const cases: [string, string[]][] = [
      ['我想接入' + name, [name]], ['帮我找一下 ' + id, [id]],
      ['我想找' + name + '和QQ', [name, 'QQ']], ['我想接入' + name + '和微信', [name, '微信']],
      ['接入微信和' + name, ['微信', name]], ['想接入 ' + id + ' 和 cortico-world-qq', [id, 'cortico-world-qq']],
    ];
    for (const [text, expected] of cases) {
      const terms = planNeeds(data, text).needs.map(n => key(n.term));
      assert.deepEqual(terms, [...new Set(expected.map(key))], text);
    }
  }
});

test('a real listing can satisfy a compound product name without proving the shorter product’s chat capability', () => {
  const reading = fixture('new-reading', '微信读书笔记助手');
  const extended = { ...data, packages: [...data.packages, reading] };
  const hits = searchCatalogGroups(extended,'找个微信读书的扩展',all)[0].hits;
  assert.ok(hits.some(hit => hit.item === reading && !hit.missing.length));
  assert.ok(!hits.some(hit => hit.item.id === 'cortico-world-wechat-claw'));
});

test('Windows device hints work for browser filtering and remote chat without becoming extra needs', () => {
  const windows = { platform: 'win32', compatibleOnly: true } as const;
  const rankedIds = (query: string) => searchCatalogGroups(data, query, windows).map(g => g.hits.map(h => h.item.id));
  const baseline = rankedIds('想接入微信和QQ');
  assert.ok(baseline[0].includes('cortico-world-weixin-link'));
  for (const os of ['Win10', 'Win11', 'Win 11', 'Win32', 'win64', 'Windows 11', 'Windows 10 32 位', 'Ｗｉｎ１１']) {
    assert.equal(detectPlatform(os), 'win32', os);
    const text = '大肥鱼，我用' + os + '，想接入微信和QQ';
    assert.equal(queryPlatform(data, text), 'win32', text);
    assert.deepEqual(rankedIds(text), baseline, text);
    const result = JSON.parse(chatReceipt(data, 'compass_recommend', text, 'darwin', true, ['飞书']));
    assert.equal(result.platform, 'Windows', text);
    assert.deepEqual(result.needs.map((n: { need: string }) => n.need), ['微信', 'QQ'], text);
    assert.equal(result.needs[0].candidates[0].id, baseline[0][0], text);
  }
  for (const q of ['Win11上想接入微信和QQ', '我想让大肥鱼在 Win 11 上接入微信和QQ',
    '你好大肥鱼，我用的系统是Windows 11，想接入微信和QQ', '我电脑是Win10，微信和QQ',
    '在 Windows 11 64 位系统下连接微信和QQ', '在 Windows 上用，接入微信和QQ', '大肥鱼，微信和大肥鱼聊天，QQ']) {
    assert.deepEqual(planNeeds(data, q).needs.map(n => n.term), ['微信', 'QQ'], q);
    assert.deepEqual(rankedIds(q), baseline, q);
  }
  assert.equal(call('Win10，cortico-world-wechat', [])[0].candidates[0].id, 'cortico-world-wechat');
  assert.equal(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/137.0'), 'win32');
  assert.equal(detectPlatform('Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36'), 'unknown');
});

test('platform shorthand and form of address do not consume actual extension names', () => {
  const win = fixture('win11', 'Win11 连接助手');
  const fish = fixture('fish', '大肥鱼工具箱');
  const catalog = { ...data, packages: [win, fish] };
  const q = '我想找Win11 连接助手和大肥鱼工具箱';
  for (const name of ['Window', 'Twin11', 'Win11Helper', 'orbit-win11-tools', win.name, win.id, q]) {
    assert.equal(queryPlatform(catalog, name), 'unknown', name);
  }
  assert.deepEqual(searchCatalogGroups(catalog, q, all).map(g => g.hits[0]?.item.id), [win.id, fish.id]);
  assert.equal(queryPlatform(catalog, 'Win10，' + q), 'win32');
  assert.deepEqual(planNeeds(catalog, '大肥鱼，帮我找 ' + win.id).needs.map(n => n.term), [win.id]);
});

test('requests for package names and prerequisites are not additional search targets', () => {
  const questions = [
    '帮我找接入微信和 QQ 的扩展，分别告诉我搜什么，还得准备什么？',
    '大肥鱼，帮我找能接入微信和 QQ 的扩展，分别告诉我搜哪个完整包名、还要准备什么？',
    '接入微信和QQ，你告诉我还需要准备什么',
    'Win11 的电脑，想接入微信和QQ',
    '我想接入微信和QQ，Windows版本',
  ];
  for (const platform of ['darwin', 'win32'] as const) {
    const hits = (q: string) => searchCatalogGroups(data, q, { platform, compatibleOnly: true })
      .map(g => g.hits.map(hit => hit.item.id));
    const expected = hits('微信和QQ');
    for (const q of questions) {
      assert.deepEqual(hits(q), expected, q);
      const receipt = JSON.parse(chatReceipt(data, 'compass_recommend', q, platform, true));
      assert.deepEqual(receipt.needs.map((n: { need: string }) => n.need), ['微信', 'QQ'], q);
    }
  }
  assert.deepEqual(planNeeds(data, '接入微信和QQ，还需要语音转文字，还需要接入未知服务甲').needs
    .map(n => n.term), ['微信', 'QQ', '语音转文字', '未知服务甲']);
  const titled = fixture('literal-question', '准备什么');
  assert.deepEqual(planNeeds({ ...data, packages: [titled] }, '微信，准备什么').needs.map(n => n.term),
    ['微信', '准备什么']);
});
