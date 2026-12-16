import { mountCompass } from '../webui/client.ts';
import { createBrowserContext } from './client.ts';
import { getStrings, LANG_OPTIONS, LANG_STORAGE_KEY, resolveLang } from './strings.ts';

const root = document.querySelector('main')!;
const controller = new AbortController();
const signal = controller.signal;
const media = matchMedia('(prefers-color-scheme: dark)');
const theme = () => { document.documentElement.dataset.colorMode = media.matches ? 'dark' : 'light'; };
media.addEventListener('change', theme, { signal });
theme();

let preferred = new URLSearchParams(location.search).get('lang');
try { preferred ??= localStorage.getItem(LANG_STORAGE_KEY); } catch { /* private browsing */ }
const lang = resolveLang(preferred);
const s = getStrings(lang);
document.documentElement.lang = s.htmlLang;
document.title = s.pageTitle;
const ctx = createBrowserContext(root, lang, signal);
type DesktopBridge = { postMessage(message: 'close' | 'ready'): void };
const desktop = window as Window & {
  webkit?: { messageHandlers?: { compass?: DesktopBridge } };
  chrome?: { webview?: DesktopBridge };
};
// Only the local overlay is allowed to signal a native WebView2 host.
const windowsBridge = location.hostname === '127.0.0.1' && /^#overlay=[\da-f-]{36}$/i.test(location.hash)
  ? desktop.chrome?.webview : undefined;
const native = desktop.webkit?.messageHandlers?.compass ?? windowsBridge;
const header = document.querySelector('header')!;
const choose = ctx.ui.select({ options: LANG_OPTIONS, value: lang, onChange(value) {
  try { localStorage.setItem(LANG_STORAGE_KEY, value); } catch { /* URL is the fallback */ }
  const url = new URL(location.href);
  url.searchParams.set('lang', value);
  location.replace(url);
} });
choose.setAttribute('aria-label', s.langLabel);
header.append(ctx.ui.h('h1', null, s.brandName), ctx.ui.h('span', 'subhead', s.brandSub), choose);
if (native) {
  const close = () => native.postMessage('close');
  const closeButton = ctx.ui.button(s.closeModal, { size: 'sm', onClick: close });
  closeButton.classList.add('native-close');
  header.append(closeButton);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]') && !e.defaultPrevented &&
      !(e.target instanceof HTMLInputElement)) close();
  }, { signal });
}
const official = ctx.ui.h('a', null, s.footerOfficialIndex);
official.href = 'https://github.com/Pal-AI-Lab/cortico-extensions';
official.target = '_blank';
official.rel = 'noopener noreferrer';
document.querySelector('footer')!.append(official);
window.addEventListener('pagehide', event => { if (!event.persisted) controller.abort(); });
try {
  mountCompass(ctx);
  if (native) void ctx.invoke('snapshot', ['enhanced-catalog.json']).then(() => native.postMessage('ready')).catch(() => {});
} catch {
  root.replaceChildren(ctx.ui.placeholder(s.snapshotFailed));
}
