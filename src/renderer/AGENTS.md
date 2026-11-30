# src/renderer 模块知识库（主窗口外壳与样式令牌体系）

## 概览

`src/renderer/` 是 UniStudy 主窗口的前端外壳入口，由 `index.html`、装配层 `renderer.js`、图标适配层 `lucide-adapter.js` 及 `styles/` 样式分层组成；本知识库同时登记与之直接配合的共享渲染样式 `src/styles/` 与遗留提示词样式模块 `src/Promptmodules/`。

## 快速定位

### 主窗口外壳与设计令牌

| 文件 | 职责 | 关键说明 |
|------|------|----------|
| `src/renderer/index.html` | 主窗口三栏工作台 DOM 骨架、模态框与样式表加载顺序 | 新增 DOM 节点需同步更新 `collectRootElements.js` |
| `src/renderer/renderer.js` | 渲染层外壳装配：创建 `appStore`、收集 DOM、初始化全部控制器、订阅 slice 变更与维护 3 个受控全局桥接 | 严禁继续堆砌业务细节，优先拆到 `src/modules/renderer/app/` |
| `src/renderer/splash.html` | 启动时主进程准备服务期间先显示的加载页，复用 `chat.css` 的 `app-boot-loading` 样式，随后被 `index.html` 替换；加载页上有一只背书包赶来的 Unico（`boot.webp`），与 `index.html` 的启动屏一致 | 由 `main.js` 的 `showStartupSplash` 加载；只放静态标记，不加脚本 |
| `src/renderer/lucide-adapter.js` | 将离线图标占位映射为内联 SVG（支持无外网离线显示） | 与 `index.html` 图标标识配合 |
| `src/renderer/styles/tokens.css` | 全局设计令牌（浅色 `:root` 与暗色 `body.dark-theme`，含 `--dsh-bg-surface` 等核心变量） | 新增视觉颜色必须走 CSS 变量 |
| `src/renderer/styles/shell.css` | 窗口标题栏、顶栏导航、按钮与主壳层布局 | 适配无边框窗口拖拽区 `-webkit-app-region` |
| `src/renderer/styles/workspace.css` | 左侧学科/话题列表、首页学科总览与空态卡片 | 配合 `workspaceController.js` |
| `src/renderer/styles/chat.css` | 对话流消息气泡、输入区、工具时间轴、记忆召回胶囊；启动屏的 Unico 入场与收起时淡出（`is-leaving`，`renderer.js` 的 `setAppBootLoading` 控制）；对话内题卡作答反馈左侧有 Unico（答对竖大拇指 `right.webp`，其余是思考 `think.webp`），选中的正确项轻弹、错误项轻晃，减少动态效果时不动 | 配合 `messageRenderer.js` 与 `dshMessageBlocks.js` |
| `src/renderer/styles/sidepanel.css` | 右侧功能面板（资料书架、笔记库、主动记忆中心、DSH 学习工作台、设置弹窗） | 全仓最大样式文件，改动时务必同时核验明暗双主题 |
| `src/renderer/styles/reader.css` | 资料阅读器、导读卡、段落高亮与引用定位样式 | 配合 `readerController.js` |
| `src/renderer/styles/responsive.css` | 窄屏/分屏响应式断点（`<= 920px` 移动端单栏切换、`1024px` 分屏适配） | 配合 `mobileWorkspaceController.js` |

### 关联共享样式与提示词模块（由本知识库连带治理）

| 目录 / 文件 | 职责 |
|-------------|------|
| `src/styles/messageRenderer.css` | 消息气泡内部 Markdown/代码块/表格/思考指示器与工具块基础样式（受 `renderer-architecture-guardrails.test.js` 扁平思考条约束） |
| `src/styles/base.css`, `layout.css`, `components.css`, `chat.css`, `themes.css`, `animations.css`, `notifications.css`, `search.css` | 共享基础样式、动画、通知与搜索高亮样式 |
| `src/Promptmodules/original-prompt-module.js`, `src/Promptmodules/prompt-modules.css` | 兼容沿用的提示词编辑辅助脚本与样式 |

## 核心契约

- **受控全局表面**：`renderer.js` 允许挂载到 `window` 的桥接严格限定为 3 个：`window.sendMessage`、`window.updateSendButtonState`、`window.__unistudyDebugState`（受 `tests/renderer-architecture-guardrails.test.js` 强约束）。
- **状态订阅**：`renderer.js` 必须通过 `store.subscribe('settings' | 'session' | 'source' | 'composer', ...)` 响应状态变化，禁止缓存可变状态快照（`const state = store.getState()`）。
- **旧样式退役护栏**：历史遗留单文件 `src/renderer/style.css` 已彻底退役，禁止重新创建或从 `text-viewer.html` 引用。

## 约定与不变量

- 严禁在 `src/renderer/**` 引入 `electron`、`fs`、`child_process` 或 `src/modules/main/**`。
- `tokens.css` 必须在浅色与 `body.dark-theme` 下成对定义语义色变量，确保所有新增卡片与 Canvas 在深浅色模式下对比度清晰。
- 文字色 `--dsw-alias-label-secondary / tertiary / caption / dimmed` 在 base 与 layer 背景上都要达到 WCAG AA 4.5:1（浅色 caption 不低于 rgb(105,110,117)，深色 caption 不低于 rgb(150,156,166)）；调色前先算对比度，不要用 neutral-bluish-400/500 当正文或说明文字。
- 界面文字（标签、提示、toast、命令面板、示例数据与提示词）不写内部或第三方产品名（DeepSeek Harness、Cordis、TagMemo、NotebookLM、Duolingo 等），改写成功能本身（学习引擎、插件、记忆联想、词块拼装）；只有「关于」页的致谢保留上游名称。
- 头像临时预览 `agentAvatarPreviewObjectUrl` 必须在替换或清理时调用 `URL.revokeObjectURL`。

## 反模式

- 不要在 `renderer.js` 新增全局 `window.*` 变量（如 `window.globalSettings`）或重新引入已退役的 `createStoreView()`。
- 不要在 `src/styles/messageRenderer.css` 给 `.thinking-indicator.unistudy-thinking-skeleton` 添加渐变、阴影、滤镜或缩放动画（会被架构护栏单测直接拦截）。
- 不要在未验证 1024px 分屏与暗黑模式的情况下向 `sidepanel.css` 硬编码浅色背景（如 `#ffffff`）。

## 验证

```bash
node --test tests/renderer-architecture-guardrails.test.js tests/renderer-shell-contract.test.js tests/renderer-layout.test.js tests/renderer-workspace-bootstrap.test.js
```
