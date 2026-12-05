// 服务端内存级滑动窗口限流与并发槽位控制（同时兼容 Node.js 服务与 Edge Worker）。
const windows = new Map();
const inFlight = { ai: 0, search: 0 };

function positiveInt(raw, fallback) {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function clientKey(request) {
  const cf = request.headers.get('cf-connecting-ip')?.trim();
  if (cf) return cf;
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  const real = request.headers.get('x-real-ip')?.trim();
  if (real) return real;
  return 'local';
}

function consumeWindow(key, limit, windowMs, now) {
  const cutoff = now - windowMs;
  const existing = windows.get(key) ?? [];
  const recent = existing.filter(ts => ts > cutoff);
  if (recent.length >= limit) {
    windows.set(key, recent);
    const retryAfter = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
    return { allowed: false, retryAfter };
  }
  recent.push(now);
  windows.set(key, recent);
  // 防止长时运行产生无界键增长。
  if (windows.size > 4000) {
    for (const [k, list] of windows) {
      if (!list.length || list.at(-1) <= cutoff) windows.delete(k);
    }
  }
  return { allowed: true, retryAfter: 0 };
}

export function acquireQuota(bucket, request, env, now = Date.now()) {
  if (env?.RATE_LIMIT_DISABLED === '1') return { allowed: true, release() {} };
  const isAi = bucket === 'ai';
  const ipLimit = positiveInt(isAi ? env?.AI_RATE_LIMIT_PER_MIN : env?.SEARCH_RATE_LIMIT_PER_MIN, isAi ? 15 : 25);
  const globalLimit = positiveInt(isAi ? env?.AI_GLOBAL_RATE_LIMIT_PER_MIN : env?.SEARCH_GLOBAL_RATE_LIMIT_PER_MIN, isAi ? 45 : 80);
  const maxConcurrent = positiveInt(isAi ? env?.AI_MAX_CONCURRENT : env?.SEARCH_MAX_CONCURRENT, isAi ? 6 : 10);

  if (inFlight[bucket] >= maxConcurrent) {
    return {
      allowed: false,
      retryAfter: 3,
      message: '当前同时请求的访问较多，请稍后重试；也可先体验右上角「回归场景」。',
    };
  }

  const ip = clientKey(request);
  const perIp = consumeWindow(`${bucket}:ip:${ip}`, ipLimit, 60_000, now);
  if (!perIp.allowed) {
    return {
      allowed: false,
      retryAfter: perIp.retryAfter,
      message: '当前请求过于频繁，请稍候再试；也可以先切换到「回归场景」体验离线演示。',
    };
  }

  const globalCheck = consumeWindow(`${bucket}:global`, globalLimit, 60_000, now);
  if (!globalCheck.allowed) {
    // 回退刚才计入的 IP 槽位，避免误扣用户额度。
    const list = windows.get(`${bucket}:ip:${ip}`);
    if (list?.length) list.pop();
    return {
      allowed: false,
      retryAfter: globalCheck.retryAfter,
      message: '服务当前访问高峰，接口保护已生效，请稍后再试或先体验「回归场景」。',
    };
  }

  inFlight[bucket] += 1;
  let released = false;
  return {
    allowed: true,
    release() {
      if (released) return;
      released = true;
      inFlight[bucket] = Math.max(0, inFlight[bucket] - 1);
    },
  };
}

export function resetGuards() {
  windows.clear();
  inFlight.ai = 0;
  inFlight.search = 0;
}
