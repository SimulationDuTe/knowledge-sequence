import {
  defaultGoal, defaultKnown, dependencies, goalCriterion, knowledge, parallelResultNode, questions,
  type Dependency, type KnowledgeNode,
} from './knowledge.ts';
import { asyncioCriterion, asyncioEdges, asyncioNodes, asyncioQuestions, asyncioTitle, cancellationNode } from './asyncio.ts';

// 场景只提供内容和图。工作台、规划和验证都走同一套代码。
export const topics = {
  runtime: {
    name: 'Agent Runtime',
    title: defaultGoal,
    criterion: goalCriterion,
    goalId: 'goal',
    firstNodeId: 'result',
    terms: /Agent\s*Runtime|工具调用|运行时/i,
    known: defaultKnown,
    lanes: ['基础知识', '工具调用', '运行状态', '目标'],
    nodes: knowledge,
    edges: dependencies,
    branch: { node: parallelResultNode, from: 'result' },
  },
  asyncio: {
    name: 'Python asyncio',
    title: asyncioTitle,
    criterion: asyncioCriterion,
    goalId: 'async-goal',
    firstNodeId: 'async-await',
    terms: /asyncio|\basync\b|\bawait\b|协程|异步/i,
    known: ['async-coroutine', 'async-loop'],
    lanes: ['Python 基础', '任务调度', '预测与收结果', '目标'],
    nodes: asyncioNodes,
    edges: asyncioEdges,
    branch: { node: cancellationNode, from: 'async-task' },
  },
} satisfies Record<string, {
  name: string; title: string; criterion: string; goalId: string; firstNodeId: string; terms: RegExp;
  known: string[]; lanes: string[]; nodes: KnowledgeNode[]; edges: Dependency[];
  branch: { node: KnowledgeNode; from: string };
}>;

export type TopicId = keyof typeof topics;
export type Topic = (typeof topics)[TopicId];
export const topicIds = Object.keys(topics) as TopicId[];
export const questionBank = { ...questions, ...asyncioQuestions };
