import type { Catalog, Package } from './types.ts';

export type Follow = { id: string; version: string };
export type Library = { favorites: string[]; following: Follow[]; notifyFollowed: boolean };
export type LibraryAction = 'favorite' | 'follow' | 'read' | 'notify';
export type LibraryChange = { action: LibraryAction; value: boolean; id?: string; version?: string };

const namePattern = /^(?:@[a-z0-9][a-z0-9_.-]*\/)?[a-z0-9][a-z0-9_.-]*$/i;
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[\da-z.-]+)?(?:\+[\da-z.-]+)?$/i;
const isName = (id: unknown): id is string => typeof id === 'string' && id.length <= 214 && namePattern.test(id);
const isVersion = (v: unknown): v is string => typeof v === 'string' && v.length <= 128 && versionPattern.test(v);

export function newerStable(version: string, baseline: string): boolean {
  if (!isVersion(version) || !isVersion(baseline)) return false;
  const current = versionPattern.exec(version)!;
  const previous = versionPattern.exec(baseline)!;
  if (current[4]) return false;
  for (let i = 1; i <= 3; i++) {
    if (current[i] !== previous[i]) return BigInt(current[i]) > BigInt(previous[i]);
  }
  return Boolean(previous[4]);
}

export function readLibrary(value?: Partial<Library> | null): Library {
  const favorites = Array.isArray(value?.favorites) ? [...new Set(value.favorites.filter(isName))] : [];
  const following = new Map<string, Follow>();
  for (const row of Array.isArray(value?.following) ? value.following : []) {
    if (isName(row?.id) && isVersion(row.version)) following.set(row.id, { id: row.id, version: row.version });
  }
  return { favorites, following: [...following.values()], notifyFollowed: value?.notifyFollowed !== false };
}

// Apply a single idempotent edit to the latest state. Never overwrite the host with an old client snapshot.
export function editLibrary(previous: Library, change: unknown): Library {
  if (!change || typeof change !== 'object') throw new Error('无效的收藏操作');
  const { action, id, value, version } = change as Partial<LibraryChange>;
  if (typeof value !== 'boolean') throw new Error('无效的收藏状态');
  const next = readLibrary(previous);
  if (action === 'notify') return { ...next, notifyFollowed: value };
  if (!isName(id)) throw new Error('无效的包名');
  if (action === 'favorite') {
    next.favorites = next.favorites.filter(name => name !== id);
    if (value) next.favorites.unshift(id);
  } else if (action === 'follow' || action === 'read') {
    const existing = next.following.find(f => f.id === id);
    if (action === 'follow' && !value) next.following = next.following.filter(f => f.id !== id);
    else if (!isVersion(version)) throw new Error('无效的版本');
    else if (action === 'follow' && !existing) next.following.unshift({ id, version });
    else if (action === 'read' && existing && newerStable(version, existing.version)) existing.version = version;
  } else throw new Error('未知的收藏操作');
  return next;
}

export function changedFollow(library: Library, pkg: Pick<Package, 'id' | 'version'>) {
  const baseline = library.following.find(f => f.id === pkg.id)?.version;
  return baseline && newerStable(pkg.version, baseline) ? baseline : undefined;
}

export function followedUpdates(library: Library, catalog: Catalog) {
  if (!library.notifyFollowed) return [];
  const byId = new Map(catalog.packages.map(pkg => [pkg.id, pkg]));
  return library.following.flatMap(({ id, version }) => {
    const current = byId.get(id);
    if (!current || !newerStable(current.version, version)
      || current.signals.some(s => s.label === '已弃用' || s.label === '官方指定替代')) return [];
    return [{ name: id, installedVersion: version, latestVersion: current.version, problems: [], followed: true }];
  });
}

// A personal list must remain manageable even if market filters or listings change.
export function libraryShelves(library: Library, catalog: ReadonlyMap<string, Pick<Package, 'version'>>) {
  const favorites = library.favorites;
  const following = library.following.map(f => f.id);
  const changes = library.following.flatMap(({ id, version }) => {
    const current = catalog.get(id);
    return current && newerStable(current.version, version) ? [id] : [];
  });
  return { all: [...new Set([...changes, ...following, ...favorites])], favorites, following, changes };
}
