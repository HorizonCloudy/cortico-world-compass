import type { ExtensionSearchHit, MarketIndex } from 'cortico/web/server.ts';
import { withoutSupportContacts } from './evidence.ts';
import { topics } from './topics.ts';
import type { Catalog, Package } from './types.ts';

export const validCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
export type MarketResponse = { hits: (ExtensionSearchHit & { created?: string })[]; index?: MarketIndex; partial?: boolean };

export function retainRankingCounts(responses: readonly MarketResponse[], previous: Catalog | null, now: Date): void {
  if (!previous || previous.source !== 'host' || previous.generatedAt.slice(0, 10) !== now.toISOString().slice(0, 10)) return;
  const known = new Map(previous.packages.map(pkg => [pkg.id, pkg.score]));
  for (const { hits } of responses) {
    for (const hit of hits) {
      const score = known.get(hit.name);
      if (!score) continue;
      hit.downloads = {
        ...hit.downloads,
        month: validCount(hit.downloads?.month) ? hit.downloads.month : score.downloads ?? undefined,
        week: validCount(hit.downloads?.week) ? hit.downloads.week : score.weekly ?? undefined,
      };
    }
  }
}

export function npmArchiveFor(name: string, version: string): string | undefined {
  if (!/^(?:@[a-z0-9][a-z0-9_.-]*\/)?[a-z0-9][a-z0-9_.-]*$/i.test(name) || !/^[0-9][a-z0-9.+-]*$/i.test(version)) return undefined;
  return `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz`;
}

function humanAuthor(value?: string): string | undefined {
  const name = value?.trim();
  return name && !/^(?:github[ -]actions(?:\[bot\])?|.*\[bot\])$/i.test(name) ? name : undefined;
}

export function mergeLiveMarket(responses: readonly MarketResponse[], enrichment: Catalog | null, now: Date): Catalog {
  const known = new Map(enrichment?.packages.map(pkg => [pkg.id, pkg]));
  const day = 86_400_000;
  const utcDay = Math.floor(now.getTime() / day) * day;
  const window = { start: new Date(utcDay - 30 * day).toISOString().slice(0, 10),
    end: new Date(utcDay - day).toISOString().slice(0, 10) };
  const hits = new Map(responses.flatMap(response => response.hits).map(hit => [hit.name, hit]));
  const packages = [...hits.values()].map((hit): Package => {
    const old = known.get(hit.name);
    // A declaration from a different version cannot prove a current capability.
    const verified = old?.version === hit.version ? old : undefined;
    const name = hit.displayName ?? hit.name;
    const description = hit.description;
    const tags = hit.tags ?? [];
    const searchable = [name, hit.name, withoutSupportContacts(description), ...tags].join(' ');
    const currentTopics = topics.filter(([, , pattern]) => pattern.test(searchable));
    const titleTopic = currentTopics.find(([, , pattern]) => pattern.test(name));
    const section = hit.kind === 'provider' || hit.kind === 'bot' ? 'infra'
      : verified?.section ?? titleTopic?.[1] ?? currentTopics[0]?.[1] ?? 'web_work';
    const os = hit.os ?? verified?.os ?? [];
    const downloads = validCount(hit.downloads?.month) ? hit.downloads.month : null;
    const repository = hit.links.repository ?? old?.metadata?.repository;
    const repoOwner = repository?.match(/^(?:git\+)?https?:\/\/github\.com\/([a-z\d-]+)\//i)?.[1];
    const author = humanAuthor(hit.author) ?? humanAuthor(old?.metadata?.author)
      ?? hit.maintainers?.map(humanAuthor).find(Boolean) ?? repoOwner ?? humanAuthor(hit.publisher);
    const setup = [...(verified?.setup ?? [])];
    for (const [tag, label] of [['requires-key', '需配置密钥'], ['requires-extension', '需要其他扩展'], ['external-setup', '需外部配置']] as const) {
      if (tags.includes(tag) && !setup.some(item => item.label === label)) setup.push({ label, evidence: tag });
    }
    const signals = (verified?.signals ?? []).filter(item => item.label !== '官方指定替代');
    if (hit.note && !signals.some(s => s.label === '市场备注')) signals.push({ label: '市场备注', evidence: hit.note, penalty: 0 });
    if (hit.supersededBy) signals.push({ label: '官方指定替代', evidence: hit.supersededBy, penalty: 0 });
    const created = hit.created ?? old?.metadata?.created;
    const newDays = responses.find(row => row.index?.newDays !== undefined)?.index?.newDays ?? 14;
    const age = now.getTime() - Date.parse(created ?? '');
    const freshDate = hit.isNew !== false && age >= 0 && age <= newDays * day ? created : undefined;
    // The host's isNew proves eligibility, not the first release date. Its date field is the latest version.
    const fresh = freshDate ? [{ date: freshDate, reason: '首次发布' }]
      : hit.isNew && !created && hit.date && Date.parse(hit.date) <= now.getTime()
        ? [{ date: hit.date, reason: '官方新品标记（日期为当前版本）' }] : [];
    const archive = npmArchiveFor(hit.name, hit.version);
    return {
      id: hit.name, version: hit.version, name, description, kind: hit.kind ?? 'world', section,
      group: verified?.group ?? titleTopic?.[0] ?? null, topics: [...new Set([...(verified?.topics ?? []), ...currentTopics.map(([label]) => label)])],
      tags, os, implicitWinOnly: !os.length && !!verified?.implicitWinOnly, osEvidence: verified?.osEvidence ?? null, setup, signals,
      context: {
        ...(verified?.context ?? { label: '上下文未核实', chars: null, tools: hit.summary?.tools ?? null }),
        toolTokens: hit.summary?.toolTokens ?? verified?.context.toolTokens,
        envPromptTokens: hit.summary?.envPromptTokens ?? verified?.context.envPromptTokens,
      },
      tools: verified?.tools ?? null, events: verified?.events ?? null,
      fresh,
      score: { downloadStatus: downloads === null ? 'missing' : 'observed',
        window: downloads === null ? null : window, downloads, releases: null, weekly: validCount(hit.downloads?.week) ? hit.downloads.week : null,
        official: hit.official === true, certified: hit.certified === true, up: hit.rating?.up ?? 0, down: hit.rating?.down ?? 0 },
      metadata: { author, maintainers: hit.maintainers,
        license: hit.license, keywords: hit.keywords ?? verified?.metadata?.keywords, published: hit.date, created,
        comments: hit.rating?.comments, repository, screenshots: hit.screenshots ?? verified?.metadata?.screenshots },
      sources: { market: verified?.sources.market ?? hit.links.npm ?? `https://www.npmjs.com/package/${hit.name}`,
        npm: hit.links.npm ?? `https://www.npmjs.com/package/${hit.name}`, archive, discussion: hit.rating?.discussion,
        changelog: hit.changelog?.url, icon: hit.icon ?? verified?.sources.icon },
    };
  });
  return { schema: 1, source: 'host', generatedAt: now.toISOString(), officialNewDays: responses.find(row => row.index?.newDays !== undefined)?.index?.newDays ?? 14,
    universe: packages.length, coverage: { details: packages.filter(pkg => pkg.tools !== null).length, histories: 0,
      downloads: packages.filter(pkg => pkg.score.downloads !== null).length, stale: 0,
      missing: packages.filter(pkg => pkg.tools === null).length }, packages };
}
