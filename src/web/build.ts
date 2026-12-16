import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { exhibits } from '../compass/showcase.ts';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const dist = new URL('../../dist/', import.meta.url);
await mkdir(dist, { recursive: true });
const load = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');
const pkg = JSON.parse(await load('../../package.json')) as { version: string };
const ver = encodeURIComponent(pkg.version);
const html = (await load('./index.html'))
  .replace('href="./style.css"', 'href="./style.css?v=' + ver + '"')
  .replace('src="./client.js"', 'src="./client.js?v=' + ver + '"');
const css = await Promise.all([load('./style.css'), load('../webui/style.css'), load('../webui/showcase.css')]);
await Promise.all([
  build({ entryPoints: [fileURLToPath(new URL('./standalone.ts', import.meta.url))],
    outfile: fileURLToPath(new URL('client.js', dist)), bundle: true, format: 'esm', platform: 'browser', target: 'es2022' }),
  writeFile(new URL('index.html', dist), html),
  writeFile(new URL('style.css', dist), css.join('\n')),
  ...['enhanced-catalog.json', 'release-history.json', 'discussions.json'].map(file =>
    copyFile(new URL('../../data/' + file, import.meta.url), new URL(file, dist))),
]);

// A file:// preview is useful for local review. No server, model or catalog requests on load.
if (process.argv.includes('--portable')) {
  const mediaArg = process.argv.indexOf('--media-dir');
  const mediaDir = mediaArg < 0 ? '' : process.argv[mediaArg + 1];
  if (mediaArg >= 0 && !mediaDir) throw new Error('--media-dir requires a directory');
  const media: Record<string, string> = {};
  const files = ['enhanced-catalog.json', 'release-history.json', 'discussions.json'];
  const snapshots = await Promise.all(files.map(async file => {
    // Use the packaged category symbols offline. Keep explicit links to the sources.
    const body = JSON.parse(await readFile(new URL(file, dist), 'utf8'));
    if (file === files[0]) {
      for (const pkg of body.packages) delete pkg.sources.icon;
      if (mediaDir) for (const { images } of exhibits(body.packages)) for (const src of images) {
        const ext = src.split('.').pop()!.toLowerCase();
        const key = createHash('sha256').update(src).digest('hex') + '.' + ext;
        const bytes = await readFile(join(mediaDir, key)).catch(() => null);
        if (!bytes || bytes.length > 6_000_000) continue;
        media[src] = 'data:image/' + (ext === 'jpg' ? 'jpeg' : ext) + ';base64,' + bytes.toString('base64');
      }
    }
    return '<script type="application/json" id="snapshot-' + file + '">' +
      JSON.stringify(body).replace(/</g, '\\u003c') + '</script>';
  }));
  snapshots.push('<script type="application/json" id="compass-media">' + JSON.stringify(media).replace(/</g, '\\u003c') + '</script>');
  const client = await readFile(new URL('client.js', dist), 'utf8');
  const page = html.replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + css.join('\n') + '</style>')
    .replace(/<script type="module"[^>]*><\/script>/, '')
    .replace('</body>', () => snapshots.join('\n') + '\n<script type="module">' +
      client.replace(/<\/script/gi, '<\\/script') + '</script>\n</body>');
  await writeFile(new URL('compass-offline.html', dist), page);
  console.log('Built dist/compass-offline.html ·', Object.keys(media).length, 'images');
}
