import { createDiscover } from './showcase.ts';
import { createLibraryUI } from './library.ts';
import { libraryShelves } from '../compass/library.ts';
import { curated, lightest, authorPicks } from '../compass/collections.ts';
import { planNeeds, searchRestrictions, wantsLight } from '../compass/intent.ts';
import { readOfficialCatalog } from '../compass/official.ts';
import type { CompassContext } from './context.ts';
import { prepareRankingIssue, prepareRankingPreview, RANKING_RETRY_MS, RANKING_INTERVAL_MS, type RankingIssue } from '../compass/ranking-issue.ts';
import type { RegistryRanking } from '../world/registry-ranking.ts';
import type { DownloadWindow, RankingDownloadResult } from '../world/ranking-downloads.ts';
import { memoryCandidateNote, memoryWarning } from './memory-warning.ts';
import { isMemoryExtension } from '../compass/memory.ts';
import { renderIdeaResults } from './idea.ts';
import { mergeLiveMarket, retainRankingCounts, type MarketResponse } from '../compass/live-market.ts';
import type { Disposable, WebUiClientBundle } from 'cortico/web/shared/client-panel.ts';
import { discoveryEvidence, qqPurposeGroups } from '../compass/evidence.ts';
import { findByPurpose } from '../compass/guide.ts';
import { isInstallableKind } from '../compass/install.ts';
import { catalogPurposeGroups, sharedPurpose } from '../compass/purposes.ts';
import { buildRanking, matchRankingCandidates, isRisingCandidate, type RankingId } from '../compass/rankings.ts';
import {
  compareCandidates,
  detectPlatform,
  queryPlatform,
  isFresh,
  receipt,
  retired,
  searchCatalog,
  searchCatalogGroups,
} from '../compass/search.ts';
import { platforms, type Catalog, type Package, type Platform } from '../compass/types.ts';
import { translateToChinese } from '../web/translate.ts';
import {
  classifyPackage,
  CURATED_SCENES,
  extractOfficialTags,
  resolveOsCompat,
  summarizeContext,
} from './catalog-view.ts';
import { openCompareDrawer } from './compare.ts';
import { openExtensionDrawer } from './detail.ts';
import {
  authorHomeUrl,
  authorOf,
  createCompassServices,
  externalLink,
  isSafeHttpsUrl,
  isValidNpmArchive,
  type Entry,
} from './helpers.ts';
import { formatOsLabel, getPanelStrings } from './i18n.ts';
import { svgIcon } from './icons.ts';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  observeHostTheme,
  type CategoryKey,
  type CuratedSection,
} from './theme.ts';

type LayoutMode = 'grid' | 'list';
type ActiveTab = 'explore' | 'discover' | 'rankings' | 'library' | 'idea';
type Board = RankingId | 'picks' | 'light';
type Shelf = keyof ReturnType<typeof libraryShelves>;
const isDownloadBoard = (board: Board): board is RankingId => board === 'hot' || board === 'rising';
type BrowseOrder = 'daily' | 'downloads' | 'votes' | 'updated' | 'name';
type MatchOrder = 'relevance' | 'downloads' | 'votes' | 'updated';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PAGE_SIZE_OPTIONS = [12, 24, 36, 60] as const;
const MAX_COMPARE = 4;

function dailyRotationHash(day: string, id: string): number {
  let hash = 2166136261;
  for (const ch of day + id) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return hash >>> 0;
}

function clampPageSize(raw: unknown): number {
  const n = Number(raw);
  return (PAGE_SIZE_OPTIONS as readonly number[]).includes(n) ? n : 24;
}

/** Subtle decorative compass rose arc rendered via createElementNS in currentColor. */
function createCompassWatermark(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 180 180');
  svg.setAttribute('width', '180');
  svg.setAttribute('height', '180');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'un-cmp-deck-ornament');

  const els: Array<[string, Record<string, string>]> = [
    ['circle', { cx: '126', cy: '54', r: '78', 'stroke-width': '1', 'stroke-dasharray': '3 5' }],
    ['circle', { cx: '126', cy: '54', r: '52', 'stroke-width': '1' }],
    ['circle', { cx: '126', cy: '54', r: '24', 'stroke-width': '1', opacity: '0.7' }],
    ['path', { d: 'M126 6 L133 47 L174 54 L133 61 L126 102 L119 61 L78 54 L119 47 Z', 'stroke-width': '1.1' }],
  ];
  for (const [tag, attrs] of els) {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
  }
  return svg;
}

export function mountCompass(ctx: CompassContext): void {
  const doc = ctx.root.ownerDocument;
  const signal = ctx.signal;
  const s = getPanelStrings(ctx.language);
  const formatNum = new Intl.NumberFormat(s.locale);
  const isZh = s.lang === 'zh' || s.lang === 'zh-Hant';

  // --- State (persisted via host ctx.memo) ---
  const savedMarketKey = `complete-market-v2:${s.lang}`;
  let catalog = ctx.memo.get<Catalog | null>(savedMarketKey, null);
  let pkgById = new Map(catalog?.packages.map(pkg => [pkg.id, pkg]));
  const issues = ctx.memo.get<Partial<Record<RankingId, RankingIssue>>>(`ranking-issues-v2:${s.lang}`, {});
  const attempts = ctx.memo.get<Partial<Record<RankingId, number>>>(`ranking-attempts-v2:${s.lang}`, {});
  const refreshingIssues = new Set<RankingId>();
  const rankingPreviews: Partial<Record<RankingId, RankingIssue>> = {};
  let hostPlatform: Platform = detectPlatform(navigator.userAgent);
  let selectedPlatform: Platform = ctx.memo.get<Platform>('platform', hostPlatform);
  let platformChosen = !!ctx.memo.get<string>('platform', '');
  let compatibleOnly = ctx.memo.get<boolean>('compatibleOnly', true);
  let layoutMode: LayoutMode = ctx.memo.get<LayoutMode>('layout', 'grid') === 'list' ? 'list' : 'grid';
  let pageSize = clampPageSize(ctx.memo.get<number>('pageSize', 24));
  let browseOrder: BrowseOrder = ctx.memo.get<BrowseOrder>('browseOrder', 'daily');
  let shuffleSeed: string | undefined;
  let matchOrder: MatchOrder = 'relevance';

  let officialOnly = false;

  let activeTab: ActiveTab = 'explore';
  let activeRanking: Board = 'hot';
  const rankingQueries: Record<Board, string> = { hot: '', rising: '', picks: '', light: '' };
  let shelf: Shelf = 'all';
  let libraryQuery = '';
  let activeCategory: CategoryKey = 'all';
  let activeSceneId = '';
  let submittedQuery = '';
  let submittedIdea = '';
  let editedIdeaRequirements: string[] | undefined;
  let selectedAuthor = '';
  let currentPageIdx = 0;

  const compareIds: string[] = [];

  interface SavedNav {
    activeTab: ActiveTab;
    activeRanking: Board;
    activeCategory: CategoryKey;
    activeSceneId: string;
    submittedQuery: string;
    submittedIdea: string;
    selectedAuthor: string;
    matchOrder: MatchOrder;
    pageIdx: number;
  }
  let returnFromAuthor: SavedNav | null = null;

  let activeDrawerHandle: Disposable | null = null;
  let activeDrawerRoot: HTMLElement | null = null;
  let refreshing = false;
  const marketStatus = ctx.ui.h('span', 'un-cmp-muted');
  marketStatus.setAttribute('role', 'status');

  const services = createCompassServices(
    ctx,
    () => catalog,
    () => selectedPlatform,
    () => s,
  );

  // --- Root Shell ---
  const root = ctx.ui.h('div', 'un-cmp-root');
  root.dataset.layout = layoutMode;
  ctx.root.replaceChildren(root);

  observeHostTheme(doc, () => (activeDrawerRoot ? [root, activeDrawerRoot] : [root]), ctx);

  // =========================================================================
  // 1. Bespoke Compass Command Deck (Own Shell Inside Host Theme Tokens)
  // =========================================================================
  const deck = ctx.ui.h('section', 'un-cmp-deck');
  deck.append(createCompassWatermark(doc));

  const deckTop = ctx.ui.h('div', 'un-cmp-deck-top');
  const deckBrand = ctx.ui.h('div', 'un-cmp-deck-brand');

  const crest = ctx.ui.h('div', 'un-cmp-crest');
  crest.setAttribute('aria-hidden', 'true');
  crest.append(svgIcon(doc, 'compass', 19));

  const books = createLibraryUI(ctx, s.lang, () => {
    if (activeTab === 'library') renderAll();
    books.sync(root);
    if (activeDrawerRoot) books.sync(activeDrawerRoot);
    updateBadge();
  });
  // The floating window shares host state. Re-read it when returning to My Library.
  doc.defaultView?.addEventListener('focus', () => {
    if (activeTab === 'library') void books.load();
  }, { signal });
  const ls = books.s;
  const discover = createDiscover(ctx, {
    open: pkg => openDrawerFor(receipt(pkg, selectedPlatform)),
    bookmarks: pkg => books.controls(pkg, true),
    redraw: () => { if (activeTab === 'discover') renderContentOnly(); },
  });
  const modeSeg = ctx.ui.segmented(
    [
      { value: 'explore', label: s.tabExplore },
      { value: 'discover', label: discover.copy.title },
      { value: 'rankings', label: s.tabRankings },
      { value: 'library', label: ls.mine },
      { value: 'idea', label: s.tabIdea },
    ],
    {
      size: 'sm',
      value: activeTab,
      onSelect: (val) => {
        activeTab = val === 'discover' || val === 'rankings' || val === 'idea' || val === 'library' ? val : 'explore';
        if (activeTab === 'library') {
          shelf = 'all';
          libraryQuery = '';
          void books.load();
        }
        selectedAuthor = '';
        returnFromAuthor = null;
        currentPageIdx = 0;
        syncSearchBarMode();
        renderAll();
      },
    },
  );
  const badge = ctx.ui.h('button', 'un-cmp-change-count');
  badge.type = 'button';
  badge.hidden = true;
  badge.addEventListener('click', () => {
    activeTab = 'library';
    modeSeg.setValue(activeTab);
    shelf = 'changes';
    libraryQuery = '';
    currentPageIdx = 0;
    selectedAuthor = '';
    returnFromAuthor = null;
    syncSearchBarMode();
    renderAll();
  }, { signal });
  function updateBadge() {
    const count = libraryShelves(books.state, pkgById).changes.length;
    badge.hidden = !count;
    badge.textContent = ls.changes + ' ' + count;
  }
  deckBrand.append(crest, modeSeg.el, badge);

  const deckEnv = ctx.ui.h('div', 'un-cmp-controls');
  const platformSelect = ctx.ui.select({
    cls: 'un-cmp-select-sm',
    value: selectedPlatform,
    options: (Object.keys(platforms) as Platform[]).map((key) => ({
      value: key,
      label: s.platforms[key],
    })),
    onChange: (val) => {
      platformChosen = true;
      selectedPlatform = val as Platform;
      ctx.memo.set('platform', selectedPlatform);
      currentPageIdx = 0;
      renderAll();
    },
  });
  platformSelect.title = s.platformLabel;
  platformSelect.setAttribute('aria-label', s.platformLabel);

  const compatCheck = ctx.ui.checkbox(s.onlyCompatible, {
    checked: compatibleOnly,
    title: s.onlyCompatibleTip,
    onChange: (checked) => {
      compatibleOnly = checked;
      ctx.memo.set('compatibleOnly', checked);
      currentPageIdx = 0;
      renderAll();
    },
  });

  // Compact icon-only layout switch [⊞ | ☰]
  const layoutSwitch = ctx.ui.h('div', 'un-cmp-layout-switch');
  layoutSwitch.setAttribute('role', 'group');
  layoutSwitch.setAttribute('aria-label', s.layoutLabel);
  const gridBtn = ctx.ui.h('button', 'un-cmp-layout-btn');
  gridBtn.type = 'button';
  gridBtn.title = s.layoutGrid;
  gridBtn.setAttribute('aria-label', s.layoutGrid);
  gridBtn.append(svgIcon(doc, 'squares-four', 15));
  const listBtn = ctx.ui.h('button', 'un-cmp-layout-btn');
  listBtn.type = 'button';
  listBtn.title = s.layoutList;
  listBtn.setAttribute('aria-label', s.layoutList);
  listBtn.append(svgIcon(doc, 'list-bullets', 15));

  const syncLayoutButtons = () => {
    root.dataset.layout = layoutMode;
    gridBtn.setAttribute('aria-pressed', String(layoutMode === 'grid'));
    listBtn.setAttribute('aria-pressed', String(layoutMode === 'list'));
  };
  gridBtn.addEventListener('click', () => {
    if (layoutMode === 'grid') return;
    layoutMode = 'grid';
    ctx.memo.set('layout', layoutMode);
    syncLayoutButtons();
  }, { signal });
  listBtn.addEventListener('click', () => {
    if (layoutMode === 'list') return;
    layoutMode = 'list';
    ctx.memo.set('layout', layoutMode);
    syncLayoutButtons();
  }, { signal });
  syncLayoutButtons();
  layoutSwitch.append(gridBtn, listBtn);

  const officialFilter = ctx.ui.h('button', 'un-cmp-qfilter-pill', s.filterOfficial);
  officialFilter.type = 'button';
  officialFilter.addEventListener('click', () => {
    officialOnly = !officialOnly;
    currentPageIdx = 0;
    renderAll();
  }, { signal });
  deckEnv.append(platformSelect, compatCheck.el, officialFilter, layoutSwitch);
  const refreshMarket = ctx.ui.button(isZh ? '刷新市场' : 'Refresh market', {
    size: 'sm', onClick: () => { void loadInitial().then(() => refreshRankings()); },
  });
  if (ctx.standalone !== 'file') deckEnv.append(refreshMarket);
  deckTop.append(deckBrand, deckEnv);


  // Spotlight Search Capsule
  const searchCapsule = ctx.ui.h('div', 'un-cmp-spotlight');
  const searchIconSlot = ctx.ui.h('span', 'un-cmp-spotlight-ico');
  searchIconSlot.setAttribute('aria-hidden', 'true');
  const clearBtn = ctx.ui.h('button', 'un-cmp-clear-btn');
  clearBtn.type = 'button';
  clearBtn.hidden = true;
  clearBtn.title = s.searchClearLabel;
  clearBtn.setAttribute('aria-label', s.searchClearLabel);
  clearBtn.append(svgIcon(doc, 'x-circle', 16));

  const submitPrimaryInput = (raw: string) => {
    const text = raw.trim();
    selectedAuthor = '';
    returnFromAuthor = null;
    currentPageIdx = 0;

    if (activeTab === 'idea') {
      if (text !== submittedIdea) editedIdeaRequirements = undefined;
      submittedIdea = text;
      renderAll();
      return;
    }

    if (activeTab === 'discover') {
      discover.search(text);
      renderAll();
      return;
    }
    if (activeTab === 'library') {
      libraryQuery = text;
      renderAll();
      return;
    }
    if (activeTab === 'rankings') {
      rankingQueries[activeRanking] = text;
      renderAll();
      return;
    }

    activeTab = 'explore';
    modeSeg.setValue('explore');
    activeSceneId = '';
    matchOrder = 'relevance';
    submittedQuery = text;
    if (text) activeCategory = 'all';
    const target = catalog && queryPlatform(catalog, text);
    if (target && target !== 'unknown') {
      platformChosen = true;
      selectedPlatform = target;
      platformSelect.value = target;
    }
    syncSearchBarMode();
    renderAll();
  };

  const searchInput = ctx.ui.input({
    type: 'search',
    cls: 'un-cmp-spotlight-input',
    placeholder: s.searchPlaceholder,
    onInput: (val) => {
      clearBtn.hidden = !val;
      if (!val) {
        if (activeTab === 'idea' && submittedIdea) {
          submittedIdea = '';
          editedIdeaRequirements = undefined;
          renderAll();
        } else if (activeTab === 'rankings' && rankingQueries[activeRanking]) {
          rankingQueries[activeRanking] = '';
          currentPageIdx = 0;
          renderAll();
        } else if (activeTab === 'discover' && discover.query) {
          discover.search('');
          renderAll();
        } else if (activeTab === 'library' && libraryQuery) {
          libraryQuery = '';
          currentPageIdx = 0;
          renderAll();
        } else if (activeTab === 'explore' && submittedQuery) {
          submittedQuery = '';
          currentPageIdx = 0;
          renderAll();
        }
      }
    },
    onCommit: (val) => submitPrimaryInput(val),
  });
  searchInput.maxLength = 1000;
  searchInput.setAttribute('aria-label', s.searchInputLabel);

  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    clearBtn.hidden = true;
    if (activeTab === 'idea') {
      submittedIdea = '';
      editedIdeaRequirements = undefined;
    } else if (activeTab === 'discover') {
      discover.search('');
    } else if (activeTab === 'library') {
      libraryQuery = '';
      currentPageIdx = 0;
    } else if (activeTab === 'rankings') {
      rankingQueries[activeRanking] = '';
      currentPageIdx = 0;
    } else {
      submittedQuery = '';
      currentPageIdx = 0;
    }
    renderAll();
    searchInput.focus({ preventScroll: true });
  }, { signal });

  const searchSubmitBtn = ctx.ui.button(s.searchSubmit, {
    variant: 'primary',
    size: 'sm',
    onClick: () => submitPrimaryInput(searchInput.value),
  });
  searchSubmitBtn.classList.add('un-cmp-spotlight-btn');

  const syncSearchBarMode = () => {
    if (activeTab === 'idea') {
      searchIconSlot.replaceChildren(svgIcon(doc, 'lightbulb-filament', 17));
      searchInput.placeholder = s.ideaPlaceholder;
      searchInput.value = submittedIdea;
      searchSubmitBtn.textContent = s.ideaSubmit;
    } else {
      searchIconSlot.replaceChildren(svgIcon(doc, 'magnifying-glass', 17));
      searchInput.placeholder = activeTab === 'discover' ? discover.copy.search : activeTab === 'library' ? ls.search : activeTab === 'rankings'
        ? (isZh ? '搜索当前榜单的扩展、包名或作者' : 'Search the current ranking by extension, package, or author')
        : s.searchPlaceholder;
      searchInput.value = activeTab === 'discover' ? discover.query : activeTab === 'library' ? libraryQuery : activeTab === 'rankings' ? rankingQueries[activeRanking] : submittedQuery;
      searchSubmitBtn.textContent = s.searchSubmit;
    }
    clearBtn.hidden = !searchInput.value;
    layoutSwitch.hidden = activeTab === 'idea' || activeTab === 'discover';
  };
  syncSearchBarMode();

  searchCapsule.append(searchIconSlot, searchInput, clearBtn, searchSubmitBtn);

  // Category Pill Rail (9 zero-collision hues)
  const categoryBar = ctx.ui.h('nav', 'un-cmp-cats');
  categoryBar.setAttribute('aria-label', s.chooseSectionAria);
  const sceneBar = ctx.ui.h('div', 'un-cmp-scenes');
  sceneBar.hidden = true;

  officialFilter.setAttribute('aria-pressed', 'false');
  const rankingBar = ctx.ui.h('nav', 'un-cmp-cats');
  rankingBar.hidden = true;
  rankingBar.setAttribute('aria-label', s.tabRankings);
  const rankingTabs = (['hot', 'rising', 'picks', 'light'] as const).map(id => {
    const button = ctx.ui.h('button', 'un-cmp-cat-pill', id === 'picks' ? ls.curator : id === 'light' ? ls.light : id === 'hot' ? s.rankingHotTab : s.rankingRisingTab);
    button.type = 'button';
    button.dataset.tone = 'accent';
    button.addEventListener('click', () => {
      activeRanking = id;
      currentPageIdx = 0;
      syncSearchBarMode();
      renderAll();
    }, { signal });
    rankingBar.append(button);
    return { id, button };
  });
  const rankingActions = ctx.ui.h('div', 'un-cmp-ranking-actions');
  rankingActions.hidden = true;
  const refreshRanking = ctx.ui.h('button', 'un-cmp-qfilter-pill', isZh ? '刷新当前榜单' : 'Refresh this ranking');
  refreshRanking.type = 'button';
  refreshRanking.addEventListener('click', async () => {
    const board = activeRanking;
    if (!isDownloadBoard(board) || refreshingIssues.size || refreshing || refreshRanking.disabled) return;
    refreshRanking.disabled = true;
    try {
      if (!catalog || !marketComplete || (board === 'rising' && !freshIndex)) await loadInitial();
      await refreshRankings(board);
    } finally {
      if (!signal.aborted) refreshRanking.disabled = false;
    }
  }, { signal });
  rankingActions.append(refreshRanking);
  const shelfBar = ctx.ui.h('nav', 'un-cmp-shelves');
  shelfBar.setAttribute('aria-label', ls.mine);
  shelfBar.hidden = true;
  const examples = ctx.ui.h('div', 'un-cmp-examples');
  examples.hidden = true;
  for (const text of isZh ? ['接入微信和 QQ', '把群语音转成文字', '听歌和查天气'] : ['WeChat and QQ', 'Speech to text', 'Weather']) {
    const sample = ctx.ui.h('button', 'un-cmp-scene-pill', text);
    sample.type = 'button';
    sample.addEventListener('click', () => submitPrimaryInput(text), { signal });
    examples.append(sample);
  }
  deck.append(deckTop, searchCapsule, examples, categoryBar, rankingBar, rankingActions, shelfBar, sceneBar, marketStatus);

  // --- Secondary Context Bars & Main Body ---
  const subBar = ctx.ui.h('div', 'un-cmp-subbar');
  subBar.hidden = true;

  const metaBar = ctx.ui.h('div', 'un-cmp-metabar');
  metaBar.hidden = true;

  const contentArea = ctx.ui.h('div', 'un-cmp-content');
  contentArea.append(ctx.ui.placeholder(s.loadingSnapshot));

  // Floating Sticky Compare Tray (inside ctx.root, never document.body)
  const compareTray = ctx.ui.h('div', 'un-cmp-compare-tray');
  compareTray.hidden = true;

  const memoryGate = memoryWarning(ctx, s.lang, () => renderAll());
  const isMemoryId = (id: string) => {
    const pkg = pkgById.get(id);
    return pkg ? isMemoryExtension(pkg) : false;
  };
  const updateSettings = ctx.ui.h('details', 'un-cmp-update-settings');
  updateSettings.append(ctx.ui.h('summary', null, isZh ? '更新提醒设置' : 'Update reminder settings'));
  updateSettings.addEventListener('toggle', async () => {
    if (!updateSettings.open || updateSettings.childElementCount > 1) return;
    const message = ctx.ui.h('p', 'un-cmp-muted', isZh ? '同一扩展的同一新版本只提醒一次。' : 'Each new version is announced once per extension.');
    updateSettings.append(message);
    try {
      type ReminderSettings = { enabled: boolean; hours: number };
      let saved = await ctx.invoke<ReminderSettings>('notify-updates');
      if (signal.aborted) return;
      const interval = ctx.ui.h('input');
      interval.type = 'number';
      interval.min = '1';
      interval.max = '168';
      interval.step = '1';
      interval.required = true;
      interval.value = String(saved.hours);
      const intervalLabel = ctx.ui.h('label', 'un-cmp-update-interval', isZh ? '检查间隔（小时）' : 'Check interval (hours)');
      intervalLabel.append(interval);
      const control = ctx.ui.checkbox(isZh ? '提醒已安装扩展更新' : 'Installed package notifications', {
        checked: saved.enabled, onChange: checked => { void save(checked, saved.hours); },
      });
      const saveButton = ctx.ui.button(isZh ? '保存间隔' : 'Save interval', {
        size: 'sm', onClick: () => {
          if (!interval.value || !interval.reportValidity()) return;
          void save(saved.enabled, interval.valueAsNumber);
        },
      });
      async function save(enabled: boolean, hours: number) {
        control.input.disabled = interval.disabled = saveButton.disabled = true;
        try {
          saved = await ctx.invoke<ReminderSettings>('set-notify-updates', [enabled, hours]);
          ctx.ui.toast(isZh ? '已保存' : 'Saved', 'ok');
        } catch {
          ctx.ui.toast(isZh ? '保存失败' : 'Could not save setting', 'bad');
        } finally {
          control.setChecked(saved.enabled);
          interval.value = String(saved.hours);
          control.input.disabled = interval.disabled = saveButton.disabled = false;
        }
      }
      const settingsRow = ctx.ui.h('div', 'un-cmp-update-controls');
      const intervalRow = ctx.ui.h('div', 'un-cmp-update-frequency');
      intervalRow.append(intervalLabel, saveButton);
      settingsRow.append(control.el, intervalRow);
      updateSettings.append(settingsRow);
    } catch {
      message.textContent = isZh ? '无法读取提醒设置，折叠后展开重试。' : 'Could not load the setting. Collapse and reopen to retry.';
      updateSettings.addEventListener('toggle', () => { if (!updateSettings.open) message.remove(); }, { once: true, signal });
    }
  }, { signal });
  root.append(deck, subBar, metaBar, memoryGate.banner, contentArea);
  if (!ctx.standalone) root.append(updateSettings);
  root.append(compareTray);

  // =========================================================================
  // 2. Compare Selection & Drawer Orchestration
  // =========================================================================
  const isInCompare = (pkgId: string): boolean => compareIds.includes(pkgId);

  const toggleCompare = (pkgId: string): boolean => {
    const idx = compareIds.indexOf(pkgId);
    if (idx !== -1) {
      compareIds.splice(idx, 1);
      renderCompareTray();
      syncCompareButtons();
      return false;
    }
    if (compareIds.length >= MAX_COMPARE) {
      ctx.ui.toast(s.compareMaxToast, 'bad');
      return false;
    }
    compareIds.push(pkgId);
    renderCompareTray();
    syncCompareButtons();
    return true;
  };

  const syncCompareButtons = () => {
    for (const btn of root.querySelectorAll<HTMLButtonElement>('.un-cmp-cmp-toggle[data-pkg-id]')) {
      const id = btn.dataset.pkgId ?? '';
      const active = isInCompare(id);
      btn.setAttribute('aria-pressed', String(active));
      btn.title = active ? s.inCompare : s.addToCompare;
      btn.setAttribute('aria-label', active ? s.inCompare : s.addToCompare);
      btn.replaceChildren(svgIcon(doc, active ? 'check' : 'scales', 14));
    }
  };

  const openMatrixCompare = (mode: 'overview' | 'qq' | 'purpose' = 'overview') => {
    if (compareIds.length < 2) {
      ctx.ui.toast(s.compareNeedTwoToast, 'bad');
      return;
    }
    const items = compareIds.map((id) => pkgById.get(id)).filter((p): p is Package => Boolean(p));
    if (items.length < 2) return;
    activeDrawerHandle?.dispose();
    const { handle, rootEl } = openCompareDrawer(ctx, services, items, {
      mode,
      onOpenDetail: (entry) => openDrawerFor(entry, () => openMatrixCompare(mode)),
      onRemoveFromCompare: (id) => {
        const idx = compareIds.indexOf(id);
        if (idx !== -1) compareIds.splice(idx, 1);
        renderCompareTray();
        syncCompareButtons();
      },
      onInstalledChange: () => renderContentOnly(),
    });
    activeDrawerHandle = handle;
    activeDrawerRoot = rootEl;
  };

  function renderCompareTray(): void {
    if (compareIds.length === 0) {
      compareTray.hidden = true;
      compareTray.replaceChildren();
      return;
    }
    compareTray.hidden = false;
    compareTray.replaceChildren();

    const left = ctx.ui.h('div', 'un-cmp-tray-items');
    const lead = ctx.ui.h('span', 'un-cmp-tray-lead un-cmp-num');
    lead.append(svgIcon(doc, 'scales', 15), ctx.ui.h('span', null, s.compareTrayTitle(compareIds.length)));
    left.append(lead);

    for (const id of compareIds) {
      const pkg = pkgById.get(id);
      if (!pkg) continue;
      const chip = ctx.ui.h('span', 'un-cmp-tray-chip');
      chip.append(ctx.ui.h('span', 'un-cmp-tray-name', pkg.name));
      const rm = ctx.ui.h('button', 'un-cmp-tray-rm');
      rm.type = 'button';
      rm.setAttribute('aria-label', `${s.compareClear} ${pkg.name}`);
      rm.append(svgIcon(doc, 'x-circle', 13));
      rm.addEventListener('click', () => {
        toggleCompare(id);
      }, { signal });
      chip.append(rm);
      left.append(chip);
    }

    const right = ctx.ui.h('div', 'un-cmp-tray-acts');
    const clearAll = ctx.ui.button(s.compareClear, {
      size: 'sm',
      onClick: () => {
        compareIds.length = 0;
        renderCompareTray();
        syncCompareButtons();
      },
    });
    const goBtn = ctx.ui.button(s.compareAction(compareIds.length), {
      variant: 'primary',
      size: 'sm',
      onClick: () => openMatrixCompare(),
    });
    goBtn.disabled = compareIds.length < 2;
    right.append(clearAll, goBtn);

    const selected = compareIds.map(id => pkgById.get(id)).filter((pkg): pkg is Package => Boolean(pkg));
    const qqSelected = qqPurposeGroups(selected).reduce((sum, group) => sum + group.packages.length, 0);
    if (qqSelected >= 2) {
      right.append(ctx.ui.button(isZh ? '对比 QQ 用途' : 'Compare QQ capabilities', {
        size: 'sm', onClick: () => openMatrixCompare('qq'),
      }));
    } else {
      const purpose = sharedPurpose(selected);
      if (purpose) right.append(ctx.ui.button(isZh ? `对比${purpose.title}用途` : `Compare ${purpose.titleEn} capabilities`, {
        size: 'sm', onClick: () => openMatrixCompare('purpose'),
      }));
    }
    compareTray.append(left, right);
  }

  const openDrawerFor = (item: Entry, onDismiss?: () => void) => {
    activeDrawerHandle?.dispose();
    const { handle, rootEl } = openExtensionDrawer(ctx, services, item, {
      onOpenExtension: (next) => openDrawerFor(next, onDismiss),
      onDismiss,
      onOpenAuthor: (author) => openAuthorView(author),
      onToggleCompare: (pkgId) => toggleCompare(pkgId),
      isInCompare,
      libraryControls: item => books.controls(item),
      showcase: discover.feed,
      onInstalledChange: () => renderContentOnly(),
    });
    activeDrawerHandle = handle;
    activeDrawerRoot = rootEl;
  };

  // --- Navigation Helpers ---
  const openAuthorView = (author: string) => {
    if (!author || author === selectedAuthor) return;
    if (!returnFromAuthor) {
      returnFromAuthor = {
        activeTab,
        activeRanking,
        activeCategory,
        activeSceneId,
        submittedQuery,
        submittedIdea,
        selectedAuthor,
        matchOrder,
        pageIdx: currentPageIdx,
      };
    }
    activeTab = 'explore';
    modeSeg.setValue('explore');
    selectedAuthor = author;
    submittedQuery = '';
    matchOrder = 'relevance';
    currentPageIdx = 0;
    syncSearchBarMode();
    renderAll();
  };

  const resetAllFilters = () => {
    activeTab = 'explore';
    modeSeg.setValue('explore');
    activeCategory = 'all';
    activeSceneId = '';
    submittedQuery = '';
    selectedAuthor = '';
    returnFromAuthor = null;
    matchOrder = 'relevance';
    currentPageIdx = 0;
    officialOnly = false;
    syncSearchBarMode();
    renderAll();
  };

  const goBackFromAuthor = () => {
    if (!returnFromAuthor) {
      resetAllFilters();
      return;
    }
    const prev = returnFromAuthor;
    returnFromAuthor = null;
    activeTab = prev.activeTab;
    modeSeg.setValue(prev.activeTab);
    activeRanking = prev.activeRanking;
    activeCategory = prev.activeCategory;
    activeSceneId = prev.activeSceneId;
    submittedQuery = prev.submittedQuery;
    submittedIdea = prev.submittedIdea;
    selectedAuthor = prev.selectedAuthor;
    matchOrder = prev.matchOrder;
    currentPageIdx = prev.pageIdx;
    syncSearchBarMode();
    renderAll();
  };

  // --- Official OS Compatibility Filter ---
  const getOsEligiblePackages = (): Package[] => {
    if (!catalog) return [];
    if (!compatibleOnly) return catalog.packages;
    return catalog.packages.filter((pkg) => resolveOsCompat(pkg, selectedPlatform).allowed);
  };

  const getFilteredPackages = (): Package[] => getOsEligiblePackages().filter(pkg =>
    !officialOnly || pkg.score.official || pkg.score.certified,
  );

  // --- Control Factories ---
  function makePageSizeSelect(): HTMLSelectElement {
    const sel = ctx.ui.select({
      cls: 'un-cmp-select-sm',
      value: String(pageSize),
      options: PAGE_SIZE_OPTIONS.map((v) => ({ value: String(v), label: `${v} / ${s.perPage}` })),
      onChange: (val) => {
        pageSize = clampPageSize(val);
        ctx.memo.set('pageSize', pageSize);
        currentPageIdx = 0;
        renderContentOnly();
      },
    });
    sel.setAttribute('aria-label', s.perPage);
    return sel;
  }

  function makeBrowseSortSelect(): HTMLSelectElement {
    const sel = ctx.ui.select({
      cls: 'un-cmp-select-sm',
      value: shuffleSeed ? '' : browseOrder,
      options: [
        ...(shuffleSeed ? [{ value: '', label: s.shuffleBrowse }] : []),
        { value: 'daily', label: s.sortByDaily },
        { value: 'downloads', label: s.sortByDownloads },
        { value: 'votes', label: s.sortByVotes },
        { value: 'updated', label: s.sortByUpdated },
        { value: 'name', label: s.sortByName },
      ],
      onChange: (val) => {
        if (!val) return;
        shuffleSeed = undefined;
        browseOrder = val as BrowseOrder;
        ctx.memo.set('browseOrder', browseOrder);
        currentPageIdx = 0;
        renderContentOnly();
      },
    });
    sel.setAttribute('aria-label', s.orderLabel);
    return sel;
  }

  function makeMatchSortSelect(): HTMLSelectElement {
    const sel = ctx.ui.select({
      cls: 'un-cmp-select-sm',
      value: matchOrder,
      options: [
        { value: 'relevance', label: s.sortByRelevance },
        { value: 'downloads', label: s.sortByDownloads },
        { value: 'votes', label: s.sortByVotes },
        { value: 'updated', label: s.sortByUpdated },
      ],
      onChange: (val) => {
        matchOrder = val as MatchOrder;
        currentPageIdx = 0;
        renderContentOnly();
      },
    });
    sel.setAttribute('aria-label', s.sortLabel);
    return sel;
  }

  function buildPager(total: number, page: number, size: number, onPage: (next: number) => void): HTMLElement {
    const pages = Math.max(1, Math.ceil(total / size));
    const bar = ctx.ui.h('div', 'un-cmp-pager');
    if (pages <= 1) {
      bar.hidden = true;
      return bar;
    }
    const from = page * size + 1;
    const to = Math.min(total, (page + 1) * size);
    const info = ctx.ui.h('span', 'un-cmp-muted un-cmp-num', s.pagerShown(from, to, total));
    const navWrap = ctx.ui.h('div', 'un-cmp-pager-nav');

    const prevBtn = ctx.ui.button('', { size: 'sm', onClick: () => onPage(page - 1) });
    prevBtn.classList.add('un-cmp-pager-btn');
    prevBtn.disabled = page <= 0;
    prevBtn.title = s.prevPage;
    prevBtn.setAttribute('aria-label', s.prevPage);
    prevBtn.append(svgIcon(doc, 'caret-left', 14), ctx.ui.h('span', null, s.prevPage));

    const curLabel = ctx.ui.h('span', 'un-cmp-pager-cur un-cmp-num', s.pageOf(page + 1, pages));

    const nextBtn = ctx.ui.button('', { size: 'sm', onClick: () => onPage(page + 1) });
    nextBtn.classList.add('un-cmp-pager-btn');
    nextBtn.disabled = page >= pages - 1;
    nextBtn.title = s.nextPage;
    nextBtn.setAttribute('aria-label', s.nextPage);
    nextBtn.append(ctx.ui.h('span', null, s.nextPage), svgIcon(doc, 'caret-right', 14));

    navWrap.append(prevBtn, curLabel, nextBtn);
    bar.append(info, navWrap);
    return bar;
  }

  // =========================================================================
  // 3. Catalog Specimen Card (Zero "Unverified" Spam, Tactile Craft)
  // =========================================================================
  function buildCard(item: Entry, showCategoryDot = false, forIdea = false): HTMLElement {
    const rawPkg = pkgById.get(item.id);
    const sec: CuratedSection = rawPkg ? classifyPackage(rawPkg) : 'daily';
    const secMeta = CATEGORY_META[sec];
    const osCompat = rawPkg
      ? resolveOsCompat(rawPkg, selectedPlatform)
      : { allowed: true, restricted: false, included: null, excluded: [] };
    const ctxFp = rawPkg ? summarizeContext(rawPkg) : { tier: null, chars: item.context.chars, tools: item.context.tools };

    const card = ctx.ui.h('article', 'un-cmp-card');
    card.dataset.package = item.id;
    card.dataset.tone = secMeta.tone;

    card.addEventListener('click', (ev) => {
      if (ev.defaultPrevented || !(ev.target instanceof Element)) return;
      if (ev.target.closest('a, button, summary, input, select, textarea, label')) return;
      if (doc.getSelection()?.toString()) return;
      openDrawerFor(item);
    }, { signal });

    if (item.rank !== undefined) {
      const rankEl = ctx.ui.h('span', 'un-cmp-rank un-cmp-num', String(item.rank));
      if (item.rank <= 3) rankEl.dataset.top = String(item.rank);
      rankEl.setAttribute('aria-label', s.rankBadgeAria(item.rank));
      card.append(rankEl);
    }

    // Tactile icon surface: category-tinted fallback when no package icon
    const iconWrap = ctx.ui.h('div', 'un-cmp-card-icon');
    iconWrap.dataset.tone = secMeta.tone;
    iconWrap.setAttribute('aria-hidden', 'true');
    const fallback = svgIcon(doc, secMeta.icon, 20);
    iconWrap.append(fallback);
    if (isSafeHttpsUrl(item.sources.icon)) {
      const img = ctx.ui.h('img', 'un-cmp-ext-img');
      img.src = item.sources.icon;
      img.alt = '';
      img.loading = 'lazy';
      img.addEventListener('load', () => {
        fallback.remove();
        iconWrap.classList.add('has-img');
      }, { once: true, signal });
      img.addEventListener('error', () => img.remove(), { once: true, signal });
      iconWrap.append(img);
    }

    const body = ctx.ui.h('div', 'un-cmp-card-body');
    const headRow = ctx.ui.h('div', 'un-cmp-card-head');

    const titleGroup = ctx.ui.h('div', 'un-cmp-card-titlegroup');
    const titleBtn = ctx.ui.h('button', 'un-cmp-card-title', item.name);
    titleBtn.type = 'button';
    titleBtn.setAttribute('aria-haspopup', 'dialog');
    titleBtn.addEventListener('click', () => openDrawerFor(item), { signal });
    titleGroup.append(titleBtn, ctx.ui.h('span', 'un-cmp-ver un-cmp-num', `v${item.version}`));

    if (showCategoryDot) {
      const dot = ctx.ui.h('span', 'un-cmp-cat-dot');
      dot.dataset.tone = secMeta.tone;
      dot.title = s.categoryNames[sec];
      titleGroup.append(dot);
    }
    headRow.append(titleGroup);

    // Top-right: Ranking metric OR Compare toggle
    const headRight = ctx.ui.h('div', 'un-cmp-card-head-right');
    if (item.metricMain) {
      const metric = ctx.ui.h('div', 'un-cmp-metric un-cmp-num');
      metric.append(ctx.ui.h('strong', null, item.metricMain));
      if (item.metricSub) metric.append(ctx.ui.h('span', 'un-cmp-muted', item.metricSub));
      headRight.append(metric);
    }
    if (rawPkg) {
      const inCmp = isInCompare(item.id);
      const cmpBtn = ctx.ui.h('button', 'un-cmp-cmp-toggle');
      cmpBtn.type = 'button';
      cmpBtn.dataset.pkgId = item.id;
      cmpBtn.setAttribute('aria-pressed', String(inCmp));
      cmpBtn.title = inCmp ? s.inCompare : s.addToCompare;
      cmpBtn.setAttribute('aria-label', inCmp ? s.inCompare : s.addToCompare);
      cmpBtn.append(svgIcon(doc, inCmp ? 'check' : 'scales', 14));
      cmpBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggleCompare(item.id);
      }, { signal });
      headRight.append(cmpBtn);
    }
    headRow.append(headRight);
    body.append(headRow);

    if (item.curatorNote) body.append(ctx.ui.h('p', 'un-cmp-curator-note', item.curatorNote));
    const update = books.changes(item);
    if (update && activeTab === 'library') body.append(update);
    // Concise 2-line description
    if (item.description) {
      const descEl = ctx.ui.h('p', 'un-cmp-card-desc', item.description);
      body.append(descEl);
      if (isZh && !item.descriptionLanguage?.startsWith('zh')) {
        void translateToChinese(item.description, item.descriptionLanguage).then((translated) => {
          if (signal.aborted || !translated) return;
          descEl.textContent = translated;
        });
      }
    }

    // High-signal facts ONLY (official/certified, OS restriction if any, deprecated, up to 2 official tags)
    const chips: HTMLElement[] = [];
    for (const feature of item.searchEvidence ?? []) {
      const pill = ctx.ui.h('span', 'un-cmp-sem-pill is-ok', feature.label);
      pill.title = feature.source + ' · ' + feature.excerpt;
      chips.push(pill);
    }
    if (item.searchMissing?.length) {
      const labels = item.searchMissing.join(' / ');
      chips.push(ctx.ui.h('span', 'un-cmp-sem-pill is-warn', isZh ? labels + '待核实' : 'Unverified: ' + labels));
    }
    const deprecated = item.signals.some((sg) => sg.label === '已弃用');
    const replacementSig = item.signals.find((sg) => sg.label === '官方指定替代');
    if (deprecated || replacementSig) {
      chips.push(ctx.ui.h('span', 'un-cmp-sem-pill is-danger', deprecated ? s.deprecatedPill : s.supersededPill));
    }
    if (!osCompat.allowed) {
      chips.push(ctx.ui.h('span', 'un-cmp-sem-pill is-danger', s.osIncompatibleTag));
    } else if (osCompat.restricted) {
      chips.push(ctx.ui.h('span', 'un-cmp-sem-pill is-warn', formatOsLabel(osCompat, s)));
    }
    if (item.score.official) {
      const seal = ctx.ui.h('span', 'un-cmp-sem-pill is-ok');
      seal.append(svgIcon(doc, 'seal-check', 12), ctx.ui.h('span', null, s.officialPill));
      chips.push(seal);
    } else if (item.score.certified) {
      const seal = ctx.ui.h('span', 'un-cmp-sem-pill is-ok');
      seal.append(svgIcon(doc, 'seal-check', 12), ctx.ui.h('span', null, s.certifiedPill));
      chips.push(seal);
    }

    if (rawPkg) {
      const cardTags = extractOfficialTags(rawPkg).filter((t) => t.onCard).slice(0, 2);
      for (const tag of cardTags) {
        const cls = tag.severity === 'ok' ? 'is-ok' : tag.severity === 'warn' ? 'is-warn' : tag.severity === 'danger' ? 'is-danger' : '';
        chips.push(ctx.ui.h('span', `un-cmp-sem-pill ${cls}`.trim(), s.officialTagLabels[tag.id] ?? tag.id));
      }
    }

    if (chips.length > 0) {
      const tagRow = ctx.ui.h('div', 'un-cmp-card-tags');
      const priority = (chip: HTMLElement) => chip.classList.contains('is-danger') ? 2 : chip.classList.contains('is-warn') ? 1 : 0;
      tagRow.append(...chips.sort((a, b) => priority(b) - priority(a)).slice(0, 4));
      body.append(tagRow);
    }

    // Ledger-dashed compact footer
    const foot = ctx.ui.h('div', 'un-cmp-card-foot');
    const footLeft = ctx.ui.h('div', 'un-cmp-foot-meta');

    const pkgBtn = ctx.ui.h('button', 'un-cmp-pkg-copy un-cmp-num');
    pkgBtn.type = 'button';
    pkgBtn.title = s.copyPackageId + ' · ' + item.id;
    pkgBtn.setAttribute('aria-label', pkgBtn.title);
    pkgBtn.append(ctx.ui.h('span', null, item.id), svgIcon(doc, 'copy', 12, 'un-cmp-copy-ico'));
    pkgBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      void services.copyPackageId(item.id);
    }, { signal });
    foot.append(pkgBtn);

    const author = authorOf(item);
    if (author) {
      const authorBtn = ctx.ui.h('button', 'un-cmp-author-btn');
      authorBtn.type = 'button';
      authorBtn.title = isZh ? `查看 ${author} 的扩展` : `Browse extensions by ${author}`;
      authorBtn.append(svgIcon(doc, 'user', 12), ctx.ui.h('span', null, author));
      authorBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openAuthorView(author);
      }, { signal });
      footLeft.append(authorBtn);
    }

    if (!item.metricMain && (item.score.downloads ?? 0) > 0) {
      const dlMeta = ctx.ui.h('span', 'un-cmp-stat-mini un-cmp-num');
      dlMeta.title = s.metricDownloads;
      dlMeta.append(svgIcon(doc, 'download-simple', 12), ctx.ui.h('span', null, ctx.ui.fmt.count(item.score.downloads)));
      footLeft.append(dlMeta);
    }
    if ((ctxFp.tools ?? 0) > 0) {
      const toolMeta = ctx.ui.h('span', 'un-cmp-stat-mini un-cmp-num');
      toolMeta.title = s.metricTools;
      toolMeta.append(svgIcon(doc, 'stack', 12), ctx.ui.h('span', null, String(ctxFp.tools)));
      footLeft.append(toolMeta);
    }
    if (item.score.up > 0) {
      const upMeta = ctx.ui.h('span', 'un-cmp-stat-mini un-cmp-num');
      upMeta.title = s.votesMeta(item.score.up, item.score.down, item.metadata?.comments ?? 0);
      upMeta.append(svgIcon(doc, 'thumbs-up', 12), ctx.ui.h('span', null, String(item.score.up)));
      footLeft.append(upMeta);
    }

    const footRight = ctx.ui.h('div', 'un-cmp-foot-acts');
    const inLibrary = activeTab === 'library';
    footRight.append(books.controls(item, !inLibrary, inLibrary));
    if (deprecated || replacementSig) {
      const replacementPkg = replacementSig && catalog?.packages.find((p) => p.id === replacementSig.evidence && p.id !== item.id);
      if (replacementPkg) {
        const repBtn = ctx.ui.button(s.viewReplacement, {
          size: 'sm',
          onClick: (ev) => {
            ev.stopPropagation();
            openDrawerFor(receipt(replacementPkg, selectedPlatform));
          },
        });
        footRight.append(repBtn);
      }
    } else if (services.canInstall && isInstallableKind(rawPkg?.kind)) {
      const done = services.isInstalled(item.id, item.version);
      const actBtn = ctx.ui.h('button', done ? 'un-cmp-act-icon is-done' : 'un-cmp-act-icon');
      actBtn.type = 'button';
      actBtn.disabled = done;
      actBtn.title = done ? s.installedLabel : s.installToCooTitle;
      actBtn.setAttribute('aria-label', done ? s.installedLabel : s.installToCoo);
      actBtn.append(svgIcon(doc, done ? 'check' : 'download-simple', 15));
      actBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const ok = await services.installPackage(item, item.version, actBtn);
        if (ok && !signal.aborted) {
          actBtn.classList.add('is-done');
          actBtn.disabled = true;
          actBtn.title = s.installedLabel;
          actBtn.setAttribute('aria-label', s.installedLabel);
          actBtn.replaceChildren(svgIcon(doc, 'check', 15));
        }
      }, { signal });
      footRight.append(actBtn);
    } else if (isValidNpmArchive(item.sources.archive)) {
      const dlBtn = ctx.ui.h('button', 'un-cmp-act-icon');
      dlBtn.type = 'button';
      dlBtn.title = s.downloadExtension;
      dlBtn.setAttribute('aria-label', s.downloadExtension);
      dlBtn.append(svgIcon(doc, 'download-simple', 15));
      dlBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void services.downloadArchive(item.sources.archive!, dlBtn);
      }, { signal });
      footRight.append(dlBtn);
    }

    foot.append(footLeft, footRight);
    if (forIdea && isMemoryId(item.id)) body.append(memoryCandidateNote(ctx, s.lang));
    body.append(foot);
    card.append(iconWrap, body);
    return card;
  }

  function renderEntryList(entries: Entry[], parent: HTMLElement, showCategoryDot = false, useGlobalPage = false): void {
    if (activeTab === 'explore' && (submittedQuery || activeCategory === 'memory')) {
      entries = memoryGate.visible(entries, entry => isMemoryId(entry.id));
    }
    const grid = ctx.ui.h('div', activeTab === 'rankings' ? 'un-cmp-grid un-cmp-ranking-grid' : 'un-cmp-grid');
    const pagerSlot = ctx.ui.h('div');
    let localPage = useGlobalPage ? currentPageIdx : 0;

    const paint = () => {
      const pages = Math.max(1, Math.ceil(entries.length / pageSize));
      if (localPage >= pages) localPage = pages - 1;
      if (useGlobalPage) currentPageIdx = localPage;
      const slice = entries.slice(localPage * pageSize, (localPage + 1) * pageSize);
      grid.replaceChildren(...slice.map((entry) => buildCard(entry, showCategoryDot)));
      pagerSlot.replaceChildren(
        buildPager(entries.length, localPage, pageSize, (next) => {
          localPage = next;
          if (useGlobalPage) currentPageIdx = next;
          paint();
          (useGlobalPage ? root : parent).scrollIntoView({ block: 'start', behavior: 'auto' });
        }),
      );
    };

    paint();
    parent.append(grid, pagerSlot);
  }

  // =========================================================================
  // 4. Category Rail & Scenes
  // =========================================================================
  function renderCategoryBar(): void {
    const showCats = activeTab === 'explore' && !selectedAuthor && !submittedQuery;
    categoryBar.hidden = !showCats;
    if (!showCats) {
      sceneBar.hidden = true;
      return;
    }

    const eligible = getFilteredPackages();
    const counts: Record<CategoryKey, number> = {
      all: eligible.length,
      fresh: eligible.filter((p) => isFresh(p)).length,
      chat: 0,
      media: 0,
      daily: 0,
      game: 0,
      creative: 0,
      work: 0,
      infra: 0,
      memory: 0,
    };
    for (const pkg of eligible) {
      counts[classifyPackage(pkg)] += 1;
    }

    categoryBar.replaceChildren();
    for (const key of CATEGORY_ORDER) {
      const meta = CATEGORY_META[key];
      const btn = ctx.ui.h('button', 'un-cmp-cat-pill');
      btn.type = 'button';
      btn.dataset.tone = meta.tone;
      btn.setAttribute('aria-pressed', String(activeCategory === key));
      btn.append(
        svgIcon(doc, meta.icon, 14, 'un-cmp-ico'),
        ctx.ui.h('span', null, s.categoryNames[key]),
      );
      if (catalog) {
        btn.append(ctx.ui.h('span', 'un-cmp-cat-count un-cmp-num', String(counts[key])));
      }
      btn.addEventListener('click', () => {
        if (key === 'memory') memoryGate.reenter();
        activeCategory = key;
        shuffleSeed = undefined;
        activeSceneId = '';
        currentPageIdx = 0;
        renderAll();
      }, { signal });
      categoryBar.append(btn);
    }

    // Curated scenes for the active section
    const scenes = CURATED_SCENES.filter((sc) => sc.section === activeCategory);
    if (!scenes.length) {
      sceneBar.hidden = true;
      sceneBar.replaceChildren();
      return;
    }
    sceneBar.hidden = false;
    sceneBar.replaceChildren(ctx.ui.h('span', 'un-cmp-scene-lbl', s.sceneHint));
    const listWrap = ctx.ui.h('div', 'un-cmp-scene-list');
    for (const sc of scenes) {
      const btn = ctx.ui.h('button', 'un-cmp-scene-pill', s.sceneLabels[sc.id] ?? sc.query);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(activeSceneId === sc.id));
      btn.addEventListener('click', () => {
        activeSceneId = activeSceneId === sc.id ? '' : sc.id;
        matchOrder = 'relevance';
        currentPageIdx = 0;
        renderAll();
      }, { signal });
      listWrap.append(btn);
    }
    sceneBar.append(listWrap);
  }

  // --- Sub-bar & Meta Bar ---
  function renderSubBar(opts: {
    backLabel: string;
    onBack: () => void;
    title: string;
    desc?: string;
    action?: HTMLElement | null;
  } | null): void {
    if (!opts) {
      subBar.hidden = true;
      subBar.replaceChildren();
      return;
    }
    subBar.hidden = false;
    subBar.replaceChildren();
    const backBtn = ctx.ui.button('', { size: 'sm', onClick: opts.onBack });
    backBtn.classList.add('un-cmp-back-btn');
    backBtn.append(svgIcon(doc, 'arrow-left', 14), ctx.ui.h('span', null, opts.backLabel.replace(/^←\s*/, '')));

    const head = ctx.ui.h('div', 'un-cmp-sub-head');
    head.append(ctx.ui.h('div', 'un-cmp-sub-title', opts.title));
    if (opts.desc) head.append(ctx.ui.h('div', 'un-cmp-desc', opts.desc));

    subBar.append(backBtn, head);
    if (opts.action) subBar.append(opts.action);
  }

  function renderMetaBar(leftNodes: readonly HTMLElement[], rightNodes: readonly HTMLElement[]): void {
    metaBar.hidden = false;
    metaBar.replaceChildren();
    const left = ctx.ui.h('div', 'un-cmp-meta-left');
    left.append(...leftNodes);
    const right = ctx.ui.h('div', 'un-cmp-meta-right');
    right.append(...rightNodes);
    metaBar.append(left, right);
  }

  // --- Sorting (Honest Objective Metrics — No Opaque Market Score) ---
  function sortPackages(items: readonly Package[]): Package[] {
    const seed = shuffleSeed ?? new Date().toLocaleDateString('sv-SE');
    const order = shuffleSeed ? 'daily' : browseOrder;
    return items.slice().sort((a, b) => {
      if (order === 'downloads') return (b.score.downloads ?? -1) - (a.score.downloads ?? -1) || a.id.localeCompare(b.id);
      if (order === 'votes') return (b.score.up - b.score.down) - (a.score.up - a.score.down) || a.id.localeCompare(b.id);
      if (order === 'updated') {
        const ta = Date.parse(a.metadata?.published ?? a.metadata?.created ?? '') || 0;
        const tb = Date.parse(b.metadata?.published ?? b.metadata?.created ?? '') || 0;
        return tb - ta || a.id.localeCompare(b.id);
      }
      if (order === 'name') return a.id.localeCompare(b.id);
      return Number(retired(a)) - Number(retired(b)) || dailyRotationHash(seed, a.id) - dailyRotationHash(seed, b.id) || a.id.localeCompare(b.id);
    });
  }

  function sortMatchedEntries(entries: readonly Entry[]): Entry[] {
    const ordered = [...entries];
    if (matchOrder === 'downloads') {
      ordered.sort((a, b) => (b.score.downloads ?? -1) - (a.score.downloads ?? -1));
    } else if (matchOrder === 'votes') {
      ordered.sort((a, b) => (b.score.up - b.score.down) - (a.score.up - a.score.down));
    } else if (matchOrder === 'updated') {
      ordered.sort((a, b) => {
        const ta = Date.parse(a.metadata?.published ?? a.metadata?.created ?? '') || 0;
        const tb = Date.parse(b.metadata?.published ?? b.metadata?.created ?? '') || 0;
        return tb - ta;
      });
    }
    return ordered;
  }

  function askCoo(text: string) {
    const prompt = isZh
      ? '请用扩展指南针查找下面的需求。先把口语或别称还原成常用名称，再按需求列出扩展名、市场里可搜的完整包名和限制。没有明确匹配请说明。\n' + text
      : 'Use Extension Compass to interpret nicknames and list each matching extension and its exact marketplace package ID. Flag any gaps.\n' + text;
    return ctx.ui.copyButton(prompt, { label: isZh ? '复制问题去问 Coo' : 'Copy question for Coo', size: 'sm' });
  }

  function renderEmptyWithRecovery(message: string): void {
    const box = ctx.ui.h('div', 'un-cmp-empty');
    box.append(ctx.ui.placeholder(message));
    const acts = ctx.ui.h('div', 'un-cmp-empty-acts');
    if (compatibleOnly) {
      acts.append(ctx.ui.button(s.showAllSystems, {
        size: 'sm',
        onClick: () => {
          compatibleOnly = false;
          compatCheck.setChecked(false);
          ctx.memo.set('compatibleOnly', false);
          currentPageIdx = 0;
          renderAll();
        },
      }));
    }
    if (submittedQuery || activeSceneId || activeCategory !== 'all' || selectedAuthor || officialOnly) {
      acts.append(ctx.ui.button(s.resetSearch, { size: 'sm', onClick: resetAllFilters }));
    }
    if (activeTab === 'explore' && submittedQuery) acts.append(askCoo(submittedQuery));
    if (acts.children.length > 0) box.append(acts);
    contentArea.replaceChildren(box);
  }

  // =========================================================================
  // 5. Idea Radar View (Signature Feature #2)
  // =========================================================================
  function renderIdeaRadar(): void {
    if (!catalog) return;
    renderSubBar(null);
    metaBar.hidden = true;
    contentArea.replaceChildren();

    if (!submittedIdea) {
      const intro = ctx.ui.h('div', 'un-cmp-idea-intro');
      const head = ctx.ui.h('div', 'un-cmp-idea-intro-head');
      const ico = ctx.ui.h('div', 'un-cmp-idea-ico');
      ico.append(svgIcon(doc, 'lightbulb-filament', 22));
      const copy = ctx.ui.h('div', 'un-cmp-idea-copy');
      copy.append(
        ctx.ui.h('h3', 'un-cmp-idea-title', s.ideaIntroTitle),
        ctx.ui.h('p', 'un-cmp-desc', s.ideaIntroDesc),
      );
      head.append(ico, copy);

      const samples = ctx.ui.h('div', 'un-cmp-idea-samples');
      for (const ex of s.ideaExamples) {
        const chip = ctx.ui.h('button', 'un-cmp-scene-pill', ex);
        chip.type = 'button';
        chip.addEventListener('click', () => {
          searchInput.value = ex;
          clearBtn.hidden = false;
          submitPrimaryInput(ex);
        }, { signal });
        samples.append(chip);
      }
      intro.append(head, samples);
      contentArea.append(intro);
      return;
    }

    renderIdeaResults(ctx, s, contentArea, catalog, submittedIdea, selectedPlatform, {
      cardClass: 'un-cmp-grid',
      editedRequirements: editedIdeaRequirements,
      onEditRequirements: requirements => {
        editedIdeaRequirements = requirements;
        renderContentOnly();
      },
      renderCard: candidate => buildCard({ ...candidate, searchEvidence: candidate.covered, searchMissing: candidate.missing }, true, true),
    });
  }

  // =========================================================================
  // 6. Main Content Dispatcher
  // =========================================================================
  function renderLibrary(): void {
    renderSubBar(null);
    const state = books.state;
    const ids = libraryShelves(state, pkgById);
    const symbols = { all: 'all', favorites: 'favorite', following: 'follow', changes: 'changes' } as const;
    shelfBar.replaceChildren();
    for (const key of Object.keys(symbols) as Shelf[]) {
      const tab = ctx.ui.h('button', 'un-cmp-shelf');
      tab.type = 'button';
      tab.dataset.shelf = key;
      tab.append(books.icon(symbols[key]), ctx.ui.h('span', null, ls[key]),
        ctx.ui.h('strong', 'un-cmp-num', String(ids[key].length)));
      tab.setAttribute('aria-pressed', String(key === shelf));
      tab.addEventListener('click', () => {
        shelf = key;
        currentPageIdx = 0;
        renderAll();
        shelfBar.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
      });
      shelfBar.append(tab);
    }
    metaBar.hidden = true;
    metaBar.replaceChildren();
    if (books.error) {
      contentArea.append(ctx.ui.placeholder(ls.unavailable),
        ctx.ui.button(isZh ? '重试' : 'Retry', { onClick: () => void books.load() }));
      return;
    }
    if (!books.loaded) { contentArea.append(ctx.ui.placeholder(s.loadingSnapshot)); return; }
    const host = ctx.standalone !== 'web' && ctx.standalone !== 'file';
    const info = ctx.ui.h('div', 'un-cmp-library-info');
    if (host) {
      const control = ctx.ui.checkbox(ls.notify, {
        checked: state.notifyFollowed, onChange: value => {
          control.input.disabled = true;
          void books.edit({ action: 'notify', value });
        },
      });
      info.append(control.el);
    }
    info.append(ctx.ui.h('span', 'un-cmp-muted', host ? ls.host : ls.web));
    const selected = ids[shelf];
    renderMetaBar([info], selected.length > 12 ? [makePageSizeSelect()] : []);
    if (!selected.length) {
      const box = ctx.ui.h('div', 'un-cmp-library-empty');
      const title = { all: ls.emptyAll, favorites: ls.empty, following: ls.emptyFollow, changes: ls.emptyChanges };
      box.append(books.icon(symbols[shelf]), ctx.ui.h('strong', null, title[shelf]));
      if (shelf === 'all') box.append(ctx.ui.h('span', 'un-cmp-muted', ls.start));
      box.append(ctx.ui.button(s.tabExplore, { size: 'sm', onClick: resetAllFilters }));
      contentArea.append(box);
      return;
    }
    const available = selected.flatMap(id => pkgById.get(id) ?? []);
    const visible = matchRankingCandidates(available, libraryQuery);
    const missing = selected.filter(id => !pkgById.has(id) && id.toLowerCase().includes(libraryQuery.trim().toLowerCase()));
    if (!visible.length && !missing.length) {
      const reset = () => {
        libraryQuery = '';
        currentPageIdx = 0;
        syncSearchBarMode();
        renderAll();
      };
      contentArea.append(ctx.ui.placeholder(ls.noMatch), ctx.ui.button(s.resetSearch, { size: 'sm', onClick: reset }));
      return;
    }
    renderEntryList(visible.map(pkg => receipt(pkg, selectedPlatform)), contentArea, true, true);
    // A package can disappear from the catalog. Its owner must still be able to remove it.
    for (const id of missing) {
      const line = ctx.ui.h('div', 'un-cmp-change');
      line.append(ctx.ui.h('span', null, id + ' · ' + ls.absent));
      for (const action of ['follow', 'favorite'] as const) {
        const saved = action === 'favorite';
        if (!(saved ? ids.favorites : ids.following).includes(id)) continue;
        line.append(ctx.ui.button(saved ? ls.unsave : ls.unfollow, { size: 'sm',
          onClick: () => void books.edit({ id, action, value: false }) }));
      }
      contentArea.append(line);
    }
  }


  function renderContentOnly(): void {
    if (!catalog && activeTab !== 'rankings') return;
    memoryGate.reset();
    contentArea.replaceChildren();

    if (activeTab === 'discover' && catalog) {
      renderSubBar(null);
      metaBar.replaceChildren();
      metaBar.hidden = true;
      discover.render(contentArea, getFilteredPackages(), catalog.packages);
      return;
    }

    // Idea Radar tab
    if (activeTab === 'idea') {
      renderIdeaRadar();
      return;
    }

    if (activeTab === 'library') {
      renderLibrary();
      return;
    }

    // Rankings tab
    if (activeTab === 'rankings') {
      renderSubBar(null);
      renderMetaBar([], [makePageSizeSelect()]);
      const query = rankingQueries[activeRanking];
      const matches = (packages: Package[]) => query
        ? new Set(matchRankingCandidates(packages, query).map(pkg => pkg.id)) : undefined;
      const renderMiss = () => {
        const row = ctx.ui.h('div', 'un-cmp-empty-acts');
        row.append(ctx.ui.h('span', 'un-cmp-muted', isZh
          ? '当前榜单没有相关结果，可以去全市场搜索。' : 'No match in this ranking. Search the full market instead.'));
        row.append(ctx.ui.button(isZh ? '在全市场搜索' : 'Search the full market', {
          size: 'sm', onClick: () => {
            activeTab = 'explore';
            submitPrimaryInput(query);
          },
        }));
        contentArea.append(row);
      };
      if (!isDownloadBoard(activeRanking)) {
        const pool = getFilteredPackages();
        const picks = activeRanking === 'picks';
        const rows = picks
          ? curated(pool).map(({ pkg, rank, reason }) => ({ ...receipt(pkg, selectedPlatform), rank, curatorNote: reason }))
          : lightest(pool).map(({ pkg, rank, tokens }) => ({
            ...receipt(pkg, selectedPlatform), rank, metricMain: '≈ ' + formatNum.format(tokens) + ' tokens',
          }));
        const ids = matches(pool);
        const visible = ids ? rows.filter(row => ids.has(row.id)) : rows;
        contentArea.append(ctx.ui.h('p', 'un-cmp-desc un-cmp-rule', picks ? ls.picksRule : ls.lightRule));
        if (picks && !authorPicks.length) {
          const empty = ctx.ui.h('div', 'un-cmp-curator-empty');
          empty.append(svgIcon(doc, 'compass', 28), ctx.ui.h('strong', null, ls.emptyPicks));
          contentArea.append(empty);
        } else if (!visible.length && query) renderMiss();
        else if (!visible.length) contentArea.append(ctx.ui.placeholder(s.rankingEmpty));
        else renderEntryList(visible, contentArea, true, true);
        return;
      }
      const issue = issues[activeRanking];
      if (!issue) {
        const preview = rankingPreviews[activeRanking] ?? (catalog ? prepareRankingPreview(catalog, activeRanking, Date.now()) : null);
        if (!preview) {
          contentArea.append(ctx.ui.placeholder(isZh ? '市场目录尚未就绪，暂时无法显示候选。' : 'The market catalog is unavailable. No candidates can be shown yet.'));
          return;
        }
        const rising = activeRanking === 'rising';
        const candidates = preview.catalog.packages.filter(pkg =>
          (!compatibleOnly || resolveOsCompat(pkg, selectedPlatform).allowed)
          && (!officialOnly || pkg.score.official || pkg.score.certified),
        ).sort((a, b) => a.id.localeCompare(b.id));
        const countOf = (pkg: Package) => rising ? pkg.score.weekly : pkg.score.downloads;
        const observed = candidates.filter(pkg => countOf(pkg) !== null);
        const fetching = refreshingIssues.has(activeRanking);
        const note = fetching ? (isZh ? '正在补取下载统计。' : 'Fetching download statistics.')
          : rising && !freshIndex ? (isZh ? '官方首发索引尚未取齐。' : 'The official first-release index is incomplete.')
          : (isZh ? '完整榜单尚未就绪。' : 'The complete ranking is not ready.');
        contentArea.append(ctx.ui.h('p', 'un-cmp-muted', note),
          ctx.ui.h('p', 'un-cmp-muted', isZh
            ? `当前候选 ${candidates.length} 项 · 取得下载统计 ${observed.length} 项 · 预览不标名次`
            : `${candidates.length} candidates · ${observed.length} with download data · unranked preview`));
        if (preview.source === 'registry') contentArea.append(ctx.ui.h('p', 'un-cmp-muted', isZh
          ? '预览数据来源：npm 搜索的滚动下载统计。' : 'Preview source: rolling download counts from npm search.'));
        if (!candidates.length) {
          if (query) { renderMiss(); return; }
          contentArea.append(ctx.ui.placeholder(isZh ? '当前资料和筛选条件下暂无可展示的候选。' : 'No candidates match the available data and filters.'));
          return;
        }
        const matchingIds = matches(candidates);
        const visible = matchingIds ? candidates.filter(pkg => matchingIds.has(pkg.id)) : candidates;
        if (!visible.length && query) { renderMiss(); return; }
        renderEntryList(visible.map(pkg => {
          const count = countOf(pkg);
          return { ...receipt(pkg, selectedPlatform), metricMain: count === null
            ? (isZh ? '下载统计暂缺' : 'Download data unavailable')
            : (rising ? (isZh ? `近 7 日 ${s.downloadsUnit(formatNum.format(count))}` : `${s.downloadsUnit(formatNum.format(count))} in 7 days`)
              : s.downloadsUnit(formatNum.format(count))) };
        }), contentArea, true, true);
        return;
      }
      // A previous complete board may still include an older or withdrawn release.
      // Keep its counts, but render only current items and never offer a stale install target.
      const packages = issue.catalog.packages.flatMap(row => {
        const current = pkgById.get(row.id);
        if (!current) return [];
        return [{ ...current, fresh: row.fresh, score: { ...current.score, window: row.score.window,
          downloads: activeRanking === 'hot' ? row.score.downloads : current.score.downloads,
          weekly: activeRanking === 'rising' ? row.score.weekly : current.score.weekly } }];
      }).filter(pkg =>
        (!compatibleOnly || resolveOsCompat(pkg, selectedPlatform).allowed)
        && (!officialOnly || pkg.score.official || pkg.score.certified),
      );
      const board = buildRanking({ ...issue.catalog, packages }, activeRanking, { platform: selectedPlatform, compatibleOnly: false }, query ? Infinity : 60);
      const matchingIds = matches(packages);
      const visible = matchingIds ? board.entries.filter(item => matchingIds.has(item.id)) : board.entries;
      const windowText = board.window ? `${board.window.start} ~ ${board.window.end}` : '';
      const ruleNote = activeRanking === 'hot' ? s.rankingHotRule(windowText)
        : isZh ? `近 ${board.officialNewDays} 日首发 · 按近 7 日 npm 下载量排序`
          : `First released in the last ${board.officialNewDays} days · ranked by 7-day npm downloads`;
      const updated = new Date(issue.publishedAt).toLocaleString(s.locale);
      contentArea.append(ctx.ui.h('p', 'un-cmp-desc un-cmp-rule', ruleNote),
        ctx.ui.h('p', 'un-cmp-muted', issue.source === 'catalog'
          ? (isZh ? '官方目录下载快照 · 读取于 ' + updated : 'Official catalog snapshot · read ' + updated)
          : (isZh ? '榜单更新于 ' + updated + ' · 每 6 小时检查一次' : 'Ranking updated ' + updated + ' · checked every 6 hours')));
      if (issue.source === 'registry') contentArea.append(ctx.ui.h('p', 'un-cmp-muted', isZh
        ? '数据来源：npm 实时搜索的滚动下载统计。' : 'Source: rolling download counts from live npm search.'));
      if ((attempts[activeRanking] ?? 0) > issue.publishedAt && !refreshingIssues.has(activeRanking)) {
        contentArea.append(ctx.ui.h('p', 'un-cmp-muted', isZh
          ? '本轮统计未取齐，仍显示上一次完整榜单。' : 'This update was incomplete. Showing the last complete ranking.'));
      }
      const ranks = new Set(visible.map(item => item.id));
      const withoutRank = matchingIds ? packages.filter(pkg => matchingIds.has(pkg.id) && !ranks.has(pkg.id)) : [];
      if (!visible.length && !withoutRank.length) {
        if (query) renderMiss();
        else contentArea.append(ctx.ui.placeholder(s.rankingEmpty));
        return;
      }
      const entries: Entry[] = visible.map((item) => ({
        ...item,
        metricMain: activeRanking === 'hot'
          ? s.downloadsUnit(formatNum.format(item.score.downloads ?? 0))
          : (isZh ? `近 7 日 ${s.downloadsUnit(formatNum.format(item.metricValue))}`
            : `${s.downloadsUnit(formatNum.format(item.metricValue))} in 7 days`),
      }));
      if (withoutRank.length) entries.push(...withoutRank.map(pkg => ({
        ...receipt(pkg, selectedPlatform),
        metricMain: isZh ? '统计期内 0 次下载 · 未上榜' : '0 downloads in the period · not ranked',
      })));
      renderEntryList(entries, contentArea, true, true);
      return;
    }

    if (!catalog) return;
    const filteredPool = getFilteredPackages();
    const filteredCatalog: Catalog = { ...catalog, packages: filteredPool };

    // Author View
    if (selectedAuthor) {
      const targetLower = selectedAuthor.toLowerCase();
      const matched = filteredPool.filter(
        (pkg) => authorOf(pkg).toLowerCase() === targetLower
          || pkg.metadata?.maintainers?.some((m) => m.toLowerCase() === targetLower),
      );
      const profileHref = authorHomeUrl(selectedAuthor, matched);
      renderSubBar({
        backLabel: returnFromAuthor ? s.backPrevious : s.backHome,
        onBack: goBackFromAuthor,
        title: s.authorViewTitle(selectedAuthor),
        desc: s.sectionPageSub(matched.length),
        action: profileHref
          ? externalLink(ctx, s.authorProfile, profileHref, { cls: 'un-cmp-link-pill', icon: 'arrow-square-out' })
          : null,
      });
      renderMetaBar([], [makeMatchSortSelect(), makePageSizeSelect()]);
      if (!matched.length) {
        renderEmptyWithRecovery(s.noCompatResults);
        return;
      }
      renderEntryList(sortMatchedEntries(compareCandidates(matched, selectedPlatform)), contentArea, true, true);
      return;
    }

    // Search / Multi-Need Recommendation View
    if (submittedQuery) {
      const plan = planNeeds(catalog, submittedQuery);
      const { needs, omitted } = plan;
      const filters = searchRestrictions(submittedQuery).map(rule => rule.label);
      const qqOverview = needs.length === 1 && !filters.length && !wantsLight(submittedQuery)
        && /^(?:qq(?:\s*群(?:聊)?)?|onebot|napcat)$/i.test(needs[0].term);
      const purposeGroups = qqOverview
        ? qqPurposeGroups(filteredCatalog.packages).filter(group => group.packages.length)
        : catalogPurposeGroups(filteredCatalog.packages, submittedQuery);
      if (purposeGroups) {
        const groups = purposeGroups;
        const total = new Set(groups.flatMap(group => group.packages.map(pkg => pkg.id))).size;
        renderSubBar({ backLabel: s.backHome, onBack: resetAllFilters,
          title: s.searchPageTitle(submittedQuery), desc: s.searchPageSub(total) });
        renderMetaBar([], [makePageSizeSelect()]);
        if (!total) renderEmptyWithRecovery(s.noResults);
        else contentArea.append(ctx.ui.h('p', 'un-cmp-muted', isZh
          ? '下方按主要用途分组，点开查看全部。卡片上的天平可加入对比。'
          : 'Expand a purpose below. Select the scales on a card to compare extensions.'));
        const exactName = submittedQuery.trim().normalize('NFKC').toLowerCase();
        const direct = searchCatalogGroups(filteredCatalog, submittedQuery, { platform: selectedPlatform, compatibleOnly: false }, plan)[0]?.hits
          .filter(hit => !retired(hit.item)).filter(hit => hit.item.name.normalize('NFKC').toLowerCase() === exactName || (qqOverview && hit.evidence.length))
          .slice(0, 3) ?? [];
        if (direct.length) {
          contentArea.append(ctx.ui.section(isZh ? '优先查看' : 'Top matches'));
          renderEntryList(direct.map(({ item, evidence }) => ({ ...receipt(item, selectedPlatform), searchEvidence: evidence })), contentArea, true);
        }
        for (const group of groups) {
          const details = ctx.ui.h('details', 'un-cmp-need-group un-cmp-qq-purpose');
          const label = isZh ? group.title : group.titleEn;
          details.append(ctx.ui.h('summary', null, `${label} · ${group.packages.length}`));
          details.addEventListener('toggle', () => {
            if (!details.open || details.childElementCount > 1) return;
            const packages = group.packages.slice().sort((a, b) => a.name.localeCompare(b.name, s.locale) || a.id.localeCompare(b.id));
            const entries = compareCandidates(packages, selectedPlatform).map(entry => ({
              ...entry, searchEvidence: discoveryEvidence(pkgById.get(entry.id)!).filter(feature => !qqOverview || feature.label.startsWith('QQ')
                || (group.id === 'voice' && feature.label === '语音转写')),
            }));
            renderEntryList(entries, details, true);
          }, { signal });
          contentArea.append(details);
        }
        return;
      }
      const groups = searchCatalogGroups(filteredCatalog, submittedQuery, { platform: selectedPlatform, compatibleOnly: false }, plan);
      const total = new Set(groups.flatMap(group => group.hits.map(hit => hit.item.id))).size;
      renderSubBar({
        backLabel: s.backHome,
        onBack: resetAllFilters,
        title: s.searchPageTitle(submittedQuery),
        desc: s.searchPageSub(total),
      });
      const grouped = groups.length > 1;
      const shortcuts = ctx.ui.h('nav', 'un-cmp-needs-nav');
      shortcuts.setAttribute('aria-label', isZh ? '跳到对应需求' : 'Jump to a need');
      renderMetaBar(grouped ? [shortcuts] : [], [makeMatchSortSelect(), makePageSizeSelect()]);
      if (filters.length) contentArea.append(ctx.ui.h('p', 'un-cmp-muted', filters.join(' · ')));
      if (omitted) contentArea.append(ctx.ui.h('p', 'un-cmp-muted', isZh
        ? '一次最多查看 8 项需求，还有 ' + omitted + ' 项请分开搜索。'
        : 'Up to 8 needs per search. Search the remaining ' + omitted + ' separately.'));
      if (!total && groups.length <= 1) {
        renderEmptyWithRecovery(filters.length ? filters.join(' · ') + ' · ' + s.noResults : s.noResults);
        return;
      }
      for (const group of groups) {
        const parent = grouped ? ctx.ui.h('section', 'un-cmp-need-group') : contentArea;
        const heading = ctx.ui.h('div', 'un-cmp-need-heading');
        if (grouped) {
          parent.tabIndex = -1;
          const label = group.term;
          heading.append(ctx.ui.h('strong', null, label),
            ctx.ui.h('span', 'un-cmp-muted', s.sectionPageSub(group.hits.length)));
          parent.append(heading);
          const jump = ctx.ui.h('button', 'un-cmp-scene-pill', label + ' · ' + group.hits.length);
          jump.type = 'button';
          jump.addEventListener('click', () => {
            parent.focus({ preventScroll: true });
            parent.scrollIntoView({ block: 'start' });
          });
          shortcuts.append(jump);
        }
        const fallbackGame = group.hits[0]?.fallbackGame;
        if (fallbackGame) parent.append(ctx.ui.placeholder(isZh
          ? `未找到明确提及「${fallbackGame}」的扩展，以下是其他游戏相关扩展。`
          : `No extension explicitly mentions “${fallbackGame}”. Related game extensions are shown below.`));
        const entries = compareCandidates(group.hits.map(hit => hit.item), selectedPlatform);
        if (entries.length) {
          const sorted = sortMatchedEntries(entries.map((entry, index) => ({
            ...entry, searchEvidence: group.hits[index]!.evidence, searchMissing: group.hits[index]!.missing,
          })));
          if (!grouped || sorted.length <= 3) renderEntryList(sorted, parent, true, !grouped);
          else {
            const list = ctx.ui.h('div', 'un-cmp-need-group');
            renderEntryList(sorted.slice(0, 3), list, true);
            const showAll = ctx.ui.button((isZh ? '查看全部 ' : 'Show all ') + sorted.length, { size: 'sm', onClick: () => {
              showAll.remove();
              list.replaceChildren();
              renderEntryList(sorted, list, true);
            } });
            heading.append(showAll);
            parent.append(list);
          }
        } else {
          parent.append(ctx.ui.placeholder(s.noResults), askCoo(submittedQuery));
          if (compatibleOnly || officialOnly) parent.append(ctx.ui.button(isZh ? '放宽平台和认证筛选' : 'Clear platform and certification filters', { size: 'sm', onClick: () => {
            officialOnly = false;
            compatibleOnly = false;
            compatCheck.setChecked(false);
            renderAll();
          } }));
        }
        if (grouped) contentArea.append(parent);
      }
      return;
    }

    // Active Curated Scene Filter
    if (activeSceneId) {
      const sc = CURATED_SCENES.find((x) => x.id === activeSceneId);
      renderSubBar(null);
      let hits: Package[] = [];
      if (sc?.guideCatId && sc.guidePurposeId) {
        const byPurpose = findByPurpose(filteredCatalog, sc.guideCatId, sc.guidePurposeId, {
          platform: selectedPlatform,
          compatibleOnly: false,
        });
        hits = byPurpose ? byPurpose.entries.map((e) => e.item) : [];
      }
      if (!hits.length && sc) {
        hits = searchCatalog(filteredCatalog, sc.query, { platform: selectedPlatform, compatibleOnly: false });
      }
      const sceneLabel = sc ? (s.sceneLabels[sc.id] ?? sc.query) : '';
      renderMetaBar(
        [ctx.ui.h('span', 'un-cmp-muted un-cmp-num', `${sceneLabel} · ${s.sectionPageSub(hits.length)}`)],
        [makeMatchSortSelect(), makePageSizeSelect()],
      );
      if (!hits.length) {
        renderEmptyWithRecovery(s.noCompatResults);
        return;
      }
      renderEntryList(sortMatchedEntries(compareCandidates(hits, selectedPlatform)), contentArea, false, true);
      return;
    }

    // Explore: All / Fresh / Curated Category
    renderSubBar(null);
    const updatedDate = new Date(catalog.generatedAt);

    if (activeCategory === 'fresh') {
      const dateOf = (pkg: Package) => Math.max(...pkg.fresh.map((f) => Date.parse(f.date)));
      const freshItems = filteredPool
        .filter((pkg) => isFresh(pkg))
        .sort((a, b) => dateOf(b) - dateOf(a) || a.id.localeCompare(b.id));
      renderMetaBar(
        [ctx.ui.h('span', 'un-cmp-muted un-cmp-num', `${s.sectionPageSub(freshItems.length)} · ${s.freshSub}`)],
        [makePageSizeSelect()],
      );
      if (!freshItems.length) {
        renderEmptyWithRecovery(s.emptySection);
        return;
      }
      renderEntryList(freshItems.map((p) => receipt(p, selectedPlatform)), contentArea, true, true);
      return;
    }

    const scoped = activeCategory === 'all'
      ? filteredPool
      : filteredPool.filter((pkg) => classifyPackage(pkg) === activeCategory);
    const sorted = sortPackages(scoped);

    const statusText = activeCategory === 'all'
      ? s.sectionPageSub(sorted.length)
      : `${s.categoryNames[activeCategory]} · ${s.sectionPageSub(sorted.length)}`;
    const statusEl = ctx.ui.h('span', 'un-cmp-muted un-cmp-num', statusText);
    statusEl.title = updatedDate.toLocaleString(s.locale);

    const shuffle = ctx.ui.button(s.shuffleBrowse, {
      size: 'sm', onClick: () => {
        shuffleSeed = Math.random().toString(36).slice(2);
        currentPageIdx = 0;
        renderContentOnly();
      },
    });
    renderMetaBar([statusEl], [makeBrowseSortSelect(), shuffle, makePageSizeSelect()]);
    if (!sorted.length) {
      renderEmptyWithRecovery(s.noCompatResults);
      return;
    }
    renderEntryList(
      sorted.map((p) => receipt(p, selectedPlatform)),
      contentArea,
      activeCategory === 'all',
      true,
    );
  }

  function renderAll(): void {
    const library = activeTab === 'library';
    root.classList.toggle('un-cmp-library', library);
    compatCheck.el.hidden = library;
    officialFilter.hidden = library || activeTab === 'idea';
    officialFilter.setAttribute('aria-pressed', String(officialOnly));
    rankingBar.hidden = activeTab !== 'rankings';
    rankingActions.hidden = rankingBar.hidden || !isDownloadBoard(activeRanking) || !!ctx.standalone;
    examples.hidden = activeTab !== 'explore' || !!selectedAuthor || !!submittedQuery || activeCategory !== 'all';
    shelfBar.hidden = activeTab !== 'library';
    updateBadge();
    for (const { id, button } of rankingTabs) button.setAttribute('aria-pressed', String(id === activeRanking));
    renderCategoryBar();
    renderContentOnly();
    renderCompareTray();
  }

  // The bundled catalog supplements declarations only when the registry version agrees.
  const bundled = ctx.invoke<Catalog>('snapshot', ['enhanced-catalog.json']).catch(() => null);
  const detected = ctx.invoke<Platform>('platform').catch(() => hostPlatform);

  let freshIndex = false;
  let marketComplete = false;
  const adopt = (next: Catalog) => {
    catalog = next;
    pkgById = new Map(next.packages.map(pkg => [pkg.id, pkg]));
    for (let i = compareIds.length - 1; i >= 0; i--) if (!pkgById.has(compareIds[i])) compareIds.splice(i, 1);
    for (const id of ['hot', 'rising'] as const) {
      delete rankingPreviews[id];
      if (next.source !== 'host') {
        const saved = prepareRankingIssue(next, id, Date.now(), {});
        if (saved && (!issues[id] || saved.publishedAt > issues[id]!.publishedAt)) issues[id] = saved;
      }
    }
    updateBadge();
  };
  const loadInitial = async () => {
    if (refreshing || signal.aborted) return;
    if (books.loaded) void books.load();
    refreshing = true;
    refreshMarket.disabled = true;
    marketStatus.textContent = isZh ? '正在读取市场…' : 'Reading marketplace…';
    const readCategory = async (kind: 'world' | 'provider' | 'bot'): Promise<MarketResponse> => {
      const response = await fetch(`/api/extensions/search?kind=${kind}`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]), cache: 'no-store',
        headers: { 'x-cortico-language': ctx.language },
      });
      if (!response.ok) throw new Error(`market ${response.status}`);
      const data = await response.json() as MarketResponse;
      if (!Array.isArray(data.hits) || data.partial) throw new Error('incomplete market');
      return { ...data, hits: data.hits.map(hit => ({ ...hit, kind })) };
    };
    try {
      if (ctx.standalone) {
        const base = await bundled;
        if (!base) throw new Error('snapshot');
        if (ctx.standalone === 'file') {
          if (signal.aborted) return;
          adopt(base);
          marketStatus.textContent = (isZh ? '本地预览 · ' : 'Local preview · ') + s.sectionPageSub(base.packages.length)
            + ' · ' + new Date(base.generatedAt).toLocaleString(s.locale);
          renderAll();
          return;
        }
        const latest = await readOfficialCatalog(base, AbortSignal.any([signal, AbortSignal.timeout(10_000)]));
        if (signal.aborted) return;
        adopt(latest);
        freshIndex = true;
        marketStatus.textContent = (isZh ? '官方目录 · ' : 'Official catalog · ') + s.sectionPageSub(latest.packages.length)
          + ' · ' + new Date(latest.generatedAt).toLocaleString(s.locale);
        if (activeTab !== 'idea' || !submittedIdea) renderAll();
        return;
      }
      const responses = await Promise.all((['world', 'provider', 'bot'] as const).map(async kind => {
        try { return await readCategory(kind); }
        catch {
          if (signal.aborted) return null;
          return readCategory(kind).catch(() => null);
        }
      }));
      if (signal.aborted) return;
      if (responses.some(row => row === null)) throw new Error('incomplete market');
      const complete = responses.filter(row => row !== null);
      const [host, extra] = await Promise.all([detected, bundled]);
      if (signal.aborted) return;
      hostPlatform = host;
      if (!platformChosen) {
        selectedPlatform = hostPlatform;
        platformSelect.value = selectedPlatform;
      }
      const now = new Date();
      retainRankingCounts(complete, catalog, now);
      if (!complete[0]?.hits.length || complete.some(row => row.index?.error)) throw new Error('incomplete market');
      const latest = mergeLiveMarket(complete, extra, now);
      adopt(latest);
      ctx.memo.set(savedMarketKey, latest);
      marketComplete = true;
      freshIndex = complete.every(row => row.index && !row.index.error && !row.index.stale);
      const timestamp = now.toLocaleTimeString(s.locale);
      marketStatus.textContent = isZh
        ? `市场获取于 ${timestamp} · 共 ${latest.universe} 个扩展${freshIndex ? '' : ' · 官方索引可能落后'}`
        : `Market fetched at ${timestamp} · ${latest.universe} extensions${freshIndex ? '' : ' · Official index may lag'}`;
      // Keep evidence, expanded branches and drafts from the submitted scan visible
      // until the user explicitly runs another scan.
      if (activeTab !== 'idea' || !submittedIdea || !contentArea.querySelector('.un-cmp-verdict')) renderAll();
    } catch {
      if (signal.aborted) return;
      marketComplete = false;
      if (!catalog) {
        const fallback = await bundled;
        if (signal.aborted) return;
        if (fallback) { adopt(fallback); renderAll(); }
      }
      marketStatus.textContent = catalog
        ? (isZh ? `市场未取齐 · 沿用 ${new Date(catalog.generatedAt).toLocaleString(s.locale)} 的完整目录` : `Market refresh incomplete · using the complete catalog from ${new Date(catalog.generatedAt).toLocaleString(s.locale)}`)
        : (isZh ? '市场目录暂未取齐，请点「刷新市场」重试。' : 'Market catalog incomplete. Select Refresh market to retry.');
      if (!catalog) {
        if (activeTab === 'rankings') renderContentOnly();
        else contentArea.replaceChildren(ctx.ui.placeholder(marketStatus.textContent));
      }
    } finally {
      refreshing = false;
      if (!signal.aborted) refreshMarket.disabled = false;
    }
  };

  async function refreshRankings(manual?: RankingId) {
    const source = catalog;
    if (ctx.standalone || !source || !marketComplete || signal.aborted || refreshing || refreshingIssues.size) return;
    const now = Date.now();
    const indexComplete = freshIndex;
    const due = manual ? [manual] : (['hot', 'rising'] as const).filter(id => now - (attempts[id] ?? 0) >=
      (issues[id] && issues[id]!.publishedAt >= (attempts[id] ?? 0) ? RANKING_INTERVAL_MS : RANKING_RETRY_MS)
      && (id === 'hot' || indexComplete || !issues.rising));
    let fallback: Promise<RegistryRanking | null> | undefined;
    if (!due.length) return;
    refreshRanking.disabled = true;
    await Promise.all(due.map(async id => {
      attempts[id] = now;
      ctx.memo.set(`ranking-attempts-v2:${s.lang}`, attempts);
      refreshingIssues.add(id);
      if (activeTab === 'rankings') renderContentOnly();
      try {
        const window: DownloadWindow = id === 'hot' ? 'month' : 'week';
        const sameDay = source.generatedAt.slice(0, 10) === new Date(now).toISOString().slice(0, 10);
        const missing = source.packages.filter(pkg => (id === 'hot' || isRisingCandidate(pkg, source))
          && (manual || !sameDay || (id === 'hot' ? pkg.score.downloads : pkg.score.weekly) === null)).map(pkg => pkg.id);
        const counts: Record<string, number> = Object.create(null);
        for (let i = 0; i < missing.length && !signal.aborted; i += 1000) {
          const result = await ctx.invoke<RankingDownloadResult>('ranking-downloads', [missing.slice(i, i + 1000), window, Boolean(manual)]).catch(() => null);
          if (result?.counts) Object.assign(counts, result.counts);
          if (result?.rateLimited) break;
        }
        if (signal.aborted || source !== catalog || new Date().toISOString().slice(0, 10) !== new Date(now).toISOString().slice(0, 10)) return;
        const canPublish = id === 'hot' || indexComplete;
        let issue = canPublish ? prepareRankingIssue(source, id, now, counts, undefined, !!manual) : null;
        if (!issue) {
          fallback ??= ctx.invoke<RegistryRanking>('registry-ranking').catch(() => null);
          const alternate = await fallback;
          if (signal.aborted) return;
          if (source !== catalog || new Date().toISOString().slice(0, 10) !== new Date(now).toISOString().slice(0, 10)) return;
          if (canPublish) issue = prepareRankingIssue(source, id, now, counts, alternate?.[window], !!manual);
          if (!issue) rankingPreviews[id] = prepareRankingPreview(source, id, now, counts, alternate?.[window]);
        }
        if (issue) {
          issues[id] = issue;
          ctx.memo.set(`ranking-issues-v2:${s.lang}`, issues);
        }
      } finally {
        refreshingIssues.delete(id);
        if (!signal.aborted && !refreshingIssues.size) refreshRanking.disabled = false;
        if (!signal.aborted && activeTab === 'rankings') renderContentOnly();
      }
    }));
  }

  const marketTimer = doc.defaultView?.setInterval(() => {
    if (ctx.standalone !== 'file' && doc.visibilityState === 'visible') void loadInitial();
  }, 30 * 60_000);
  const rankingTimer = doc.defaultView?.setInterval(() => {
    if (doc.visibilityState === 'visible') void refreshRankings();
  }, 60_000);
  signal.addEventListener('abort', () => {
    doc.defaultView?.clearInterval(marketTimer);
    doc.defaultView?.clearInterval(rankingTimer);
  }, { once: true });
  void books.load();
  if (catalog) renderAll();
  void detected.then(platform => {
    if (signal.aborted || platformChosen || selectedPlatform === platform) return;
    selectedPlatform = hostPlatform = platform;
    platformSelect.value = platform;
    if (catalog) renderAll();
  });
  // Allow immediate local searches while the host fetches all categories.
  void bundled.then(base => {
    if (!base || catalog || signal.aborted) return;
    adopt(base);
    marketStatus.textContent = (isZh ? '正在刷新 · 内置目录 ' : 'Refreshing · bundled catalog ') +
      new Date(base.generatedAt).toLocaleString(s.locale);
    renderAll();
  });
  void loadInitial().then(() => refreshRankings());
}

const bundle: WebUiClientBundle = {
  panels: {
    compass: {
      mount: mountCompass,
    },
  },
};

export default bundle;
