import type { Disposable, WebUiFieldOptions } from 'cortico/web/shared/client-panel.ts';
import { editLibrary, readLibrary } from '../compass/library.ts';
import { detectPlatform } from '../compass/search.ts';
import type { CompassContext } from '../webui/context.ts';
import { getStrings, type Lang } from './strings.ts';

const files = new Set(['enhanced-catalog.json', 'release-history.json', 'discussions.json']);
const storageKey = 'compass:library:v1';
const version = new URL(import.meta.url).search;
export function createBrowserContext(root: HTMLElement, language: Lang, signal: AbortSignal): CompassContext {
  const session = location.hostname === '127.0.0.1' && /^#overlay=([\da-f-]{36})$/i.exec(location.hash)?.[1];
  const embedded = document.getElementById('snapshot-enhanced-catalog.json') !== null;
  const s = getStrings(language);
  const memory = new Map<string, unknown>();
  const requests = new Map<string, Promise<unknown>>();

  function own<T extends Disposable>(item: T) {
    if (signal.aborted) item.dispose();
    else signal.addEventListener('abort', () => item.dispose(), { once: true });
    return item;
  }
  function timeout(fn: () => void, ms: number) {
    const dispose = () => { clearTimeout(timer); signal.removeEventListener('abort', dispose); };
    const timer = window.setTimeout(() => { dispose(); if (!signal.aborted) fn(); }, ms);
    signal.addEventListener('abort', dispose, { once: true });
    return { dispose };
  }
  async function invoke<T>(method: string, args: unknown[] = []): Promise<T> {
    if (method === 'platform') return detectPlatform(navigator.userAgent) as T;
    if (method === 'snapshot') {
      const file = String(args[0]);
      if (!files.has(file)) throw new Error('Unknown snapshot');
      let data = requests.get(file);
      if (embedded && !data) {
        data = Promise.resolve(JSON.parse(document.getElementById('snapshot-' + file)?.textContent ?? ''));
        requests.set(file, data);
      }
      if (!data) {
        data = fetch('./' + file + version, { signal }).then(async res => {
          if (!res.ok) throw new Error(String(res.status));
          return res.json();
        }).catch(error => { requests.delete(file); throw error; });
        requests.set(file, data);
      }
      return await data as T;
    }
    if (method !== 'library' && method !== 'change-library') throw new Error('Host only');
    if (session) {
      const result = await fetch('./library', { method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', 'x-compass-session': session },
        body: JSON.stringify(method === 'library' ? null : args[0]) });
      if (!result.ok) throw new Error(String(result.status));
      return await result.json() as T;
    }
    // Unlike ephemeral view preferences, never report success if the library could not be saved.
    const library = readLibrary(JSON.parse(localStorage.getItem(storageKey) ?? 'null'));
    if (method === 'library') return library as T;
    const next = editLibrary(library, args[0]);
    localStorage.setItem(storageKey, JSON.stringify(next));
    return next as T;
  }

  const h: CompassContext['ui']['h'] = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };
  function field<T extends HTMLInputElement | HTMLSelectElement>(el: T, opts: WebUiFieldOptions) {
    el.className = ('field ' + (opts.cls ?? '')).trim();
    if (opts.value !== undefined) el.value = opts.value;
    el.disabled = !!opts.disabled;
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', e => {
      if (!(e instanceof InputEvent) || !e.isComposing) opts.onInput?.(el.value);
    });
    el.addEventListener('compositionend', () => opts.onInput?.(el.value));
    el.addEventListener('change', () => opts.onChange?.(el.value));
    el.addEventListener('keydown', event => {
      if (event instanceof KeyboardEvent && event.key === 'Enter' && !event.isComposing) opts.onCommit?.(el.value);
    });
    return el;
  }
  let liveToast: Disposable | undefined;
  const ui: CompassContext['ui'] = {
    h,
    button(label, opts = {}) {
      const button = h('button', ['btn', opts.variant, opts.size].filter(Boolean).join(' '), label);
      button.type = 'button';
      if (opts.onClick) button.addEventListener('click', opts.onClick);
      return button;
    },
    input(opts = {}) {
      const input = h('input');
      input.type = opts.type ?? 'text';
      input.placeholder = opts.placeholder ?? '';
      return field(input, opts);
    },
    select(opts = {}) {
      const el = h('select');
      for (const item of opts.options ?? []) {
        const { label, value } = typeof item === 'string' ? { value: item, label: item } : item;
        el.add(new Option(label ?? value, value));
      }
      return field(el, opts);
    },
    checkbox(label, opts = {}) {
      const el = h('label', 'check');
      const input = h('input');
      input.type = 'checkbox';
      input.checked = !!opts.checked;
      input.disabled = !!opts.disabled;
      el.title = opts.title ?? '';
      el.append(input, label);
      input.addEventListener('change', () => opts.onChange?.(input.checked));
      return { el, input, get checked() { return input.checked; }, setChecked(value) { input.checked = value; } };
    },
    segmented(items, opts = {}) {
      const el = h('div', 'segwrap ' + (opts.size ?? ''));
      let current = '';
      function setValue(value: string) {
        current = value;
        for (const btn of el.querySelectorAll('button')) {
          btn.classList.toggle('active', btn.value === current);
          btn.setAttribute('aria-pressed', String(btn.value === current));
        }
      }
      for (const item of items) {
        const { label, value } = typeof item === 'string' ? { value: item, label: item } : item;
        const button = h('button', 'seg', label ?? value);
        button.type = 'button';
        button.value = value;
        button.addEventListener('click', () => {
          if (current === value) return;
          setValue(value);
          opts.onSelect?.(value);
        });
        el.append(button);
      }
      setValue(opts.value ?? '');
      return { el, get value() { return current; }, setValue };
    },
    section(title, description) {
      const section = h('div', 'section');
      section.append(h('strong', null, title));
      if (description) section.append(h('span', null, description));
      return section;
    },
    placeholder: text => h('div', 'placeholder', text),
    chip: (text, tone) => h('span', 'chip ' + (tone ?? ''), text),
    pill: (text, tone) => h('span', 'pill ' + (tone ?? ''), text),
    msgline: (text, bad) => h('div', bad ? 'msgline bad' : 'msgline', text),
    kv(rows) {
      const table = h('table', 'kv');
      for (const { k, v } of rows) {
        const row = table.insertRow();
        row.append(h('th', null, k));
        row.insertCell().append(v instanceof HTMLElement ? v : String(v ?? '—'));
      }
      return table;
    },
    fmt: {
      count: n => n == null ? '—' : n.toLocaleString(s.locale),
      bytes: n => n == null ? '—' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB'
        : n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B',
    },
    toast(text, tone) {
      liveToast?.dispose();
      const el = h('div', 'toast ' + (tone ?? ''), text);
      el.setAttribute('role', 'status');
      (document.querySelector('dialog[open]:last-of-type') ?? document.body).append(el);
      const dispose = () => { el.remove(); signal.removeEventListener('abort', dispose); };
      signal.addEventListener('abort', dispose, { once: true });
      timeout(dispose, 2700);
      return liveToast = { dispose };
    },
    drawer(title, body) {
      const dialog = h('dialog', 'drawer');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-label', title || s.brandName);
      const header = h('div', 'drawer-title');
      const dispose = () => {
        if (dialog.open) dialog.close();
        dialog.remove();
        signal.removeEventListener('abort', dispose);
      };
      header.append(h('strong', null, title), ui.button(s.closeModal, { size: 'sm', onClick: dispose }));
      dialog.append(header, typeof body === 'string' ? h('pre', 'mono', body) : body);
      dialog.addEventListener('close', dispose, { once: true });
      dialog.addEventListener('click', event => {
        const rect = dialog.getBoundingClientRect();
        if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom)) dispose();
      });
      if (!signal.aborted) {
        signal.addEventListener('abort', dispose, { once: true });
        document.body.append(dialog);
        dialog.showModal();
      }
      return { dispose };
    },
    lightbox(src, alt = '') {
      const img = h('img', 'zoom');
      img.alt = alt;
      img.src = src;
      const handle = ui.drawer(alt, img);
      img.addEventListener('click', handle.dispose);
      return handle;
    },
    copyButton(text, opts = {}) {
      const label = opts.label ?? (language.startsWith('zh') ? '复制' : 'Copy');
      return ui.button(label, { variant: opts.variant, size: opts.size ?? 'sm', async onClick() {
        const content = typeof text === 'string' ? text : text();
        try {
          await navigator.clipboard.writeText(content);
          ui.toast(opts.okText ?? (language.startsWith('zh') ? '已复制' : 'Copied'));
        } catch { ui.drawer(label, content); }
      } });
    },
    disable(...els) {
      const prior = new Map<{ disabled: boolean }, boolean>();
      for (const el of els) if (el && !prior.has(el)) { prior.set(el, el.disabled); el.disabled = true; }
      return { dispose() { for (const [el, value] of prior) el.disabled = value; prior.clear(); } };
    },
    confirm: async opts => !signal.aborted && window.confirm([opts.title, opts.body].filter(Boolean).join('\n')),
    busy: (title, text) => ui.drawer(title, text ?? ''),
  };

  return {
    root, language, signal, ui, timeout, own, invoke, standalone: session ? 'overlay' : embedded ? 'file' : 'web',
    memo: {
      get<T>(key: string, fallback: T): T {
        if (memory.has(key)) return memory.get(key) as T;
        try { return JSON.parse(localStorage.getItem('compass:' + key) ?? 'null') ?? fallback; }
        catch { return fallback; }
      },
      set(key, value) {
        memory.set(key, value);
        if (key.startsWith('complete-market') || key.startsWith('ranking-')) return;
        try { localStorage.setItem('compass:' + key, JSON.stringify(value)); } catch { /* ephemeral view */ }
      },
    },
  };
}
