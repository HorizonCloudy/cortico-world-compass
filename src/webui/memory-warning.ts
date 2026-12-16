import type { CompassContext } from './context.ts';


const copy = {
  zh: ['查看记忆类扩展', '第三方记忆扩展的实现和验证程度各不相同，公开说明不足以判断它们能否改善记忆效果。建议先使用 Coo 自带记忆。确有需要时，一次只试用一个记忆扩展，避免多个扩展同时读写或重复注入记忆。启用前请确认数据存放位置和停用后的处理方式。', '查看记忆类结果'],
  'zh-Hant': ['查看記憶類擴充', '第三方記憶擴充的實作與驗證程度各不相同，公開說明不足以判斷它們能否改善記憶效果。建議先使用 Coo 內建記憶。確有需要時，一次只試用一個，避免多個擴充同時讀寫或重複注入記憶。啟用前請確認資料存放位置及停用後的處理方式。', '查看記憶類結果'],
  en: ['Review memory extensions', 'Third-party memory extensions vary in how they work and how thoroughly they have been evaluated. Public descriptions alone cannot establish better memory performance. Start with Coo’s built-in memory. If you need more, try one extension at a time to avoid overlapping writes or duplicated context, and check where it stores data and what happens when disabled.', 'Show memory results'],
  ja: ['記憶拡張機能を確認', 'サードパーティーの記憶拡張機能は実装や検証の程度が異なります。公開説明だけでは記憶性能の向上は判断できません。まず Coo の内蔵記憶を使い、必要なら一度に一つだけ試してください。複数の機能による書き込みやコンテキストの重複に注意し、保存先と無効化後のデータの扱いを確認してください。', '記憶の検索結果を表示'],
} as const;

export function memoryCandidateNote(ctx: CompassContext, language: keyof typeof copy): HTMLDetailsElement {
  const [, body] = copy[language];
  const titles = { zh: '记忆类扩展 · 试用提示', 'zh-Hant': '記憶類擴充 · 試用提示',
    en: 'Memory extension · before trying', ja: '記憶拡張機能を試す前に' };
  const note = ctx.ui.h('details', 'un-cmp-memory-candidate');
  note.append(ctx.ui.h('summary', null, titles[language]), ctx.ui.h('p', null, body));
  note.addEventListener('click', ev => ev.stopPropagation(), { signal: ctx.signal });
  return note;
}

export function memoryWarning(ctx: CompassContext, language: keyof typeof copy, rerender: () => void) {
  const [title, body, show] = copy[language];
  const banner = ctx.ui.h('div', 'un-cmp-memory-warning');
  banner.hidden = true;
  let state: 'new' | 'asking' | 'allowed' | 'deferred' = 'new';
  async function ask() {
    if (state === 'asking' || state === 'allowed' || ctx.signal.aborted) return;
    state = 'asking';
    const accepted = await ctx.ui.confirm({ title, body }).catch(() => false);
    if (ctx.signal.aborted) return;
    state = accepted ? 'allowed' : 'deferred';
    rerender();
  }
  banner.append(ctx.ui.h('p', null, body), ctx.ui.button(show, {
    size: 'sm', onClick: () => { state = 'allowed'; rerender(); },
  }));
  return {
    banner,
    reset() { banner.hidden = true; },
    reenter() { if (state !== 'asking') state = 'new'; },
    visible<T>(rows: T[], isMemory: (row: T) => boolean): T[] {
      if (!rows.some(isMemory)) return rows;
      if (state === 'new') void ask();
      if (state === 'deferred') banner.hidden = false;
      return state === 'allowed' ? rows : rows.filter(row => !isMemory(row));
    },
  };
}
