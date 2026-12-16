import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import './build.ts';

const files = new Map([
  ['/', ['index.html', 'text/html']], ['/index.html', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']], ['/client.js', ['client.js', 'text/javascript']],
  ['/discussions.json', ['discussions.json', 'application/json']],
  ['/release-history.json', ['release-history.json', 'application/json']],
  ['/enhanced-catalog.json', ['enhanced-catalog.json', 'application/json']],
]);
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';
createServer(async (request, response) => {
  const pathname = (request.url ?? '').split('?')[0];
  if (pathname === '/favicon.ico' && (request.method === 'GET' || request.method === 'HEAD')) {
    response.writeHead(204).end();
    return;
  }
  const file = files.get(pathname);
  if (!file || !['GET', 'HEAD'].includes(request.method ?? '')) {
    response.writeHead(file ? 405 : 404).end();
    return;
  }
  const path = new URL('../../dist/' + file[0], import.meta.url);
  try {
    const info = await stat(path);
    response.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8',
      'Content-Length': info.size, 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; connect-src 'self' https://registry.npmjs.org https://raw.githubusercontent.com; img-src 'self' https://raw.githubusercontent.com; media-src https://raw.githubusercontent.com; base-uri 'none'; frame-ancestors 'none'" });
    if (request.method === 'HEAD') response.end();
    else createReadStream(path).on('error', () => response.destroy()).pipe(response);
  } catch {
    response.writeHead(500).end('文件不可读');
  }
}).listen(port, host, () => console.log('http://' + host + ':' + port));
