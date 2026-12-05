import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultKnown, dependencies, knowledge, parallelResultNode, questions, type KnowledgeNode } from '../src/knowledge.ts';
import { assertValidGraph, getStatuses, planRoute } from '../src/planner.ts';
import { getDiagnosis, gradeAnswer } from '../src/diagnostics.ts';
import { questionBank, topics } from '../src/topics.ts';

test('已知背景决定推荐路线，撤回后重新纳入仍有必要的节点', () => {
  const starting = planRoute(knowledge, dependencies, getStatuses(defaultKnown, []));
  assert.deepEqual(starting.ordered, ['result', 'state']);
  assert.deepEqual(starting.cost, [14, 22]);

  const noExecution = planRoute(knowledge, dependencies, getStatuses(['http', 'tool-call'], []));
  assert.deepEqual(noExecution.ordered, ['execution', 'result', 'state']);
  assert.deepEqual(noExecution.cost, [20, 32]);
});

test('错题保留理解缺口，复测通过才解锁下一个节点', () => {
  const wrong = { nodeId: 'result', question: 0, answer: 0, passed: false };
  const right = { nodeId: 'result', question: 1, answer: 2, passed: true };

  let statuses = getStatuses(defaultKnown, [wrong]);
  assert.equal(statuses.result, 'gap');
  const blocked = planRoute(knowledge, dependencies, statuses);
  assert.equal(blocked.nextId, 'result');
  assert.deepEqual(blocked.ready, ['result']);

  statuses = getStatuses(defaultKnown, [wrong, right]);
  const plan = planRoute(knowledge, dependencies, statuses);
  assert.equal(statuses.result, 'verified');
  assert.equal(plan.nextId, 'state');
  assert.deepEqual(plan.cost, [6, 10]);
  assert.equal(plan.routeEdges.has('result->state'), false);
  assert.deepEqual(plan.ready, ['state']);
});

test('探索分支不会改变路线和成本', () => {
  const statuses = getStatuses(defaultKnown, []);
  const plan = planRoute(knowledge, dependencies, statuses);
  const explored = planRoute([...knowledge, parallelResultNode], [
    ...dependencies, { source: 'result', target: parallelResultNode.id, relation: 'related' },
  ], statuses);
  assert.deepEqual(explored, plan);
});

test('替代组使用增量成本，共用前置只计一次', () => {
  const template = knowledge[0];
  const nodes: KnowledgeNode[] = [
    { ...template, id: 'p', cost: [5, 10] },
    { ...template, id: 'a', cost: [10, 15] },
    { ...template, id: 'b', cost: [10, 15] },
    { ...template, id: 'c', cost: [5, 10] },
    { ...template, id: 'd', cost: [10, 20] },
    { ...template, id: 'goal', cost: [0, 0] },
  ];
  const rules = [
    { source: 'p', target: 'a', relation: 'required' },
    { source: 'p', target: 'b', relation: 'required' },
    { source: 'a', target: 'goal', relation: 'required' },
    { source: 'b', target: 'goal', relation: 'required' },
    { source: 'c', target: 'goal', relation: 'alternative', group: 'one' },
    { source: 'd', target: 'goal', relation: 'alternative', group: 'one' },
  ] as const;
  const edges = [...rules];
  assertValidGraph(nodes, edges);
  assert.deepEqual(planRoute(nodes, edges, {}).ordered, ['p', 'a', 'b', 'c']);
  assert.deepEqual(planRoute(nodes, edges, {}).cost, [30, 50]);
  assert.deepEqual(planRoute(nodes, edges, { d: 'declared' }).cost, [25, 40]);
});

test('前置环与悬空引用在输入边界被拒绝', () => {
  assert.throws(() => assertValidGraph(knowledge, [
    ...dependencies, { source: 'goal', target: 'result', relation: 'required' },
  ]), /循环依赖/);
  assert.throws(() => assertValidGraph(knowledge, [
    ...dependencies, { source: 'missing', target: 'result', relation: 'required' },
  ]), /不存在/);
});

test('目标验证等待全部场景通过', () => {
  const answers = questions.goal.map(({ correct }, question) => ({ nodeId: 'goal', question, answer: correct, passed: true }));
  assert.equal(getStatuses([], answers.slice(0, -1)).goal, 'unknown');
  assert.equal(getStatuses([], answers).goal, 'verified');
});

test('结果回填的不同错误分别给出能修正该误解的反馈', () => {
  const common = { nodeId: 'result', question: 0, passed: false };
  assert.match(getDiagnosis({ ...common, answer: 0 })!.observation, /call_12/);
  assert.match(getDiagnosis({ ...common, answer: 2 })!.title, /用户输入/);
  assert.equal(getDiagnosis({ ...common, answer: 1, passed: true }), undefined);
});

test('目标流程排序要求每一步顺序完整且正确', () => {
  const question = questions.goal[2];
  assert.equal(gradeAnswer(question, [1, 3, 2, 0]), true);
  assert.equal(gradeAnswer(question, [1, 2, 3, 0]), false);
  assert.equal(gradeAnswer(question, [1, 3, 2]), false);
});

test('Python 场景采用一条可达的收集结果路线，并说明替代选择', () => {
  const { nodes, edges, goalId, known } = topics.asyncio;
  assertValidGraph(nodes, edges);
  const starting = planRoute(nodes, edges, getStatuses(known, [], goalId), goalId);
  assert.deepEqual(starting.cost, [23, 34]);
  assert.deepEqual(starting.ready, ['async-await', 'async-task', 'async-gather']);
  assert.equal(starting.choices[0].source, 'async-gather');
  assert.equal(starting.choices[0].basis, 'cost');

  const reused = planRoute(nodes, edges, getStatuses([...known, 'async-group'], [], goalId), goalId);
  assert.deepEqual(reused.cost, [18, 27]);
  assert.equal(reused.remaining.has('async-gather'), false);
  assert.deepEqual(reused.choices, [{
    target: goalId, group: '成功结果收集', source: 'async-group', basis: 'satisfied',
  }]);
});

test('第二个目标使用自己的完成标准，两条必要前置都满足后才解锁运行预测', () => {
  const { nodes, edges, goalId, known } = topics.asyncio;
  const attempts = ['async-await', 'async-task'].map(nodeId => ({
    nodeId, question: 0, answer: questionBank[nodeId][0].correct, passed: true,
  }));
  const partial = planRoute(nodes, edges, getStatuses(known, attempts.slice(0, 1), goalId), goalId);
  assert.equal(partial.ready.includes('async-compare'), false);
  const resolved = planRoute(nodes, edges, getStatuses(known, attempts, goalId), goalId);
  assert.equal(resolved.ready.includes('async-compare'), true);
  const oneGoalAnswer = { nodeId: goalId, question: 0, answer: 0, passed: true };
  assert.equal(getStatuses(known, [oneGoalAnswer], goalId)[goalId], 'unknown');
  const lastGoalAnswer = { nodeId: goalId, question: 1, answer: [1, 3, 2, 0], passed: true };
  assert.equal(getStatuses(known, [oneGoalAnswer, lastGoalAnswer], goalId)[goalId], 'verified');
});
