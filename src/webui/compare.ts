import type { CompassContext } from './context.ts';
import type { Disposable } from 'cortico/web/shared/client-panel.ts';
import { discoveryEvidence } from '../compass/evidence.ts';
import { isInstallableKind } from '../compass/install.ts';
import { purposeFacts, sharedPurpose } from '../compass/purposes.ts';
import { compareCandidates, receipt } from '../compass/search.ts';
import type { Package } from '../compass/types.ts';
import {
  classifyPackage,
  extractOfficialTags,
  resolveOsCompat,
  summarizeContext,
} from './catalog-view.ts';
import { authorOf, isSafeHttpsUrl, type CompassServices, type Entry } from './helpers.ts';
import { formatOsLabel } from './i18n.ts';
import { svgIcon } from './icons.ts';
import { CATEGORY_META, syncHostAccentContrast } from './theme.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface CompareCallbacks {
  mode: 'overview' | 'qq' | 'purpose';
  onOpenDetail(entry: Entry): void;
  onRemoveFromCompare(id: string): void;
  onInstalledChange(): void;
}

function createRelativeBarSvg(doc: Document, value: number, max: number): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 110 7');
  svg.setAttribute('width', '110');
  svg.setAttribute('height', '7');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'un-cmp-rel-bar');

  const track = doc.createElementNS(SVG_NS, 'rect');
  track.setAttribute('x', '0');
  track.setAttribute('y', '0');
  track.setAttribute('width', '110');
  track.setAttribute('height', '7');
  track.setAttribute('rx', '3.5');
  track.setAttribute('fill', 'var(--sheet-3)');
  svg.append(track);

  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  if (ratio > 0) {
    const fill = doc.createElementNS(SVG_NS, 'rect');
    fill.setAttribute('x', '0');
    fill.setAttribute('y', '0');
    fill.setAttribute('width', String(Math.max(5, Math.round(ratio * 110))));
    fill.setAttribute('height', '7');
    fill.setAttribute('rx', '3.5');
    fill.setAttribute('fill', 'var(--accent)');
    svg.append(fill);
  }
  return svg;
}

export function openCompareDrawer(
  ctx: CompassContext,
  services: CompassServices,
  packages: readonly Package[],
  callbacks: CompareCallbacks,
): { handle: Disposable; rootEl: HTMLDivElement } {
  const doc = ctx.root.ownerDocument;
  const s = services.getStrings();
  const platform = services.getPlatform();
  const formatNum = new Intl.NumberFormat(s.locale);

  const drawerAc = new AbortController();
  ctx.signal.addEventListener('abort', () => drawerAc.abort(), { once: true, signal: drawerAc.signal });
  const signal = drawerAc.signal;

  const compared = compareCandidates([...packages], platform);
  const byId = new Map(compared.map((entry) => [entry.id, entry]));
  const maxDownloads = Math.max(0, ...packages.map((p) => p.score.downloads ?? 0));

  const wrap = ctx.ui.h('div', 'un-cmp-drawer un-cmp-compare-drawer');
  syncHostAccentContrast(doc, wrap);

  let handle: Disposable | null = null;
  const close = () => {
    drawerAc.abort();
    handle?.dispose();
  };

  const scrollWrap = ctx.ui.h('div', 'un-cmp-matrix-scroll');
  const table = ctx.ui.h('table', 'un-cmp-matrix');

  // Column headers: icon + title + version + install button
  const thead = ctx.ui.h('thead');
  const headRow = ctx.ui.h('tr');
  headRow.append(ctx.ui.h('th', 'un-cmp-matrix-corner', ''));

  for (const pkg of packages) {
    const th = ctx.ui.h('th', 'un-cmp-matrix-colhead');
    const colCard = ctx.ui.h('div', 'un-cmp-matrix-pkg');

    const top = ctx.ui.h('div', 'un-cmp-matrix-pkg-top');
    const iconBox = ctx.ui.h('div', 'un-cmp-matrix-icon');
    const sec = classifyPackage(pkg);
    iconBox.dataset.tone = CATEGORY_META[sec].tone;
    const fallback = svgIcon(doc, CATEGORY_META[sec].icon, 16);
    iconBox.append(fallback);
    if (isSafeHttpsUrl(pkg.sources.icon)) {
      const img = ctx.ui.h('img', 'un-cmp-ext-img');
      img.src = pkg.sources.icon;
      img.alt = '';
      img.addEventListener('load', () => fallback.remove(), { once: true, signal });
      img.addEventListener('error', () => img.remove(), { once: true, signal });
      iconBox.append(img);
    }

    const nameWrap = ctx.ui.h('div', 'un-cmp-matrix-namewrap');
    const nameBtn = ctx.ui.h('button', 'un-cmp-matrix-name', pkg.name);
    nameBtn.type = 'button';
    nameBtn.addEventListener('click', () => {
      close();
      callbacks.onOpenDetail(byId.get(pkg.id) ?? receipt(pkg, platform));
    }, { signal });
    nameWrap.append(nameBtn, ctx.ui.h('code', 'un-cmp-ver un-cmp-num', `v${pkg.version}`));

    const rmBtn = ctx.ui.h('button', 'un-cmp-matrix-rm');
    rmBtn.type = 'button';
    rmBtn.title = s.compareClear;
    rmBtn.setAttribute('aria-label', `${s.compareClear} ${pkg.name}`);
    rmBtn.append(svgIcon(doc, 'x-circle', 14));
    rmBtn.addEventListener('click', () => {
      callbacks.onRemoveFromCompare(pkg.id);
      close();
    }, { signal });

    top.append(iconBox, nameWrap, rmBtn);
    colCard.append(top);

    const acts = ctx.ui.h('div', 'un-cmp-matrix-acts');
    if (services.canInstall && isInstallableKind(pkg.kind)) {
      const done = services.isInstalled(pkg.id, pkg.version);
      const instBtn = ctx.ui.button(done ? s.installedLabel : s.installToCoo, {
        variant: 'primary',
        size: 'sm',
        onClick: async () => {
          const entry = byId.get(pkg.id) ?? receipt(pkg, platform);
          const ok = await services.installPackage(entry, pkg.version, instBtn);
          if (ok && !signal.aborted) {
            instBtn.textContent = s.installedLabel;
            instBtn.disabled = true;
            callbacks.onInstalledChange();
          }
        },
      });
      if (done) instBtn.disabled = true;
      acts.append(instBtn);
    }
    colCard.append(acts);
    th.append(colCard);
    headRow.append(th);
  }
  thead.append(headRow);
  table.append(thead);

  const tbody = ctx.ui.h('tbody');
  const addMatrixRow = (label: string, renderCell: (pkg: Package) => HTMLElement) => {
    const tr = ctx.ui.h('tr');
    tr.append(ctx.ui.h('th', 'un-cmp-matrix-rowhead', label));
    for (const pkg of packages) {
      const td = ctx.ui.h('td', 'un-cmp-matrix-cell');
      td.append(renderCell(pkg));
      tr.append(td);
    }
    tbody.append(tr);
  };

  const zh = s.lang === 'zh' || s.lang === 'zh-Hant';
  const label = (chinese: string, english: string) => zh ? chinese : english;
  const purpose = callbacks.mode === 'purpose' ? sharedPurpose(packages) : null;
  const qqRows = [
    ['QQ 群聊接入', 'QQ group chat'], ['语音转写', 'Transcription'], ['QQ 群消息整理', 'Message organization'],
    ['QQ 聊天历史', 'Chat history'], ['QQ 合并转发', 'Merged forwards'],
  ] as const;
  const rows = callbacks.mode === 'qq' ? qqRows : purpose?.rows.map(name => [name, name] as const) ?? [];
  if (rows.length) {
    const evidence = new Map(packages.map(pkg => [pkg.id, callbacks.mode === 'qq'
      ? new Set(discoveryEvidence(pkg).map(feature => feature.label)) : purposeFacts(pkg)]));
    for (const [name, en] of rows) {
      addMatrixRow(label(name, en), pkg => {
        const declared = evidence.get(pkg.id)?.has(name);
        return ctx.ui.h('span', declared ? 'un-cmp-sem-pill is-ok' : 'un-cmp-muted',
          declared ? label('有公开声明', 'Declared') : label('未找到声明', 'No declaration found'));
      });
    }
  }
  addMatrixRow(label('接入要求', 'Setup requirements'), pkg => {
    const requirements = pkg.setup.map(item => item.label);
    return ctx.ui.h('span', requirements.length ? null : 'un-cmp-muted',
      requirements.length ? requirements.join(' · ') : label('未找到接入说明', 'No setup notes found'));
  });

  // Row 1: Category & Badges
  addMatrixRow(s.compareRowCategory, (pkg) => {
    const cell = ctx.ui.h('div', 'un-cmp-cell-stack');
    const sec = classifyPackage(pkg);
    const meta = CATEGORY_META[sec];
    const pill = ctx.ui.h('span', 'un-cmp-tone-pill');
    pill.dataset.tone = meta.tone;
    pill.append(svgIcon(doc, meta.icon, 13), ctx.ui.h('span', null, s.categoryNames[sec]));
    cell.append(pill);
    if (pkg.score.official) cell.append(ctx.ui.pill(s.officialPill, 'on'));
    if (pkg.score.certified) cell.append(ctx.ui.pill(s.certifiedPill, 'on'));
    return cell;
  });

  // Row 2: Platform Compatibility (Official Default = All Platforms)
  addMatrixRow(s.compareRowOs, (pkg) => {
    const compat = resolveOsCompat(pkg, platform);
    const lbl = formatOsLabel(compat, s);
    if (!compat.allowed) {
      return ctx.ui.h('span', 'un-cmp-sem-pill is-danger', `${s.osIncompatibleTag} · ${lbl}`);
    }
    return ctx.ui.h('span', compat.restricted ? 'un-cmp-sem-pill is-warn' : 'un-cmp-sem-pill is-ok', lbl);
  });

  // Row 3: Monthly Downloads + Relative SVG Bar
  addMatrixRow(s.compareRowDownloads, (pkg) => {
    const cell = ctx.ui.h('div', 'un-cmp-cell-col');
    const dl = pkg.score.downloads;
    cell.append(ctx.ui.h('strong', 'un-cmp-num', dl != null ? formatNum.format(dl) : '—'));
    if (dl != null && maxDownloads > 0) {
      cell.append(createRelativeBarSvg(doc, dl, maxDownloads));
    }
    return cell;
  });

  // Row 4: Community Votes & Comments
  addMatrixRow(s.compareRowCommunity, (pkg) => {
    const cell = ctx.ui.h('div', 'un-cmp-num un-cmp-muted', s.votesMeta(pkg.score.up, pkg.score.down, pkg.metadata?.comments ?? 0));
    return cell;
  });

  // Row 5: Context & Tools
  addMatrixRow(s.compareRowContext, (pkg) => {
    const cell = ctx.ui.h('div', 'un-cmp-cell-col');
    const fp = summarizeContext(pkg);
    const tierText = fp.tier === 'light' ? s.contextLight : fp.tier === 'medium' ? s.contextMedium : fp.tier === 'heavy' ? s.contextHeavy : '—';
    const toneCls = fp.tier === 'light' ? 'is-ok' : fp.tier === 'heavy' ? 'is-warn' : '';
    const line = ctx.ui.h('div', 'un-cmp-cell-stack');
    line.append(ctx.ui.h('span', `un-cmp-sem-pill ${toneCls}`.trim(), tierText));
    if (fp.tools != null) {
      line.append(ctx.ui.h('span', 'un-cmp-muted un-cmp-num', s.toolsCountValue(fp.tools)));
    }
    cell.append(line);
    return cell;
  });

  // Row 6: Official Tags
  addMatrixRow(s.compareRowTags, (pkg) => {
    const cell = ctx.ui.h('div', 'un-cmp-cell-stack');
    const tags = extractOfficialTags(pkg);
    if (!tags.length) {
      cell.append(ctx.ui.h('span', 'un-cmp-muted', '—'));
      return cell;
    }
    for (const tag of tags) {
      const cls = tag.severity === 'ok' ? 'is-ok' : tag.severity === 'warn' ? 'is-warn' : tag.severity === 'danger' ? 'is-danger' : '';
      cell.append(ctx.ui.h('span', `un-cmp-sem-pill ${cls}`.trim(), s.officialTagLabels[tag.id] ?? tag.id));
    }
    return cell;
  });

  // Row 7: Relative Distinct Features
  if (compared.some(entry => entry.relative?.features.length)) addMatrixRow(s.compareRowUnique, (pkg) => {
    const cell = ctx.ui.h('div', 'un-cmp-cell-stack');
    const entry = byId.get(pkg.id);
    const feats = entry?.relative?.features ?? [];
    if (!feats.length) {
      cell.append(ctx.ui.h('span', 'un-cmp-muted', label('未检出相对差异', 'No distinct capability found')));
      return cell;
    }
    for (const feat of feats.slice(0, 4)) {
      cell.append(ctx.ui.chip(s.plainFeatures[feat.label] ?? feat.label, 'accent'));
    }
    return cell;
  });

  // Row 8: Author & Last Updated
  addMatrixRow(s.compareRowMeta, (pkg) => {
    const cell = ctx.ui.h('div', 'un-cmp-cell-col un-cmp-muted un-cmp-num');
    const author = authorOf(pkg) || '—';
    const updated = pkg.metadata?.published?.slice(0, 10) ?? '—';
    cell.append(ctx.ui.h('span', null, author), ctx.ui.h('span', null, updated));
    return cell;
  });

  table.append(tbody);
  scrollWrap.append(table);
  wrap.append(ctx.ui.h('p', 'un-cmp-muted', rows.length
    ? label('先看用途能力，再看平台和接入要求。未找到声明表示目录资料不足。',
      'Compare declared capabilities first, then platform and setup details.')
    : label('并排查看所选扩展的平台、接入要求、用量和社区信息。', 'Compare platform, setup, usage, and community information.')),
    scrollWrap);

  const title = callbacks.mode === 'qq' ? label('QQ 用途对比', 'Compare QQ capabilities')
    : purpose ? label(`${purpose.title}用途对比`, `Compare ${purpose.titleEn} capabilities`) : s.compareDrawerTitle;
  handle = ctx.ui.drawer(title, wrap);
  return { handle, rootEl: wrap };
}
