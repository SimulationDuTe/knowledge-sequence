import type { Attempt, Question } from './knowledge.ts';
import { questionBank } from './topics.ts';

type Diagnosis = { title: string; observation: string; repair: string };

// 题目先收集可见的选择证据，再解释这一次答错的具体原因。
const resultDiagnosis: Record<number, Record<number, Diagnosis>> = {
  0: {
    0: {
      title: '把返回顺序当成调用顺序',
      observation: '日历先返回。如果把它写给第一个请求 call_12，模型会把「下午开会」当成天气结果。',
      repair: '先找响应上的调用 ID。call_13 对应日历，call_12 对应天气。即使两个响应交换位置，配对也不变。',
    },
    2: {
      title: '把工具结果当成用户输入',
      observation: '拼成用户消息后，模型失去了「哪一次工具调用产出了这条结果」的信息。',
      repair: '把每份返回保留为单独的工具结果，并保留其调用 ID。用户输入、模型请求和工具结果各有自己的消息类型。',
    },
  },
  1: {
    0: {
      title: '把成功结果填给了失败调用',
      observation: 'call_24 是天气查询。把日历结果交给它，会让运行时误以为天气查询成功。',
      repair: '分别保留两条结果。call_24 记录超时，call_25 记录会议，模型才能有针对性地决定是否重试天气。',
    },
    1: {
      title: '遗漏失败调用的结果',
      observation: '如果等到全部成功才记录，模型就收不到天气查询失败的信息，也可能丢掉已成功的日历结果。',
      repair: '把错误也作为一次调用的结果记录下来。下一轮可以使用日历结果，同时决定怎么处理天气超时。',
    },
  },
};

const nodeDiagnosis: Record<string, Diagnosis> = {
  http: { title: '判断请求是否成功的依据有误', observation: '地址与发送时间无法说明服务端处理结果。', repair: '先看响应状态码，再读响应正文里的具体信息。' },
  messages: { title: '混淆了消息角色', observation: '温度来自工具的返回。', repair: '沿着谁产生了这条消息来判断角色。工具的返回应保留为工具结果。' },
  'tool-call': { title: '混淆了发出请求与执行工具', observation: '结构化请求描述了要做什么。', repair: '想象餐馆点单。模型负责写出订单，运行时根据订单执行工具，并取回结果。' },
  execution: { title: '选错了执行工具时的输入', observation: '运行时要先知道调用哪个工具和传入什么参数。', repair: '从模型输出找到工具名和参数，执行之后才产生待回填的结果。' },
  state: { title: '把单轮调用完成当成任务完成', observation: '模型发出了新请求，说明整项任务仍在进行。', repair: '分别记录当前调用与整项任务的状态。当前调用已经结束，运行时接着执行新请求。' },
  goal: { title: '工具调用链存在缺项', observation: '先检查每一步由谁负责，以及它的输入来自哪里。', repair: '沿着「模型请求 → 运行时执行 → 关联结果 → 更新状态」逐步检查。' },
  'async-await': { title: '认为 B 在第一行完成前就能运行', observation: '这两行都在当前协程里。第二行还没有创建 B 的协程对象。', repair: '先画出当前协程的两行。第一行 await 完成，执行才来到第二行。若要两项都可运行，要先显式创建两项任务。' },
  'async-task': { title: '混淆了任务句柄和任务结果', observation: 'create_task 已登记一项工作，但工作可能仍未开始或还没结束。', repair: '先把返回值当作等候凭证，使用 await task 取得协程返回的结果。' },
  'async-compare': { title: '误判了任务开始执行的时机', observation: '默认任务工厂会安排 work 后续运行。main 仍会先执行到 await job。', repair: '逐行标出任务被创建、主协程打印 A、主协程等待 job、work 打印 B 四个时间点。' },
  'async-gather': { title: '把完成顺序当成列表顺序', observation: 'B 先结束，并不改变它在 gather 参数中的位置。', repair: '按参数给结果预留位置。传入顺序 A、B，取回顺序也是 A、B。' },
  'async-group': { title: '找错了结果的持有者', observation: 'TaskGroup 管理一组任务的生命周期。每项计算结果属于创建该任务时返回的 Task。', repair: '创建任务时分别保留它们的句柄，正常退出上下文后逐个调用 result()。' },
};

export function getDiagnosis(attempt: Attempt): Diagnosis | undefined {
  if (attempt.passed) return;
  if (attempt.nodeId === 'result' && typeof attempt.answer === 'number') {
    return resultDiagnosis[attempt.question]?.[attempt.answer];
  }
  if (typeof attempt.answer !== 'number') {
    const { correct, options } = questionBank[attempt.nodeId][attempt.question];
    if (typeof correct !== 'number') {
      const actual = attempt.answer;
      const mismatch = correct.findIndex((choice, index) => choice !== actual[index]);
      if (mismatch >= 0) return {
        title: `第 ${mismatch + 1} 步的顺序需要调整`,
        observation: `你在这一步选择了「${options[actual[mismatch]]}」。`,
        repair: `这一步应先完成「${options[correct[mismatch]]}」。检查后面的动作依赖它产生的什么信息。`,
      };
    }
  }
  return nodeDiagnosis[attempt.nodeId];
}

export function gradeAnswer(question: Question, answer: Attempt['answer']) {
  if (typeof question.correct === 'number') return question.correct === answer;
  if (typeof answer === 'number' || answer.length !== question.correct.length) return false;
  return question.correct.every((value, index) => value === answer[index]);
}

export function formatAnswer(attempt: Attempt) {
  const options = questionBank[attempt.nodeId][attempt.question].options;
  return typeof attempt.answer === 'number' ? options[attempt.answer]
    : attempt.answer.map(index => options[index]).join(' → ');
}
