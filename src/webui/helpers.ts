import type { CompassContext } from './context.ts';
import type { ExtensionPackageDetail } from 'cortico/web/server.ts';
import { npmArchiveFor } from '../compass/live-market.ts';
import type { discoveryEvidence } from '../compass/evidence.ts';
import {
  checkInstallTarget,
  installCheckedTarget,
  isInstallableKind,
  type CompassInstallTarget,
} from '../compass/install.ts';
import type { compareCandidates, receipt } from '../compass/search.ts';
import {
  platforms,
  type Catalog,
  type DiscussionComment,
  type Package,
  type Platform,
  type Release,
} from '../compass/types.ts';
import { svgIcon, type IconId } from './icons.ts';
import { formatOsLabel, type PanelStrings } from './i18n.ts';
import { resolveOsCompat } from './catalog-view.ts';

export type CompassDataFile = 'enhanced-catalog.json' | 'release-history.json' | 'discussions.json';

export type Entry = ReturnType<typeof receipt>
  & Partial<Pick<ReturnType<typeof compareCandidates>[number], 'relative'>>
  & {
    searchEvidence?: ReturnType<typeof discoveryEvidence>;
    searchMissing?: string[];
    guideMatch?: string;
    matchedConditions?: string[];
    rank?: number;
    metricMain?: string;
    metricSub?: string;
    freshNote?: string;
    curatorNote?: string;
  };

export function authorOf(item: Pick<Package, 'metadata'>): string {
  return (item.metadata?.author ?? item.metadata?.maintainers?.[0] ?? '').trim();
}

export function githubRepo(raw?: string): string | null {
  const match = (raw ?? '').replace(/^git\+/, '').match(/^https?:\/\/github\.com\/([^/\s]+)\/([^/\s#?.]+)/i);
  return match ? `https://github.com/${match[1]}/${match[2].replace(/\.git$/i, '')}` : null;
}

export function authorHomeUrl(author: string, items: readonly Package[]): string | null {
  for (const item of items) {
    const repo = githubRepo(item.metadata?.repository);
    if (repo) return repo.split('/').slice(0, 4).join('/');
  }
  return /^[a-z0-9-]+$/i.test(author) ? `https://github.com/${author}` : null;
}

export function conflictReportUrl(item: Entry, currentPlatform: Platform): string | null {
  const repo = githubRepo(item.metadata?.repository);
  if (repo) {
    const title = `[反馈/冲突] ${item.name} (${item.id}@${item.version})`;
    const body = [
      `- 扩展：\`${item.id}\` @ \`${item.version}\``,
      `- 系统：${platforms[currentPlatform]}`,
      '- 问题描述（如与其他扩展同时启用发生冲突，请注明另一扩展名称）：',
      '',
    ].join('\n');
    return `${repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }
  return item.sources.discussion ?? null;
}

export function isSafeHttpsUrl(href: string | undefined): href is string {
  if (!href) return false;
  try {
    return new URL(href).protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidNpmArchive(archive: string | undefined): URL | null {
  if (!archive) return null;
  try {
    const url = new URL(archive);
    if (url.origin !== 'https://registry.npmjs.org' || !url.pathname.endsWith('.tgz')) return null;
    return url;
  } catch {
    return null;
  }
}

export function externalLink(
  ctx: CompassContext,
  label: string,
  href: string,
  opts?: { cls?: string; icon?: IconId; title?: string },
): HTMLAnchorElement | HTMLSpanElement {
  if (!isSafeHttpsUrl(href)) {
    return ctx.ui.h('span', opts?.cls ?? 'un-cmp-muted', label);
  }
  const doc = ctx.root.ownerDocument;
  const a = ctx.ui.h('a', opts?.cls ?? 'un-cmp-link');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  if (opts?.title) a.title = opts.title;
  if (opts?.icon) a.append(svgIcon(doc, opts.icon, 14, 'un-cmp-ico'));
  if (label) a.append(ctx.ui.h('span', null, label));
  return a;
}

export interface CompassServices {
  canInstall: boolean;
  getCatalog(): Catalog | null;
  getPlatform(): Platform;
  getStrings(): PanelStrings;
  isZh(): boolean;
  isInstalled(id: string, version: string): boolean;
  loadReleases(id: string, signal: AbortSignal): Promise<Release[]>;
  loadDiscussions(id: string, signal: AbortSignal): Promise<DiscussionComment[]>;
  installPackage(item: Entry, version: string, trigger?: HTMLButtonElement): Promise<boolean>;
  downloadArchive(archive: string, trigger?: HTMLButtonElement): Promise<boolean>;
  copyPackageId(id: string): Promise<void>;
}

export function createCompassServices(
  ctx: CompassContext,
  getCatalog: () => Catalog | null,
  getPlatform: () => Platform,
  getStrings: () => PanelStrings,
): CompassServices {
  const installedKeys = new Set<string>();
  const activeObjectUrls = new Set<string>();
  let installing = false;

  ctx.own({
    dispose() {
      for (const url of activeObjectUrls) {
        URL.revokeObjectURL(url);
      }
      activeObjectUrls.clear();
    },
  });

  return {
    canInstall: !ctx.standalone,
    getCatalog,
    getPlatform,
    getStrings,
    isZh: () => {
      const lang = getStrings().lang;
      return lang === 'zh' || lang === 'zh-Hant';
    },
    isInstalled: (id, version) => installedKeys.has(`${id}@${version}`),

    async loadReleases(id, signal) {
      if (ctx.standalone) {
        const history = await ctx.invoke<import('../compass/types.ts').ReleaseCatalog>('snapshot', ['release-history.json']);
        return history.packages[id] ?? [];
      }
      const response = await fetch(`/api/extensions/package?${new URLSearchParams({ name: id })}`, {
        signal, cache: 'no-store', headers: { 'x-cortico-language': ctx.language },
      });
      if (!response.ok) throw new Error(`package ${response.status}`);
      const detail = await response.json() as ExtensionPackageDetail;
      return detail.history.map(release => ({
        version: release.version, date: release.date, archive: npmArchiveFor(id, release.version),
        os: release.version === detail.version ? detail.os ?? [] : [],
        contract: release.problems?.length ? 'mismatch' : 'matches',
        deprecated: release.version === detail.version ? detail.deprecated : undefined,
        prerelease: release.version.split('+')[0]!.includes('-'),
      }));
    },

    async loadDiscussions(id, signal) {
      if (ctx.standalone) {
        const feed = await ctx.invoke<import('../compass/types.ts').DiscussionCatalog>('snapshot', ['discussions.json']);
        return feed.packages[id]?.comments ?? [];
      }
      const response = await fetch(`/api/extensions/comments?${new URLSearchParams({ name: id })}`, { signal, cache: 'no-store' });
      if (!response.ok) throw new Error(`comments ${response.status}`);
      const data = await response.json() as { comments: Array<{ id: string; author: string; body: string; createdAt: string; replies?: DiscussionComment[] }> };
      return data.comments;
    },

    async installPackage(item, version, trigger) {
      if (ctx.standalone) return false;
      const s = getStrings();
      const catalog = getCatalog();
      const pkg = catalog?.packages.find((entry) => entry.id === item.id);
      const kind = pkg?.kind;
      if (!pkg || !isInstallableKind(kind) || !version) return false;
      if (installing) {
        ctx.ui.toast(s.installWaitCurrent, 'bad');
        return false;
      }
      const target: CompassInstallTarget = { name: item.id, version, kind };
      const reqInit: RequestInit = {
        signal: ctx.signal,
        credentials: 'same-origin',
        headers: { 'x-cortico-language': ctx.language },
      };

      installing = true;
      const lock = ctx.ui.disable(trigger);
      let busyHandle: { dispose(): void } | null = null;
      try {
        busyHandle = ctx.ui.busy(s.installCheckingTitle, s.installBusyDesc(target.name, target.version));
        await checkInstallTarget('', target, reqInit);
        busyHandle.dispose();
        busyHandle = null;
        if (ctx.signal.aborted) return false;

        const zh = s.lang === 'zh' || s.lang === 'zh-Hant';
        const current = version === pkg.version;
        const notes = current ? [
          `${zh ? '平台声明' : 'Platform declaration'} · ${formatOsLabel(resolveOsCompat(pkg, getPlatform()), s)}`,
          `${zh ? '接入要求' : 'Setup'} · ${pkg.setup.map(requirement => requirement.label).join(' / ') ||
            (zh ? '目录未记录' : 'Not recorded in the catalog')}`,
        ] : [zh ? '所选历史版本的接入要求请以该版本说明为准。' : 'See the selected release notes for setup requirements.'];
        const confirmed = await ctx.ui.confirm({
          title: s.installToCoo,
          body: [s.installConfirmBody(target.name, target.version), ...notes].join('\n\n'),
        });
        if (!confirmed || ctx.signal.aborted) return false;

        busyHandle = ctx.ui.busy(s.installBusyTitle, s.installBusyDesc(target.name, target.version));
        const ok = await installCheckedTarget('', target, reqInit);
        busyHandle.dispose();
        busyHandle = null;
        if (ctx.signal.aborted) return false;

        if (ok) {
          installedKeys.add(`${target.name}@${target.version}`);
          ctx.ui.toast(s.installSuccessToast(item.name), 'ok');
          return true;
        }
        ctx.ui.toast(s.installUnconfirmed, 'bad');
        return false;
      } catch (err) {
        busyHandle?.dispose();
        if (!ctx.signal.aborted) {
          const msg = err instanceof Error ? err.message : String(err);
          ctx.ui.toast(s.installFailed(msg), 'bad');
        }
        return false;
      } finally {
        busyHandle?.dispose();
        lock.dispose();
        installing = false;
      }
    },

    async downloadArchive(archive, trigger) {
      const s = getStrings();
      const url = isValidNpmArchive(archive);
      if (!url) {
        ctx.ui.toast(s.downloadUrlPending, 'bad');
        return false;
      }
      const lock = ctx.ui.disable(trigger);
      try {
        const res = await fetch(url.href, { credentials: 'omit', signal: ctx.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (ctx.signal.aborted) return false;
        const objectUrl = URL.createObjectURL(blob);
        activeObjectUrls.add(objectUrl);
        const anchor = ctx.ui.h('a');
        anchor.href = objectUrl;
        anchor.download = decodeURIComponent(url.pathname.split('/').at(-1) ?? 'extension.tgz');
        anchor.click();
        ctx.timeout(() => {
          URL.revokeObjectURL(objectUrl);
          activeObjectUrls.delete(objectUrl);
        }, 60_000);
        ctx.ui.toast(s.savedToBrowser, 'ok');
        return true;
      } catch {
        if (!ctx.signal.aborted) {
          ctx.ui.toast(s.downloadFailedToast, 'bad');
        }
        return false;
      } finally {
        lock.dispose();
      }
    },

    async copyPackageId(id) {
      const s = getStrings();
      try {
        await navigator.clipboard.writeText(id);
        if (!ctx.signal.aborted) ctx.ui.toast(s.copiedPackageId(id), 'ok');
      } catch {
        if (!ctx.signal.aborted) ctx.ui.drawer(s.copyPackageId, id);
      }
    },
  };
}
