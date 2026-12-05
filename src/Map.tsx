import {
  Background, BackgroundVariant, Handle, MarkerType, Position, ReactFlow,
  ReactFlowProvider, useReactFlow, type Edge, type Node, type NodeProps, type ReactFlowInstance,
} from '@xyflow/react';
import {
  ArrowDownLeft, Check, CircleAlert, Flag, GitBranch, LockKeyhole, Maximize, Minus, Plus, Search, X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dependency, KnowledgeNode, Status } from './knowledge.ts';
import { relationLabels } from './knowledge.ts';
import type { planRoute } from './planner.ts';
import '@xyflow/react/dist/style.css';

type View = 'route' | 'all' | 'gaps' | 'explore';
const views: [View, string][] = [['route', '推荐路线'], ['all', '全部'], ['gaps', '待补习'], ['explore', '延伸']];

const SCALE_X = 1.08;
const SCALE_Y = 1.12;
const CARD_W = 188;
const CARD_H = 82;
const scaledPos = (pos: { x: number; y: number }) => ({ x: Math.round(pos.x * SCALE_X), y: Math.round(pos.y * SCALE_Y) });

type MapNode = Node<{
  knowledge: KnowledgeNode;
  status: Status;
  selected: boolean;
  next: boolean;
  blocked: boolean;
  muted: boolean;
  hoverDim: boolean;
  hoverFocus: boolean;
  outgoing: boolean;
  suggestedOnly: boolean;
  fresh: boolean;
  justUnlocked: boolean;
  justVerified: boolean;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
}>;

function KnowledgeCard({ data }: NodeProps<MapNode>) {
  const {
    knowledge, status, selected, next, blocked, muted, hoverDim, hoverFocus, outgoing, suggestedOnly,
    fresh, justUnlocked, justVerified, onSelect, onHover,
  } = data;
  const goal = knowledge.kind === 'goal';
  const explore = knowledge.kind === 'explore';

  let stateText = '待学习';
  let stateClass: string = status;
  if (goal) {
    stateText = status === 'verified' ? '已达成' : blocked ? '最终目标' : '可检验目标';
    stateClass = status === 'verified' ? 'verified' : 'goal';
  } else if (status === 'verified') {
    stateText = '已学会';
  } else if (status === 'declared') {
    stateText = '已跳过';
  } else if (status === 'gap') {
    stateText = '需补习';
  } else if (next) {
    stateText = '建议先学';
    stateClass = 'next';
  } else if (explore) {
    stateText = '延伸内容';
    stateClass = 'explore';
  } else if (suggestedOnly) {
    stateText = '选修了解';
    stateClass = 'optional';
  } else if (blocked) {
    stateText = '待解锁';
    stateClass = 'locked';
  }

  return <>
    <Handle type="target" position={Position.Left} />
    <button
      type="button"
      aria-pressed={selected}
      data-status={status}
      data-next={next || undefined}
      data-gap={status === 'gap' || undefined}
      data-blocked={(blocked && status === 'unknown' && !goal) || undefined}
      data-explore={explore || undefined}
      data-suggested={suggestedOnly || undefined}
      data-fresh={fresh || undefined}
      data-unlocked={justUnlocked || undefined}
      data-just-verified={justVerified || undefined}
      data-hover-focus={hoverFocus || undefined}
      className={`map-node nodrag ${goal ? 'map-node-goal' : ''} ${muted || hoverDim ? 'map-node-muted' : ''} ${hoverDim ? 'map-node-dimmed' : ''}`}
      onClick={() => onSelect(knowledge.id)}
      onMouseEnter={() => onHover(knowledge.id)}
      onMouseLeave={() => onHover(null)}
    >
      <strong>{knowledge.title}</strong>
      <span className="map-node-foot">
        <span className={`node-state ${stateClass}`}>
          {goal && status !== 'verified' ? <Flag size={11} strokeWidth={2.2} />
            : status === 'verified' || status === 'declared' ? <Check size={11} strokeWidth={2.5} />
              : status === 'gap' ? <CircleAlert size={11} strokeWidth={2.2} />
                : explore ? <GitBranch size={11} strokeWidth={2.1} />
                  : blocked && status === 'unknown' ? <LockKeyhole size={11} strokeWidth={2} />
                    : <i className="state-dot" aria-hidden="true" />}
          {stateText}
        </span>
        {!goal && <span className="node-cost">{knowledge.cost.join('–')} 分钟</span>}
      </span>
    </button>
    <Handle type="source" position={Position.Right} style={goal && !outgoing ? { opacity: 0 } : undefined} />
  </>;
}

const nodeTypes = { knowledge: KnowledgeCard };

interface MapProps {
  nodes: KnowledgeNode[];
  dependencies: Dependency[];
  goalId: string;
  lanes: string[];
  statuses: Record<string, Status>;
  selectedId: string | null;
  selectedEdge: Dependency | null;
  plan: ReturnType<typeof planRoute>;
  onSelect: (id: string) => void;
  onSelectEdge: (edge: Dependency) => void;
  locator: { id: string; revision: number } | null;
}

export function KnowledgeMap(props: MapProps) {
  return <ReactFlowProvider><Board {...props} /></ReactFlowProvider>;
}

function Board({ nodes, dependencies, goalId, lanes, statuses, selectedId, selectedEdge, plan, onSelect, onSelectEdge, locator }: MapProps) {
  const [view, setView] = useState<View>('route');
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [scale, setScale] = useState(100);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set());
  const [unlockedIds, setUnlockedIds] = useState<Set<string>>(() => new Set());
  const [verifiedIds, setVerifiedIds] = useState<Set<string>>(() => new Set());
  const searchInput = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const lastLocation = useRef<{ id: string; revision: number } | null>(null);
  const prevNodeIds = useRef<Set<string>>(new Set(nodes.map(node => node.id)));
  const prevReady = useRef<Set<string>>(new Set(plan.ready));
  const prevStatuses = useRef<Record<string, Status>>(statuses);
  const { fitView, setCenter, getZoom, flowToScreenPosition, zoomIn, zoomOut } = useReactFlow();
  const compact = !lanes.length && window.matchMedia('(max-width: 710px)').matches;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === '/') {
        event.preventDefault();
        setSearching(true);
      } else if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        void fitView({ padding: .1, maxZoom: 1.1, duration: 190 });
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fitView]);

  const hoverNeighborhood = useMemo(() => {
    if (!hoveredId) return null;
    const relatedNodes = new Set<string>([hoveredId]);
    const relatedEdges = new Set<string>();
    for (const edge of dependencies) {
      if (edge.source === hoveredId || edge.target === hoveredId) {
        relatedNodes.add(edge.source);
        relatedNodes.add(edge.target);
        relatedEdges.add(`${edge.source}->${edge.target}`);
      }
    }
    return { relatedNodes, relatedEdges };
  }, [hoveredId, dependencies]);

  useEffect(() => {
    const nextNodeSet = new Set(nodes.map(node => node.id));
    const added = nodes.filter(node => !prevNodeIds.current.has(node.id)).map(node => node.id);
    const nextReadySet = new Set(plan.ready);
    const newlyUnlocked = plan.ready.filter(id => !prevReady.current.has(id) && prevNodeIds.current.has(id));
    const newlyVerified = Object.entries(statuses)
      .filter(([id, state]) => state === 'verified' && prevStatuses.current[id] !== 'verified')
      .map(([id]) => id);

    prevNodeIds.current = nextNodeSet;
    prevReady.current = nextReadySet;
    prevStatuses.current = statuses;

    if (!added.length && !newlyUnlocked.length && !newlyVerified.length) return;
    if (added.length) setFreshIds(new Set(added));
    if (newlyUnlocked.length) setUnlockedIds(new Set(newlyUnlocked));
    if (newlyVerified.length) setVerifiedIds(new Set(newlyVerified));
    const timer = window.setTimeout(() => {
      if (added.length) setFreshIds(new Set());
      if (newlyUnlocked.length) setUnlockedIds(new Set());
      if (newlyVerified.length) setVerifiedIds(new Set());
    }, 950);
    return () => window.clearTimeout(timer);
  }, [nodes, plan.ready, statuses]);

  const requiredNodeIds = useMemo(() => {
    const set = new Set<string>([goalId]);
    for (const edge of dependencies) {
      if (edge.relation === 'required' || edge.relation === 'alternative') {
        set.add(edge.source);
        set.add(edge.target);
      }
    }
    return set;
  }, [dependencies, goalId]);

  const graphNodes = useMemo<MapNode[]>(() => nodes.map(knowledge => ({
    id: knowledge.id,
    type: 'knowledge',
    initialWidth: CARD_W,
    initialHeight: CARD_H,
    position: scaledPos(knowledge.position),
    data: {
      knowledge,
      status: statuses[knowledge.id] ?? 'unknown',
      selected: selectedId === knowledge.id,
      outgoing: dependencies.some(edge => edge.source === knowledge.id),
      suggestedOnly: knowledge.kind !== 'goal' && knowledge.kind !== 'explore' && !requiredNodeIds.has(knowledge.id),
      next: plan.nextId === knowledge.id && statuses[goalId] !== 'verified',
      blocked: (knowledge.id === goalId || plan.remaining.has(knowledge.id)) && !plan.ready.includes(knowledge.id),
      muted: view === 'route' && !plan.remaining.has(knowledge.id) && knowledge.id !== goalId
        || view === 'gaps' && !plan.remaining.has(knowledge.id)
        || view === 'explore' && knowledge.kind !== 'explore',
      hoverDim: Boolean(hoverNeighborhood && !hoverNeighborhood.relatedNodes.has(knowledge.id)),
      hoverFocus: Boolean(hoverNeighborhood && hoverNeighborhood.relatedNodes.has(knowledge.id) && knowledge.id !== hoveredId),
      fresh: freshIds.has(knowledge.id),
      justUnlocked: unlockedIds.has(knowledge.id),
      justVerified: verifiedIds.has(knowledge.id),
      onSelect,
      onHover: setHoveredId,
    },
  })), [nodes, statuses, selectedId, plan, view, onSelect, goalId, dependencies, requiredNodeIds, freshIds, unlockedIds, verifiedIds, hoverNeighborhood, hoveredId]);

  const graphEdges = useMemo<Edge[]>(() => dependencies.map(edge => {
    const id = `${edge.source}->${edge.target}`;
    const onRoute = plan.routeEdges.has(id);
    const hoverLinked = Boolean(hoverNeighborhood?.relatedEdges.has(id));
    const hoverFade = Boolean(hoverNeighborhood && !hoverLinked);
    const highlight = (view === 'route' || view === 'all') && onRoute;
    const hasGap = statuses[edge.source] === 'gap' && onRoute;
    const selected = edge === selectedEdge;
    const isAlt = edge.relation === 'alternative';
    const isOptional = edge.relation === 'suggested' || edge.relation === 'related';
    const fade = hoverFade
      || (view === 'route' && !onRoute)
      || (view === 'gaps' && !onRoute)
      || (view === 'explore' && (edge.relation === 'required' || isAlt));
    const color = hoverFade
      ? '#e2e5df'
      : hasGap
        ? '#d94f38'
        : selected || hoverLinked
          ? '#0d9468'
          : highlight
            ? '#0d9468'
            : fade
              ? '#d8dcd5'
              : isAlt
                ? '#7460a8'
                : isOptional
                  ? '#b8a995'
                  : '#b8c0b8';
    const strokeDasharray = hasGap
      ? '6 4'
      : isAlt
        ? '6 4'
        : isOptional
          ? '3 4'
          : undefined;
    return {
      id, source: edge.source, target: edge.target, type: 'smoothstep',
      pathOptions: { offset: 18, borderRadius: 12 },
      className: `${highlight ? 'route-edge' : ''} ${hasGap ? 'gap-edge' : ''} ${selected || hoverLinked ? 'selected-edge' : ''}`.trim(),
      markerEnd: { type: MarkerType.ArrowClosed, color, width: highlight || hasGap || selected || hoverLinked ? 14 : 12, height: highlight || hasGap || selected || hoverLinked ? 14 : 12 },
      style: {
        stroke: color,
        strokeWidth: selected || hoverLinked ? 2.4 : hasGap ? 2.2 : highlight ? 2.1 : isAlt ? 1.5 : 1.25,
        strokeDasharray,
      },
      ariaLabel: relationLabels[edge.relation],
      data: { dependency: edge },
    };
  }), [dependencies, plan.routeEdges, view, selectedEdge, statuses, hoverNeighborhood]);

  useEffect(() => {
    if (searching) searchInput.current?.focus();
  }, [searching]);

  function initializeMap(flow: ReactFlowInstance<MapNode>) {
    const first = nodes.find(node => node.id === plan.nextId);
    if (first && compact) {
      const pos = scaledPos(first.position);
      void flow.setCenter(pos.x + CARD_W / 2, pos.y + CARD_H / 2, { zoom: .9 }).then(() => setScale(90));
    }
  }

  const showNode = useCallback((node: KnowledgeNode) => {
    const pos = scaledPos(node.position);
    const currentZoom = getZoom();
    const point = flowToScreenPosition(pos);
    const bounds = canvas.current?.getBoundingClientRect();
    if (bounds && currentZoom >= .72 && point.x > bounds.left + 16 && point.y > bounds.top + 56
      && point.x + CARD_W * currentZoom < bounds.right - 16 && point.y + CARD_H * currentZoom < bounds.bottom - 88) return;
    const zoom = Math.max(currentZoom, .86);
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 210;
    void setCenter(pos.x + CARD_W / 2, pos.y + CARD_H / 2, { zoom, duration });
    setScale(Math.round(zoom * 100));
  }, [flowToScreenPosition, getZoom, setCenter]);

  useEffect(() => {
    if (!locator || locator === lastLocation.current) return;
    const match = nodes.find(node => node.id === locator.id);
    if (match) {
      lastLocation.current = locator;
      showNode(match);
    }
  }, [locator, nodes, showNode]);

  function closeSearch() {
    setSearching(false);
    setQuery('');
    searchButton.current?.focus();
  }

  const matches = nodes.filter(node => `${node.title} ${node.english}`.toLowerCase().includes(query.trim().toLowerCase()));

  return <section className="map-panel" aria-labelledby="map-title">
    <h2 id="map-title" className="visually-hidden">学习地图</h2>
    <div className="map-surface" ref={canvas}>
      <div className="map-hud-top">
        <div className="map-hud-group">
          <div className="view-switch" aria-label="地图视图">
            {views.map(([id, label]) => <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}
          </div>
          <div className="search-control">
            <button className="icon-button hud-search-btn" ref={searchButton} type="button" aria-label="搜索节点" aria-expanded={searching}
              aria-controls={searching ? 'node-search' : undefined} onClick={() => searching ? closeSearch() : setSearching(true)}>
              <Search size={14} />
            </button>
            {searching && <div id="node-search" className="search-popover" onKeyDown={event => { if (event.key === 'Escape') closeSearch(); }}>
              <label className="visually-hidden" htmlFor="node-query">搜索知识点</label>
              <div className="search-field">
                <input id="node-query" ref={searchInput} placeholder="搜一个知识点…" value={query} onChange={event => setQuery(event.target.value)} />
                <button type="button" className="icon-button" onClick={closeSearch} aria-label="关闭搜索"><X size={14} /></button>
              </div>
              <ul>
                {matches.map(node => <li key={node.id}><button type="button" onClick={() => {
                  closeSearch();
                  onSelect(node.id);
                  showNode(node);
                }}>{node.title} <ArrowDownLeft size={13} /></button></li>)}
                {!matches.length && <li className="empty-search">没有找到相关知识点</li>}
              </ul>
            </div>}
          </div>
        </div>
      </div>

      {lanes.length > 0 && <div className="map-lanes" aria-hidden="true">{lanes.map(lane => <span key={lane}>{lane}</span>)}</div>}

      <ReactFlow
        nodes={graphNodes} edges={graphEdges} nodeTypes={nodeTypes} fitView={!compact} onInit={initializeMap}
        fitViewOptions={{ padding: .1, maxZoom: lanes.length ? 1.1 : 1.05 }}
        minZoom={lanes.length ? .24 : .16} maxZoom={1.7} nodesDraggable={false} nodesConnectable={false} nodesFocusable={false}
        elementsSelectable={false} zoomOnDoubleClick={false} onMoveEnd={(_, viewport) => setScale(Math.round(viewport.zoom * 100))}
        onEdgeClick={(_, edge) => onSelectEdge(edge.data?.dependency as Dependency)}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.1} color="#d6dad4" />
      </ReactFlow>

      <div className="map-legend" aria-label="路线说明">
        <span><i className="legend-line active" /> 推荐路线</span>
        {nodes.some(node => statuses[node.id] === 'gap' && plan.remaining.has(node.id)) &&
          <span><i className="legend-line gap" /> 需补习</span>}
        <span><i className="legend-line dashed" /> 选修与延伸</span>
      </div>

      <div className="zoom-controls" aria-label="地图缩放">
        <button type="button" aria-label="缩小" title="缩小" onClick={() => void zoomOut({ duration: 150 })}><Minus size={14} /></button>
        <span aria-label={`缩放 ${scale}%`}>{scale}%</span>
        <button type="button" aria-label="放大" title="放大" onClick={() => void zoomIn({ duration: 150 })}><Plus size={14} /></button>
        <button type="button" className="fit-button" aria-label="看全图" title="看全图" onClick={() => void fitView({ padding: .1, maxZoom: 1.1, duration: 190 })}><Maximize size={13} /></button>
      </div>
    </div>
  </section>;
}
