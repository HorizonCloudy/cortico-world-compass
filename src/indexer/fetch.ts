import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';

export { MARKET as market } from '../compass/official.ts';
const dir = new URL('../../.cache/', import.meta.url);
export const stale = new Set<string>();
export const missing = new Set<string>();
export const sourceDates = new Map<string, string>();
const offline = process.argv.includes('--offline');

// A checkout may have been updated independently of the untracked .cache directory.
export async function checkSnapshotTime(file: URL, incoming: number) {
  if (!Number.isFinite(incoming)) throw new Error('无法确定官方目录时间，保留已有快照');
  let previous: string;
  try { previous = await readFile(file, 'utf8'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  if (Date.parse(JSON.parse(previous).generatedAt) > incoming) {
    throw new Error('缓存的官方目录早于已有快照，已停止写入。联网后请运行 npm run index -- --refresh');
  }
}

export async function json<T>(url: string, reusable?: (body: T) => boolean): Promise<T | null> {
  const file = new URL(createHash('sha256').update(url).digest('hex') + '.json', dir);
  let cached: { at: number; body: T | null } | undefined;
  try { cached = JSON.parse(await readFile(file, 'utf8')); } catch { /* first run */ }
  if (cached?.body && (offline || !process.argv.includes('--refresh')) && reusable?.(cached.body)) {
    sourceDates.set(url, new Date(cached.at).toISOString());
    return cached.body;
  }
  if (cached && (offline || (!reusable && !process.argv.includes('--refresh') && Date.now() - cached.at < 21_600_000))) {
    if (Date.now() - cached.at >= 21_600_000) stale.add(url);
    sourceDates.set(url, new Date(cached.at).toISOString());
    return cached.body;
  }
  if (!offline) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
        if (!response.ok && response.status !== 404) throw new Error(String(response.status));
        const body = response.ok ? await response.json() as T : null;
        const at = Date.now();
        const temp = new URL(randomUUID() + '.tmp', dir);
        await mkdir(dir, { recursive: true });
        await writeFile(temp, JSON.stringify({ at, body }));
        await rename(temp, file);
        sourceDates.set(url, new Date(at).toISOString());
        return body;
      } catch {
        if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 400));
      }
    }
  }
  if (cached) {
    stale.add(url);
    sourceDates.set(url, new Date(cached.at).toISOString());
    return cached.body;
  }
  missing.add(url);
  return null;
}

export async function pool<T, R>(items: T[], fn: (item: T) => Promise<R>, workers = 12): Promise<R[]> {
  const output: R[] = [];
  let cursor = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      output[index] = await fn(items[index]);
    }
  }));
  return output;
}
