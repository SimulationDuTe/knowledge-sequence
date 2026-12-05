const DEFAULT_ORIGIN = 'https://knowledge-sequence.onrender.com';
const POST_PATH_RE = /^\/(?:question\/\d+(?:\/answer\/\d+)?|p\/\d+|zvideo\/\d+)/;

const postView = document.getElementById('post-view');
const emptyView = document.getElementById('empty-view');
const postTitleEl = document.getElementById('post-title');
const postExcerptEl = document.getElementById('post-excerpt');
const selectionBadge = document.getElementById('selection-badge');
const knownInput = document.getElementById('known-input');
const launchBtn = document.getElementById('launch-btn');
const openHomeBtn = document.getElementById('open-home-btn');
const openHomeLink = document.getElementById('open-home-link');
const originInput = document.getElementById('origin-input');
const saveOriginBtn = document.getElementById('save-origin-btn');
const saveStatus = document.getElementById('save-status');

let currentOrigin = DEFAULT_ORIGIN;
let currentPost = null;

function isZhihuPostUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl || '');
    const isZhihu = parsed.hostname === 'www.zhihu.com' || parsed.hostname === 'zhuanlan.zhihu.com';
    return isZhihu && POST_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

async function loadOrigin() {
  try {
    const stored = await chrome.storage.local.get('zhixuOrigin');
    const raw = typeof stored.zhixuOrigin === 'string' ? stored.zhixuOrigin.trim() : '';
    currentOrigin = raw && /^https?:\/\//i.test(raw) ? raw.replace(/\/+$/, '') : DEFAULT_ORIGIN;
  } catch {
    currentOrigin = DEFAULT_ORIGIN;
  }
  originInput.value = currentOrigin;
  openHomeLink.href = currentOrigin;
}

async function detectCurrentPost() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !isZhihuPostUrl(tab.url)) {
      postView.hidden = true;
      emptyView.hidden = false;
      return;
    }

    let extracted = null;
    try {
      const response = await chrome.tabs.sendMessage(tab.id, { type: 'GET_ZHIHU_POST' });
      if (response?.ok && response.post) extracted = response.post;
    } catch {
      // Fallback to tab title + url if content script hasn't injected yet on an older open tab.
      const fallbackTitle = (tab.title || '知乎原帖').replace(/\s*[-—|]\s*知乎\s*$/, '').trim();
      extracted = {
        url: tab.url,
        title: fallbackTitle || '知乎原帖',
        publisher: '知乎原帖',
        excerpt: '',
        hasSelection: false,
      };
    }

    currentPost = extracted;
    postTitleEl.textContent = extracted.title;
    postExcerptEl.textContent = extracted.excerpt || '点击下方按钮，带着这篇知乎原帖进入知序，拆解需要提前补齐的前置知识。';
    selectionBadge.hidden = !extracted.hasSelection;
    postView.hidden = false;
    emptyView.hidden = true;
  } catch {
    postView.hidden = true;
    emptyView.hidden = false;
  }
}

async function openZhixuForPost() {
  if (!currentPost) return;
  const params = new URLSearchParams();
  params.set('url', currentPost.url);
  params.set('title', currentPost.title);
  if (currentPost.excerpt) params.set('excerpt', currentPost.excerpt);
  if (currentPost.publisher) params.set('publisher', currentPost.publisher);
  const known = knownInput.value.trim();
  if (known) params.set('known', known);
  await chrome.tabs.create({ url: `${currentOrigin}/?${params.toString()}` });
  window.close();
}

launchBtn.addEventListener('click', () => {
  void openZhixuForPost();
});

openHomeBtn.addEventListener('click', async () => {
  await chrome.tabs.create({ url: currentOrigin });
  window.close();
});

saveOriginBtn.addEventListener('click', async () => {
  const raw = originInput.value.trim();
  if (!raw) {
    currentOrigin = DEFAULT_ORIGIN;
    await chrome.storage.local.remove('zhixuOrigin');
    originInput.value = currentOrigin;
    openHomeLink.href = currentOrigin;
    saveStatus.textContent = '已恢复默认线上地址';
    return;
  }
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('invalid');
    currentOrigin = parsed.origin;
    await chrome.storage.local.set({ zhixuOrigin: currentOrigin });
    originInput.value = currentOrigin;
    openHomeLink.href = currentOrigin;
    saveStatus.textContent = '已保存';
  } catch {
    saveStatus.textContent = '请输入合法的 http/https 地址';
  }
});

(async () => {
  await loadOrigin();
  await detectCurrentPost();
})();
