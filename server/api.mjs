import { topics } from '../src/topics.ts';
import { DynamicError, handleDynamic, modelConfig } from './dynamic-api.mjs';
import { acquireQuota } from './guard.mjs';

const searchUrl = 'https://developer.zhihu.com/api/v1/content/zhihu_search';
const answerUrl = 'https://developer.zhihu.com/v1/chat/completions';
const entries = new Map(Object.values(topics).flatMap(topic =>
  [...topic.nodes, topic.branch.node].map(node => [node.id, { node, topic }])));

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(status, data, extraHeaders = {}) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      ...extraHeaders,
    },
  });
}

async function parseBody(request, limit = 16000) {
  if (Number(request.headers.get('Content-Length')) > limit) throw new RequestError(413, '请求过长。');
  if (!request.body) throw new RequestError(400, '无法读取追问请求。');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  // 按字节限制请求体，过长时停止读取，Node 和线上预览使用同一套限制。
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      reader.releaseLock();
      throw new RequestError(413, '追问请求过长。');
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    throw new RequestError(400, '无法读取追问请求。');
  }
}

async function zhihu(url, secret, fetcher, options = {}) {
  if (!secret) throw new RequestError(503, '服务尚未配置知乎 Access Secret。已保存资料和示例讲解仍可使用。');
  // 只为官方请求构造认证头。浏览器的授权头和服务端凭据都不会进入响应。
  const response = await fetcher(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${secret}`,
      'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
      'Content-Type': 'application/json',
    },
    redirect: 'error',
    signal: AbortSignal.timeout(14000),
  });
  if (response.status === 429) throw new RequestError(429, '知乎接口暂时达到频率限制，请稍后重试。');
  if (!response.ok) throw new RequestError(502, '知乎服务未能处理请求，请稍后重试。');
  return response.json();
}

function normalizeSource(item) {
  let url;
  try {
    url = new URL(item?.Url);
  } catch {
    return null;
  }
  // 第三方结果以纯文本显示。只有知乎域名上的 HTTPS 原文可以出现在资料链接里。
  if (url.protocol !== 'https:' || url.username || url.password ||
    !(url.hostname === 'zhihu.com' || url.hostname.endsWith('.zhihu.com'))) return null;
  if (typeof item.Title !== 'string' || !item.Title.trim()) return null;
  return {
    title: item.Title,
    publisher: typeof item.AuthorName === 'string' && item.AuthorName ? item.AuthorName : '知乎',
    url: url.href,
    date: Number.isInteger(item.EditTime) && item.EditTime > 0 && item.EditTime < 4102444800
      ? new Date(item.EditTime * 1000).toISOString().slice(0, 10) : undefined,
    summary: typeof item.ContentText === 'string' ? item.ContentText.replace(/<\/?em>/gi, '').slice(0, 320) : '',
  };
}

async function search(node, secret, fetcher, count = 4) {
  if (!node) throw new RequestError(400, '请选择地图中的知识节点。');
  const url = new URL(searchUrl);
  url.searchParams.set('Query', node.query);
  url.searchParams.set('Count', String(count));
  const payload = await zhihu(url, secret, fetcher);
  if (payload.Code !== 0 || !Array.isArray(payload.Data?.Items)) {
    throw new RequestError(502, '知乎搜索未返回可读的结果，请稍后重试。');
  }
  return { items: payload.Data.Items.map(normalizeSource).filter(Boolean), query: node.query };
}

async function ask(body, secret, fetcher) {
  const entry = entries.get(body?.nodeId);
  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!entry || !question || question.length > 500) {
    throw new RequestError(400, '请选择节点，再输入 1–500 字的追问。');
  }
  // 用节点对应的场景构造上下文，两个目标的资料与前置关系不交叉。
  const { topic, node } = entry;
  const prerequisites = topic.edges.filter(edge => edge.target === node.id).map(edge => entries.get(edge.source).node.title);
  const history = Array.isArray(body.history) ? body.history.slice(-3).flatMap(exchange =>
    typeof exchange?.question === 'string' && typeof exchange?.answer === 'string' ? [
      { role: 'user', content: exchange.question.slice(0, 500) },
      { role: 'assistant', content: exchange.answer.slice(0, 1400) },
    ] : [],
  ) : [];
  const context = [
    '你是知序的节点讲解助手，用简短中文回答。说明问题与当前节点的关系。不要自行声明用户已掌握。',
    `学习目标：${topic.criterion}`,
    `当前节点：${node.title}。节点概要：${node.summary}`,
    `已知前置：${prerequisites.join('、') || '无'}`,
  ].join('\n');
  const payload = await zhihu(answerUrl, secret, fetcher, {
    method: 'POST',
    body: JSON.stringify({
      model: 'zhida-fast-1p5', stream: false,
      messages: [{ role: 'system', content: context }, ...history, { role: 'user', content: question }],
    }),
  });
  const answer = payload.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) {
    throw new RequestError(502, '知乎直答没有返回正文，请修改问题后重试。');
  }
  return { answer };
}

/** Node HTTP 和边缘 Worker 共享同一 Fetch 入口。 */
export async function handleApi(request, environment, fetcher = fetch) {
  const url = new URL(request.url);
  const secret = environment.ZHIHU_ACCESS_SECRET?.trim();
  try {
    if (request.method === 'GET' && url.pathname === '/api/health') {
      return json(200, { status: 'ok', zhihuConfigured: Boolean(secret) });
    }
    if (request.method === 'GET' && url.pathname === '/api/dynamic/status') {
      return json(200, { modelConfigured: Boolean(modelConfig(environment)), zhihuConfigured: Boolean(secret) });
    }
    if (request.method === 'POST' && url.pathname.startsWith('/api/dynamic/')) {
      const bucket = url.pathname === '/api/dynamic/sources' ? 'search' : 'ai';
      const quota = acquireQuota(bucket, request, environment);
      if (!quota.allowed) return json(429, { message: quota.message }, { 'Retry-After': String(quota.retryAfter) });
      try {
        const data = await handleDynamic(url.pathname, await parseBody(request, 95000), environment, fetcher,
          node => search(node, secret, fetcher));
        return json(200, data);
      } finally {
        quota.release();
      }
    }
    if (request.method === 'GET' && url.pathname === '/api/zhihu/discover') {
      const q = (url.searchParams.get('q') ?? '').trim();
      if (!q || q.length > 120) return json(400, { message: '请输入 1–120 字的知乎关键词或帖子标题。' });
      const quota = acquireQuota('search', request, environment);
      if (!quota.allowed) return json(429, { message: quota.message }, { 'Retry-After': String(quota.retryAfter) });
      try {
        return json(200, await search({ query: q }, secret, fetcher, 6));
      } finally {
        quota.release();
      }
    }
    if (request.method === 'GET' && url.pathname === '/api/zhihu/search') {
      const quota = acquireQuota('search', request, environment);
      if (!quota.allowed) return json(429, { message: quota.message }, { 'Retry-After': String(quota.retryAfter) });
      try {
        return json(200, await search(entries.get(url.searchParams.get('node'))?.node, secret, fetcher));
      } finally {
        quota.release();
      }
    }
    if (request.method === 'POST' && url.pathname === '/api/ask') {
      const quota = acquireQuota('ai', request, environment);
      if (!quota.allowed) return json(429, { message: quota.message }, { 'Retry-After': String(quota.retryAfter) });
      try {
        return json(200, await ask(await parseBody(request), secret, fetcher));
      } finally {
        quota.release();
      }
    }
    return json(404, { message: '接口不存在。' });
  } catch (error) {
    if (error instanceof RequestError || error instanceof DynamicError) return json(error.status, { message: error.message });
    // 外部连接或超时的错误回到节点，学习地图和本地验证继续可用。
    if (error.name === 'TimeoutError') return json(504, { message: '知乎资料响应超时，请稍后重试。' });
    if (error instanceof TypeError) {
      return json(502, { message: '无法连接知乎服务，请稍后重试。' });
    }
    return json(500, { message: '服务遇到问题，请稍后重试。' });
  }
}
