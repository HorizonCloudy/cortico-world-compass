import { exhibits, readSubmission, requireListing, SUBMIT_URL } from '../compass/showcase.ts';
import { key } from '../compass/catalog-index.ts';
import { retired } from '../compass/search.ts';
import type { Package } from '../compass/types.ts';
import { externalLink } from './helpers.ts';
import type { CompassContext } from './context.ts';
import type { ShowcaseCopy } from './showcase-copy.ts';
import { openPhotos, photo, pictureSrc, videoAction } from './showcase-media.ts';

// Nothing on this form can publish or mutate the live manifest. Even the public issue
// link contains no user input: submission is a separate action on the author's account.
export function submitStory(ctx: CompassContext, s: ShowcaseCopy, catalog: readonly Package[]) {
  const { h } = ctx.ui;
  const list = catalog.filter(p => !retired(p)).sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const form = h('div', 'un-cmp-drawer un-cmp-submit');
  const finder = h('input');
  finder.type = 'search';
  finder.placeholder = s.hintPackage;
  finder.setAttribute('aria-label', s.hintPackage);
  const select = h('select');
  select.setAttribute('aria-label', s.fieldPackage);
  const description = h('p', 'un-cmp-muted');
  function info() {
    const pkg = list.find(p => p.id === select.value);
    const number = pkg && exhibits([pkg], { schema: 1, entries: [], hidden: [] })[0]?.images.length;
    description.textContent = pkg ? pkg.id + (number ? ' · ' + s.market + ' ' + number : '') : '';
  }
  function filter() {
    const needle = key(finder.value);
    const matches = list.filter(p => key(p.name + ' ' + p.id).includes(needle));
    const placeholder = h('option', null, s.fieldPackage);
    placeholder.value = '';
    select.replaceChildren(placeholder);
    for (const pkg of matches) {
      const option = h('option', null, pkg.name + ' · ' + pkg.id);
      option.value = pkg.id;
      select.append(option);
    }
    if (matches.length === 1) select.value = matches[0].id;
    else if (matches.some(pkg => pkg.id === needle)) select.value = needle;
    info();
  }
  filter();
  finder.addEventListener('input', filter);
  select.addEventListener('change', info);
  const field = (text: string, control: HTMLElement) => {
    const label = h('label');
    label.append(h('span', null, text), control);
    return label;
  };
  const headline = h('input');
  headline.maxLength = 36;
  const summary = h('textarea');
  summary.rows = 3;
  summary.maxLength = 160;
  const images = h('textarea');
  images.rows = 2;
  images.maxLength = 2600;
  images.placeholder = 'https://github.com/…/blob/…/cover.webp';
  const video = h('input');
  video.type = 'url';
  video.maxLength = 500;
  video.placeholder = 'https://www.bilibili.com/video/…';
  const result = h('div', 'un-cmp-draft');
  result.setAttribute('aria-live', 'polite');
  const action = ctx.ui.button(s.preview, { onClick: () => {
    result.replaceChildren();
    try {
      const entry = readSubmission({
        id: select.value, headline: headline.value, summary: summary.value,
        images: images.value.split(/\r?\n/).map(url => url.trim()).filter(Boolean),
        ...(video.value.trim() ? { video: video.value.trim() } : {}),
      });
      const pkg = requireListing(entry, list);
      const preview = exhibits([pkg], { schema: 1, entries: [entry], hidden: [] })[0];
      const badge = h('strong', null, s.draft + ' · ' + pkg.name);
      result.append(badge);
      if (preview.images.length) {
        const view = h('button', 'un-cmp-visual');
        view.type = 'button';
        view.setAttribute('aria-label', s.view);
        view.append(photo(ctx, preview.images[0], pkg.name, s, true), h('span', 'un-cmp-photo-count', s.photo(preview.images.length)));
        view.addEventListener('click', () => openPhotos(ctx, s, pkg.name, preview.images));
        result.append(view);
        if (ctx.standalone === 'file') for (const [i, url] of entry.images.entries()) {
          if (!pictureSrc(ctx, url)) result.append(externalLink(ctx, s.view + ' ' + (i + 1) + ' · GitHub', url,
            { icon: 'arrow-square-out' }));
        }
      }
      result.append(h('strong', 'un-cmp-draft-title', entry.headline), h('p', null, entry.summary));
      if (entry.video) result.append(videoAction(ctx, s, pkg.name, entry.video));
      const actions = h('div', 'un-cmp-story-actions');
      const payload = JSON.stringify(entry, null, 2);
      actions.append(ctx.ui.copyButton(payload, { label: s.copy }),
        externalLink(ctx, s.issue, SUBMIT_URL + '?title=' + encodeURIComponent('[发现投稿] ' + pkg.id), { icon: 'arrow-square-out', cls: 'un-cmp-link-pill' }));
      const manual = h('details');
      manual.append(h('summary', null, 'JSON'), h('pre', null, payload));
      result.append(actions, manual);
    } catch (error) {
      result.append(h('p', 'un-cmp-form-error', error instanceof Error ? error.message : String(error)));
    }
    result.scrollIntoView({ block: 'nearest' });
  } });
  form.append(h('p', 'un-cmp-muted', s.review), field(s.fieldPackage, finder), select, description,
    field(s.headline + ' · 36', headline), field(s.summary + ' · 160', summary), h('p', 'un-cmp-muted', s.media),
    field(s.images, images), field(s.url, video), action, result);
  for (const event of ['input', 'change']) form.addEventListener(event, () => result.replaceChildren());
  ctx.ui.drawer(s.submit, form);
}
