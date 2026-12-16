import { key } from '../compass/catalog-index.ts';
import { exhibits, fetchShowcase, packagedShowcase, type Exhibit } from '../compass/showcase.ts';
import type { Package } from '../compass/types.ts';
import { classifyPackage } from './catalog-view.ts';
import type { CompassContext } from './context.ts';
import { authorOf } from './helpers.ts';
import { getPanelStrings } from './i18n.ts';
import { svgIcon } from './icons.ts';
import { showcaseCopy } from './showcase-copy.ts';
import { openPhotos, photo, videoAction } from './showcase-media.ts';
import { submitStory } from './showcase-submit.ts';

type Callbacks = {
  open(pkg: Package): void;
  bookmarks(pkg: Package): HTMLElement;
  redraw(): void;
};

export function createDiscover(ctx: CompassContext, actions: Callbacks) {
  const strings = getPanelStrings(ctx.language);
  const copy = showcaseCopy(strings.lang);
  const doc = ctx.root.ownerDocument;
  const { h } = ctx.ui;
  let feed = packagedShowcase;
  let nextFetch = 0, unavailable = false, initialized = ctx.standalone === 'file';
  let current = '', filter = '', query = '', visible = 9;
  function refresh() {
    if (ctx.standalone === 'file' || Date.now() < nextFetch) return;
    nextFetch = Date.now() + 3600000;
    void fetchShowcase(ctx.signal).then(next => {
      if (ctx.signal.aborted) return;
      const changed = !initialized || unavailable || JSON.stringify(next) !== JSON.stringify(feed);
      initialized = true;
      feed = next;
      unavailable = false;
      if (changed) actions.redraw();
    }).catch(() => {
      if (ctx.signal.aborted) return;
      initialized = true;
      nextFetch = Date.now() + 300000;
      if (!unavailable) { unavailable = true; actions.redraw(); }
    });
  }
  function button(cls: string, label: string, click: () => void) {
    const node = h('button', cls, label);
    node.type = 'button';
    node.addEventListener('click', click);
    return node;
  }
  const category = (pkg: Package) => strings.categoryNames[classifyPackage(pkg)];
  function visual(row: Exhibit, large: boolean) {
    const { pkg, images, submission } = row;
    if (!images.length && submission?.video) {
      const panel = h('div', 'un-cmp-visual is-film');
      panel.append(svgIcon(doc, 'sparkle', 50), h('strong', null, pkg.name), videoAction(ctx, copy, pkg.name, submission.video));
      return panel;
    }
    const el = button('un-cmp-visual', '', () => openPhotos(ctx, copy, pkg.name, images));
    el.setAttribute('aria-label', copy.view + ' · ' + pkg.name);
    el.append(photo(ctx, images[0], pkg.name, copy, large));
    const count = h('span', 'un-cmp-photo-count', copy.photo(images.length));
    count.prepend(svgIcon(doc, 'stack', 15));
    el.append(count);
    return el;
  }

  function story(row: Exhibit, large: boolean) {
    const { pkg, submission } = row;
    const card = h('article', large ? 'un-cmp-story is-lead' : 'un-cmp-story');
    card.dataset.pkg = pkg.id;
    const text = h('div', 'un-cmp-story-copy');
    const overline = h('div', 'un-cmp-kicker');
    overline.append(h('span', null, submission ? copy.creator : copy.market), h('span', null, category(pkg)));
    const title = button('un-cmp-story-title', submission?.headline ?? pkg.name, () => actions.open(pkg));
    const byline = h('div', 'un-cmp-byline', [submission && pkg.name, authorOf(pkg), 'v' + pkg.version].filter(Boolean).join('  ·  '));
    const summary = h('p', 'un-cmp-story-intro', row.summary);
    const controls = h('div', 'un-cmp-story-actions');
    controls.append(button('un-cmp-story-open', copy.open, () => actions.open(pkg)));
    if (submission?.video && row.images.length) controls.append(videoAction(ctx, copy, pkg.name, submission.video));
    controls.append(actions.bookmarks(pkg));
    text.append(overline, title, byline, summary, controls);
    card.append(visual(row, large), text);
    return card;
  }

  function render(target: HTMLElement, pool: readonly Package[], catalog: readonly Package[]) {
    refresh();
    // On first open, resolve any new takedowns before dispatching image requests.
    if (!initialized) {
      target.append(ctx.ui.placeholder(strings.loadingSnapshot));
      return;
    }
    const needle = key(query);
    const rows = exhibits(pool, feed).filter(({ pkg, submission, summary }) => !needle ||
      key([pkg.id, pkg.name, authorOf(pkg), submission?.headline ?? '', summary].join(' ')).includes(needle));
    const top = h('div', 'un-cmp-showcase-top');
    const label = h('div', 'un-cmp-showcase-label');
    label.append(h('h2', null, copy.title), h('span', 'un-cmp-muted', copy.count(rows.length)));
    const submit = button('un-cmp-submit-link', copy.submit, () => submitStory(ctx, copy, catalog));
    submit.prepend(svgIcon(doc, 'sparkle', 16));
    top.append(label, submit);
    const page = h('div', 'un-cmp-showcase');
    page.append(top);
    target.append(page);
    if (!rows.length) {
      page.append(ctx.ui.placeholder(copy.noContent));
    } else {
      // An editorial feature slot, not a popularity score. Verified creator stories go
      // first, then larger galleries. Every extension appears once per view.
      const leads = [...rows].sort((a,b) => Number(!!b.submission) - Number(!!a.submission)
        || b.images.length - a.images.length || a.pkg.id.localeCompare(b.pkg.id));
      const choices = new Map([['', copy.allTypes]]);
      if (rows.some(r => r.submission)) choices.set('$creator', copy.creator);
      if (rows.some(r => r.submission?.video)) choices.set('$video', copy.videos);
      for (const { pkg } of rows) choices.set(classifyPackage(pkg), category(pkg));
      if (!choices.has(filter)) filter = '';
      const sub = h('div', 'un-cmp-showcase-top is-small');
      const heading = h('h3');
      const select = h('select', 'un-cmp-showcase-type');
      select.setAttribute('aria-label', copy.allTypes);
      for (const [value, name] of choices) {
        const option = h('option', null, name);
        option.value = value;
        select.append(option);
      }
      select.value = filter;
      const hero = h('section', 'un-cmp-feature');
      const frame = h('div', 'un-cmp-feature-slide');
      frame.setAttribute('aria-live', 'polite');
      const nav = h('div', 'un-cmp-feature-nav');
      const position = h('span', 'un-cmp-frame-index');
      const grid = h('div', 'un-cmp-story-grid');
      const more = button('un-cmp-show-more', copy.load, () => {
        const start = visible;
        visible += 9;
        renderGrid();
        grid.children[start]?.querySelector('button')?.focus({ preventScroll: true });
      });
      function renderGrid() {
        const matches = rows.filter(({pkg, submission}) => filter === '$video' ? !!submission?.video
          : filter === '$creator' ? !!submission : filter ? filter === classifyPackage(pkg) : pkg.id !== current);
        matches.sort((a, b) => Number(!!b.submission) - Number(!!a.submission)
          || (b.pkg.metadata?.published ?? '').localeCompare(a.pkg.metadata?.published ?? '') || a.pkg.id.localeCompare(b.pkg.id));
        hero.hidden = !!filter;
        heading.textContent = filter ? copy.all : copy.more;
        sub.hidden = rows.length < 2 && !filter;
        grid.replaceChildren(...matches.slice(0, visible).map(row => story(row, false)));
        grid.hidden = !matches.length;
        more.hidden = matches.length <= visible;
      }
      function slide(step: number) {
        const active = Math.max(0, leads.findIndex(r => r.pkg.id === current));
        const i = (active + step + leads.length) % leads.length;
        current = leads[i].pkg.id;
        frame.replaceChildren(story(leads[i], true));
        position.textContent = (i + 1) + ' / ' + leads.length;
        renderGrid();
      }
      if (leads.length > 1) {
        for (const d of [-1, 1]) {
          const arrow = button('un-cmp-story-arrow', '', () => slide(d));
          arrow.setAttribute('aria-label', d < 0 ? copy.previous : copy.next);
          arrow.append(svgIcon(doc, d < 0 ? 'caret-left' : 'caret-right', 17));
          nav.append(arrow);
          if (d < 0) nav.append(position);
        }
        hero.addEventListener('keydown', e => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            slide(e.key === 'ArrowLeft' ? -1 : 1);
            nav.querySelector('button')?.focus({ preventScroll: true });
          }
        });
      }
      select.addEventListener('change', () => {
        filter = select.value;
        visible = 9;
        renderGrid();
      });
      hero.append(frame, nav);
      sub.append(heading, select);
      page.append(hero, sub, grid, more);
      slide(0);
    }
    const source = h('p', 'un-cmp-muted un-cmp-story-source', copy.source);
    if (unavailable) source.append(h('span', null, ' · ' + copy.offline));
    page.append(source);
  }
  return {
    copy, render, get query() { return query; }, get feed() { return feed; },
    search(text: string) { query = text; filter = ''; current = ''; visible = 9; },
  };
}
