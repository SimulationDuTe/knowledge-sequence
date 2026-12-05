import assets from 'virtual:knowledge-sequence-assets';
import { handleApi } from './api.mjs';

const types = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) return handleApi(request, env);

    const content = assets[pathname];
    if (!['GET', 'HEAD'].includes(request.method) || typeof content !== 'string') {
      return new Response('页面不存在。', { status: 404 });
    }
    const extension = pathname.match(/\.[^.]+$/)?.[0];
    // Sites 管理访问权限。预览 HTML 及时刷新，带哈希的静态资源由浏览器缓存。
    return new Response(request.method === 'HEAD' ? null : content, {
      headers: {
        'Content-Type': types[extension] ?? 'text/html; charset=utf-8',
        'Cache-Control': pathname === '/' ? 'private, no-cache' : 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  },
};
