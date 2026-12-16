import { createMarketCache } from '../compass/official.ts';
import { editLibrary, followedUpdates, readLibrary, type Library } from '../compass/library.ts';
import { readRegistryRanking, type RegistryRanking } from './registry-ranking.ts';
import { createRankingDownloadCache, validRankingNames } from './ranking-downloads.ts';
import { CompassOverlay } from './overlay.ts';
import type { WorldHost } from 'cortico/core/types.ts';
import { join } from 'node:path';
import { isUpdateInterval, mergeUpdates, startUpdateWatcher } from './update-watcher.ts';
import { readFile } from 'node:fs/promises';
import type { Language } from 'cortico/core/language.ts';
import type { WorldDefinition } from 'cortico/world.ts';
import type { ToolDef } from 'cortico/core/types.ts';
import type { WebUiBadge } from 'cortico/web/shared/webui-protocol.ts';
import { chatReceipt } from '../compass/chat.ts';
import { detectPlatform } from '../compass/search.ts';
import { platforms, type Catalog, type Platform } from '../compass/types.ts';
import { resolveLang } from '../web/strings.ts';

const declarations = [
  { name: 'compass_recommend', description: '主人想找、接入或推荐 Coo 扩展时用。query 保留原话和限制。复杂口语、别称可用 needs 补充常用名，按独立需求分项，保留功能组合。分项告诉主人扩展名、用途、在市场搜的完整包名。无需开界面。', summary: { zh: '按自然语言需求并列比较候选。', en: 'Find extensions for a list of needs.' } },
  { name: 'compass_compare', description: '按包名、扩展名或同类名称对比，最多 6 项。', summary: { zh: '比较同类扩展。', en: 'Compare extensions in the same group.' } },
  { name: 'compass_check_idea', description: '查找与开发想法相似的市场条目，最多 5 项和各 4 个工具名。', summary: { zh: '检索扩展创意的现有方案。', en: 'Find existing extensions and their declared tools.' } },
].map(spec => ({
  ...spec, tags: ['read'] as const,
  parameters: {
    type: 'object' as const,
    properties: {
      query: { type: 'string' as const, description: '1–1000 字。例：我想接入微信和 QQ' },
      ...(spec.name === 'compass_recommend' ? {
        needs: { type: 'array' as const, items: { type: 'string' as const }, description: '可选，最多 8 项，每项 1–96 字。如 ["微信","QQ"]。保留群聊等具体要求，勿猜包名。' },
      } : {}),
      compatibleOnly: { type: 'boolean' as const, description: '推荐和对比时仅展示宿主系统兼容项，默认开启' },
    },
    required: ['query'],
  },
}));

interface WebUiCopy {
  panelTitle: string;
  panelDesc: string;
  badgeHost: string;
  platformUnknown: string;
}

const WEBUI_COPY: { zh: WebUiCopy; en: WebUiCopy } = {
  zh: {
    panelTitle: '扩展指南针',
    panelDesc: '按场景浏览、检索、对比并安装 Cortico 市场扩展',
    badgeHost: '宿主',
    platformUnknown: '未识别',
  },
  en: {
    panelTitle: 'Extension Compass',
    panelDesc: 'Browse, search, compare, and install Cortico marketplace extensions',
    badgeHost: 'Host',
    platformUnknown: 'Unknown',
  },
};

function pickWebUiCopy(language?: Language): WebUiCopy {
  const resolved = resolveLang(language ?? 'zh');
  return resolved === 'zh' || resolved === 'zh-Hant' ? WEBUI_COPY.zh : WEBUI_COPY.en;
}

async function readCatalog(): Promise<Catalog> {
  const catalog = JSON.parse(await readFile(new URL('../../data/enhanced-catalog.json', import.meta.url), 'utf8')) as Catalog;
  if (catalog.schema !== 1) throw new Error('扩展指南针索引 schema 不受支持');
  return catalog;
}

function hostPlatformLabel(platform: Platform, unknownLabel: string): string {
  return platform === 'unknown' ? unknownLabel : platforms[platform];
}

const updateEvent = {
  type: 'compass.extension_update_available',
  trigger: 'piggyback',
  description: { zh: '已安装或已关注的扩展有较新稳定版本，随下一批事件提醒。', en: 'An installed or followed extension has a new stable version.' },
} as const;

const openDeclaration = {
  name: 'compass_open_overlay',
  description: '「打开扩展指南针」「打开推荐扩展」「打开扩展指南针桌面箱庭」均指打开桌面箱庭。应操作者的请求，在运行 Cortico 的电脑打开扩展指南针桌面箱庭。有对应原生组件时使用桌面浮窗。Windows 也可通过 Edge 应用窗口或默认浏览器打开。',
  summary: { zh: '打开扩展指南针桌面箱庭。', en: 'Open the Extension Compass desktop overlay.' },
  tags: ['act'] as const,
  parameters: { type: 'object' as const, properties: {} },
};
const overlayOpened = 'compass.overlay_opened';
const openCommand = /^打开(?:扩展指南针(?:桌面箱庭)?|推荐扩展)[。！!]?$/;


const definition: WorldDefinition<Library & { enabled: boolean; notifyUpdates: boolean; updateIntervalHours: number }> = {
  id: 'compass',
  label: '扩展指南针',
  defaults: () => ({ ...readLibrary(), enabled: false, notifyUpdates: true, updateIntervalHours: 24 }),
  describe: { tools: [...declarations, openDeclaration], events: [updateEvent, { type: overlayOpened, trigger: 'preempt',
    description: { zh: '本机操作者打开指南针箱庭的实际结果。', en: 'Result of a local command to open the Compass overlay.' } }] },
  create(ctx) {
    const rankingDownloads = createRankingDownloadCache();
    let overlay: CompassOverlay | undefined;
    let host: WorldHost | undefined;
    let cursor = 0;
    let lastLocalOpen: { time: number; result: ReturnType<typeof openOverlay> } | undefined;
    async function openOverlay() {
      try {
        if (!overlay) throw new Error('指南针尚未启用');
        const mode = await overlay.open();
        return { text: mode === 'overlay' ? '已打开扩展指南针桌面浮窗。' : '已请求浏览器打开扩展指南针。' };
      } catch (error) {
        return { text: '箱庭打开失败：' + String(error), failed: true as const };
      }
    }
    async function checkLocalCommand(current: WorldHost) {
      if (host !== current) return;
      const latest = current.store.latestCursor();
      if (latest <= cursor) return;
      const events = current.store.range({ source: 'desktop-pet', fromCursor: cursor + 1, toCursor: latest });
      cursor = latest;
      const input = [...events].reverse().find(event => event.type === 'desktop-pet.message'
        && (event.senderKey === 'desktop-pet.chat' || event.senderKey === 'desktop-pet.text')
        && (event.meta?.via === 'chat' || event.meta?.via === 'bubble')
        && event.contextDelivery !== 'archive-only');
      const text = input?.meta?.text;
      if (!input || typeof text !== 'string' || !openCommand.test(text.trim())
        || !(Math.abs(Date.now() - Date.parse(input.ts)) <= 30_000)) return;
      const result = openOverlay();
      lastLocalOpen = { time: Date.now(), result };
      const outcome = await result;
      if (host === current) await current.pushEvent({
        type: overlayOpened, source: 'compass', ts: new Date().toISOString(), text: outcome.text,
        meta: { requestCursor: input.cursor },
      }, { trigger: 'preempt' });
    }
    let registryRanking: { startedAt: number; result: Promise<RegistryRanking> } | undefined;
    let watcher: ReturnType<typeof startUpdateWatcher> | undefined;
    const settings = () => {
      const hours = ctx.cfg.updateIntervalHours;
      return { enabled: ctx.cfg.notifyUpdates !== false, hours: isUpdateInterval(hours) ? hours : 24 };
    };
    const library = () => readLibrary(ctx.cfg);
    const changeLibrary = (change: unknown) => {
      const previous = library();
      const next = editLibrary(previous, change);
      ctx.persist(next);
      if (previous.notifyFollowed !== next.notifyFollowed || previous.following.length !== next.following.length) {
        watcher?.reschedule();
      }
      return next;
    };
    let catalog: Catalog | undefined;
    let market: ReturnType<typeof createMarketCache> | undefined;
    let lifecycle: AbortController | undefined;
    const platform = detectPlatform(process.platform);
    const tools: ToolDef[] = declarations.map(({ summary: _summary, ...tool }) => ({
      ...tool,
      handler: async args => {
        if (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 1000) {
          return { text: 'query 需要 1–1000 个字符。', failed: true };
        }
        if (!catalog) return { text: '增强索引尚未加载。', failed: true };
        return { text: chatReceipt(market?.get() ?? catalog, tool.name, args.query.trim(), platform, args.compatibleOnly !== false,
          Array.isArray(args.needs) ? args.needs : undefined) };
      },
    }));
    const { summary: _summary, ...openTool } = openDeclaration;
    tools.push({
      ...openTool,
      handler: async () => lastLocalOpen && Date.now() - lastLocalOpen.time <= 15_000
        ? lastLocalOpen.result : openOverlay(),
    });
    return {
      id: 'compass',
      envPromptVars: () => null,
      tools: () => tools,
      onRunPhase(phase) {
        const current = host;
        if (phase.state === 'delivering' && current) queueMicrotask(() => {
          void checkLocalCommand(current).catch(() => current.log.warn('指南针本机打开指令处理失败'));
        });
      },
      webUi(language?: Language) {
        const copy = pickWebUiCopy(language);
        const badges: WebUiBadge[] = [
          {
            label: copy.badgeHost,
            value: hostPlatformLabel(platform, copy.platformUnknown),
            tone: 'plain',
          },
        ];
        return {
          badges,
          panels: [{
            id: 'compass',
            title: copy.panelTitle,
            description: copy.panelDesc,
            getMethods: ['platform', 'snapshot', 'notify-updates'],
          }],
          invoke: async (panel, method, args) => {
            if (panel !== 'compass') throw new Error('未知面板');
            if (method === 'platform') return platform;
            if (method === 'library') return library();
            if (method === 'change-library') return changeLibrary(args[0]);
            if (method === 'notify-updates') return settings();
            if (method === 'set-notify-updates') {
              if (typeof args[0] !== 'boolean' || !isUpdateInterval(args[1])) throw new Error('提醒间隔需要是 1–168 小时的整数');
              ctx.persist({ notifyUpdates: args[0], updateIntervalHours: args[1] });
              watcher?.reschedule();
              return settings();
            }
            if (method === 'open-overlay') {
              if (!overlay) throw new Error('指南针尚未启用');
              return overlay.open();
            }
            if (method === 'registry-ranking') {
              const now = Date.now();
              if (!registryRanking || now - registryRanking.startedAt >= 60_000) {
                registryRanking = { startedAt: now, result: readRegistryRanking() };
              }
              return registryRanking.result;
            }
            if (method === 'ranking-downloads') {
              if (!validRankingNames(args[0])) throw new Error('无效的榜单包名');
              const window = args[1];
              if (window !== 'month' && window !== 'week') throw new Error('无效的统计区间');
              return rankingDownloads([...new Set(args[0])], window, new Date(), fetch, args[2] === true);
            }
            if (method !== 'snapshot') throw new Error('未知面板操作');
            const file = args[0];
            if (file === 'enhanced-catalog.json') {
              if (!catalog) catalog = await readCatalog();
              return catalog;
            }
            if (file === 'release-history.json') {
              return JSON.parse(await readFile(new URL('../../data/release-history.json', import.meta.url), 'utf8'));
            }
            if (file === 'discussions.json') {
              return JSON.parse(await readFile(new URL('../../data/discussions.json', import.meta.url), 'utf8'));
            }
            throw new Error('未知快照');
          },
        };
      },
      async start(current) {
        catalog = await readCatalog();
        overlay = new CompassOverlay({ library, changeLibrary });
        host = current;
        cursor = current.store.latestCursor();
        if (!ctx.dataDir || !ctx.repoRoot) return;
        lifecycle = new AbortController();
        market = createMarketCache(catalog, lifecycle.signal);
        void market.refresh();
        const { ExtensionManager, extensionsDir } = await import("cortico/extensions.ts");

        const dir = extensionsDir(ctx.repoRoot);
        watcher = startUpdateWatcher({
          path: join(ctx.dataDir, 'notified-updates.json'),
          enabled: () => settings().enabled || (library().notifyFollowed && library().following.length > 0),
          intervalHours: () => settings().hours,
          async check(signal) {
            const manager = new ExtensionManager(ctx.repoRoot, { dir, worldOwners: {}, records: [], worlds: [], providers: [], webUiAssets: [] }, {
              async fetchJson(url) {
                const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) });
                if (!response.ok) throw new Error(`Registry HTTP ${response.status}`);
                return response.json();
              },
            });
            const before = library();
            const [installed, latest] = await Promise.all([
              settings().enabled ? manager.updates() : Promise.resolve({ updates: [], errors: [] }),
              before.notifyFollowed && before.following.length ? market?.forUpdates() : undefined,
            ]);
            // Re-read after I/O: unfollowing or disabling notifications takes effect during refresh too.
            const currentLibrary = library();
            const result = mergeUpdates(settings().enabled ? installed : { updates: [], errors: [] },
              latest ? followedUpdates(currentLibrary, latest) : []);
            if (latest === null && currentLibrary.notifyFollowed) {
              result.errors.push(...currentLibrary.following.map(f => ({ name: f.id, error: '市场更新失败' })));
            }
            return result;
          },
          async emit(updates) {
            await current.pushEvent({ type: updateEvent.type, source: 'compass', ts: new Date().toISOString(),
              origin: 'internal', text: ['扩展有新稳定版，可在下次聊天时提醒主人，未自动安装。',
                ...updates.slice(0, 12).map(u => (u.followed ? '关注 ' : '已安装 ') + u.name + ' ' + u.installedVersion + ' → ' + u.latestVersion),
                ...(updates.length > 12 ? ['另有 ' + (updates.length - 12) + ' 项，请在扩展市场查看。'] : [])].join('\n') },
            { trigger: updateEvent.trigger });
          },
          log(error) { current.log.warn('扩展更新检查未完成', { error: String(error) }); },
        });
      },
      async stop() {
        lifecycle?.abort();
        market = undefined;
        host = undefined;
        lastLocalOpen = undefined;
        const running = overlay;
        overlay = undefined;
        await watcher?.stop();
        await running?.close();
        watcher = undefined;
        catalog = undefined;
      },
    };
  },
};
export default definition;
