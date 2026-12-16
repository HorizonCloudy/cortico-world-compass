import { approvedMedia } from '../compass/showcase.ts';
import type { CompassContext } from './context.ts';
import { externalLink } from './helpers.ts';
import { svgIcon } from './icons.ts';
import type { ShowcaseCopy } from './showcase-copy.ts';

const embedded = new WeakMap<Document, Record<string, string>>();
export function pictureSrc(ctx: CompassContext, url: string) {
  if (ctx.standalone !== 'file') return url;
  const doc = ctx.root.ownerDocument;
  let cache = embedded.get(doc);
  if (!cache) {
    cache = JSON.parse(doc.getElementById('compass-media')?.textContent ?? '{}') as Record<string, string>;
    embedded.set(doc, cache);
  }
  const src = cache[url];
  return src && /^data:image\/(?:png|jpeg|webp);base64,/i.test(src) ? src : null;
}

export function photo(ctx: CompassContext, url: string, name: string, copy: ShowcaseCopy, eager = false) {
  const frame = ctx.ui.h('span', 'un-cmp-photo');
  const src = pictureSrc(ctx, url);
  const unavailable = () => frame.replaceChildren(ctx.ui.h('span', 'un-cmp-photo-error', copy.unavailable));
  if (src) {
    const img = ctx.ui.h('img');
    img.alt = name;
    img.referrerPolicy = 'no-referrer';
    img.loading = eager ? 'eager' : 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', unavailable, { once: true });
    img.addEventListener('load', () => {
      if (!frame.closest('.un-cmp-visual') || !img.naturalHeight) return;
      const ratio = img.naturalWidth / img.naturalHeight;
      if (ratio >= 1.5 && ratio <= 2.2) frame.classList.add('is-landscape');
      else {
        const backdrop = img.cloneNode(false) as HTMLImageElement;
        backdrop.className = 'un-cmp-photo-halo';
        backdrop.alt = '';
        backdrop.setAttribute('aria-hidden', 'true');
        frame.prepend(backdrop);
      }
    }, { once: true });
    img.src = src;
    frame.append(img);
  } else unavailable();
  return frame;
}

function viewer(ctx: CompassContext, copy: ShowcaseCopy, title: string) {
  const doc = ctx.root.ownerDocument;
  const dialog = doc.createElement('dialog');
  dialog.className = 'un-cmp-viewer';
  dialog.setAttribute('aria-label', title);
  const head = ctx.ui.h('div', 'un-cmp-viewer-head');
  const counter = ctx.ui.h('span', 'un-cmp-frame-index');
  counter.setAttribute('aria-live', 'polite');
  const close = ctx.ui.h('button', 'un-cmp-frame-action');
  close.type = 'button';
  close.setAttribute('aria-label', copy.close);
  close.append(svgIcon(doc, 'x-circle', 28));
  const canvas = ctx.ui.h('div', 'un-cmp-frame');
  head.append(ctx.ui.h('strong', null, title), counter, close);
  dialog.append(head, canvas);
  const teardown = new AbortController();
  function dispose() {
    if (teardown.signal.aborted) return;
    teardown.abort();
    const video = dialog.querySelector('video');
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    if (dialog.open) dialog.close();
    dialog.remove();
  }
  close.addEventListener('click', dispose);
  dialog.addEventListener('close', dispose);
  dialog.addEventListener('click', event => { if (event.target === dialog) dispose(); });
  ctx.signal.addEventListener('abort', dispose, { once: true, signal: teardown.signal });
  ctx.root.append(dialog);
  dialog.showModal();
  return { dialog, canvas, counter, signal: teardown.signal };
}

export function openPhotos(ctx: CompassContext, copy: ShowcaseCopy, name: string, images: string[], index = 0) {
  if (ctx.signal.aborted || !images.length) return;
  const { dialog, canvas, counter } = viewer(ctx, copy, name);
  const slide = (delta: number) => {
    index = (index + delta + images.length) % images.length;
    canvas.replaceChildren(photo(ctx, images[index], name + ' ' + (index + 1), copy, true));
    counter.textContent = (index + 1) + ' / ' + images.length;
  };
  slide(0);
  if (images.length === 1) return;
  for (const d of [-1, 1]) {
    const button = ctx.ui.h('button', 'un-cmp-frame-action ' + (d < 0 ? 'is-prev' : 'is-next'));
    button.type = 'button';
    button.setAttribute('aria-label', d < 0 ? copy.prevImage : copy.nextImage);
    button.append(svgIcon(ctx.root.ownerDocument, d < 0 ? 'caret-left' : 'caret-right', 26));
    button.addEventListener('click', () => slide(d));
    dialog.append(button);
  }
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      slide(event.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  let start: number | undefined;
  canvas.addEventListener('touchstart', e => { start = e.touches.length === 1 ? e.touches[0].clientX : undefined; }, { passive: true });
  canvas.addEventListener('touchend', e => {
    if (start === undefined || !e.changedTouches.length) return;
    const delta = start - e.changedTouches[0].clientX;
    if (Math.abs(delta) > 65) slide(Math.sign(delta));
    start = undefined;
  }, { passive: true });
}

// Only user interaction can open a player. Hosts may further restrict media-src.
export function videoAction(ctx: CompassContext, copy: ShowcaseCopy, name: string, url: string) {
  const doc = ctx.root.ownerDocument;
  const cls = 'un-cmp-film-action';
  if (!approvedMedia(url, 'video')) return externalLink(ctx, copy.video + ' · ' + new URL(url).hostname.replace(/^www\./, ''), url,
    { cls, icon: 'arrow-square-out', title: copy.external });
  const button = ctx.ui.h('button', cls, '▶  ' + copy.play);
  button.type = 'button';
  button.addEventListener('click', () => {
    if (ctx.signal.aborted) return;
    const { dialog, canvas, signal } = viewer(ctx, copy, name);
    const link = externalLink(ctx, copy.external, url, { cls, icon: 'arrow-square-out' });
    const error = ctx.ui.h('p', 'un-cmp-play-error', copy.videoError);
    error.hidden = true;
    dialog.append(error, link);
    const video = doc.createElement('video');
    video.controls = true;
    video.playsInline = true;
    video.preload = 'none';
    video.addEventListener('error', () => { if (!signal.aborted) error.hidden = false; }, { signal });
    doc.addEventListener('visibilitychange', () => { if (doc.hidden) video.pause(); }, { signal });
    canvas.append(video);
    video.src = url;
    void video.play().catch(() => { if (!signal.aborted && video.error) error.hidden = false; });
  });
  return button;
}
