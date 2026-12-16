import { approvedMedia, MAX_FEED_BYTES, officialImages, readShowcase, readSubmission, requireListing,
  type Showcase, type Submission } from '../src/compass/showcase.ts';
import { retired } from '../src/compass/search.ts';
import type { Package } from '../src/compass/types.ts';

const el = <T extends HTMLElement = HTMLElement>(name: string) => document.getElementById(name) as T;
const create = <K extends keyof HTMLElementTagNameMap>(tag: K, content = '') => {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  return node;
};
const state = JSON.parse(el('state').textContent ?? '') as {items: Package[]; feed: Showcase; at: string};
let feed = readShowcase(state.feed);
const packages = new Map(state.items.filter(p => !retired(p)).map(p => [p.id, p]));
const undo: Showcase[] = [];
const draft = el<HTMLTextAreaElement>('draft');
const review = el('review');
const by = (p?: Package) => p?.metadata?.author ?? p?.metadata?.maintainers?.[0] ?? '作者未注明';
const json = () => JSON.stringify(feed, null, 2) + '\n';
function report(message: string, error = false) {
  el('status').textContent = message;
  el('status').classList.toggle('error', error);
}
function button(label: string, click: () => void, cls = '') {
  const b = create('button', label);
  b.className = cls;
  b.onclick = click;
  return b;
}
function link(text: string, href: string) {
  const a = create('a', text + ' ↗');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}
function clear() {
  review.querySelectorAll('video').forEach(video => { video.pause(); video.removeAttribute('src'); video.load(); });
  review.replaceChildren();
}
function apply(next: Showcase, message: string) {
  try {
    const valid = readShowcase(next);
    undo.push(feed);
    if (undo.length > 32) undo.shift();
    feed = valid;
    clear();
    render();
    report(message + '。导出清单后再更新仓库。');
  } catch (e) { report(String(e), true); }
}
function without(id: string): Showcase {
  return { schema: 1, entries: feed.entries.filter(e => e.id !== id), hidden: feed.hidden.filter(x => x !== id) };
}

function render() {
  el<HTMLButtonElement>('undo').disabled = !undo.length;
  el<HTMLTextAreaElement>('payload').value = json();
  const query = el<HTMLInputElement>('search').value.trim().toLowerCase();
  const filter = el<HTMLSelectElement>('filter').value;
  const queue = el('queue');
  queue.replaceChildren();
  const existing = new Map(feed.entries.map(e => [e.id, e]));
  const rows = new Set([...existing.keys(), ...feed.hidden, ...[...packages.values()].filter(p => officialImages(p).length).map(p => p.id)]);
  el('summary').textContent = feed.entries.length + ' 条投稿 · ' + feed.hidden.length + ' 条隐藏';
  for (const id of rows) {
    const pkg = packages.get(id);
    const entry = existing.get(id);
    const hidden = feed.hidden.includes(id);
    const type = hidden ? 'hidden' : entry ? 'creator' : 'market';
    if (filter !== 'all' && type !== filter) continue;
    if (![id, pkg?.name, by(pkg), entry?.headline].join(' ').toLowerCase().includes(query)) continue;
    const row = create('li');
    const actions = create('div');
    actions.className = 'actions';
    row.append(create('strong', (pkg?.name ?? '不在目录') + ' · ' + (hidden ? '已隐藏' : entry ? '已审核投稿' : '市场截图')),
      create('p', id + ' · ' + by(pkg)));
    if (entry) {
      row.append(create('p', entry.headline));
      actions.append(button('查看投稿', () => { draft.value = JSON.stringify(entry, null, 2); preview(); }),
        button('撤下投稿', () => apply(without(id), '已撤下 ' + id + ' 的投稿')));
    }
    if (hidden) actions.append(button('恢复展示', () => apply(without(id), '已解除隐藏 ' + id)));
    else actions.append(button('隐藏作品', () => {
      const next = without(id);
      next.hidden.push(id);
      apply(next, '已隐藏 ' + id);
    }, 'off'));
    row.append(actions);
    queue.append(row);
  }
  if (!queue.childElementCount) queue.append(create('li', '暂无匹配作品'));
}

function preview() {
  clear();
  try {
    if (draft.value.length > 10000) throw new Error('请输入单条投稿');
    const entry: Submission = readSubmission(JSON.parse(draft.value));
    const pkg = requireListing(entry, state.items);
    review.append(create('h3', pkg.name + ' · v' + pkg.version), create('p', by(pkg) + ' · ' + pkg.id),
      link('核对 npm 包和维护者', 'https://www.npmjs.com/package/' + pkg.id),
      create('strong', entry.headline), create('p', entry.summary));
    for (const url of [...entry.images, ...officialImages(pkg)]) {
      const img = create('img');
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.alt = pkg.name;
      const a = link(entry.images.includes(url) ? '投稿图片' : '市场截图', url);
      img.addEventListener('error', () => img.replaceWith(create('p', '图片暂不可用，请在审核前核实。')));
      img.src = url;
      review.append(a, img);
    }
    if (entry.video) {
      review.append(link('核对视频 · ' + new URL(entry.video).hostname, entry.video));
      if (approvedMedia(entry.video, 'video')) {
        const video = create('video');
        video.controls = true;
        video.preload = 'none';
        video.src = entry.video;
        review.append(video);
      }
    }
    const label = create('label');
    const check = create('input');
    check.type = 'checkbox';
    label.append(check, create('span', '我已核实作者身份、展示权、内容准确性和隐私，并看过以上图片及视频。'));
    const approve = button(feed.entries.some(row => row.id === pkg.id) ? '替换已有投稿' :
      feed.hidden.includes(pkg.id) ? '恢复展示并通过投稿' : '通过并加入清单', () => {
      if (!check.checked) return;
      const next = without(pkg.id);
      next.entries.push(entry);
      apply(next, '已加入 ' + pkg.name);
    }, 'primary');
    approve.disabled = true;
    check.onchange = () => { approve.disabled = !check.checked; };
    review.append(label, approve);
    report('已生成预览。确认展示内容与作者身份后再通过。');
    review.scrollIntoView({ block: 'start' });
  } catch (error) { report('无法预览 · ' + String(error), true); }
}
el('asof').textContent = '目录收录 ' + state.items.length + ' 个扩展 · ' + state.at.slice(0, 10);
el('search').oninput = render;
el('filter').onchange = render;
el('preview').onclick = preview;
draft.oninput = clear;
el('dismiss').onclick = () => { clear(); draft.value = ''; report('草稿已清空，清单保持原样。'); };
el('undo').onclick = () => {
  const prev = undo.pop();
  if (prev) { feed = prev; clear(); render(); report('已撤销上一步。'); }
};
const file = el<HTMLInputElement>('file');
el('import').onclick = () => file.click();
file.onchange = async () => {
  try {
    const selected = file.files?.[0];
    if (!selected) return;
    if (selected.size > MAX_FEED_BYTES) throw new Error('文件超过 256 KiB');
    apply(readShowcase(JSON.parse(await selected.text())), '已导入清单');
  } catch (error) { report(String(error), true); }
  finally { file.value = ''; }
};
el('export').onclick = () => {
  try {
    for (const entry of feed.entries) requireListing(entry, state.items);
    const a = create('a');
    a.href = URL.createObjectURL(new Blob([json()], { type: 'application/json' }));
    a.download = 'showcase.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    report('已生成 showcase.json。将它放入仓库 data/，执行 npm run showcase -- check 并核对差异。');
  } catch (error) { report(String(error), true); }
};
render();
