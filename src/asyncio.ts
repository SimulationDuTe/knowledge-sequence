import type { Dependency, KnowledgeNode, Question } from './knowledge.ts';

export const asyncioTitle = '读懂 Python 异步任务';
export const asyncioCriterion = '预测连续 await 和先创建任务的执行顺序，并能用一种方式收集两项成功任务的结果。';

function reference(title: string, anchor: string) {
  return { title, publisher: 'Python 3.13 官方文档', url: `https://docs.python.org/3.13/library/asyncio-task.html#${anchor}` };
}

export const asyncioNodes: KnowledgeNode[] = [
  {
    id: 'async-coroutine', title: '协程对象', english: 'Coroutines', kind: 'foundation',
    position: { x: 0, y: 0 }, cost: [4, 6],
    summary: '调用 async def 定义的函数会创建协程对象。它需要被等待或调度，函数体才会运行。',
    reason: '区分创建协程和运行协程，才能看出异步代码的第一步在哪里发生。',
    query: 'Python async def 协程对象 Python asyncio await',
    article: reference('Coroutines', 'coroutines'),
  },
  {
    id: 'async-await', title: '直接 await', english: 'Awaiting', kind: 'foundation',
    position: { x: 202, y: 252 }, cost: [5, 8],
    summary: '直接 await 一个协程时，当前协程等它结束再执行下一句。等待期间，已经调度的其他任务可在事件循环上运行。',
    reason: '先弄清「当前调用方何时继续」，才能预测两个连续 await 的顺序。',
    query: 'Python asyncio 直接 await 顺序 create_task 区别',
    article: reference('Awaitables', 'awaitables'),
  },
  {
    id: 'async-loop', title: '事件循环', english: 'Event Loop', kind: 'foundation',
    position: { x: 0, y: 126 }, cost: [5, 8],
    summary: '事件循环执行已就绪的任务。当前任务等待未完成的操作时，循环可以安排其他已经就绪的任务。',
    reason: '事件循环解释了为什么两个任务的等待时间可以重叠。',
    query: 'Python asyncio 事件循环 协作式调度',
    article: reference('Task Object', 'task-object'),
  },
  {
    id: 'async-task', title: '创建与等待任务', english: 'Creating Tasks', kind: 'execution',
    position: { x: 202, y: 0 }, cost: [6, 9],
    summary: 'create_task 将协程注册为可调度的任务，并立即返回 Task 句柄。随后可以 await 这个句柄取得结果。',
    reason: '把「何时登记执行」和「何时等待结果」拆开，才能让多个任务在同一循环中并发。',
    query: 'Python asyncio create_task 调度 await task 运行顺序',
    article: reference('Creating Tasks', 'creating-tasks'),
  },
  {
    id: 'async-gather', title: '用 gather 收结果', english: 'Gather', kind: 'execution',
    position: { x: 404, y: 126 }, cost: [5, 7],
    summary: 'gather 并发等待传入的对象。全部成功时，返回列表的顺序与传入顺序一致。',
    reason: '需要收集两个独立任务的成功结果时，gather 是可选实现之一。',
    query: 'Python asyncio gather 结果顺序 输入顺序',
    article: reference('Running Tasks Concurrently', 'running-tasks-concurrently'),
  },
  {
    id: 'async-group', title: '用 TaskGroup 收结果', english: 'TaskGroup', kind: 'execution',
    position: { x: 404, y: 252 }, cost: [7, 10],
    summary: 'TaskGroup 创建并管理一组任务。上下文正常退出时已等待组内任务完成，可从保留的 Task 句柄读取成功结果。',
    reason: 'Python 3.11 起可以用它完成本例的成功结果收集。它对失败和取消的处理与 gather 有区别。',
    query: 'Python asyncio TaskGroup result task Python 3.11',
    article: reference('Task Groups', 'task-groups'),
  },
  {
    id: 'async-compare', title: '预测执行顺序', english: 'Execution Order', kind: 'state',
    position: { x: 404, y: 0 }, cost: [7, 10],
    summary: '连续直接 await 时，第一项结束后才创建下一项。先创建两个任务，再等待结果时，两项都已有机会被调度。',
    reason: '用新的代码片段预测行为，能验证你是否分清了等待和调度。',
    query: 'Python asyncio await create_task 串行 并发 执行顺序',
    article: reference('Coroutines and tasks', 'coroutines-and-tasks'),
  },
  {
    id: 'async-goal', title: asyncioTitle, english: 'Learning Goal', kind: 'goal',
    position: { x: 605, y: 126 }, cost: [0, 0],
    summary: asyncioCriterion,
    reason: '通过预测输出和排列并发任务步骤，验证能把概念用到具体代码。',
    query: 'Python asyncio await create_task gather TaskGroup 实例',
    article: reference('Coroutines and tasks', 'coroutines-and-tasks'),
  },
];

export const asyncioEdges: Dependency[] = [
  { source: 'async-coroutine', target: 'async-await', relation: 'required', reason: '直接 await 的对象是调用异步函数产生的协程。' },
  { source: 'async-coroutine', target: 'async-task', relation: 'required', reason: 'create_task 从协程对象创建可调度任务。' },
  { source: 'async-loop', target: 'async-task', relation: 'required', reason: '需要知道 Task 进入哪个执行循环，以及什么时候有机会运行。' },
  { source: 'async-await', target: 'async-compare', relation: 'required', reason: '预测连续语句前，先确认每个 await 之后何时继续。' },
  { source: 'async-task', target: 'async-compare', relation: 'required', reason: '需要先区分任务被登记和实际等待的时间点。' },
  { source: 'async-loop', target: 'async-gather', relation: 'required', reason: 'gather 使用同一个事件循环调度多项异步操作。' },
  { source: 'async-task', target: 'async-group', relation: 'required', reason: 'TaskGroup 返回各任务的句柄，可以在正常退出后读取结果。' },
  { source: 'async-compare', target: 'async-goal', relation: 'required', reason: '完成目标需要预测代码的执行顺序。' },
  // 只有「两项都成功时收集结果」可以二选一。失败处理和取消语义仍分别学习。
  { source: 'async-gather', target: 'async-goal', relation: 'alternative', group: '成功结果收集', reason: 'gather 可以在同一次等待中取得两项成功结果。' },
  { source: 'async-group', target: 'async-goal', relation: 'alternative', group: '成功结果收集', reason: 'TaskGroup 正常退出后，可以从两个任务句柄读取成功结果。' },
];

export const cancellationNode: KnowledgeNode = {
  id: 'async-cancel', title: '任务取消与清理', english: 'Task Cancellation', kind: 'explore',
  position: { x: 605, y: 252 }, cost: [9, 13],
  summary: '取消请求通常会在任务下一次有机会继续时抛出 CancelledError。可用 try/finally 做清理，再让取消继续传播。',
  reason: '当需求包含超时或取消时需要补学。当前示例只要求收集成功结果。',
  query: 'Python asyncio CancelledError finally 清理',
  article: reference('Task Cancellation', 'task-cancellation'),
};

export const asyncioQuestions: Record<string, Question[]> = {
  'async-coroutine': [{
    prompt: '在 Python 中，调用 async def 定义的函数会立刻得到什么？',
    options: ['已执行完的返回值', '协程对象', '一个新的线程'],
    correct: 1, feedback: '调用只创建协程对象。让它运行需要 await 或任务调度。',
  }],
  'async-await': [{
    prompt: '下列语句中，fetch("B") 最早在什么时候开始？',
    code: 'a = await fetch("A")\nb = await fetch("B")',
    options: ['调用 A 的第一行代码之后', 'A 完成后，执行到第二行时', '两个调用同时开始'],
    correct: 1, feedback: '这里没有提前创建 B 的任务。第一行恢复后，才会调用第二行的 fetch。',
  }],
  'async-loop': [{
    prompt: '任务 A 正等待 I/O，任务 B 已就绪。单线程事件循环可以做什么？',
    options: ['运行 B 的一段代码', '在两个线程中同时执行 A 和 B', '一直停住，直到 A 完成'],
    correct: 0, feedback: '一条任务等待 I/O 时，同一个事件循环可以继续运行另一条已就绪任务。',
  }],
  'async-task': [{
    prompt: 'create_task(fetch()) 返回的 Task 最适合用来做什么？',
    options: ['直接读取 fetch 的已完成结果', '通过 await 等待 fetch 的执行结果', '把 fetch 强制放到新进程'],
    correct: 1, feedback: 'Task 是可等待的句柄。await 它可以取得结果，创建它本身不代表工作已完成。',
  }],
  'async-compare': [{
    prompt: '用默认任务工厂运行 main()，先后会打印什么？',
    code: 'async def work():\n    print("B")\n\nasync def main():\n    job = asyncio.create_task(work())\n    print("A")\n    await job',
    options: ['先打印 B，再打印 A', '先打印 A，再打印 B', '因为没有直接 await work()，只打印 A'],
    correct: 1, feedback: '创建任务后主协程继续执行 print("A")。等待 job 时，work 获得执行机会并打印 B。',
  }],
  'async-gather': [{
    prompt: '两项均成功，load("B") 更早完成。await gather(load("A"), load("B")) 的结果如何排列？',
    options: ['按参数顺序，A 在前', '按完成顺序，B 在前', '只返回最先成功的 B'],
    correct: 0, feedback: 'gather 全部成功时以传入顺序组织结果，与实际完成顺序无关。',
  }],
  'async-group': [{
    prompt: '两项任务均成功，离开 async with asyncio.TaskGroup() 后如何读取结果？',
    options: ['对 TaskGroup 对象调用 result()', '读取提前保留的两个任务句柄的 result()', '重新执行两个协程'],
    correct: 1, feedback: '正常离开上下文时任务已经完成。每个任务的返回值属于其 Task 句柄。',
  }],
  'async-goal': [
    {
      prompt: '你先拿到两个独立任务的句柄，再 await 它们。哪句话描述了这个改动？',
      options: ['两项已登记到事件循环，等待可以重叠', 'await 的先后改成了任务登记的先后', '两个任务必然使用两个线程'],
      correct: 0, feedback: '两个任务都已被安排执行。单线程事件循环也能在等待时切换到另一项。',
    },
    {
      prompt: '依次排列步骤，从两个协程得到成功结果。',
      options: ['读取两项任务结果', '创建两个协程对象', '等待两项执行完成', '安排两项协程为可运行的任务'],
      correct: [1, 3, 2, 0], feedback: '先创建协程对象，再安排它们运行。等待任务成功完成后，结果就可读取。gather 可以封装中间两步。',
    },
  ],
};
