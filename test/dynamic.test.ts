import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addExploration, confirmedKnown, dynamicStatuses, independentPrompts, updateEdgeRelation, validateDynamicGraph, type DynamicAttempt } from '../src/dynamic.ts';
import { planRoute } from '../src/planner.ts';

const input = {
  title: '解释一段示例', criterion: '能用一个实例说明概念。', goalId: 'goal',
  nodes: [{ id: 'goal' }, { id: 'base', title: '基础', summary: '用于验证图结构的测试概念。',
    reason: '提供主目标所需概念。', cost: [4, 6], costReason: '解释和验证。' }],
  edges: [{ source: 'base', target: 'goal', relation: 'required', reason: '需要先掌握该定义。' }],
  knownMatches: [{ nodeId: 'base', excerpt: '我知道基础' }],
};
const known = '我知道基础。';
const branch = { title: '额外例子', summary: '用来对照的例子。', reason: '帮助巩固同一概念。', cost: [2, 5] as const, costReason: '阅读。' };

test('动态地图复用原规划器，已有知识必须与用户原文匹配', () => {
  const graph = validateDynamicGraph(input, known);
  assert.deepEqual(planRoute(graph.nodes, graph.edges, {}).cost, [4, 6]);
  assert.deepEqual(planRoute(graph.nodes, graph.edges, dynamicStatuses(['base'], {})).cost, [0, 0]);
  assert.deepEqual(confirmedKnown(graph, known), ['base']);
  assert.deepEqual(confirmedKnown(graph, '我不会，我知道基础'.replace('，', ' ')), []);
  const suggestion = validateDynamicGraph({ ...input, knownMatches: [{ nodeId: 'base', excerpt: '学过相关概念' }] }, '学过相关概念');
  assert.deepEqual(confirmedKnown(suggestion, '学过相关概念'), []);
  assert.throws(() => validateDynamicGraph(input, '仅了解别的概念'), /自报依据/);
  assert.throws(() => validateDynamicGraph({ ...input, edges: [
    { ...input.edges[0], relation: 'alternative', group: '单一选项' },
  ] }, known), /两个选项/);
  assert.throws(() => validateDynamicGraph({ ...input, edges: [
    { ...input.edges[0], source: 'missing' },
  ] }, known), /未知/);
});

test('动态扩展使用关联边、概念去重、路线不变，并限制递归深度', () => {
  const core = validateDynamicGraph(input, known);
  const first = addExploration(core, 'base', branch);
  assert.equal(first.edges.at(-1)?.relation, 'related');
  assert.equal(addExploration(first, 'base', { ...branch, title: '额外 例子' }), first);
  assert.deepEqual(planRoute(first.nodes, first.edges, {}), planRoute(core.nodes, core.edges, {}));
  const second = addExploration(first, 'explore-1', { ...branch, title: '第二层例子' });
  assert.throws(() => addExploration(second, 'explore-2', { ...branch, title: '第三层' }), /深度/);
  assert.throws(() => validateDynamicGraph({ ...first, edges: first.edges.map(edge =>
    edge.relation === 'related' ? { ...edge, relation: 'required' } : edge) }, known, true), /探索节点/);
});

test('答对诊断题保持待验证，独立复测通过才记录已验证', () => {
  const attempt: DynamicAttempt = {
    probe: { prompt: '解释场景甲。', criteria: ['解释概念', '说出应用'], phase: 'diagnosis' },
    answer: '这是一个概念……', review: { verdict: 'pass', barrier: '证据不足', repair: '继续应用。',
      feedback: '通过此题。', searchTerms: '概念应用', evidence: [] },
  };
  assert.equal(dynamicStatuses([], { base: [attempt] }).base, 'unknown');
  const repeat: DynamicAttempt = { ...attempt, probe: { ...attempt.probe, phase: 'retest' } };
  assert.equal(dynamicStatuses([], { base: [attempt, repeat] }).base, 'unknown');
  const fresh: DynamicAttempt = { ...repeat, probe: { ...repeat.probe, prompt: '预测一个新情形的结果。' } };
  assert.equal(dynamicStatuses([], { base: [attempt, fresh] }).base, 'verified');
  const substituted: DynamicAttempt = { ...fresh, probe: { ...fresh.probe, criteria: ['另一概念', '另一要求'] } };
  assert.equal(dynamicStatuses([], { base: [attempt, substituted] }).base, 'unknown');
  assert.equal(dynamicStatuses(['base'], { base: [attempt, { ...fresh, review: { ...fresh.review, verdict: 'uncertain' } }] }).base, 'unknown');
});

test('换数字或编号的伪复测会被拦截，非掌握表述不会自动剪枝', () => {
  const original = '客户 A 有 2 笔订单，客户 B 没有订单。计算结果行数，说明为什么应使用订单主键计算订单数量。';
  const swappedNumbers = '客户 X 有 5 笔订单，客户 Y 有 0 笔订单。计算结果行数，说明为什么应使用订单主键计算订单数量。';
  const distinctScenario = '仓库报表显示商品 X 有三笔入库记录，商品 Y 只有出库记录。把商品表与入库记录做左连接后，有几行？说明用计数汇总时两种结果为何不同。';
  assert.equal(independentPrompts(original, swappedNumbers), false);
  assert.equal(independentPrompts(original, distinctScenario), true);

  const graph = validateDynamicGraph({
    ...input,
    knownMatches: [{ nodeId: 'base', excerpt: '我只是听说过基础' }],
  }, '我只是听说过基础，还没用过。');
  assert.deepEqual(confirmedKnown(graph, '我只是听说过基础，还没用过。'), []);
});

test('用户可质疑并调整必要/建议依赖，非法修改被拒绝且保留节点位置', () => {
  const multi = validateDynamicGraph({
    title: '解释左连接与计数', criterion: '计算左连接行数与非空计数。', goalId: 'goal',
    nodes: [
      { id: 'goal' },
      { id: 'join', title: '左连接匹配', summary: '保留左表所有行。', reason: '基础语义。', cost: [5, 10], costReason: '概念与练习。' },
      { id: 'extra', title: '执行计划排查', summary: '查看查询计划。', reason: '辅助排查。', cost: [8, 12], costReason: '阅读示例。' },
    ],
    edges: [
      { source: 'join', target: 'goal', relation: 'required', reason: '必须掌握左连接行为。' },
      { source: 'extra', target: 'goal', relation: 'required', reason: 'AI 暂定为必要。' },
    ],
    knownMatches: [],
  }, '');
  assert.deepEqual(planRoute(multi.nodes, multi.edges, {}).cost, [13, 22]);
  const downgraded = updateEdgeRelation(multi, 'extra', 'goal', 'suggested', '');
  assert.deepEqual(planRoute(downgraded.nodes, downgraded.edges, {}).cost, [5, 10]);
  assert.deepEqual(
    downgraded.nodes.find(item => item.id === 'extra')?.position,
    multi.nodes.find(item => item.id === 'extra')?.position,
  );
  // 唯一通向目标的必要前置不可降级为建议。
  assert.throws(() => updateEdgeRelation(downgraded, 'join', 'goal', 'suggested', ''), /通向目标/);
  const upgraded = updateEdgeRelation(downgraded, 'extra', 'goal', 'required', '');
  assert.deepEqual(planRoute(upgraded.nodes, upgraded.edges, {}).cost, [13, 22]);
});
