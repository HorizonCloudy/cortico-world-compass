/**
 * Unnori 标准内容哈希 WebUI 构建脚本。
 *
 * 将 src/webui/client.ts 与 src/webui/style.css 打包为 12 位 SHA-256 哈希产物
 * dist/webui-<hash>.js 与 dist/webui-<hash>.css，原子回写 package.json 并清理旧哈希文件。
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const entryTs = new URL('src/webui/client.ts', root);
const entryCss = new URL('src/webui/style.css', root);
const distDir = new URL('dist/', root);

const normalizeLf = (text) => text.replace(/\r\n?/g, '\n');
const digest12 = (text) => createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 12);

async function compileClient() {
  const esbuild = await import('esbuild');
  const result = await esbuild.build({
    entryPoints: [fileURLToPath(entryTs)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    external: ['cortico/*'],
    loader: { '.css': 'empty' },
  });
  const jsFile = result.outputFiles.find((f) => f.path.endsWith('.js')) ?? result.outputFiles[0];
  if (!jsFile) throw new Error('esbuild produced no JavaScript output');
  const output = normalizeLf(jsFile.text);
  if (/\bfrom\s*['"]cortico\//.test(output) || /\bimport\s*\(\s*['"]cortico\//.test(output)) {
    throw new Error('Browser bundle must not contain runtime imports from cortico/* (use import type only)');
  }
  return output;
}

const jsText = await compileClient();
const cssText = [entryCss, new URL('src/webui/showcase.css', root)]
  .map(file => normalizeLf(readFileSync(file, 'utf8'))).join('\n');

const jsName = `webui-${digest12(jsText)}.js`;
const cssName = cssText ? `webui-${digest12(cssText)}.css` : null;

mkdirSync(distDir, { recursive: true });
writeFileSync(new URL(jsName, distDir), jsText, 'utf8');
if (cssName) writeFileSync(new URL(cssName, distDir), cssText, 'utf8');

const manifestPath = new URL('package.json', root);
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.cortico = manifest.cortico ?? {};
manifest.cortico.webUiClient = `dist/${jsName}`;
if (cssName) manifest.cortico.webUiStyle = `dist/${cssName}`;
else delete manifest.cortico.webUiStyle;

if (Array.isArray(manifest.files)) {
  manifest.files = manifest.files.filter(
    (p) => p !== 'dist' && !/^dist\/webui-[a-f0-9]{12}\.(?:js|css)$/.test(p) && p !== 'dist/compass-panel.js',
  );
  const distEntries = cssName
    ? [manifest.cortico.webUiClient, manifest.cortico.webUiStyle]
    : [manifest.cortico.webUiClient];
  manifest.files.push(...distEntries);
}

const tmpManifest = new URL('package.json.webui-tmp', root);
writeFileSync(tmpManifest, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
renameSync(tmpManifest, manifestPath);

for (const name of readdirSync(distDir)) {
  if (/^webui-[a-f0-9]{12}\.(?:js|css)$/.test(name) && name !== jsName && name !== cssName) {
    unlinkSync(new URL(name, distDir));
  }
  if (name === 'compass-panel.js') {
    unlinkSync(new URL(name, distDir));
  }
}

console.log(`Built dist/${jsName}${cssName ? ` and dist/${cssName}` : ''}`);
