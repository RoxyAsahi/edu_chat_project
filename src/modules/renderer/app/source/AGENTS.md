# src/modules/renderer/app/source 模块知识库（资料书架与当前话题资料面板）

## 概览

`src/modules/renderer/app/source/` 负责右侧「当前话题资料」与资料书架文档管理 UI，是本仓库前端四层拆分（`Controller / Dom / Model / Operations`）的标杆样板（4 个文件），也是 `appStore` 中 `source` slice 的唯一写入归属者。

## 快速定位

| 文件 | 层级 | 职责 |
|------|------|------|
| `src/modules/renderer/app/source/sourceController.js` | Controller | 轻量协调器：对外暴露控制器接口、装配 Dom/Model/Operations 与事件绑定 |
| `src/modules/renderer/app/source/sourceModel.js` | Model | 资料状态计算、勾选集合推导、处理进度与分组过滤纯逻辑；`listStaleEmbeddingDocuments` / `buildStaleEmbeddingNotice` 生成“换了向量模型需重新处理”的提示文字 |
| `src/modules/renderer/app/source/sourceDom.js` | Dom | 文档卡片列表、状态徽章、空态与勾选复选框 DOM 渲染；旧向量模型资料行上的“需重新处理”标签和“全部重新处理”提示条 |
| `src/modules/renderer/app/source/sourceOperations.js` | Operations | 与主进程 `knowledgeBase` IPC 交互（导入、重试、重命名、删除、绑定话题资料、检索预览） |

## 核心契约

- 所有后端操作均调用 `window.chatAPI`（对应 `src/preloads/shared/catalogContent.js` 与 `src/modules/main/ipc/knowledgeBaseHandlers.js`）。
- 切换当前 Topic 或修改已勾选资料时，实时更新 `source` slice，供 `composerController` 发送聊天请求时精准限定检索资料范围。
- 点击资料卡片打开阅读器时，通过依赖回调委托给 `readerController`，不直接操作阅读器 DOM 或 `reader` slice。

## 约定与不变量

- 保持 `sourceController.js` 薄壳定位（当前 ~378 行），业务逻辑归入 `sourceModel.js` / `sourceOperations.js`，渲染归入 `sourceDom.js`。
- 严禁重新引入已退役的 `createStoreView` 路径（受 `tests/renderer-architecture-guardrails.test.js` 校验）。

## 反模式

- 不要把主进程检索/解析状态推断硬编码进 DOM 渲染函数，统一经由 `sourceModel.js` 归一化状态。
- 不要跳过 `source` slice 直接把选中的 `documentIds` 缓存在模块级全局可变数组里。

## 验证

```bash
node --test tests/renderer-source.test.js tests/renderer-shelf.test.js tests/renderer-architecture-guardrails.test.js
```
