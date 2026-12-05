import {
  ArrowDownLeft, ArrowRight, Bookmark, BookOpen, Check, ChevronDown, Clock3, Compass, Copy, Download, ExternalLink,
  FileText, GitFork, Link2, ListChecks, Map as MapIcon, MessageSquare, MoreHorizontal, Plus, Puzzle, Search, SlidersHorizontal, Sparkles, X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { addExploration, confirmedKnown, dynamicStatuses, normalized, updateEdgeRelation, validateDynamicGraph, type Branch, type DynamicAttempt, type DynamicGraph,
  type DynamicNode, type Probe, type Review } from './dynamic.ts';
import { KnowledgeMap } from './Map.tsx';
import { relationLabels, statusLabels, type Dependency } from './knowledge.ts';
import { planRoute } from './planner.ts';

type Turn = { question: string; answer: string; branches: Branch[] };
type Sources = { query: string; fetchedAt: string; items: { title: string; publisher: string; url: string; date?: string; reason: string; summary: string }[] };
type SourcePost = { title: string; publisher: string; url?: string; date?: string; excerpt: string };
type Event = { action: string; at: string; detail: unknown };
type Session = {
  id: string; goal: string; known: string; graph: DynamicGraph; declared: string[];
  turns: Record<string, Turn[]>; attempts: Record<string, DynamicAttempt[]>;
  sources: Record<string, Sources>; events: Event[];
  sourcePost?: SourcePost;
  drafts?: Record<string, { probe: Probe; answer: string }>;
};
type RouteDelta = {
  beforeCost: readonly [number, number];
  afterCost: readonly [number, number];
  unlocked: string[];
};

const storage = 'knowledge-sequence.dynamic.v1';
const historyStorage = 'knowledge-sequence.dynamic.history.v1';
const maxHistory = 6;
const tabs = ['学明白', '小测验', '提问', '知乎资料'] as const;
type Panel = typeof tabs[number];

const hotSearchTags = ['手冲咖啡', '财务报表', 'Agent 工具调用', '睡眠科学'] as const;
const quickAskPrompts = [
  { label: '用生活例子讲讲', template: (title: string) => `我刚开始接触，能用生活中的大白话举个例子讲讲「${title}」吗？` },
  { label: '它和前一步有什么关系？', template: (title: string) => `「${title}」和前面学的概念是什么关系？为什么不能跳过它？` },
  { label: '新手最容易踩什么坑？', template: (title: string) => `初学者理解「${title}」时最容易误解哪里？怎么避开？` },
] as const;

const curatedPosts: (SourcePost & { tag: string; goal: string; known: string })[] = [
  {
    tag: '生活与风味',
    title: '为什么手冲咖啡有时偏酸、有时发苦？萃取率和粉水比到底怎么调？',
    publisher: '知乎精选问题',
    excerpt: '很多新手以为酸就是浅烘、苦就是深烘，其实研磨度、水温和粉水比共同决定了萃取率——先搞清萃取不足与过度萃取，喝一口就知道该调哪里。',
    goal: '读懂知乎关于手冲咖啡萃取的回答：搞清研磨度、水温和粉水比怎么影响酸苦风味，能根据喝到的味道调整冲煮',
    known: '平时喝美式和拿铁，知道咖啡豆有浅烘和深烘。',
  },
  {
    tag: '商业与理财',
    title: '看懂一家公司有没有真赚钱，资产负债表、利润表和现金流量表怎么对照看？',
    publisher: '知乎精选问题',
    excerpt: '利润表上写着盈利几千万，公司却突然资金链断裂——因为权责发生制下的账面利润，和真金白银的经营性现金流完全是两回事。',
    goal: '读懂知乎财报分析帖：分清资产负债表、利润表和现金流量表各自看什么，能对照判断公司有没有真赚钱',
    known: '知道收入、成本和利润的基本概念。',
  },
  {
    tag: 'AI 与效率',
    title: '大模型调用外部工具时，Agent Runtime 到底在后台做了哪几步？',
    publisher: '知乎精选专栏',
    excerpt: '模型本身并不会真的发天气请求，而是吐出带调用 ID 的结构化请求，由运行时去执行工具、按 ID 回填结果，再交回模型继续推理。',
    goal: '读懂知乎关于 Agent Runtime 的文章：讲清大模型如何提出工具请求、由程序执行并按调用 ID 回填结果，最后更新状态',
    known: '日常用过 AI 聊天工具，知道它们能联网搜索。',
  },
];

async function post<T>(action: string, body: unknown): Promise<T> {
  const reply = await fetch(`/api/dynamic/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => {
    throw new Error('暂时无法连接服务，请稍后再试。');
  });
  const data = await reply.json().catch(() => null);
  if (!reply.ok || data === null) throw new Error(data?.message || '服务暂不可用，请重试。');
  return data as T;
}
const problem = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试。';
const record = (action: string, detail: unknown): Event => ({ action, detail, at: new Date().toISOString() });
const route = (s: Session) => planRoute(s.graph.nodes, s.graph.edges, dynamicStatuses(s.declared, s.attempts), s.graph.goalId);
const snapshot = (s: Session) => {
  const plan = route(s);
  return { nodes: plan.ordered.map(id => ({ id, title: s.graph.nodes.find(node => node.id === id)!.title })),
    cost: plan.cost, nextId: plan.nextId, choices: plan.choices };
};

function restore(): Session | null {
  try {
    const input = localStorage.getItem(storage);
    if (!input) return null;
    const s = JSON.parse(input) as Session;
    validateDynamicGraph(s.graph, s.known, true);
    return s;
  } catch {
    return null;
  }
}

function restoreHistory(current: Session | null): Session[] {
  const valid: Session[] = [];
  try {
    const raw = localStorage.getItem(historyStorage);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          try {
            validateDynamicGraph(item.graph, item.known, true);
            valid.push(item as Session);
          } catch { /* skip stale entries */ }
        }
      }
    }
  } catch { /* ignore */ }
  if (current && !valid.some(item => item.id === current.id)) valid.unshift(current);
  return valid.slice(0, maxHistory);
}

function upsertHistory(list: Session[], item: Session): Session[] {
  return [item, ...list.filter(entry => entry.id !== item.id)].slice(0, maxHistory);
}

const zhihuUrlPattern = /(?:https?:\/\/)?(?:www\.|m\.|zhuanlan\.)?zhihu\.com\/(?:question\/\d+(?:\/answer\/\d+)?|p\/\d+|zvideo\/\d+)/i;

function isZhihuPostUrl(value: string): boolean {
  return zhihuUrlPattern.test(value.trim());
}

function buildBookmarklet(appOrigin: string): string {
  const safeOrigin = appOrigin.replace(/\/+$/, '');
  const code = `(function(){var h=location.hostname;if(!/(^|\\.)zhihu\\.com$/i.test(h)){alert('请在知乎问题、回答或专栏文章页点击此书签，即可一键带入知序拆解前置知识。');return;}var t=(document.querySelector('h1.QuestionHeader-title,h1.Post-Title')||{}).innerText||document.title||'';t=t.replace(/\\s*[-—|]\\s*知乎\\s*$/,'').trim();var sel=(window.getSelection?String(window.getSelection()):'').trim();var body=sel||((document.querySelector('.RichContent-inner,.Post-RichTextContainer,article')||{}).innerText||'');body=body.replace(/\\s+/g,' ').trim().slice(0,480);var pub=((document.querySelector('.AuthorInfo-name,.AuthorInfo-head')||{}).innerText||'知乎原帖').trim().slice(0,40);var u='${safeOrigin}/?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(t.slice(0,140))+'&excerpt='+encodeURIComponent(body)+'&publisher='+encodeURIComponent(pub);window.open(u,'_blank','noopener');})();`;
  return `javascript:${code}`;
}

function parseIncomingZhihuParams(): { url?: string; title?: string; excerpt?: string; publisher?: string; known?: string } | null {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'fixtures') return null;
    const rawUrl = (params.get('url') ?? '').trim();
    const title = (params.get('title') ?? '').trim().slice(0, 160);
    const excerpt = (params.get('excerpt') ?? '').trim().slice(0, 560);
    const publisher = (params.get('publisher') ?? '').trim().slice(0, 60);
    const known = (params.get('known') ?? '').trim().slice(0, 500);
    let safeUrl: string | undefined;
    if (rawUrl) {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' && (parsed.hostname === 'zhihu.com' || parsed.hostname.endsWith('.zhihu.com'))) {
        safeUrl = parsed.href;
      }
    }
    if (!safeUrl && !title && !excerpt) return null;
    return { url: safeUrl, title: title || undefined, excerpt: excerpt || undefined, publisher: publisher || undefined, known: known || undefined };
  } catch {
    return null;
  }
}

export function DynamicWorkspace({ openFixtures }: { openFixtures: () => void }) {
  const [session, setSession] = useState(restore);
  const [history, setHistory] = useState<Session[]>(() => restoreHistory(session));
  const [homeMode, setHomeMode] = useState<'posts' | 'paste' | 'connect'>('posts');
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [discoverError, setDiscoverError] = useState('');
  const [discoverHint, setDiscoverHint] = useState('');
  const [pendingSourceUrl, setPendingSourceUrl] = useState('');
  const [copiedBookmarklet, setCopiedBookmarklet] = useState(false);
  const [discovered, setDiscovered] = useState<{ query: string; items: SourcePost[] } | null>(null);
  const [goal, setGoal] = useState(session?.goal ?? '');
  const [known, setKnown] = useState(session?.known ?? '');
  const [editing, setEditing] = useState(false);
  const [showRouteIntro, setShowRouteIntro] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generatingTitle, setGeneratingTitle] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [submitError, setSubmitError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [focusId, setFocusId] = useState<string | null>(() => session ? route(session).nextId : null);
  const [mapSelectedId, setMapSelectedId] = useState<string | null>(null);
  const [selectedEdge, setEdge] = useState<Dependency | null>(null);
  const [edgeMessage, setEdgeMessage] = useState('');
  const [tab, setTab] = useState<Panel>('学明白');
  const [locator, setLocator] = useState<{ id: string; revision: number } | null>(null);
  const [costPulse, setCostPulse] = useState(false);
  const [delta, setDelta] = useState<RouteDelta | null>(null);
  const logDialog = useRef<HTMLDialogElement>(null);
  const moreMenu = useRef<HTMLDetailsElement>(null);
  const bookmarkletRef = useRef<HTMLAnchorElement>(null);
  const deepLinkHandled = useRef(false);
  const appOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://knowledge-sequence.onrender.com';
  const bookmarkletHref = buildBookmarklet(appOrigin);

  const base = session?.graph;
  const statuses = session ? dynamicStatuses(session.declared, session.attempts) : {};
  const plan = session && route(session);
  const baseline = base ? planRoute(base.nodes, base.edges, {}, base.goalId) : null;
  const prunedCount = baseline && plan ? Math.max(0, baseline.ordered.length - plan.ordered.length) : 0;
  const next = base?.nodes.find(item => item.id === plan?.nextId);
  const activeNode = base?.nodes.find(item => item.id === focusId) ?? next ?? base?.nodes[0];
  const mapPreviewNode = base?.nodes.find(item => item.id === mapSelectedId);
  const prevRouteRef = useRef<{ sessionId: string; cost: readonly [number, number]; ready: string[] } | null>(null);

  const totalMainSteps = baseline ? baseline.ordered.length + 1 : 1;
  const remainingSteps = plan ? plan.ordered.length + (statuses[base?.goalId ?? ''] === 'verified' ? 0 : 1) : 0;
  const completedSteps = Math.max(0, totalMainSteps - remainingSteps);
  const progressPct = Math.min(100, Math.round((completedSteps / Math.max(1, totalMainSteps)) * 100));
  const currentStepIndex = activeNode && plan
    ? (activeNode.id === base?.goalId ? totalMainSteps : Math.max(1, completedSteps + Math.max(0, plan.ordered.indexOf(activeNode.id)) + 1))
    : 1;

  useEffect(() => {
    if (!generating) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => setElapsedSec(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(timer);
  }, [generating]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (logDialog.current?.open) return;
      if (moreMenu.current?.open) {
        moreMenu.current.open = false;
        return;
      }
      if (mapOpen) {
        if (selectedEdge || mapSelectedId) {
          setEdge(null);
          setEdgeMessage('');
          setMapSelectedId(null);
        } else {
          setMapOpen(false);
        }
        return;
      }
      if (editing && session && !generating) {
        setEditing(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editing, mapOpen, session, generating, mapSelectedId, selectedEdge]);

  const routeKey = session && plan ? `${session.id}:${plan.cost[0]}-${plan.cost[1]}:${plan.ready.join(',')}` : null;
  useEffect(() => {
    if (!session || !plan || !base) {
      prevRouteRef.current = null;
      return;
    }
    const previous = prevRouteRef.current;
    prevRouteRef.current = { sessionId: session.id, cost: plan.cost, ready: [...plan.ready] };
    if (!previous || previous.sessionId !== session.id) {
      setDelta(null);
      return;
    }
    const costChanged = previous.cost[0] !== plan.cost[0] || previous.cost[1] !== plan.cost[1];
    const unlocked = plan.ready
      .filter(id => !previous.ready.includes(id))
      .map(id => base.nodes.find(item => item.id === id)?.title ?? id);
    if (!costChanged && !unlocked.length) return;
    if (costChanged) setCostPulse(true);
    setDelta({ beforeCost: previous.cost, afterCost: plan.cost, unlocked });
    const pulseTimer = window.setTimeout(() => setCostPulse(false), 700);
    const bannerTimer = window.setTimeout(() => setDelta(null), 5400);
    return () => {
      window.clearTimeout(pulseTimer);
      window.clearTimeout(bannerTimer);
    };
  }, [routeKey]);

  useEffect(() => {
    if (!session) return;
    setHistory(prev => {
      const nextList = upsertHistory(prev, session);
      try { localStorage.setItem(historyStorage, JSON.stringify(nextList)); } catch { /* ignore */ }
      return nextList;
    });
    try {
      localStorage.setItem(storage, JSON.stringify(session));
    } catch {
      setSaveMessage('浏览器暂无法自动保存，可从右上角「更多」导出记录。');
    }
  }, [session]);

  useEffect(() => {
    if (bookmarkletRef.current) {
      bookmarkletRef.current.setAttribute('href', bookmarkletHref);
    }
  }, [bookmarkletHref, homeMode, session]);

  useEffect(() => {
    if (deepLinkHandled.current) return;
    const incoming = parseIncomingZhihuParams();
    if (!incoming) return;
    deepLinkHandled.current = true;
    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch { /* ignore */ }
    setSession(null);
    setShowRouteIntro(false);
    setMapOpen(false);
    setEditing(false);
    if (incoming.title || incoming.excerpt) {
      const title = incoming.title || (incoming.excerpt ? `${incoming.excerpt.slice(0, 34)}…` : '知乎原帖');
      const excerpt = incoming.excerpt || `来自知乎原帖《${title}》`;
      const derivedGoal = incoming.excerpt
        ? `读懂这篇知乎内容：《${title}》。摘录：${incoming.excerpt.slice(0, 320)}`
        : `读懂这篇知乎内容：《${title}》`;
      void startExtend(derivedGoal, incoming.known ?? '', {
        title,
        publisher: incoming.publisher || '知乎原帖直入',
        url: incoming.url,
        excerpt,
      });
    } else if (incoming.url) {
      setDiscoverQuery(incoming.url);
      void resolveAndExtendZhihuUrl(incoming.url);
    }
  }, []);

  async function resolveAndExtendZhihuUrl(rawUrl: string) {
    if (discovering || generating) return;
    setDiscovering(true);
    setDiscoverError('');
    setDiscoverHint('');
    try {
      const response = await fetch(`/api/zhihu/resolve?url=${encodeURIComponent(rawUrl.trim())}`);
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) throw new Error(data?.message || '解析知乎链接失败，请重试。');
      if (data.resolved && data.item) {
        const postItem: SourcePost = {
          title: data.item.title,
          publisher: data.item.publisher || '知乎原帖',
          url: data.item.url,
          date: data.item.date,
          excerpt: data.item.summary || `来自知乎原帖《${data.item.title}》`,
        };
        setPendingSourceUrl('');
        extendFromPost(postItem);
      } else {
        setPendingSourceUrl(data.url || rawUrl.trim());
        setDiscoverHint(data.message || '知乎限制了服务端直接读取正文，请贴一段原文，或用浏览器插件在知乎页一键直入。');
        setHomeMode('paste');
      }
    } catch (error) {
      setDiscoverError(problem(error));
    } finally {
      setDiscovering(false);
    }
  }

  async function runDiscover(keyword: string) {
    const q = keyword.trim();
    if (!q || discovering) return;
    if (isZhihuPostUrl(q)) {
      await resolveAndExtendZhihuUrl(q);
      return;
    }
    setDiscoverQuery(q);
    setDiscovering(true);
    setDiscoverError('');
    setDiscoverHint('');
    try {
      const response = await fetch(`/api/zhihu/discover?q=${encodeURIComponent(q)}`);
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) throw new Error(data?.message || '知乎搜索暂时不可用，请重试。');
      const items: SourcePost[] = (data.items ?? []).map((item: { title: string; publisher: string; url: string; date?: string; summary?: string }) => ({
        title: item.title,
        publisher: item.publisher,
        url: item.url,
        date: item.date,
        excerpt: item.summary || '点击下方按钮，从这篇知乎内容延伸出需要提前弄懂的知识顺序。',
      }));
      setDiscovered({ query: q, items });
      setHomeMode('posts');
    } catch (error) {
      setDiscoverError(problem(error));
    } finally {
      setDiscovering(false);
    }
  }

  function searchZhihuPosts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runDiscover(discoverQuery);
  }

  async function startExtend(originalGoal: string, originalKnown: string, sourcePost?: SourcePost) {
    if (generating || !originalGoal.trim()) return;
    setGenerating(true);
    setGeneratingTitle(sourcePost?.title || originalGoal.slice(0, 40));
    setSubmitError('');
    try {
      const trimmedGoal = originalGoal.trim().slice(0, 750);
      const trimmedKnown = originalKnown.trim().slice(0, 1000);
      const graph = await post<DynamicGraph>('map', { goal: trimmedGoal, known: trimmedKnown });
      validateDynamicGraph(graph, trimmedKnown);
      const fresh: Session = {
        id: crypto.randomUUID(),
        goal: trimmedGoal,
        known: trimmedKnown,
        graph,
        declared: confirmedKnown(graph, trimmedKnown),
        turns: {},
        attempts: {},
        sources: {},
        events: [],
        sourcePost,
      };
      fresh.events.push(record('从知乎内容延伸学习', {
        originalGoal: trimmedGoal, originalKnown: trimmedKnown, sourcePost,
        candidates: graph.knownMatches, declared: fresh.declared,
        withoutKnown: snapshot({ ...fresh, declared: [] }), withKnown: snapshot(fresh),
      }));
      setSession(fresh);
      setGoal(trimmedGoal);
      setKnown(trimmedKnown);
      setEditing(false);
      setShowRouteIntro(true);
      setMapOpen(false);
      setEdge(null);
      setEdgeMessage('');
      setMapSelectedId(null);
      setDelta(null);
      setFocusId(route(fresh).nextId);
      setTab('学明白');
      setLocator(null);
    } catch (error) {
      setSubmitError(problem(error));
    } finally {
      setGenerating(false);
      setGeneratingTitle('');
    }
  }

  function extendFromPost(item: SourcePost & { goal?: string; known?: string }) {
    const derivedGoal = item.goal || `读懂这篇知乎内容：《${item.title}》。摘录：${item.excerpt.slice(0, 260)}`;
    const derivedKnown = item.known ?? known;
    void startExtend(derivedGoal, derivedKnown, {
      title: item.title,
      publisher: item.publisher,
      url: item.url,
      date: item.date,
      excerpt: item.excerpt,
    });
  }

  function submitPasteForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = goal.trim();
    if (!trimmed) return;
    if (isZhihuPostUrl(trimmed) && !trimmed.includes('\n') && trimmed.length < 300) {
      void resolveAndExtendZhihuUrl(trimmed);
      return;
    }
    const excerptPost: SourcePost = {
      title: trimmed.length > 36 ? `${trimmed.slice(0, 36)}…` : trimmed,
      publisher: pendingSourceUrl ? '知乎原帖摘录' : '粘贴的知乎段落',
      url: pendingSourceUrl || undefined,
      excerpt: trimmed,
    };
    setPendingSourceUrl('');
    setDiscoverHint('');
    void startExtend(trimmed, known, excerptPost);
  }

  async function copyBookmarkletCode() {
    try {
      await navigator.clipboard.writeText(bookmarkletHref);
      setCopiedBookmarklet(true);
      window.setTimeout(() => setCopiedBookmarklet(false), 2400);
    } catch {
      setDiscoverHint('未能自动复制，可直接将绿色按钮拖到浏览器书签栏。');
    }
  }

  function returnToShelf() {
    if (moreMenu.current) moreMenu.current.open = false;
    setSession(null);
    setShowRouteIntro(false);
    setMapOpen(false);
    setEditing(false);
    setSubmitError('');
  }

  function openNodeInReader(id: string, panel: Panel = '学明白') {
    setShowRouteIntro(false);
    setFocusId(id);
    setTab(panel);
    setMapOpen(false);
    setMapSelectedId(null);
    setEdge(null);
    setEdgeMessage('');
  }

  function openMapModal(highlightId?: string) {
    const target = highlightId ?? activeNode?.id ?? plan?.nextId ?? null;
    setMapOpen(true);
    setEdge(null);
    setEdgeMessage('');
    setMapSelectedId(highlightId ?? null);
    if (target) setLocator(previous => ({ id: target, revision: (previous?.revision ?? 0) + 1 }));
  }

  function switchSession(target: Session) {
    if (moreMenu.current) moreMenu.current.open = false;
    setSession(target);
    setGoal(target.goal);
    setKnown(target.known);
    setEditing(false);
    setShowRouteIntro(false);
    setMapOpen(false);
    setEdge(null);
    setEdgeMessage('');
    setMapSelectedId(null);
    setDelta(null);
    setFocusId(route(target).nextId);
    setTab('学明白');
    setLocator(null);
  }

  function update(change: (previous: Session) => Session) {
    const id = session?.id;
    setSession(current => current && current.id === id ? change(current) : current);
  }

  function toggleKnown(id: string, advanceIfCurrent = false) {
    if (!session) return;
    const willDeclare = !session.declared.includes(id);
    const nextDeclared = willDeclare ? [...session.declared, id] : session.declared.filter(value => value !== id);
    const nextPlan = planRoute(session.graph.nodes, session.graph.edges, dynamicStatuses(nextDeclared, session.attempts), session.graph.goalId);
    update(previous => {
      const declared = previous.declared.includes(id) ? previous.declared.filter(value => value !== id) : [...previous.declared, id];
      const changed = { ...previous, declared };
      return { ...changed, events: [...previous.events, record('调整已掌握内容', { id, before: snapshot(previous), after: snapshot(changed) })] };
    });
    if (advanceIfCurrent && willDeclare && id === activeNode?.id && nextPlan.nextId !== id) {
      setFocusId(nextPlan.nextId);
      setTab('学明白');
    }
  }

  function changeEdgeRelation(edge: Dependency, nextRelation: 'required' | 'suggested') {
    if (!session) return;
    setEdgeMessage('');
    try {
      const nextGraph = updateEdgeRelation(session.graph, edge.source, edge.target, nextRelation, session.known);
      const updated = nextGraph.edges.find(item => item.source === edge.source && item.target === edge.target) ?? null;
      update(previous => {
        const graph = updateEdgeRelation(previous.graph, edge.source, edge.target, nextRelation, previous.known);
        const changed = { ...previous, graph };
        return { ...changed, events: [...previous.events, record('调整先后顺序', {
          source: edge.source, target: edge.target, from: edge.relation, to: nextRelation,
          before: snapshot(previous), after: snapshot(changed),
        })] };
      });
      setEdge(updated);
      setEdgeMessage(`已改为「${relationLabels[nextRelation]}」，学习顺序已重新计算。`);
    } catch (error) {
      setEdgeMessage(problem(error));
    }
  }

  function download() {
    if (!session) return;
    const blob = new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `知序学习记录-${session.id.slice(0, 8)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const goalVerified = base ? statuses[base.goalId] === 'verified' : false;
  const exploreNodes = base ? base.nodes.filter(item => item.kind === 'explore') : [];
  const skippedOrDoneNodes = base ? base.nodes.filter(item => item.kind !== 'goal' && item.kind !== 'explore' && (statuses[item.id] === 'verified' || statuses[item.id] === 'declared')) : [];

  return <div className="app">
    <header className="topbar">
      <button type="button" className="brand brand-btn" onClick={() => { if (session && !generating) returnToShelf(); }}
        title={session ? '返回知乎选帖首页' : '知序'}>
        <span className="brand-mark" aria-hidden="true"><GitFork size={15} strokeWidth={2.2} /></span>
        <strong className="brand-name">知序</strong>
        {!session && <span className="brand-tagline">知乎阅读延伸</span>}
      </button>

      {session && base ? (
        <>
          <span className="topbar-divider" aria-hidden="true" />
          <div className="topbar-goal">
            <h1 title={base.title}>{base.title}</h1>
          </div>
          <div className="topbar-actions">
            <button type="button" className="map-trigger-btn" onClick={() => openMapModal()}>
              <MapIcon size={14} /> <span>知识地图</span>
            </button>
            <details className="topbar-popover known-popover">
              <summary><SlidersHorizontal size={13} /> <span>我已会的{session.declared.length > 0 ? ` · ${session.declared.length}` : ''}</span></summary>
              <div className="popover-panel known-panel">
                <h3>勾选你已经会的内容</h3>
                <p>勾上后会自动跳过，帮你省下学习时间。</p>
                <div className="known-options">{base.nodes.filter(item => item.kind !== 'goal' && item.kind !== 'explore').map(item => {
                  const candidate = base.knownMatches.find(match => match.nodeId === item.id);
                  const declared = session.declared.includes(item.id);
                  return <label key={item.id}><input type="checkbox" checked={declared} onChange={() => toggleKnown(item.id)} />
                    <span>{item.title}{candidate && !declared && <small>推测已了解</small>}</span></label>;
                })}</div>
              </div>
            </details>
            <details className="topbar-popover more-popover" ref={moreMenu}>
              <summary aria-label="更多操作"><MoreHorizontal size={15} /></summary>
              <div className="popover-panel more-panel">
                <section className="more-section">
                  <h3>读懂这篇的标准</h3>
                  <p>{base.criterion}</p>
                </section>
                {history.length > 1 && (
                  <section className="more-section">
                    <h3>最近延伸过的帖子</h3>
                    <ul className="history-list">{history.map(item => {
                      const p = route(item);
                      const active = item.id === session.id;
                      return <li key={item.id}>
                        <button type="button" className={active ? 'active-history' : ''} onClick={() => switchSession(item)}>
                          <strong>{item.graph.title}</strong>
                          <small>约剩 {p.cost.join('–')} 分钟</small>
                        </button>
                      </li>;
                    })}</ul>
                  </section>
                )}
                <div className="more-actions">
                  <button type="button" onClick={returnToShelf}>
                    <Search size={14} /> 换一篇知乎帖子
                  </button>
                  <button type="button" onClick={() => { if (moreMenu.current) moreMenu.current.open = false; setEditing(true); }}>
                    <Plus size={14} /> 贴一段知乎内容延伸
                  </button>
                  <button type="button" onClick={() => { if (moreMenu.current) moreMenu.current.open = false; logDialog.current?.showModal(); }}>
                    <ListChecks size={14} /> 学习记录与变化
                  </button>
                  <button type="button" onClick={() => { if (moreMenu.current) moreMenu.current.open = false; download(); }}>
                    <Download size={14} /> 导出学习记录
                  </button>
                  <button type="button" onClick={() => { returnToShelf(); setHomeMode('connect'); }}>
                    <Puzzle size={14} /> 知乎原帖直入插件 / 书签
                  </button>
                  <button type="button" onClick={() => { if (moreMenu.current) moreMenu.current.open = false; openFixtures(); }}>
                    <Compass size={14} /> 打开内置示例
                  </button>
                </div>
              </div>
            </details>
          </div>
        </>
      ) : (
        <div className="topbar-actions">
          <button type="button" className="ghost-btn" onClick={() => setHomeMode('connect')}>
            <Puzzle size={13} /> <span>知乎直入插件</span>
          </button>
          {history.length > 0 && (
            <button type="button" className="ghost-btn" onClick={() => switchSession(history[0])}>继续上次学习</button>
          )}
          <button type="button" className="ghost-btn" onClick={openFixtures}>体验示例</button>
        </div>
      )}
    </header>

    {!session ? (
      <main className="shelf-stage">
        <div className="shelf-column">
          <div className="shelf-heading">
            <h1>在知乎刷到看不懂的好帖子？从这里直接延伸</h1>
            <p>贴知乎链接、用伴读插件从原帖直入，或搜一篇回答，知序帮你把前置知识排成清晰几步。</p>
          </div>

          {/* Zhihu Post Link & Search Bar + Mode Switcher */}
          <div className="shelf-controls">
            <form onSubmit={searchZhihuPosts} className="zhihu-search-bar" role="search" aria-label="粘贴知乎链接或搜索知乎帖子">
              {isZhihuPostUrl(discoverQuery)
                ? <Link2 size={16} className="search-bar-icon is-link" aria-hidden="true" />
                : <Search size={16} className="search-bar-icon" aria-hidden="true" />}
              <input
                id="zhihu-discover-input"
                type="text"
                maxLength={400}
                value={discoverQuery}
                onChange={event => { setDiscoverQuery(event.target.value); setDiscoverError(''); }}
                placeholder="粘贴知乎帖子链接（zhihu.com/...），或搜关键词如「手冲咖啡」…"
              />
              {discoverQuery && (
                <button type="button" className="icon-button" aria-label="清空输入" onClick={() => { setDiscoverQuery(''); setDiscovered(null); setDiscoverError(''); setDiscoverHint(''); }}>
                  <X size={14} />
                </button>
              )}
              <button type="submit" className="primary search-bar-btn" disabled={discovering || generating || !discoverQuery.trim()}>
                {discovering ? (isZhihuPostUrl(discoverQuery) ? '解析中…' : '搜索中…') : (isZhihuPostUrl(discoverQuery) ? '直拆这篇' : '搜知乎')}
              </button>
            </form>

            <div className="shelf-mode-row">
              <div className="shelf-tabs" role="tablist" aria-label="选择延伸方式">
                <button type="button" role="tab" aria-selected={homeMode === 'posts'} onClick={() => setHomeMode('posts')}>
                  <BookOpen size={13} /> {discovered ? `知乎搜索结果（${discovered.items.length}）` : '精选知乎帖子'}
                </button>
                <button type="button" role="tab" aria-selected={homeMode === 'paste'} onClick={() => setHomeMode('paste')}>
                  <FileText size={13} /> 贴一段知乎内容
                </button>
                <button type="button" role="tab" aria-selected={homeMode === 'connect'} onClick={() => setHomeMode('connect')}>
                  <Puzzle size={13} /> 从知乎页直入
                </button>
              </div>
              {discovered && homeMode === 'posts' ? (
                <button type="button" className="text-button" onClick={() => { setDiscovered(null); setDiscoverQuery(''); }}>
                  返回精选帖子
                </button>
              ) : homeMode === 'posts' ? (
                <div className="hot-search-row" aria-label="热门知乎关键词">
                  <span>试试搜：</span>
                  {hotSearchTags.map(tag => (
                    <button key={tag} type="button" className="hot-tag-btn" disabled={discovering} onClick={() => void runDiscover(tag)}>
                      {tag}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {generating && (
            <div className="generating-card" role="status" aria-live="polite">
              <div className="generating-head">
                <Sparkles size={15} className="generating-icon" />
                <strong>正在为你梳理《{generatingTitle}》</strong>
                <span className="generating-timer">{elapsedSec}s</span>
              </div>
              <ol className="generating-stages">
                <li className={elapsedSec >= 3 ? 'done' : 'active'}>
                  <span className="stage-dot">{elapsedSec >= 3 ? <Check size={11} /> : '1'}</span>
                  阅读知乎内容，提炼核心概念
                </li>
                <li className={elapsedSec >= 9 ? 'done' : elapsedSec >= 3 ? 'active' : ''}>
                  <span className="stage-dot">{elapsedSec >= 9 ? <Check size={11} /> : '2'}</span>
                  反推读懂它所需的前置知识顺序
                </li>
                <li className={elapsedSec >= 9 ? 'active' : ''}>
                  <span className="stage-dot">3</span>
                  估算每一步时间，准备首步讲解与小测
                </li>
              </ol>
            </div>
          )}

          {(submitError || discoverError) && (
            <p className="form-error shelf-error" role="status">{submitError || discoverError}</p>
          )}

          {homeMode === 'posts' ? (
            <section className="post-feed" aria-label={discovered ? '知乎搜索结果' : '精选知乎帖子'}>
              {discovered ? (
                discovered.items.length > 0 ? (
                  discovered.items.map(item => (
                    <article className="zhihu-post-card" key={item.url || item.title}>
                      <div className="post-card-meta">
                        <span>{item.publisher}{item.date ? ` · ${item.date}` : ''}</span>
                        {item.url && (
                          <a href={item.url} target="_blank" rel="noreferrer noopener" className="post-origin-link">
                            知乎原文 <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                      <h2>{item.title}</h2>
                      <p className="post-excerpt">{item.excerpt}</p>
                      <div className="post-card-foot">
                        <button type="button" className="primary post-extend-btn" disabled={generating} onClick={() => extendFromPost(item)}>
                          从这篇延伸学习 <ArrowRight size={14} />
                        </button>
                      </div>
                    </article>
                  ))
                ) : (
                  <div className="empty-feed">
                    <p>没有在知乎搜到「{discovered.query}」相关帖子，可以换个关键词，或直接贴上你正在看的段落。</p>
                    <button type="button" className="secondary" onClick={() => { setGoal(discovered.query); setHomeMode('paste'); }}>
                      改为粘贴段落延伸
                    </button>
                  </div>
                )
              ) : (
                curatedPosts.map(item => (
                  <article className="zhihu-post-card" key={item.title}>
                    <div className="post-card-meta">
                      <span className="post-tag">{item.tag}</span>
                      <span>{item.publisher}</span>
                    </div>
                    <h2>{item.title}</h2>
                    <p className="post-excerpt">{item.excerpt}</p>
                    <div className="post-card-foot">
                      <button type="button" className="secondary post-extend-btn" disabled={generating} onClick={() => extendFromPost(item)}>
                        从这篇延伸学习 <ArrowRight size={14} />
                      </button>
                    </div>
                  </article>
                ))
              )}
            </section>
          ) : homeMode === 'paste' ? (
            <form onSubmit={submitPasteForm} className="paste-sheet">
              {discoverHint && (
                <div className="paste-hint-banner" role="status">
                  <Link2 size={14} />
                  <div>
                    <strong>已记录知乎原文链接</strong>
                    <p>{discoverHint}</p>
                  </div>
                  <button type="button" className="text-button" onClick={() => setHomeMode('connect')}>改用插件直入 →</button>
                </div>
              )}
              {pendingSourceUrl && (
                <div className="pending-url-chip">
                  <Link2 size={12} />
                  <span>关联原帖：{pendingSourceUrl}</span>
                  <button type="button" className="icon-button" aria-label="清除关联链接" onClick={() => { setPendingSourceUrl(''); setDiscoverHint(''); }}>
                    <X size={12} />
                  </button>
                </div>
              )}
              <label htmlFor="open-goal">贴上你在知乎看到的问题、回答，或看不懂的段落</label>
              <textarea id="open-goal" rows={4} required maxLength={750} value={goal} onChange={event => setGoal(event.target.value)}
                placeholder="把知乎回答里让你卡住的那段话，或整篇帖子标题贴在这里…" />
              <label htmlFor="open-known">你已经熟悉的部分<span className="label-optional">选填，用来帮你跳过已会内容</span></label>
              <input id="open-known" type="text" maxLength={1000} value={known} onChange={event => setKnown(event.target.value)}
                placeholder="比如：了解一点基础概念，但中间的推导没看懂" />
              <div className="paste-actions">
                <button type="submit" className="primary focus-cta" disabled={generating || !goal.trim()}>
                  {generating ? `正在拆解前置知识 · ${elapsedSec}s` : '拆出前置学习顺序'} <ArrowRight size={15} />
                </button>
              </div>
            </form>
          ) : (
            <section className="connect-grid" aria-label="从知乎帖子页直接进入知序">
              <article className="connect-card">
                <div className="connect-card-head">
                  <span className="connect-badge">推荐 · 原生伴读</span>
                  <h3>Chrome / Edge 知乎伴读插件</h3>
                </div>
                <p>安装后，打开任何知乎问题、回答或专栏文章页，右下角会自动出现「<b>用知序补前置 ↗</b>」按钮；划选看不懂的段落还会浮现「<b>拆解这段</b>」，一键带着原文直入知序。</p>
                <ol className="connect-steps">
                  <li>点击下方下载并解压插件包 <code>zhixu-extension.zip</code></li>
                  <li>打开浏览器扩展页（<code>chrome://extensions</code> 或 <code>edge://extensions</code>），开启右上角「开发者模式」</li>
                  <li>点「加载已解压的扩展程序」，选中解压后的目录即可在知乎生效</li>
                </ol>
                <div className="connect-actions">
                  <a href="/zhixu-extension.zip" download="zhixu-extension.zip" className="connect-download-btn">
                    <Download size={14} /> 下载 Chrome / Edge 插件 (.zip)
                  </a>
                </div>
              </article>

              <article className="connect-card">
                <div className="connect-card-head">
                  <span className="connect-badge subtle">零安装 · 3 秒可用</span>
                  <h3>知乎一键直入书签（Bookmarklet）</h3>
                </div>
                <p>不想装插件？把下面这个绿色按钮<b>直接拖到浏览器书签栏</b>。以后刷知乎遇到看不懂的回答（可先划选卡住的段落），点一下书签栏里的它，立刻带着原文标题与段落跳进知序自动拆解。</p>
                <div className="bookmarklet-box">
                  <a
                    ref={bookmarkletRef}
                    href="#bookmarklet"
                    draggable
                    className="bookmarklet-pill"
                    onClick={event => {
                      event.preventDefault();
                      setDiscoverHint('请把「用知序拆解这篇」按钮直接拖到浏览器顶部书签栏，或在右侧复制代码新建书签。');
                    }}
                    title="按住拖动到浏览器书签栏"
                  >
                    <Bookmark size={14} /> 用知序拆解这篇
                  </a>
                  <button type="button" className="secondary" onClick={() => void copyBookmarkletCode()}>
                    {copiedBookmarklet ? <><Check size={13} /> 已复制书签代码</> : <><Copy size={13} /> 复制书签代码</>}
                  </button>
                </div>
                {discoverHint && <p className="connect-tip" role="status">{discoverHint}</p>}
              </article>
            </section>
          )}

          <p className="home-footnote">
            想先零等待体验完整流程？<button type="button" className="text-button" onClick={openFixtures}>直接打开内置示例 →</button>
          </p>
        </div>
      </main>
    ) : (
      <main className="reader-stage">
        {editing && (
          <div className="modal-backdrop" onClick={event => { if (event.target === event.currentTarget && !generating) setEditing(false); }}>
            <form onSubmit={submitPasteForm} className="setup-form rebuild-sheet">
              <div className="rebuild-head">
                <h2>从新的知乎内容延伸</h2>
                <button type="button" className="icon-button" disabled={generating} aria-label="关闭" onClick={() => setEditing(false)}><X size={16} /></button>
              </div>
              <label htmlFor="open-goal">贴上知乎帖子标题或看不懂的段落</label>
              <textarea id="open-goal" rows={3} required maxLength={750} value={goal} onChange={event => setGoal(event.target.value)}
                placeholder="输入新的知乎帖子标题或片段" />
              <label htmlFor="open-known">我已经熟悉的部分<span className="label-optional">选填</span></label>
              <textarea id="open-known" rows={2} maxLength={1000} value={known} onChange={event => setKnown(event.target.value)}
                placeholder="写上你已经熟悉的部分，帮你自动跳过" />
              <div className="dialog-actions">
                <button type="button" className="secondary" disabled={generating} onClick={() => setEditing(false)}>取消</button>
                <button type="submit" className="primary" disabled={generating || !goal.trim()}>
                  {generating ? `拆解中 · ${elapsedSec}s` : '开始延伸学习'} <ArrowRight size={15} />
                </button>
              </div>
              <p className={submitError ? 'form-error' : `generation-message ${generating ? 'is-generating' : ''}`} role="status">
                {submitError || (generating ? '正在拆解前置知识并规划学习顺序…' : '')}
              </p>
            </form>
          </div>
        )}

        {base && plan && next && activeNode && (
          <div className="reader-column">
            {session.sourcePost && (
              <div className="source-post-anchor" title={session.sourcePost.title}>
                <BookOpen size={13} className="anchor-icon" />
                <span className="anchor-text">延伸自：<b>《{session.sourcePost.title}》</b></span>
                {session.sourcePost.url && (
                  <a href={session.sourcePost.url} target="_blank" rel="noreferrer noopener">
                    原文 <ExternalLink size={11} />
                  </a>
                )}
              </div>
            )}

            <div className="reader-progress" aria-label="学习进度">
              <div className="progress-meta">
                <span className="progress-label">
                  {goalVerified ? '已经可以读懂这篇帖子了'
                    : activeNode.kind === 'explore' ? '延伸阅读'
                    : `第 ${Math.min(currentStepIndex, totalMainSteps)} / ${totalMainSteps} 步`}
                  {prunedCount > 0 && <em className="pruned-note">· 已跳过 {prunedCount} 步</em>}
                </span>
                <span className={`route-time ${costPulse ? 'is-updated' : ''}`}>
                  <Clock3 size={12} /> {plan.ordered.length ? `约剩 ${plan.cost.join('–')} 分钟` : '准备最终检验'}
                </span>
              </div>
              <div className="progress-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
                <div className="progress-fill" style={{ width: `${Math.max(8, progressPct)}%` }} />
              </div>
            </div>

            {delta && (
              <div className="route-delta-toast" role="status">
                <Sparkles size={13} />
                <span>
                  进度已更新 · 预计 <b>{delta.beforeCost.join('–')} → {delta.afterCost.join('–')} 分钟</b>
                  {delta.unlocked.length > 0 && <> · 解锁了「<b>{delta.unlocked.join('、')}</b>」</>}
                </span>
                <button type="button" className="icon-button" aria-label="关闭提示" onClick={() => setDelta(null)}><X size={12} /></button>
              </div>
            )}

            {plan.choices.map(choice => (
              <p className="choice-hint" key={`${choice.target}:${choice.group}`}>
                <Compass size={13} />
                <span>{choice.group}任选一种即可，推荐先学「<b>{base.nodes.find(item => item.id === choice.source)?.title}</b>」</span>
              </p>
            ))}

            {showRouteIntro ? (
              <article className="focus-card intro-route-card" aria-labelledby="intro-route-title">
                <div className="intro-route-head">
                  <span className="detail-status verified"><Sparkles size={12} /> 路线已整理好</span>
                  <h2 id="intro-route-title">读懂这篇前，只需要补这 {plan.ordered.length} 步</h2>
                  <p>如果下面有你本来就懂的内容，顺手勾一下——知序会立刻跳过并帮你省下时间。</p>
                </div>
                <div className="intro-checklist">
                  {base.nodes.filter(item => item.kind !== 'goal' && item.kind !== 'explore').map(item => {
                    const declared = session.declared.includes(item.id);
                    const inPlan = plan.ordered.includes(item.id);
                    return <label key={item.id} className={`intro-check-item ${declared ? 'is-known' : ''}`}>
                      <input type="checkbox" checked={declared} onChange={() => toggleKnown(item.id)} />
                      <span className="intro-check-copy">
                        <strong>{item.title}</strong>
                        <small>{declared ? '已跳过（我本来就会）' : inPlan ? `建议学习 · 约 ${item.cost.join('–')} 分钟` : `选修了解 · 约 ${item.cost.join('–')} 分钟`}</small>
                      </span>
                    </label>;
                  })}
                </div>
                <div className="intro-route-foot">
                  <button type="button" className="primary focus-cta" onClick={() => openNodeInReader(next.id, '学明白')}>
                    {plan.ordered.length > 0 ? `开始第 1 步：${next.title}` : '直接检验是否读懂'} <ArrowRight size={15} />
                  </button>
                  <button type="button" className="text-button" onClick={() => openMapModal()}>
                    <MapIcon size={13} /> 先看一眼知识地图
                  </button>
                </div>
              </article>
            ) : goalVerified ? (
              <article className="focus-card complete-card" aria-labelledby="complete-title">
                <span className="detail-status verified"><Check size={12} /> 全部前置已通关</span>
                <h2 id="complete-title">太棒了，你已经可以轻松读懂这篇内容啦！</h2>
                <p>
                  本次共完成 <b>{totalMainSteps}</b> 步学习路线
                  {prunedCount > 0 && <>（已跳过 <b>{prunedCount}</b> 步熟悉内容）</>}，
                  所有关键概念都已经通过你的实际作答确认掌握。
                </p>
                <div className="focus-actions">
                  {session.sourcePost?.url && (
                    <a className="primary focus-cta" href={session.sourcePost.url} target="_blank" rel="noreferrer noopener">
                      回去重读知乎原文 <ExternalLink size={14} />
                    </a>
                  )}
                  <button type="button" className={session.sourcePost?.url ? 'secondary focus-secondary' : 'primary focus-cta'} onClick={returnToShelf}>
                    换一篇知乎帖子继续学 <ArrowRight size={14} />
                  </button>
                  <button type="button" className="text-button" onClick={() => openMapModal()}>
                    <MapIcon size={13} /> 看看点亮的知识地图
                  </button>
                </div>
              </article>
            ) : (
              <FocusCard
                key={`${session.id}:${activeNode.id}`}
                node={activeNode}
                session={session}
                panel={tab}
                activeNext={next.id}
                nextTitle={next.title}
                isNextStep={activeNode.id === next.id}
                goalBlocked={activeNode.kind === 'goal' && plan.remaining.size > 0}
                onToggleKnown={() => toggleKnown(activeNode.id, true)}
                onPanel={setTab}
                openNode={openNodeInReader}
                openMap={openMapModal}
                update={update}
              />
            )}

            <div className="reader-footer-bar">
              <details className="step-drawer-inline">
                <summary>
                  <span>查看全部步骤（还剩 {plan.ordered.length} 步）</span>
                  <ChevronDown size={14} />
                </summary>
                <div className="step-drawer-body">
                  <ol className="clean-step-list">
                    {[...plan.ordered, base.goalId].map((id, idx) => {
                      const item = base.nodes.find(n => n.id === id)!;
                      const st = statuses[id] ?? 'unknown';
                      const isCurrent = id === activeNode.id;
                      const isNext = id === plan.nextId;
                      return <li key={id}>
                        <button type="button" className={`clean-step-item ${isCurrent ? 'is-current' : ''}`}
                          onClick={() => openNodeInReader(id)}>
                          <span className={`step-badge ${st === 'verified' ? 'done' : st === 'gap' ? 'gap' : isNext ? 'next' : ''}`}>
                            {st === 'verified' ? <Check size={11} /> : idx + 1}
                          </span>
                          <span className="step-title">{item.title}</span>
                          <small className="step-meta">
                            {st === 'gap' ? '需补习' : isNext ? '当前推荐' : item.kind === 'goal' ? '最终目标' : `${item.cost.join('–')} 分钟`}
                          </small>
                        </button>
                      </li>;
                    })}
                  </ol>
                  {skippedOrDoneNodes.length > 0 && (
                    <div className="step-sub-group">
                      <p>已跳过 / 已学会（{skippedOrDoneNodes.length}）</p>
                      <div className="step-chip-row">
                        {skippedOrDoneNodes.map(item => (
                          <button type="button" key={item.id} className="quiet-chip" onClick={() => openNodeInReader(item.id)}>
                            <Check size={11} /> {item.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {exploreNodes.length > 0 && (
                    <div className="step-sub-group">
                      <p>延伸阅读（{exploreNodes.length}）</p>
                      <div className="step-chip-row">
                        {exploreNodes.map(item => (
                          <button type="button" key={item.id} className="quiet-chip" onClick={() => openNodeInReader(item.id)}>
                            {item.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </details>

              <button type="button" className="text-button map-link-inline" onClick={() => openMapModal()}>
                <MapIcon size={13} /> 在知识地图中查看全局
              </button>
            </div>

            {saveMessage && <p className="hud-warning" role="status">{saveMessage}</p>}
          </div>
        )}

        {mapOpen && base && plan && (
          <div className="map-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="map-modal-title"
            onClick={event => { if (event.target === event.currentTarget) setMapOpen(false); }}>
            <div className="map-modal-sheet">
              <div className="map-modal-head">
                <div>
                  <h2 id="map-modal-title">知识地图</h2>
                  <p>点任意知识点跳转学习，点连线可调整先后顺序</p>
                </div>
                <button type="button" className="icon-button" aria-label="关闭知识地图" onClick={() => setMapOpen(false)}>
                  <X size={18} />
                </button>
              </div>
              <div className="map-modal-body">
                <KnowledgeMap
                  key={session.id}
                  nodes={base.nodes}
                  dependencies={base.edges}
                  goalId={base.goalId}
                  lanes={[]}
                  statuses={statuses}
                  selectedId={mapSelectedId ?? activeNode?.id ?? null}
                  selectedEdge={selectedEdge}
                  plan={plan}
                  locator={locator}
                  onSelect={id => { setEdge(null); setEdgeMessage(''); setMapSelectedId(id); }}
                  onSelectEdge={edge => { setMapSelectedId(null); setEdgeMessage(''); setEdge(edge); }}
                />

                {mapPreviewNode && (
                  <div className="map-float-card" role="region" aria-label="知识点预览">
                    <div className="map-float-head">
                      <span className={`detail-status ${statuses[mapPreviewNode.id] ?? 'unknown'}`}>
                        <span className="status-dot" aria-hidden="true" />
                        {statusLabels[statuses[mapPreviewNode.id] ?? 'unknown']}
                      </span>
                      <button type="button" className="icon-button" aria-label="关闭预览" onClick={() => setMapSelectedId(null)}>
                        <X size={15} />
                      </button>
                    </div>
                    <h3>{mapPreviewNode.title}</h3>
                    <p>{mapPreviewNode.summary}</p>
                    <div className="map-float-actions">
                      <button type="button" className="primary" onClick={() => openNodeInReader(mapPreviewNode.id)}>
                        去学这一步 <ArrowRight size={14} />
                      </button>
                      {mapPreviewNode.kind !== 'goal' && mapPreviewNode.kind !== 'explore' && statuses[mapPreviewNode.id] !== 'verified' && (
                        <button type="button" className="secondary" onClick={() => toggleKnown(mapPreviewNode.id)}>
                          {session.declared.includes(mapPreviewNode.id) ? '取消跳过' : '标记已会'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {selectedEdge && (() => {
                  const sourceNode = base.nodes.find(item => item.id === selectedEdge.source);
                  const targetNode = base.nodes.find(item => item.id === selectedEdge.target);
                  const adjustable = selectedEdge.relation === 'required' || selectedEdge.relation === 'suggested';
                  const nextRelation = selectedEdge.relation === 'required' ? 'suggested' : 'required';
                  return <div className="map-float-card map-edge-card" role="region" aria-label="先后关系说明">
                    <div className="map-float-head">
                      <span className={`detail-status ${selectedEdge.relation === 'required' ? 'unknown' : 'declared'}`}>
                        {relationLabels[selectedEdge.relation]}{selectedEdge.group ? ` · ${selectedEdge.group}` : ''}
                      </span>
                      <button type="button" className="icon-button" aria-label="关闭" onClick={() => { setEdge(null); setEdgeMessage(''); }}>
                        <X size={15} />
                      </button>
                    </div>
                    <h3 className="edge-heading">
                      <span>{sourceNode?.title ?? selectedEdge.source}</span>
                      <ArrowRight size={13} className="edge-arrow" />
                      <span>{targetNode?.title ?? selectedEdge.target}</span>
                    </h3>
                    <p>{selectedEdge.reason ?? '由 AI 整理的前后关联。'}</p>
                    <div className="map-float-actions">
                      {adjustable && (
                        <button type="button" className="primary" onClick={() => changeEdgeRelation(selectedEdge, nextRelation)}>
                          改为{relationLabels[nextRelation]}
                        </button>
                      )}
                      {sourceNode && (
                        <button type="button" className="secondary" onClick={() => openNodeInReader(sourceNode.id)}>
                          <ArrowDownLeft size={13} /> 学前一步
                        </button>
                      )}
                    </div>
                    {edgeMessage && <p className="inline-message dynamic-feedback" role="status">{edgeMessage}</p>}
                  </div>;
                })()}
              </div>
            </div>
          </div>
        )}
      </main>
    )}

    {session && base && (
      <dialog ref={logDialog} className="dialog log-dialog" aria-labelledby="debug-log-title">
        <div className="dialog-header">
          <h2 id="debug-log-title"><ListChecks size={18} /> 学习记录与变化</h2>
          <button type="button" className="icon-button" aria-label="关闭" onClick={() => logDialog.current?.close()}><X size={17} /></button>
        </div>
        <div className="evidence-body">
          <div className="log-summary-strip">
            <span>最初需要 {baseline?.ordered.length ?? 0} 步（{baseline?.cost.join('–')} 分钟）</span>
            <ArrowRight size={13} />
            <span>现在还剩 {plan?.ordered.length ?? 0} 步（{plan?.cost.join('–')} 分钟）</span>
            <button type="button" className="secondary log-export" onClick={download}><Download size={13} /> 导出</button>
          </div>
          {session.events.length === 0 ? <p>还没有操作记录。</p> : (
            <ul className="log-timeline">{[...session.events].reverse().map((event, index) => {
              const d = event.detail as Record<string, any> | null;
              const beforeCost = d?.before?.cost ?? d?.withoutKnown?.cost ?? d?.routeBefore?.cost;
              const afterCost = d?.after?.cost ?? d?.withKnown?.cost ?? d?.routeAfter?.cost;
              return <li key={`${event.at}:${index}`}>
                <div className="log-item-head">
                  <strong>{event.action}</strong>
                  <time>{event.at.slice(11, 19)}</time>
                </div>
                {beforeCost && afterCost && <p className="log-delta">预计时间 {beforeCost.join('–')} → {afterCost.join('–')} 分钟</p>}
                {d?.concept && <p>延伸学习了「{d.concept}」（不增加主线负担）</p>}
                {d?.verdict && <p>「{base.nodes.find(n => n.id === d.nodeId)?.title ?? d.nodeId}」{d.stage === 'retest' ? '复测' : '小测'}：{d.verdict === 'pass' ? '通过' : d.verdict === 'gap' ? '发现薄弱点' : '待补充'}</p>}
                {d?.from && d?.to && <p>关系改为：{relationLabels[d.to as Dependency['relation']]}</p>}
              </li>;
            })}</ul>
          )}
        </div>
      </dialog>
    )}
  </div>;
}

function FocusCard({ node, session, panel, activeNext, nextTitle, isNextStep, goalBlocked, onToggleKnown, onPanel, openNode, openMap, update }: {
  node: DynamicNode; session: Session; panel: Panel; onPanel: (panel: Panel) => void;
  activeNext: string; nextTitle: string; isNextStep: boolean; goalBlocked: boolean; onToggleKnown: () => void;
  openNode: (id: string, panel?: Panel) => void;
  openMap: (highlightId?: string) => void;
  update: (change: (previous: Session) => Session) => void;
}) {
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const askInput = useRef<HTMLTextAreaElement>(null);
  const draft = session.drafts?.[node.id];
  const probe = draft?.probe;
  const answer = draft?.answer ?? '';
  const data = { graph: session.graph, known: session.known, nodeId: node.id, declared: session.declared };
  const attempts = session.attempts[node.id] ?? [];
  const recent = attempts.at(-1);
  const status = dynamicStatuses(session.declared, session.attempts)[node.id] ?? 'unknown';
  const declared = session.declared.includes(node.id);
  const turns = session.turns[node.id] ?? [];
  const sources = session.sources[node.id];
  const activeObstacle = recent && recent.review.verdict !== 'pass' ? recent.review.searchTerms : undefined;
  const relatedEdges = session.graph.edges.filter(edge => edge.target === node.id || (edge.relation === 'related' && edge.source === node.id));
  const downstreamEdges = session.graph.edges.filter(edge => edge.source === node.id && edge.relation !== 'related');
  const totalLinked = relatedEdges.length + downstreamEdges.length;

  async function run(label: string, task: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setError('');
    try { await task(); } catch (failure) { setError(problem(failure)); } finally { setBusy(''); }
  }

  function fetchSources(obstacleOverride?: string) {
    void run('正在查找知乎相关内容…', async () => {
      const result = await post<Sources>('sources', { ...data, obstacle: obstacleOverride ?? activeObstacle });
      update(previous => ({ ...previous, sources: { ...previous.sources, [node.id]: result } }));
    });
  }

  function submitPrompt(prompt: string) {
    const clean = prompt.trim();
    if (!clean) return;
    void run('正在用大白话整理例子…', async () => {
      const reply = await post<{ answer: string; branches: Branch[] }>('ask', {
        ...data, question: clean, history: turns.slice(-3),
      });
      const turn = { question: clean, ...reply };
      update(previous => ({ ...previous, turns: { ...previous.turns, [node.id]: [...(previous.turns[node.id] ?? []), turn] } }));
      setQuestion('');
    });
  }

  function askForEverydayExample() {
    setError('');
    setNotice('');
    onPanel('提问');
    submitPrompt(`我刚开始接触这个概念，能用生活中的大白话举个例子讲讲「${node.title}」吗？`);
  }

  function jumpToZhihuRepair(terms?: string) {
    setError('');
    setNotice('');
    onPanel('知乎资料');
    fetchSources(terms);
  }

  function jumpToAskRepair(reviewItem: Review) {
    setError('');
    setNotice('');
    onPanel('提问');
    submitPrompt(`刚才这里我没完全搞懂（${(reviewItem.repair || reviewItem.feedback).slice(0, 100)}），能换个生活中的例子讲明白吗？`);
  }

  function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitPrompt(question);
  }

  function expand(branch: Branch) {
    try {
      const preview = addExploration(session.graph, node.id, branch);
      if (preview === session.graph) {
        const existing = session.graph.nodes.find(item => normalized(item.title) === normalized(branch.title));
        if (existing) {
          openMap(existing.id);
          setNotice(`地图上已经有「${existing.title}」。`);
        }
        return;
      }
      update(previous => {
        const graph = addExploration(previous.graph, node.id, branch);
        if (graph === previous.graph) return previous;
        const changed = { ...previous, graph };
        return { ...changed, events: [...previous.events, record('延伸探索', {
          nodeId: node.id, concept: branch.title, before: previous.graph.edges, after: graph.edges,
          routeBefore: snapshot(previous), routeAfter: snapshot(changed),
        })] };
      });
      setNotice(`已加入知识地图延伸 · ${branch.title}`);
    } catch (failure) { setError(problem(failure)); }
  }

  function newProbe() {
    void run('正在为你准备一道小测试…', async () => {
      const result = await post<Probe>('probe', { ...data, prior: recent?.probe });
      update(previous => previous.drafts?.[node.id] ? previous : {
        ...previous, drafts: { ...previous.drafts, [node.id]: { probe: result, answer: '' } },
      });
    });
  }

  function enterQuiz() {
    setError('');
    setNotice('');
    onPanel('小测验');
    if (!goalBlocked && !probe && !recent && status !== 'verified' && !busy) {
      newProbe();
    }
  }

  function enterSources() {
    setError('');
    setNotice('');
    onPanel('知乎资料');
    if (!sources && !busy) {
      fetchSources();
    }
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!probe || !answer.trim()) return;
    const response = answer.trim();
    void run('正在核对回答…', async () => {
      const result = await post<Review>('review', { ...data, probe, answer: response });
      const attempt = { probe, answer: response, review: result };
      update(previous => {
        const activeDraft = previous.drafts?.[node.id];
        if (activeDraft?.probe.prompt !== probe.prompt || activeDraft.answer.trim() !== response) return previous;
        const drafts = { ...previous.drafts };
        if (result.verdict !== 'uncertain') delete drafts[node.id];
        const prior = previous.attempts[node.id] ?? [];
        const history = prior.at(-1)?.probe.prompt === probe.prompt ? prior.slice(0, -1) : prior;
        const changed = { ...previous, drafts,
          attempts: { ...previous.attempts, [node.id]: [...history, attempt] } };
        return { ...changed, events: [...previous.events, record('理解小测', {
          nodeId: node.id, verdict: result.verdict, stage: probe.phase, before: snapshot(previous), after: snapshot(changed),
        })] };
      });
    });
  }

  const eyebrowText = status === 'gap' ? '先补齐这个小卡点'
    : status === 'verified' ? '这一步已经学会'
    : status === 'declared' ? '已标记为会了'
    : node.kind === 'goal' ? '最终学习目标'
    : node.kind === 'explore' ? '延伸了解'
    : isNextStep ? '当前建议先学' : '学习步骤';

  return <article className="focus-card" aria-labelledby="focus-node-title">
    <div className="focus-head">
      <div className="focus-eyebrow">
        <span className={`detail-status ${status}`}><span className="status-dot" aria-hidden="true" />{eyebrowText}</span>
        {node.kind !== 'goal' && <span className="focus-time">约 {node.cost.join('–')} 分钟</span>}
      </div>
      <h2 id="focus-node-title">{node.title}</h2>
      <div className="detail-tabs focus-tabs" aria-label="学习方式">
        {tabs.map(item => {
          const handleClick = () => {
            if (item === '小测验') enterQuiz();
            else if (item === '知乎资料') enterSources();
            else { setError(''); setNotice(''); onPanel(item); }
          };
          return <button type="button" key={item} aria-pressed={panel === item} onClick={handleClick}>
            {item}
            {item === '小测验' && status === 'gap' && <span className="tab-cue gap" aria-label="有待补习卡点" />}
            {item === '小测验' && status === 'verified' && <Check size={12} className="tab-cue-check" />}
            {item === '知乎资料' && sources && sources.items.length > 0 && <span className="tab-count">{sources.items.length}</span>}
          </button>;
        })}
      </div>
    </div>

    <div className="focus-body">
      {panel === '学明白' && <>
        <section className="reading-block">
          <h3>{node.kind === 'goal' ? '学完后你能做到' : '核心理解'}</h3>
          <p className="reading-lead">{node.summary}</p>
        </section>

        <section className="reading-block">
          <h3>为什么先学它</h3>
          <p>{node.reason}</p>
        </section>

        {totalLinked > 0 && (
          <details className="focus-links-disclosure">
            <summary>
              <span>查看前后关联（{totalLinked} 个知识点）</span>
              <ChevronDown size={14} />
            </summary>
            <div className="focus-links-body">
              {relatedEdges.length > 0 && (
                <div>
                  <h4>先学这些会更轻松</h4>
                  <ul className="prerequisite-list">{relatedEdges.map(edge => {
                    const other = session.graph.nodes.find(item => item.id === (edge.target === node.id ? edge.source : edge.target))!;
                    const relationText = edge.relation === 'alternative' && edge.group
                      ? `任选其一（${edge.group}）` : relationLabels[edge.relation];
                    return <li key={`${edge.source}->${edge.target}`}><button type="button" onClick={() => openNode(other.id)}>
                      <span><strong>{other.title}<em>{relationText}</em></strong><small>{edge.reason}</small></span><ArrowRight size={14} />
                    </button></li>;
                  })}</ul>
                </div>
              )}
              {downstreamEdges.length > 0 && (
                <div>
                  <h4>学会后能解锁</h4>
                  <ul className="prerequisite-list">{downstreamEdges.map(edge => {
                    const target = session.graph.nodes.find(item => item.id === edge.target)!;
                    return <li key={`${edge.source}->${edge.target}`}><button type="button" onClick={() => openNode(target.id)}>
                      <span><strong>{target.title}</strong><small>{edge.reason}</small></span><ArrowRight size={14} />
                    </button></li>;
                  })}</ul>
                </div>
              )}
            </div>
          </details>
        )}

        <div className="focus-actions">
          <button type="button" className="primary focus-cta" onClick={enterQuiz}>
            <BookOpen size={15} /> {node.kind === 'goal' ? '检验最终目标' : '看懂了，小测一下'} <ArrowRight size={15} />
          </button>
          <button type="button" className="secondary focus-secondary" disabled={!!busy} onClick={askForEverydayExample}>
            还是有点晕？举个例子
          </button>
          {node.kind !== 'goal' && node.kind !== 'explore' && status !== 'verified' && (
            <button type="button" className="text-button focus-skip" onClick={onToggleKnown}>
              {declared ? '取消跳过' : '本来就会，跳过'}
            </button>
          )}
        </div>
      </>}

      {panel === '小测验' && goalBlocked && <section className="reading-block">
        <h3>先把前面的关键步骤学完</h3>
        <p>前面还有几步没完成，学完后再来检验最终目标会更有把握。</p>
        <div className="focus-actions">
          <button type="button" className="primary focus-cta" onClick={() => openNode(activeNext, '学明白')}>
            去学下一步：{nextTitle} <ArrowRight size={15} />
          </button>
        </div>
      </section>}

      {panel === '小测验' && !goalBlocked && <>
        <p className="visually-hidden" role="status">{recent?.review.feedback}</p>

        {/* State 1: Verified! Clean celebration & 1-click next step */}
        {status === 'verified' && (
          <div className="feedback success">
            <strong><Check size={15} /> 这一步彻底弄明白啦！</strong>
            {recent && <p>{recent.review.feedback}</p>}
            {activeNext !== node.id && (
              <div className="focus-actions">
                <button type="button" className="primary focus-cta" onClick={() => openNode(activeNext, '学明白')}>
                  继续下一步：{nextTitle} <ArrowRight size={15} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* State 2: Active question (keep previous repair note compact so the user focuses on answering) */}
        {probe && status !== 'verified' && <>
          {recent && recent.review.verdict !== 'pass' && (
            <div className="compact-repair-tip">
              <div className="compact-tip-copy">
                <strong>上次卡点提示</strong>
                <p>{recent.review.repair || recent.review.feedback}</p>
              </div>
              <div className="compact-tip-actions">
                <button type="button" className="text-button" disabled={!!busy} onClick={() => jumpToAskRepair(recent.review)}>举个例子</button>
                <button type="button" className="text-button" disabled={!!busy} onClick={() => jumpToZhihuRepair(recent.review.searchTerms)}>看知乎</button>
              </div>
            </div>
          )}
          <form className="ask-form probe-card" onSubmit={review}>
            <div className="probe-header">
              <span className="probe-phase">{probe.phase === 'retest' ? '换一题确认' : '小测验'}</span>
            </div>
            <p className="probe-prompt">{probe.prompt}</p>
            <label htmlFor="dynamic-answer">用自己的话写下来</label>
            <textarea id="dynamic-answer" rows={4} required maxLength={1200} value={answer} disabled={!!busy} onChange={event => {
              const response = event.target.value;
              update(previous => ({ ...previous, drafts: { ...previous.drafts, [node.id]: { probe, answer: response } } }));
            }} />
            <button className="primary focus-cta" disabled={!!busy || !answer.trim()}>提交答案 <ArrowRight size={15} /></button>
          </form>
        </>}

        {/* State 3: Just submitted & no active draft — calm progressive repair or retest trigger */}
        {!probe && status !== 'verified' && recent && (
          <div className={`feedback ${recent.review.verdict === 'gap' ? 'failure' : recent.review.verdict === 'pass' ? 'success' : 'uncertain'}`}>
            <strong>{recent.review.verdict === 'gap' ? `找到一个小卡点 · ${recent.review.barrier}`
              : recent.review.verdict === 'pass' ? '答对啦！再换一道新题确认一下'
              : recent.review.modelUncertain ? '暂时没能核对清楚，可以再试一次'
              : recent.review.barrier === '表达障碍' ? '再补充一点说明就更清楚了' : '还可以再多说一点理由'}</strong>
            <p>{recent.review.feedback}</p>
            {recent.review.verdict !== 'pass' && <p className="repair"><b>怎么弄明白</b>{recent.review.repair}</p>}
            <div className="repair-actions">
              <button type="button" className="primary focus-cta" disabled={!!busy} onClick={newProbe}>
                {recent.review.verdict === 'pass' ? '换一道新题确认' : '明白了，换一题再试'} <ArrowRight size={15} />
              </button>
              {recent.review.verdict !== 'pass' && <>
                <button type="button" className="secondary" disabled={!!busy} onClick={() => jumpToAskRepair(recent.review)}>
                  <MessageSquare size={13} /> 换个生活例子讲
                </button>
                <button type="button" className="secondary" disabled={!!busy} onClick={() => jumpToZhihuRepair(recent.review.searchTerms)}>
                  <Search size={13} /> 看知乎怎么讲
                </button>
              </>}
            </div>
            <details><summary>查看核对依据</summary><ul>{recent.review.evidence.map(item =>
              <li key={item.criterion}>{item.criterion} · {item.met ? '已说清' : '待补充'}{item.quote && `「${item.quote}」`}</li>)}</ul></details>
          </div>
        )}

        {/* State 4: Fresh quiz waiting/retry if auto-load failed */}
        {!probe && !recent && status !== 'verified' && !busy && (
          <div className="focus-actions">
            <button type="button" className="primary focus-cta" onClick={newProbe}>
              出一道小题测一测 <ArrowRight size={15} />
            </button>
          </div>
        )}

        {attempts.length > 0 && <details className="attempt-history">
          <summary>之前的作答记录（{attempts.length} 次）</summary>
          <ul>{attempts.map((item, index) => <li key={`${index}:${item.probe.prompt.slice(0, 24)}`}>
            <strong>第 {index + 1} 次 · {item.review.verdict === 'pass' ? '通过' : item.review.verdict === 'gap' ? item.review.barrier : '待补充'}</strong>
            <p>题目：{item.probe.prompt}</p>
            <p>回答：{item.answer}</p>
            <p>反馈：{item.review.feedback}</p>
          </li>)}</ul>
        </details>}
      </>}

      {panel === '提问' && <>
        {turns.length === 0 && !busy && <p className="panel-intro">哪里没太懂？直接用大白话问就行，也可以点下面的按钮让我举例子。</p>}
        {turns.map((turn, index) => <article className="exchange" key={index}>
          <h3>{turn.question}</h3>
          <p>{turn.answer}</p>
          {turn.branches.map(branch => {
            const existing = session.graph.nodes.find(item => normalized(item.title) === normalized(branch.title));
            const linked = existing && session.graph.edges.some(edge => edge.source === node.id && edge.target === existing.id);
            const alreadyPresent = existing && (linked || existing.id === node.id || (existing.depth > 0 && existing.depth <= node.depth));
            return <button key={branch.title} type="button" className="secondary branch-button"
              onClick={() => alreadyPresent ? openMap(existing.id) : expand(branch)}>
              {linked || alreadyPresent ? '在知识地图查看' : '加入知识地图延伸'} · {branch.title}
            </button>;
          })}
        </article>)}
        <div className="quick-ask-chips" aria-label="一键快捷追问">
          {quickAskPrompts.map(item => (
            <button key={item.label} type="button" className="quick-ask-chip" disabled={!!busy}
              onClick={() => submitPrompt(item.template(node.title))}>
              {item.label}
            </button>
          ))}
        </div>
        <form className="ask-form" onSubmit={ask}>
          <label htmlFor="dynamic-question">或输入你想问的问题</label>
          <textarea ref={askInput} id="dynamic-question" rows={3} required maxLength={750} value={question}
            placeholder={`比如：能用生活中的例子讲讲「${node.title}」吗？`}
            onChange={event => setQuestion(event.target.value)} />
          <div className="focus-actions">
            <button className="primary focus-cta" disabled={!!busy || !question.trim()}>发送提问 <ArrowRight size={15} /></button>
          </div>
        </form>
      </>}

      {panel === '知乎资料' && <section className="reading-block">
        <div className="sources-head-row">
          <div>
            <h3>知乎相关内容</h3>
            <p>{activeObstacle ? `已按你的卡点「${activeObstacle}」帮你找知乎解答。` : '看看知乎上大家是怎么通俗讲解这一点的。'}</p>
          </div>
          <button type="button" className="secondary" disabled={!!busy} onClick={() => fetchSources()}>
            <Search size={13} /> {sources ? '重新查找' : '立即查找'}
          </button>
        </div>
        {sources && <div className="source-message">搜索「{sources.query}」 · {sources.items.length ? `找到 ${sources.items.length} 篇` : '暂未找到相关内容'}</div>}
        {sources?.items.map(item => <article className="source-item" key={item.url}>
          <a href={item.url} target="_blank" rel="noreferrer noopener">{item.title} <ExternalLink size={13} /></a>
          <p className="source-meta">{item.publisher}{item.date ? ` · ${item.date}` : ''}</p>
          <p className="source-reason"><b>为什么推荐</b>{item.reason}</p>
          {item.summary && <p className="source-excerpt">{item.summary}</p>}
        </article>)}
      </section>}

      {(busy || error || notice) && <p className="inline-message dynamic-feedback" role="status">{busy || error || notice}</p>}
    </div>
  </article>;
}
