// Run after npm run build. PW_PATH can be a file: URL for playwright-core/index.mjs.
// On Windows this launches the installed Edge with its native UA. CHROME_PATH
// enables an explicitly simulated local check on other operating systems.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PW_PATH || 'playwright-core');
const root = process.env.COMPASS_ROOT
  ? resolve(process.env.COMPASS_ROOT)
  : fileURLToPath(new URL('../', import.meta.url));
const native = process.platform === 'win32';
assert.ok(native || process.env.CHROME_PATH, 'Use Windows + Edge or set CHROME_PATH to run a simulation.');
const shots = process.env.SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const read = path => readFile(join(root, path));
const pkg = JSON.parse(await read('package.json'));
const catalog = JSON.parse(await read('data/enhanced-catalog.json'));
const platformOnly = platform => catalog.packages.find(item =>
  item.os.length === 1 && item.os[0] === platform && !item.implicitWinOnly);
const onWindows = platformOnly('win32');
const onMac = platformOnly('darwin');
const assets = new Map();
for (const [name, type] of Object.entries({
  'index.html': 'text/html', 'client.js': 'text/javascript', 'style.css': 'text/css',
  'enhanced-catalog.json': 'application/json', 'release-history.json': 'application/json',
  'discussions.json': 'application/json',
})) {
  assets.set(name, { contentType: type + '; charset=utf-8', body: await read((name.endsWith('.json') ? 'data/' : 'dist/') + name) });
}
const home = new URL('http://127.0.0.1:49328/扩展指南针 Edge test/');
const browser = await chromium.launch({
  headless: true, ...(native ? { channel: 'msedge' } : { executablePath: process.env.CHROME_PATH }),
  args: ['--disable-background-networking', '--disable-sync', '--no-first-run'],
});
const errors = [];
let current;
const report = (name, detail) => console.log('PASS', name, JSON.stringify(detail));
const wechat = 'cortico-world-wechat-claw';
const qq = 'cortico-world-qq';
const qqbot = 'cortico-world-qqbot';

async function create(width, height, dpr, colorScheme) {
  const ctx = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: dpr, colorScheme,
    locale: 'zh-CN', timezoneId: 'Asia/Shanghai', serviceWorkers: 'block', acceptDownloads: false,
    ...(!native ? { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0' } : {}),
  });
  // Intercept every request. Use the published static files and exercise
  // catalog fallback when the external registry and image hosts are offline.
  await ctx.route('**/*', async route => {
    const req = route.request();
    const u = new URL(req.url());
    const path = u.pathname.slice(home.pathname.length) || 'index.html';
    if (u.origin === home.origin && u.pathname.startsWith(home.pathname) && req.method() === 'GET' && assets.has(path)) {
      await route.fulfill({ status: 200, ...assets.get(path) });
    } else {
      if (req.method() !== 'GET' || decodeURI(u.href).includes('想接入')) errors.push('unexpected request to ' + u.origin);
      await route.abort('internetdisconnected');
    }
  });
  // Exercise the exact clipboard payload and denied-access fallback without
  // touching the runner's system clipboard.
  await ctx.addInitScript(() => {
    window.__copyTest = { denied: false, value: null };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => {
      if (window.__copyTest.denied) throw new DOMException('Denied', 'NotAllowedError');
      window.__copyTest.value = text;
    } } });
  });
  const page = await ctx.newPage();
  current = page;
  page.setDefaultTimeout(12_000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('download', download => { errors.push('unexpected download'); void download.cancel(); });
  const tap = label => page.getByRole('button', { name: label, exact: true }).first().click();
  const query = page.locator('.un-cmp-spotlight-input');
  const platform = page.locator('main select').filter({ has: page.locator('option[value="win32"]') }).first();
  const cards = page.locator('main article.un-cmp-card');
  const card = id => page.locator('main article[data-package="' + id + '"]').first();
  const ready = async () => {
    await cards.first().waitFor();
    await page.waitForFunction(() => /沿用|Market refresh incomplete/.test(document.querySelector('.un-cmp-deck [role=status]')?.textContent || ''));
  };
  const find = async q => { await query.fill(q); await query.press('Enter'); };
  const split = async (q, expected) => {
    await find(q);
    const groups = page.locator('section.un-cmp-need-group');
    await groups.nth(expected.length - 1).waitFor();
    const got = await groups.evaluateAll(nodes => nodes.map(n => n.innerText.split('\n').slice(0, 2)));
    assert.equal(got.length, expected.length);
    expected.forEach((name, i) => assert.ok(got[i][0].includes(name), q + ' ' + JSON.stringify(got)));
    report(q, got);
  };
  const layout = async name => {
    const sizes = await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth, devicePixelRatio, document.documentElement.dataset.colorMode]);
    assert.deepEqual(sizes, [width, width, dpr, colorScheme], name + ' layout');
    if (shots) await page.screenshot({ path: join(shots, name + '-' + width + '.png'), scale: 'css', animations: 'disabled' });
  };
  await page.goto(home.href);
  await ready();
  const identity = await page.evaluate(() => ({ platform: navigator.platform, ua: navigator.userAgent }));
  if (native) assert.equal(identity.platform, 'Win32');
  assert.match(identity.ua, /Windows NT/);
  assert.match(identity.ua, /Edg\//);
  assert.equal(await platform.inputValue(), 'win32');
  report('browser', { native, identity, width, height, dpr, colorScheme });
  return { ctx, page, tap, find, cards, card, ready, platform, split, layout };
}

try {
  console.log('Testing', pkg.name, pkg.version, process.platform, browser.version(), 'native Windows Edge:', native);
  const { ctx, page, tap, find, cards, card, ready, platform, split, layout } = await create(1366, 768, 1, 'light');
  await layout('home');
  const onlyCompatible = page.getByRole('checkbox', { name: '仅兼容', exact: true });
  assert.ok(await onlyCompatible.isChecked());
  assert.ok(onWindows && onMac, 'Catalog must have Windows-only and macOS-only fixtures');
  await find(onWindows.id);
  await card(onWindows.id).waitFor();
  await platform.selectOption('darwin');
  await card(onWindows.id).waitFor({ state: 'hidden' });
  await platform.selectOption('win32');
  await find(onMac.id);
  await card(onMac.id).waitFor({ state: 'hidden' });
  await onlyCompatible.uncheck();
  await card(onMac.id).waitFor();
  await onlyCompatible.check();
  report('platform and compatibility filters', [onWindows.id, onMac.id]);
  await find('想接入微信');
  await card(wechat).waitFor();
  await split('想接入微信和QQ', ['微信', 'QQ']);
  await layout('two-needs');
  const copy = card(wechat).locator('.un-cmp-pkg-copy');
  await copy.click();
  assert.equal(await page.evaluate(() => window.__copyTest.value), wechat);
  await page.evaluate(() => { window.__copyTest.denied = true; });
  await copy.click();
  const dialog = page.locator('dialog[open]').first();
  await dialog.waitFor();
  assert.ok((await dialog.innerText()).includes(wechat));
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  report('copy and manual fallback', wechat);
  await card(qq).locator('.un-cmp-cmp-toggle').click();
  await card(qqbot).locator('.un-cmp-cmp-toggle').click();
  await tap('并排对比 (2)');
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /非官方协议/);
  assert.match(await dialog.innerText(), /需密钥/);
  await layout('comparison');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await tap('清空');
  report('comparison', [qq, qqbot]);
  const book = key => card(wechat).locator('button[data-bookmark="' + key + '"]');
  await book('favorite').click();
  await book('follow').click();
  await page.waitForFunction(() => {
    const lib = JSON.parse(localStorage.getItem('compass:library:v1') || '{}');
    return lib.favorites?.length === 1 && lib.following?.length === 1;
  });
  await page.reload();
  await ready();
  await tap('我的');
  await card(wechat).waitFor();
  assert.equal(await book('follow').getAttribute('aria-pressed'), 'true');
  assert.equal(await book('favorite').getAttribute('aria-pressed'), 'true');
  await layout('saved');
  await book('favorite').click();
  await page.locator('button[data-shelf="favorites"] strong').filter({ hasText: /^0$/ }).waitFor();
  assert.equal(await book('follow').innerText(), '取消关注');
  const library = await page.evaluate(() => JSON.parse(localStorage.getItem('compass:library:v1')));
  assert.deepEqual(library.favorites, []);
  assert.equal(library.following[0].id, wechat);
  await page.reload();
  await ready();
  await tap('我的');
  await card(wechat).waitFor();
  assert.equal(await page.locator('button[data-shelf="all"]').getAttribute('aria-pressed'), 'true');
  await layout('only-following');
  await book('follow').click();
  await card(wechat).waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('compass:library:v1')).following.length), 0);
  await layout('empty-library');
  await tap('探索');
  await platform.selectOption('win32');
  await find(onWindows.id);
  await card(onWindows.id).locator('button[data-bookmark="follow"]').click();
  await card(onWindows.id).locator('button[data-bookmark="follow"][aria-pressed="true"]').waitFor();
  await platform.selectOption('darwin');
  await card(onWindows.id).waitFor({ state: 'hidden' });
  await tap('我的');
  await card(onWindows.id).waitFor();
  await page.locator('[data-shelf="favorites"]').click();
  await card(onWindows.id).waitFor({ state: 'hidden' });
  await tap('探索');
  assert.ok(await onlyCompatible.isChecked());
  await tap('我的');
  await card(onWindows.id).locator('button[data-bookmark="follow"]').click();
  await card(onWindows.id).waitFor({ state: 'hidden' });
  await platform.selectOption('win32');
  report('unfollow without saving, market filters cannot hide a follow, independent states', wechat);
  await tap('榜单');
  for (const label of ['热门下载榜', '近期黑马榜', '轻量榜', '作者推荐']) {
    await tap(label);
    if (label === '作者推荐') {
      await cards.first().waitFor({ state: 'hidden' });
      assert.match(await page.locator('body').innerText(), /准备中/);
    } else if (label === '近期黑马榜') {
      // A stale offline catalog can legitimately have no recent releases.
      assert.ok((await cards.count()) > 0 || /暂无|未取齐|尚未/.test(await page.locator('body').innerText()));
    } else await cards.first().waitFor();
    report(label, await cards.count());
    if (label === '轻量榜') await layout('light-ranking');
  }
  await tap('发现');
  await page.locator('.un-cmp-story.is-lead').waitFor();
  await tap('作者投稿');
  await page.locator('.un-cmp-submit').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.un-cmp-submit').waitFor({ state: 'hidden' });
  await tap('查重');
  await find('把群语音转成文字并且整理群消息');
  await page.locator('.un-cmp-idea-edit summary').click();
  await page.locator('.un-cmp-idea-edit textarea').fill('语音转写\nQQ 群消息整理');
  await tap('按这些能力重查');
  assert.match(await page.locator('.un-cmp-verdict').first().innerText(), /QQ 群消息整理/);
  report('local discovery, draft and idea recheck', true);
  await tap('探索');
  await split('帮我找微信和 QQ 扩展，分别搜什么？要准备什么？', ['微信', 'QQ']);
  await split('帮我找接入微信和 QQ 的扩展，分别告诉我搜什么，还得准备什么？', ['微信', 'QQ']);
  await layout('package-question');
  await split('Win11 的电脑，想接入微信和QQ', ['微信', 'QQ']);
  await split('想接入QQ和微信', ['QQ', '微信']);
  await split('想接入微信和QQ，还想把群语音转成文字', ['微信', 'QQ', '语音']);
  await page.goto(home.href + '?lang=en');
  await ready();
  assert.ok(await page.getByRole('checkbox', { name: 'Compatible', exact: true }).isChecked());
  await find(wechat);
  await card(wechat).waitFor();
  await layout('en');
  report('English UI and exact package ID', wechat);
  await ctx.close();
  for (const [width, height, dpr, scheme] of [[1536, 864, 1.25, 'light'], [1280, 720, 1.5, 'dark'], [960, 540, 2, 'dark'], [390, 760, 1.5, 'light']]) {
    const alt = await create(width, height, dpr, scheme);
    await alt.split('想接入微信和QQ', ['微信', 'QQ']);
    await alt.layout('scaled-' + scheme);
    await alt.page.evaluate(([wechat, qq, qqbot]) => localStorage.setItem('compass:library:v1', JSON.stringify({
      favorites: [qq, qqbot], following: [{ id: wechat, version: '0.0.1' }, { id: qqbot, version: '0.0.1' }, { id: 'cortico-world-removed', version: '1.0.0' }],
    })), [wechat, qq, qqbot]);
    await alt.tap('我的');
    await alt.card(wechat).waitFor();
    assert.equal(await alt.cards.count(), 3);
    await alt.layout('library-' + scheme);
    await alt.page.locator('[data-shelf="changes"]').click();
    assert.equal(await alt.cards.count(), 2);
    await alt.card(wechat).getByText('标为已读', { exact: true }).click();
    await alt.card(wechat).waitFor({ state: 'hidden' });
    await alt.page.locator('[data-shelf="following"]').click();
    await alt.card(wechat).waitFor();
    await alt.page.locator('.un-cmp-change').filter({ hasText: 'cortico-world-removed' })
      .getByRole('button', { name: '取消关注' }).click();
    await alt.page.getByText(/cortico-world-removed/).waitFor({ state: 'hidden' });
    await alt.ctx.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS', native ? 'Native Windows Edge' : 'Simulated Windows UA on ' + process.platform, 'offline UI smoke');
} catch (error) {
  if (shots && current && !current.isClosed()) await current.screenshot({ path: join(shots, 'failure.png'), scale: 'css' }).catch(() => {});
  if (current && !current.isClosed()) console.error((await current.locator('body').innerText()).slice(0, 400), errors);
  throw error;
} finally {
  await browser.close();
}
