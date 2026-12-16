export type LocalText = string | Record<string, string>;
export type Index = {
  schema: number; newDays?: number; tags: Record<string, { style?: string; label?: LocalText }>;
  official: { maintainers: string[]; githubOwners: string[] };
  certified?: string[];
  blocked?: { packages?: Record<string, unknown>; publishers?: Record<string, unknown> };
  overrides?: Record<string, { addTags?: string[]; removeTags?: string[]; supersededBy?: string; note?: LocalText }>;
};
export type Listed = {
  version: string; kind: string; description?: string; displayName?: string; publisher?: string;
  maintainers?: string[]; author?: string; license?: string; keywords?: string[]; created?: string; published?: string; deprecated?: string | boolean;
  declaredTags?: string[]; os?: string[]; summary?: { tools?: number; envPromptTokens?: number; toolTokens?: number }; downloads?: { month?: number; week?: number }; icon?: string; screenshots?: string[];
  locales?: Record<string, { displayName?: string; description?: string }>;
  discussion?: { up: number; down: number; url: string; comments: number };
  changelog?: { versions: string[]; url?: string }; links?: { repository?: string };
};
export type OfficialCatalog = { schema: number; packages: Record<string, Listed>; sticky?: Record<string, string[]> };
export type Detail = { version: string; describe?: {
  tools?: { name: string; description: string; summary?: LocalText }[];
  events?: { type: string }[];
  prompts?: { role?: string; text?: LocalText; content?: LocalText; envPrompt?: LocalText; prefix?: LocalText }[]
    | Record<string, LocalText>;
} };
export type Registry = {
  time?: Record<string, string>; versions?: Record<string, { deprecated?: string; engines?: Record<string, string>;
    os?: string[]; dist?: { tarball?: string; unpackedSize?: number; fileCount?: number }; dependencies?: Record<string, string>; _npmUser?: { name?: string }; cortico?: { api?: number } }>;
  repository?: { url?: string };
};
export const packagePath = (id: string) => 'packages/' + id.split('/').map(encodeURIComponent).join('__') + '.json';
export type Comment = {
  id: string; author: string | null; body: string; createdAt: string; replies?: Comment[];
};
export type Comments = { schema: number; discussion: string; comments: Comment[] };
