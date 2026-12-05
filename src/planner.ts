import type { Attempt, Cost, Dependency, KnowledgeNode, Status } from './knowledge.ts';
import { questionBank } from './topics.ts';

export function getStatuses(known: string[], attempts: Attempt[], goalId = 'goal'): Record<string, Status> {
  const statuses: Record<string, Status> = Object.fromEntries(known.map(id => [id, 'declared']));
  const goalAnswers = new Map<number, boolean>();
  // 自报影响当前路线。已提交的测验保留为证据，并以最近一次测验反映当前状态。
  for (const attempt of attempts) {
    if (attempt.nodeId === goalId) {
      goalAnswers.set(attempt.question, attempt.passed);
      continue;
    }
    statuses[attempt.nodeId] = attempt.passed ? 'verified' : 'gap';
  }
  // 所有目标题都通过，才将整个目标标为已验证。
  if (goalAnswers.size) {
    statuses[goalId] = questionBank[goalId].every((_, index) => goalAnswers.get(index) === true) ? 'verified'
      : [...goalAnswers.values()].includes(false) ? 'gap' : 'unknown';
  }
  return statuses;
}

export function isSatisfied(status: Status | undefined) {
  return status === 'verified' || status === 'declared';
}

const affectsPlan = (edge: Dependency) => edge.relation === 'required' || edge.relation === 'alternative';

/** 接收图数据时调用一次。拒绝悬空引用、重复 ID、缺失组别和前置环。 */
export function assertValidGraph(nodes: KnowledgeNode[], edges: Dependency[]) {
  const ids = new Set(nodes.map(node => node.id));
  if (ids.size !== nodes.length) throw new Error('知识节点 ID 重复。');
  const incoming = new Map<string, string[]>();

  for (const edge of edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) throw new Error('关系引用了不存在的知识节点。');
    if (edge.relation === 'alternative' && !edge.group) throw new Error('替代路径缺少所属分组。');
    if (!affectsPlan(edge)) continue;
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge.source]);
  }

  const complete = new Set<string>();
  const active = new Set<string>();
  function visit(id: string) {
    if (complete.has(id)) return;
    if (active.has(id)) throw new Error('前置知识中存在循环依赖。');
    active.add(id);
    for (const source of incoming.get(id) ?? []) visit(source);
    active.delete(id);
    complete.add(id);
  }
  for (const id of ids) visit(id);
}

export function planRoute(
  nodes: KnowledgeNode[], edges: Dependency[], statuses: Record<string, Status>, goalId = 'goal',
) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const incoming = new Map<string, Dependency[]>();
  for (const edge of edges.filter(affectsPlan)) {
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge]);
  }

  function total(ids: Iterable<string>): Cost {
    let low = 0;
    let high = 0;
    for (const id of ids) {
      const [min, max] = byId.get(id)!.cost;
      low += min;
      high += max;
    }
    return [low, high];
  }

  const routeEdges = new Set<string>();
  const remaining = new Set<string>();
  type Choice = { target: string; group: string; source: string; basis: 'satisfied' | 'cost' };
  const choices = new Map<string, Choice>();
  const orderKey = (edge: Dependency) => `${edge.source}->${edge.target}`;

  function visit(id: string, selected: Set<string>, selectedEdges: Set<string>, selectedChoices: Map<string, Choice>) {
    // 已满足的节点在这里截断回溯。其他分支仍可以把共用的前置知识纳入路线。
    if (isSatisfied(statuses[id]) || selected.has(id)) return;
    const parents = incoming.get(id) ?? [];
    const groups = new Map<string, Dependency[]>();
    for (const edge of parents) {
      if (edge.relation === 'required') {
        visit(edge.source, selected, selectedEdges, selectedChoices);
        if (!isSatisfied(statuses[edge.source])) selectedEdges.add(orderKey(edge));
      } else {
        groups.set(edge.group!, [...(groups.get(edge.group!) ?? []), edge]);
      }
    }
    for (const [group, alternatives] of groups) {
      const key = `${id}:${group}`;
      const alreadyKnown = alternatives.find(edge => isSatisfied(statuses[edge.source]));
      if (alreadyKnown) {
        selectedChoices.set(key, { target: id, group, source: alreadyKnown.source, basis: 'satisfied' });
        continue;
      }
      const candidates = alternatives.map(edge => {
        const seen = new Set(selected);
        const links = new Set<string>();
        const branchChoices = new Map<string, Choice>();
        visit(edge.source, seen, links, branchChoices);
        const extra = [...seen].filter(source => !selected.has(source));
        return { edge, extra, links, branchChoices, cost: total(extra) };
      });
      // 比较剩余知识的增量成本，优先采用较低的时间上界。
      candidates.sort((a, b) =>
        a.cost[1] - b.cost[1] || a.cost[0] - b.cost[0] || a.edge.source.localeCompare(b.edge.source));
      const chosen = candidates[0];
      for (const source of chosen.extra) selected.add(source);
      for (const link of chosen.links) selectedEdges.add(link);
      // 候选路线会各自递归。界面只解释真正采用这一支时做出的选择。
      for (const [branchKey, decision] of chosen.branchChoices) selectedChoices.set(branchKey, decision);
      selectedEdges.add(orderKey(chosen.edge));
      selectedChoices.set(key, { target: id, group, source: chosen.edge.source, basis: 'cost' });
    }
    selected.add(id);
  }

  // 从目标的前置开始，目标验证独立于学习路线和节点估时。
  visit(goalId, remaining, routeEdges, choices);
  remaining.delete(goalId);
  const ordered = [...remaining];
  // 一条选中的前置边仍指向该节点时，它还不能开始。并行可学的节点可以同时就绪。
  const blocked = new Set(edges.filter(edge => routeEdges.has(orderKey(edge))).map(edge => edge.target));
  const ready = ordered.filter(id => !blocked.has(id));
  if (!ordered.length && !isSatisfied(statuses[goalId])) ready.push(goalId);
  return { ordered, remaining, routeEdges, ready, choices: [...choices.values()], cost: total(ordered), nextId: ready[0] ?? goalId };
}
