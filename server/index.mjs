import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { handleApi } from './api.mjs';

const distFromModule = resolve(fileURLToPath(new URL('../', import.meta.url)));
const root = distFromModule.endsWith(`${sep}dist`) ? distFromModule : resolve(distFromModule, 'dist');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.zip': 'application/zip',
};

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

async function serve(request) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) return handleApi(request, process.env);
  const isDownload = url.pathname === '/zhixu-extension.zip';
  if (!['GET', 'HEAD'].includes(request.method) || (url.pathname !== '/' && !isDownload && !url.pathname.startsWith('/assets/'))) {
    return new Response('页面不存在。', { status: 404, headers: securityHeaders });
  }
  const file = resolve(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1)));
  if (!file.startsWith(root + sep)) return new Response('页面不存在。', { status: 404, headers: securityHeaders });
  try {
    return new Response(await readFile(file), {
      headers: {
        'Content-Type': types[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': url.pathname === '/' || isDownload ? 'no-cache' : 'public, max-age=31536000, immutable',
        ...(isDownload ? { 'Content-Disposition': 'attachment; filename="zhixu-extension.zip"' } : {}),
        ...securityHeaders,
      },
    });
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'EISDIR') throw error;
    return new Response(url.pathname === '/' ? '请先运行 npm run build。' : '文件不存在。', { status: 404, headers: securityHeaders });
  }
}

const server = createServer(async (incoming, outgoing) => {
  try {
    const method = incoming.method;
    const body = ['GET', 'HEAD'].includes(method) ? undefined : Readable.toWeb(incoming);
    const headers = new Headers();
    for (const [k, v] of Object.entries(incoming.headers)) {
      if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    }
    if (!headers.has('x-forwarded-for') && !headers.has('x-real-ip') && incoming.socket?.remoteAddress) {
      headers.set('x-real-ip', incoming.socket.remoteAddress);
    }
    // 统一为 Fetch Request，保持本地与托管环境的接口行为一致。
    const reply = await serve(new Request(new URL(incoming.url, 'http://localhost'), {
      method, headers, ...(body && { body, duplex: 'half' }),
    }));
    const bytes = method === 'HEAD' ? undefined : Buffer.from(await reply.arrayBuffer());
    incoming.resume();
    outgoing.writeHead(reply.status, Object.fromEntries(reply.headers));
    outgoing.end(bytes);
  } catch {
    outgoing.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', ...securityHeaders });
    outgoing.end('服务遇到问题，请稍后重试。');
  }
});

// 云平台注入 PORT 时默认监听 0.0.0.0；本地开发默认仅监听 127.0.0.1。
const host = process.env.HOST ?? (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const port = Number(process.env.PORT ?? 4174);
server.listen(port, host, () => console.log(`知序运行于 http://${host}:${port}`));

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
