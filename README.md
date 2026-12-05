# 知序 Knowledge Sequence

> **调试知识，而不是堆积知识。**  
> 知乎黑客松 S3 · 湾区共创季（AI × 知识与探索）参赛作品

- **在线公网体验（免登录即用）**：https://knowledge-sequence.onrender.com
- **内置离线示例入口（零等待兜底）**：https://knowledge-sequence.onrender.com/?mode=fixtures
- **产品说明计划书**：[materials/产品说明计划书.md](materials/产品说明计划书.md)
- **演示视频分镜与口播稿**：[materials/演示视频分镜与配音稿.md](materials/演示视频分镜与配音稿.md)

## 产品简介

在知乎刷到一篇深度好回答或专栏，却卡在中间几个陌生概念？**知序**让你直接从知乎帖子出发延伸学习：

1. **搜知乎帖子 / 贴段落延伸**：首页实时搜索知乎内容（或一键点选精选帖、粘贴段落），自动反推读懂这篇内容所需的前置知识顺序（DAG）。
2. **首屏划掉已会，实时缩减耗时**：生成后先展示极简路线清单，勾选本来就会的内容即可实时剪枝、缩短预计用时。
3. **单步专注渐进调试**：主屏一次只聚焦 1 张卡片，支持「看懂了小测一下」「还是有点晕？举个例子」「本来就会跳过」三出口；小测精准定位理解卡点，自动召回知乎原文佐证，支持独立换题复测；通关后一键「回去重读知乎原文」。
4. **右上角「知识地图」全局掌控**：随时弹出全屏知识依赖地图，查看整体结构、探索延伸分支，并可点击任意连线质疑与修改「必要前置 / 建议了解」即时重算路线。

## 本地运行

需要 Node.js 18.18 或更新版本（推荐 Node 20 / 22 / 24）。

```powershell
npm ci
npm test
npm run build
npm start
```

复制 `.env.example` 为 `.env`，填入知乎开放平台的 `ZHIHU_ACCESS_SECRET`（仅保存在服务端）。启动后访问 http://127.0.0.1:4174。

- `npm test`：运行全部 **25 项自动化测试**（涵盖 AND/OR 路径规划、环与悬空引用校验、换数字伪复测拦截、依赖边修改、知乎 HTTPS 过滤、429 重试与服务端限流并发守卫）。
- `npm run build`：执行 TypeScript 检查、前端生产构建与零 `.ts` 依赖的 Node 服务端打包（`dist/server/node.mjs`）。
- `npm run build:site`：同时产出 Edge Worker 单文件包（`dist/server/index.js`）。

## 公网部署与额度保护

仓库根目录提供 [render.yaml](render.yaml) 一键 Blueprint，服务端内置 [server/guard.mjs](server/guard.mjs) 单 IP / 全局限流与在途并发保护，并保留 Agent Runtime 与 Python asyncio 两个人工校对的离线预制场景（`/?mode=fixtures`）作为上游异常时的兜底入口。
