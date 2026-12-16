import { classifyPackage, type CuratedSection } from '../compass/classify.ts';
import type { Package, Platform } from '../compass/types.ts';
import type { PhosphorIconId as IconId } from './icons-data.ts';

export { classifyPackage, type CuratedSection };

/**
 * 8 distinct low-saturation pastel tones + 'accent' (host theme accent for "All").
 * Zero tone collision across categories; paired light/dark tokens live in style.css.
 */
export type CategoryTone =
  | 'accent'
  | 'amber'
  | 'cerulean'
  | 'lavender'
  | 'sakura'
  | 'mint'
  | 'coral'
  | 'indigo'
  | 'slate'
  | 'teal';

export type CategoryKey = 'all' | 'fresh' | CuratedSection;

export interface CategoryMeta {
  icon: IconId;
  tone: CategoryTone;
}

export const CATEGORY_ORDER: readonly CategoryKey[] = [
  'all',
  'fresh',
  'chat',
  'media',
  'daily',
  'game',
  'creative',
  'work',
  'infra',
  'memory',
];

export const CATEGORY_META: Readonly<Record<CategoryKey, CategoryMeta>> = {
  all: { icon: 'compass', tone: 'accent' },
  fresh: { icon: 'sparkle', tone: 'amber' },
  chat: { icon: 'chat-circle-dots', tone: 'cerulean' },
  media: { icon: 'music-notes', tone: 'lavender' },
  daily: { icon: 'sun-horizon', tone: 'sakura' },
  game: { icon: 'game-controller', tone: 'mint' },
  creative: { icon: 'palette', tone: 'coral' },
  work: { icon: 'briefcase', tone: 'indigo' },
  memory: { icon: 'sparkle', tone: 'teal' },
  infra: { icon: 'gear-six', tone: 'slate' },
};

export type OfficialTagSeverity = 'ok' | 'neutral' | 'warn' | 'danger';

export interface OfficialTagBadge {
  id: string;
  severity: OfficialTagSeverity;
  /** Whether to surface on compact gallery cards (high-signal decision tags only). */
  onCard: boolean;
}

export interface OsCompatibilityView {
  /** Whether usable on the currently selected OS. */
  allowed: boolean;
  /** True only when the package explicitly restricts platforms (or has Win-only binary evidence). */
  restricted: boolean;
  /** Non-null only when restricted (e.g. ['win32'] or ['!darwin']); null means standard cross-platform. */
  included: readonly Platform[] | null;
  excluded: readonly Platform[];
}

export interface ContextFootprint {
  tier: 'light' | 'medium' | 'heavy' | null;
  chars: number | null;
  tools: number | null;
}

const ALL_DESKTOP: readonly Platform[] = ['win32', 'darwin', 'linux'];

/**
 * Official Cortico OS semantics:
 * - No `os` field declared => compatible with all platforms by default (zero "unverified" spam).
 * - Explicit `os` field (or confirmed Windows-only desktop binary clue) => enforce inclusions/exclusions.
 */
export function resolveOsCompat(
  item: Pick<Package, 'os' | 'implicitWinOnly'>,
  platform: Platform,
): OsCompatibilityView {
  if (item.implicitWinOnly) {
    return {
      allowed: platform === 'unknown' || platform === 'win32',
      restricted: true,
      included: ['win32'],
      excluded: ['darwin', 'linux'],
    };
  }
  if (!item.os.length) {
    return {
      allowed: true,
      restricted: false,
      included: null,
      excluded: [],
    };
  }
  const positives = item.os
    .filter((entry) => !entry.startsWith('!'))
    .filter((entry): entry is Platform => entry === 'win32' || entry === 'darwin' || entry === 'linux');
  const hasAny = item.os.includes('any');
  const excluded = item.os
    .filter((entry) => entry.startsWith('!'))
    .map((entry) => entry.slice(1))
    .filter((entry): entry is Platform => entry === 'win32' || entry === 'darwin' || entry === 'linux');

  const effective = hasAny || positives.length === 0
    ? ALL_DESKTOP.filter((os) => !excluded.includes(os))
    : positives.filter((os) => !excluded.includes(os));

  const coversAllDesktop = ALL_DESKTOP.every((os) => effective.includes(os));
  const allowed = platform === 'unknown' || effective.includes(platform);

  return {
    allowed,
    restricted: !coversAllDesktop,
    included: coversAllDesktop ? null : effective,
    excluded,
  };
}

const OFFICIAL_TAG_SPEC: readonly { id: string; severity: OfficialTagSeverity; onCard: boolean }[] = [
  // Show the most consequential conditions before convenience tags on compact cards.
  { id: 'unsafe', severity: 'danger', onCard: true },
  { id: 'unofficial-api', severity: 'warn', onCard: true },
  { id: 'high-cost', severity: 'warn', onCard: true },
  { id: 'sensitive-data', severity: 'warn', onCard: true },
  { id: 'injection-risk', severity: 'warn', onCard: true },
  { id: 'requires-key', severity: 'neutral', onCard: true },
  { id: 'external-setup', severity: 'neutral', onCard: true },
  { id: 'requires-extension', severity: 'neutral', onCard: false },
  { id: 'local', severity: 'ok', onCard: true },
  { id: 'experimental', severity: 'neutral', onCard: false },
];

/** Extracts curated official TAGS.md badges directly from package.tags. */
export function extractOfficialTags(pkg: Pick<Package, 'tags'>): OfficialTagBadge[] {
  const set = new Set(pkg.tags);
  return OFFICIAL_TAG_SPEC.filter((spec) => set.has(spec.id));
}

/** Objective context footprint derived from declared chars + tool count (omits "unverified" filler). */
export function summarizeContext(pkg: Pick<Package, 'context' | 'tags'>): ContextFootprint {
  const { chars, tools } = pkg.context;
  if (chars === null || tools === null) {
    return { tier: pkg.tags.includes('high-cost') ? 'heavy' : null, chars: null, tools: null };
  }
  const c = chars ?? 0;
  const t = tools ?? 0;
  if (pkg.tags.includes('high-cost') || c > 1500 || t > 10) {
    return { tier: 'heavy', chars, tools };
  }
  if (c <= 300 && t <= 3) {
    return { tier: 'light', chars, tools };
  }
  return { tier: 'medium', chars, tools };
}

export interface CuratedScene {
  id: string;
  section: CuratedSection;
  query: string;
  guideCatId?: string;
  guidePurposeId?: string;
}

/** Balanced ecosystem quick-pick scenes across categories (not skewed toward QQ). */
export const CURATED_SCENES: readonly CuratedScene[] = [
  { id: 'qq-chat', section: 'chat', query: 'QQ 群', guideCatId: 'qq', guidePurposeId: 'join' },
  { id: 'qq-history', section: 'chat', query: '群消息整理', guideCatId: 'qq', guidePurposeId: 'organize' },
  { id: 'wechat', section: 'chat', query: '微信', guideCatId: 'qq', guidePurposeId: 'wechat' },
  { id: 'listen-together', section: 'media', query: '一起听歌', guideCatId: 'music', guidePurposeId: 'together' },
  { id: 'lyrics', section: 'media', query: '歌词', guideCatId: 'music', guidePurposeId: 'lyrics' },
  { id: 'tts', section: 'media', query: '语音合成', guideCatId: 'music', guidePurposeId: 'read-aloud' },
  { id: 'diary-memory', section: 'daily', query: '记忆 日记' },
  { id: 'tarot', section: 'daily', query: '塔罗', guideCatId: 'schedule', guidePurposeId: 'tarot' },
  { id: 'travel-pet', section: 'daily', query: '桌宠 陪伴' },
  { id: 'rpg', section: 'game', query: '跑团 桌游', guideCatId: 'game', guidePurposeId: 'rpg' },
  { id: 'game-buddy', section: 'game', query: '游戏 陪玩', guideCatId: 'game', guidePurposeId: 'game-buddy' },
  { id: 'image-gen', section: 'creative', query: '生图 绘图 创作' },
  { id: 'todo-remind', section: 'work', query: '日程 提醒', guideCatId: 'schedule', guidePurposeId: 'remind' },
  { id: 'web-search', section: 'work', query: '网页搜索 浏览器', guideCatId: 'work', guidePurposeId: 'web-search' },
  { id: 'office', section: 'work', query: '办公 文档', guideCatId: 'work', guidePurposeId: 'office' },
  { id: 'weather', section: 'work', query: '天气', guideCatId: 'schedule', guidePurposeId: 'weather' },
  { id: 'provider-model', section: 'infra', query: '模型', guideCatId: 'infra', guidePurposeId: 'model' },
  { id: 'diagnose', section: 'infra', query: '诊断 监控', guideCatId: 'infra', guidePurposeId: 'diagnose' },
];
