import { mkdir, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { checkSnapshotTime, json, market, missing, pool, sourceDates, stale } from './fetch.ts';
import { indexReleases } from './releases.ts';
import { enhance } from './enhance.ts';
import { packagePath, type Comments, type Detail, type Index, type OfficialCatalog, type Registry } from './sources.ts';
import type { Catalog, DiscussionCatalog } from '../compass/types.ts';

const [index, official] = await Promise.all([
  json<Index>(market + '/index.json'),
  json<OfficialCatalog>(market + '/catalog.json'),
]);
if (index?.schema !== 1 || official?.schema !== 1) throw new Error('无法读取官方 schema 1 市场索引');
const names = Object.keys(official.packages).filter(id => !Object.hasOwn(index.blocked?.packages ?? {}, id));
if (!names.length) throw new Error('官方目录为空，保留已有快照');
const now = Date.parse(sourceDates.get(market + '/catalog.json')!);
const dir = new URL('../../data/', import.meta.url);
await checkSnapshotTime(new URL('enhanced-catalog.json', dir), now);
const rows = await pool(names, async id => {
  const item = official.packages[id];
  const commentUrl = market + '/' + packagePath(id).replace('packages/', 'comments/');
  const [detail, registry, comments] = await Promise.all([
    json<Detail>(market + '/' + packagePath(id), body => body.version === item.version),
    json<Registry>('https://registry.npmjs.org/' + encodeURIComponent(id), body => !!body.versions?.[item.version]),
    (item.discussion?.comments ?? 0) > 0 ? json<Comments>(commentUrl, body => body.discussion === item.discussion?.url && body.comments?.length === item.discussion.comments) : null,
  ]);
  const current = registry?.versions?.[item.version];
  const publisher = current?._npmUser?.name ?? item.publisher;
  const blocked = Object.keys(index.blocked?.publishers ?? {});
  if (publisher ? blocked.includes(publisher) : blocked.some(name => item.maintainers?.includes(name))) return null;
  return { item: enhance(id, item, index, official.sticky?.[id] ?? [], detail, registry, now, comments),
    history: !!registry?.time, releases: indexReleases(registry, item.kind),
    discussion: comments?.schema === 1 && comments.discussion === item.discussion?.url && Array.isArray(comments.comments)
      ? { fetchedAt: sourceDates.get(commentUrl), comments: comments.comments } : null };
}, 5);
const included = rows.filter(row => row !== null);
if (!included.length) throw new Error('过滤后目录为空，保留已有快照');
const output: Catalog = {
  schema: 1, source: 'snapshot', generatedAt: new Date(now).toISOString(), officialNewDays: index.newDays ?? null,
  universe: Object.keys(official.packages).length,
  coverage: { details: included.filter(row => row.item.tools !== null).length,
    histories: included.filter(row => row.history).length,
    downloads: included.filter(row => row.item.score.downloads !== null).length, stale: stale.size, missing: missing.size },
  packages: included.map(row => row.item).sort((a, b) => a.id.localeCompare(b.id)),
};
const temp = new URL(randomUUID() + '.tmp', dir);
await mkdir(dir, { recursive: true });
await writeFile(temp, JSON.stringify(output));
await rename(temp, new URL('enhanced-catalog.json', dir));
const releaseTemp = new URL(randomUUID() + '.tmp', dir);
await writeFile(releaseTemp, JSON.stringify({ schema: 1, packages: Object.fromEntries(included.map(row => [row.item.id, row.releases])) }));
await rename(releaseTemp, new URL('release-history.json', dir));
const discussions: DiscussionCatalog = {
  schema: 1,
  packages: Object.fromEntries(included.flatMap(row => row.discussion ? [[row.item.id, row.discussion]] : [])),
};
const discussionTemp = new URL(randomUUID() + '.tmp', dir);
await writeFile(discussionTemp, JSON.stringify(discussions));
await rename(discussionTemp, new URL('discussions.json', dir));
console.log(JSON.stringify({ discussions: Object.keys(discussions.packages).length, indexed: output.packages.length, universe: output.universe, ...output.coverage }));
