export type Status = 'unknown' | 'declared' | 'gap' | 'verified';
export type Cost = readonly [number, number];
export type Kind = 'foundation' | 'execution' | 'state' | 'goal' | 'explore';
export type Relation = 'required' | 'suggested' | 'alternative' | 'related';

export interface KnowledgeNode {
  id: string;
  title: string;
  english: string;
  kind: Kind;
  cost: Cost;
  position: { x: number; y: number };
  summary: string;
  reason: string;
  query: string;
  article?: { title: string; publisher: string; url: string };
}

export interface Dependency {
  source: string;
  target: string;
  relation: Relation;
  group?: string;
  reason?: string;
}

export interface Question {
  prompt: string;
  detail?: string;
  code?: string;
  options: string[];
  correct: number | readonly number[];
  feedback: string;
  trace?: { id: string; tool: string; result: string }[];
}

export interface RouteChange {
  before: Cost;
  after: Cost;
  unlocked: string[];
}

export interface Attempt {
  nodeId: string;
  question: number;
  answer: number | readonly number[];
  passed: boolean;
  routeChange?: RouteChange;
}

export const defaultGoal = '理解 Agent Runtime';
export const goalCriterion = '能说清一次工具调用从模型发出请求、工具执行、结果回填，到运行时更新状态的完整流程。';
export const defaultKnown = ['http', 'tool-call', 'execution'];
export const runtimeGuide = {
  title: 'Function calling',
  publisher: 'OpenAI API 文档',
  url: 'https://platform.openai.com/docs/guides/function-calling',
};

export const knowledge: KnowledgeNode[] = [
  {
    id: 'http', title: 'HTTP 与 API', english: 'HTTP & APIs', kind: 'foundation', cost: [5, 8],
    position: { x: 0, y: 0 },
    summary: 'HTTP 请求把方法、地址与数据交给服务端，响应再把状态和结果交还给调用方。',
    reason: '理解模型请求和远程工具请求的传输方式，能帮助你读懂完整执行链路。',
    query: 'HTTP API 请求 响应 入门',
  },
  {
    id: 'messages', title: '消息结构', english: 'Message Structure', kind: 'foundation', cost: [5, 8],
    position: { x: 0, y: 125 },
    summary: '运行时将用户输入、模型输出与工具结果按角色和类型组织成消息。',
    reason: '识别消息的角色和类型，才能知道工具结果应该写到哪里。',
    query: '大模型 messages 消息结构 tool role',
  },
  {
    id: 'tool-call', title: '工具调用请求', english: 'Tool Calling', kind: 'foundation', cost: [8, 12],
    position: { x: 0, y: 250 },
    summary: '模型输出结构化的调用请求，通常包含工具名、参数以及区分调用的 ID。',
    reason: '调用请求让运行时知道执行哪个工具，也为后续识别回填的结果提供依据。',
    query: '大模型 Tool Calling function calling 调用参数',
    article: runtimeGuide,
  },
  {
    id: 'result', title: '工具结果回填', english: 'Tool Result Injection', kind: 'execution', cost: [8, 12],
    position: { x: 202, y: 125 },
    summary: '工具执行完成后，运行时把结果与原始调用关联，再作为工具结果交还给模型。调用 ID 让多个结果都能找到各自的请求。',
    reason: '模型需要知道每个结果对应哪一次调用，才能基于那个结果继续判断。它也是理解执行状态更新的前置知识。',
    query: '大模型 tool calling tool_call_id 工具结果 回填',
    article: runtimeGuide,
  },
  {
    id: 'execution', title: '工具执行', english: 'Tool Execution', kind: 'execution', cost: [6, 10],
    position: { x: 202, y: 0 },
    summary: '运行时读取模型发来的工具名与参数，找到对应工具、执行并收集结果或错误。',
    reason: '区分「模型发起请求」与「程序实际执行」，是看懂整条调用链的基础。',
    query: 'Agent Runtime 模型 Tool Calling 执行 工具',
    article: runtimeGuide,
  },
  {
    id: 'state', title: '执行状态更新', english: 'State Management', kind: 'state', cost: [6, 10],
    position: { x: 404, y: 89 },
    summary: '运行时记录当前调用是否完成、结果是否已经回填，以及执行应继续还是结束。',
    reason: '工具结果只是本次调用的数据。状态更新还要说明这一轮结束后，整个任务进行到了哪里。',
    query: 'AI Agent Runtime 工具调用 状态管理 工作流',
  },
  {
    id: 'checkpoint', title: '检查点恢复', english: 'Checkpoint Recovery', kind: 'explore', cost: [12, 20],
    position: { x: 404, y: 254 },
    summary: '检查点保存运行中的关键状态，使进程中断后可以从已记录的位置继续。',
    reason: '当目标扩展到长任务、中断恢复或重试策略时，检查点会变得重要。',
    query: 'Agent checkpoint 检查点 状态恢复',
  },
  {
    id: 'goal', title: defaultGoal, english: 'Learning Goal', kind: 'goal', cost: [0, 0],
    position: { x: 605, y: 89 },
    summary: goalCriterion,
    reason: '通过新场景里的完整调用流程，验证能否把各个节点连起来。',
    query: 'Agent Runtime tool calling 执行流程',
  },
];

// 关系方向始终是「前置知识 → 依赖它的知识」，画布和规划器共享这份定义。
export const dependencies: Dependency[] = [
  { source: 'http', target: 'tool-call', relation: 'suggested',
    reason: '远程工具常用 HTTP。在本示例中，运行时也可以直接执行本地函数。' },
  { source: 'messages', target: 'tool-call', relation: 'required',
    reason: '先认识请求消息与结果消息，才能从模型输出中找出工具调用请求。' },
  { source: 'tool-call', target: 'execution', relation: 'required',
    reason: '运行工具前需要先读懂模型给出的工具名与参数。' },
  { source: 'tool-call', target: 'result', relation: 'required',
    reason: '回填时用到的调用 ID 来自调用请求。' },
  { source: 'execution', target: 'result', relation: 'required',
    reason: '运行时收集工具的返回值和错误，回填时再将它们写到对应调用。' },
  { source: 'result', target: 'state', relation: 'required',
    reason: '区分工具已返回与结果已回填，才能判断模型是否具备继续判断所需的信息。' },
  { source: 'state', target: 'goal', relation: 'required',
    reason: '端到端解释还需说明一轮完成后如何记录状态，以及模型何时继续或结束。' },
  { source: 'state', target: 'checkpoint', relation: 'suggested',
    reason: '学习长任务的中断恢复时，可以进一步研究哪些运行状态应该持久化。' },
];

export const parallelResultNode: KnowledgeNode = {
  id: 'parallel-results', title: '并行结果匹配', english: 'Parallel Tool Results', kind: 'explore',
  cost: [4, 6], position: { x: 202, y: 250 },
  summary: '当一轮有多个工具调用时，运行时按调用 ID 关联结果。结果抵达的先后顺序可以与请求顺序不同。',
  reason: '它扩展了结果回填在并发场景的用法，适合学习完主路线后探索。',
  query: 'LLM parallel tool calls tool_call_id',
  article: runtimeGuide,
};

export const questions: Record<string, Question[]> = {
  http: [{
    prompt: '哪个字段最适合判断服务端是否成功处理了 HTTP 请求？',
    options: ['响应状态码', '请求 URL 的长度', '请求的发送时间'], correct: 0,
    feedback: '响应状态码用于表达服务端对请求的处理结果。',
  }],
  messages: [{
    prompt: '工具返回「今天 22°C」。在调用链中，它属于什么？',
    options: ['新的用户指令', '本次工具调用的结果消息', '模型发出的调用请求'], correct: 1,
    feedback: '工具结果是运行时提供给模型的一类独立消息。',
  }],
  'tool-call': [{
    prompt: '模型返回一个带工具名和参数的调用请求。接下来谁运行工具？',
    options: ['模型自己运行外部程序', '下一位用户', '接收调用请求的运行时'], correct: 2,
    feedback: '模型提出调用请求。运行时读取参数并执行实际工具。',
  }],
  execution: [{
    prompt: '工具执行阶段的直接输入是什么？',
    options: ['模型给出的工具名与参数', '已经回填给模型的结果', '会话最后一条用户消息'], correct: 0,
    feedback: '运行时依据调用请求中的工具名和参数执行工具。',
  }],
  result: [
    {
      prompt: '哪一种工具结果回填方式是正确的？',
      detail: '运行时先请求天气，再请求日历。下面按实际返回顺序列出结果。',
      trace: [
        { id: 'call_13', tool: '日历', result: '下午开会' },
        { id: 'call_12', tool: '天气', result: '22°C' },
      ],
      options: ['按到达顺序，先写进 call_12', '将开会结果关联 call_13、温度关联 call_12，再回填', '把两条结果拼成用户消息'],
      correct: 1,
      feedback: '保留调用 ID 并按 ID 配对。到达顺序可能变化，工具结果应保留独立的消息类型。',
    },
    {
      prompt: '天气工具 call_24 超时，日历工具 call_25 成功。怎样保留这次运行的信息？',
      trace: [
        { id: 'call_24', tool: '天气', result: '超时' },
        { id: 'call_25', tool: '日历', result: '下午开会' },
      ],
      options: ['把日历结果填给 call_24', '等两个调用都成功才记录', '将超时关联 call_24，日历结果关联 call_25'],
      correct: 2,
      feedback: '即使调用失败，错误也应对应原调用，模型和运行时才能分辨哪一步需要处理。',
    },
  ],
  state: [{
    prompt: '结果已回填，模型随后发出新的工具调用。运行时接下来做什么？',
    options: ['将整项任务标为完成', '记录本轮调用完成，并继续处理新调用', '清空前一轮结果再继续'],
    correct: 1, feedback: '单次工具调用完成和整个任务完成是两个不同的状态。',
  }],
  goal: [
    {
      prompt: '模型请求查询已读邮件。哪条顺序能完整走通一次调用？',
      options: ['模型发出请求 → 运行时执行工具 → 按 ID 回填结果 → 更新状态并决定继续或结束', '运行时先更新为完成 → 模型自己执行工具 → 回填结果', '模型发出请求 → 直接根据工具名生成最终答案'],
      correct: 0, feedback: '请同时区分请求、执行、结果回填和后续状态处理。',
    },
    {
      prompt: '查询库存工具返回「权限不足」，怎样继续这一轮？',
      options: ['丢弃错误，回复库存不足', '把输入重写成一条用户消息', '按调用 ID 回填错误、记录状态，再让模型根据反馈决定下一步'],
      correct: 2, feedback: '错误是可回填的执行结果。运行时还需记录调用状态，再决定任务是否继续。',
    },
    {
      prompt: '依次选择四个步骤，完成这次工具调用。',
      detail: '用户问「今天北京下雨吗？」模型需要先查询天气，再给出回答。',
      options: ['记录本轮状态，决定继续调用或回答用户', '模型发出带调用 ID 的天气查询请求', '按调用 ID 向模型回填天气结果', '运行时读取参数并执行天气工具'],
      correct: [1, 3, 2, 0], feedback: '模型提出请求，运行时执行，再把可识别的工具结果交回模型。根据这一轮的状态，模型可以接着调用或结束。',
    },
  ],
};

export const statusLabels: Record<Status, string> = {
  unknown: '待验证', declared: '自报掌握', gap: '有知识缺口', verified: '已验证',
};

export const relationLabels: Record<Relation, string> = {
  required: '必要前置', suggested: '建议了解', alternative: '替代前置', related: '探索关联',
};
