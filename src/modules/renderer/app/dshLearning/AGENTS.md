# src/modules/renderer/app/dshLearning 模块知识库（DSH 互动学习工作台与 STEM 实验室）

## 概览

`src/modules/renderer/app/dshLearning/` 是 DeepSeek Harness（DSH）互动学习面板、全局命令面板（`Ctrl+K`）、运行时观测弹窗与交互式 STEM 实验室（Three.js 3D 圆锥实验室 + 光学/鸡兔同笼/微积分 SVG 实验室）的前端模块（7 个文件），直接对接 `window.chatAPI.dsh*` 接口。

## 快速定位

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/modules/renderer/app/dshLearning/dshLearningController.js` | 学习工作台主控：Quest 题卡渲染与作答、苏格拉底提示、FSRS 复习仪表盘、目标/计划/Todo 状态与实验室挂载 | `createDshLearningController` |
| `src/modules/renderer/app/dshLearning/dshLearningConstants.js` | 共享转义、内联富文本渲染、IPC 返回解包、贴纸 URL 与来源徽章格式化 | `UNICO_STICKER_BASE`, `escapeHtml`, `renderInlineRichText`, `unwrapIpc`, `stickerUrl`, `formatSourceBadge` |
| `src/modules/renderer/app/dshLearning/commandPaletteController.js` | 全局快捷命令面板（切换学科、打开工具、触发复习、新建话题、执行 DSH 命令） | `createCommandPaletteController` |
| `src/modules/renderer/app/dshLearning/dailySession.js` | “开始今日学习”（`/today`）纯函数：取最多 6 张到期卡按知识点交错排序，补上未被复习覆盖的薄弱点和一个前置已就绪的新知识点，生成填进输入框的会话请求（不自动发送） | `buildDailySessionPlan`, `buildDailySessionRequest`, `interleaveByConcept`, `DAILY_SESSION_HEADER`, `DAILY_SESSION_DEFAULTS` |
| `src/modules/renderer/app/dshLearning/fsrsCardRecorder.js` | 学生自己做的复习卡（笔记闪卡、对话题卡、划词、随堂卡）的唯一记卡入口：统一带上当前学科、话题、作答前把握和要回写的原卡 id（`/today` 复习改写问法也记回原卡；模型写出的卡号只有在 `/today` 发出过时才采用，见 `rememberPlannedCardIds`），并带上选错项的误解标签；前测作答、变式题请求和 AI 同学纠错结果也经它整理后交给主进程记录 | `buildFsrsRecordPayload`, `createFsrsCardRecorder`, `rememberPlannedCardIds`, `getPlannedCardIds`, `normalizeRecordConfidence`, `LEARNING_EVENT`, `learningEventFromQuestDraft`, `buildLearningEventPayload`, `createLearningEventRecorder` |
| `src/modules/renderer/app/dshLearning/recoveryNotice.js` | 学习记录文件损坏后被恢复（或重新开始）时，在复习面板顶部显示一次中文提示，点「知道了」后按恢复时间记住、不再显示；之后再恢复会重新提示（纯逻辑，存储由调用方传入） | `describeRecovery`, `shouldShowRecoveryNotice`, `dismissRecoveryNotice`, `buildRecoveryNoticeMarkup` |
| `src/modules/renderer/app/dshLearning/inspectorModalView.js` | DSH 插件管理、关联检索调试与会话轨迹观测弹窗视图 | `buildWaveRecallResultMarkup`, `buildLabEffectivenessMarkup`, `createInspectorModalController` |
| `src/modules/renderer/app/dshLearning/labs/coneThreeLab.js` | 基于本地 Three.js 的交互式 3D 圆锥几何实验室（母线/底面半径滑条、实时公式联动、完整 WebGL 销毁） | `mountThreeConeLab` |
| `src/modules/renderer/app/dshLearning/labs/stemInteractiveLabs.js` | 纯 SVG 互动实验集合（凸透镜光学成像、鸡兔同笼可视化、微积分切线与定积分实验室） | `buildOpticsLabSvg`, `mountOpticsLab`, `buildChickenRabbitSvg`, `mountChickenRabbitLab`, `buildCalculusLabSvg`, `mountCalculusLab` |

## 核心契约

- **模块化拆分护栏**：`dshLearningController.js` 必须继续引用 `dshLearningConstants.js`、`inspectorModalView.js`、`labs/coneThreeLab.js`、`labs/stemInteractiveLabs.js`（受 `tests/renderer-architecture-guardrails.test.js` 校验）。
- **WebGL 完整销毁护栏（`coneThreeLab.js`）**：卸载 3D 场景时必须依次释放 `geometry.dispose()`、`material.dispose()`、`renderer.forceContextLoss?.()`、`renderer.dispose()`，防止 Electron 多次开关实验后耗尽 WebGL 上下文上限。
- **实验遥测回传**：学生在实验室调节参数或完成观察后，通过 `dshRecordLabTelemetry` 上报主进程，使 AI 能够结合实际操作给出苏格拉底引导。

## 约定与不变量

- `build*Svg` 类函数保持纯字符串生成（无 DOM 副作用），便于脱离浏览器校验几何公式与图形输出。
- 贴纸与本地图标路径走 `stickerUrl()` 相对资源路径，禁止依赖不可用的外部 CDN。

## 反模式

- 不要把 `labs/` 或 `inspectorModalView.js` 的逻辑回塞进 `dshLearningController.js`。
- 不要移除 `coneThreeLab.js` 中的 WebGL 释放调用（会直接触碰 `renderer-architecture-guardrails.test.js` 红线）。
- 不要在未用 `escapeHtml()` 转义的情况下将模型返回的题目文本拼接到 `innerHTML`。

## 验证

```bash
node --test tests/renderer-architecture-guardrails.test.js tests/renderer-p0-p3-enhancements.test.js tests/renderer-daily-session.test.js tests/renderer-fsrs-card-recorder.test.js tests/renderer-lab-effectiveness-view.test.js tests/dsh-runtime.test.js
```
