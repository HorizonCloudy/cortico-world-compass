import type { Catalog, Package } from './types.ts';
import { withoutSupportContacts } from './evidence.ts';

// Both views and tools replace the package array when a catalog changes. Cache by that identity,
// not by version string or timestamp. No per-product tokenizer configuration is required.
export const key = (s: string) => s.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ');
export const normalized = (s: string) => key(s).replace(/[\s_-]+/gu, ' ');
const atoms = (s: string) => key(s).match(/[\p{Script=Han}]{2,}|[a-z0-9]{2,}/gu) ?? [];
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : undefined;

function document(item: Package) {
  const names = [item.id, item.name, item.id.split('/').at(-1)!].map(normalized);
  const keywords = item.metadata?.keywords ?? [];
  const metadata = normalized([...item.tags, ...keywords, item.metadata?.author ?? '', ...(item.metadata?.maintainers ?? [])].join(' '));
  const body = normalized([withoutSupportContacts(item.description), ...(item.tools ?? []).map(t => t.name + ' ' + t.description),
    ...(item.events ?? [])].join(' '));
  return { item, names, metadata, body };
}
const documents = new WeakMap<Package, ReturnType<typeof document>>();
export function searchFields(item: Package) {
  let fields = documents.get(item);
  if (!fields) documents.set(item, fields = document(item));
  return fields;
}
type Index = ReturnType<typeof buildIndex>;
const indices = new WeakMap<Package[], Index>();
export function catalogIndex(catalog: Catalog): Index {
  let index = indices.get(catalog.packages);
  if (!index) indices.set(catalog.packages, index = buildIndex(catalog.packages));
  return index;
}

function buildIndex(items: Package[]) {
  const ids = new Map<string, Package>();
  const titles = new Map<string, string>();
  const tokens = new Set<string>();
  const roots = new Set<string>();
  const identities = new Set<string>();
  const providers = new Set<string>();
  const occurrences = new Map<string, number>();
  const overlaps = new Map<string, Map<string, number>>();
  for (const item of items) {
    ids.set(key(item.id), item);
    titles.set(key(item.name), item.name.trim());
    const title = atoms(item.name);
    const slug = item.id.split('/').at(-1)!.replace(/^[^-]+-(?:world|provider|bot|persona)-/i, '');
    const parts = atoms(slug);
    if (parts.length === 1) roots.add(parts[0]!);
    identities.add(key(item.name));
    identities.add(key(slug));
    for (const word of new Set([...title, ...parts])) {
      if (word.length < 2 || word.length > 64) continue;
      tokens.add(word);
      if (item.kind === 'provider' && word === parts[0]) providers.add(word);
      if (!/^[a-z][a-z0-9]+$/.test(word)) continue;
      occurrences.set(word, (occurrences.get(word) ?? 0) + 1);
      for (const part of new Set(title)) {
        if (!/\p{Script=Han}/u.test(part)) continue;
        let votes = overlaps.get(word);
        if (!votes) overlaps.set(word, votes = new Map());
        votes.set(part, (votes.get(part) ?? 0) + 1);
      }
    }
  }
  // Only infer a spelling when it is a full package slug and several display names agree.
  // A new canonical name or a conflicting listing changes the mapping on the next refresh.
  const canonical = new Map<string, string>();
  for (const [word, votes] of overlaps) {
    const [winner, runnerUp] = [...votes].sort((a,b) => b[1] - a[1]);
    if (winner && roots.has(word) && !titles.has(word) && titles.has(winner[0]) && winner[1] >= 2 &&
      winner[1] / occurrences.get(word)! >= 0.6 && winner[1] > (runnerUp?.[1] ?? 0)) {
      canonical.set(word, winner[0]);
      identities.add(winner[0]);
    }
  }
  return { ids, titles, tokens, providers, canonical, identities };
}

export function termsFor(text: string) {
  const plain = normalized(text);
  const terms = new Set<string>();
  for (const {segment, isWordLike} of segmenter?.segment(plain) ?? []) {
    if (isWordLike && segment.length >= 2) terms.add(segment);
    if (terms.size >= 18) break;
  }
  for (const atom of atoms(plain)) {
    if (atom.length <= 60) terms.add(atom);
    // Character pairs recover compound Chinese names when standard segmentation differs.
    if (/^\p{Script=Han}/u.test(atom)) {
      const chars = Array.from(atom);
      for (let i = 1; i < chars.length && terms.size < 32; i++) terms.add(chars[i-1] + chars[i]);
    }
    if (terms.size >= 32) break;
  }
  return [...terms].slice(0, 32);
}
