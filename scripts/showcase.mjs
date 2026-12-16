import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { exhibits, packagedShowcase, readShowcase, requireListing, MAX_FEED_BYTES } from '../src/compass/showcase.ts';

const root = new URL('../', import.meta.url);
const text = name => readFile(new URL(name, root), 'utf8');
const catalog = JSON.parse(await text('data/enhanced-catalog.json'));
const manifest = new URL('data/showcase.json', root);
const [, , command = 'check', file] = process.argv;

function verify(feed) {
  for (const entry of feed.entries) requireListing(entry, catalog.packages);
  const rows = exhibits(catalog.packages, feed);
  console.log(rows.length, '个展示，', feed.entries.length, '条投稿，', feed.hidden.length, '条隐藏，',
    rows.reduce((n, r) => n + r.images.length, 0), '张图片');
  return rows;
}

async function editor() {
  const result = await build({ entryPoints: [fileURLToPath(new URL('scripts/showcase-editor.ts', root))],
    bundle: true, write: false, platform: 'browser', target: 'es2022', format: 'iife' });
  const items = catalog.packages.map(({id, name, version, signals, metadata}) => ({
    id, name, version, signals: signals.map(({label}) => ({label})),
    metadata: { author: metadata?.author, maintainers: metadata?.maintainers, repository: metadata?.repository,
      screenshots: metadata?.screenshots },
  }));
  const state = JSON.stringify({ items, feed: packagedShowcase, at: catalog.generatedAt }).replace(/</g, '\\u003c');
  const html = (await text('scripts/showcase-editor.html')).replace('<!--STATE-->', () =>
    '<script type="application/json" id="state">' + state + '</script>\n<script>' +
    result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script>');
  await mkdir(new URL('dist/', root), { recursive: true });
  await writeFile(new URL('dist/showcase-editor.html', root), html);
  console.log('dist/showcase-editor.html');
}

// Opt in only. The default build never downloads or redistributes media.
async function cacheMedia(directory) {
  if (!directory) throw new Error('npm run showcase -- media <目录>');
  await mkdir(directory, { recursive: true });
  const queue = [...new Set(verify(packagedShowcase).flatMap(row => row.images))];
  let cursor = 0, saved = 0;
  const limit = 6_000_000;
  async function worker() {
    while (cursor < queue.length) {
      const url = queue[cursor++];
      try {
        const response = await fetch(url, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(20000) });
        if (!response.ok || !response.body || !/^image\/(?:png|jpeg|webp)\b/i.test(response.headers.get('content-type') ?? '')
            || Number(response.headers.get('content-length')) > limit) throw new Error('invalid media');
        let bytes = 0;
        const chunks = [];
        for await (const chunk of response.body) {
          bytes += chunk.byteLength;
          if (bytes > limit) throw new Error('image too large');
          chunks.push(chunk);
        }
        const key = createHash('sha256').update(url).digest('hex') + '.' + url.split('.').pop().toLowerCase();
        await writeFile(join(directory, key), Buffer.concat(chunks));
        saved++;
      } catch (error) {
        console.warn('跳过', url, error.message);
      }
    }
  }
  await Promise.all(Array.from({length: 4}, worker));
  console.log('本机已缓存', saved, '/', queue.length, '张图片');
}

switch (command) {
  case 'check':
  case 'apply': {
    if (command === 'apply' && !file) throw new Error('请指定审核台导出的 showcase.json');
    const raw = await readFile(file || manifest, 'utf8');
    if (Buffer.byteLength(raw) > MAX_FEED_BYTES) throw new Error('展示清单超过 256 KiB');
    const validated = readShowcase(JSON.parse(raw));
    verify(validated);
    if (command === 'apply') {
      await writeFile(manifest, JSON.stringify(validated, null, 2) + '\n');
      console.log('仅更新本地 data/showcase.json，请核对 git diff。');
    }
    break;
  }
  case 'editor': await editor(); break;
  case 'media': await cacheMedia(file); break;
  default: throw new Error('支持 check [文件]、apply <文件>、editor、media <目录>');
}
