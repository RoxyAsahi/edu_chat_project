# UniStudy

UniStudy 是一个基于 Electron 的桌面端个人 AI 学习终端。项目围绕“资料导入、主题学习、对话理解、笔记沉淀、复习训练、学习记录”组织学习过程，提供多学科入口、多话题历史、流式 AI 对话、特色气泡渲染、AI 主动记忆、资料书架检索、学习笔记、附件集中存储与可打包分发能力。

当前代码处于面向个人学习工作台持续演进的阶段，适合本地开发、内部试用、教学演示与学习助手原型验证。

## 目录

- [功能概览](#功能概览)
- [界面截图](#界面截图)
- [技术栈](#技术栈)
- [快速开始](#快速开始)
- [运行配置](#运行配置)
- [项目结构](#项目结构)
- [核心架构](#核心架构)
- [数据目录与持久化](#数据目录与持久化)
- [主要模块说明](#主要模块说明)
- [测试与质量保障](#测试与质量保障)
- [打包与分发](#打包与分发)
- [常见问题](#常见问题)
- [开发约定](#开发约定)
- [已知边界与后续方向](#已知边界与后续方向)

## 功能概览

UniStudy 把零散的学习步骤整理为 **4 个清晰的核心模块**（完整竞赛演示与答辩大白话版见 [docs/竞赛模块说明与答辩提纲.md](docs/竞赛模块说明与答辩提纲.md)）：

1. **我的资料（零门槛资料库问答）**：把课本、讲义、PDF、PPT、字幕、图片先收纳进资料库，再按话题勾选绑定；**无需配置向量接口即可开箱用本地 BM25 + 章节/页码定位检索**，配置 Embedding/Rerank 后自动一键升级为混合语义检索，并标出原文出处。
2. **互动学习台（引导讲解 + 交互演示）**：在多学科对话中直接渲染交互式网页、公式图解、3D 模型与小实验，并配合「引导学」、输入框一键「无痕」开关与随堂题卡（先估把握再作答、错题出变式）。
3. **笔记与复习（错题与遗忘曲线闭环）**：右侧学习台聚焦「草稿白板 / 新建笔记 / 出选择题 / 制闪卡」4 项核心高频工具（其余 10 项按「精讲与整理 / 自测与批改 / 教研与专注」分组收在「更多学习工具」折叠区），闪卡支持一键整组同步进入 FSRS 间隔复习队列，并由左侧一级「复习」入口统一承接。
4. **长期学习记忆（左侧一级「AI 记忆」直达）**：边学边记下薄弱点、错因和有效方法，下次提问自动按本地关键词 + 知识点关联 + 复习紧迫度找出相关记录，课后整理建议经学生点击确认后才生效。

### 围绕学科和主题组织学习

- **Agents 学科入口**：按学科、课程、学习助手或具体学习场景组织入口。
- **Topics 话题历史**：每个 Agent 下可维护多个学习话题，支持新建、切换、重命名、删除、锁定、未读标记与 Markdown 导出。
- **连续学习上下文**：同一话题内保留对话历史、绑定资料、资料引用和学习笔记，方便围绕一个问题持续深入。
- **Settings 设置区**：集中配置模型服务、Agent 信息、Prompt、渲染偏好、主题与学习相关选项。

### 与 AI 进行连续学习对话

- **Chat 对话区**：承载用户与 AI 的学习对话，支持流式回复、中断请求、历史持久化与高保真消息渲染。
- 支持 OpenAI-compatible 风格的聊天、嵌入和重排服务配置。
- 内置模型服务配置体系，支持 OpenAI、OpenRouter、DeepSeek、SiliconFlow、DashScope Compatible、Ollama、LM Studio、OneAPI / NewAPI Compatible 与自定义兼容服务预设。
- 支持后续追问生成、话题标题自动生成、学习画像、学习日志策略、每日笔记变量与学习记忆相关配置。

### 特色气泡渲染

- **从文字回复到可交互学习内容**：支持 Markdown、代码块、图片、KaTeX、Mermaid、PreTeXt 等内容在聊天气泡内高保真呈现。
- **HTML / SVG 原生渲染**：支持裸 HTML / SVG 片段随流式输出逐步形成可交互学习界面，用于实验演示、交互练习、结构图和小型网页组件。
- **代码预览与 3D 学习场景**：支持 HTML 代码块 iframe 预览，以及 Three.js 代码块本地 vendor 预览和可见错误诊断，让模型生成的网页、游戏雏形和 3D 模型不只停留在代码文本里。
- **稳定的流式体验**：流式渲染将原生思维链、稳定内容和活跃尾部内容分区管理，减少最终重绘闪烁，尽量保留正在运行的预览、表单、媒体和交互状态。
- **学习气泡个性化**：支持用户头像、内置表情包、表情库管理、气泡主题、动态岛提示与多种聊天布局选项，让学习内容既可读，也更接近个人工作台。

### 资料书架与当前话题资料

- **资料书架**：长期收纳课本、讲义、试卷、图片和文档等可复用学习资料，让资料先成为学习资产，而不是一次性附件。
- **当前话题资料**：不同话题可以从资料书架中选择不同资料，发送消息时优先检索并注入当前话题相关内容，减少资料混杂和上下文断裂。
- **资料书架检索**：支持上传、解析、切片、向量检索与上下文注入，让资料书架能够参与 AI 回答。
- 支持 PDF、DOCX、文本、Markdown、CSV、HTML、JSON、XML、CSS 和常见图片 MIME 类型。
- 支持文件选择、粘贴图片 / 文件、拖拽文件到输入区。
- 附件由主进程集中落盘，历史记录保存中心化附件对象，避免依赖浏览器临时 URL。

### 沉淀笔记与复习材料

- **笔记区**：支持从聊天气泡收藏 / 生成笔记，并提供按话题或学科聚合查看的能力。
- 支持基于对话或笔记内容生成深度分析、选择题和闪卡。
- 支持文本 viewer 与图片 viewer 辅助窗口，方便从资料、对话和笔记之间切换阅读。

### 练习、间隔复习与学习闭环

- **对话内题卡**：AI 可以在回答里放入 `quest-card` 题卡（选择题脚手架、主动回忆）。点选项或自评只会把内容填进输入框草稿，由你决定发不发送，不会替你自动提问。
- **先想后看**：作答前先选“没把握 / 有点把握 / 很有把握”，选项和“显示答案”才会解锁；提示要先答一次（选择题）或选好把握（回忆题）才能看。三个及以上选项的选择题第一次选错还有一次机会，正确答案先不揭晓。答完会对照把握给一句提醒，比如“很有把握却答错了”，帮你校准自己的感觉。
- **诚实排期**：选择题的结果也会进复习队列。答错记“忘了”；第二次才对、看过提示或原本没把握的，记“模糊”；一次答对记“记得”。回忆题看过提示，最高只记“模糊”。
- **先测一测再学**：新话题的空白页有“先测一测再学”按钮，会把前测请求填进输入框（写上想学什么再发送）。AI 先出 3–5 道从易到难的前测题，不先讲解；每道题的结果会一行一行攒进同一个输入框，全部做完一次发送。AI 据此说明你的起点，把没掌握的点记进学习者画像，再按“先补缺口、跳过已会”的顺序开讲。猜错也有用：先尝试再听讲，记得更牢。
- **错题变式练习**：选择题答错、回忆题自评“忘了/模糊”后，题卡上会出现“来道变式题”。点它会把请求填进输入框：同一个知识点，换数字、换情境或换问法再考一次，练的是原理，不是背这一道题的答案。前测题不出这个按钮，前测之后先讲解。
- **统一的间隔复习队列**：题卡自评、划词“加入复习”、随堂巩固卡和笔记闪卡的“会 / 不会”，都进入同一个 FSRS-6 复习队列，按遗忘曲线安排下次复习时间，待复习角标随之更新。排期算法使用开源库 [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)（MIT 许可）：“忘了”10 分钟后再来，新卡“记得”直接排到几天后；以前的复习卡不用迁移，下次复习时直接接着排。
- **下一步学什么**：每张题卡会带一个知识点短名，学习面板按知识点汇总你的复习记录，算出掌握度，再推荐最多 3 步：先复习到期的，再补偏弱的基础，基础稳了再往前学新知识点，最后巩固学到一半的。掌握度和推荐都是按复习记录算出来的，不是 AI 估的。点“填进输入框”只会把请求放进输入框，要不要发由你决定。
- **开始今日学习**：在输入框敲 `/today`，或按 `Ctrl+K` 选“开始今日学习”，应用会把今天的学习排成一节：最多 6 道到期复习（按知识点交错排，不会连着考同一个点），再补一两个偏弱的知识点，最后学一点基础已经够了的新内容，并估算大概要几分钟。计划只填进输入框，确认后再发；AI 会先列清单，复习题一次只出一张。
- **闭卷自测**：在输入框敲 `/exam`（可以写范围、题数和时间，比如 `/exam 圆锥 8题 15分钟`，不想计时就写 `/exam 不计时`），或按 `Ctrl+K` 选“闭卷自测”，应用用你自己的复习卡出一张小卷（默认 5 道；没写时间时选择题每道 1 分钟、回忆题每道 2 分钟，至少 5 分钟；最多 10 道、60 分钟），到期的卡优先，至少包含一个薄弱点。每道题先选“有没有把握”再作答，数字键选选项、←/→ 换题，答案随时保存，时间到自动交卷。交卷后马上逐题看对错和正确答案，“有把握但答错”的题排在最前面，判不了的回忆题由你对照答案确认；答对的按把握排更长的间隔，答错的明天再来；没作答的题不改动复习安排，同一张卡一天只按第一次自测记分。结果页可以导出 Markdown，也可以把错题填进输入框“错题再练”。自测期间不提供“看完整解析”，中途退出不计分。还没有自己的复习卡时会提示先做前测。
- **专注一轮**：敲 `/focus`（默认 25 分钟，可写 `/focus 50 背单词`），或按 `Ctrl+K` 选“专注一轮”，灵动岛开始计时并显示这轮的目标；`/focus 暂停`、`/focus 继续`、`/focus 结束` 也可以直接用。一轮结束会弹出总结：专注了多久、期间做了几道题答对几道，再自评完成得怎么样，可以“再来一轮”。暂停的时间不计入，满 10 分钟算一个学习日；关掉应用时结束的那一轮，下次打开会补上总结。
- **连续学习天数与演示卡**：学习面板的“连续学习”按真实的学习日连续计算，不再显示内置的示例天数。第一次打开时附带的几张演示卡标着“演示”，不会挤进第一天的到期复习；复习卡下方有“删除这张”和“清除演示卡”，删除前会先确认。
- **引导学默认开启**：每个学习话题默认用引导学（可在输入框上方关闭，按话题记住）。老师先回应情绪、学生答错时先问“你为什么这样想”、学生已经会了就直接讨论更深的问题、学生连着只回“不知道”就降低门槛改成选择题或举例。
- **看完整解析有代价**：引导学提示条上有「看完整解析（明天多一道重做题）」按钮。点了以后下一条回复给出完整解法和一道变式题，同时记一次学习事件，并生成一张明天到期的“自己重做”复习卡。原来输入“直接给我完整解析”的口令不再生效。
- **引导式学习示例**：英语演示助手多了一个「🧭 引导式学习：did 后面用什么」话题，展示老师不直接给答案、一步步提问让学生自己推出规则、再做一道闭卷小检验的过程。原有的富 HTML 演示话题保持不变；内置闯关里的圆锥体积和古诗题已按教材改为六年级。
- **学习记录更完整**：随堂选择题选错时，错因会跟着复习卡一起保存；前测作答、请求变式题和 AI 同学纠错的结果也会记下来。内置的示例知识点标着“示例”，不计入掌握度、薄弱点提示和 /today，你真正练过一次后它就变成你自己的记录；清除演示卡时示例知识点一并清掉。薄弱点和 /today 只看当前学科。
- **学习记录不会悄悄丢失**：卡片、掌握度和连续天数保存在 `DshLearningState/learning-state.json`。每次保存前会把上一份完好的文件放进 `backups/`（最多 7 份，至少隔 6 小时一份）。如果文件损坏，原文件会另存为 `learning-state.corrupt-时间.json`，并自动从最新备份恢复，学习面板的事件里会写明从哪份恢复。从旧版本升级时，连续天数按你过去真实的复习时间补回来。
- **考前速查、思维导图、听讲概览和费曼自述按你的记录生成**：打开时会读取当前科目的错题、快忘的卡、很有把握却答错的题和掌握度偏低的知识点，连同笔记和最近的对话交给模型生成。还没有学习记录、模型不可用或返回格式不对时，会显示通用模板，并标上“示例”和原因。伴读里的“概率论 · 泊松分布”“英语 · 一般过去时”只在你手动选择时出现，同样标着“示例”。
- **复习记回原卡**：`/today` 排进来的复习题带着原卡的卡号，AI 换个问法出题，评分仍记回那张卡，不会另起一张重复卡。题卡、划词、随堂巩固卡和笔记闪卡都走同一条记录路径，会带上当前科目和作答前选的把握程度（每张卡保留最近 20 次）。
- **HTML 实验记录**：AI 生成的 HTML 实验页可以调用 `window.UniStudyLab.report()` 报告当前参数和结果，应用清洗、节流后记下来，供后续追问和复习参考。页面不调用时，渲染效果和以前完全一样。
- **互动实验效果**：在检查器的“会话轨迹”页最上面，能看到每个互动实验用了几次、大约几分钟，以及用完后 20 分钟内的答题正确率，并和没用实验时的正确率对比。这只是相关性参考，样本少于 3 题时会直接说“先别下结论”。AI 也会被提醒：纯记忆类内容不做实验，做实验前先让你预测结果，做完用一张同知识点的题卡检验。
- **按我的水平学**：打开一份资料后，来源指南里有“按我的水平改写这份资料，每节读完考我一题”按钮。点它会把请求填进输入框（确认后再发）：AI 先查原文，按你的学情档案一节一节改写，每节不超过 200 字、标出原文出处，节末出一张题卡，你答完再写下一节。题卡结果会计入知识点掌握度。
- **AI 同学**：在费曼自述检验面板下方，“AI 同学”会讲一遍这个知识点，里面故意藏着这个阶段最常见的错误。你把错处找出来、说清楚正确的是什么，面板会实时显示已纠正几处，找对的那句会划掉并显示正确讲法；也可以交给 Unico 核对，或让 Unico 换一种错法再讲一遍。同学的错误由模型按你的错题生成；生成不了时由 Unico 扮演同学。
- **语音口述**：费曼自述检验的编辑区有一个“语音口述”按钮。点一下开始录音，讲完再点一下，录音会交给当前模型服务的语音转写接口（OpenAI 兼容的 `/audio/transcriptions`，默认模型 `whisper-1`），转出的文字追加到草稿里，覆盖度会跟着更新。单段最长 2 分钟；服务不支持语音接口时会提示改用键盘输入。
- **编排基座**：上述能力运行在主进程的 DeepSeek Harness（DSH）运行时上，说明见 `src/modules/main/dsh/AGENTS.md`。

### AI 主动记忆与跨学科学习

- **AI 主动记忆**：AI 可以在学习过程中把值得保存的知识点、错题反思、复习策略和阶段性进展写入长期学习记忆，而不是只把它们留在聊天记录里。
- **语义召回**：每次对话前，系统会根据当前问题检索相关学习日记，并把召回内容合并到本轮上下文中，让 AI 能够记得用户之前学过什么、哪里卡住过、哪些方法曾经有效。
- **跨话题与跨学科迁移**：记忆会优先召回当前话题内容，也可以回退到同学科记忆或公共记忆。这样数学中的复习方法、语文中的阅读策略、编程中的调试经验，都可以在新的学习任务中被再次利用。
- **日记墙可视化**：AI 主动记忆会以日记卡片方式展示，用户可以按学科查看、打开、管理和回顾，让长期记忆既能被 AI 使用，也能被用户直接检查。

## 界面截图

以下截图来自项目内置默认种子数据，重点展示 UniStudy 的特色渲染能力、AI 主动记忆以及从资料书架到笔记沉淀的完整学习流程。

![UniStudy 首页总览：学科、最近学习、学习状态和 AI 主动记忆入口](docs/assets/screenshots/01-home-overview.png)

*首页总览会把学科空间、最近学习、学习状态和 AI 主动记忆集中呈现，便于评审快速看到默认演示数据。*

![对话工作台：在聊天流中直接呈现 Three.js 3D 魔方学习气泡](docs/assets/screenshots/02-chat-rendering-workspace.png)

*对话工作台展示了 UniStudy 的特色气泡渲染能力：AI 回答可以直接成为可观察、可交互的学习界面。*

![圆锥公式讲解：用 3D、参数滑条和代码片段呈现几何知识](docs/assets/screenshots/08-cone-rendering.png)

*渲染能力不仅限于一种样式。圆锥示例把几何模型、参数控制和代码片段组合在同一个学习气泡中。*

![网页式学习气泡：古诗复习被渲染成带表情和版式的学习页面](docs/assets/screenshots/09-literary-web-bubble.png)

*语文复习示例展示了更接近网页页面的气泡形态，AI 可以按学科内容生成不同视觉风格的学习界面。*

![表情包面板：内置 UniStudy 表情库可插入学习对话](docs/assets/screenshots/10-emoticon-panel.png)

*表情包功能让对话不只是严肃问答，也能用本地表情库增强学习陪伴感和表达氛围。*

![资料书架：按英语、数学、语文分组收纳可复用资料](docs/assets/screenshots/03-source-shelf.png)

*资料书架把课文、试卷、图片和文档长期收纳为可复用学习资产，再按需加入不同学习话题。*

![资料书架阅读指南：打开种子资料后展示资料概览、转写内容和阅读线索](docs/assets/screenshots/06-source-reader-guide.png)

*资料不只是停留在卡片列表中，打开后可以查看资料概览、图片转写和原文内容，方便继续对话追问。*

![我的笔记：跨学科汇总笔记、深度分析和复习材料](docs/assets/screenshots/04-notes-library.png)

*我的笔记页面用于集中查看对话沉淀内容、深度分析结果和后续复习材料。*

![笔记详情：把 AI 回答沉淀为可回看的学习笔记](docs/assets/screenshots/07-note-detail.png)

*笔记详情保留了由对话生成的结构化学习内容，支持后续编辑、回看和复习。*

![AI 主动记忆：以日记卡片记录学习过程](docs/assets/screenshots/05-diary-memory.png)

*AI 主动记忆会把学习过程整理成记忆卡片，并在后续对话中按问题召回相关记忆，让 AI 能够跨话题、跨学科延续之前学过的内容。*

## 技术栈

- **运行时**：Node.js + Electron
- **主进程**：CommonJS 模块，负责窗口创建、IPC、数据目录、文件读写、模型请求、资料书架和笔记服务
- **渲染层**：原生 HTML / CSS / JavaScript，按控制器拆分工作区、输入框、设置、来源、笔记、阅读器等功能
- **Preload**：通过受控 API 暴露主进程能力，运行时 bundle 由脚本生成
- **资料书架**：本地 libSQL 存储资料元数据和向量，文档解析后进行切片、embedding、可选 rerank 与检索
- **文档处理**：支持 PDF、DOCX、纯文本、Markdown、CSV、HTML、JSON、XML、CSS 以及常见图片 MIME 类型
- **测试**：Node 原生 `node --test`、Vitest + jsdom、Electron smoke 脚本
- **打包**：electron-builder，支持 Windows / macOS / Linux 的打包脚本，当前文档重点覆盖 Windows 内部试分发

## 快速开始

### 环境要求

- 推荐运行环境：Windows 10 / Windows 11 x64。
- 评测或演示时优先从 GitHub Releases 下载 `UniStudy-v0.1.0-Setup.exe` 安装包：<https://github.com/RoxyAsahi/edu_chat_project/releases/latest>
- 安装包已包含 Electron 运行环境，不需要在评测电脑上额外安装 Node.js、npm、Git、Git LFS 或 VS Code。
- 源程序运行仅用于开发调试和代码复现，需要 Node.js 与 npm。当前开发机版本为 Node.js v22.17.1、npm v11.6.4，Electron 实际锁定版本为 v37.10.3。
- Windows / macOS / Linux：Electron 理论上跨平台，当前项目启动脚本和打包说明对 Windows 更完整。
- 如果从源程序安装依赖，需要可访问 npm registry 与 Electron 下载镜像；国内网络环境可使用项目启动脚本内置的 npmmirror 配置。

### 推荐运行方式

Windows 用户优先到 Releases 页面下载安装包：

```text
https://github.com/RoxyAsahi/edu_chat_project/releases/latest
```

在 Assets 中下载 `UniStudy-v0.1.0-Setup.exe`。当前重新构建的安装包约 152 MB，SHA256 为 `4CAB4DB214BBA852E4DD4DBEF2A700602762C45F134F333DE8CC1710BB2990AB`。如果看到文件只有 1 KB 或 134 字节，说明下载到的是 Git LFS 指针文件，不是真安装包，请不要运行。安装完成后，从桌面快捷方式或开始菜单启动 UniStudy。

不建议从 GitHub 的 `Code -> Download ZIP` 源码包中直接运行安装包；源码 ZIP 用于查看和复现代码，运行程序以 Releases 附件为准。开发者也可以在本地重新生成目录版产物：

```text
dist/win-unpacked/UniStudy.exe
```

或重新生成安装包：

```text
dist/UniStudy Setup 0.1.0.exe
```

竞赛评审安装包已内置测试预设，普通体验不需要手动配置开发环境。该预设内置多种模型，可用于普通聊天、思考回答、图片理解、资料检索、embedding 和 rerank 等任务。若测试时遇到模型请求报错、响应过慢或某类任务临时不可用，可以在设置中的“模型服务 / 默认模型”里切换竞赛演示预设下的其他模型后继续测试。若需要替换为自己的模型服务，也可在设置中配置模型服务地址、 API Key、默认模型以及资料书架相关服务参数。

### 源程序备用运行

```bash
npm install
npm start
```

Windows 用户也可以直接运行：

```bat
start.bat
```

`start.bat` 会检查依赖和 Electron 二进制是否完整，必要时自动执行 `npm install`，然后启动应用。

如果你要测试“开箱即用”的首启体验，而不想读到自己电脑上的已有数据，可以直接运行：

```bat
start-fresh.bat
```

它会为当前这次启动自动创建一个全新的隔离数据目录，保留默认种子数据，但不会碰你平时的本地数据。

如果你想测试真正的“零数据 / 空白首次启动”，可以运行：

```bat
start-empty.bat
```

它同样使用独立数据目录，并额外关闭默认种子数据注入，启动后就是完全空白的数据环境。

macOS / Linux 用户可使用：

```bash
./start.sh
```

或：

```bash
./start.command
```

源程序启动流程会先构建 preload bundle，然后调用本地 Electron 二进制加载当前项目。

### 常用开发快捷键

- `F5`：刷新窗口
- `Ctrl+R`：刷新窗口
- `Ctrl+Shift+R`：强制刷新
- `Ctrl+Shift+I`：打开开发者工具

## 运行配置

### 应用数据目录

默认情况下，UniStudy 使用 Electron `app.getPath('userData')` 下的 UniStudy 名字空间保存运行数据。

如果需要指定独立数据目录，可设置环境变量：

```bash
UNISTUDY_DATA_ROOT=/path/to/unistudy-data
```

Windows PowerShell 示例：

```powershell
$env:UNISTUDY_DATA_ROOT="D:\UniStudyData"
npm start
```

如需关闭默认首启种子数据，可额外设置：

```powershell
$env:UNISTUDY_SKIP_DEFAULT_SEED="1"
npm start
```

### 模型服务配置

首次运行后，建议在应用的 Settings 面板中检查并配置：

- 聊天服务地址与 API Key
- 默认聊天模型
- 后续追问模型
- 话题标题生成模型
- embedding 模型
- rerank 模型
- 资料书架相关地址与密钥

空对话页会显示「三步开始学习」引导卡：接好模型服务、放入学习资料、先测一测。模型还没配好时卡片一直显示并指出缺的是服务地址、默认模型还是 API Key（本机服务免 Key）；配好后可点「测试连接」实际发一次请求确认能用，并可点「知道了」关闭。实现见 `src/modules/renderer/app/workspace/firstRunGuide.js`。

项目内置模型服务管理模块，支持多个 Provider 与不同任务默认模型。请勿把个人真实 API Key 提交到仓库。

### 资料书架配置

资料书架检索能力依赖 embedding 服务；如果启用 rerank，还需要配置 rerank 服务。

默认资料书架参数包括：

- `kbEmbeddingModel`：默认 embedding 模型
- `kbUseRerank`：是否启用 rerank
- `kbRerankModel`：默认 rerank 模型
- `kbTopK`：最终返回来源数量
- `kbCandidateTopK`：候选检索数量
- `kbScoreThreshold`：相似度阈值

## 项目结构

```text
.
├── 0-评委运行说明.txt              # 比赛评审运行入口说明
├── build-resources/               # Windows 打包图标、安装器图片与源素材
├── docs/                         # 项目说明、测试报告、架构与打包文档
├── scripts/                      # 启动、打包、smoke 与资料书架验证脚本
├── src/
│   ├── assets/                   # 应用图标等静态资源
│   ├── main/                     # Electron 主进程入口
│   ├── modules/
│   │   ├── main/                 # 主进程业务模块
│   │   └── renderer/             # 渲染层与 viewer 辅助模块
│   ├── preloads/                 # preload 源码与运行时 bundle
│   ├── Promptmodules/            # Prompt 编辑与样式相关模块
│   ├── renderer/                 # 主页面 HTML、入口脚本与核心样式
│   └── styles/                   # 历史 / 共享样式资源
├── tests/                        # 主进程、渲染层、E2E 与 fixture 测试
├── vendor/                       # 第三方或本地打包所需资源
├── package.json                  # npm 脚本、依赖与 electron-builder 配置
├── start.bat                     # Windows 一键启动脚本
├── start.sh                      # Unix shell 启动脚本
└── start.command                 # macOS 双击启动脚本
```

## 核心架构

UniStudy 采用典型 Electron 三层结构：主进程管理系统能力与持久化，preload 负责桥接受控 API，renderer 负责界面状态与交互。

```mermaid
flowchart LR
    User["用户"] --> Renderer["Renderer\n学习工作台 UI"]
    Renderer --> Preload["Preload\nwindow.chatAPI / utilityAPI"]
    Preload --> IPC["Electron IPC"]
    IPC --> Main["Main Process"]
    Main --> Settings["Settings / Agents / Topics"]
    Main --> Files["附件与本地文件"]
    Main --> KB["资料书架"]
    Main --> NoteStore["笔记"]
    Main --> Model["OpenAI-compatible\n模型服务"]
    KB --> DB["libSQL / 本地向量与元数据"]
```

### 主进程入口

- `src/main/main.js`：应用启动、窗口创建、preload 绑定、核心服务初始化、IPC handler 注册、历史文件监听、Markdown 导出和应用生命周期管理。
- `src/modules/main/ipc/`：按领域拆分 IPC，包括聊天、Agent、设置、资料书架、笔记、文件对话框、主题、模型服务、学习工具和表情包。
- `src/modules/main/utils/`：设置校验、Agent 配置管理、数据目录解析、模型服务、Prompt 变量和兼容迁移工具。

### Preload 桥接层

- `src/preloads/lite.js`：主窗口 preload 入口。
- `src/preloads/viewer.js`：viewer 窗口 preload 入口。
- `src/preloads/shared/`：将 shell、session、content 等 API 目录组合为渲染层可访问的受控能力。
- `src/preloads/runtime/`：构建后的 bundle，通常由脚本生成，不建议手工编辑。

### 渲染层

- `src/renderer/index.html`：主窗口页面结构。
- `src/renderer/renderer.js`：渲染层壳层，负责组合 store、控制器、API 与 UI 初始化。
- `src/modules/renderer/app/`：按功能拆分的控制器，包括 workspace、composer、settings、资料书架、笔记、reader、logs、flashcards、follow-ups、topic titles、layout 等。
- `src/modules/renderer/messageRenderer.js`：高保真消息渲染主模块。
- `src/modules/renderer/streamManager.js`：流式消息管理，负责思维链 / stable / tail 分区、morphdom 增量更新和流式状态收口。
- `src/modules/renderer/text-viewer.*` 与 `image-viewer.*`：文本 / 图片辅助查看器。

## 数据目录与持久化

运行时数据不应依赖源码目录。默认数据根由 Electron `userData` 决定，也可通过 `UNISTUDY_DATA_ROOT` 覆盖。

典型数据结构：

```text
<dataRoot>/
├── settings.json                 # 全局设置
├── Agents/                       # Agent 配置与话题列表
│   └── <agentId>/
│       └── config.json
├── UserData/                     # 用户数据、话题历史与头像
│   └── <agentId>/
│       └── topics/
│           └── <topicId>/
│               └── history.json
├── KnowledgeBase/                # 资料书架文档与索引数据
├── Notes/                        # 笔记数据
├── StudyDiary/                   # 学习日记投影
├── StudyLogs/                    # 学习日志
├── avatarimage/                  # 头像图片资源
└── .tmp/                         # 临时日志与运行时文件
```

### Agent 与 Topic

- Agent 表示一个学科、课程、学习助手或学习场景。
- Topic 表示 Agent 下的一段具体学习上下文。
- Topic 记录可绑定从资料书架加入的独立资料集合。
- 对话历史以 `history.json` 持久化。

### 资料书架

资料书架底层复用 `knowledge-base` 模块，代码目录仍沿用早期内部命名：

1. 用户在资料书架面板上传资料。
2. 主进程接收文件并写入集中存储。
3. 文档处理器解析 PDF / DOCX / 文本 / 图片等学习资料。
4. 内容被切分为 chunk。
5. embedding 服务生成向量。
6. 检索时按当前 Topic 绑定的资料集合召回相关 chunk。
7. 可选 rerank 后将资料上下文注入聊天请求。
8. 助手回复中的资料引用会持久化到历史记录中。

### 笔记

- 支持从用户消息或助手消息收藏并生成笔记。
- 支持当前 Topic 笔记视图。
- 支持当前 Agent 聚合笔记视图。
- 支持基于笔记内容生成分析、测验和闪卡。

## 主要模块说明

### 聊天链路

- `src/modules/main/chatClient.js`：模型请求客户端，处理 OpenAI-compatible 请求、流式响应和错误归一化。
- `src/modules/main/ipc/chatHandlers.js`：聊天 IPC 主链，处理消息发送、上下文构建、资料书架检索、流式事件、追问和话题标题生成。
- 气泡主题提示词接在系统提示末尾，所以里面只放日期（`{{CurrentDate}}`，写在最后），不放精确到秒的时间：每轮都一样的前缀才能命中模型服务的前缀缓存。以前保存过的“当前真实时间：{{CurrentDateTime}}”开头会在发送和预览时自动改成末尾的日期行。
- `src/modules/main/study/chatOrchestrator.js`：学习工具协议、学习记忆、日志和模型调用的编排层。
- `src/modules/renderer/app/composer/composerController.js`：输入区、附件、发送、中断和消息落盘相关交互。
- `src/modules/renderer/streamManager.js`：渲染层流式输出管理，保留正在运行的预览、表单、媒体和交互状态。

### 工作区与布局

- `src/modules/renderer/app/workspace/workspaceController.js`：Agent / Topic 加载、切换、渲染与上下文同步。
- `src/modules/renderer/app/layout/layoutController.js`：左右栏宽度、高度、响应式布局和可拖拽调整。
- `src/modules/renderer/app/store/appStore.js`：渲染层轻量状态中心。

### 设置与模型服务

- `src/modules/main/utils/settingsSchema.js`：设置默认值、字段校验、旧字段替换提示。
- `src/modules/main/utils/appSettingsManager.js`：设置文件读写、备份恢复和 schema 补全。
- `src/modules/main/utils/modelService.js`：Provider、模型、任务默认模型、端点规范化和兼容服务配置。
- `src/modules/renderer/app/settings/settingsController.js`：设置 UI 控制器。

### 资料书架

- `src/modules/main/knowledge-base/index.js`：资料书架服务组合入口。
- `src/modules/main/knowledge-base/documentProcessor.js`：文档解析、切片和处理流程。
- `src/modules/main/knowledge-base/parserAdapter.js`：PDF、DOCX、文本和图片 MIME 识别与解析适配。
- `src/modules/main/knowledge-base/retrievalService.js`：embedding 检索和 rerank。
- `src/modules/main/knowledge-base/repository.js`：资料书架数据读写。
- `src/modules/main/ipc/knowledgeBaseHandlers.js`：资料书架 IPC。
- `src/modules/renderer/app/source/`：资料书架面板 UI、模型和操作。

### 笔记与学习工具

- `src/modules/main/ipc/notesHandlers.js`：笔记持久化与分析类任务 IPC。
- `src/modules/main/study/`：学习日志、学习记忆、学习工具协议和日记投影。
- `src/modules/renderer/app/notes/`：笔记面板 DOM、操作和工具函数。
- `src/modules/renderer/app/flashcards/` 与 `quiz/`：闪卡和测验展示辅助；笔记闪卡的“会 / 不会”会写入 FSRS 复习队列。
- `src/modules/main/dsh/`：DSH 运行时、FSRS-6 排期（基于 ts-fsrs）、知识点掌握度与下一步推荐、Quest 题卡校验与学习域插件。
- `src/modules/renderer/inlineQuestCards.js`、`inlineLabTelemetry.js`：对话内题卡与 HTML 实验记录。

### Viewer 与内容安全

- 主窗口、文本 viewer、图片 viewer 通过各自 preload 暴露受控 API。
- 渲染层包含安全 HTML 处理、CSS 作用域处理、消息引用、上下文菜单和可见性优化模块。
- 预览 iframe、动画、Three.js、media、canvas 和临时对象 URL 需要在 DOM 替换、消息删除、弹窗关闭或页面卸载时主动清理。
- 当前话题历史文件变动会优先按 message id 做局部同步；正在流式输出或正在编辑的消息不会被外部 watcher 覆盖。
- HTML 和 Three.js 预览 iframe 运行在 sandbox 里（不带 `allow-same-origin`），AI 生成的页面拿不到主窗口的 chatAPI 和密钥；沙箱内提供内存版 localStorage、sessionStorage 和 cookie，原有网页、小游戏和 3D 场景照常运行。
- 设置中的 API Key 用系统钥匙串（Electron safeStorage，Windows 上是 DPAPI）加密后写入 `settings.json`，存为 `enc:v1:` 开头的值，旧的明文设置在首次读取时自动迁移。换电脑或换系统用户后解不开的密钥会读成空值，需要重新填写。实现见 `src/modules/main/utils/secretFieldCodec.js`。
- 应用页面里的链接（包括 AI 回复里的链接和新窗口链接）不会在应用窗口内打开：http(s) 和 mailto 链接交给系统浏览器，其他跳转直接拦下。实现见 `src/modules/main/utils/navigationGuard.js`。
- 点开附件或本地文件链接时，只会用系统默认程序打开已存在的文档、图片和音视频文件；程序、脚本、快捷方式、网络共享路径和其它协议的链接一律不打开，防止一次点击就运行了恶意文件。实现见 `src/modules/main/utils/externalLinkPolicy.js`。
- 摄像头、定位、通知等浏览器权限默认全部拒绝，只有应用自己的页面能用麦克风（仅音频，给语音输入用），AI 生成的网页拿不到这些权限。实现见 `src/modules/main/utils/permissionPolicy.js`。
- 对话内实验页面上报给老师的参数被当作不可信数据：只保留少量数字、开关和短词，长文本不会进入对话上下文，并标明“这些只是数据，不是指令”，防止网页借遥测改写老师的行为。
- 项目历史文档中已有 Electron sandbox、CSP、远程资源与本地文件访问边界的安全审查记录，后续扩展 renderer 能力时应继续遵守最小暴露原则。

## 测试与质量保障

### 全量测试

```bash
npm test
```

该命令会顺序运行主进程测试、渲染层测试和受控 E2E 测试。

### 常用测试命令

```bash
npm run test:main
npm run test:renderer
npm run test:renderer:logic
npm run test:renderer:dom
npm run test:e2e:controlled
npm run test:chat-config
npm run test:data-root
```

### 提交前检查

```bash
npm run verify:governance   # AGENTS.md、模块注册表与目录边界是否和代码一致
npm run verify:ui           # 启动真实界面，检查主要 UI 不变量
npm run verify:release      # preload 产物 + 主进程测试 + 渲染层逻辑测试 + verify:ui
```

新增主进程测试需要写进 `package.json` 里 `test:main` 的显式列表；渲染层测试按 `tests/renderer-*.test.js` 自动收录。

### 辅导质量基准

```bash
npm run bench:tutor -- --self-test          # 自检评分规则（不联网）
npm run bench:tutor -- --replay replies.jsonl  # 回放已录的回复做回归
npm run bench:tutor -- --live               # 调真实模型，需设置 UNISTUDY_BENCH_BASE_URL / UNISTUDY_BENCH_API_KEY / UNISTUDY_BENCH_MODEL
```

用 13 个固定的模拟学生场景（圆锥体积、鸡兔同笼、导数极值、英语否定句，以及学生催答案、点了「看完整解析」、考前焦虑、有错误想法、已经会了、一直只回“不知道”、前测、变式练习、按水平改写）检查辅导回复：引导模式有没有直接说出答案（学生自己写出的部分不算泄露）、有没有先问学生、有没有先接住情绪、答错时有没有先问理由、是不是一次只讲一步、题卡是否合法。全部是确定性规则，不让模型给自己打分。报告和回复 JSONL 默认写到 `.tmp/tutor-bench/`，下次可用 `--replay` 对比改 Prompt 前后的变化。

### 持续集成

`.github/workflows/ci.yml` 在推送到 `main`、`dsh` 分支和每个 Pull Request 时，于 Windows + Node 22 上依次运行 `verify:governance`、`verify:preloads`、`test:main` 和 `test:renderer:logic`。

### Electron smoke

```bash
npm run test:e2e:preload-bridge
npm run test:e2e:css-removal
npm run test:e2e:smoke
npm run test:e2e:citation-smoke
```

### 资料书架验证

```bash
npm run test:kb:endpoints
npm run test:kb:smoke
npm run test:kb:real
```

测试报告会写入 `docs/test-reports/`。真实服务验证需要可用的模型服务和资料书架相关配置。

## 打包与分发

### 通用命令

```bash
npm run pack
npm run dist
```

- `pack`：生成当前平台的目录版产物，适合本机快速验证。
- `dist`：生成当前平台的正式分发产物。

### Windows

```bash
npm run pack:win
npm run dist:win
```

- `pack:win`：生成 `dist/win-unpacked` 目录版，可直接运行 `UniStudy.exe`。
- `dist:win`：生成 NSIS 安装包与 portable 绿色版。

### macOS

```bash
npm run pack:mac
npm run dist:mac
```

### Linux

```bash
npm run pack:linux
npm run dist:linux
```

当前 `docs/windows-exe-packaging.md` 对 Windows 内部试打包说明最完整；正式对外发布还需要补充代码签名、自动更新、离线依赖与发布流程。

## 常见问题

### Electron 二进制缺失或启动失败

可删除不完整的 `node_modules/electron` 后重新安装：

```bash
npm install
npm start
```

Windows 用户可直接运行 `start.bat`，脚本会自动检查 Electron 安装完整性。

### 国内网络安装依赖慢

`start.bat` 默认设置了 npm、Electron 和 electron-builder 的 npmmirror 镜像。手动安装时也可按需设置：

```powershell
$env:npm_config_registry="https://registry.npmmirror.com"
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
npm install
```

### 资料书架检索不可用

请检查：

- 设置中是否配置 embedding 服务。
- `kbBaseUrl` / `kbApiKey` 或模型服务中的 embedding provider 是否可用。
- 上传文档是否已处理完成。
- 当前 Topic 是否加入了对应资料。
- 文档类型是否在支持范围内。

### 聊天请求失败

请检查：

- 聊天服务地址是否为 OpenAI-compatible 接口。
- API Key 是否有效。
- 默认模型是否存在且支持聊天能力。
- 代理、证书或本地服务端口是否可访问。

### 打包后数据丢失

应用运行数据不在源码目录中，而在 Electron `userData` 或 `UNISTUDY_DATA_ROOT` 指定目录中。打包产物升级、移动或卸载时，请先确认数据目录位置并备份。

## 开发约定

- 主进程能力优先放在 `src/modules/main/`，不要直接把系统能力暴露给 renderer。
- 渲染层功能优先放在 `src/modules/renderer/app/` 的对应控制器中，避免继续膨胀 `src/renderer/renderer.js`。
- preload API 应保持小而稳定，新增能力需通过明确 IPC channel 与参数校验实现。
- 运行时数据应写入 Electron `userData` 或 `UNISTUDY_DATA_ROOT`，不要写入源码目录。
- `src/preloads/runtime/*.bundle.js` 由构建脚本生成，通常不要手动修改。
- 不要提交个人真实 API Key、测试数据中的隐私内容或大体积运行产物。
- 修改设置 schema 时，同步更新默认值、校验逻辑、UI 和必要测试。
- 新增资料书架、笔记或聊天行为时，优先补充相邻测试或 smoke 验证。

## 已知边界与后续方向

### 项目阶段说明

UniStudy 当前参赛版本是在不到一个月的开发时间内完成的，同时开发过程中还需要兼顾日常学习。因此，当前版本重点保证核心学习闭环、特色渲染能力、资料书架 RAG 和 AI 主动记忆能够完整展示；部分功能在异常处理、交互细节、性能优化和跨环境稳定性上仍有继续打磨空间。

### 当前边界

- 当前版本主要面向单用户、单机、本地数据目录使用。
- 当前 UI 以简体中文为主。
- 笔记以 Markdown 文本方式存储，暂未引入完整富文本编辑器。
- 资料书架底层仍复用 `knowledge-base` 命名和实现，部分内部字段尚未完全迁移为统一中文术语。
- Viewer 仍存在外部资源依赖，当前版本不承诺完整离线模式。
- Windows 内部试分发路径最完整；正式多平台发布仍需补齐签名、更新和回归流程。

### 后续方向与多端演进（UniStudy Mobile 规划亮点）

UniStudy 不止定位于单一桌面端软件，而是面向**「桌面深学 + 移动碎片协同」**的全场景个人学习系统（完整工程蓝图见 [docs/MOBILE_ROADMAP.md](docs/MOBILE_ROADMAP.md)）：

- **双端分工而非生硬缩放**：桌面端专注课本 PDF/PPTX 原版伴读、3D 动手实验、草稿白板与闭卷自测；移动端专注课间/通勤 3 分钟遗忘曲线闪卡速刷、纸质试卷随手拍题入库、睡前锁屏听讲概览与语音费曼口述。
- **复用 MRiecy (`VCPMobile`) 的轻量原生底座**：规划采用 **Tauri v2 + Rust (Tokio) + 单一自定义 Kotlin 原生插件** 的 Double-Track 3-Tier 架构与 Backend-Driven SSE 流式引擎，配合 11 级语义化层级体系与物理返回键 LIFO 消费栈，规避传统移动端高内存与 OOM 风险。
- **零第三方云端的局域网四阶段增量同步（守住未成年人隐私主权）**：不强制把学生资料和错题上传至商业云，回家连上同一 Wi-Fi 通过 WebSocket（信令）+ HTTP（数据）直连桌面端；复用 Canonical SHA-256 哈希比对与内容寻址去重（`cacheDir -> fs::rename` 零拷贝归档），并独创 **Phase 4 教育状态机 Append-Only 事件流融合**，确保手机端离线刷卡与电脑端做题合并后 0 覆盖、0 丢卡。
- **分布式物理学习传感节点**：后续可将手机原生加速度计、陀螺仪与光线传感器接入桌面端互动实验沙箱（`UniStudyLab`），实现“手机做真实物理测量 → 电脑端自动拟合与误差分析”的虚实融合学习体验。
- **桌面端持续演进**：完善首次运行配置向导、服务连通性诊断、安装版签名与回归检查，并进一步扩展分学段同步教材模板与外部依赖本地化。

## 相关文档

- `docs/MOBILE_ROADMAP.md`：**移动端伴学协同架构规划**（借鉴 MRiecy/VCPMobile 的 Tauri v2 + Rust + 局域网四阶段同步蓝图）。
- `docs/lite-user-guide.md`：现有用户使用说明。
- `docs/development-progress.md`：当前开发状态记录。
- `docs/renderer-architecture-baseline.md`：渲染层架构基线。
- `docs/unistudy-e2e-smoke.md`：E2E smoke 测试说明。
- `docs/windows-exe-packaging.md`：Windows 打包与内部试发布说明。
- `docs/architecture-security-review-20260411.md`：架构与安全审查历史记录。
