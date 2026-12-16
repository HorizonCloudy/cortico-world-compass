import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { changedFollow, editLibrary, libraryShelves, followedUpdates, newerStable, readLibrary, type Library } from '../src/compass/library.ts';
import { mergeUpdates, newStableUpdates, startUpdateWatcher } from '../src/world/update-watcher.ts';
import { curated, lightest } from '../src/compass/collections.ts';
import type { Catalog } from '../src/compass/types.ts';
import world from '../src/world/index.ts';

const catalog: Catalog = JSON.parse(await readFile(new URL('../data/enhanced-catalog.json', import.meta.url), 'utf8'));
const id = 'cortico-world-wechat-claw';
const one = catalog.packages.find(pkg => pkg.id === id)!;
const sample: Catalog = { ...catalog, packages: [{ ...one, version: '1.10.0' }] };

test('library actions are independent, per package, idempotent and do not roll a baseline backwards', () => {
  let lib = editLibrary(readLibrary(), { action: 'favorite', value: true, id });
  const original = lib;
  lib = editLibrary(lib, { action: 'follow', value: true, id, version: '1.9.9' });
  assert.deepEqual(original.following, []);
  assert.deepEqual(editLibrary(lib, { action: 'follow', value: true, id, version: '1.10.0' }), lib);
  assert.equal(changedFollow(lib, sample.packages[0]), '1.9.9');
  assert.equal(followedUpdates(lib, sample).length, 1);
  const muted = editLibrary(lib, { action: 'notify', value: false });
  assert.equal(followedUpdates(muted, sample).length, 0);
  assert.equal(changedFollow(muted, sample.packages[0]), '1.9.9');
  assert.equal(followedUpdates(lib, { ...sample, packages: [] }).length, 0);
  lib = editLibrary(lib, { action: 'read', value: true, id, version: '1.10.0' });
  assert.equal(changedFollow(lib, sample.packages[0]), undefined);
  assert.deepEqual(editLibrary(lib, { action: 'read', value: true, id, version: '1.0.0' }), lib);
  lib = editLibrary(lib, { action: 'follow', value: false, id });
  assert.deepEqual(lib.following, []);
  assert.deepEqual(lib.favorites, [id]);
  assert.deepEqual(editLibrary(lib, { action: 'favorite', value: false, id }), readLibrary());
});

test('malformed config is ignored and invalid edits fail before persistence', () => {
  assert.deepEqual(readLibrary({ favorites: ['@test/pkg', 'foo', 'foo', '../path', 'bad name'],
    following: [{ id, version: 'no' }, { id, version: '1.0.0' }, { id, version: '1.0.0' }] }),
  { favorites: ['@test/pkg', 'foo'], following: [{ id, version: '1.0.0' }], notifyFollowed: true });
  for (const invalid of [null, 'yes', { action: 'follow', id, value: true, version: 'latest' },
    { action: 'favorite', id: 'abc/def', value: true }, { action: 'notify', value: 'true' }, { action: 'install', id, value: true }]) {
    assert.throws(() => editLibrary(readLibrary(), invalid));
  }
  assert.ok(newerStable('1.0.0', '1.0.0-rc.4'));
  assert.ok(newerStable('1.10.0', '1.9.8'));
  for (const version of ['1.0.0', '0.0.9', '1.0.0+build.7', '2.0.0-rc.1', '02.0.0', '2']) {
    assert.ok(!newerStable(version, '1.0.0'));
  }
});

test('the mounted World persists single library operations and keeps installed notification settings separate', async () => {
  const cfg = world.defaults();
  let writes = 0;
  const ctx = { cfg, persist(patch: object) { Object.assign(cfg, patch); writes++; } };
  const create = () => world.create(ctx as Parameters<typeof world.create>[0]);
  const invoke = (method: string, args: unknown[] = []) => create().webUi?.()?.invoke?.('compass', method, args);
  const edit = (change: unknown) => invoke('change-library', [change]);
  await edit({ action: 'favorite', id, value: true });
  await edit({ action: 'follow', id, version: '1.2.0', value: true });
  await edit({ action: 'notify', value: false });
  const saved = await invoke('library') as Library;
  assert.deepEqual(saved.favorites, [id]);
  assert.deepEqual(saved.following, [{ id, version: '1.2.0' }]);
  assert.equal(saved.notifyFollowed, false);
  assert.equal(cfg.notifyUpdates, true);
  await assert.rejects(async () => edit({ action: 'unknown', id, value: true }));
  assert.equal(writes, 3);
});

test('followed and installed checks coalesce by package, preserving compatibility checks and stable watermarks', () => {
  const lib = readLibrary({ following: [{ id, version: '1.0.0' }] });
  const followed = followedUpdates(lib, sample);
  const installed = { name: id, installedVersion: '1.9.0', latestVersion: '1.10.0', problems: [] };
  const both = mergeUpdates({ updates: [installed], errors: [] }, followed);
  assert.deepEqual(both.updates, [installed]);
  assert.equal(newStableUpdates(both.updates, new Map([[id, '1.11.0']])).length, 0);
  const blocked = mergeUpdates({ updates: [{ ...installed, problems: ['contract'] }], errors: [] }, followed);
  assert.deepEqual(newStableUpdates(blocked.updates, new Map()), []);
  assert.deepEqual(followedUpdates(lib, { ...sample, packages: [{
    ...sample.packages[0], signals: [{ label: '官方指定替代', evidence: 'replacement', penalty: 0 }],
  }] }), []);
});

test('watcher persists announcements across restarts, offline periods and version rollbacks', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'compass-library-'));
  t.after(async () => {
    const { rm } = await import('node:fs/promises');
    await rm(dir, { recursive: true, force: true });
  });
  const path = join(dir, 'notified-updates.json');
  const delivered: string[] = [];
  async function run(version: string | null) {
    const saved = JSON.parse(await readFile(path, 'utf8').catch(() => '{}'));
    await writeFile(path, JSON.stringify({ ...saved, checkedAt: 0 }));
    const errors: unknown[] = [];
    let done = false;
    const watcher = startUpdateWatcher({
      path, enabled: () => true, intervalHours: () => 24,
      check: async () => {
        done = true;
        return version ? { updates: [{ name: id, installedVersion: '1.0.0', latestVersion: version, problems: [] }], errors: [] }
          : { updates: [], errors: [{ name: id, error: 'offline' }] };
      },
      emit: async rows => { delivered.push(...rows.map(row => row.latestVersion)); },
      log: error => errors.push(error),
    });
    try {
      watcher.reschedule();
      for (let n = 0; !done && n < 100; n++) await wait(10);
      assert.ok(done);
    } finally { await watcher.stop(); }
    assert.deepEqual(errors, []);
  }
  for (const v of ['1.1.0', '1.1.0', null, '1.1.0', '1.0.5', '1.2.0-beta.1', '1.2.0']) await run(v);
  assert.deepEqual(delivered, ['1.1.0', '1.2.0']);
});

test('personal selection preserves original order. Lightweight ranking requires complete, positive, non-high-cost facts', () => {
  const [a, b] = lightest(catalog.packages).map(r => r.pkg);
  const before = [a, b];
  assert.deepEqual(curated(before, []), []);
  const selected = [{ id: b.id, reason: 'second' }, { id: a.id, reason: 'first' }, { id: b.id, reason: 'duplicate' }];
  assert.deepEqual(curated(before, selected).map(row => row.pkg.id), [b.id, a.id]);
  assert.equal(curated([a], selected)[0].rank, 2);
  assert.deepEqual(before.map(p => p.id), [a.id, b.id]);
  const invalid = [
    { ...a, tags: ['high-cost'] },
    { ...a, kind: 'provider' },
    ...[{ tools: 0 }, { envPromptTokens: undefined }, { toolTokens: -1 }, { toolTokens: 1.5 }].map(values =>
      ({ ...a, context: { ...a.context, ...values } })),
  ];
  assert.deepEqual(lightest(invalid), []);
  for (const [i, row] of lightest(catalog.packages).entries()) {
    assert.equal(row.rank, i + 1);
    assert.equal(row.tokens, row.pkg.context.envPromptTokens! + row.pkg.context.toolTokens!);
  }
});

test('All keeps bell-only, unavailable and saved items, with unread first and no duplicates', () => {
  const items = new Map([[id, { version: '1.10.0' }], ['saved', { version: '1.0.0' }]]);
  const lib = readLibrary({ favorites: ['saved', id], following: [
    { id: 'missing', version: '1.0.0' }, { id, version: '1.9.0' },
  ], notifyFollowed: false });
  assert.deepEqual(libraryShelves(lib, items), {
    all: [id, 'missing', 'saved'], changes: [id], following: ['missing', id], favorites: ['saved', id],
  });
  const noStar = editLibrary(lib, { id, action: 'favorite', value: false });
  assert.deepEqual(libraryShelves(noStar, items).all, [id, 'missing', 'saved']);
  const read = editLibrary(noStar, { id, action: 'read', value: true, version: '1.10.0' });
  assert.deepEqual(libraryShelves(read, items).changes, []);
  assert.deepEqual(libraryShelves(read, items).following, ['missing', id]);
  const removed = editLibrary(read, { id: 'missing', action: 'follow', value: false });
  assert.deepEqual(libraryShelves(removed, items).all, [id, 'saved']);
});
