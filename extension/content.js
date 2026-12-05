(() => {
  const DEFAULT_ORIGIN = 'https://knowledge-sequence.onrender.com';
  const HOST_ID = 'zhixu-companion-host';
  const POST_PATH_RE = /^\/(?:question\/\d+(?:\/answer\/\d+)?|p\/\d+|zvideo\/\d+)/;

  function isZhihuPostPage(urlString = location.href) {
    try {
      const url = new URL(urlString);
      const isZhihu = url.hostname === 'www.zhihu.com' || url.hostname === 'zhuanlan.zhihu.com';
      return isZhihu && POST_PATH_RE.test(url.pathname);
    } catch {
      return false;
    }
  }

  function cleanText(raw, maxLen) {
    return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
  }

  function extractZhihuPost(customExcerpt = '') {
    const titleEl = document.querySelector('h1.QuestionHeader-title, h1.Post-Title, header h1');
    const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content') || '';
    const rawTitle = (titleEl?.innerText || ogTitle || document.title || '').replace(/\s*[-—|]\s*知乎\s*$/, '');
    const title = cleanText(rawTitle, 140) || '知乎原帖';

    const authorEl = document.querySelector('.AuthorInfo-name, .AuthorInfo-head a, meta[name="author"]');
    const publisher = cleanText(
      authorEl?.getAttribute?.('content') || authorEl?.innerText || '知乎原帖',
      48,
    ) || '知乎原帖';

    const selected = cleanText(customExcerpt || (window.getSelection ? String(window.getSelection()) : ''), 480);
    let excerpt = selected;
    if (!excerpt) {
      const bodyEl = document.querySelector('.AnswerItem .RichContent-inner, .Post-RichTextContainer, .RichContent-inner, article');
      const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
      excerpt = cleanText(bodyEl?.innerText || metaDesc, 480);
    }

    return {
      url: location.href,
      title,
      publisher,
      excerpt,
      hasSelection: Boolean(selected),
    };
  }

  async function getAppOrigin() {
    try {
      const stored = await chrome.storage.local.get('zhixuOrigin');
      const raw = typeof stored.zhixuOrigin === 'string' ? stored.zhixuOrigin.trim() : '';
      if (raw && /^https?:\/\//i.test(raw)) return raw.replace(/\/+$/, '');
    } catch {
      // Ignore storage read issues and fall back to production origin.
    }
    return DEFAULT_ORIGIN;
  }

  async function launchZhixu(customExcerpt = '', known = '') {
    const origin = await getAppOrigin();
    const post = extractZhihuPost(customExcerpt);
    const params = new URLSearchParams();
    params.set('url', post.url);
    params.set('title', post.title);
    if (post.excerpt) params.set('excerpt', post.excerpt);
    if (post.publisher) params.set('publisher', post.publisher);
    if (known.trim()) params.set('known', known.trim());
    window.open(`${origin}/?${params.toString()}`, '_blank', 'noopener,noreferrer');
  }

  let shadowRoot = null;
  let fabWrap = null;
  let selTip = null;
  let currentSelection = '';
  let lastHref = location.href;

  function ensureShadowUi() {
    if (document.getElementById(HOST_ID)) return;
    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483000;';
    shadowRoot = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", sans-serif; }
      .fab-wrap {
        position: fixed; right: 22px; bottom: 26px; pointer-events: auto;
        display: flex; align-items: center; gap: 6px;
        transition: opacity 180ms ease, transform 180ms ease;
      }
      .fab-wrap.hidden { opacity: 0; pointer-events: none; transform: translateY(8px); }
      .fab-btn {
        display: inline-flex; align-items: center; gap: 8px;
        padding: 10px 16px; border-radius: 999px; border: 1px solid rgba(52, 211, 153, 0.42);
        background: #141a17; color: #fafaf8; font-size: 13.5px; font-weight: 600;
        cursor: pointer; box-shadow: 0 12px 30px rgba(16, 20, 18, 0.28);
        transition: transform 140ms ease, background 140ms ease, border-color 140ms ease;
      }
      .fab-btn:hover { background: #0d9468; border-color: #34d399; transform: translateY(-1px); }
      .fab-dot {
        width: 8px; height: 8px; border-radius: 50%; background: #34d399;
        box-shadow: 0 0 8px #34d399; flex: none;
      }
      .fab-btn:hover .fab-dot { background: #ffffff; box-shadow: 0 0 8px #ffffff; }
      .fab-close {
        width: 26px; height: 26px; border-radius: 999px; border: 1px solid rgba(24, 28, 26, 0.14);
        background: rgba(255, 255, 255, 0.94); color: #5b6660; font-size: 14px; line-height: 1;
        cursor: pointer; display: grid; place-items: center;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
      }
      .fab-close:hover { color: #181c1a; background: #ffffff; }
      .sel-tip {
        position: fixed; pointer-events: auto; display: none; align-items: center; gap: 6px;
        padding: 7px 13px; border-radius: 999px; border: 1px solid rgba(52, 211, 153, 0.45);
        background: #141a17; color: #fafaf8; font-size: 12.5px; font-weight: 600;
        cursor: pointer; box-shadow: 0 10px 24px rgba(16, 20, 18, 0.28);
        transform: translate(-50%, -100%);
      }
      .sel-tip.visible { display: inline-flex; }
      .sel-tip:hover { background: #0d9468; }
    `;

    fabWrap = document.createElement('div');
    fabWrap.className = 'fab-wrap';
    const fabBtn = document.createElement('button');
    fabBtn.type = 'button';
    fabBtn.className = 'fab-btn';
    fabBtn.innerHTML = '<span class="fab-dot"></span><span>用知序补前置 ↗</span>';
    fabBtn.addEventListener('click', () => {
      void launchZhixu();
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fab-close';
    closeBtn.setAttribute('aria-label', '暂时隐藏知序按钮');
    closeBtn.title = '本次阅读隐藏按钮（点浏览器工具栏知序图标仍可使用）';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      fabWrap.classList.add('hidden');
      fabWrap.dataset.dismissed = '1';
    });

    fabWrap.append(fabBtn, closeBtn);

    selTip = document.createElement('button');
    selTip.type = 'button';
    selTip.className = 'sel-tip';
    selTip.innerHTML = '<span class="fab-dot"></span><span>用知序拆解这段 ↗</span>';
    selTip.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    selTip.addEventListener('click', () => {
      const picked = currentSelection;
      hideSelectionTip();
      void launchZhixu(picked);
    });

    shadowRoot.append(style, fabWrap, selTip);
    requestAnimationFrame(() => {
      if (!document.getElementById(HOST_ID) && document.body) {
        document.body.appendChild(host);
        syncVisibility();
      }
    });
  }

  function syncVisibility() {
    if (!fabWrap) return;
    if (fabWrap.dataset.dismissed === '1') return;
    const show = isZhihuPostPage();
    fabWrap.classList.toggle('hidden', !show);
  }

  function hideSelectionTip() {
    if (selTip) selTip.classList.remove('visible');
    currentSelection = '';
  }

  function handleSelectionChange() {
    if (!selTip || !isZhihuPostPage()) {
      hideSelectionTip();
      return;
    }
    const sel = window.getSelection();
    const text = cleanText(sel ? String(sel) : '', 480);
    if (!sel || sel.isCollapsed || text.length < 8) {
      hideSelectionTip();
      return;
    }
    try {
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) {
        hideSelectionTip();
        return;
      }
      currentSelection = text;
      const x = Math.min(window.innerWidth - 96, Math.max(96, rect.left + rect.width / 2));
      const y = Math.max(46, rect.top - 10);
      selTip.style.left = `${x}px`;
      selTip.style.top = `${y}px`;
      selTip.classList.add('visible');
    } catch {
      hideSelectionTip();
    }
  }

  document.addEventListener('mouseup', () => {
    requestAnimationFrame(handleSelectionChange);
  });
  document.addEventListener('scroll', hideSelectionTip, { passive: true });
  window.addEventListener('popstate', () => {
    lastHref = location.href;
    syncVisibility();
  });

  // Detect Zhihu client-side SPA transitions cleanly without heavy DOM mutation work.
  const routeObserver = new MutationObserver(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      if (fabWrap) delete fabWrap.dataset.dismissed;
      hideSelectionTip();
      syncVisibility();
    }
  });
  if (document.body) {
    routeObserver.observe(document.body, { childList: true, subtree: false });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'GET_ZHIHU_POST') {
      sendResponse({
        ok: true,
        isPost: isZhihuPostPage(),
        post: extractZhihuPost(),
      });
      return false;
    }
    return false;
  });

  ensureShadowUi();
})();
