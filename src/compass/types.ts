import type { Section } from './topics.ts';
export type Platform = 'darwin' | 'win32' | 'linux' | 'unknown';
export const platforms = { darwin: 'macOS', win32: 'Windows', linux: 'Linux', unknown: '未识别' };
export type Package = {
  id: string; name: string; description: string; descriptionLanguage?: string; version: string; kind: string;
  section: Section; group: string | null; topics: string[]; tags: string[]; os: string[];
  implicitWinOnly: boolean; osEvidence: string | null;
  context: { toolTokens?: number; envPromptTokens?: number; label: string; chars: number | null; tools: number | null };
  setup: { label: string; evidence: string }[];
  tools: { name: string; description: string }[] | null;
  events: string[] | null;
  fresh: { date: string; reason: string }[];
  signals: { label: string; evidence: string; penalty: number }[];
  score: { downloadStatus: 'observed' | 'partial' | 'before-release' | 'missing'; window: { start: string; end: string } | null; downloads: number | null; releases: number | null; weekly: number | null;
    official: boolean; certified: boolean; up: number; down: number };
  metadata?: { author?: string; maintainers?: string[]; license?: string; created?: string; published?: string;
    releaseCount?: number; bytes?: number; fileCount?: number; node?: string; dependencies?: string[]; keywords?: string[];
    comments?: number; screenshots?: string[]; repository?: string };
  sources: { market: string; npm: string; archive?: string; discussion?: string; changelog?: string; icon?: string };
};
export type Catalog = {
  schema: 1; source?: 'snapshot' | 'official' | 'host'; generatedAt: string; officialNewDays: number | null; universe: number;
  coverage: { details: number; histories: number; downloads: number; stale: number; missing: number };
  packages: Package[];
};

export type Release = {
  version: string;
  date: string | null;
  archive?: string;
  os: string[];
  contract: 'matches' | 'mismatch' | 'unknown';
  deprecated?: string;
  prerelease: boolean;
};
export type ReleaseCatalog = { schema: 1; packages: Record<string, Release[]> };

export type DiscussionComment = {
  id: string;
  author: string | null;
  body: string;
  createdAt: string;
  replies?: DiscussionComment[];
};
export type DiscussionSnapshot = { fetchedAt?: string; comments: DiscussionComment[] };
export type DiscussionCatalog = { schema: 1; packages: Record<string, DiscussionSnapshot> };
