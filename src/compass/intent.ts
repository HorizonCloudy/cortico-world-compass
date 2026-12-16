import type { Catalog, Package } from './types.ts';
import { catalogIndex, key } from './catalog-index.ts';

export const MAX_NEEDS = 8;
const strong = /[,，。;；、\n!?！？]+|还能|以及|并且|还有|(?:也|还)(?:想(?:要)?|要|需要)|或者|顺便|另外|然后(?:再)?|再帮我|同时(?:也)?(?:想|要)|\s+(?:and|or|plus)\s+/i;
const weak = /[和与跟及+&/]/u;
const conversational = /我想|想要|想用|接入|接到|想接|想找|想做|帮我|有没有|怎么|如何|能不能|请问|请推荐|需要一个|找一个|做一个|支持.+的/;
const light = /(?:省|少|低|别.*费|不想.*花).{0,12}token|轻量|上下文.*轻|low.token/i;
// Same Windows spellings in platform selection and intent parsing. Match a device,
// not the middle of a product slug such as twin11, window, or cortico-world-win11.
export const windowsPlatform = /(?<![\w-])win(?:dows)?(?:\s*\d+(?:\.\d+)*)?(?![\w-])/i;
const platformPrefix = new RegExp(
  String.raw`^(?:我在用|我用?的?(?:电脑)?(?:系统)?是?|我想用|支持|系统是|在|想用|适用|用|只用)?\s*` +
  String.raw`(?:${windowsPlatform.source}|(?:mac(?:\s*os)?|linux|苹果电脑)(?:\s*\d+(?:\.\d+)*)?)` +
  String.raw`\s*(?:(?:32|64)\s*位)?\s*(?:(?:的\s*)?(?:系统|电脑|端|版本?))?\s*(?:上|下)?\s*(?:的|运行|用$)?\s*`, 'i');
function filler(text: string) {
  // Only entire follow-up questions about the answer format or setup are framing.
  // Keep new capabilities and unknown products, even after “还需要” or “分别”.
  const question = text.replace(/\s+/gu, '').replace(/^(?:(?:请问|请|再|并|顺便|然后|分别|帮我|告诉我|你|我|应该|该|要|去|可以|能|在|到|怎么|如何|的|里|上)|(?:官方)?(?:拓展|扩展|插件)?市场[里上中]?)*/u, '');
  if (/^(?:搜(?:索)?|查找|安装)(?:什么|哪些|哪个|啥)(?:完整的?)?(?:包名|名称|名字|关键字|关键词|扩展|插件)?(?:呢|啊|吗)?$/u.test(question)) return true;
  if (/^(?:还?(?:得|要|需要))?准备(?:什么|哪些|啥)(?:东西|条件|材料)?(?:呢|啊|吗)?$/u.test(question)) return true;
  if (!question && /告诉我/u.test(text)) return true;
  return !text.replace(/请问|请|帮我|可以|想要|我需要|我想|我|想|找一下|帮忙|推荐|能不能|有没有|一个|一下|接入|连接|扩展|插件|需要|最好|谢谢|你好|大肥鱼?|coo|同时|都要|都行|能|的|吗|支持|给我|\s/gi, '');
}
const idPattern = /^(?:@[\w.-]+\/)?(?:cortico|coopani|coopanion|coo)-(?:world|bot|provider|persona)-[\w.-]+$/i;
const restrictions = [
  { pattern: /(?:只要|只找|只看|仅限|必须是)官方(?:的|扩展|插件)?|(?:不要|不用|排除|不想用|不接受)第三方(?!(?:的)?(?:协议|接口|API))(?:的)?(?:扩展|插件)?/i, label: '仅官方', pass: (p: Package) => p.score.official },
  { pattern: /(?:不要|不能用|不用|排除|不想用|不接受)(?:走|使用)?(?:非官方(?:协议|接口|API)?|第三方(?:的)?(?:协议|接口|API))/i, label: '排除非官方协议标签', pass: (p: Package) => !p.tags.includes('unofficial-api') },
  { pattern: /(?:不要|不能用|不用|排除|不想用|不接受)高权限/i, label: '排除高权限标签', pass: (p: Package) => !p.tags.includes('unsafe') },
  { pattern: /(?:不要|不用|无需|不想|不需要)(?:配置|提供|填|用)?\s*(?:api\s*key|密钥)/i, label: '排除已标明需密钥的扩展', pass: (p: Package) => !p.tags.includes('requires-key') && !p.setup.some(row => /密钥/.test(row.label)) },
];
export function searchRestrictions(query: string) {
  return restrictions.filter(rule => rule.pattern.test(query));
}
export const isPackageId = (text: string) => idPattern.test(text);

export function shouldUseRecommend(query: string) {
  const q = key(query);
  return !!q && !isPackageId(q) && (strong.test(q) || weak.test(q) || conversational.test(q));
}

export function wantsLight(query: string) { return light.test(query); }

// Only remove sentence framing at the edges. A new product or provider never needs
// registration here. Stop stripping as soon as the remaining text names a listing.
type Index = ReturnType<typeof catalogIndex>;
const leading = /^(?:(?:麻烦|如果|请问|请|可不可以|能不能|有没有|如何|怎么|可以|能否|能|帮忙|帮我|给我|推荐|介绍|查一下|找一下|搜一下|搜索|找|安装|装|一个|一款|一下|想要|想让|想用|想|我有|我希望|我|只想|同时|需要|希望|要|让|大肥鱼?|桌宠|机器人|接入|接到|接上|接通|对接|连接|接|连|绑定|支持|使用|用|在|比较|对比|个|的)|(?:coo|please|i want|to|connect|integrate|with|add)\b)\s*/i;
const trailing = /\s*(?:都(?:能|可以)?用|也想(?:接入)?|也要|的?(?:插件|扩展|拓展)|登录|登陆|(?:里(?:面)?|上|来)?(?:[和跟与](?:我|大肥鱼?|桌宠|coo))?(?:聊天|(?:收发|发送|发)消息)|上|里|的|吗|吧|呢|一下|的?\s*(?:api\s*key|大?模型))$/i;
const excluded = /^(?:我)?(?:不要|不用|排除|不想|不需要|不接入|别推荐|不要推荐)\s*(?:接入|连接|用)?\s*/;
const named = (index: Index, text: string) => index.titles.has(key(text)) || index.ids.has(key(text)) || isPackageId(text);
const recognized = (index: Index, text: string) => named(index, text) || index.identities.has(key(text)) || index.canonical.has(key(text));
const contextOnly = (text: string) => !text.replace(platformPrefix, '') || filler(text);

function subject(index: Index, input: string) {
  let text = input.trim();
  for (let i = 0; i < 18 && text && !recognized(index, text); i++) {
    const rest = text.replace(platformPrefix, '');
    const before = rest !== text && (leading.test(rest) || recognized(index, rest))
      ? rest : text.replace(leading, '').trim();
    const next = before !== text ? before : text.replace(trailing, '').trim();
    if (next === text || !next) break;
    text = next;
  }
  if (named(index, text)) return index.titles.get(key(text)) ?? text;
  const target = text.replace(/(?:都|也)?(?:想要?|要)?(?:接入|连接|支持|能用|可以用)$/u, '').trim();
  if (target && recognized(index, target)) text = target;
  const compact = text.replace(/\s+/gu, '');
  if (compact !== text && (recognized(index, compact) || index.tokens.has(key(compact)))) text = compact;
  return index.canonical.get(key(text)) ?? index.titles.get(key(text)) ?? text;
}

// Prevent punctuation and conjunctions inside actual listing names from becoming
// separators, including at the start of an extension name. No regex built from catalog text.
function protectedBoundaries(index: Index, text: string) {
  const normalized = text.toLowerCase();
  const positions = new Set<number>();
  for (const title of index.titles.keys()) {
    if (title.length < 2 || title.length > normalized.length) continue;
    for (let i = normalized.indexOf(title); i >= 0; i = normalized.indexOf(title, i + title.length)) {
      for (let j = i; j < i + title.length; j++) positions.add(j);
    }
  }
  return positions;
}

function splitClauses(index: Index, text: string) {
  const protectedAt = protectedBoundaries(index, text);
  const clauses: string[] = [];
  let start = 0;
  for (const match of text.matchAll(new RegExp(strong, 'gi'))) {
    if (protectedAt.has(match.index)) continue;
    clauses.push(text.slice(start, match.index));
    start = match.index + match[0].length;
  }
  return [...clauses, text.slice(start)];
}

function splitList(index: Index, clause: string): string[] {
  if (named(index, clause) || named(index, subject(index, clause))) return [clause];
  const parts: string[] = [];
  const protectedAt = protectedBoundaries(index, clause);
  let start = 0;
  // Require catalog confirmation on both sides for implicit boundaries, e.g. a space
  // or a script change. Explicit lists also keep unknown requests so they can get a miss.
  const boundary = /和|跟(?!踪|随|进)|与|及(?!时)|[+&/]|[ \t]+|(?<=\p{Script=Han})(?=[a-z\d])|(?<=[a-z\d])(?=\p{Script=Han})/giu;
  for (const match of clause.matchAll(boundary)) {
    if (match[0] && protectedAt.has(match.index)) continue;
    if (named(index, clause.slice(start).trim())) break;
    const before = clause.slice(start, match.index).trim();
    const end = match.index + match[0].length;
    const after = clause.slice(end).trim();
    if (!before || !after || (match[0] === '/' && /@[\w.-]+$/.test(before))) continue;
    if (/^(?:我|你|他|她|它|ta|大肥鱼?|朋友|好友|桌宠)(?:们|一起|聊天|说话|对话|互动|$)/i.test(after)) continue;
    const left = subject(index, before);
    if (!match[0].trim()) {
      if (!recognized(index, left)) continue;
      const right = after.split(/[和跟与及+&/]/, 1)[0]!;
      if (!recognized(index, subject(index, right)) && !recognized(index, right.split(/\s+/)[0]!)) continue;
    } else if ((!recognized(index, left) && (left.length < 2 || filler(before))) || filler(after)) continue;
    parts.push(before);
    start = end;
  }
  parts.push(clause.slice(start).trim());
  return parts;
}

function parse(index: Index, input: string) {
  const raw = input.normalize('NFKC').trim();
  if (named(index, raw)) return { parts: [raw], denied: [] as string[] };
  const cleaned = restrictions.reduce((text, rule) => text.replace(rule.pattern, ' '), raw);
  const parts: string[] = [], denied: string[] = [];
  for (const fragment of splitClauses(index, cleaned)) {
    const clause = fragment.trim();
    if (!clause || (!named(index, clause) && contextOnly(clause))) continue;
    const negative = clause.match(excluded);
    if (negative) {
      denied.push(...splitList(index, clause.slice(negative[0].length)).map(part => key(subject(index, part))));
      continue;
    }
    parts.push(...splitList(index, clause));
  }
  return { parts, denied };
}

export function planNeeds(catalog: Catalog, query: string, interpreted?: readonly string[]) {
  const index = catalogIndex(catalog);
  const { parts, denied } = parse(index, query);
  const seen = new Set(denied);
  const needs: { query: string; term: string }[] = [];
  function collect(raw: string) {
    const clause = raw.trim();
    if (!clause || !/[\p{L}\d]/u.test(clause)) return;
    const exact = named(index, clause);
    if (!exact && contextOnly(clause)) return;
    const embedded = clause.match(/(?:@[\w.-]+\/)?[\w.-]+/gi)?.find(id => index.ids.has(key(id)) || isPackageId(id));
    const subjectText = light.test(clause) ? clause.replace(light, '').trim() : clause;
    if (!exact && (!subjectText || filler(subjectText))) return;
    const term = exact ? clause : embedded?.replace(/\.+$/, '') ?? subject(index, subjectText);
    if (seen.has(key(term))) return;
    seen.add(key(term));
    needs.push({ query: clause, term });
  }
  // The current conversation model may disambiguate nicknames. It cannot replace a typed
  // package ID or erase a second recognizable target, nor change platform / risk filters.
  const useAgent = interpreted?.length && interpreted.length <= MAX_NEEDS
    && interpreted.every(term => typeof term === 'string' && term.trim().length && term.length <= 96)
    && parts.some(part => !recognized(index, subject(index, part))) && !named(index, query) && !parts.some(part => isPackageId(part) || /(?:world|bot|provider|persona)-[\w.-]+/i.test(part));
  if (useAgent) for (const term of interpreted) collect(term);
  if (!needs.length) for (const part of parts) collect(part);
  else for (const part of parts) {
    const target = subject(index, part);
    if (recognized(index, target) && !needs.some(row => key(row.term) === key(target)
      || (!named(index, row.term) && key(row.term).startsWith(key(target))))) collect(part);
  }
  return { needs: needs.slice(0, MAX_NEEDS), omitted: Math.max(0, needs.length - MAX_NEEDS) };
}
