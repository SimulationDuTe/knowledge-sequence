<p align="center">
  <img src="materials/brand/zhixu-cover.png" alt="知序 Knowledge Sequence — 调试知识，而不是堆积知识" width="100%" />
</p>

# 知序 Knowledge Sequence

> **调试知识，而不是堆积知识。**  
> 知乎黑客松 S3 · 湾区共创季（AI × 知识与探索）参赛作品

[![在线体验](https://img.shields.io/badge/在线公网体验-knowledge--sequence.onrender.com-0d9468?style=flat-square)](https://knowledge-sequence.onrender.com)
[![备用离线示例](https://img.shields.io/badge/免等待离线示例-%3Fmode%3Dfixtures-181c1a?style=flat-square)](https://knowledge-sequence.onrender.com/?mode=fixtures)
[![Chrome/Edge插件](https://img.shields.io/badge/知乎伴读插件-下载%20.zip-0d9468?style=flat-square)](https://knowledge-sequence.onrender.com/zhixu-extension.zip)
[![自动化测试](https://img.shields.io/badge/自动化测试-26%2F26%20通过-0d9468?style=flat-square)](#本地运行与测试)

- **正式公网体验（免登录即用）**：https://knowledge-sequence.onrender.com
- **免等待兜底示例（内置双场景）**：https://knowledge-sequence.onrender.com/?mode=fixtures
- **Chrome / Edge 原生知乎伴读插件**：[extension/](extension/)（在线下载：[zhixu-extension.zip](https://knowledge-sequence.onrender.com/zhixu-extension.zip)）
- **产品说明计划书**：[materials/产品说明计划书.md](materials/产品说明计划书.md)
- **演示视频分镜与口播稿**：[materials/演示视频分镜与配音稿.md](materials/演示视频分镜与配音稿.md)

---

## 产品简介：从知乎原帖直入，渐进式把难懂的好内容学明白

在知乎刷到高赞干货回答或深度专栏，却卡在中间几个陌生概念？**知序**借鉴构建系统的「前置依赖解析 + 最小增量构建」思想，让你直接从知乎帖子出发，用最短路径把前置知识真正学明白：

1. **三种「从知乎原帖直入」方式**
   - **Chrome / Edge 原生伴读插件**（[extension/](extension/)）：在知乎问题、回答与专栏页右下角自动浮现 **「用知序补前置 ↗」**；划选看不懂的段落自动弹出 **「用知序拆解这段 ↗」**，一键带着原帖标题、链接与选区跳进知序直接开拆；
   - **零安装一键书签（Bookmarklet）+ URL 深链**：把网页里的绿色书签拖到浏览器书签栏，在任意知乎帖子页一点即直入拆解；
   - **直接粘贴知乎帖子链接 / 站内搜知乎**：首页输入框自动识别 `zhihu.com/question/...` 与 `zhuanlan.zhihu.com/p/...`，也可实时搜索知乎帖子或粘贴段落延伸。
2. **首屏划掉已会，实时剪枝减时**：反推出读懂这篇帖子所需的前置知识顺序（DAG）后，先展示极简步骤清单——勾选本来就会的内容即可即时跳过并缩短预计用时。
3. **单步专注调试闭环**：主界面一次只聚焦 1 张卡片，提供「看懂了小测一下」「还是有点晕？举个例子」「本来就会跳过」三出口；小测精准定位理解卡点，自动召回知乎原文佐证，支持**独立换题复测**（拦截伪复测与关键词堆砌）；通关后一键「回去重读知乎原文 ↗」。
4. **全屏「知识地图」全局掌控**：随时打开右上角知识地图弹窗查看全局结构、探索延伸分支，并可点击任意连线将「必要前置」与「建议了解」互相修改并实时重算路线。

---

## 产品界面一览

<table>
  <tr>
    <td width="50%">
      <strong>1. 知乎阅读延伸首页（贴链接 / 搜知乎 / 精选帖）</strong><br/>
      <img src="materials/public-acceptance/01-public-home.png" alt="知序首页：贴知乎链接或搜索知乎帖子" />
    </td>
    <td width="50%">
      <strong>2. 从知乎原帖直入（Chrome/Edge 伴读插件 + 一键书签）</strong><br/>
      <img src="materials/public-acceptance/00-public-direct-entry.png" alt="从知乎原帖直入：Chrome/Edge 插件与一键书签" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>3. 首屏划掉已会，实时剪枝并缩短耗时</strong><br/>
      <img src="materials/public-acceptance/03-public-route-intro.png" alt="首屏勾选已会实时剪枝减时" />
    </td>
    <td width="50%">
      <strong>4. 全屏知识地图：点击连线动态调整先后顺序</strong><br/>
      <img src="materials/public-acceptance/05-public-map-edge-edit.png" alt="知识地图弹窗与动态编辑依赖边" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>5. 小测精准定位卡点 + 单变量修复 + 独立复测</strong><br/>
      <img src="materials/public-acceptance/08-public-diagnosis-retest.png" alt="小测卡点诊断与独立复测" />
    </td>
    <td width="50%">
      <strong>6. 按卡点自动召回知乎原文解答 + 大白话类比</strong><br/>
      <img src="materials/public-acceptance/07-public-zhihu-sources.png" alt="知乎资料自动召回" />
    </td>
  </tr>
</table>

<details>
  <summary>查看更多实拍截图（移动端适配 / 提问扩展分支 / 离线兜底场景）</summary>
  <br/>
  <table>
    <tr>
      <td width="33%"><img src="materials/public-acceptance/09-public-mobile-focus.png" alt="移动端单步专注阅读" /></td>
      <td width="33%"><img src="materials/public-acceptance/10-public-mobile-map.png" alt="移动端知识地图弹窗" /></td>
      <td width="33%"><img src="materials/public-acceptance/06-public-ask-branch.png" alt="大白话类比追问与延伸分支" /></td>
    </tr>
  </table>
</details>

---

## 核心技术架构

知序坚持 **「AI 负责知识生成，确定性程序负责结构校验与学习决策」**：

- **路径规划与图校验引擎**（[src/planner.ts](src/planner.ts) · [src/dynamic.ts](src/dynamic.ts)）：支持 AND 必要依赖与 OR 替代组按增量成本择优、共享前置去重、依赖环与悬空边校验；否定表述（「没用过/不理解」）拦截防误剪枝。
- **严谨验证与防作弊门槛**（[server/dynamic-api.mjs](server/dynamic-api.mjs)）：逐句核对用户原话证据，拦截关键词堆砌与提示词注入改判；复测题通过 Dice 相似度与数字/字母骨架检测拦截「只换数字」的伪复测。
- **知乎原帖直入与安全解析**（[server/api.mjs](server/api.mjs) · [extension/](extension/)）：
  - `GET /api/zhihu/resolve` 严格白名单仅放行 `*.zhihu.com` HTTPS 链接（杜绝 SSRF），优先查知乎官方搜索索引并辅以安全元数据提取与优雅降级；
  - Manifest V3 伴读插件采用 Shadow DOM 隔离注入，无全局样式污染，通过 URL 深链直达自动开拆。
- **公网稳定性与额度保护**（[server/guard.mjs](server/guard.mjs) · [.github/workflows/keep-warm.yml](.github/workflows/keep-warm.yml)）：
  - 内置单 IP 与全局滑动窗口限流及并发保护，上游 429 自动退避重试 1 次；
  - GitHub Actions 每 10 分钟定时保活 `/api/health`（零外部 API 额度消耗），防止云端免费实例冷启动休眠。

---

## Chrome / Edge 知乎伴读插件安装（30 秒生效）

1. 下载并解压 [zhixu-extension.zip](https://knowledge-sequence.onrender.com/zhixu-extension.zip)（或直接使用本仓库的 `extension/` 目录）；
2. 打开 `chrome://extensions` 或 `edge://extensions`，开启右上角 **开发者模式**；
3. 点击 **加载已解压的扩展程序**，选中解压目录，即可在任意知乎问题、回答或专栏页看到右下角 **「用知序补前置 ↗」** 与划词 **「用知序拆解这段 ↗」**。

---

## 本地运行与测试

需要 Node.js 18.18 或更新版本（推荐 Node 20 / 22 / 24）。

```powershell
npm ci
npm test
npm run build
npm start
```

复制 `.env.example` 为 `.env`，填入知乎开放平台的 `ZHIHU_ACCESS_SECRET`（仅保存在服务端，绝不暴露给浏览器）。启动后访问 `http://127.0.0.1:4174`。

- `npm test`：运行全部 **26 项自动化测试**（涵盖 AND/OR 路径规划、环与悬空引用校验、换数字伪复测拦截、依赖边修改、知乎 HTTPS 过滤、知乎帖子链接解析、429 重试与服务端限流并发守卫）。
- `npm run build`：执行 TypeScript 检查、前端生产构建与零 `.ts` 依赖的 Node 服务端打包（`dist/server/node.mjs`）。
- `npm run build:site`：同时产出 Edge Worker 单文件包（`dist/server/index.js`）。
