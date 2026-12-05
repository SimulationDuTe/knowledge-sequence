import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight, ArrowUpRight, BookOpen, Check, ChevronDown, CircleAlert, ExternalLink,
  GitBranch, Link2, MessageSquare, Search, X,
} from 'lucide-react';
import {
  relationLabels, statusLabels,
  type Attempt, type Dependency, type KnowledgeNode, type Status,
} from './knowledge.ts';
import { getDiagnosis, gradeAnswer } from './diagnostics.ts';
import { questionBank } from './topics.ts';

export type Tab = 'overview' | 'ask' | 'quiz' | 'sources';
export type Exchange = { question: string; answer: string; source: '示例讲解' | '知乎直答' };
type Source = { title: string; publisher: string; url: string; date?: string; summary?: string };
type SearchResult = { status: 'idle' | 'loading' | 'error' | 'ready'; items: Source[]; message?: string };

const prompts = [
  { text: '能用一个生活中的例子解释吗？', type: 'example' },
  { text: '为什么需要先学这一步？', type: 'reason' },
] as const;

interface DetailProps {
  node: KnowledgeNode;
  nodes: KnowledgeNode[];
  dependencies: Dependency[];
  statuses: Record<string, Status>;
  attempts: Attempt[];
  exchanges: Exchange[];
  tab: Tab;
  next: boolean;
  declared: boolean;
  branchTitle?: string;
  branchAdded: boolean;
  onTab: (tab: Tab) => void;
  onSelect: (id: string) => void;
  onStart: (id: string) => void;
  onDeclare: () => void;
  onAttempt: (attempt: Attempt) => Attempt;
  onExchange: (exchange: Exchange) => void;
  onBranch: () => void;
}

export function Details(props: DetailProps) {
  const { node, nodes, dependencies, statuses, attempts, exchanges, tab, next, declared,
    branchTitle, branchAdded, onTab, onSelect, onStart, onDeclare, onAttempt, onExchange, onBranch } = props;
  const nodeQuestions = questionBank[node.id];
  const goal = node.kind === 'goal';
  const [answer, setAnswer] = useState<number | null>(null);
  const [order, setOrder] = useState<number[]>([]);
  const questionHeading = useRef<HTMLLegendElement>(null);
  const orderingOptions = useRef<HTMLDivElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const [step, setStep] = useState(() => {
    const past = attempts.filter(attempt => attempt.nodeId === node.id);
    const last = past.at(-1);
    if (!goal) return last?.question ?? 0;
    const pending = nodeQuestions.findIndex((_, index) => !past.findLast(attempt => attempt.question === index)?.passed);
    return pending === -1 ? nodeQuestions.length - 1 : pending;
  });
  const [submitted, setSubmitted] = useState<Attempt | null>(() =>
    attempts.findLast(attempt => attempt.nodeId === node.id && attempt.question === step) ?? null);
  const [draft, setDraft] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState('');
  const [sources, setSources] = useState<SearchResult>({ status: 'idle', items: [] });
  const status = statuses[node.id] ?? 'unknown';
  const quizId = `quiz-${node.id}`;
  const prerequisites = dependencies.filter(edge => edge.target === node.id);
  const question = nodeQuestions?.[step];
  const isOrdering = Array.isArray(question?.correct);
  const diagnosis = submitted && getDiagnosis(submitted);
  const tabs: [Tab, string][] = [['overview', '学明白'], ['quiz', '小测验'], ['ask', '提问'], ['sources', '知乎资料']];

  useEffect(() => {
    if (tab !== 'quiz') return;
    questionHeading.current?.focus({ preventScroll: true });
  }, [tab, step]);

  function submitQuiz(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question || (isOrdering ? order.length !== question.options.length : answer === null)) return;
    const response = isOrdering ? order : answer!;
    setSubmitted(onAttempt({ nodeId: node.id, question: step, answer: response, passed: gradeAnswer(question, response) }));
  }

  function nextQuestion(index: number) {
    setStep(index);
    setSubmitted(null);
    setAnswer(null);
    setOrder([]);
    if (index === step) {
      questionHeading.current?.focus({ preventScroll: true });
    }
  }

  function addStep(index: number) {
    setOrder(previous => [...previous, index]);
    requestAnimationFrame(() => {
      const target = orderingOptions.current?.querySelector('button') ?? submitButton.current;
      target?.focus();
    });
  }

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = draft.trim();
    if (!question || asking) return;
    setAsking(true);
    setAskError('');
    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodeId: node.id, question, history: exchanges.slice(-3) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      onExchange({ question, answer: data.answer, source: '知乎直答' });
      setDraft('');
    } catch (error) {
      setAskError(error instanceof Error ? error.message : '提问暂时不可用。');
    } finally {
      setAsking(false);
    }
  }

  async function search() {
    setSources({ status: 'loading', items: [] });
    try {
      const response = await fetch(`/api/zhihu/search?node=${encodeURIComponent(node.id)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      setSources({ status: 'ready', items: data.items });
    } catch (error) {
      setSources({ status: 'error', items: [], message: error instanceof Error ? error.message : '搜索暂时不可用。' });
    }
  }

  const eyebrowText = status === 'gap' ? '先补齐这个小卡点'
    : status === 'verified' ? '这一步已经学会'
    : status === 'declared' ? '已标记为会了'
    : goal ? '最终学习目标'
    : node.kind === 'explore' ? '延伸了解'
    : next ? '当前建议先学' : '学习步骤';

  return <article className="focus-card" aria-labelledby="node-title">
    <div className="focus-head">
      <div className="focus-eyebrow">
        <span className={`detail-status ${status}`}>{status === 'verified' ? <Check size={12} /> : <span className="status-dot" />}{eyebrowText}</span>
        {!goal && <span className="focus-time">约 {node.cost[0]}–{node.cost[1]} 分钟</span>}
      </div>
      <h2 id="node-title">{node.title}</h2>
      <div className="detail-tabs focus-tabs" aria-label="学习方式">
        {tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={id === tab} onClick={() => onTab(id)}>{label}</button>)}
      </div>
    </div>

    <div className="focus-body" key={tab}>
      {tab === 'overview' && <>
        <section className="reading-block">
          <h3>{goal ? '学完后你能做到' : '核心理解'}</h3>
          <p className="reading-lead">{node.summary}</p>
        </section>
        <section className="reading-block">
          <h3>{goal ? '如何检验' : '为什么先学它'}</h3>
          <p>{node.reason}</p>
        </section>
        {prerequisites.length > 0 && (
          <details className="focus-links-disclosure">
            <summary>
              <span>查看前置知识（{prerequisites.length} 项）</span>
              <ChevronDown size={14} />
            </summary>
            <div className="focus-links-body">
              <ul className="prerequisite-list">
                {prerequisites.map(edge => {
                  const source = nodes.find(knownNode => knownNode.id === edge.source)!;
                  const sourceStatus = statuses[source.id] ?? 'unknown';
                  return <li key={edge.source}><button type="button" onClick={() => onSelect(source.id)}>
                    <Link2 size={14} /><span><strong>{source.title}</strong><small>{relationLabels[edge.relation]} · {statusLabels[sourceStatus]}</small></span>
                    <ArrowUpRight size={14} />
                  </button></li>;
                })}
              </ul>
            </div>
          </details>
        )}
        <div className="focus-actions">
          {question && <button type="button" className="primary focus-cta" onClick={() => onTab('quiz')}>
            <BookOpen size={15} /> {goal ? '开始目标检验' : '看懂了，小测一下'} <ArrowRight size={15} />
          </button>}
          <button type="button" className="secondary focus-secondary" onClick={() => {
            onTab('ask');
            onExchange({
              question: '能用一个生活中的例子解释吗？',
              answer: node.id === 'result'
                ? '天气和日历两次调用分别带着 call_12 与 call_13。即使日历先返回，也把日历结果记到 call_13，再把两个工具结果交还给模型。'
                : node.summary,
              source: '示例讲解',
            });
          }}>
            还是有点晕？举个例子
          </button>
          {!goal && node.kind !== 'explore' && status !== 'verified' && (
            <button type="button" className="text-button focus-skip" onClick={onDeclare}>
              {declared ? '取消跳过' : '本来就会，跳过'}
            </button>
          )}
        </div>
      </>}

      {tab === 'ask' && <>
        <section className="reading-block">
          <div className="prompt-buttons">{prompts.map(prompt => <button type="button" key={prompt.type} onClick={() =>
            onExchange({
              question: prompt.text,
              answer: prompt.type === 'reason' ? node.reason : node.id === 'result'
                ? '天气和日历两次调用分别带着 call_12 与 call_13。即使日历先返回，也把日历结果记到 call_13，再把两个工具结果交还给模型。'
                : node.summary,
              source: '示例讲解',
            })}>{prompt.text}</button>)}</div>
        </section>
        {exchanges.map((exchange, index) => <div className="exchange" key={index}>
          <h3><MessageSquare size={14} />{exchange.question}</h3>
          <p>{exchange.answer}</p>
          <span>{exchange.source}</span>
        </div>)}
        {branchTitle && exchanges.length > 0 && <button className="secondary branch-button" type="button" onClick={onBranch}>
          <GitBranch size={14} /> {branchAdded ? `在地图查看「${branchTitle}」` : `将「${branchTitle}」加入知识地图`}
        </button>}
        <form className="ask-form" onSubmit={ask}>
          <label htmlFor="node-question">我想问</label>
          <textarea id="node-question" rows={3} maxLength={500} required value={draft} onChange={event => setDraft(event.target.value)} placeholder={`想问「${node.title}」的什么？`} />
          <button type="submit" className="primary focus-cta" disabled={asking || !draft.trim()}>{asking ? '查询中…' : '向知乎直答提问'} <ArrowRight size={15} /></button>
          {askError && <p className="inline-message" role="status">{askError}</p>}
        </form>
      </>}

      {tab === 'quiz' && (question ? <form id={quizId} onSubmit={submitQuiz} className="quiz" aria-label={goal ? '目标检验' : '小测验'}>
        {goal && <p className="quiz-count">目标检验 · 第 {step + 1} / {nodeQuestions.length} 题</p>}
        <fieldset disabled={submitted !== null}>
          <legend ref={questionHeading} tabIndex={-1}>{question.prompt}</legend>
          {question.detail && <p>{question.detail}</p>}
          {question.code && <pre className="question-code" tabIndex={0} aria-label="题目中的代码"><code>{question.code}</code></pre>}
          {question.trace && <table className="trace">
            <caption>工具返回记录</caption>
            <thead><tr><th scope="col">调用 ID</th><th scope="col">工具</th><th scope="col">结果</th></tr></thead>
            <tbody>{question.trace.map(row => <tr key={row.id}><td><code>{row.id}</code></td><td>{row.tool}</td><td>{row.result}</td></tr>)}</tbody>
          </table>}
          {isOrdering
            ? <div className="ordering">
              <ol aria-label="已排列的步骤">
                {(Array.isArray(submitted?.answer) ? submitted.answer : order).map((index, position) => <li key={index}>
                  <span>{position + 1}</span><strong>{question.options[index]}</strong>
                  {!submitted && <button type="button" className="icon-button" aria-label={`移除第 ${position + 1} 步`}
                    onClick={() => setOrder(previous => previous.filter(value => value !== index))}><X size={14} /></button>}
                </li>)}
              </ol>
              {!submitted && <div className="ordering-options" ref={orderingOptions}>
                {question.options.map((option, index) => !order.includes(index) && <button className="secondary" type="button" key={option}
                  onClick={() => addStep(index)}>{option}<ArrowRight size={14} /></button>)}
              </div>}
            </div>
            : question.options.map((option, index) => <label className={`quiz-option ${(submitted?.answer ?? answer) === index ? 'chosen' : ''}`} key={option}>
              <input name={`answer-${node.id}`} type="radio" value={index} required checked={(submitted?.answer ?? answer) === index}
                onChange={() => setAnswer(index)} /> {option}
            </label>)}
        </fieldset>
        <div role="status" aria-live="polite">
          {submitted && <div className={`feedback ${submitted.passed ? 'success' : 'failure'}`}>
            <strong>{submitted.passed ? <Check size={15} /> : <CircleAlert size={15} />}
              {goal && status === 'verified' ? '目标已验证' : submitted.passed ? '本题通过' : diagnosis?.title ?? '发现一个小卡点'}
            </strong>
            <p>{diagnosis?.observation ?? question.feedback}</p>
            {diagnosis && <p className="repair"><b>先理清这一步</b>{diagnosis.repair}</p>}
            {submitted.routeChange && <div className="route-impact">
              {submitted.routeChange.unlocked.length > 0 && <p><b>已解锁</b>{submitted.routeChange.unlocked.map(id => nodes.find(item => item.id === id)?.title).join('、')}</p>}
              <p><b>剩余时间</b>{submitted.routeChange.before.join('–')} → {submitted.routeChange.after.join('–')} 分钟</p>
            </div>}
          </div>}
        </div>
        <div className="focus-actions quiz-actions">
          {!submitted && <button type="submit" form={quizId} className="primary focus-cta" ref={submitButton}
            disabled={isOrdering ? order.length !== question.options.length : answer === null}>提交答案 <ArrowRight size={15} /></button>}
          {submitted && goal && submitted.passed && step < nodeQuestions.length - 1 && <button type="button" className="primary focus-cta"
            onClick={() => nextQuestion(step + 1)}>下一题 <ArrowRight size={15} /></button>}
          {submitted?.passed && submitted.routeChange?.unlocked.length ? <button type="button" className="primary focus-cta"
            onClick={() => onStart(submitted.routeChange!.unlocked[0])}>继续学「{nodes.find(item => item.id === submitted.routeChange!.unlocked[0])?.title}」 <ArrowRight size={15} /></button> : null}
          {submitted && !submitted.passed && <button type="button" className="primary focus-cta"
            onClick={() => nextQuestion(!goal ? (step + 1) % nodeQuestions.length : step)}>
            {!goal && nodeQuestions.length > 1 ? '换一题再测' : '再试一次'} <ArrowRight size={15} />
          </button>}
        </div>
      </form> : <p className="placeholder-copy">这个延伸知识点暂未配置小测验。</p>)}

      {tab === 'sources' && <>
        <section className="reading-block">
          <h3>知乎相关内容</h3>
          <p>检索与这一步相关的知乎回答和文章。</p>
          <div className="focus-actions">
            <button type="button" className="primary focus-cta" disabled={sources.status === 'loading'} onClick={() => void search()}>
              <Search size={14} /> {sources.status === 'loading' ? '正在搜索…' : sources.status === 'error' ? '重试知乎搜索' : '查找知乎资料'}
            </button>
          </div>
          <div className="source-message" role="status">
            {sources.message}
            {sources.status === 'ready' && (sources.items.length ? `找到 ${sources.items.length} 篇知乎资料` : '暂未找到相关资料。')}
          </div>
          {sources.items.map(item => <SourceLink key={item.url} item={item} />)}
        </section>
        {node.article && <section className="reading-block"><h3>精选参考</h3><SourceLink item={node.article} /></section>}
      </>}
    </div>
  </article>;
}

function SourceLink({ item }: { item: Source }) {
  return <div className="source-item">
    <a href={item.url} target="_blank" rel="noreferrer">{item.title}<ExternalLink size={13} /></a>
    <p className="source-meta">{item.publisher}{item.date ? ` · ${item.date}` : ''}</p>
    {item.summary && <p className="source-excerpt">{item.summary}</p>}
  </div>;
}
