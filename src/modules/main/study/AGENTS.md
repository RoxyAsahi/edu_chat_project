# src/modules/main/study 模块知识库（AI 主动记忆 v2 与对话编排）

## 概览

`src/modules/main/study/` 是 UniStudy **AI 主动记忆 v2** 与学习对话工具编排的核心纯 Node 领域层（14 个模块，**零 Electron 依赖**）。它以「零向量优先的轻量混合关联检索 + KV-Cache 友好的按需后置记忆槽 + 学生学情档案 + 课后记忆整理（人工审批防火墙）」为核心架构，所有持久化落盘在 `<DATA_ROOT>/StudyLogs/`、`StudyDiary/` 与 `StudyMemory/`。

## 快速定位

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/modules/main/study/index.js` | 领域组合根：组装全部记忆服务、共享 FSRS / 整理模型 Provider 钩子 | `createStudyServices` |
| `src/modules/main/study/memoryAnchorParser.js` | 解析 `[@概念]` / `[@!核心概念]` 锚点、推断 `memoryKind`、双时间生命周期字段与无锚点旧日志回退提取 | `parseAnchorsFromContent`, `normalizeAnchors`, `inferMemoryKind`, `VALID_MEMORY_KINDS`, `VALID_LIFECYCLE_STATUSES` |
| `src/modules/main/study/cognitiveRecallEngine.js` | 零向量优先混合关联检索 v3（IDF 门控 + 中文 1/2-gram BM25 + 标签共现多跳扩散 + RiverMemo Topology V3 有界互补预算 `P+G<=C_T` + MetaThinking V3 无参 3-bit 八分位盲区补位 + 认知演化轨迹串联 + 生命周期/FSRS 联动 + 知识关联图谱快照） | `ENGINE_DEFAULTS`, `tokenizeText`, `buildBm25Index`, `evaluateIdfContentGate`, `computeTopologyV3Score`, `buildExposureIndex3`, `computeUniqueExposureBits`, `applyStar3BlindSpotPromotion`, `attachMisconceptionEvolutionChains`, `runCognitiveRecall`, `buildNeuralGraphSnapshot` |
| `src/modules/main/study/memoryThinkingTray.js` | 按需后置记忆槽：把本轮召回记忆（含盲区补充标记与认知演化轨迹）与学情档案锚定到末尾真实 `user` 消息，保持静态 `system` 前缀字节不变（保 KV-Cache）与严格角色交替，支持幂等去重与可选 `cache_control` | `MEMORY_TRAY_MARKER`, `MEMORY_TRAY_END_MARKER`, `buildMemoryTrayContent`, `injectMemoryThinkingTray` |
| `src/modules/main/study/learnerProfileStore.js` | 跨学科与分学科「学生学情档案」存储与补丁合并，支持用户手动锁定字段防 AI 覆盖 | `VALID_LIST_SECTIONS`, `createLearnerProfileStore` |
| `src/modules/main/study/topicMemoReader.js` | 4 阶段渐进话题历史回溯（`list` → `outline` → `search` → `slice`），按需读取上下文避免 token 爆炸 | `createTopicMemoReader` |
| `src/modules/main/study/studyDreamConsolidator.js` | 「课后记忆整理」双层管线：L1 本地确定性去重合并 / FSRS 掌握晋升 / 冷启动档案建议 + L2 可选辅助模型洞察 + `pending_review` 审批队列 + 空闲自动定时触发（`unref`） | `createStudyDreamConsolidator` |
| `src/modules/main/study/studyLogStore.js` | 学习日志条目持久化（含生命周期状态 `active`/`superseded`/`archived`、锚点与标签规范化） | `createStudyLogStore`, `normalizeNotebookId`, `normalizeNotebookName`, `normalizeTagList` |
| `src/modules/main/study/studyDiaryProjector.js` | 将学习日志按日记本/日期投影为日记墙卡片与日汇总（自动过滤 `superseded`/`archived` 条目） | `createStudyDiaryProjector` |
| `src/modules/main/study/studyMemoryService.js` | 对话前单次扫描主动召回编排服务（衔接 `cognitiveRecallEngine`、可选磁盘缓存语义加权与旧记忆块渲染） | `createStudyMemoryService`, `buildDiarySnippet`, `buildMemoryBlock` |
| `src/modules/main/study/studyToolRuntime.js` | 内建学习工具协议执行器（日记写入、学习记录读取与更新） | `createStudyToolRuntime` |
| `src/modules/main/study/toolProtocol.js` | 工具调用块解析、`DailyNote` 协议指令常量与思维块清理正则 | `DEFAULT_DAILY_NOTE_TOOL_INSTRUCTION`, `TOOL_BLOCK_REGEX`, `THINK_BLOCK_REGEX` |
| `src/modules/main/study/chatOrchestrator.js` | 传统兼容路径对话编排器（组合主动记忆后置插入、工具协议循环、调试日志与流式收口） | `createChatOrchestrator`, `abortSyntheticRequest` |
| `src/modules/main/study/chatDebugLogger.js` | 对话请求/工具解析/原始回复的结构化调试落盘 | `logOutboundRequest`, `logParsedToolRequests`, `logToolExecutionResults`, `logFinalAssistantReply` |

## 核心契约

1. **严格角色交替与 KV-Cache 保护（`memoryThinkingTray.js`）**：
   - 召回记忆绝不改写静态 `system` prompt；必须在任何尾部 `assistant(tool_calls)` / `tool` 轮次**之前**定位到最后一个真实 `user` 消息并幂等拼接。
   - 保证兼容 DeepSeek-Reasoner、Claude、Gemini、OpenAI 等对角色交替严格校验的模型接口。
2. **零向量默认开箱即用（`cognitiveRecallEngine.js`）**：
   - 默认不调用外部 Embedding API（0 网络延迟、离线可用）；只有显式开启 `cognitiveMemory.enableSemanticBoost` 时才启用带磁盘缓存的可选语义加权。
3. **课后整理人工审批防火墙（`studyDreamConsolidator.js`）**：
   - 自动整理的合并与档案修改提案默认进入 `pending_review`，用户批准后才落库并在合并时调用 `diaryProjector.rebuildDiaryDay(...)` 保持日记墙投影一致。
   - `scheduleIdleConsolidation` 创建的后台定时器必须调用 `.unref?.()`，避免阻塞 Node 测试进程或 Electron 退出。

## 约定与不变量

- 全目录严禁 `require('electron')`，确保所有模块可直接在 `node --test` 中高速运行。
- `toolProtocol.js` 中必须保留 `—— 日记 (DailyNote) ——` 标记文本（`tests/chat-prompt-resolution.test.js` 强校验）。
- `studyDiaryProjector.js` 投影日记卡时必须过滤非 `active` 生命周期条目，避免已合并/归档记录重复出现。
- `src/modules/main/dsh/plugins/vcpEcosystemPlugins.mjs` 的 `vcp_memo_recall` 工具与本模块统一使用 `cognitiveRecallEngine`，避免双套检索打分逻辑分裂。

## 反模式

- 不要把动态召回的记忆或每日变化信息直接插到 `system` 提示词最前面（会破坏上游 Prompt Cache 命中率）。
- 不要在 `studyMemoryService` 里对同一批日记文件做多次重复磁盘扫描（应保持单次扫描构建索引）。
- 不要让 AI 提案绕过 `learnerProfileStore` 的用户锁定字段保护直接覆写用户手动编辑过的学情信息。
- 不要在用户可见文本或内部注释里重新引入晦涩玄学命名（统一使用「学生学情档案」「知识关联图谱」「课后记忆整理」「轻量混合关联检索」「按需后置插入」）。

## 验证

```bash
node --test tests/cognitive-memory-v2.test.js tests/study-memory.test.js tests/chat-orchestrator.test.js tests/chat-prompt-resolution.test.js
```
