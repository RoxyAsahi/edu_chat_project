# src/modules/renderer/app/dshLearning 模块知识库（DSH 互动学习工作台与 STEM 实验室）

## 概览

`src/modules/renderer/app/dshLearning/` 是 DeepSeek Harness（DSH）互动学习面板、全局命令面板（`Ctrl+K`）、运行时观测弹窗与交互式 STEM 实验室（Three.js 3D 圆锥实验室 + 光学/鸡兔同笼/微积分 SVG 实验室）的前端模块（7 个文件），直接对接 `window.chatAPI.dsh*` 接口。

## 快速定位

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/modules/renderer/app/dshLearning/dshLearningController.js` | 学习工作台主控：Quest 题卡渲染与作答、苏格拉底提示、FSRS 复习仪表盘（顶部“考试安排”，存到设置 `examPlans`）、对话页顶部的考试倒计时标签（每分钟刷新，点开复习页）、目标/计划/Todo 状态与实验室挂载；复习页底部「备份学习记录」两个按钮（备份到文件 / 从备份恢复，恢复后把备份里的考试安排和 7 天目标写回设置并重新加载面板） | `createDshLearningController` |
| `src/modules/renderer/app/dshLearning/dshLearningConstants.js` | 共享转义、内联富文本渲染、IPC 返回解包、贴纸 URL 与来源徽章格式化 | `UNICO_STICKER_BASE`, `escapeHtml`, `renderInlineRichText`, `unwrapIpc`, `stickerUrl`, `formatSourceBadge` |
| `src/modules/renderer/app/dshLearning/commandPaletteController.js` | 全局快捷命令面板（支持中文拼音首字母检索、星标收藏置顶、最近常用排序、切换学科、打开工具、触发复习、无痕模式与新建话题） | `createCommandPaletteController` |
| `src/modules/renderer/app/dshLearning/pinyinSearch.js` | 零依赖中文拼音首字母提取与多级相关度打分器（精确 > 前缀 > 词边界 > 包含 > 拼音前缀 > 拼音包含 > 模糊子序列，供 `Ctrl+K` 命令面板使用） | `toPinyinInitials`, `scoreCommandMatch`；`tests/renderer-deepstudent-upgrades.test.js` |
| `src/modules/renderer/app/dshLearning/uiCopy.zh.js` | 学生看到的界面用词：今天/理解/练习/复习分组、学习命令名称与提示、术语表和禁用词（命令面板、输入框 / 菜单共用） | `UI_GROUPS`, `UI_NAV`, `UI_COMMANDS`, `UI_TERMS`, `BANNED_UI_TERMS`, `uiCommand` |
| `src/modules/renderer/app/dshLearning/dailySession.js` | “开始今日学习”（`/today`）纯函数：取最多 6 张到期卡按知识点交错排序，补上未被复习覆盖的薄弱点和一个前置已就绪的新知识点，生成填进输入框的会话请求（不自动发送）；有考试临近时由调用方传入考试和对应的复习/新内容比例（`allowNew: false` 时不排新知识点），请求开头写明离考试还有几天，考前 3 天先做闭卷自测 | `buildDailySessionPlan`, `buildDailySessionRequest`, `interleaveByConcept`, `DAILY_SESSION_HEADER`, `DAILY_SESSION_DEFAULTS` |
| `src/modules/renderer/app/dshLearning/classCards.js` | 课前预习（`/preview`）和课后复盘（`/recap`）纯函数：按课名（命令后写的或当前课题名）、课题资料名、复习面板里要补/要巩固的知识点和最近的考试，生成一张约 10 分钟的请求填进输入框；预习三句话概览、两道旧知识检查、带着听的问题和关键词，复盘先闭卷回忆再对照查漏、出题（写 conceptLabel 进复习队列）；没有课名时让导师先问 | `buildPreviewRequest`, `buildRecapRequest`, `resolveClassTopic`, `weakConceptLabels`, `PREVIEW_HEADER`, `RECAP_HEADER`；`tests/renderer-class-cards.test.js` |
| `src/modules/renderer/app/dshLearning/examCountdown.js` | 考试日期与考前冲刺（纯函数）：考试存在设置 `examPlans`（名称、日期、某个学科或全部学科，最多 12 场），按日历天数算倒计时，取当前学科最近的一场；剩 8–14 天多复习少新内容，4–7 天只复习和补薄弱点，3 天内冲刺（`/today` 先打开闭卷自测）；顶部“距期中 N 天”标签文字、给导师的一句说明，以及复习页“考试安排”区块（添加/删除，过期的考试在下次修改时去掉） | `normalizeExamPlans`, `daysUntilExam`, `upcomingExam`, `examStage`, `dailyOptionsForExam`, `formatExamCountdown`, `examPlanLine`, `upsertExamPlan`, `removeExamPlan`, `dropPastExams`, `buildExamPlannerMarkup`, `EXAM_STAGE`；`tests/renderer-exam-countdown.test.js` |
| `src/modules/renderer/app/dshLearning/fsrsCardRecorder.js` | 学生自己做的复习卡（笔记闪卡、对话题卡、划词、随堂卡）的唯一记卡入口：统一带上当前学科、话题、作答前把握和要回写的原卡 id（`/today` 复习改写问法也记回原卡；模型写出的卡号只有在 `/today` 发出过时才采用，见 `rememberPlannedCardIds`），并带上选错项的误解标签；前测作答、变式题请求和 AI 同学纠错结果也经它整理后交给主进程记录 | `buildFsrsRecordPayload`, `createFsrsCardRecorder`, `rememberPlannedCardIds`, `getPlannedCardIds`, `normalizeRecordConfidence`, `LEARNING_EVENT`, `learningEventFromQuestDraft`, `buildLearningEventPayload`, `createLearningEventRecorder` |
| `src/modules/renderer/app/dshLearning/recoveryNotice.js` | 学习记录文件损坏后被恢复（或重新开始）时，在复习面板顶部显示一次中文提示，点「知道了」后按恢复时间记住、不再显示；之后再恢复会重新提示（纯逻辑，存储由调用方传入） | `describeRecovery`, `shouldShowRecoveryNotice`, `dismissRecoveryNotice`, `buildRecoveryNoticeMarkup` |
| `src/modules/renderer/app/dshLearning/reviewInsightsView.js` | 复习面板“复习小结”：老是忘的卡（“换个讲法 / 我来讲一遍 / 做变式题”三个按钮都只把请求填进输入框，不自动发送）和“把握感准不准”条形图；没有数据时返回空字符串，不改变原界面 | `tests/dsh-review-insights.test.js` |
| `src/modules/renderer/app/dshLearning/weeklyReportView.js` | 复习页“这周学得怎么样”：四个数字（在练天数、题数、答对率、新卡）、七天柱状图、错得最多/练得最稳的知识点，本周专注轮数、分钟数和每轮结束写的小结，以及“让老师排下周计划”按钮（只把草稿填进输入框，不自动发送）；本周没有记录时返回空字符串 | `tests/dsh-weekly-report.test.js` |
| `src/modules/renderer/app/dshLearning/weeklyGoals.js` | 「这周学得怎么样」里的 7 天目标：几天在练、做多少题、专注多少分钟（存设置 `weeklyGoals`，0 表示不定这一项）；第一次定时按最近 7 天多一点给建议值，之后按滚动 7 天显示每项完成度和「完成 x/y」；「让老师排下周计划」时把目标一句话带进草稿；纯逻辑 + HTML 字符串（事件绑定在 `dshLearningController.js`；`tests/renderer-weekly-goals.test.js`） |
| `src/modules/renderer/app/dshLearning/mistakeBookView.js` | 复习页“错题本”区块：一句概况、最多 3 道没改过来的题预览、按学科和知识点折叠的全部错题；每题提供“出变式题”（同构变式防背答案）与“问老师”（均只填进输入框不自动发送）；“导出 PDF”调 `dshExportMistakeBook` | `buildMistakeBookMarkup`, `flattenMistakeBook`, `mistakeAskPrompt`, `mistakeVariantPrompt`；`tests/renderer-mistake-book.test.js` |
| `src/modules/renderer/app/dshLearning/selfTestModel.js` | 闭卷自测与专注一轮的纯函数：解析 `/exam 圆锥 8题 15分钟` 与 `/focus 50 背单词`、倒计时文本与读屏播报（每分钟一次和最后 1 分钟提醒）、成绩摘要（不出现“0 分”）、导出 Markdown、错题再练请求、专注总结文本 | `parseExamArgs`, `parseFocusArgs`, `formatRemaining`, `timerAnnouncement`, `CONFIDENCE_OPTIONS`, `answeredCount`, `buildResultSummary`, `rowResponseText`, `rowStatusText`, `buildSelfTestMarkdown`, `buildRetryRequest`, `buildFocusSummary`, `FOCUS_SELF_RATINGS` |
| `src/modules/renderer/app/dshLearning/selfTestView.js` | 闭卷自测弹层：先选把握再作答（数字键选项、←/→ 换题）、答案自动保存、倒计时到点自动交卷、交卷前二次确认、结果页（待确认题由学生判对错、导出、错题再练填进输入框、写不进记录时提示稍后保存）；打开期间设 `composer.examActive`，对话里不给完整解析 | `createSelfTestController` |
| `src/modules/renderer/app/dshLearning/focusController.js` | 专注一轮：`/focus` 开始/暂停/继续/结束，已有一轮时先问是否重新开始；用灵动岛计时并把暂停、继续写回记录；一轮结束弹出总结卡（自评、一句话小结（最多 80 字，存进这轮记录、进周报；点“好的”或“再来一轮”时也会顺手保存）、再来一轮），启动时恢复进行中的一轮并补弹关机期间结束的总结 | `createFocusController` |
| `src/modules/renderer/app/dshLearning/inspectorModalView.js` | DSH 插件管理、关联检索调试与会话轨迹观测弹窗视图 | `buildWaveRecallResultMarkup`, `buildLabEffectivenessMarkup`, `createInspectorModalController` |
| `src/modules/renderer/app/dshLearning/eduSkillsModel.js` | 学科讲法、6 套一键学习流（`EDU_WORKFLOW_PRESETS`）、零代码声明式教学场景包（`BUILTIN_STUDY_PACKS` + JSON 安全校验/导出）与多角色教研会诊纯逻辑 | `EDU_TEAM_PRESETS`, `EDU_WORKFLOW_PRESETS`, `BUILTIN_STUDY_PACKS`, `buildWorkflowLaunchSpec`, `validateStudyPackJson`, `serializeStudyPackJson`, `buildStudyPackLaunchSpec`, `filterEduSkills`, `collectSkillSubjectTags`, `buildSkillActivationPrompt`, `buildEduTeamPrompt`, `formatSessionDurationMs`, `formatSessionTelemetrySummary`, `summarizeAgentTeamProjection`；`tests/renderer-edu-synergy.test.js` |
| `src/modules/renderer/app/dshLearning/eduSkillsView.js` | 学科讲法库、场景工作流与教学包（JSON 分享导入）、教研会诊三标签弹窗 + 输入框上方实时折叠协作团条（`TeamDock`） | `createEduSkillsController` |
| `src/modules/renderer/app/dshLearning/messageFeedbackModel.js` | 消息级教学反馈纯逻辑（对接 `@deepseek-ai/dsh-message-feedback`）：4 类学生友好诊断标签（步骤跳太快/缺少直观例子/直接剧透答案了/推导或计算有疑点）、标准分类映射、非自动发送的重讲草稿生成与满意度统计格式化 | `PEDAGOGICAL_FEEDBACK_PRESETS`, `findFeedbackPreset`, `buildFeedbackPayload`, `buildFeedbackRepairPrompt`, `formatFeedbackSummaryBadge`；`tests/renderer-edu-synergy.test.js` |
| `src/modules/renderer/app/dshLearning/trajectoryWaterfallModel.js` | 三泳道交互式会话轨迹瀑布纯逻辑（参考 DSH `ui-trajectory` 与 ZCode `ModelTrajectoryTimeline`）：将事件投影到「目标与控制 / 对话与推理 / 工具与协作」三泳道，支持等序全景与压缩空闲耗时瀑布双模式及实时检索 | `TRAJECTORY_LANES`, `classifyTrajectoryLane`, `filterTrajectoryEvents`, `deriveTrajectoryWaterfall`, `buildTrajectoryWaterfallMarkup`；`tests/renderer-edu-synergy.test.js` |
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
node --test tests/renderer-architecture-guardrails.test.js tests/renderer-p0-p3-enhancements.test.js tests/renderer-daily-session.test.js tests/renderer-exam-countdown.test.js tests/renderer-fsrs-card-recorder.test.js tests/renderer-lab-effectiveness-view.test.js tests/dsh-runtime.test.js
```
