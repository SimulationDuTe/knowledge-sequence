import {
  ArrowDownLeft, ArrowRight, Check, ChevronDown, Clock3, Compass, GitFork,
  ListChecks, Map as MapIcon, MoreHorizontal, SlidersHorizontal, X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Details, type Exchange, type Tab } from './Details.tsx';
import { KnowledgeMap } from './Map.tsx';
import { relationLabels, statusLabels, type Attempt, type Dependency } from './knowledge.ts';
import { questionBank, topicIds, topics, type TopicId } from './topics.ts';
import { assertValidGraph, getStatuses, isSatisfied, planRoute } from './planner.ts';
import { formatAnswer, getDiagnosis } from './diagnostics.ts';
import { DynamicWorkspace } from './DynamicWorkspace.tsx';

const storageKey = (id: TopicId) => `knowledge-sequence.${id}.v1`;
const activeKey = 'knowledge-sequence.active-topic';
for (const { nodes, edges, branch } of Object.values(topics)) {
  assertValidGraph([...nodes, branch.node], [...edges, { source: branch.from, target: branch.node.id, relation: 'related' }]);
}

interface Session {
  goal: string;
  known: string[];
  attempts: Attempt[];
  exchanges: Record<string, Exchange[]>;
  expanded: boolean;
}

type Sessions = Record<TopicId, Session>;

function readSession(id: TopicId): Session {
  const topic = topics[id];
  const initial: Session = { goal: topic.title, known: topic.known, attempts: [], exchanges: {}, expanded: false };
  try {
    const saved = localStorage.getItem(storageKey(id));
    return saved ? JSON.parse(saved) : initial;
  } catch {
    return initial;
  }
}

export function App() {
  const [fixtures, setFixtures] = useState(() => new URLSearchParams(window.location.search).get('mode') === 'fixtures');
  const [activeTopic, setActiveTopic] = useState<TopicId>(() => {
    try {
      return topicIds.find(id => id === localStorage.getItem(activeKey)) ?? 'runtime';
    } catch {
      return 'runtime';
    }
  });
  const [sessions, setSessions] = useState<Sessions>(() => ({ runtime: readSession('runtime'), asyncio: readSession('asyncio') }));
  const [saveMessage, setSaveMessage] = useState('');

  useEffect(() => {
    try {
      for (const id of topicIds) localStorage.setItem(storageKey(id), JSON.stringify(sessions[id]));
      localStorage.setItem(activeKey, activeTopic);
      setSaveMessage('');
    } catch {
      setSaveMessage('浏览器暂无法保存，本次进度只保留到页面关闭前。');
    }
  }, [activeTopic, sessions]);

  function updateSession(id: TopicId, update: (previous: Session) => Session) {
    setSessions(previous => ({ ...previous, [id]: update(previous[id]) }));
  }

  return fixtures ? <Workspace key={activeTopic} topicId={activeTopic} sessions={sessions} saveMessage={saveMessage}
    onSwitch={setActiveTopic} onUpdateSession={updateSession} openDynamic={() => setFixtures(false)} />
    : <DynamicWorkspace openFixtures={() => setFixtures(true)} />;
}

function Workspace({ topicId, sessions, saveMessage, onSwitch, onUpdateSession, openDynamic }: {
  topicId: TopicId; sessions: Sessions; saveMessage: string; onSwitch: (id: TopicId) => void;
  onUpdateSession: (id: TopicId, update: (previous: Session) => Session) => void;
  openDynamic: () => void;
}) {
  const topic = topics[topicId];
  const session = sessions[topicId];
  const goalId = topic.goalId;
  const [focusId, setFocusId] = useState<string>(topic.firstNodeId);
  const [mapOpen, setMapOpen] = useState(false);
  const [mapSelectedId, setMapSelectedId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Dependency | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [locator, setLocator] = useState<{ id: string; revision: number } | null>(null);
  const [draftTopicId, setDraftTopicId] = useState(topicId);
  const [draftGoal, setDraftGoal] = useState(session.goal);
  const [draftKnown, setDraftKnown] = useState(session.known);
  const [goalError, setGoalError] = useState('');
  const goalDialog = useRef<HTMLDialogElement>(null);
  const evidenceDialog = useRef<HTMLDialogElement>(null);
  const goalField = useRef<HTMLInputElement>(null);
  const moreMenu = useRef<HTMLDetailsElement>(null);

  const nodes = useMemo(() => (session.expanded ? [...topic.nodes, topic.branch.node] : topic.nodes).map(node => node.id === goalId
    ? { ...node, title: session.goal } : node), [session.expanded, session.goal, topic, goalId]);
  const dependencies = useMemo<Dependency[]>(() => session.expanded ? [...topic.edges, {
    source: topic.branch.from, target: topic.branch.node.id, relation: 'related',
  }] : topic.edges, [topic, session.expanded]);
  const statuses = useMemo(() => getStatuses(session.known, session.attempts, goalId), [session.known, session.attempts, goalId]);
  const plan = useMemo(() => planRoute(nodes, dependencies, statuses, goalId), [nodes, dependencies, statuses, goalId]);
  const baseline = useMemo(() => planRoute(nodes, dependencies, {}, goalId), [nodes, dependencies, goalId]);
  const activeNode = nodes.find(node => node.id === focusId) ?? nodes.find(node => node.id === plan.nextId) ?? nodes[0];
  const mapPreviewNode = nodes.find(node => node.id === mapSelectedId);
  const goalPassed = statuses[goalId] === 'verified';
  const satisfiedNodes = nodes.filter(node => node.kind !== 'goal' && node.kind !== 'explore' && isSatisfied(statuses[node.id]));
  const exploreNodes = nodes.filter(node => node.kind === 'explore');
  const prunedCount = Math.max(0, baseline.ordered.length - plan.ordered.length);
  const totalMainSteps = baseline.ordered.length + 1;
  const remainingSteps = plan.ordered.length + (goalPassed ? 0 : 1);
  const completedSteps = Math.max(0, totalMainSteps - remainingSteps);
  const progressPct = Math.min(100, Math.round((completedSteps / Math.max(1, totalMainSteps)) * 100));
  const currentStepIndex = activeNode.id === goalId
    ? totalMainSteps
    : Math.max(1, completedSteps + Math.max(0, plan.ordered.indexOf(activeNode.id)) + 1);
  const [min, max] = plan.cost;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (moreMenu.current?.open) {
        moreMenu.current.open = false;
        return;
      }
      if (mapOpen) {
        if (selectedEdge || mapSelectedId) {
          setSelectedEdge(null);
          setMapSelectedId(null);
        } else {
          setMapOpen(false);
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mapOpen, mapSelectedId, selectedEdge]);

  const openNode = useCallback((id: string, nextTab: Tab = 'overview') => {
    setFocusId(id);
    setTab(nextTab);
    setMapOpen(false);
    setMapSelectedId(null);
    setSelectedEdge(null);
  }, []);

  function openMapModal(highlightId?: string) {
    const target = highlightId ?? activeNode.id;
    setMapOpen(true);
    setSelectedEdge(null);
    setMapSelectedId(highlightId ?? null);
    setLocator(previous => ({ id: target, revision: (previous?.revision ?? 0) + 1 }));
  }

  function startCheck(id: string) {
    openNode(id, 'quiz');
  }

  function openSetup() {
    if (moreMenu.current) moreMenu.current.open = false;
    selectDraftTopic(topicId);
    goalDialog.current?.showModal();
  }

  function selectDraftTopic(id: TopicId) {
    setDraftTopicId(id);
    setDraftGoal(sessions[id].goal);
    setDraftKnown(sessions[id].known);
    setGoalError('');
  }

  function saveSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const goal = draftGoal.trim();
    if (!topics[draftTopicId].terms.test(goal)) {
      setGoalError(`请将目标写在「${topics[draftTopicId].name}」的范围内，或切换学习场景。`);
      goalField.current?.focus();
      return;
    }
    onUpdateSession(draftTopicId, previous => ({ ...previous, goal, known: draftKnown }));
    goalDialog.current?.close();
    onSwitch(draftTopicId);
  }

  function declare(id: string, advanceIfCurrent = false) {
    const willDeclare = !session.known.includes(id);
    const nextKnown = toggle(session.known, id);
    const nextPlan = planRoute(nodes, dependencies, getStatuses(nextKnown, session.attempts, goalId), goalId);
    onUpdateSession(topicId, previous => ({ ...previous, known: toggle(previous.known, id) }));
    if (advanceIfCurrent && willDeclare && id === activeNode.id && nextPlan.nextId !== id) {
      setFocusId(nextPlan.nextId);
      setTab('overview');
    }
  }

  function recordAttempt(attempt: Attempt) {
    const nextAttempts = [...session.attempts, attempt];
    const nextPlan = planRoute(nodes, dependencies, getStatuses(session.known, nextAttempts, goalId), goalId);
    const unlocked = nextPlan.ready.filter(id => !plan.ready.includes(id));
    const changed = unlocked.length > 0 || nextPlan.cost.some((value, index) => value !== plan.cost[index]);
    const saved = changed ? { ...attempt, routeChange: { before: plan.cost, after: nextPlan.cost, unlocked } } : attempt;
    onUpdateSession(topicId, previous => ({ ...previous, attempts: [...previous.attempts, saved] }));
    return saved;
  }

  function addExchange(id: string, exchange: Exchange) {
    onUpdateSession(topicId, previous => ({
      ...previous,
      exchanges: { ...previous.exchanges, [id]: [...(previous.exchanges[id] ?? []), exchange] },
    }));
  }

  function addBranch() {
    onUpdateSession(topicId, previous => ({ ...previous, expanded: true }));
    openMapModal(topic.branch.node.id);
  }

  return <div className="app">
    <a className="skip-link" href="#workspace">跳到学习内容</a>
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true"><GitFork size={15} strokeWidth={2.2} /></span>
        <strong className="brand-name">知序</strong>
      </div>
      <span className="topbar-divider" aria-hidden="true" />
      <div className="topbar-goal">
        <h1>{session.goal}</h1>
      </div>
      <div className="topbar-actions">
        <button type="button" className="map-trigger-btn" onClick={() => openMapModal()}>
          <MapIcon size={14} /> <span>知识地图</span>
        </button>
        <button className="ghost-btn" type="button" onClick={openSetup}>
          <SlidersHorizontal size={13} /> <span>已会与示例</span>
        </button>
        <details className="topbar-popover more-popover" ref={moreMenu}>
          <summary aria-label="更多操作"><MoreHorizontal size={15} /></summary>
          <div className="popover-panel more-panel">
            <section className="more-section">
              <h3>当前示例 · {topic.name}</h3>
              <p>{topic.criterion}</p>
            </section>
            <div className="more-actions">
              <button type="button" onClick={openSetup}><SlidersHorizontal size={14} /> 切换内置示例 / 调整已会</button>
              <button type="button" onClick={() => { if (moreMenu.current) moreMenu.current.open = false; evidenceDialog.current?.showModal(); }}>
                <ListChecks size={14} /> 查看答题记录
              </button>
              <button type="button" onClick={() => { if (moreMenu.current) moreMenu.current.open = false; openDynamic(); }}>
                <Compass size={14} /> 回到自由输入模式
              </button>
            </div>
          </div>
        </details>
      </div>
    </header>

    <main className="reader-stage" id="workspace" tabIndex={-1}>
      <div className="reader-column">
        <div className="reader-progress" aria-label="学习进度">
          <div className="progress-meta">
            <span className="progress-label">
              {goalPassed ? '已完成目标检验'
                : activeNode.kind === 'explore' ? '延伸阅读'
                : `第 ${Math.min(currentStepIndex, totalMainSteps)} / ${totalMainSteps} 步`}
              {prunedCount > 0 && <em className="pruned-note">· 已跳过 {prunedCount} 步</em>}
            </span>
            <span className="route-time">
              <Clock3 size={12} /> {plan.ordered.length ? `约剩 ${min}–${max} 分钟` : '准备检验目标'}
            </span>
          </div>
          <div className="progress-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
            <div className="progress-fill" style={{ width: `${Math.max(8, progressPct)}%` }} />
          </div>
        </div>

        {plan.choices.map(choice => (
          <p className="choice-hint" key={`${choice.target}:${choice.group}`}>
            <Compass size={13} />
            <span>{choice.group}任选一种即可，推荐先学「<b>{nodes.find(item => item.id === choice.source)!.title}</b>」</span>
          </p>
        ))}

        <Details
          key={activeNode.id}
          node={activeNode}
          nodes={nodes}
          dependencies={dependencies}
          statuses={statuses}
          attempts={session.attempts}
          exchanges={session.exchanges[activeNode.id] ?? []}
          tab={tab}
          onTab={setTab}
          next={plan.nextId === activeNode.id}
          declared={session.known.includes(activeNode.id)}
          branchTitle={activeNode.id === topic.branch.from ? topic.branch.node.title : undefined}
          branchAdded={session.expanded}
          onSelect={id => openNode(id)}
          onStart={startCheck}
          onDeclare={() => declare(activeNode.id, true)}
          onAttempt={recordAttempt}
          onExchange={exchange => addExchange(activeNode.id, exchange)}
          onBranch={addBranch}
        />

        <div className="reader-footer-bar">
          <details className="step-drawer-inline">
            <summary>
              <span>查看全部步骤（还剩 {plan.ordered.length} 步）</span>
              <ChevronDown size={14} />
            </summary>
            <div className="step-drawer-body">
              <ol className="clean-step-list">
                {[...plan.ordered, goalId].map((id, idx) => {
                  const item = nodes.find(n => n.id === id)!;
                  const st = statuses[id] ?? 'unknown';
                  const isCurrent = id === activeNode.id;
                  const isNext = id === plan.nextId;
                  return <li key={id}>
                    <button type="button" className={`clean-step-item ${isCurrent ? 'is-current' : ''}`}
                      onClick={() => openNode(id)}>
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
              {satisfiedNodes.length > 0 && (
                <div className="step-sub-group">
                  <p>已跳过 / 已学会（{satisfiedNodes.length}）</p>
                  <div className="step-chip-row">
                    {satisfiedNodes.map(item => (
                      <button type="button" key={item.id} className="quiet-chip" onClick={() => openNode(item.id)}>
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
                      <button type="button" key={item.id} className="quiet-chip" onClick={() => openNode(item.id)}>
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

      {mapOpen && (
        <div className="map-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="fixture-map-title"
          onClick={event => { if (event.target === event.currentTarget) setMapOpen(false); }}>
          <div className="map-modal-sheet">
            <div className="map-modal-head">
              <div>
                <h2 id="fixture-map-title">知识地图 · {topic.name}</h2>
                <p>点任意知识点跳转学习，点连线查看先后原因</p>
              </div>
              <button type="button" className="icon-button" aria-label="关闭知识地图" onClick={() => setMapOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="map-modal-body">
              <KnowledgeMap
                nodes={nodes}
                dependencies={dependencies}
                statuses={statuses}
                selectedId={mapSelectedId ?? activeNode.id}
                goalId={goalId}
                lanes={topic.lanes}
                selectedEdge={selectedEdge}
                plan={plan}
                locator={locator}
                onSelect={id => { setSelectedEdge(null); setMapSelectedId(id); }}
                onSelectEdge={edge => { setMapSelectedId(null); setSelectedEdge(edge); }}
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
                    <button type="button" className="primary" onClick={() => openNode(mapPreviewNode.id)}>
                      去学这一步 <ArrowRight size={14} />
                    </button>
                    {mapPreviewNode.kind !== 'goal' && mapPreviewNode.kind !== 'explore' && statuses[mapPreviewNode.id] !== 'verified' && (
                      <button type="button" className="secondary" onClick={() => declare(mapPreviewNode.id)}>
                        {session.known.includes(mapPreviewNode.id) ? '取消跳过' : '标记已会'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {selectedEdge && (() => {
                const source = nodes.find(node => node.id === selectedEdge.source)!;
                const target = nodes.find(node => node.id === selectedEdge.target)!;
                return <div className="map-float-card map-edge-card" role="region" aria-label="关系说明">
                  <div className="map-float-head">
                    <span className="detail-status unknown">{relationLabels[selectedEdge.relation]}</span>
                    <button type="button" className="icon-button" aria-label="关闭" onClick={() => setSelectedEdge(null)}>
                      <X size={15} />
                    </button>
                  </div>
                  <h3 className="edge-heading">
                    <span>{source.title}</span><ArrowRight size={13} className="edge-arrow" /><span>{target.title}</span>
                  </h3>
                  <p>{selectedEdge.reason ?? source.reason}</p>
                  <div className="map-float-actions">
                    <button type="button" className="secondary" onClick={() => openNode(source.id)}>
                      <ArrowDownLeft size={13} /> 学 {source.title}
                    </button>
                    <button type="button" className="primary" onClick={() => openNode(target.id)}>
                      学 {target.title} <ArrowRight size={13} />
                    </button>
                  </div>
                </div>;
              })()}
            </div>
          </div>
        </div>
      )}
    </main>

    <dialog ref={goalDialog} className="dialog" aria-labelledby="setup-title">
      <div className="dialog-header">
        <h2 id="setup-title">示例与已会内容</h2>
        <button type="button" className="icon-button" aria-label="关闭设置" onClick={() => goalDialog.current?.close()}><X size={18} /></button>
      </div>
      <form onSubmit={saveSetup} className="setup-form">
        <fieldset>
          <legend>选择示例</legend>
          <div className="topic-options">{topicIds.map(id => <label key={id}>
            <input type="radio" name="topic" checked={draftTopicId === id} onChange={() => selectDraftTopic(id)} />
            {topics[id].name}
          </label>)}</div>
        </fieldset>
        <label htmlFor="goal-input">学习目标</label>
        <input id="goal-input" ref={goalField} required maxLength={65} value={draftGoal} aria-invalid={goalError ? true : undefined}
          aria-describedby="goal-help goal-error" onChange={event => { setDraftGoal(event.target.value); setGoalError(''); }} />
        <p id="goal-help">{topics[draftTopicId].criterion}</p>
        <p id="goal-error" className="form-error" role="status">{goalError}</p>
        <fieldset>
          <legend>我已经会（勾上后跳过）</legend>
          <div className="known-options">{topics[draftTopicId].nodes.filter(node => node.kind !== 'goal' && node.kind !== 'explore').map(node =>
            <label key={node.id}><input type="checkbox" checked={draftKnown.includes(node.id)} onChange={() => setDraftKnown(previous => toggle(previous, node.id))} /> {node.title}</label>,
          )}</div>
        </fieldset>
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={() => goalDialog.current?.close()}>取消</button>
          <button type="submit" className="primary">更新学习顺序 <ArrowRight size={15} /></button>
        </div>
      </form>
    </dialog>

    <dialog ref={evidenceDialog} className="dialog" aria-labelledby="evidence-title">
      <div className="dialog-header">
        <h2 id="evidence-title"><ListChecks size={18} /> 答题记录</h2>
        <button type="button" className="icon-button" aria-label="关闭答题记录" onClick={() => evidenceDialog.current?.close()}><X size={18} /></button>
      </div>
      <div className="evidence-body">
        {session.attempts.length === 0 && <p>完成第一次小测验后，作答和反馈会出现在这里。</p>}
        <ul>{[...session.attempts].reverse().map((attempt, index) => {
          const question = questionBank[attempt.nodeId][attempt.question];
          return <li key={index}><strong>{nodes.find(node => node.id === attempt.nodeId)?.title} · {attempt.passed ? '通过' : '待复测'}</strong>
            <p>{question.prompt}</p><p>作答 · {formatAnswer(attempt)}</p><p>{getDiagnosis(attempt)?.observation ?? question.feedback}</p>
            {attempt.routeChange && <p>剩余时间 {attempt.routeChange.before.join('–')} → {attempt.routeChange.after.join('–')} 分钟</p>}</li>;
        })}</ul>
      </div>
    </dialog>
  </div>;
}

function toggle(items: string[], id: string) {
  return items.includes(id) ? items.filter(item => item !== id) : [...items, id];
}
