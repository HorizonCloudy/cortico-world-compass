import { exhibits, type Showcase } from '../compass/showcase.ts';
import { showcaseCopy } from './showcase-copy.ts';
import { openPhotos, pictureSrc, videoAction } from './showcase-media.ts';
import type { CompassContext } from './context.ts';
import type { Disposable, WebUiKvRow } from 'cortico/web/shared/client-panel.ts';
import { isInstallableKind } from '../compass/install.ts';
import { receipt } from '../compass/search.ts';
import type { DiscussionComment, Package, Release } from '../compass/types.ts';
import { translateToChinese } from '../web/translate.ts';
import {
  classifyPackage,
  extractOfficialTags,
  resolveOsCompat,
  summarizeContext,
} from './catalog-view.ts';
import {
  authorOf,
  conflictReportUrl,
  externalLink,
  isSafeHttpsUrl,
  isValidNpmArchive,
  type CompassServices,
  type Entry,
} from './helpers.ts';
import { formatOsLabel } from './i18n.ts';
import { svgIcon } from './icons.ts';
import { CATEGORY_META, syncHostAccentContrast } from './theme.ts';

export interface DrawerCallbacks {
  onOpenExtension(next: Entry): void;
  onDismiss?(): void;
  onOpenAuthor(author: string): void;
  onToggleCompare(pkgId: string): boolean;
  isInCompare(pkgId: string): boolean;
  onInstalledChange(): void;
  libraryControls(item: Entry): HTMLElement;
  showcase?: Showcase;
}

export function openExtensionDrawer(
  ctx: CompassContext,
  services: CompassServices,
  item: Entry,
  callbacks: DrawerCallbacks,
): { handle: Disposable; rootEl: HTMLDivElement } {
  const doc = ctx.root.ownerDocument;
  const s = services.getStrings();
  const isZh = services.isZh();
  const catalog = services.getCatalog();
  const platform = services.getPlatform();
  const rawPkg = catalog?.packages.find((p) => p.id === item.id);
  const formatNum = new Intl.NumberFormat(s.locale);

  const drawerAc = new AbortController();
  ctx.signal.addEventListener('abort', () => drawerAc.abort(), { once: true, signal: drawerAc.signal });
  const signal = drawerAc.signal;

  const wrap = ctx.ui.h('div', 'un-cmp-drawer');
  syncHostAccentContrast(doc, wrap);

  let drawerHandle: Disposable | null = null;
  const closeDrawer = () => {
    drawerAc.abort();
    drawerHandle?.dispose();
  };

  const sec = rawPkg ? classifyPackage(rawPkg) : 'daily';
  const secMeta = CATEGORY_META[sec];
  const osCompat = rawPkg
    ? resolveOsCompat(rawPkg, platform)
    : { allowed: item.compatibility.allowed, restricted: !item.compatibility.allowed, included: null, excluded: [] };
  const osText = formatOsLabel(osCompat, s);
  const contextFp = rawPkg ? summarizeContext(rawPkg) : { tier: null, chars: item.context.chars, tools: item.context.tools };

  // --- 1. Identity Header + Primary Actions ---
  const heroRow = ctx.ui.h('div', 'un-cmp-drawer-head');
  const iconBox = ctx.ui.h('div', 'un-cmp-drawer-icon');
  iconBox.dataset.tone = secMeta.tone;
  iconBox.setAttribute('aria-hidden', 'true');
  const fallbackIcon = svgIcon(doc, secMeta.icon, 24);
  iconBox.append(fallbackIcon);
  if (isSafeHttpsUrl(item.sources.icon)) {
    const img = ctx.ui.h('img', 'un-cmp-ext-img');
    img.src = item.sources.icon;
    img.alt = '';
    img.addEventListener('load', () => fallbackIcon.remove(), { once: true, signal });
    img.addEventListener('error', () => img.remove(), { once: true, signal });
    iconBox.append(img);
  }

  const ident = ctx.ui.h('div', 'un-cmp-drawer-ident');
  const idRow = ctx.ui.h('div', 'un-cmp-drawer-idrow');
  idRow.append(
    ctx.ui.h('code', 'un-cmp-pkg-code un-cmp-num', `${item.id}@${item.version}`),
    ctx.ui.copyButton(item.id, { size: 'sm', okText: s.copiedPackageId(item.id) }),
  );
  const catPill = ctx.ui.h('span', 'un-cmp-tone-pill');
  catPill.dataset.tone = secMeta.tone;
  catPill.append(svgIcon(doc, secMeta.icon, 12), ctx.ui.h('span', null, s.categoryNames[sec]));
  idRow.append(catPill);
  if (rawPkg?.kind) idRow.append(ctx.ui.pill(s.kindLabels[rawPkg.kind] ?? rawPkg.kind, 'plain'));
  if (item.score.official) idRow.append(ctx.ui.pill(s.officialPill, 'on'));
  if (item.score.certified) idRow.append(ctx.ui.pill(s.certifiedPill, 'on'));
  ident.append(idRow);

  const actionRow = ctx.ui.h('div', 'un-cmp-drawer-actions');
  const deprecated = item.signals.some((sg) => sg.label === '已弃用');
  const replacementSig = item.signals.find((sg) => sg.label === '官方指定替代');
  const replacementPkg = replacementSig && catalog?.packages.find((p) => p.id === replacementSig.evidence && p.id !== item.id);

  if (deprecated || replacementSig) {
    if (replacementPkg) {
      const repBtn = ctx.ui.button(s.viewReplacement, {
        variant: 'primary',
        size: 'sm',
        onClick: () => {
          closeDrawer();
          callbacks.onOpenExtension(receipt(replacementPkg, platform));
        },
      });
      repBtn.title = replacementPkg.name;
      actionRow.append(repBtn);
    }
  } else if (services.canInstall && isInstallableKind(rawPkg?.kind)) {
    const alreadyInstalled = services.isInstalled(item.id, item.version);
    const installBtn = ctx.ui.button(alreadyInstalled ? s.installedLabel : s.installToCoo, {
      variant: 'primary',
      size: 'sm',
      onClick: async () => {
        const ok = await services.installPackage(item, item.version, installBtn);
        if (ok && !signal.aborted) {
          installBtn.textContent = s.installedLabel;
          installBtn.disabled = true;
          callbacks.onInstalledChange();
        }
      },
    });
    if (alreadyInstalled) installBtn.disabled = true;
    actionRow.append(installBtn);
  }

  actionRow.append(callbacks.libraryControls(item));

  // Compare toggle inside drawer
  if (rawPkg) {
    const compareBtn = ctx.ui.button('', { size: 'sm' });
    compareBtn.classList.add('un-cmp-drawer-cmp-btn');
    const syncCmpBtn = () => {
      const selected = callbacks.isInCompare(item.id);
      compareBtn.classList.toggle('is-active', selected);
      compareBtn.replaceChildren(
        svgIcon(doc, selected ? 'check' : 'scales', 14),
        ctx.ui.h('span', null, selected ? s.inCompare : s.addToCompare),
      );
    };
    syncCmpBtn();
    compareBtn.addEventListener('click', () => {
      callbacks.onToggleCompare(item.id);
      syncCmpBtn();
    }, { signal });
    actionRow.append(compareBtn);
  }

  const extLinks = ctx.ui.h('div', 'un-cmp-drawer-links');
  extLinks.append(
    externalLink(ctx, 'npm', item.sources.npm, { cls: 'un-cmp-link-pill', icon: 'arrow-square-out' }),
    externalLink(ctx, s.linkOfficialDescribe, item.sources.market, { cls: 'un-cmp-link-pill', icon: 'arrow-square-out' }),
  );
  if (item.metadata?.repository && isSafeHttpsUrl(item.metadata.repository)) {
    extLinks.append(externalLink(ctx, s.sourceRepoLink, item.metadata.repository, { cls: 'un-cmp-link-pill', icon: 'arrow-square-out' }));
  }
  if (item.sources.changelog) {
    extLinks.append(externalLink(ctx, s.linkChangelog, item.sources.changelog, { cls: 'un-cmp-link-pill', icon: 'arrow-square-out' }));
  }
  const reportHref = conflictReportUrl(item, platform);
  if (reportHref) {
    extLinks.append(externalLink(ctx, s.reportIssue, reportHref, { cls: 'un-cmp-link-pill', icon: 'warning' }));
  }
  ident.append(actionRow, extLinks);
  heroRow.append(iconBox, ident);
  wrap.append(heroRow);

  // --- 2. Executive 4-Metric Fact Grid (Verifiable Hard Facts, Zero "Unverified" Spam) ---
  const factGrid = ctx.ui.h('div', 'un-cmp-fact-grid');
  const addFact = (label: string, value: string, tone?: 'ok' | 'warn' | 'danger' | 'accent') => {
    const tile = ctx.ui.h('div', 'un-cmp-fact-tile');
    tile.append(
      ctx.ui.h('div', 'un-cmp-fact-k', label),
      ctx.ui.h('div', `un-cmp-fact-v un-cmp-num${tone ? ` is-${tone}` : ''}`, value),
    );
    factGrid.append(tile);
  };
  addFact(
    s.metricDownloads,
    item.score.downloads != null ? formatNum.format(item.score.downloads) : '—',
    (item.score.downloads ?? 0) > 0 ? 'accent' : undefined,
  );
  addFact(
    s.metricTools,
    contextFp.tools != null ? s.toolsCountValue(contextFp.tools) : '—',
  );
  addFact(
    s.metricContext,
    contextFp.tier === 'light'
      ? s.contextLight
      : contextFp.tier === 'medium'
        ? s.contextMedium
        : contextFp.tier === 'heavy'
          ? s.contextHeavy
          : '—',
    contextFp.tier === 'light' ? 'ok' : contextFp.tier === 'heavy' ? 'warn' : undefined,
  );
  addFact(
    s.metricPlatform,
    osText,
    !osCompat.allowed ? 'danger' : osCompat.restricted ? 'warn' : 'ok',
  );
  wrap.append(factGrid);
  const { toolTokens, envPromptTokens } = rawPkg?.context ?? {};
  if (toolTokens != null && envPromptTokens != null) {
    wrap.append(ctx.ui.h('p', 'un-cmp-muted', isZh
      ? '官方估算 · 工具定义 ' + toolTokens + ' + 环境提示词 ' + envPromptTokens + ' ≈ ' + (toolTokens + envPromptTokens) + ' tokens。实际用量由宿主和模型决定。'
      : 'Estimated · Tools ' + toolTokens + ' + environment prompt ' + envPromptTokens + ' ≈ ' + (toolTokens + envPromptTokens) + ' tokens. Actual use varies.'));
  }

  // Author & Community one-line bar
  const subInfo = ctx.ui.h('div', 'un-cmp-drawer-subinfo');
  const authorName = authorOf(item);
  if (authorName) {
    const authorBtn = ctx.ui.h('button', 'un-cmp-author-btn');
    authorBtn.type = 'button';
    authorBtn.append(svgIcon(doc, 'user', 13), ctx.ui.h('span', null, authorName));
    authorBtn.addEventListener('click', () => {
      closeDrawer();
      callbacks.onOpenAuthor(authorName);
    }, { signal });
    subInfo.append(authorBtn);
  }
  const pubDate = item.metadata?.published?.slice(0, 10);
  if (pubDate) subInfo.append(ctx.ui.h('span', 'un-cmp-muted un-cmp-num', `${s.fieldPublished} ${pubDate}`));
  if (item.score.up + item.score.down > 0 || (item.metadata?.comments ?? 0) > 0) {
    subInfo.append(ctx.ui.h('span', 'un-cmp-muted un-cmp-num', s.votesMeta(item.score.up, item.score.down, item.metadata?.comments ?? 0)));
  }
  if (subInfo.children.length > 0) wrap.append(subInfo);

  // --- 3. Semantic Alerts (Only when truly actionable) ---
  const alertsWrap = ctx.ui.h('div', 'un-cmp-drawer-alerts');
  if (deprecated || replacementSig) {
    const line = ctx.ui.h('div', 'un-cmp-alert is-danger');
    line.append(
      svgIcon(doc, 'warning', 15, 'un-cmp-ico'),
      ctx.ui.h('span', null, (deprecated ? s.deprecatedPill : s.supersededPill)
        + (replacementSig ? ` · ${s.replacementPrefix(replacementSig.evidence)}` : '')),
    );
    alertsWrap.append(line);
  }
  if (!osCompat.allowed) {
    const line = ctx.ui.h('div', 'un-cmp-alert is-danger');
    line.append(svgIcon(doc, 'warning', 15, 'un-cmp-ico'), ctx.ui.h('span', null, `${s.osIncompatibleTag} · ${osText}`));
    alertsWrap.append(line);
  }
  for (const sg of item.signals) {
    if (sg.label === '已弃用' || sg.label === '官方指定替代') continue;
    const row = ctx.ui.h('div', sg.penalty ? 'un-cmp-alert is-danger' : 'un-cmp-alert is-info');
    if (sg.penalty) row.append(svgIcon(doc, 'warning', 15, 'un-cmp-ico'));
    row.append(ctx.ui.h('span', null, `${sg.label} · ${sg.evidence}`));
    alertsWrap.append(row);
  }
  if (alertsWrap.children.length > 0) wrap.append(alertsWrap);

  // --- 4. Official TAGS.md Badges ---
  const officialTags = rawPkg ? extractOfficialTags(rawPkg) : [];
  if (officialTags.length > 0) {
    const tagRow = ctx.ui.h('div', 'un-cmp-chip-row');
    for (const tag of officialTags) {
      const cls = tag.severity === 'ok' ? 'is-ok' : tag.severity === 'warn' ? 'is-warn' : tag.severity === 'danger' ? 'is-danger' : '';
      tagRow.append(ctx.ui.h('span', `un-cmp-sem-pill ${cls}`.trim(), s.officialTagLabels[tag.id] ?? tag.id));
    }
    wrap.append(tagRow);
  }

  // --- 5. Description ---
  if (item.description) {
    const descBox = ctx.ui.h('div', 'un-cmp-drawer-desc');
    descBox.append(ctx.ui.h('p', 'un-cmp-desc-body', item.description));
    if (isZh && !item.descriptionLanguage?.startsWith('zh')) {
      void translateToChinese(item.description, item.descriptionLanguage).then((translated) => {
        if (signal.aborted || !translated) return;
        descBox.replaceChildren(
          ctx.ui.h('div', 'un-cmp-desc-note', s.zhTranslationLabel),
          ctx.ui.h('p', 'un-cmp-desc-body', translated),
        );
        const orig = ctx.ui.h('details', 'un-cmp-inline-fold');
        orig.append(ctx.ui.h('summary', null, s.viewOriginal), ctx.ui.h('p', 'un-cmp-desc-body is-orig', item.description));
        descBox.append(orig);
      });
    }
    wrap.append(descBox);
  }

  // --- 6. Use the same reviewed media and source policy as Discover. ---
  const exhibit = rawPkg ? exhibits([rawPkg], callbacks.showcase)[0] : undefined;
  const media = showcaseCopy(s.lang);
  if (exhibit?.submission) {
    const { headline, summary, video } = exhibit.submission;
    wrap.append(ctx.ui.section(media.creator, headline), ctx.ui.h('p', 'un-cmp-desc-body', summary));
    if (video) wrap.append(videoAction(ctx, media, item.name, video));
  }
  const screenshots = exhibit?.images ?? [];
  if (screenshots.length > 0) {
    wrap.append(ctx.ui.section(s.screenshotsHeading, s.zoomScreenshotTip));
    const gallery = ctx.ui.h('div', 'un-cmp-gallery');
    for (const [index, original] of screenshots.entries()) {
      const src = pictureSrc(ctx, original);
      if (!src) continue;
      const btn = ctx.ui.h('button', 'un-cmp-shot-btn');
      btn.type = 'button';
      btn.title = s.zoomScreenshotTip;
      btn.setAttribute('aria-label', s.screenshotAlt(item.name));
      const img = ctx.ui.h('img', 'un-cmp-shot-img');
      img.src = src;
      img.referrerPolicy = 'no-referrer';
      img.alt = s.screenshotAlt(item.name);
      img.loading = 'lazy';
      img.addEventListener('error', () => btn.remove(), { once: true, signal });
      btn.addEventListener('click', () => openPhotos(ctx, media, item.name, screenshots, index), { signal });
      btn.append(img);
      gallery.append(btn);
    }
    wrap.append(gallery);
  }

  // --- 7. Progressive Disclosure Folds (Collapsed by default) ---

  // 7a. Declared Tools (name + description!)
  const declaredTools = rawPkg?.tools ?? [];
  if (declaredTools.length > 0) {
    const toolsFold = ctx.ui.h('details', 'un-cmp-fold');
    toolsFold.append(ctx.ui.h('summary', null, s.declaredToolsHeading(declaredTools.length)));
    const toolsBody = ctx.ui.h('div', 'un-cmp-fold-body un-cmp-tools-list');
    for (const t of declaredTools) {
      const row = ctx.ui.h('div', 'un-cmp-tool-row');
      row.append(
        ctx.ui.h('code', 'un-cmp-tool-tag', t.name),
        ctx.ui.h('span', 'un-cmp-muted', t.description),
      );
      toolsBody.append(row);
    }
    toolsFold.append(toolsBody);
    wrap.append(toolsFold);
  }

  // 7b. Community Discussions (Lazy)
  wrap.append(buildDiscussionFold(ctx, services, item, signal));

  // 7c. Low-Frequency Package Metadata & Release History (Consolidated)
  wrap.append(buildMetaAndReleasesFold(ctx, services, item, rawPkg, osText, signal, callbacks));

  drawerHandle = ctx.ui.drawer(item.name, wrap);
  // The host drawer exposes disposal only. Watch its dialog for user dismissal.
  const dialog = wrap.closest('[role="dialog"]');
  if (dialog?.parentElement) {
    const observer = new MutationObserver(() => {
      if (dialog.isConnected) return;
      drawerAc.abort();
      if (!ctx.signal.aborted) callbacks.onDismiss?.();
    });
    observer.observe(dialog.parentElement, { childList: true });
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  }
  return { handle: { dispose: closeDrawer }, rootEl: wrap };
}

function buildMetaAndReleasesFold(
  ctx: CompassContext,
  services: CompassServices,
  item: Entry,
  rawPkg: Package | undefined,
  osText: string,
  signal: AbortSignal,
  callbacks: DrawerCallbacks,
): HTMLDetailsElement {
  const s = services.getStrings();
  const platform = services.getPlatform();
  const installable = services.canInstall && isInstallableKind(rawPkg?.kind);
  const meta = item.metadata;

  const fold = ctx.ui.h('details', 'un-cmp-fold');
  fold.append(ctx.ui.h('summary', null, s.moreMetaAndReleases));
  const body = ctx.ui.h('div', 'un-cmp-fold-body');

  const kvRows: WebUiKvRow[] = [
    { k: s.fieldVersion, v: item.version },
    { k: s.fieldSystem, v: osText },
    { k: s.fieldPublished, v: meta?.published?.slice(0, 10) ?? '—' },
    { k: s.fieldCreated, v: meta?.created?.slice(0, 10) ?? '—' },
    { k: s.fieldLicense, v: meta?.license ?? '—' },
    { k: s.fieldUnpackedSize, v: meta?.bytes != null ? ctx.ui.fmt.bytes(meta.bytes) : '—' },
    { k: s.fieldNode, v: meta?.node ?? '—' },
    { k: s.fieldMaintainers, v: meta?.maintainers?.join(s.listSeparator) || '—' },
    { k: s.fieldDependencies, v: meta?.dependencies ? (meta.dependencies.join(s.listSeparator) || s.noneValue) : '—' },
  ];
  body.append(ctx.ui.kv(kvRows));

  if (isValidNpmArchive(item.sources.archive)) {
    const dlBar = ctx.ui.h('div', 'un-cmp-drawer-actions');
    const dlBtn = ctx.ui.button(s.downloadExtension, {
      size: 'sm',
      onClick: () => {
        void services.downloadArchive(item.sources.archive!, dlBtn);
      },
    });
    dlBar.append(dlBtn);
    body.append(dlBar);
  }

  // Lazy release history sub-section
  const relWrap = ctx.ui.h('div', 'un-cmp-rel-section');
  body.append(relWrap);
  fold.append(body);

  let loaded = false;
  let reqSeq = 0;

  const renderRelease = (rel: Release) => {
    const row = ctx.ui.h('div', 'un-cmp-release-row');
    const info = ctx.ui.h('div', 'un-cmp-release-info');
    const top = ctx.ui.h('div', 'un-cmp-release-top');
    top.append(
      ctx.ui.h('code', 'un-cmp-num', rel.version),
      ctx.ui.h('span', 'un-cmp-muted un-cmp-num', rel.date?.slice(0, 10) ?? s.releaseDatePending),
    );
    if (rel.version === item.version) top.append(ctx.ui.pill(s.currentIndexedVersion, 'on'));
    if (rel.prerelease) top.append(ctx.ui.pill(s.prereleaseTag, 'off'));
    const sys = resolveOsCompat({ os: rel.os, implicitWinOnly: false }, platform);
    const contract = rel.contract === 'matches' ? s.contractMatches
      : rel.contract === 'mismatch' ? s.contractMismatch : s.contractPending;
    const platformLabel = rel.version === item.version ? formatOsLabel(sys, s)
      : services.isZh() ? '该版本平台待核实' : 'Platform unverified for this version';
    info.append(top, ctx.ui.h('div', 'un-cmp-muted', `${platformLabel} · ${contract}`));
    if (rel.deprecated) info.append(ctx.ui.h('div', 'un-cmp-alert is-danger', s.npmDeprecatedPrefix(rel.deprecated)));
    row.append(info);

    const blocked = Boolean(rel.deprecated) || rel.contract === 'mismatch'
      || (rel.version === item.version && item.signals.some((sg) => sg.label === '已弃用' || sg.label === '官方指定替代'));
    if (!blocked) {
      const acts = ctx.ui.h('div', 'un-cmp-release-acts');
      if (installable) {
        const done = services.isInstalled(item.id, rel.version);
        const btn = ctx.ui.button(done ? s.installedLabel : s.installToCoo, {
          size: 'sm',
          onClick: async () => {
            const ok = await services.installPackage(item, rel.version, btn);
            if (ok && !signal.aborted) {
              btn.textContent = s.installedLabel;
              btn.disabled = true;
              callbacks.onInstalledChange();
            }
          },
        });
        if (done) btn.disabled = true;
        acts.append(btn);
      }
      if (isValidNpmArchive(rel.archive)) {
        const dlBtn = ctx.ui.button(s.downloadThisVersion, {
          size: 'sm',
          onClick: () => {
            void services.downloadArchive(rel.archive!, dlBtn);
          },
        });
        acts.append(dlBtn);
      }
      if (acts.children.length > 0) row.append(acts);
    }
    return row;
  };

  fold.addEventListener('toggle', async () => {
    if (!fold.open || loaded) return;
    loaded = true;
    const seq = ++reqSeq;
    relWrap.replaceChildren(ctx.ui.section(s.releaseHistoryHeading), ctx.ui.placeholder(s.loadingReleases));
    try {
      const releases = await services.loadReleases(item.id, signal);
      if (signal.aborted || seq !== reqSeq) return;
      relWrap.replaceChildren(ctx.ui.section(s.releaseHistoryHeading, s.releasesTotalNote(releases.length)));
      if (ctx.standalone) relWrap.append(ctx.ui.h('p', 'un-cmp-muted', services.isZh()
        ? '内置历史快照，可能不含最新版本。' : 'Bundled history may not include the latest release.'));
      if (!releases.length) {
        relWrap.append(ctx.ui.placeholder(s.noReleasesInSnapshot));
        return;
      }
      let offset = 0;
      const moreBtn = ctx.ui.button('', { size: 'sm' });
      const appendBatch = () => {
        moreBtn.remove();
        relWrap.append(...releases.slice(offset, offset + 10).map(renderRelease));
        offset += 10;
        if (offset < releases.length) {
          moreBtn.textContent = s.moreReleases(releases.length - offset);
          relWrap.append(moreBtn);
        }
      };
      moreBtn.addEventListener('click', appendBatch, { signal });
      appendBatch();
    } catch {
      if (signal.aborted || seq !== reqSeq) return;
      loaded = false;
      relWrap.replaceChildren(ctx.ui.section(s.releaseHistoryHeading), ctx.ui.msgline(s.releasesLoadFailed, true));
    }
  }, { signal });

  return fold;
}

function buildDiscussionFold(
  ctx: CompassContext,
  services: CompassServices,
  item: Entry,
  signal: AbortSignal,
): HTMLDetailsElement {
  const s = services.getStrings();
  const fold = ctx.ui.h('details', 'un-cmp-fold');
  const metaText = s.votesMeta(item.score.up, item.score.down, item.metadata?.comments ?? 0);
  fold.append(ctx.ui.h('summary', null, `${s.discussionHeading} · ${metaText}`));
  const body = ctx.ui.h('div', 'un-cmp-fold-body');
  fold.append(body);

  let loaded = false;
  let reqSeq = 0;

  const renderComment = (comment: DiscussionComment, reply = false): HTMLElement => {
    const row = ctx.ui.h('article', reply ? 'un-cmp-comment is-reply' : 'un-cmp-comment');
    const head = ctx.ui.h('div', 'un-cmp-comment-head');
    const author = comment.author?.trim();
    if (author && /^[a-z0-9-]+$/i.test(author)) {
      head.append(externalLink(ctx, author, `https://github.com/${author}`, { cls: 'un-cmp-inline-link' }));
    } else {
      head.append(ctx.ui.h('strong', null, author || s.deletedGithubUser));
    }
    if (comment.createdAt) {
      const dt = new Date(comment.createdAt);
      if (!Number.isNaN(dt.getTime())) {
        const timeEl = ctx.ui.h('time', 'un-cmp-muted un-cmp-num', dt.toLocaleString(s.locale, { dateStyle: 'medium', timeStyle: 'short' }));
        timeEl.dateTime = comment.createdAt;
        head.append(timeEl);
      }
    }
    row.append(head, ctx.ui.h('p', 'un-cmp-comment-body', comment.body));
    if (!reply && comment.replies?.length) {
      const repliesFold = ctx.ui.h('details', 'un-cmp-inline-fold');
      repliesFold.append(
        ctx.ui.h('summary', null, s.repliesSummary(comment.replies.length)),
        ...comment.replies.map((entry) => renderComment(entry, true)),
      );
      row.append(repliesFold);
    }
    return row;
  };

  const loadComments = async () => {
    const seq = ++reqSeq;
    body.replaceChildren();
    if (item.sources.discussion) {
      body.append(externalLink(ctx, s.openGithubDiscussion, item.sources.discussion, { cls: 'un-cmp-link-pill', icon: 'arrow-square-out' }));
    }
    const feed = ctx.ui.h('div', 'un-cmp-comment-feed');
    feed.append(ctx.ui.placeholder(s.loadingComments));
    body.append(feed);

    try {
      const comments = await services.loadDiscussions(item.id, signal);
      if (signal.aborted || seq !== reqSeq) return;
      if (!comments.length) {
        feed.replaceChildren(ctx.ui.placeholder(s.noCommentBody));
        return;
      }
      feed.replaceChildren(ctx.ui.h('div', 'un-cmp-muted un-cmp-num', ctx.standalone ? (services.isZh() ? '内置讨论快照' : 'Bundled discussion snapshot') : s.liveCommentsLabel(new Date().toLocaleString(s.locale))));

      let offset = 0;
      const moreBtn = ctx.ui.button('', { size: 'sm' });
      const appendBatch = () => {
        moreBtn.remove();
        feed.append(...comments.slice(offset, offset + 5).map((c) => renderComment(c)));
        offset += 5;
        if (offset < comments.length) {
          moreBtn.textContent = s.moreComments(comments.length - offset);
          feed.append(moreBtn);
        }
      };
      moreBtn.addEventListener('click', appendBatch, { signal });
      appendBatch();
    } catch {
      if (signal.aborted || seq !== reqSeq) return;
      loaded = false;
      const retryBtn = ctx.ui.button(s.retryComments, {
        size: 'sm',
        onClick: () => {
          loaded = true;
          void loadComments();
        },
      });
      feed.replaceChildren(ctx.ui.msgline(s.commentsLoadFailed, true), retryBtn);
    }
  };

  fold.addEventListener('toggle', () => {
    if (!fold.open || loaded) return;
    loaded = true;
    void loadComments();
  }, { signal });

  return fold;
}
