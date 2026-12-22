# src/modules/renderer/app/artifacts 模块知识库（学习产出物画布与多模态学习视图）

## 概览

`src/modules/renderer/app/artifacts/` 实现 UniStudy 的**学习产出物画布（Artifact Canvas）**与 5 类交互式学习视图（学习伴学、思维导图、音频播客脚本、考前速览简报、费曼讲解教练），以及对话内划词快捷操作条与 Anki/错题离线导出工具。模块严格遵循 **`*Model.js`（纯逻辑） + `*View.js`（DOM 渲染）** 分离模式，共 14 个文件。

## 快速定位

| 文件 | 层级 | 职责 | 关键导出 |
|------|------|------|----------|
| `src/modules/renderer/app/artifacts/artifactCanvasController.js` | Controller | 产出物画布抽屉/弹窗生命周期、标签切换、历史产出物管理与导出触发；小测全部答完、闪卡全部记住时显示带 Unico 的收尾卡（样式在 `sidepanel.css`） | `createArtifactCanvasController` |
| `src/modules/renderer/app/artifacts/artifactCanvasModel.js` | Model | 产出物类型元数据、HTML 标签剥离、标题与摘要提取；小测/闪卡收尾卡的文案与 Unico 场景 | `ARTIFACT_KIND_META`, `stripHtmlTags`, `cleanArtifactTitle`, `hasRichHtmlArtifact`, `extractTitleFromContent`, `describeQuizFinish`, `describeFlashcardFinish`, `extractSummaryFromContent` |
| `src/modules/renderer/app/artifacts/studyCompanionModel.js` | Model | 伴学学习路径构建（按当前话题的笔记、对话和资料）、内置示例预设（仅手动选择，标「示例」）与学习进度持久化模型 | `buildStudyCompanion`, `loadCompanionProgress`, `saveCompanionProgress`, `listBuiltinCompanionPresets` |
| `src/modules/renderer/app/artifacts/studyCompanionView.js` | View | 伴学互动卡片界面渲染与步骤完成交互 | `createStudyCompanionArtifact` |
| `src/modules/renderer/app/artifacts/mindMapModel.js` | Model | 知识树（生成分支优先，否则通用示例并标 isExample）、分支配色、节点坐标自动布局、大纲视图扁平化与聚焦路径、背诵挖空区间与进度统计及 Markdown 导出 | `MINDMAP_BRANCH_TONES`, `buildMindMapTree`, `computeMindMapLayout`, `mindMapTreeToMarkdown`, `mergeBlankRanges`, `splitTextByBlankRanges`, `computeDefaultBlankRanges`, `buildAutoReciteBlankMap`, `countReciteProgress`, `flattenMindMapOutline` |
| `src/modules/renderer/app/artifacts/mindMapView.js` | View | 交互式 SVG 思维导图与大纲双视图切换（`导图 \| 大纲`）、零重排背诵遮罩模式（`ReciteStatusBar` + 防剧透详情条）、缩放平移与节点展开 | `createMindMapArtifact` |
| `src/modules/renderer/app/artifacts/audioOverviewModel.js` | Model | 双人听讲脚本：优先用模型按学生记录生成的对话，否则用笔记和对话拼的通用模板并标 isExample；时长估算与 Markdown 导出 | `buildAudioOverviewScript`, `formatAudioDuration`, `audioScriptToMarkdown` |
| `src/modules/renderer/app/artifacts/audioOverviewView.js` | View | 音频概览播放器（Web Speech 合成朗读、倍速、段落跳转） | `createAudioOverviewArtifact` |
| `src/modules/renderer/app/artifacts/examBriefingModel.js` | Model | 考前简报数据（优先用生成内容，否则为带 isExample 的通用示例）、术语表过滤与 Markdown 导出 | `buildExamBriefingData`, `filterGlossaryTerms`, `examBriefingToMarkdown` |
| `src/modules/renderer/app/artifacts/examBriefingView.js` | View | 考前简报结构化视图与术语检索交互 | `createExamBriefingArtifact` |
| `src/modules/renderer/app/artifacts/feynmanCoachModel.js` | Model | 费曼学习法会话构建、学生讲解自动评分、点评 Prompt 与导出；要点和“AI 同学”的错误由模型按学生记录生成（没有时用通用四要点并标 isExample）；按纠正关键词计分，其他话题生成【AI 同学】请求让 Unico 扮演同学 | `buildFeynmanSession`, `scoreFeynmanExplanation`, `buildFeynmanCritiquePrompt`, `feynmanSessionToMarkdown`, `getClassmateMistakes`, `scoreClassmateCorrection`, `buildClassmateRequest`, `buildClassmateCritiquePrompt`, `CLASSMATE_REQUEST_HEADER` |
| `src/modules/renderer/app/artifacts/feynmanCoachView.js` | View | 费曼讲解输入、实时评分反馈与追问触发界面；下方“AI 同学”区块显示同学讲法、原地更新纠错进度（不打断中文输入法），把纠错或扮演请求填入对话框；编辑区“语音口述”按钮（环境支持录音时才出现）把口述转写后追加进草稿 | `createFeynmanCoachArtifact` |
| `src/modules/renderer/app/artifacts/voiceDictation.js` | Util | 语音口述：MediaRecorder 录音（最长 2 分钟），经 preload 桥 `chatAPI.transcribeAudio` 交主进程转写；可注入依赖，不引入 Node/Electron | `createVoiceDictation`, `isDictationSupported`, `appendDictatedText`, `DICTATION_MAX_MS` |
| `src/modules/renderer/app/artifacts/artifactGeneration.js` | Model | 学习产出物生成：从 FSRS 仪表盘收集错题、快忘的卡、自信却答错和薄弱概念，拼成一次性提示词，经 `chatAPI.generateStudyArtifact` 生成后校验 JSON；失败返回 null，由调用方显示「示例」模板 | `STUDY_ARTIFACT_KIND`, `collectLearnerSignals`, `buildStudyArtifactPrompt`, `extractJsonObject`, `parseGeneratedExamBriefing`, `parseGeneratedMindMap`, `parseGeneratedAudioOverview`, `parseGeneratedFeynman`, `generateStudyArtifact` |
| `src/modules/renderer/app/artifacts/selectionActionBar.js` | Controller | 聊天气泡划词浮动工具条（问 Unico + 直觉/拆步骤/查易错三维精讲 + 存闪卡 + 复制） | `normalizeHighlightedExcerpt`, `isEligibleSelectionText`, `buildSelectionLensPrompt`, `createSelectionActionBarController` |
| `src/modules/renderer/app/artifacts/recallExportUtils.js` | Model | Anki CSV 转义导出、错题/未掌握闪卡筛选、FSRS 掌握度分级统计、未来 7 天复习量预报与闭卷自测历史卡渲染 | `escapeCsvCell`, `flashcardsToAnkiCsv`, `getMissedQuizIndices`, `getMissedFlashcardIndices`, `getMasteryTier`, `countFsrsMasteryTiers`, `buildSevenDayForecast`, `buildSevenDayForecastMarkup`, `buildSelfTestHistoryMarkup` |
| `src/modules/renderer/app/artifacts/sessionHandoutModel.js` | Model | 结构化学习复盘讲义导出（纯函数）：清洗对话流噪声、汇总每轮问答、当前学习目标、数理验算结论与引用资料，输出离线 Markdown 与零脚本 CSP A4 打印 HTML（配合 `/handout` 导出 PDF/MD） | `buildSessionHandout`；`tests/renderer-edu-synergy.test.js` |
| `src/modules/renderer/app/artifacts/studyWhiteboardModel.js` | Model | 互动手写草稿白板纯逻辑（参考 ZCode Whiteboard 并做学科升级）：6 种绘图工具（画笔/直线/受力箭头/方框/圆/橡皮）、3 种学科底图（白纸/方格纸/直角坐标系）、撤销重做栈、Canvas 2D 确定性渲染与引导批改 Prompt 生成 | `WHITEBOARD_TOOLS`, `WHITEBOARD_BACKGROUNDS`, `createWhiteboardState`, `createWhiteboardStroke`, `pushWhiteboardStroke`, `undoWhiteboardStroke`, `redoWhiteboardStroke`, `clearWhiteboardStrokes`, `setWhiteboardBackground`, `serializeWhiteboardState`, `deserializeWhiteboardState`, `buildWhiteboardAskPrompt`, `drawStudyWhiteboard`；`tests/renderer-edu-synergy.test.js` |
| `src/modules/renderer/app/artifacts/studyWhiteboardView.js` | View | 手写草稿白板侧栏画布视图（停靠 `#v3ArtifactCanvas`）：指针手绘、学科底图切换、本地自动存盘、导出 PNG 及一键「发给 Unico 批改思路」（生成 PNG 附件送入输入框） | `createStudyWhiteboardArtifact` |
| `src/modules/renderer/app/artifacts/essayGradingModel.js` | Model | 中英文作文批改与逐句润色纯逻辑：12 套全学段量表（含上海高考70分、上海英语概要10分、小学30分、考研20分）、中英文与学段量表自动匹配及旧示例题目清理、自定义量规持久化、防套作模板检测、确定性字词段统计、容错 XML 解析、SVG 雷达图与转复习卡 | `ESSAY_GRADING_MODES`, `ESSAY_SAMPLE_DRAFTS`, `CUSTOM_ESSAY_MODES_STORAGE_KEY`, `loadCustomEssayModes`, `saveCustomEssayMode`, `deleteCustomEssayMode`, `getAllEssayGradingModes`, `getEssayGradingMode`, `getEssaySampleDraft`, `detectEssayCliches`, `computeEssayTextStats`, `detectDominantEssayLanguage`, `inferPreferredEssayModeByLanguage`, `resolveAutoMatchedEssayContext`, `buildEssayGradingPrompt`, `parseEssayGradingXml`, `buildLocalHeuristicGrading`, `essayResultToMarkdown`, `buildEssayRadarSvg`, `buildEssayFlashcardPayloads`；`tests/renderer-deepstudent-upgrades.test.js` |
| `src/modules/renderer/app/artifacts/essayGradingView.js` | View | 中英文作文批改与润色侧栏工作台（停靠 `#v3ArtifactCanvas`，`/essay` 与 Studio 抽屉入口）：量表切换、IME 安全实时编辑、多轮复评对比、4 标签结果区（批注总览/逐句详解/润色提升/参考范文）、一键替换回原文与保存为笔记 | `createEssayGradingArtifact` |

## 核心契约

- 所有 `*Model.js` 与 `recallExportUtils.js` 必须是纯 ESM 函数，**不依赖 DOM**，以便直接被对应的 `tests/renderer-*-model.test.js` 覆盖。
- 每个 `*View.js` 返回的实例需提供清理钩子（如 `audioOverviewView.js` 关闭时停止语音朗读，防止切页继续发声）。

## 约定与不变量

- 导出 Markdown / Anki CSV 时必须正确处理引号与换行转义（使用 `escapeCsvCell`）。
- 划词工具条定位须复用 `positionFloatingElement.js` 或视口边界裁剪，避免在窄屏边缘裁切不可点击。

## 反模式

- 不要把复杂的布局计算、评分算法或 CSV 序列化写进 `*View.js` 的事件回调中，应放回对应的 `*Model.js`。
- 不要在 `selectionActionBar.js` 对输入框内部或过短空白选区弹出浮动操作条。

## 验证

```bash
node --test tests/renderer-artifact-canvas-model.test.js tests/renderer-study-companion-model.test.js tests/renderer-mindmap-model.test.js tests/renderer-audio-overview-model.test.js tests/renderer-exam-briefing-model.test.js tests/renderer-feynman-coach-model.test.js tests/renderer-recall-export.test.js
```
