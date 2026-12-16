import bundled from '../../data/showcase.json' with { type: 'json' };
import { withoutSupportContacts } from './evidence.ts';
import { retired } from './search.ts';
import type { Package } from './types.ts';

// Only maintainers can publish the manifest. A submission describes a single package,
// never a ranking, an author identity, a hidden list or a piece of executable content.
export type Submission = { id: string; headline: string; summary: string; images: string[]; video?: string };
export type Showcase = { schema: 1; entries: Submission[]; hidden: string[] };
export type Exhibit = { pkg: Package; submission?: Submission; images: string[]; summary: string };
export const MAX_FEED_BYTES = 256 * 1024;
export const FEED_URL = 'https://raw.githubusercontent.com/Moyuntong/cortico-world-compass/main/data/showcase.json';
export const SUBMIT_URL = 'https://github.com/Moyuntong/cortico-world-compass/issues/new';
const assets = 'https://raw.githubusercontent.com/Pal-AI-Lab/cortico-extensions/main/assets/';
const safeId = /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]{0,213}$/i;
const picture = /\.(?:png|jpe?g|webp)$/i;
const clip = /\.(?:mp4|webm)$/i;

export function officialImages(pkg: Pick<Package, 'id' | 'metadata'>): string[] {
  if (!safeId.test(pkg.id) || !Array.isArray(pkg.metadata?.screenshots)) return [];
  const folders = [pkg.id, encodeURIComponent(pkg.id)].map(name => assets + name + '/');
  return [...new Set(pkg.metadata.screenshots.filter(url => typeof url === 'string' && folders.some(folder =>
    url.startsWith(folder) && /^screenshot-\d+\.(?:png|jpe?g|webp)$/i.test(url.slice(folder.length)))))].slice(0, 12);
}

// Pin inline media to immutable commits. A mutable branch could swap the visual after review.
// Hosted video pages are external links only. Never create an iframe or load their trackers.
export function approvedMedia(raw: string, kind: 'image' | 'video'): string | null {
  if (typeof raw !== 'string' || raw.length > 500 || !/^https:\/\/[^\s\\?#]+$/.test(raw)
    || /\/\.{1,2}\//.test(raw)) return null;
  const path = raw.replace(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/blob\//,
    'https://raw.githubusercontent.com/$1/');
  if (!/^https:\/\/raw\.githubusercontent\.com\/[\w-]+\/[\w.-]+\/[0-9a-f]{40}\/(?:[\p{L}\d._-]+\/)*[\p{L}\d._-]+$/iu.test(path)) return null;
  return (kind === 'image' ? picture : clip).test(path) ? path : null;
}

export function videoUrl(input: string): string | null {
  const media = approvedMedia(input, 'video');
  if (media) return media;
  if (typeof input !== 'string' || input.length > 500 || /[\s\\]/.test(input)) return null;
  const bili = input.match(/^https:\/\/(?:(?:www|m)\.)?bilibili\.com\/video\/(BV[\w]{10}|av\d{1,14})\/?(?:[?#].*)?$/);
  if (bili) return 'https://www.bilibili.com/video/' + bili[1] + '/';
  const yt = input.match(/^https:\/\/(?:(?:(?:www|m)\.)?youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})\/?(?:[&#?].*)?$/);
  return yt ? 'https://www.youtube.com/watch?v=' + yt[1] : null;
}

function object(input: unknown, keys: string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !keys.includes(k))) {
    throw new Error('不支持的字段或格式 / Invalid fields');
  }
  return input as Record<string, unknown>;
}

function field(input: unknown, max: number, label: string): string {
  if (typeof input !== 'string' || !input.trim() || input.length > max ||
    /[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|https?:\/\//i.test(input)) {
    throw new Error(label + ' · 1–' + max + ' 字纯文本 / Plain text only');
  }
  return input.trim();
}

function packageId(input: unknown): string {
  if (typeof input !== 'string' || input.length > 214 || !safeId.test(input)) throw new Error('请选市场里的完整包名 / Invalid package ID');
  return input;
}

export function readSubmission(value: unknown): Submission {
  const row = object(value, ['id', 'headline', 'summary', 'images', 'video']);
  const id = packageId(row.id);
  const headline = field(row.headline, 36, '标题 / Headline');
  const summary = field(row.summary, 160, '简介 / Summary');
  if (!Array.isArray(row.images) || row.images.length > 5) throw new Error('最多 5 张补充图片 / Up to 5 images');
  const images = row.images.map((url, i) => {
    const clean = approvedMedia(url, 'image');
    if (!clean) throw new Error('图片 ' + (i + 1) + ' · 请使用按 Y 固定版本的 GitHub 图片链接 / Use a GitHub permalink');
    return clean;
  });
  if (images.length !== new Set(images).size) throw new Error('图片重复 / Duplicate images');
  if (row.video === undefined) return { id, headline, summary, images };
  const video = videoUrl(row.video as string);
  if (!video) throw new Error('视频需使用哔哩哔哩、YouTube 或固定版本的 MP4 / WebM 链接 / Invalid video');
  return { id, headline, summary, images, video };
}

export function readShowcase(value: unknown): Showcase {
  const input = object(value, ['schema', 'entries', 'hidden']);
  if (input.schema !== 1 || !Array.isArray(input.entries) || !Array.isArray(input.hidden)
    || input.entries.length > 500 || input.hidden.length > 1000) throw new Error('无效的展示清单 / Invalid manifest');
  const entries = input.entries.map(readSubmission);
  const hidden = input.hidden.map(packageId);
  const ids = entries.map(e => e.id).concat(hidden);
  if (new Set(ids).size !== ids.length) throw new Error('每个包只能出现一次 / Duplicate package');
  if (new TextEncoder().encode(JSON.stringify(input, null, 2) + '\n').byteLength > MAX_FEED_BYTES) throw new Error('展示清单超过 256 KiB');
  return { schema: 1, entries, hidden };
}

export function requireListing(entry: Submission, packages: readonly Package[]) {
  const pkg = packages.find(p => p.id === entry.id);
  if (!pkg || retired(pkg)) throw new Error(entry.id + ' · 未收录或已停用 / No active listing');
  if (!entry.images.length && !officialImages(pkg).length && !entry.video) throw new Error(entry.id + ' · 请附图片或视频 / Media required');
  return pkg;
}

export const packagedShowcase = readShowcase(bundled);
export function exhibits(packages: readonly Package[], manifest: Showcase = packagedShowcase): Exhibit[] {
  const approved = new Map(manifest.entries.map(entry => [entry.id, entry]));
  const hidden = new Set(manifest.hidden);
  const result: Exhibit[] = [];
  for (const pkg of packages) {
    if (retired(pkg) || hidden.has(pkg.id)) continue;
    const submission = approved.get(pkg.id);
    const images = [...new Set([...(submission?.images ?? []), ...officialImages(pkg)])];
    if (!images.length && !submission?.video) continue;
    const intro = withoutSupportContacts(pkg.description).split(/\n+|(?<=[。！？])\s+/)
      .map(line => line.replace(/\s+/g, ' ').trim()).find(line => line.length >= 8 && !/https?:|加群|交流群|\d{7,}|^#/.test(line));
    result.push({ pkg, submission, images, summary: submission?.summary ?? intro ?? pkg.name });
  }
  return result;
}

// Only opening Discover requests the public file. No tracking IDs, queries, cookies,
// favorites or package inventory. Reject oversized or malformed feeds in their entirety.
export async function fetchShowcase(signal: AbortSignal, fetcher = fetch) {
  const init = { signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
    credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache', redirect: 'error' } as const;
  const res = await fetcher(FEED_URL, init);
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > MAX_FEED_BYTES) throw new Error('展示清单不可用');
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > MAX_FEED_BYTES) throw new Error('展示清单超过 256 KiB');
      text += decoder.decode(value, { stream: true });
    }
    return readShowcase(JSON.parse(text + decoder.decode()));
  } finally {
    await reader.cancel().catch(() => {});
  }
}
