import { catalogIndex, key, normalized, searchFields, termsFor } from './catalog-index.ts';
import { footprint } from './collections.ts';
import { isPackageId, planNeeds, searchRestrictions, wantsLight, windowsPlatform } from './intent.ts';
export { shouldUseRecommend } from './intent.ts';
import { compareEvidence, comparisonEvidence, discoveryEvidence, qqRole, qqTopic, requestedEvidence } from './evidence.ts';
import { sections, topics } from './topics.ts';
import { platforms, type Catalog, type Package, type Platform } from './types.ts';

export function detectPlatform(input: string): Platform {
  const value = input.normalize('NFKC');
  if (/android|iphone|ipad/i.test(value)) return 'unknown';
  if (/darwin|macintosh|macos|mac os|\bmac\b|苹果电脑/i.test(value)) return 'darwin';
  if (windowsPlatform.test(value)) return 'win32';
  if (/linux|x11/i.test(value)) return 'linux';
  return 'unknown';
}

export function compatibility(item: Pick<Package, 'os' | 'implicitWinOnly' | 'osEvidence'>, platform: Platform): { allowed: boolean; note: string } {
  if (platform === 'unknown') return { allowed: true, note: '当前系统未识别，请手动选择' };
  if (item.implicitWinOnly) return {
    allowed: platform === 'win32', note: '仅 Windows 的文字线索 · ' + item.osEvidence,
  };
  if (!item.os.length) return { allowed: true, note: '未声明系统限制，兼容性待核实' };
  const positives = item.os.filter(os => !os.startsWith('!'));
  const allowed = !item.os.includes('!' + platform) && (!positives.length || positives.includes('any') || positives.includes(platform));
  return { allowed, note: (allowed ? '系统声明允许 ' : '系统声明排除 ') + platforms[platform] + ' · ' + item.os.join(', ') };
}

export function isFresh(item: Package, now = Date.now()): boolean {
  return item.fresh.some(({ date }) => {
    const age = now - Date.parse(date);
    return age >= 0 && age <= 14 * 86_400_000;
  });
}

type Options = { platform: Platform; compatibleOnly: boolean };
export const retired = (item: Package) => item.signals.some(signal => signal.label === '已弃用' || signal.label === '官方指定替代');
function rank(catalog: Catalog, query: string, options: Options, group?: string, preferLight = false, filterRisk = true) {
  const tokens = termsFor(query);
  const needle = normalized(query);
  return catalog.packages.flatMap(item => {
    if ((options.compatibleOnly && !compatibility(item, options.platform).allowed) || (filterRisk && retired(item))) return [];
    const { names, metadata, body: source } = searchFields(item);
    const direct = names.includes(needle);
    const nameHits = tokens.filter(term => names.some(name => name.includes(term)));
    const metaHits = tokens.filter(term => metadata.includes(term));
    const sourceHits = tokens.filter(term => source.includes(term));
    const topic = !!group && (item.topics.includes(group) || item.group === group);
    if (!direct && !nameHits.length && !metaHits.length && !sourceHits.length && !topic) return [];
    const tier = direct || nameHits.length ? 1 : metaHits.length || topic ? 2 : 3;
    const relevance = direct ? 100 : names.some(name => name.startsWith(needle)) ? 60 :
      nameHits.length * 8 + metaHits.length * 4 + sourceHits.length + (topic ? 4 : 0);
    const light = preferLight ? (item.context.label === '上下文极轻' ? 2 : item.context.label === '适中' ? 1 : 0) : 0;
    return [{ item, hits: [...new Set([...nameHits, ...metaHits, ...sourceHits])], topic, tier, relevance, light }];
  }).sort((a, b) => a.tier - b.tier || b.relevance - a.relevance || b.light - a.light ||
    (b.item.score.downloads ?? -1) - (a.item.score.downloads ?? -1) || a.item.id.localeCompare(b.item.id));
}

const resultLimit = 12;
const evidenceCache = new WeakMap<Package, ReturnType<typeof discoveryEvidence>>();
function evidenceFor(item: Package) {
  let found = evidenceCache.get(item);
  if (!found) evidenceCache.set(item, found = discoveryEvidence(item));
  return found;
}

export function searchCatalogMatches(catalog: Catalog, query: string, options: Options) {
  const needle = normalized(query);
  if (!needle) return [];
  const index = catalogIndex(catalog);
  const exactPackage = index.ids.get(key(query));
  if (exactPackage) {
    return !options.compatibleOnly || compatibility(exactPackage, options.platform).allowed
      ? [{ item: exactPackage, identity: 3, evidence: [], missing: [], score: 0, toolEvidence: 0, fallbackGame: '' }]
      : [];
  }
  if (isPackageId(query.trim())) return [];
  const requested = requestedEvidence(needle);
  const focus = requested.find(label => label.startsWith('QQ ') && !label.endsWith('接入'));
  const required = requested.filter(label => !focus || label !== 'QQ 群聊接入');
  const gameName = needle.match(/(?:陪(?:我|你)?(?:一起)?[玩打]|一起[玩打]|帮我玩)\s*[《「]?([^》」？?！!，,。]+?)(?:的(?:扩展|插件)?|吗|吧)?[》」？?！!。]*$/u)?.[1]?.trim();
  const namedGame = gameName && !/^(?:(?:个|点|一个)?(?:小游戏|游戏)|一局|一会儿)$/u.test(gameName) ? gameName : '';
  // Derive provider identity from provider manifests, never from a fixed list of model names.
  const model = index.providers.has(needle) ? needle : undefined;
  const modelSearch = !namedGame && (!!model || /模型接入|模型源|模型供应商|模型提供/i.test(needle));
  const domains = topics.filter(([, , pattern]) => pattern.test(needle)).map(([label]) => label);
  const indexed = catalog.packages.filter(item => !options.compatibleOnly || compatibility(item, options.platform).allowed)
    .map(searchFields);
  const terms = termsFor(namedGame || query);
  const compact = needle.replace(/\s+/g, '');
  const access = required.find(label => label.endsWith('接入'));
  const qualified = !!access && required.length === 1 && terms.some(term => compact.startsWith(term)
    && index.tokens.has(term) && compact.length >= term.length + 2 && !compact.endsWith('群聊'));
  const matchesTerm = (entry: typeof indexed[number], term: string) => entry.names.some(name => name.includes(term))
    || entry.metadata.includes(term) || entry.body.includes(term);
  // Do not drop an unknown identifier and return hits for the surrounding generic words.
  const identifiers = needle.match(/[a-z][a-z\d]{2,}/g) ?? [];
  if (!namedGame && !required.length && identifiers.length === 1 && /\p{Script=Han}/u.test(needle)
    && !indexed.some(entry => matchesTerm(entry, identifiers[0]))) return [];
  const indexedPhrase = indexed.some(entry => matchesTerm(entry, needle));
  const pairs = !required.length && !modelSearch && !namedGame && !indexedPhrase && /^\p{Script=Han}{3,7}$/u.test(needle)
    ? terms.filter(t => t.length === 2) : [];
  const weights = new Map(terms.map(term => [term, Math.log1p(indexed.length / (1 + indexed.filter(entry => matchesTerm(entry, term)).length))]));
  const rows = indexed.flatMap(entry => {
    const { item, names, metadata, body } = entry;
    const exactName = names.includes(needle);
    if (!exactName && qualified && ![...names, metadata, body].some(field => field.replace(/\s+/g, '').includes(compact))) return [];
    if (!exactName && !modelSearch && !required.length && /^\p{Script=Han}{2,4}$/u.test(needle)
      && indexedPhrase && !matchesTerm(entry, needle)) return [];
    const identity = names[0] === needle ? 3 : names.includes(needle) ? 2 : Number(names.some(name => name.startsWith(needle)));
    const mentionsGame = namedGame && (item.section === 'game' || item.tags.includes('game')) && matchesTerm(entry, namedGame);
    if (modelSearch && !exactName && (item.kind !== 'provider' || (model && !names.some(name => name.split(' ').includes(model))))) return [];
    if (namedGame && !mentionsGame && !identity) return [];
    const evidence = required.length ? evidenceFor(item).filter(feature => required.some(label => label === feature.label)) : [];
    if (!exactName && !qualified && access && !access.startsWith('QQ ') && !evidence.some(feature => feature.label === access)) return [];
    const missing = required.filter(label => !(qualified && label === access) && !evidence.some(feature => feature.label === label));
    const domain = domains.some(label => label === item.group);
    const score = terms.reduce((sum, term) => {
      const field = names.some(name => name.includes(term)) ? 5 : metadata.includes(term) ? 3 : body.includes(term) ? 1 : 0;
      return sum + field * (weights.get(term) ?? 0);
    }, 0);
    if (!identity && !evidence.length && !score && !mentionsGame && !modelSearch) return [];
    if (!identity && pairs.length && pairs.filter(term => matchesTerm(entry, term)).length < 2) {
      if (!pairs.some(term => names.some(name => name.includes(term)))) return [];
      missing.push(query.slice(0, 48));
    }
    const toolEvidence = evidence.filter(feature => feature.source === '工具声明').length;
    return [{ item, identity, evidence, missing, score: score + Number(domain) * 2, toolEvidence, fallbackGame: '' }];
  }).sort((a, b) => Math.floor(b.identity / 2) - Math.floor(a.identity / 2) || Number(b.identity === 3) - Number(a.identity === 3)
    || Number(retired(a.item)) - Number(retired(b.item)) || b.evidence.length - a.evidence.length
    || (required.includes('QQ 群聊接入') ? Number(a.item.tags.includes('unsafe')) - Number(b.item.tags.includes('unsafe')) : 0)
    || (modelSearch && model ? Number(b.item.id.endsWith('-provider-' + model)) - Number(a.item.id.endsWith('-provider-' + model)) : 0)
    || b.identity - a.identity || b.toolEvidence - a.toolEvidence
    || b.score - a.score || (b.item.score.downloads ?? 0) - (a.item.score.downloads ?? 0) || a.item.id.localeCompare(b.item.id));

  const best = rows[0];
  if (!best && namedGame) {
    return indexed.filter(({ item }) => item.section === 'game' && !retired(item))
      .sort((a, b) => Number(b.item.tags.includes('companion')) - Number(a.item.tags.includes('companion')) || a.item.id.localeCompare(b.item.id))
      .slice(0, 3).map(({ item }) => ({ item, identity: 0, evidence: [], missing: [], score: 0, toolEvidence: 0, fallbackGame: namedGame }));
  }
  if (!best) return [];
  const minScore = best.score * 0.42;
  const selected = rows.filter(row => row.identity >= 2 || (!focus && row.identity) || row.evidence.length || (!focus && !best.evidence.length && row.score >= minScore));
  if (best.evidence.length && required.length > 1) {
    const strong = selected.filter(row => row.identity || row.evidence.length === best.evidence.length);
    const partial = selected.filter(row => !row.identity && row.evidence.length < best.evidence.length).slice(0, 3);
    return [...strong, ...partial].slice(0, resultLimit);
  }
  return selected.slice(0, resultLimit);
}

export function queryPlatform(catalog: Catalog, query: string): Platform {
  let q = key(query);
  if (isPackageId(q) || detectPlatform(q) === 'unknown') return 'unknown';
  const index = catalogIndex(catalog);
  if (index.ids.has(q) || index.titles.has(q)) return 'unknown';
  // A platform word inside a named listing is not a request to switch the host.
  for (const title of index.titles.keys()) {
    if (title.length >= 2 && q.includes(title)) q = q.replaceAll(title, ' ');
  }
  return detectPlatform(q);
}

export function searchCatalogGroups(catalog: Catalog, query: string, options: Options, plan = planNeeds(catalog, query)) {
  const light = wantsLight(query);
  const rules = searchRestrictions(query);
  const pool = rules.length ? { ...catalog, packages: catalog.packages.filter(item => rules.every(rule => rule.pass(item))) } : catalog;
  return plan.needs.map(({ query: clause, term }) => {
    const hits = searchCatalogMatches(pool, term, options);
    // A keyword-only mention inside another extension is not proof of an integration.
    const requestedAccess = /接入|连接|对接|接通|connect |integrate /i.test(query);
    if (requestedAccess && /^[a-z][\w.]+$/i.test(term) && !catalogIndex(catalog).tokens.has(key(term))) {
      for (let i = hits.length - 1; i >= 0; i--) {
        if (!hits[i].evidence.length && !hits[i].identity && hits[i].item.kind !== 'provider') hits.splice(i, 1);
      }
    }
    const cost = (item: Package) => item.tags.includes('high-cost') ? Infinity : footprint(item) ?? Infinity;
    if (light) hits.sort((a, b) => Number(b.identity >= 2) - Number(a.identity >= 2)
      || Number(retired(a.item)) - Number(retired(b.item)) || b.evidence.length - a.evidence.length || cost(a.item) - cost(b.item));
    return { query: clause, term, hits };
  });
}

export function searchCatalog(catalog: Catalog, query: string, options: Options) {
  return [...new Set(searchCatalogGroups(catalog, query, options).flatMap(group => group.hits.map(hit => hit.item)))];
}

export function receipt(item: Package, platform: Platform) {
  return { id: item.id, name: item.name, version: item.version, description: item.description, descriptionLanguage: item.descriptionLanguage,
    evidence: comparisonEvidence(item), section: sections[item.section], group: item.group, compatibility: compatibility(item, platform),
    context: item.context, metadata: item.metadata, tags: item.tags, setup: item.setup, score: item.score, signals: item.signals, sources: item.sources };
}

export function recommend(catalog: Catalog, query: string, options: Options) {
  const platform = queryPlatform(catalog, query);
  const target = { ...options, platform: platform === 'unknown' ? options.platform : platform };
  const light = wantsLight(query);
  const needs = planNeeds(catalog, query).needs.map(({ term }) => {
    const topic = topics.find(([, , pattern]) => pattern.test(term));
    return { query: term, topic: topic?.[0] ?? '', section: topic ? sections[topic[1]] : '' };
  });
  return {
    asOf: catalog.generatedAt, platform: platforms[target.platform], compatibleOnly: target.compatibleOnly, preferLight: light,
    needs: needs.map(need => {
      const hits = rank(catalog, need.query, target, need.topic, light, false)
        .map(({ item, hits }) => ({ item, lane: need.topic === qqTopic ? qqRole(item) ?? '相关扩展' : need.topic || '关键词匹配', matched: hits }));
      const lanes = new Map<string, { lane: string; candidates: (ReturnType<typeof receipt> & { matched: string[] })[] }>();
      for (const { item, lane, matched } of hits) {
        const bucket = lanes.get(lane) ?? { lane, candidates: [] };
        bucket.candidates.push({ ...receipt(item, target.platform), matched });
        lanes.set(lane, bucket);
      }
      const laneOrder = ['QQ 官方接口', 'QQ 机器人接入', 'OneBot／QQ 桥接', 'QQ 专项能力'];
      const laneRank = (lane: string) => {
        const index = laneOrder.indexOf(lane);
        return index === -1 ? laneOrder.length : index;
      };
      return { need: need.topic || need.query, section: need.section || (hits[0] ? sections[hits[0].item.section] : null),
        candidateCount: hits.length, lanes: [...lanes.values()].sort((a, b) => laneRank(a.lane) - laneRank(b.lane))
          .map(lane => ({ ...lane, candidates: compareEvidence(lane.candidates) })) };
    }),
  };
}

export function compare(catalog: Catalog, query: string, options: Options) {
  const item = catalog.packages.find(entry => [entry.id, entry.name].some(name => normalized(name) === normalized(query)));
  const group = item?.group ?? (catalog.packages.some(entry => entry.group === query) ? query : null);
  const matches = group
    ? catalog.packages.filter(entry => entry.group === group && (!options.compatibleOnly || compatibility(entry, options.platform).allowed))
    : item ? (!options.compatibleOnly || compatibility(item, options.platform).allowed ? [item] : []) : rank(catalog, query, options, undefined, false, false).slice(0, 8).map(result => result.item);
  const ordered = item && matches.includes(item) ? [item, ...matches.filter(other => other !== item)] : matches;
  const packages = compareCandidates(ordered, options.platform);
  return { asOf: catalog.generatedAt, group, count: matches.length, packages: packages.slice(0, 20) };
}

export function compareCandidates(items: Package[], platform: Platform) {
  const cohorts = new Map<string, ReturnType<typeof receipt>[]>();
  for (const item of items) {
    const role = qqRole(item) ?? item.group ?? item.section;
    const entries = cohorts.get(role) ?? [];
    entries.push(receipt(item, platform));
    cohorts.set(role, entries);
  }
  const byId = new Map([...cohorts.values()].flatMap(entries => compareEvidence(entries)).map(entry => [entry.id, entry]));
  return items.map(item => byId.get(item.id)!);
}

export function checkIdea(catalog: Catalog, query: string, platform: Platform, limit = Infinity, editedRequirements?: readonly string[]) {
  const needle = normalized(query);
  const overview = !editedRequirements && /^(?:qq(?:\s*群(?:聊)?)?|onebot|napcat)$/i.test(needle);
  const requirements = editedRequirements ? [...editedRequirements] : overview ? [] : requestedEvidence(needle);
  if (!editedRequirements && !overview && /待办|todo/i.test(needle)) requirements.push('待办记录');
  if (!editedRequirements && !overview && /(?:导出|写入|同步|发送).{0,10}(?:飞书|lark)/i.test(needle)) requirements.push('导出到飞书');
  const matched = topics.filter(([, , regex]) => regex.test(query)).map(([topic]) => topic);
  const combined = new Map<string, ReturnType<typeof rank>[number]>();
  for (const topic of matched.length ? matched : ['']) {
    for (const entry of rank(catalog, query, { platform, compatibleOnly: false }, topic, false, false)) {
      if ((combined.get(entry.item.id)?.relevance ?? 0) < entry.relevance) combined.set(entry.item.id, entry);
    }
  }
  if (requirements.length) {
    for (const item of catalog.packages) {
      if (combined.has(item.id) || !discoveryEvidence(item).some(feature => requirements.includes(feature.label))) continue;
      combined.set(item.id, { item, hits: [], topic: false, tier: 3, relevance: 0, light: 0 });
    }
  }
  const results = [...combined.values()].map(entry => {
    const covered = discoveryEvidence(entry.item).filter(feature => requirements.includes(feature.label));
    return { ...entry, covered, missing: requirements.filter(label => !covered.some(feature => feature.label === label)) };
  }).sort((a, b) => b.covered.length - a.covered.length || b.relevance - a.relevance || a.item.id.localeCompare(b.item.id));
  return { asOf: catalog.generatedAt, scanned: catalog.packages.length, matched: results.length,
    requirements, overview, uncovered: requirements.filter(label => results.every(row => !row.covered.some(feature => feature.label === label))),
    coverage: catalog.coverage,
    candidates: results.slice(0, limit).map(({ item, hits, covered, missing }) => ({
      ...receipt(item, platform), tools: item.tools, matchingTerms: hits, covered, missing,
      matchingTopics: item.topics.filter(topic => matched.includes(topic)),
    })) };
}

export type NeedParser = (query: string) => Promise<string[]>;
export async function recommendWithFallback(catalog: Catalog, query: string, options: Options, parser?: NeedParser) {
  const baseline = recommend(catalog, query, options);
  if (!parser || baseline.needs.some(need => need.candidateCount)) return baseline;
  try {
    const clauses = await parser(query);
    const enriched = recommend(catalog, clauses.slice(0, 12).join('；'), options);
    return enriched.needs.some(need => need.candidateCount)
      ? { ...enriched, originalQuery: query, parsedClauses: clauses.slice(0, 12) } : baseline;
  } catch {
    return baseline;
  }
}
