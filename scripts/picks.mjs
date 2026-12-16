import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = new URL('../data/author-picks.json', import.meta.url);
const catalog = JSON.parse(readFileSync(new URL('../data/enhanced-catalog.json', import.meta.url), 'utf8'));
const picks = JSON.parse(readFileSync(path, 'utf8'));
const [command = 'list', id, ...args] = process.argv.slice(2);
const known = new Set();
if (!Array.isArray(picks)) throw new Error('推荐榜须为数组');
for (const entry of picks) {
  if (!entry || typeof entry.id !== 'string' || !entry.id || known.has(entry.id)
    || typeof entry.reason !== 'string' || !entry.reason.trim() || entry.reason.length > 160) {
    throw new Error('请检查重复包名、空理由或超过 160 字的推荐');
  }
  known.add(entry.id);
}
if (command === 'check') {
  console.log('已核对 ' + picks.length + ' 条作者推荐。');
  process.exit(0);
}
const eligible = pkg => !pkg.signals.some(s => ['已弃用', '官方指定替代'].includes(s.label));
if (command === 'editor') {
  const template = readFileSync(new URL('./picks-editor.html', import.meta.url), 'utf8');
  const packages = catalog.packages.filter(eligible).map(({ id, name, description, metadata }) =>
    ({ id, name, author: metadata?.author ?? '', description: description.slice(0, 120) }));
  const model = JSON.stringify({ packages, picks, generatedAt: catalog.generatedAt }).replace(/</g, '\\u003c');
  const dist = new URL('../dist/', import.meta.url);
  mkdirSync(dist, { recursive: true });
  const output = new URL('author-picks-editor.html', dist);
  writeFileSync(output, template.replace('__COMPASS_DATA__', () => model));
  console.log(fileURLToPath(output));
  process.exit(0);
}
const index = picks.findIndex(entry => entry.id === id);

if (command === 'set') {
  const pkg = catalog.packages.find(pkg => pkg.id === id);
  if (!pkg || !eligible(pkg)) throw new Error('请使用当前目录中可推荐的完整包名');
  const reason = args.join(' ').trim();
  if (!reason || reason.length > 160) throw new Error('请输入 1–160 字的推荐理由');
  picks.splice(index < 0 ? picks.length : index, index < 0 ? 0 : 1, { id, reason });
} else if (command === 'remove' || command === 'move') {
  if (index === -1) throw new Error('榜单中没有这个包');
  const position = Number(args[0]);
  if (command === 'move' && (!Number.isInteger(position) || position < 1 || position > picks.length)) throw new Error('请指定从 1 开始的有效名次');
  const [entry] = picks.splice(index, 1);
  if (command === 'move') picks.splice(position - 1, 0, entry);
} else if (command !== 'list') throw new Error('用法：npm run picks -- list | editor | check | set <包名> <理由> | move <包名> <名次> | remove <包名>');
if (command !== 'list') {
  const temp = new URL('author-picks.json.tmp', path);
  writeFileSync(temp, JSON.stringify(picks, null, 2) + '\n');
  renameSync(temp, path);
}
console.table(picks.map((entry, i) => ({ rank: i + 1, ...entry })));
