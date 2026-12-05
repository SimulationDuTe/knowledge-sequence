import type { Cost, Dependency, KnowledgeNode, Status } from './knowledge.ts';
import { assertValidGraph } from './planner.ts';

export const maxCoreNodes = 12;
export const maxExploration = 6;
export const maxDepth = 2;

export type DynamicNode = KnowledgeNode & { costReason: string; depth: number };
export type DynamicGraph = {
  title: string;
  criterion: string;
  goalId: string;
  nodes: DynamicNode[];
  edges: Dependency[];
  knownMatches: { nodeId: string; excerpt: string }[];
};
export type Branch = { title: string; summary: string; reason: string; cost: Cost; costReason: string };
export type Probe = { prompt: string; criteria: string[]; phase: 'diagnosis' | 'retest' };
export type Review = {
  verdict: 'pass' | 'gap' | 'uncertain';
  modelUncertain?: boolean;
  barrier: '无' | '知识缺失' | '错误认知' | '关系缺失' | '抽象障碍' | '表达障碍' | '证据不足';
  feedback: string;
  repair: string;
  searchTerms: string;
  evidence: { criterion: string; met: boolean; quote: string }[];
};
export type DynamicAttempt = { probe: Probe; answer: string; review: Review };

export function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('需要结构化对象。');
  return value as Record<string, unknown>;
}
export function phrase(value: unknown, max: number, field: string) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new Error(`${field}缺失或长度超过 ${max} 字。`);
  return value.trim();
}
export function items(value: unknown, max: number, field: string) {
  if (!Array.isArray(value) || value.length > max) throw new Error(`${field}格式无效或数量超过 ${max}。`);
  return value as unknown[];
}
function id(value: unknown) {
  const name = phrase(value, 32, '节点标识');
  if (!/^[a-z][a-z0-9-]*$/.test(name) || name === 'constructor' || name === 'prototype') throw new Error('节点标识无效。');
  return name;
}
function range(value: unknown): Cost {
  const parts = items(value, 2, '学习成本');
  const [low, high] = parts;
  if (parts.length !== 2 || typeof low !== 'number' || typeof high !== 'number' || !Number.isInteger(low) ||
    !Number.isInteger(high) || low < 1 || high < low || high > 180) throw new Error('成本应为 1–180 分钟内的整数区间。');
  return [low, high];
}

export function normalized(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

function promptSkeleton(value: string) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/\d+(?:\.\d+)?/g, '#')
    .replace(/(?<![a-z0-9_])[a-z](?![a-z0-9_])/g, '@')
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function diceSimilarity(first: string, second: string) {
  const pair = (value: string) => {
    const chars = [...value];
    return new Set(chars.slice(1).map((char, index) => chars[index] + char));
  };
  const a = pair(first), b = pair(second);
  const shared = [...a].filter(value => b.has(value)).length;
  return (a.size + b.size) > 0 ? 2 * shared / (a.size + b.size) : 1;
}

export function independentPrompts(first: string, second: string) {
  // 加一段说明、换标点、微调措辞或只替换数字和字母编号，都不能算独立验证。
  return diceSimilarity(normalized(first), normalized(second)) < .84
    && diceSimilarity(promptSkeleton(first), promptSkeleton(second)) < .80;
}

function placeExploration(nodes: DynamicNode[], parent: DynamicNode) {
  const x = parent.position.x + 205;
  let y = parent.position.y + 126;
  // 在来源附近寻找一个空位，已有节点位置保持稳定。
  while (nodes.some(node => Math.abs(node.position.x - x) < 175 && Math.abs(node.position.y - y) < 118)) y += 126;
  return { x, y };
}

export function parseBranch(value: unknown): Branch {
  const item = object(value);
  const title = phrase(item.title, 56, '节点名称');
  if (!normalized(title)) throw new Error('节点名称无法识别。');
  return {
    title,
    summary: phrase(item.summary, 420, '节点解释'),
    reason: phrase(item.reason, 250, '关系理由'),
    cost: range(item.cost),
    costReason: phrase(item.costReason, 160, '估时依据'),
  };
}

export function confirmedKnown(graph: DynamicGraph, source: string) {
  // 只有用户原文直接说出这个概念时才自动剪枝。模型推测的近义关系由用户勾选确认。
  return [...new Set(graph.knownMatches.filter(match => {
    const node = graph.nodes.find(item => item.id === match.nodeId)!;
    const position = source.indexOf(match.excerpt);
    const clause = source.slice(0, position).split(/[，。；！？,;\n]/).at(-1) + match.excerpt;
    return position >= 0 && !/不会|不懂|不熟|没掌握|没有掌握|不太|不了解|不清楚|没学|没用过|不理解|分不清|刚接触|听说过|忘了/iu.test(clause)
      && normalized(match.excerpt).includes(normalized(node.title));
  }).map(match => match.nodeId))];
}

/** 验证模型的必修图，也用于复核浏览器送回的图。位置和关系可信度由程序定义。 */
export function validateDynamicGraph(value: unknown, knownText: string, withBranches = false): DynamicGraph {
  const data = object(value);
  const title = phrase(data.title, 80, '学习目标');
  const criterion = phrase(data.criterion, 260, '完成标准');
  const goalId = id(data.goalId);
  const nodes: DynamicNode[] = items(data.nodes, maxCoreNodes + (withBranches ? maxExploration : 0), '节点').map(raw => {
    const node = object(raw);
    const key = id(node.id);
    if (key === goalId) return {
      id: key, title, summary: criterion, kind: 'goal', english: '学习目标', reason: '用独立练习检验目标成果。',
      cost: [0, 0], costReason: '目标验证单列。', query: title, position: { x: 0, y: 0 }, depth: 0,
    };
    const branch = parseBranch(node);
    const exploration = withBranches && key.startsWith('explore-');
    if (key.startsWith('explore-') && !exploration) throw new Error('初始地图不能包含扩展节点标识。');
    const depth = exploration ? node.depth : 0;
    if (typeof depth !== 'number' || !Number.isInteger(depth) || depth < 0 || depth > maxDepth || (exploration && !depth)) throw new Error('探索深度超限。');
    return { id: key, ...branch, kind: exploration ? 'explore' : 'foundation', english: exploration ? '探索知识' : '前置知识',
      query: branch.title, depth, position: { x: 0, y: 0 } };
  });
  const byId = new Map(nodes.map(node => [node.id, node]));
  if (nodes.length < 2 || !byId.has(goalId) || nodes.filter(node => node.depth === 0).length > maxCoreNodes ||
    nodes.filter(node => node.depth > 0).length > maxExploration) throw new Error('地图需要一个目标和有限的前置知识。');
  const names = nodes.map(node => normalized(node.title));
  if (names.some(name => !name) || new Set(names).size !== names.length) throw new Error('节点名称重复或无法识别。');

  const groups = new Map<string, number>();
  const pairs = new Set<string>();
  const edges: Dependency[] = items(data.edges, 34, '关系').map(raw => {
    const edge = object(raw);
    const source = id(edge.source), target = id(edge.target);
    const relation = edge.relation;
    if (relation !== 'required' && relation !== 'alternative' && relation !== 'suggested' && !(withBranches && relation === 'related')) throw new Error('关系类型无效。');
    const key = `${source}:${target}`;
    const from = byId.get(source), to = byId.get(target);
    if (!from || !to || source === target || pairs.has(key)) throw new Error('包含未知、重复或自指关系。');
    pairs.add(key);
    if (relation !== 'related' && (from.depth || to.depth || source === goalId)) throw new Error('探索节点不能成为前置。');
    if (relation === 'related' && to.depth && from.depth >= to.depth) throw new Error('探索链接必须指向下一层或复用现有知识。');
    const group = relation === 'alternative' ? phrase(edge.group, 60, '替代组') : undefined;
    if (group) {
      const groupKey = `${target}:${group}`;
      groups.set(groupKey, (groups.get(groupKey) ?? 0) + 1);
    }
    return { source, target, relation, ...(group && { group }), reason: phrase(edge.reason, 250, '依赖理由') };
  });
  if ([...groups.values()].some(count => count < 2)) throw new Error('每个替代组至少需要两个选项。');
  assertValidGraph(nodes, edges);

  const required = edges.filter(edge => edge.relation === 'required' || edge.relation === 'alternative');
  const necessary = new Set([goalId]);
  const queue = [goalId];
  for (let i = 0; i < queue.length; i++) {
    for (const edge of required) if (edge.target === queue[i] && !necessary.has(edge.source)) {
      necessary.add(edge.source);
      queue.push(edge.source);
    }
  }
  if (queue.length < 2 || nodes.some(node => !necessary.has(node.id) &&
    !edges.some(edge => (edge.source === node.id || edge.target === node.id) && edge.relation !== 'required' && edge.relation !== 'alternative'))) {
    throw new Error('前置知识必须通向目标，其他节点需要说明关联。');
  }

  const knownMatches = items(data.knownMatches ?? [], maxCoreNodes, '已有知识匹配').map(raw => {
    const match = object(raw);
    const nodeId = id(match.nodeId);
    const excerpt = phrase(match.excerpt, 140, '自报依据');
    if (nodeId === goalId || !byId.has(nodeId) || !knownText.includes(excerpt)) throw new Error('已有知识缺少来自用户原文的自报依据。');
    return { nodeId, excerpt };
  });
  // 前置图经过判环后才做分层。已有位置在添加相关知识时保持稳定。
  const depthById = new Map<string, number>();
  const rank = (key: string): number => {
    if (depthById.has(key)) return depthById.get(key)!;
    const parents = required.filter(edge => edge.target === key);
    const depth = parents.length ? 1 + Math.max(...parents.map(edge => rank(edge.source))) : 0;
    depthById.set(key, depth);
    return depth;
  };
  const rows = new Map<number, number>();
  for (const node of nodes.filter(node => !node.depth)) {
    const column = rank(node.id);
    const row = rows.get(column) ?? 0;
    rows.set(column, row + 1);
    node.position = { x: column * 228, y: row * 126 };
  }
  const positioned = nodes.filter(node => !node.depth);
  for (const node of nodes.filter(node => node.depth).sort((a, b) => a.depth - b.depth)) {
    const parent = byId.get(edges.find(edge => edge.target === node.id && edge.relation === 'related')?.source ?? '');
    if (!parent) throw new Error('探索节点缺少来源。');
    node.position = placeExploration(positioned, parent);
    positioned.push(node);
  }
  return { title, criterion, goalId, nodes, edges, knownMatches };
}

export function addExploration(graph: DynamicGraph, from: string, branch: Branch): DynamicGraph {
  const parent = graph.nodes.find(node => node.id === from);
  if (!parent || parent.depth >= maxDepth) throw new Error('此节点已达到展开深度。');
  const existing = graph.nodes.find(node => normalized(node.title) === normalized(branch.title));
  const explored = graph.nodes.filter(node => node.depth > 0);
  if (!existing && explored.length >= maxExploration) throw new Error('地图已达到探索节点上限。');
  const target = existing?.id ?? `explore-${explored.length + 1}`;
  if (target === from || (existing?.depth && existing.depth <= parent.depth) ||
    graph.edges.some(edge => edge.source === from && edge.target === target)) return graph;
  if (graph.edges.length >= 34) throw new Error('地图已达到关系数量上限。');
  // 扩展只在这里新建关联边，模型给出的内容无法改变必修图。
  return {
    ...graph,
    nodes: existing ? graph.nodes : [...graph.nodes, {
      ...branch, id: target, kind: 'explore', english: '探索知识', query: branch.title, depth: parent.depth + 1,
      position: placeExploration(graph.nodes, parent),
    }],
    edges: [...graph.edges, { source: from, target, relation: 'related', reason: branch.reason }],
  };
}

/** 允许用户质疑并调整 AI 推断的必要/建议关系，校验通过后保留已有节点位置。 */
export function updateEdgeRelation(
  graph: DynamicGraph, source: string, target: string, relation: 'required' | 'suggested', knownText: string,
): DynamicGraph {
  const index = graph.edges.findIndex(edge => edge.source === source && edge.target === target);
  if (index < 0) throw new Error('未找到对应的依赖关系。');
  const current = graph.edges[index];
  if (current.relation !== 'required' && current.relation !== 'suggested') {
    throw new Error('仅支持调整必要前置与建议了解之间的关系类型。');
  }
  if (current.relation === relation) return graph;
  const edges = graph.edges.map((edge, i) => i === index ? { ...edge, relation } : edge);
  const validated = validateDynamicGraph({ ...graph, edges }, knownText, true);
  const positions = new Map(graph.nodes.map(node => [node.id, node.position]));
  return {
    ...validated,
    nodes: validated.nodes.map(node => ({ ...node, position: positions.get(node.id) ?? node.position })),
  };
}

export function dynamicStatuses(known: string[], attempts: Record<string, DynamicAttempt[]>): Record<string, Status> {
  const status: Record<string, Status> = Object.fromEntries(known.map(key => [key, 'declared']));
  for (const [key, list] of Object.entries(attempts)) {
    const last = list.at(-1);
    if (!last) continue;
    // 诊断答对只进入待验证，独立复测通过才剪去该节点。
    status[key] = last.review.verdict === 'pass' && last.probe.phase === 'retest' && list.length >= 2 &&
      independentPrompts(list.at(-2)!.probe.prompt, last.probe.prompt) &&
      last.probe.criteria.length === list.at(-2)!.probe.criteria.length &&
      last.probe.criteria.every((criterion, index) => normalized(criterion) === normalized(list.at(-2)!.probe.criteria[index]))
      ? 'verified' : last.review.verdict === 'gap' ? 'gap' : 'unknown';
  }
  return status;
}
