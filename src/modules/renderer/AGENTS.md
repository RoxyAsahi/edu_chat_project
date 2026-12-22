# src/modules/renderer 模块知识库（核心消息渲染管线与 Viewer 窗口）

## 概览

`src/modules/renderer/` 承载 UniStudy 最核心的**特色气泡高保真渲染管线**、**流式三分区增量渲染**、**安全 HTML/CSS 消毒**、**预览沙箱与可见性资源回收**，以及独立的文本/图片 Viewer 辅助窗口。子目录 `app/`（业务控制器）与 `deskpet/`（桌宠渲染器）各有独立 `AGENTS.md`。

## 快速定位

### 消息渲染与流式管线核心

| 文件 | 职责 | 关键导出 / 作用 |
|------|------|-----------------|
| `src/modules/renderer/messageRenderer.js` | 高保真消息渲染主引擎（Markdown、KaTeX、Mermaid、裸 HTML/SVG、HTML/Three.js iframe 预览、引用与卡片挂载；等待回复时显示中文“正在思考”与想事情的小 Unico `think`，图由 `app/dom/unicoArt.js` 提供） | 复用 `dshMessageBlocks.js` 与 `dataset.renderedSig` 防重绘 |
| `src/modules/renderer/streamManager.js` | 流式回复三分区管理（思维链 / stable / tail）、morphdom 增量更新、工具事件追加与最终收口 | `initStreamManager`, `startStreamingMessage`, `appendStreamChunk`, `appendToolStatusEvent`, `getActiveStreamingMessageId`, `findExplicitStablePrefix` |
| `src/modules/renderer/inlineQuestCards.js` | 对话内联 Quest 题卡：解析 ```quest-card 围栏（choice_scaffold / active_recall），挂载交互卡片；选择/评分只填草稿或派发 FSRS 事件，从不自动发送。作答前先估把握（作答后对照结果给校准反馈）；选择题答过一次才能看提示，3 个以上选项第一次答错可再选一次；选择题结果也进 FSRS，重试或看提示最高只记“模糊” | `transformInlineQuestFences`, `mountInlineQuestCards`, `normalizeInlineQuestCard`, `describeCalibration`, `choiceFsrsRating`, `recallFsrsRating`, `INLINE_QUEST_DRAFT_EVENT`, `INLINE_QUEST_FSRS_EVENT` |
| `src/modules/renderer/pretestSummary.js` | 前测结果小结：同一条消息里的前测题卡下放一排色点（已掌握 / 还不稳 / 要学 / 以为会了），全部做完派发 `unistudy:pretest-complete`，由 renderer 查复习队列填入「明天复习 N 题（其中前测 k 题）」 | `pretestDotTone`, `attachPretestSummary`, `markPretestCard`, `countDueByTomorrow`, `countPretestDueByTomorrow`, `buildTomorrowLine`, `PRETEST_COMPLETE_EVENT` |
| `src/modules/renderer/inlineLabTelemetry.js` | 对话内 HTML 实验遥测桥：预览 iframe 里注入可选的 `window.UniStudyLab.report()`，父页面校验来源后清洗快照，节流去重后走现有 `dshRecordLabTelemetry`；不改变原有 HTML 渲染。同时提供 HTML/Three.js 预览的 sandbox（无 `allow-same-origin`，AI 页面拿不到父页面的 chatAPI/密钥）和沙箱内的内存版 localStorage/sessionStorage/cookie | `sanitizeLabTelemetryState`, `buildLabBridgeScript`, `PREVIEW_IFRAME_SANDBOX`, `buildSandboxStorageShimScript`, `createLabTelemetryThrottle`, `INLINE_LAB_TELEMETRY_MESSAGE`, `INLINE_LAB_TELEMETRY_EVENT` |
| `src/modules/renderer/dshMessageBlocks.js` | 思维链折叠卡、DSH 工具调用时间轴与 AI 主动记忆召回胶囊 HTML 构建；界面上只用中文标签与去 JSON 化简明摘要（工具卡写「输入/结果」，记忆胶囊只说为什么想起、不露内部打分，由 `tests/renderer-ui-banned-terms.test.js` 守住） | `buildDshToolTimelineHtml`, `humanizeDshToolSummary`, `buildMemoryRecallCapsuleHtml`, `extractReasoningSummaryLine`, `formatDshToolDuration` |
| `src/modules/renderer/contentPipeline.js` | 消息内容多阶段预处理管线 | 协议块剥离、片段切分与后处理 |
| `src/modules/renderer/contentProcessor.js` | Markdown、公式、代码块、HTML 片段与特殊语法解析转换器；内置离线 `THREE.OrbitControls` 轨道交互补丁与 CDN/ESM `three` 导入重写，确保离线沙箱内 3D 场景可直接拖拽旋转与滚轮缩放；可视化预览就绪时画面从模糊中浮现并轻轻亮边（样式在 `messageRenderer.css`，减少动态效果时不动）；加载中显示思考的 Unico，出错或空白时显示带 Unico 的中文提示卡，原始报错只放在小字和悬停提示里；图表画不出来时同样用 Unico 提示 | `processRenderedContent`, `installOfflineOrbitControls`, `normalizeThreeJsCodeImports`, `normalizeThreeJsHtmlImports` |
| `src/modules/renderer/markdownCodeDomainScanner.js` | 扫描与隔离 Markdown 代码围栏/行内代码域，防止正文替换误伤代码 | `collectMarkdownCodeDomains`, `replaceMarkdownCodeDomains` |
| `src/modules/renderer/domBuilder.js` | 消息骨架 DOM 构建、时间戳格式化与用户消息布局应用 | `createMessageSkeleton`, `formatMessageTimestamp`, `applyUserMessageLayoutState` |
| `src/modules/renderer/safeHtml.js` | 基于 DOMPurify 的安全 HTML 消毒与 Markdown 安全渲染 | `renderMarkdownToSafeHtml` |
| `src/modules/renderer/scopedCss.js` | 裸 HTML 气泡内嵌 `<style>` 作用域重写，防止污染主应用样式 | 唯一共享 CSS 作用域入口 |

### 交互、媒体、动画与性能优化

| 文件 | 职责 | 关键导出 / 作用 |
|------|------|-----------------|
| `src/modules/renderer/visibilityOptimizer.js` | 长对话可见性优化：离开视口时暂停动画/媒体/Canvas/Three.js 并回收资源 | `createVisibilityOptimizer`, `initializeVisibilityOptimizer`, `observeMessage`, `pauseMessageAnimations`, `resumeMessageAnimations` |
| `src/modules/renderer/vendorLazyLoader.js` | 大体积 vendor 脚本按需加载：three.min.js 在需要 3D 时加载（消息里的内联代码用到全局 THREE 也会先加载），emoji-picker 在打开表情选择前加载、启动空闲后预取；同一脚本只加载一次，失败可重试 | `createVendorLoader`, `installVendorLoader`, 挂到 `window.UniStudyLazyVendor`（`ensureThree`, `ensureEmojiPicker`） |
| `src/modules/renderer/animation.js` | 消息进出场与内容内嵌动画调度及销毁清理；three.js 优先经 `UniStudyLazyVendor.ensureThree` 加载，避免第二个脚本覆盖已打补丁的 THREE | `loadThreeRuntime`, `processAnimationsInContent`, `cleanupAnimationsInContent`, `animateMessageIn`, `animateMessageOut` |
| `src/modules/renderer/messageCitations.js` | 资料书架引用徽章注入、悬浮预览与点击跳转阅读器 | 引用编号与原文片段定位 |
| `src/modules/renderer/messageContextMenu.js` | 聊天气泡右键菜单模型（复制/编辑/重发/收藏笔记/删除等） | `buildChatContextMenuModel` |
| `src/modules/renderer/imageHandler.js` | 消息图片加载、缩放与点击查看器绑定 | `initializeImageHandler`, `setContentAndProcessImages` |
| `src/modules/renderer/emoticonManager.js` | 表情包面板加载、检索与点击插入 | 本地表情库管理 |
| `src/modules/renderer/emoticonUrlFixer.js` | 将伪路径表情标识修正为实际可加载本地 URL，并在入 DOM 前改写 `<img>` 路径（未完成 IPC 初始化时兜底解析内置表情包） | `initialize`, `fixEmoticonUrl`, `fixEmoticonUrlsInHtml`, `isLikelyEmoticonUrl` |
| `src/modules/renderer/inputEnhancerLite.js` | 轻量输入增强与快捷交互辅助 | 输入区扩展行为 |
| `src/modules/renderer/interruptHandler.js` | 流式回复中断触发器 | `interrupt` |
| `src/modules/renderer/colorUtils.js` | 头像主色提取、RGB/HSL 转换与颜色缓存 | `getDominantAvatarColor`, `rgbToHsl`, `hslToRgb`, `avatarColorCache` |
| `src/modules/renderer/ui-helpers.js` | Toast 提示、通用对话框与头像裁剪器（含 `URL.revokeObjectURL` 清理） | 暴露 `window.uiHelperFunctions` |
| `src/modules/renderer/pretext-bridge.js` | PreTeXt 学术排版的渲染桥接（配合打包产物 `pretext.bundle.js` / `pretext.esm.js`） | 离线数学/教科书排版桥 |

### 独立 Viewer 辅助窗口

| 文件 | 职责 |
|------|------|
| `src/modules/renderer/text-viewer.html`, `src/modules/renderer/text-viewer.js` | 独立文本/笔记/代码查看窗口（通过 `window.utilityAPI` 通信，样式引入 `src/renderer/styles/tokens.css`） |
| `src/modules/renderer/image-viewer.html`, `src/modules/renderer/image-viewer.js` | 独立图片缩放/旋转/查看窗口（通过 `window.utilityAPI` 通信） |

## 核心契约

- **DOM 弱引用缓存**：`streamManager.js` 的 `elementContentLengthCache` 必须使用 `new WeakMap()`，严禁改为强引用 `Map` 造成长对话 DOM 泄漏。
- **状态保留与资源回收**：DOM 替换、消息删除、弹窗关闭或页面卸载前，必须主动清理 iframe 预览、动画实例、媒体播放、Canvas、Three.js 场景与临时 ObjectURL。
- **单向共享 CSS 作用域**：消息内部样式隔离统一走 `scopedCss.js`，不在业务处手写正则拼补。

## 约定与不变量

- 全目录严禁引入 `electron`、`fs`、`child_process` 或 `src/modules/main/**`。
- `messageRenderer.js` 与 `streamManager.js` 不得向 `window` 挂载已退役全局对象（如 `window.messageRenderer`、`window.streamManager`、`window.toggleEditMode`、`window.messageContextMenu`）。
- `pretext.bundle.js` 与 `pretext.esm.js` 为第三方预构建产物，不要手工改写。

## 反模式

- 不要跳过 `safeHtml.js` 直接将未消毒的模型 HTML 注入受信任主壳层 DOM。
- 不要在流式仅收到 `reasoning` 增量时整块重绘主内容区（会破坏正在运行的交互预览与表单焦点）。
- 不要在 `text-viewer.html` 重新引入已删除的 `renderer/style.css`。

## 验证

```bash
npm run test:renderer:dom
node --test tests/renderer-stream-manager.test.js tests/renderer-html-preview.test.js tests/renderer-css-scope.test.js tests/renderer-visibility-optimizer.test.js tests/renderer-dom-builder.test.js tests/renderer-message-citations.test.js tests/renderer-message-context-menu.test.js tests/renderer-vcpchat-render-pipeline.test.js tests/renderer-ui-helper.test.js tests/renderer-inline-quest-cards.test.js tests/renderer-inline-lab-telemetry.test.js
```
