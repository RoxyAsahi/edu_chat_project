# src/modules/renderer/app 模块知识库（前端业务控制器总图与 7-Slice Store）

## 概览

`src/modules/renderer/app/` 是主工作台全部前端业务控制器的总目录（共 22 个子目录 + `bootstrap.js`）。本知识库直接治理 `app/bootstrap.js` 与 16 个轻量/中型业务子目录，并为 6 个大型复合子目录（`artifacts/`、`composer/`、`diaryWall/`、`dshLearning/`、`notes/`、`source/`）提供子级 `AGENTS.md` 路由。

## 7-Slice 状态中心与单一写归属矩阵

`src/modules/renderer/app/store/appStore.js` 将全局 UI 状态划分为 7 个独立切片，**每个切片有唯一写入归属控制器**（受 `docs/renderer-architecture-baseline.md` 与 `tests/renderer-architecture-guardrails.test.js` 保护）：

| Slice 名称 | 唯一写归属控制器 | 职责 |
|------------|------------------|------|
| `settings` | `settings/settingsController.js` | 全局配置、模型服务、主动记忆开关、主题与 Prompt 偏好 |
| `layout` | `layout/layoutController.js` | 左/右栏宽、左栏上下高度、右栏折叠与窄屏 Tab |
| `session` | `workspace/workspaceController.js` | 当前 Agent/Topic、话题列表、历史消息、未读数与锁定态 |
| `source` | `source/sourceController.js` | 资料书架知识库、文档列表与当前话题已选资料 |
| `reader` | `reader/readerController.js` | 资料阅读器当前文档、导读/原文 Tab 与引用定位高亮 |
| `notes` | `notes/notesController.js` + `flashcards/flashcardController.js` | 笔记列表、筛选、编辑与闪卡复习状态 |
| `composer` | `composer/composerController.js` | 待发附件、流式请求状态、当前发送锁与编辑态 |

## 快速定位

### 启动装配与核心基础子目录（由本知识库直接治理）

| 文件 | 子目录 | 职责 |
|------|--------|------|
| `src/modules/renderer/app/bootstrap.js` | `app/` | 渲染层启动引导：初始化 Marked、加载设置与主题、拉起工作区/桌宠桥/事件绑定 |
| `src/modules/renderer/app/store/appStore.js` | `store/` | 7-Slice 轻量发布-订阅状态容器与 `createInitialAppState()` |
| `src/modules/renderer/app/dom/collectRootElements.js` | `dom/` | 集中采集 `index.html` 全部核心 DOM 节点引用表（`el`） |
| `src/modules/renderer/app/dom/positionFloatingElement.js` | `dom/` | 悬浮菜单/气泡视口边界防溢出定位工具 |
| `src/modules/renderer/app/dom/svgIconHydrator.js` | `dom/` | 统一官方 Lucide 图标渲染器（对接 `vendor/lucide.min.js`，236 个图标词条 100% 映射、ZCode/DSH 比例细线 `stroke-width: 1.65` 与动态切换监听） |
| `src/modules/renderer/app/dom/unicoArt.js` | `dom/` | Unico 插画 `<img>` 片段（空状态、完成提示、新手引导、生成中/加载中、连续学习里程碑（满 30 天起换 celebrate 大图与扫光横幅）与 7 天目标达成、搜不到结果与“请先选一项”、模型设置空列表、选择题答对答错反馈、闪卡整组过完、指令面板搜不到、学习状态读取中与读取失败、实验与学习记录为空、周报空白的一周、知识地图为空与闯关打不开、学习成果切换器与话题列表为空、错题全部改对、学科列表为空、记忆分类为空、综合分析无笔记、闭卷自测成绩与提示、专注小结、阅读区为空、回复出错引导卡、学习记录恢复提示、对话搜索无结果、费曼自述“AI 同学”引导、伴读整讲学完、听讲概览标题、学习统计为空、资料分组与资料选择器为空、检索测试无结果、闯关空关卡、表情面板为空（贴纸，指向“+”导入）、笔记总览为空（按没选学科/搜不到/没有分析报告分别用 subject/search/report，不再用旧线稿）、首页“学习空间”介绍（spaces，深色模式不反色）、等待回复的想事情 Unico（think，在 messageRenderer.js）、首页按时段问候的挥手 Unico（hello，首次进入有错落淡入、主头像缓慢浮动）、话题胶囊无更早对话；空话题聊天区的 Unico 由 shell.css 直接引用）及 `pickStreakMilestone`，图在 `src/assets/illustrations/unico/` |
| `src/modules/renderer/app/runtime/rendererRuntimeHelpers.js` | `runtime/` | Marked 初始化、Markdown 片段安全渲染器、Prompt 文本提取与 Topic 归一化 |
| `src/modules/renderer/app/workspace/workspaceController.js` | `workspace/` | Agent 学科空间与 Topic 话题切换、历史局部 diff 同步、话题 CRUD 与导出；在首页、学科页、笔记库、资料架之间切换时，新出现的那一页淡入浮上（`workspace-page-enter`，第一次显示和减少动态效果时不播放） |
| `src/modules/renderer/app/workspace/workspaceOverview.js` | `workspace/` | 首页学科总览卡片与收藏视图 HTML 构建 |
| `src/modules/renderer/app/workspace/firstRunGuide.js` | `workspace/` | 空对话页「三步开始学习」新手引导：判断模型服务是否可用（地址/默认模型/API Key，本机服务免 Key）、生成引导卡 HTML 与关闭状态（纯逻辑，由 `renderer.js` 挂载） |
| `src/modules/renderer/app/workspace/onboardingProfile.js` | `workspace/` | 新手引导第三步的年级 / 科目选择：只存本机，没选科目时按当前学科名猜一个，生成选项按钮 HTML；前测请求据此按学段出题（纯逻辑） |
| `src/modules/renderer/app/workspace/onboardingFlow.js` | `workspace/` | 模型接好后的「3 分钟上手」：一次只显示一步，年级 → 科目（按当前学科名提示一个）→ 放资料或跳过 → 写上想测的内容、把只出 3 道的前测请求填进输入框 → 前测做完后在小结下出现「开始今天的学习」（执行 /today）；进度存本机 `unistudy.onboarding.flow`，走完或跳过后连旧引导一起关掉；关过旧引导的老用户不显示；每一步标题旁配一张对应动作的 Unico（`ONBOARDING_STEP_ART`），切换时这一步轻轻浮起、进度点填满（系统要求减少动态效果时不动）；年级同时写入设置 `studyProfile.grade`（由 `renderer.js` 挂载，纯逻辑；`tests/renderer-onboarding-flow.test.js`） |
| `src/modules/renderer/app/workspace/subjectEmoji.js` | `workspace/` | 学科名称到默认图标/表情映射 |
| `src/modules/renderer/app/workspace/topicScrollMemory.js` | `workspace/` | 跨话题滚动位置 50 项 LRU 记忆（保存/恢复 `scrollTop` 与 `atBottom` 贴底态） |
| `src/modules/renderer/app/workspace/curriculumPacks.js` | `workspace/` | 上海五四制与全国同步教材快捷开课模板（沪教/牛津/部编/沪科/人教A版）与课标徽章解析 |
| `src/modules/renderer/app/layout/layoutController.js` | `layout/` | 左右栏拖拽调宽、左栏拖拽调高、右栏折叠与持久化 |
| `src/modules/renderer/app/layout/mobileWorkspaceController.js` | `layout/` | 窄屏/分屏（`<= 920px`）三栏 Tab 切换控制 |
| `src/modules/renderer/app/settings/lowCostHybridPreset.js` | `settings/` | 「低成本混合」一键套用的纯函数：把追问、话题命名、来源指南交给本机模型，主聊天不动；本机端口表 `LOCAL_PORTS` 与主进程 `LOCAL_MODEL_PORTS` 保持一致，本机转发网关预设不算本机模型；`describeProviderLocality` / `buildLocalityHint` 给服务商设置页一行说明（如“已按本机模型处理，可修改”）和“自动判断 / 本机模型 / 云端或转发服务”选择 |
| `src/modules/renderer/app/settings/settingsController.js` | `settings/` | 设置面板全套表单绑定（模型服务、主动记忆开关、Prompt、渲染偏好、桌宠换装、复习提醒与开机自启）；“关于”页的软件更新与“导出诊断包”按钮 |
| `src/modules/renderer/app/chat/chatSearchController.js` | `chat/` | 话题内搜索栏与跨话题全文检索交互控制 |
| `src/modules/renderer/app/chat/chatSearchUtils.js` | `chat/` | 纯函数文本提取、命中片段摘要、计数与 DOM 文本节点高亮 |
| `src/modules/renderer/app/chat/turnNavigatorModel.js` | `chat/` | 对话脉络导航轨纯函数：合并本地历史与后端 `turnOutline` 投影，生成提问摘要、已落盘回复摘要、`工具×N`/`练习卡`/`引资料` 徽标与实时关键词过滤（`tests/renderer-edu-synergy.test.js`） |
| `src/modules/renderer/app/deskpet/deskpetMainBridge.js` | `deskpet/` | 主窗口与桌宠窗口的事件同步桥（上下文切换、消息代发、中断流与打开设置） |
| `src/modules/renderer/app/dynamicIsland/dynamicIslandController.js` | `dynamicIsland/` | 顶部灵动岛实时状态提示（思考、检索、工具、保存、错误反馈） |
| `src/modules/renderer/app/flashcards/flashcardController.js` | `flashcards/` | 闪卡翻转学习、掌握度标记与生成控制；“会/不会”同步进 DSH FSRS 复习队列（`recordRecall` 依赖）；换卡时按方向滑入、计数增加时跳一下（只在真正变化时播放，样式在 sidepanel.css，含减少动态效果开关） |
| `src/modules/renderer/app/flashcards/flashcardUtils.js` | `flashcards/` | 闪卡解析、清洗与队列工具（纯逻辑）；`buildFlashcardRecallCard` 把一次“会/不会”转成 FSRS 回忆卡 |
| `src/modules/renderer/app/quiz/quizUtils.js` | `quiz/` | 选择题解析、判题、错题汇总与格式化（纯逻辑） |
| `src/modules/renderer/app/followUps/followUpController.js` | `followUps/` | 对话结束后推荐追问生成与点击发送 |
| `src/modules/renderer/app/logs/logsController.js` | `logs/` | 学习日志浏览、按天筛选与条目详情查看 |
| `src/modules/renderer/app/reader/readerController.js` | `reader/` | 右侧资料阅读器与书架独立阅读器（导读/原文/图片转写/引用滚动，以及 PPTX/DOCX/PDF/XLSX 离线原版预览与纯文本检索切换） |
| `src/modules/renderer/app/reader/officeVisualViewer.js` | `reader/` | 离线纯 JS 原版文档渲染器（按需加载 `vendor/office-viewers/` 中的 `@aiden0z/pptx-renderer`、`docx-preview`、`pdfjs-dist` 与 `xlsx`，提供 PPTX 幻灯片元素点选追问/一键复制与横向 CJK 安全 PDF 导出、Word 原版分页与划选引用、PDF 高分画布跳页、Excel 多工作表预览） |
| `src/modules/renderer/app/reader/readerUtils.js` | `reader/` | 阅读器初始状态、原版可视化格式检测（`detectVisualOfficeKind`）、段落索引与高亮辅助，以及来源指南与“按我的水平改写”请求文本（`buildInstantSourceGuide`、`buildLevelRewriteRequest`，纯逻辑） |
| `src/modules/renderer/app/shelf/shelfController.js` | `shelf/` | 全屏资料书架总览、分组筛选、导入拖拽与加入当前话题 |
| `src/modules/renderer/app/topicTitles/topicTitleController.js` | `topicTitles/` | 首轮对话后自动生成话题标题的触发与防重控制 |

### 独立治理的 6 大复合功能子目录

| 子目录 | 模块知识库 | 说明 |
|--------|------------|------|
| `src/modules/renderer/app/artifacts/` | [artifacts/AGENTS.md](./artifacts/AGENTS.md) | 产出物画布与多模态学习视图（14 个文件） |
| `src/modules/renderer/app/composer/` | [composer/AGENTS.md](./composer/AGENTS.md) | 输入区、斜杠/提及触发与学习模式（5 个文件） |
| `src/modules/renderer/app/diaryWall/` | [diaryWall/AGENTS.md](./diaryWall/AGENTS.md) | AI 主动记忆中心前端：学情档案、关联图谱、课后整理、日记墙（3 个文件） |
| `src/modules/renderer/app/dshLearning/` | [dshLearning/AGENTS.md](./dshLearning/AGENTS.md) | DSH 互动学习工作台、命令面板与 STEM 实验室（6 个文件） |
| `src/modules/renderer/app/notes/` | [notes/AGENTS.md](./notes/AGENTS.md) | 笔记库面板、卡片 DOM 与分析操作（4 个文件） |
| `src/modules/renderer/app/source/` | [source/AGENTS.md](./source/AGENTS.md) | 资料书架与话题资料绑定四层模块（4 个文件） |

## 核心契约

- 所有控制器采用工厂函数依赖注入（`createXxxController({ store, el, chatAPI, ui, ... })`），严禁直接硬编码全局 `window.chatAPI` 以外的私有全局对象，确保纯 Node 逻辑测试可传入 mock 依赖。
- 历史文件变更同步（`workspaceController.js`）必须优先按 `message.id` 做局部 diff 更新，且当目标消息正在流式输出或处于编辑态时严禁覆写。

## 约定与不变量

- 已退役兼容路径（`storeView.js`、`createStoreView(...)`、`FLAT_STATE_PROPERTY_PATHS`）严禁回流（受 `tests/renderer-architecture-guardrails.test.js` 强校验）。
- 新增前端表单/视图 DOM ID 时，统一在 `collectRootElements.js` 注册并在对应控制器读取，不要四处散落重复的 `document.getElementById`。

## 反模式

- 不要让一个控制器跨界直接修改另一个控制器归属的 store slice。
- 不要在纯逻辑辅助模块（`*Utils.js` / `*Model.js`）直接读写 `document` 或 `window`，保持纯函数以供 `tests/renderer-*.test.js` 直接单测。
- 不要在未同步 `settingsSchema.js` 默认值的情况下单独在 `settingsController.js` 新增设置键。
- 不要在学生看到的中文文案（按钮、提示、标题、导出文件名）里写 FSRS、DailyNote 等内部名字，用“复习计划”“复习卡”“学习日记”；同理不写“苏格拉底”“召回”“tokens”、消息 ID，改说“引导学”“被用到”“原对话”，也不要把 tokens 换算成“字”；受 `tests/renderer-ui-banned-terms.test.js` 校验。

## 验证

```bash
npm run test:renderer:logic
```
