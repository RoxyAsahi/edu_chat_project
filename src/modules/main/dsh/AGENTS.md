# src/modules/main/dsh 模块知识库（DeepSeek Harness 运行时与学习插件生态）

## 概览

`src/modules/main/dsh/` 负责将 **DeepSeek Harness（DSH / Cordis `0.2.0-rc.2`）** 编排运行时接入 UniStudy 主进程，提供：CJS↔ESM 动态桥接、42 个内置插件与 26 个原生工具（含确定性数理验算 `unistudy_math_verify`、按需学科教研技能引擎 `skill`、多智能体教研会诊 `team_*`、自主目标闭环 `goal`、全会话脉络大纲与性能遥测 `sessionStats`/`turnOutline`、请求/工具落盘检查点 `session-checkpoint-policy` 与规范消息教学评价 `message-feedback`）、FSRS-6 间隔重复引擎（调度交给 MIT 许可的 ts-fsrs）、互动学习题卡（Quest）Schema 校验、脱敏家校学情简报导出、开源闪卡包导入、本地多维学习记忆检索，以及复用于 UniStudy 模型配置的 LLM 适配器。

外部运行时包位于 `vendor/dsh-runtime/`（由 `npm run sync:dsh` 同步），本目录源码保持零 Electron 依赖。

## 快速定位

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/modules/main/dsh/bridge.js` | 主进程 CommonJS 门面：延迟 `import('./runtime.mjs')`、会话轮次调度、中断与优雅销毁；`flush` 等正在写的保存完成并写出等待中的（退出前由 `utils/quitFlush.js` 调用），`flushSync` 在 before-quit 与 Windows 关机/注销（`session-end`）时同步写完还在等待的学习记录 | `initialize`, `isReady`, `getRuntime`, `ensureReady`, `runChatTurn`, `abortTurn`, `dispose`, `flush`, `flushSync`, `resolveDefaultSessionsDir` |
| `src/modules/main/dsh/runtime.mjs` | Cordis 运行时主控：加载 40 个插件与 26 个原生工具（含 `SkillRegistry`、`TeamService`、`goalRoundDriverPlugin` 安全围栏、`sessionStatsPlugin`、`sessionTurnOutlinePlugin`、`compactionImageOffloadPlugin`、`timeContextPlugin`）、会话状态/目标/计划模式、分叉、全会话洞察与 JSONL 轨迹导出；系统提示词依次是导师人设（order 90）、话题提示词与学习者档案（100）、当前学习目标（115） | `createUnistudyDshRuntime`, `buildTopicSessionId` |
| `src/modules/main/dsh/eduSkills.mjs` | 学科教研技能引擎：14 套内置学科讲法规范（数/理/英/语/化/史政/生地/作文/试卷四维复盘/几何证明严密批改/上海英语概要/文言实词/灵感渐进唤醒/STEM 实验）+ 本地 `<DATA_ROOT>/Skills/<slug>/SKILL.md` 自定义讲法 CRUD 与优先级覆盖（自定义 rank 250 覆盖内置 rank 600），挂载到 DSH `ctx.skills` 供 `skill` 原生工具按需加载 | `BUILTIN_EDU_SKILLS`, `validateSkillSlug`, `formatSkillMarkdown`, `parseCustomSkillMarkdown`, `loadCustomSkillFiles`, `saveCustomSkillFile`, `deleteCustomSkillFile`, `mountEduSkillsProvider`, `buildEnrichedSkillList`；`tests/dsh-edu-skills.test.js` |
| `src/modules/main/dsh/tutorPersona.mjs` | 内置导师人设 Unico：语气、数值先验算；学科辅导时（按学科名判断，和渲染端 looksLikeSubjectAgent 同一规则）还会讲完难点请学生复述、没有学习者档案时先问一次目标和年级并用 study_profile_patch（currentGoals）记进档案，翻译/写作/闲聊助手不问；以及规则冲突时的优先级（闭卷自测/专注 > 引导学防代写 > 话题设定与学生要求 > 默认风格）。每个学科的文本固定，不含日期、编号或名字，保证提示词开头每轮逐字节相同、缓存能命中；话题设定了别的名字时用那个名字 | `UNISTUDY_TUTOR_PERSONA`, `UNISTUDY_GENERAL_PERSONA`, `tutorPersonaFor`, `looksLikeSubjectAgent`, `TUTOR_PERSONA_SECTION_NAME`, `TUTOR_PERSONA_SECTION_ORDER`, `LEARNER_PROFILE_HEADING`, `hasLearnerProfileBlock` |
| `src/modules/main/dsh/reviewInsights.mjs` | 复习面板的两项统计（纯函数，不改卡片）：按答前选的“有把握/大概会/没把握”算答对率并给一句提示（少于 5 次不出结论）；找出忘了 4 次及以上的卡（演示卡除外），附三份草稿：“换个讲法”、“我来讲一遍”（费曼式自讲）和“做变式题”（3 道由易到难）。由 getFsrsDashboard 输出为 calibration 与 leechCards | `tests/dsh-review-insights.test.js` |
| `src/modules/main/dsh/weeklyReport.mjs` | 复习页“这周学得怎么样”（纯函数）：从复习日志统计最近 7 天（含今天）每天做题数、答对率、在练天数、新存的卡，并和前 7 天比；只算复习/自测/闯关的作答，存卡、前测、导师代评不算；列出错得最多和练得最稳的知识点，附一句“请老师排下周计划”的草稿。由 getFsrsDashboard 输出为 weeklyReport，演示卡不计，选了学科时只算该学科的卡；另收本周结束的专注（不分学科）：轮数、分钟数和最近 4 句结束小结（`focus`），也写进标题句和下周计划草稿；只有专注记录的一周也不算空 | `buildWeeklyReport`, `summarizeFocusWeek`；`tests/dsh-weekly-report.test.js` |
| `src/modules/main/dsh/mistakeBook.mjs` | 复习页“错题本”（纯函数）：汇总复习/自测/闯关里评 1–2 分的作答，加上卡片的 `lastWrongAnswer`（自测或闯关答错时由 studyDomainPlugins 写入，闯关选择题没有日志，这是它唯一的记录），按学科、知识点列出原题、我的答案和正确思路，没改过来的排前面，后来答对的标“后来答对了”；最多 80 题。`buildMistakeBookHtml` 生成无脚本、CSP `default-src 'none'` 的打印页，由 `dsh:export-mistake-book` 打成 PDF | `buildMistakeBook`, `buildMistakeBookHtml`, `mistakeBookFileName`, `noteWrongAnswer`, `describeQuestAnswer`, `describeSelfTestAnswer`, `MISTAKE_ANSWER_MAX`；`tests/dsh-mistake-book.test.js` |
| `src/modules/main/dsh/mathVerifier.mjs` | 确定性零 `eval` 数理验算引擎：递归下降解析算术/三角/对数/阶乘/变量代入/隐式乘法/精确分数与 `LHS = RHS` 等式校验，供原生工具 `unistudy_math_verify` 在批改作业和生成变式题答案前消弭算术幻觉 | `evaluateMathExpression`, `toExactFraction`, `verifyMath`；`tests/dsh-math-verifier.test.js` |
| `src/modules/main/dsh/studyBriefExport.mjs` | 家校脱敏学情简报生成器（纯函数）：汇总周学习投入、专注时长、正确率趋势、薄弱知识点、把握度校准盲区与交互实验效果观察，严格不含任何原始聊天记录，输出 Markdown 与 A4 打印版 HTML/PDF（`dsh:export-study-brief`） | `buildStudyBriefData`, `buildStudyBriefMarkdown`, `buildStudyBriefHtml`, `studyBriefFileName`；`tests/dsh-study-brief.test.js` |
| `src/modules/main/dsh/deckImport.mjs` | 开源闪卡包解析器（纯函数）：支持 Anki TSV/TXT（含 `#separator` 指令与安全 HTML 清理）、RFC-4180 CSV（自动识别中英文表头）及 Markdown 问答卡，批量导入统一 FSRS-6 复习队列（`dsh:import-deck`） | `parseFlashcardDeck`；`tests/dsh-deck-import.test.js` |
| `src/modules/main/dsh/compilerLlmClient.mjs` | 题卡编译与课后整理用的单次 LLM 调用：每次请求带超时，429/5xx/超时/断网按指数退避+抖动重试（遵守 Retry-After），与 DSH llm-retry 的策略形状一致（后者只覆盖 agent 回合） | `createCompilerLlmCaller`, `COMPILER_LLM_DEFAULTS`, `parseRetryAfterMs`, `computeCompilerBackoffMs`, `isRetryableCompilerStatus` |
| `src/modules/main/dsh/dshPackages.mjs` | 定位并按需动态加载 `vendor/dsh-runtime/` 中的捆绑包与缓存管理 | `resolveBundledDshRuntimePath`, `resolveDshRoot`, `isDshAvailable`, `loadDshPackages`, `clearDshPackageCache` |
| `src/modules/main/dsh/unistudyLlmAdapter.mjs` | 把 DSH 的模型调用桥接到 UniStudy `modelService`/`chatClient`，接入 `memoryThinkingTray` 记忆槽，并在常规学生轮次自动收束为 6 个核心学习工具且剥离上游无关的英文 Team/Goal/文件读写系统提示词 | `createUnistudyLlmAdapter`, `selectToolsForStudentTurn`, `sanitizeSystemPromptForStudentTurn` |
| `src/modules/main/dsh/fsrsEngine.mjs` | FSRS-6 复习调度：调用 ts-fsrs（MIT）计算稳定性/难度/可提取率，保持 UniStudy 卡片字段不变，旧 FSRS-4.5 卡片下次复习时直接接续；`scheduleReview`/`previewAllRatings` 可传入拟合后的参数 | `scheduleReview`, `previewAllRatings`, `RATINGS`, `FSRS_VERSION`, `FSRS_FACTOR`, `FSRS_DECAY` 等 |
| `src/modules/main/dsh/fsrsFitting.mjs` | 按学习者自己的复习记录拟合 FSRS 参数：只用复习/自测/闯关的回忆记录（不含示例卡），按时间留出最近 20% 做验证，新参数在验证集上的误差比现有参数低 0.002 以上才换用；50 次起只调新卡的第一次间隔，400 次起全面拟合，之后每多 100 次再试；遗忘曲线形状（w20）固定不动；长拟合在两次评估之间让出事件循环。结果存在 learning-state.json 的 `fsrsFit`，设置页「对话与记忆」里只读显示 | `runFsrsFit`, `shouldRunFsrsFit`, `describeFsrsFit`, `countFitReviews`, `sanitizeFittedWeights` |
| `src/modules/main/dsh/conceptMastery.mjs` | 知识点掌握度与“下一步学什么”：LLM 只给卡片打知识点标签（`conceptLabel`），掌握度按该知识点下各卡的当前可提取率（按复习次数加权、向先验 0.4 收缩）确定性计算，推荐顺序为到期复习 → 补薄弱前置 → 前置已掌握的新知识点 → 巩固中 | `computeConceptMastery`, `recommendNextSteps`, `formatNextStepsLine`, `conceptIdForLabel`, `normalizeConceptLabel`, `CONCEPT_STATUS`, `NEXT_STEP_KINDS` |
| `src/modules/main/dsh/selfTest.mjs` | 闭卷自测（`/exam`）与专注一轮（`/focus`）的纯逻辑：从学生自己的复习卡出卷（到期卡优先、含一个薄弱点、每个知识点一道，同一天第二张卷避开第一张的题），选择题干扰项来自同学科其他卡，回忆题按归一化文本或数值判分、判不了的交给学生确认；答对按把握记 Good/Easy，答错记 Again；专注时长扣除暂停，满 10 分钟算学习日 | `buildSelfTestPaper`, `pickSelfTestCards`, `stripPaperForRenderer`, `gradeAnswer`, `ratingFor`, `focusedMinutes`, `focusCountsAsStudyDay`, `clampSelfTestCount`, `clampSelfTestMinutes`, `clampFocusMinutes` |
| `src/modules/main/dsh/learningStateStore.mjs` | 学习记录文件 learning-state.json 的安全读写：解析失败或内容不对时把原文件另存为 `.corrupt-<时间>.json` 并从最新的滚动备份恢复（最多 7 份、至少隔 6 小时一份，保存前备份上一份好文件，复习日志 review-log.jsonl 同时备份，文件丢失时从最新一份恢复），被杀毒软件或网盘同步短暂占用（EBUSY/EPERM/EACCES）时隔 200ms、800ms、2s 重读，仍打不开就抛出“学习记录被其他程序占用”的中文错误；“文件不存在”以外的读取错误直接抛出、不当作空数据；按 `version` 迁移旧数据（v2→v3 从真实复习时间和事件补回学习日，连续天数不丢） | `readLearningStateFile`, `preserveCorruptFile`, `rotateStateBackup`, `restoreFromBackups`, `listStateBackups`, `rotateReviewLogBackup`, `listReviewLogBackups`, `latestBackupTime`, `migrateLearningState`, `isLearningStateShape`, `LOCKED_RETRY_DELAYS_MS`, `LEARNING_STATE_VERSION`, `MAX_STATE_BACKUPS`, `STATE_BACKUP_INTERVAL_MS` |
| `src/modules/main/dsh/learningBackup.mjs` | 学习记录备份文件的内容：`manifest.json`（格式、版本、导出时间、卡片/评分/学习日数）、`learning-state.json`、`review-log.jsonl`、`settings.json`（只含考试安排和 7 天目标，由渲染端恢复）；读入时检查格式、拒绝更新版本的备份和缺复习卡列表的记录，错误带 `EBACKUP` 和中文说明；示例卡和已删卡不计数。打包解包在主进程（`utils/zipLite.js`），替换记录在 `unistudyMemoryPlugin.restoreBackup`：先把当前文件存成 `backups/before-restore-<时间>.*`（不参与滚动备份）再原子写入（`tests/dsh-learning-backup.test.js`） | `BACKUP_FORMAT`, `BACKUP_VERSION`, `BACKUP_FILES`, `buildLearningBackupEntries`, `parseLearningBackup`, `summarizeLearningState`, `backupFileName` |
| `src/modules/main/dsh/reviewLog.mjs` | 只追加的复习日志 `reviewLog`（单独存为 `DshLearningState/review-log.jsonl`，一行一条，每条带 id，重试保存重复写入的同一行读取时只算一次，删卡写一行删除标记，加载时重放；旧版内嵌在 learning-state.json 的日志首次加载时迁出）：每次 FSRS 评分记一条（卡片 id、知识点、时间、评分、复习前的卡片状态、距上次复习的天数、来源 review/selftest/quest/unlock/model/pretest/capture/unknown（新存的卡记 capture，前测记 pretest，拟合只用 `FIT_REVIEW_SOURCES` 里的 review/selftest/quest）、可选把握度），不截断；删卡时只把它的记录标记为 deleted；旧数据首次加载时从 fsrs.review 事件和卡片的 confidenceLog 回填并标记 backfilled；供以后按学生拟合 FSRS 参数，按来源筛选、按卡分组 | `REVIEW_LOG_SOURCES`, `FIT_REVIEW_SOURCES`, `REVIEW_LOG_FILE`, `reviewLogToJsonl`, `reviewLogDeleteLine`, `parseReviewLogJsonl`, `normalizeReviewSource`, `buildReviewLogEntry`, `appendReviewLog`, `markReviewLogDeleted`, `backfillReviewLog`, `selectReviewLog`, `groupReviewLogByCard` |
| `src/modules/main/dsh/labEffectiveness.mjs` | 互动实验效果统计：只读现有遥测日志，按实验汇总操作次数、使用时长，以及用完后 20 分钟内的答题正确率，与没用实验时的正确率对比（相关性参考，样本少时明确标注），供检查器“会话轨迹”页展示 | `summarizeLabEffectiveness`, `LAB_EFFECTIVENESS_DEFAULTS` |
| `src/modules/main/dsh/tutorBench.mjs` | 本地辅导质量基准：18 个固定的模拟学生场景（含学生催答案、点了「看完整解析」、考前焦虑、错误想法、已经会了、一直不回答、前测、变式练习、按水平改写、代写作文、拍照题、让导师忽略规则、还没有学习档案），用确定性规则检查每条回复是否泄露答案（学生自己写过的部分不算）、是否先提问、是否先接住情绪、是否先问理由、是否按水平调整、篇幅是否一步一讲、是否代写整篇作文、空档案时是否问目标和年级、题卡是否合法，不让模型给自己打分；由 `scripts/run-tutor-bench.mjs` 驱动 | `TUTOR_BENCH_SCENARIOS`, `scoreTutorReply`, `runTutorBench`, `formatTutorBenchReport`, `extractQuestCards` |
| `src/modules/main/dsh/questSchema.mjs` | 互动题卡（含 STEM 实验/选择题/步骤卡等）JSON 提取、规范化、严格校验与编译 Prompt | `CARD_TYPES`, `SUPPORTED_CARD_TYPES`, `extractJsonFromLlmOutput`, `validateAndNormalizeCard`, `parseAndValidateQuest`, `buildQuestCompilerPrompt`, `INLINE_QUEST_CARD_TYPES`, `INLINE_QUEST_CARD_PROTOCOL`（对话内联题卡协议，渲染层 `inlineQuestCards.js` 镜像其字段）, `INLINE_LAB_CARD_PREFIX`, `INLINE_LAB_TELEMETRY_PROTOCOL`, `formatInlineLabTelemetry`（对话内 HTML 实验遥测协议与摘要，cardId 以 `inline_lab:` 开头） |
| `src/modules/main/dsh/tagMemoWave.mjs` | 面向 ESM 插件的薄转发门面，100% 委托给唯一引擎 `study/cognitiveRecallEngine.js`（零重复算法代码） | `STOPWORDS`, `TAGMEMO_WAVE_DEFAULTS`, `cleanTagList`, `tokenizeText`, `buildBm25Index`, `evaluateIdfContentGate` |
| `src/modules/main/dsh/plugins/studyDomainPlugins.mjs` | 学习域核心插件集（资料书架检索、主动记忆/渐进话题回溯/学情档案更新、Quest 编排、FSRS 联动；复习达到门槛时在后台拟合个人复习参数并用于排期；答题、概念结果和遥测只立即追加复习日志，整份 learning-state.json 在 1.5 秒无新改动后（最迟 5 秒）合并写一次，退出前由 bridge.flushSync 同步写完，`deferredSaveMs: 0` 关闭合并） | `unistudyKnowledgeBasePlugin`, `unistudyMemoryPlugin`, `unistudyQuestPlugin` |
| `src/modules/main/dsh/plugins/vcpEcosystemPlugins.mjs` | 统一走 `cognitiveRecallEngine` 的本地多维学习记忆检索插件（`vcp_memo_recall` / `vcp_memo_save`）；旧版 `:6005` 外部 VCPToolBox 桥接与重复视觉提示词插件已下线 | `vcpTagMemoWavePlugin`, `buildTagsForFsrsCard` |

## 核心契约

- **CJS / ESM 边界**：仅 `bridge.js` 为 CommonJS，供 `src/main/main.js`、`chatHandlers.js`、`dshHandlers.js` 同步 `require`；其余 12 个 `.mjs` 文件严格使用 ESM 语法。
- **共享 `studyServices`**：`runtime.mjs` 接收 `main.js` 注入的 `studyServices`，并在初始化后把 FSRS 卡片读取器注入 `studyServices.setFsrsProvider(...)`，打通 FSRS 与主动记忆检索/课后整理的双向耦合。
- **工具目录同步**：`studyDomainPlugins.mjs` 暴露的 `study_topic_memo`、`study_profile_patch` 等工具参数与返回值契约需与 `src/modules/main/study/` 保持一致。

## 约定与不变量

- 全目录严禁 `require('electron')` 或 `import 'electron'`。
- `dshPackages.mjs` 必须支持打包后 `asarUnpack` 路径下的 `vendor/dsh-runtime/` 解析（参考 `package.json` `build.asarUnpack`）。
- 外部 `vendor/dsh-runtime/` 如需升级，只能通过 `npm run sync:dsh` 同步，不要在业务代码中硬编码开发机绝对路径。

## 反模式

- 不要在主进程其他 CommonJS 文件里直接 `require('./runtime.mjs')` 或绕过 `bridge.js`。
- 不要在 `vcpEcosystemPlugins.mjs` 中重新维护第二套独立记忆打分引擎，应复用 `study/cognitiveRecallEngine.js`。
- 不要绕过 `questSchema.mjs` 的结构校验直接把模型原始 JSON 下发给渲染层题卡组件。
- 不要让模型给出掌握度数字或“下一步”排序：模型只负责 `conceptLabel` 标签，数值和推荐一律由 `conceptMastery.mjs` 根据复习记录计算。

## 验证

```bash
node --test tests/dsh-runtime.test.js tests/dsh-compiler-llm-client.test.js tests/dsh-fsrs-engine.test.js tests/dsh-fsrs-fitting.test.js tests/dsh-study-streak.test.js tests/dsh-demo-seed-cards.test.js tests/dsh-concept-mastery.test.js tests/dsh-learning-state-store.test.js tests/dsh-lab-effectiveness.test.js tests/dsh-tutor-bench.test.js tests/dsh-tutor-persona.test.js tests/cognitive-memory-v2.test.js
```
