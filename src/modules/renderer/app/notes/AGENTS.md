# src/modules/renderer/app/notes 模块知识库（笔记库面板与复习生成）

## 概览

`src/modules/renderer/app/notes/` 负责 UniStudy 笔记面板（当前话题笔记、按学科聚合笔记、搜索筛选、Markdown 编辑与预览、以及基于笔记触发深度分析/测验/闪卡/导出），按 4 个文件拆分（`Controller / Dom / Operations / Utils`），与 `flashcardController` 共同维护 `appStore` 中的 `notes` slice。

## 快速定位

| 文件 | 层级 | 职责 |
|------|------|------|
| `src/modules/renderer/app/notes/notesController.js` | Controller | 笔记面板生命周期、视图切换（话题/学科/详情）、事件绑定与跨模块协调 |
| `src/modules/renderer/app/notes/notesDom.js` | Dom | 笔记列表卡片、详情编辑器、筛选条与分析结果区域 DOM 构建与更新 |
| `src/modules/renderer/app/notes/notesOperations.js` | Operations | 调用 `window.chatAPI` 笔记接口（保存、删除、从消息/划词生成、检索、导出附件、离线导出）及衍生复习任务 |
| `src/modules/renderer/app/notes/notesUtils.js` | Utils | 笔记数据结构归一化、标签/关键词过滤、排序、摘要截取与 Markdown 导出辅助（纯逻辑） |
| `src/modules/renderer/app/notes/noteTemplatesModel.js` | Model | 结构化 K-12 笔记模板（康奈尔听课/错题四维复盘/应试速记/易混概念对比/课文精读/费曼输出）、离线自动标重点（对接背诵遮罩）与 4 项笔记精修指令（纯逻辑） |

## 核心契约

- 所有持久化操作通过 `notesHandlers.js` 对应 IPC（`listTopicNotes`、`listAgentNotes`、`saveTopicNote`、`deleteTopicNote`、`createNoteFromMessage`、`createNoteFromSelection`、`searchNotes`、`exportNoteAsAttachment`）完成。
- 笔记正文预览必须通过 `renderMarkdownFragment`（经 `safeHtml.js` 消毒）渲染，杜绝 XSS。

## 约定与不变量

- 严禁重新引入已退役的 `createStoreView` 路径（受 `tests/renderer-architecture-guardrails.test.js` 校验）。
- 持续演进原则（参考 `docs/renderer-architecture-baseline.md`）：新增纯数据变换优先放进 `notesUtils.js`，新增 IPC/异步流放入 `notesOperations.js`，DOM 拼接放入 `notesDom.js`，避免继续膨胀 `notesController.js`。

## 反模式

- 不要绕过 `notesHandlers.js` 在前端用 `localStorage` 充当笔记主存储。
- 不要在修改笔记结构字段后忘记同步更新 `tests/renderer-notes.test.js` 与 `tests/notes-handlers.test.js`。

## 验证

```bash
node --test tests/renderer-notes.test.js tests/notes-handlers.test.js tests/renderer-flashcards.test.js tests/renderer-quiz-utils.test.js
```
