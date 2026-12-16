import { changedFollow, readLibrary, type Library, type LibraryChange } from '../compass/library.ts';
import type { Package } from '../compass/types.ts';
import type { CompassContext } from './context.ts';
import type { Lang } from '../web/strings.ts';

export function libraryCopy(lang: Lang) {
  const t = (zh: string, hant: string, en: string, ja: string) =>
    lang === 'zh' ? zh : lang === 'zh-Hant' ? hant : lang === 'ja' ? ja : en;
  return {
    all: t('全部', '全部', 'All', 'すべて'),
    emptyAll: t('还没有收藏或关注', '還沒有收藏或關注', 'Your library is empty', 'まだ登録がありません'),
    start: t('点星标留着以后看，点铃铛跟踪新版。只点铃铛也会收在这里。', '點星號留待稍後查看，點鈴鐺追蹤新版。只點鈴鐺也會收在這裡。', 'Star a package to save it or use the bell to follow updates. Either one adds it here.', '星で保存、ベルで更新をフォロー。どちらもここに表示されます。'),
    noMatch: t('这份清单里没有匹配的扩展', '這份清單裡沒有符合的擴充', 'No matches in this list', 'このリストに一致する項目はありません'),
    mine: t('我的', '我的', 'Library', 'マイリスト'),
    favorites: t('收藏', '收藏', 'Saved', 'お気に入り'), following: t('关注', '關注', 'Following', 'フォロー中'),
    changes: t('有更新', '有更新', 'Updates', '更新あり'),
    save: t('收藏', '收藏', 'Save', '保存'), saved: t('已收藏', '已收藏', 'Saved', '保存済み'),
    follow: t('关注', '關注', 'Follow', 'フォロー'), followed: t('已关注', '已關注', 'Following', 'フォロー中'),
    unsave: t('取消收藏', '取消收藏', 'Remove from saved', '保存を解除'),
    unfollow: t('取消关注', '取消關注', 'Unfollow', 'フォローを解除'),
    read: t('标为已读', '標為已讀', 'Mark seen', '既読にする'),
    search: t('搜索我的扩展或作者', '搜尋我的擴充或作者', 'Find a package or author in my library', 'マイリストを検索'),
    notify: t('让 Coo 在聊天中提醒关注更新', '讓 Coo 在聊天中提醒關注更新', 'Tell Coo about updates to followed packages', 'フォロー中の更新を会話で通知'),
    host: t('取消关注可停止跟踪单个扩展。已安装扩展的提醒单独设置。', '取消關注可停止追蹤單一擴充。已安裝擴充的提醒獨立設定。', 'Unfollow to stop tracking a package. Installed package alerts have separate settings.', '個別にフォローを解除できます。インストール済み拡張の通知は別設定です。'),
    web: t('保存在此浏览器。刷新市场查看新版，聊天提醒请在 Coo 里开启。', '儲存在此瀏覽器。重新整理市場查看新版，聊天提醒請在 Coo 裡開啟。', 'Saved in this browser. Refresh the market for new versions. Enable chat reminders in Coo.', 'このブラウザーに保存。市場を更新すると新版を確認できます。チャット通知は Coo 内で設定します。'),
    empty: t('暂无收藏。点卡片上的星标，留到以后再看。', '尚無收藏。點卡片上的星號以收藏。', 'Nothing saved yet. Select the star on a card to save it.', 'カードの星を押すとここに保存されます。'),
    emptyFollow: t('还没有关注。点卡片上的铃铛，跟踪新版本。', '尚未關注。點卡片上的鈴鐺以追蹤更新。', 'Select the bell on a card to follow new versions.', 'カードのベルで更新をフォローできます。'),
    emptyChanges: t('关注的扩展暂无未读更新。', '關注的擴充暫無未讀更新。', 'No unseen stable releases.', '未読の更新はありません。'),
    absent: t('当前目录未收录', '目前目錄未收錄', 'Not in this catalog', '現在の一覧にありません'),
    failed: t('无法保存，请重试。', '無法儲存，請重試。', 'Could not save. Please retry.', '保存できませんでした。'),
    unavailable: t('暂时无法读取收藏与关注。', '暫時無法讀取收藏與關注。', 'Library unavailable.', '読み込めませんでした。'),
    curator: t('作者推荐', '作者推薦', 'Editor’s picks', '作者のおすすめ'),
    light: t('轻量榜', '輕量榜', 'Lightweight', '軽量ランキング'),
    emptyPicks: t('第一期推荐正在准备中', '第一期推薦正在準備中', 'The first selection is on its way', '初回のおすすめを準備中です'),
    picksRule: t('指南针作者手动选取并排序，不影响搜索和下载榜。', '指南針作者手動選取並排序，不影響搜尋和下載榜。', 'Handpicked by the Compass author. Search and download rankings are independent.', '作者が選んだ順です。検索やダウンロードの順位には影響しません。'),
    lightRule: t('按工具定义和环境提示词的官方估算总量从少到多。仅含有工具、两项估算齐全且未标高消耗的 World。实际费用取决于模型和使用方式。', '按工具定義和環境提示詞的估算總量排序。僅含資料齊全且未標高消耗的工具型 World。', 'Worlds with tools, both token estimates and no high-cost tag. Sorted by tool + environment prompt tokens. Actual billing varies.', 'ツール定義と環境プロンプトの推定トークン合計順。両方の値があるツール付き World が対象。高コストタグは除外。'),
  };
}

type Identity = Pick<Package, 'id' | 'name' | 'version'>;
const outlines = {
  all: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  changes: 'M20.5 9a9 9 0 1 0 .1 5M20.5 3v6h-6M12 7v5l3 2',
  favorite: 'M12 3 15 9 21.6 10 16.8 14.7 18 21 12 17.9 6 21 7.2 14.7 2.4 10 9 9Z',
  follow: 'M5.5 10a6.5 6.5 0 0 1 13 0c0 5 2.4 5 2.4 7H3.1c0-2 2.4-2 2.4-7ZM10 20a2.4 2.4 0 0 0 4 0',
};

export function createLibraryUI(ctx: CompassContext, lang: Lang, onChange: () => void) {
  const s = libraryCopy(lang);
  let state = readLibrary();
  let loaded = false;
  let error = false;
  let serial = Promise.resolve();
  function load() {
    serial = serial.then(async () => {
      try {
        const next = readLibrary(await ctx.invoke<Library>('library'));
        // A refresh of an unchanged list must not replace a focused button.
        if (loaded && !error && JSON.stringify(next) === JSON.stringify(state)) return;
        state = next;
        loaded = true;
        error = false;
      } catch { error = true; }
      if (!ctx.signal.aborted) onChange();
    });
    return serial;
  }
  function edit(change: LibraryChange) {
    serial = serial.then(async () => {
      if (ctx.signal.aborted) return;
      try {
        state = readLibrary(await ctx.invoke<Library>('change-library', [change]));
        error = false;
      } catch { ctx.ui.toast(s.failed, 'bad'); }
      if (!ctx.signal.aborted) onChange();
    });
    return serial;
  }
  function sync(container: HTMLElement) {
    for (const button of container.querySelectorAll<HTMLButtonElement>('button[data-bookmark]')) {
      const id = button.dataset.id!;
      const save = button.dataset.bookmark === 'favorite';
      const active = save ? state.favorites.includes(id) : state.following.some(f => f.id === id);
      const label = save ? active ? s.unsave : s.save : active ? s.unfollow : s.follow;
      button.disabled = !loaded || error;
      button.title = error ? s.unavailable : label;
      button.setAttribute('aria-label', label + ' · ' + button.dataset.name);
      button.setAttribute('aria-pressed', String(active));
      const caption = button.querySelector('span');
      if (caption) caption.textContent = button.dataset.manage ? label : save ? active ? s.saved : s.save : active ? s.followed : s.follow;
    }
  }
  function icon(key: keyof typeof outlines) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = ctx.root.ownerDocument.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = ctx.root.ownerDocument.createElementNS(ns, 'path');
    path.setAttribute('d', outlines[key]);
    svg.append(path);
    return svg;
  }
  function controls(item: Identity, compact = false, manage = false) {
    const group = ctx.ui.h('div', 'un-cmp-bookmarks');
    for (const action of ['favorite', 'follow'] as const) {
      const button = ctx.ui.h('button', 'un-cmp-bookmark');
      button.type = 'button';
      button.dataset.bookmark = action;
      button.dataset.id = item.id;
      button.dataset.name = item.name;
      button.append(icon(action));
      if (manage) button.dataset.manage = 'true';
      if (!compact) button.append(ctx.ui.h('span'));
      button.addEventListener('click', () => {
        button.disabled = true;
        void edit({ action, id: item.id, version: item.version, value: button.getAttribute('aria-pressed') !== 'true' });
      });
      group.append(button);
    }
    sync(group);
    return group;
  }
  function changes(pkg: Identity) {
    const baseline = changedFollow(state, pkg);
    if (!baseline) return null;
    const row = ctx.ui.h('div', 'un-cmp-change');
    row.append(ctx.ui.h('span', null, baseline + ' → ' + pkg.version),
      ctx.ui.button(s.read, { size: 'sm', onClick: () => void edit({ id: pkg.id, version: pkg.version, action: 'read', value: true }) }));
    return row;
  }
  return { get state() { return state; }, get error() { return error; }, get loaded() { return loaded; },
    load, edit, sync, icon, controls, changes, s };
}
