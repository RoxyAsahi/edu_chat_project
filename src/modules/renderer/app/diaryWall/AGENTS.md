# src/modules/renderer/app/diaryWall 模块知识库（AI 主动记忆中心前端）

## 概览

`src/modules/renderer/app/diaryWall/` 承载 UniStudy **AI 主动记忆中心** 的全部前端交互（3 个核心文件），将主进程 `src/modules/main/study/` 的能力以直观、无玄学术语的方式呈现为四大视图：**日记墙卡片**、**学生学情档案**、**知识关联图谱**（Canvas 力导向图）与**课后记忆整理**（提案人工审批）。

## 快速定位

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/modules/renderer/app/diaryWall/diaryWallController.js` | 日记墙卡片列表、按学科筛选、卡片详情抽屉、搜索记忆与编辑删除，并与记忆中心共享筛选上下文 | `createDiaryWallController` |
| `src/modules/renderer/app/diaryWall/cognitiveMemoryCenter.js` | AI 主动记忆中心多标签总控：学生学情档案读写与字段锁定、知识关联图谱控制、课后记忆整理触发与批准/忽略审批流 | `createCognitiveMemoryCenter` |
| `src/modules/renderer/app/diaryWall/neuralMemoryGraph.js` | 轻量 Canvas 2D 力导向「知识关联图谱」渲染器：拖拽、缩放、节点高亮、BFS 关联扩散涟漪与主题切换自动重绘 | `createNeuralMemoryGraph` |

## 核心契约

- **与主进程共享 IPC**：全部数据读写经由 `window.chatAPI`（定义在 `src/preloads/shared/catalogSession.js`），对应主进程 `src/modules/main/ipc/studyHandlers.js`。
- **侧栏学科联动**：在 `diaryWallController.js` 切换左侧学科筛选时，需同步通知 `cognitiveMemoryCenter` 刷新当前学科的学情档案、图谱与整理建议。
- **暗黑主题动态重绘**：`neuralMemoryGraph.js` 通过监听 `document.body` 的 `class` 变化（`MutationObserver`）即时读取 `tokens.css` 变量重绘 Canvas，避免切换深浅色后文字与连线不可见。

## 约定与不变量

- **【高危测试约束】`diaryWallController.js` 严禁添加顶层静态相对路径 ESM `import`**（例如 `import ... from './xxx.js'`）：`tests/renderer-diary-wall-controller.test.js` 将该文件源码打包为 `data:text/javascript` URL 动态加载，静态相对 `import` 在 `data:` URL 下无法解析，会直接导致单测崩溃。如需协作，通过工厂参数由 `src/renderer/renderer.js` 注入依赖！
- 所有面向用户的面板标题、按钮与空态文案保持平实易懂（使用「学生学情档案」「知识关联图谱」「课后记忆整理」「学习日记墙」），不使用晦涩概念词。
- 销毁或隐藏图谱时必须取消 `requestAnimationFrame` 与 `MutationObserver`，避免后台空转。

## 反模式

- 不要在 `diaryWallController.js` 中写入静态相对 ESM `import`。
- 不要在 `neuralMemoryGraph.js` 硬编码白色背景或固定深色文字，必须从当前计算样式读取主题色。
- 不要绕过人工审批按钮直接把待审核整理提案静默应用到用户档案。

## 验证

```bash
node --test tests/renderer-diary-wall-controller.test.js tests/renderer-cognitive-memory-center.test.js
```
