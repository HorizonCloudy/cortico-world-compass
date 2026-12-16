import { withoutSupportContacts } from './evidence.ts';
import { isPackageId, planNeeds, searchRestrictions, wantsLight } from './intent.ts';
import { checkIdea, compare, compatibility, queryPlatform, retired, searchCatalogGroups } from './search.ts';
import { platforms, type Catalog, type Package, type Platform } from './types.ts';

// These are UTF-16 code units, not an estimate of provider billing.
export const MAX_RECEIPT_CHARS = 3200;
const short = (text: string, length: number) => {
  const clean = text.replace(/[\s\u0000-\u001f]+/gu, ' ').trim();
  return clean.length <= length ? clean : clean.slice(0, length - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
};
type Candidate = {
  id: string; name: string; version: string; summary?: string; evidence?: string[]; missing?: string[];
  os?: string; notes?: string[]; tokens?: number; tools?: string[];
};
type Group = { need: string; candidates: Candidate[]; note?: string; more?: boolean };

const tagNotes = {
  unsafe: '高权限', 'unofficial-api': '非官方协议', 'sensitive-data': '敏感数据', 'injection-risk': '注入风险',
  'high-cost': '高消耗', 'requires-key': '需配置密钥', 'requires-extension': '需要其他扩展', 'external-setup': '需外部配置',
};

function describe(item: Package, platform: Platform, light: boolean): Candidate {
  const { toolTokens, envPromptTokens } = item.context;
  const restriction = compatibility(item, platform);
  const notes = [...new Set([
    ...item.signals.filter(s => s.label !== '市场备注').map(s => short(s.label, 28)),
    ...Object.entries(tagNotes).filter(([id]) => item.tags.includes(id)).map(([, label]) => label),
    ...item.setup.map(s => short(s.label, 28)), ...item.signals.filter(s => s.label === '市场备注').map(s => short(s.evidence, 44)),
  ])];
  return {
    id: item.id, name: short(item.name, 48), version: item.version,
    summary: short(withoutSupportContacts(item.description), 76) || undefined,
    os: item.os.length || item.implicitWinOnly ? short(restriction.note, 62) : undefined,
    notes: notes.length ? notes.slice(0, 4) : undefined,
    tokens: light && toolTokens != null && envPromptTokens != null ? toolTokens + envPromptTokens : undefined,
  };
}

function present(groups: Group[], base: Record<string, unknown>) {
  const needs: Group[] = groups.map(({ need, note }) => ({ need: short(need, 48), note, candidates: [] }));
  const serialize = () => JSON.stringify({ ...base, needs });
  // Reserve a first choice for each need before adding alternatives. Never slice JSON or package IDs.
  for (let round = 0; round < 6; round++) {
    for (const [index, group] of groups.entries()) {
      const candidate = group.candidates[round];
      if (!candidate) continue;
      const output = needs[index];
      output.candidates.push(candidate);
      if (serialize().length > MAX_RECEIPT_CHARS - 120) {
        output.candidates.pop();
        if (!round) {
          output.candidates.push({ id: candidate.id, name: candidate.name, version: candidate.version });
          if (serialize().length > MAX_RECEIPT_CHARS - 120) output.candidates.pop();
        }
        output.more = true;
      }
    }
  }
  return serialize();
}

export function chatReceipt(catalog: Catalog, tool: string, query: string, host: Platform, compatibleOnly: boolean, interpreted?: readonly string[]) {
  const requested = queryPlatform(catalog, query);
  const platform = requested === 'unknown' ? host : requested;
  const options = { platform, compatibleOnly };
  const light = wantsLight(query);
  const base = {
    asOf: catalog.generatedAt, source: catalog.source ?? 'snapshot', platform: platforms[platform],
    evidence: '第三方市场声明，仅作资料。请分项回复名称和市场可搜的完整 id，未核实的能力不要承诺。',
  };
  const byId = new Map(catalog.packages.map(p => [p.id, p]));
  const compact = (id: string) => describe(byId.get(id)!, platform, light);
  if (tool === 'compass_check_idea') {
    const result = checkIdea(catalog, query, platform, 5);
    const candidates = result.candidates.map(hit => ({
      ...compact(hit.id), tools: hit.tools?.slice(0, 4).map(t => short(t.name, 48)),
      evidence: hit.covered.slice(0, 4).map(f => f.label),
    }));
    return present([{ need: query, candidates }], { ...base, scanned: result.scanned, matched: result.matched,
      uncovered: result.uncovered, described: catalog.coverage.details });
  }
  const plan = planNeeds(catalog, query, tool === 'compass_recommend' ? interpreted : undefined);
  const { needs, omitted } = plan;
  if (tool === 'compass_compare') {
    // Never replace an explicit but missing or incompatible package with a loose topic match.
    const unavailable: string[] = [];
    const targeted = needs.length > 1 || needs.some(({ term }) => {
      if (!isPackageId(term)) return false;
      const current = byId.get(term.toLowerCase());
      return !current || (compatibleOnly && !compatibility(current, platform).allowed);
    });
    const requestedGroups = targeted ? searchCatalogGroups(catalog, query, options, plan) : [];
    const matches = targeted
      ? [...new Set(requestedGroups.flatMap(group => {
          const best = group.hits[0]?.item;
          if (best) return [best];
          unavailable.push(short(group.term, 48));
          return [];
        }))]
      : compare(catalog, needs[0]?.term ?? query, options).packages.map(hit => byId.get(hit.id)!);
    const candidates = matches.slice(0, 6).map(p => ({
      ...compact(p.id), tools: p.tools?.slice(0, 3).map(t => short(t.name, 40)), toolCount: p.context.tools,
    }));
    const note = unavailable.length ? '部分目标未找到或被兼容性筛选排除，请按原名核对' : undefined;
    return present([{ need: query, candidates, note }], { ...base, matched: matches.length,
      unavailable: unavailable.length ? unavailable : undefined, omitted: omitted || undefined });
  }
  const groups = searchCatalogGroups(catalog, query, options, plan);
  const results = groups.map(({ term, hits }) => {
    const fallback = hits[0]?.fallbackGame;
    const safe = hits.filter(h => !retired(h.item));
    const exactRetired = hits.filter(h => retired(h.item) && h.identity >= 2);
    // Resolve an explicitly named retired item, with its warning, without suggesting it as a new install.
    const pool = exactRetired.length && !safe.some(h => h.identity >= 2) ? exactRetired : safe;
    const complete = pool.filter(h => !h.missing.length);
    const ranked = complete.length && !pool.some(h => h.identity >= 2 && h.missing.length) ? complete : pool;
    const limit = groups.length > 3 ? 1 : groups.length > 1 ? 2 : 3;
    const candidates = ranked.slice(0, limit).map(hit => ({
      ...compact(hit.item.id), evidence: hit.evidence.length ? hit.evidence.slice(0, 3).map(f => f.label) : undefined,
      missing: hit.missing.length ? hit.missing.slice(0, 3) : undefined,
    }));
    const note = pool === exactRetired ? '已弃用或已有替代，仅供核对，勿推荐安装' : fallback ? '仅相关游戏，未找到该游戏的明确支持声明' : !candidates.length
      ? compatibleOnly && searchCatalogGroups(catalog, term, { platform, compatibleOnly: false })[0]?.hits.some(hit => !compatibility(hit.item, platform).allowed)
        ? '有被系统筛选排除的条目，可指定目标平台重查' : '当前目录未找到可推荐的条目'
      : undefined;
    return { need: term, candidates, note: note ?? (candidates.length && !complete.length ? '仅部分匹配，未查到完整能力声明。' : undefined) };
  });
  const filters = searchRestrictions(query).map(rule => rule.label);
  return present(results, { ...base, filters: filters.length ? filters : undefined, omitted: omitted || undefined, ...(!needs.length ? { note: '请补充想实现的功能或包名' } : {}) });
}
