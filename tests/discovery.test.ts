import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatReceipt, MAX_RECEIPT_CHARS } from '../src/compass/chat.ts';
import { planNeeds } from '../src/compass/intent.ts';
import { retired, searchCatalogGroups } from '../src/compass/search.ts';
import type { Catalog } from '../src/compass/types.ts';

const catalog: Catalog = JSON.parse(await readFile(new URL('../data/enhanced-catalog.json', import.meta.url), 'utf8'));
const mac = { platform: 'darwin', compatibleOnly: true } as const;
const all = { platform: 'unknown', compatibleOnly: false } as const;
const search = (query: string) => searchCatalogGroups(catalog, query, mac);
const ids = (query: string) => search(query).map(group => group.hits.map(h => h.item.id));
type Answer = {
  needs: { need: string; candidates: { id: string; name: string; notes?: string[]; missing?: string[] }[]; note?: string }[];
  platform: string; note?: string; omitted?: number;
};
function answer(query: string, compatible = true, tool = 'compass_recommend'): Answer {
  const raw = chatReceipt(catalog, tool, query, 'darwin', compatible);
  assert.ok(raw.length <= MAX_RECEIPT_CHARS);
  return JSON.parse(raw);
}

test('chat and browser keep both requests for a range of sentence forms, aliases and orderings', () => {
  const wx = ids('微信')[0];
  const qq = ids('QQ')[0];
  assert.ok(wx.includes('cortico-world-wechat-claw'));
  assert.ok(qq.includes('cortico-world-qq'));
  assert.deepEqual(ids('接入微信'), [wx]);
  assert.deepEqual(ids('想接入qq'), [qq]);
  for (const query of ['我想接入微信和QQ', '微信跟qq', '微信与ＱＱ', '微信QQ', '微信、QQ', '请问，我想接微信，还有 QQ',
    '微信/qq', '微信 + QQ', '微信 QQ', '微信；QQ', '微 信 和 q q', 'WeChat and QQ', '接入微信跟QQ', '微信和大肥聊天，QQ']) {
    assert.deepEqual(ids(query), [wx, qq], query);
    const { needs } = answer(query);
    assert.deepEqual(needs.map(row => row.candidates[0]?.id), [wx[0], qq[0]], query);
  }
  assert.deepEqual(ids('我想接入qq 和 微信'), [qq, wx]);
  assert.deepEqual(ids('我的Mac接入QQ和微信'), [qq, wx]);
  assert.deepEqual(ids('QQ 以及微信同时想接入飞书'), [qq, wx, ids('飞书')[0]]);
  assert.deepEqual(ids('不要 QQ，只想接入微信'), [wx]);
  assert.deepEqual(ids('不要QQ和微信'), []);
  assert.deepEqual(ids('微信和微信，Wechat'), [wx]);
  assert.equal(search('想让大肥在微信里跟我聊天').length, 1);
  assert.ok(search('想接入微信和一个不存在的服务ABCDEF')[1]?.hits.length === 0);
});

test('evidence distinguishes personal, group and enterprise WeChat and limits unrelated service matches', () => {
  const wx = search('想接入微信')[0].hits;
  assert.ok(!wx.some(hit => hit.item.id === 'cortico-world-wecom'));
  assert.equal(search('企业微信')[0].hits[0].item.id, 'cortico-world-wecom');
  assert.equal(search('微信群聊')[0].hits[0].item.id, 'cortico-world-agent-wechat-native');
  assert.ok(answer('在微信群里聊天').needs[0].candidates.every(row => row.id !== 'cortico-world-wechat-claw'));
  assert.ok(search('微信读书')[0].hits.every(hit => /微信读书|weread/i.test(hit.item.name + hit.item.description)));
  assert.ok(search('微信语音转文字')[0].hits.every(hit => hit.evidence.some(e => e.label === '微信聊天接入')
    && (hit.evidence.some(e => e.label === '语音转写') || hit.missing.includes('语音转写'))));
  assert.equal(search('QQ 音乐')[0].hits.some(hit => hit.item.id === 'cortico-world-qq'), false);
  assert.equal(search('把群语音转成文字')[0].hits[0].evidence.some(e => e.label === '语音转写'), true);
  assert.ok(search('听歌和查天气').every(group => group.hits.some(hit => hit.evidence.length > 0)));
  assert.equal(answer('想接入微信和QQ').needs[0].candidates[0].notes?.includes('非官方协议'), true);
});

test('all complete package IDs round-trip through the conversational tool, including scoped and retired ones', () => {
  const seen = new Set<string>();
  for (const pkg of catalog.packages) {
    const item = answer(pkg.id, false).needs[0];
    assert.equal(item?.candidates[0]?.id, pkg.id, pkg.id);
    if (retired(pkg)) assert.match(item.note ?? '', /勿推荐安装/);
    seen.add(item.candidates[0].id);
    const groups = searchCatalogGroups(catalog, pkg.name, all);
    assert.ok(groups[0].hits.some(hit => hit.item.id === pkg.id), pkg.name + ' → ' + pkg.id);
  }
  assert.equal(seen.size, catalog.packages.length);
  assert.equal(answer('帮我找一下 cortico-world-qq').needs[0].candidates[0].id, 'cortico-world-qq');
  assert.equal(answer('苹果电脑，接入微信').platform, 'macOS');
  assert.equal(answer('Windows，接入微信').platform, 'Windows');
  assert.equal(answer('cortico-world-wechat').needs[0].candidates.length, 0);
  assert.match(answer('cortico-world-wechat').needs[0].note ?? '', /系统筛选/);
});

test('receipts reserve room for every need, give explicit misses and do not send full tool or package metadata', () => {
  const q = '微信；QQ；飞书；天气；把文字读出来；网页搜索；塔罗；听歌；画图';
  const { needs, omitted } = answer(q);
  assert.equal(omitted, 1);
  assert.equal(needs.length, 8);
  assert.ok(needs.every(row => row.candidates.length === 1));
  const partial = answer('接入微信；cortico-world-not-real-zzzz');
  assert.equal(partial.needs[1].candidates.length, 0);
  assert.match(partial.needs[1].note ?? '', /未找到/);
  assert.equal(planNeeds(catalog, '我用 Mac，接入微信和 QQ，别太费 token').needs.length, 2);
  const pair = 'cortico-world-wechat-claw；cortico-world-qq';
  assert.deepEqual(answer(pair, false, 'compass_compare').needs[0].candidates.map(hit => hit.id), pair.split('；'));
  for (const tool of ['compass_recommend', 'compass_compare', 'compass_check_idea']) {
    for (const query of [q, pair, 'QQ'.repeat(500), '天气'.repeat(500), '微信；QQ；图片；语音；日程；浏览器；游戏；视频']) {
      const text = chatReceipt(catalog, tool, query, 'darwin', true);
      assert.ok(text.length <= MAX_RECEIPT_CHARS, tool + ' ' + text.length);
      assert.doesNotMatch(text, /"metadata"|"sources"|"relative"|"description":/);
      assert.ok(JSON.parse(text).needs);
    }
  }
});

test('explicit restrictions narrow the pool, and an exact package cannot turn into a similarly named one', () => {
  const official = search('我想接入 QQ，只要官方');
  assert.equal(official.length, 1);
  assert.ok(official[0].hits.length && official[0].hits.every(hit => hit.item.score.official));
  for (const query of ['接入微信和QQ，不用非官方协议', '不能用非官方协议，接入微信和QQ']) {
    const rows = search(query);
    assert.equal(rows.length, 2);
    assert.ok(rows.every(group => group.hits.every(hit => !hit.item.tags.includes('unofficial-api'))));
  }
  assert.ok(search('接入QQ，不要高权限')[0].hits.every(hit => !hit.item.tags.includes('unsafe')));
  const filtered = { ...catalog, packages: catalog.packages.filter(pkg => pkg.id !== 'cortico-world-wechat') };
  assert.deepEqual(searchCatalogGroups(filtered, 'cortico-world-wechat', mac)[0].hits, []);
});

test('chat treats platform background and requests for search terms as context, not extra extensions', () => {
  const compare = (query: string) => answer(query, true, 'compass_compare').needs[0];
  const ids = (query: string) => compare(query).candidates.map(candidate => candidate.id);
  assert.deepEqual(ids('cortico-world-qq 和 cortico-world-wechat-claw'), ['cortico-world-qq', 'cortico-world-wechat-claw']);
  assert.deepEqual(ids('对比微信 ClawBridge 和微信 ClawBot'), ['cortico-world-wechat-clawbridge', 'cortico-world-wechat-claw']);
  assert.deepEqual(ids('cortico-world-qq；cortico-world-does-not-exist-99999'), ['cortico-world-qq']);
  assert.match(compare('cortico-world-qq；cortico-world-wechat').note ?? '', /兼容性/);
  assert.deepEqual(ids('cortico-world-does-not-exist-99999'), []);
  assert.deepEqual(ids('cortico-world-wechat'), []);
  assert.ok(ids('cortico-world-qq').length > 1);
  assert.deepEqual(answer('我的系统是 Windows 11，我想接入 QQ 也想接入微信，在扩展市场里搜什么').needs
    .map(n => n.need.toLowerCase()), ['qq', '微信']);
  assert.deepEqual(answer('微信还要QQ，告诉我在市场搜什么包名').needs.map(n => n.need.toLowerCase()), ['微信', 'qq']);
  const official = search('QQ和微信，不要第三方的');
  assert.equal(official.length, 2);
  assert.ok(official.every(group => group.hits.every(hit => hit.item.score.official)));
});

test('model access is distinct from extensions that happen to use a model internally', () => {
  for (const query of ['接入 DeepSeek', '我有 DeepSeek 的 API Key', '我要接入 DeepSeek 的模型']) {
    const results = search(query)[0].hits;
    assert.equal(results[0]?.item.id, 'cortico-provider-deepseek', query);
    assert.ok(results.every(hit => hit.item.kind === 'provider'));
  }
  assert.equal(ids('我要查 DeepSeek 余额')[0][0], 'cortico-world-deepseek-usage');
  const camera = search('我要接摄像头')[0].hits;
  assert.ok(camera.some(hit => hit.item.id === 'cortico-world-camera' && retired(hit.item)));
  assert.ok(camera.every(hit => /摄像头|摄像机|webcam/i.test(hit.item.description)));
  assert.ok(answer('我要接摄像头').needs[0].candidates.every(p => p.id !== 'cortico-world-camera'));
  assert.ok(search('接入 Ollama')[0].hits.every(hit => hit.item.kind === 'provider'));
  assert.deepEqual(answer('帮我接入 DeepSeek 和 OpenAI').needs.map(n => n.candidates[0]?.id),
    ['cortico-provider-deepseek', 'cortico-provider-openai-chat-compat']);
});
