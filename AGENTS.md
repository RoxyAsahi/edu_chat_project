# UniStudy 仓库 AI 治理总控知识库（AGENTS.md）

> **面向读者**：AI 编程助手（Antigravity / Codex / Claude Code / Cursor 等）与项目维护者。  
> **设计原则**：借鉴 VCPToolBox 的分层 `AGENTS.md` 导航体系，并配套可执行门禁脚本 `scripts/verify-governance.js`（`npm run verify:governance`），确保文档、文件映射与进程边界持续与源码同步、零漂移。

---

## 概览

**UniStudy** 是基于 Electron 的桌面端个人 AI 学习工作台，采用严格隔离的 **Electron 三进程架构**（Main 主进程 CommonJS + ESM 桥接 / Preload 三角色最小暴露沙箱 / Renderer 原生 ESM UI 控制器），内置三大核心引擎：

1. **AI 主动记忆引擎（`src/modules/main/study/`）**：零向量优先的轻量混合关联检索、KV-Cache 友好的按需后置记忆槽、学生学情档案、4 阶段渐进话题回溯与课后记忆整理（含人工审批防火墙）。
2. **DeepSeek Harness 学习编排运行时（`src/modules/main/dsh/` + `vendor/dsh-runtime/`）**：Cordis 插件化编排、FSRS-6 间隔重复、互动题卡/STEM 实验工作台、多插件工具生态。
3. **资料书架与高保真流式渲染（`src/modules/main/knowledge-base/` + `src/modules/renderer/`）**：本地 libSQL 文档切片/检索/导读、流式思维链与裸 HTML/SVG/Three.js 安全渲染、透明桌面宠物陪伴（`deskpet`）。

**项目规模（源码快照）**：`src/` 共 210 个源码与样式文件（不含静态图片与打包产物），`scripts/` 共 19 个自动化脚本，`tests/` 共 87 个测试文件。

---

## 架构总览与目录结构

```text
UniStudy-dsh/
├── AGENTS.md                        # 本文件：全仓 AI 治理总入口（CLAUDE.md 指向此处）
├── CLAUDE.md                        # Claude Code / 兼容客户端薄指针入口
├── package.json                     # npm 脚本、test:main 显式清单、electron-builder 打包配置
├── docs/
│   ├── DOCUMENTATION_INDEX.md       # 全景文档总索引、功能-IPC-测试矩阵
│   ├── module-registry.json         # 机器可读模块清单（所有权、边界、文档、测试映射）
│   └── renderer-architecture-baseline.md  # 渲染层架构基线与护栏
├── src/
│   ├── main/                        # Electron 主进程启动入口与窗口生命周期 (main.js)
│   ├── preloads/                    # 三角色 Preload 源码 (lite/viewer/deskpet) 与构建产物 runtime/
│   ├── modules/main/                # 主进程业务域（全部无 DOM 依赖）
│   │   ├── chat-history/            # libSQL 聊天历史存储
│   │   ├── deskpet/                 # 透明桌宠主进程服务、物理吸附/漫步与 deskpet:// 协议
│   │   ├── dsh/                     # DeepSeek Harness 运行时桥接、FSRS、Quest 与插件生态
│   │   ├── emoticons/               # 内置表情包目录与提示词数据
│   │   ├── ipc/                     # 13 个领域 IPC 处理器（统一 ipcResult 响应壳）
│   │   ├── knowledge-base/          # 资料书架：解析、切片、libSQL、Embedding/Rerank、导读
│   │   ├── services/                # 应用更新服务与 Preload 路径校验解析
│   │   ├── study/                   # AI 主动记忆 v2：日志、日记投影、关联检索、学情档案、课后整理
│   │   └── utils/                   # 数据根解析、设置 Schema/备份、模型服务、Prompt 变量、首启种子
│   ├── renderer/                    # 主窗口外壳 (index.html, renderer.js) 与设计令牌 CSS (styles/)
│   ├── modules/renderer/            # 渲染层核心渲染管线、Viewer 窗口、桌宠前端与 22 个功能控制器
│   │   ├── app/                     # 按业务拆分的控制器、7-Slice Store、Artifacts/DiaryWall/DSH 等
│   │   └── deskpet/                 # 透明桌宠窗口渲染器、动作状态机与立绘/精灵图后端
│   ├── Promptmodules/               # 遗留提示词模块脚本与样式
│   ├── styles/                      # 遗留/共享消息渲染器样式
│   └── seed/default-data-root/      # 首启默认演示种子数据（运行时复制到独立数据目录）
├── vendor/dsh-runtime/              # 同步打包的 DeepSeek Harness 外部运行时依赖
├── vendor/THIRD_PARTY_NOTICES.md    # 随包第三方组件与 npm 依赖的许可证声明（tests/third-party-notices.test.js 防遗漏）
├── scripts/                         # 构建 Preload、同步 DSH、UI 回归、打包与压测脚本
└── tests/                           # 四层测试体系（main / renderer:logic / renderer:dom / e2e）
```

---

## 快速定位（按任务直达）

> 修改任何功能前，**先读对应模块的 `AGENTS.md`**，再打开目标代码文件，避免盲目全仓搜索。

| 你要处理的任务 | 先读哪个模块文档 | 核心入口文件 |
|----------------|------------------|--------------|
| 启动流程、主窗口安全配置、历史监听、退出清理 | [src/main/AGENTS.md](./src/main/AGENTS.md) | `src/main/main.js` |
| 新增或修改前端可调用的主进程 API / IPC 通道 | [src/preloads/AGENTS.md](./src/preloads/AGENTS.md) + [src/modules/main/ipc/AGENTS.md](./src/modules/main/ipc/AGENTS.md) | `src/preloads/shared/roles.js`, `src/preloads/shared/catalog*.js` |
| 聊天请求发送、流式代理、上下文清洗、附件落盘 | [src/modules/main/AGENTS.md](./src/modules/main/AGENTS.md) + [src/modules/main/ipc/AGENTS.md](./src/modules/main/ipc/AGENTS.md) | `src/modules/main/chatClient.js`, `src/modules/main/ipc/chatHandlers.js` |
| AI 主动记忆检索、学情档案、锚点、课后记忆整理、日记墙后端 | [src/modules/main/study/AGENTS.md](./src/modules/main/study/AGENTS.md) | `src/modules/main/study/index.js`, `src/modules/main/study/cognitiveRecallEngine.js` |
| AI 主动记忆中心前端（学情档案/知识关联图谱/课后整理/日记墙） | [src/modules/renderer/app/diaryWall/AGENTS.md](./src/modules/renderer/app/diaryWall/AGENTS.md) | `src/modules/renderer/app/diaryWall/cognitiveMemoryCenter.js` |
| DeepSeek Harness 编排、FSRS 复习、Quest 题卡、工具插件 | [src/modules/main/dsh/AGENTS.md](./src/modules/main/dsh/AGENTS.md) | `src/modules/main/dsh/bridge.js`, `src/modules/main/dsh/runtime.mjs` |
| DSH 互动学习工作台、命令面板、Three.js/SVG 实验室 | [src/modules/renderer/app/dshLearning/AGENTS.md](./src/modules/renderer/app/dshLearning/AGENTS.md) | `src/modules/renderer/app/dshLearning/dshLearningController.js` |
| 资料书架导入、PDF/DOCX/图片解析、切片、检索与导读 | [src/modules/main/knowledge-base/AGENTS.md](./src/modules/main/knowledge-base/AGENTS.md) | `src/modules/main/knowledge-base/index.js` |
| 资料书架与当前话题资料绑定 UI | [src/modules/renderer/app/source/AGENTS.md](./src/modules/renderer/app/source/AGENTS.md) | `src/modules/renderer/app/source/sourceController.js` |
| 桌面宠物主进程窗口、协议、换装、物理吸附与漫步 | [src/modules/main/deskpet/AGENTS.md](./src/modules/main/deskpet/AGENTS.md) | `src/modules/main/deskpet/petService.js` |
| 桌面宠物窗口渲染、表情识别、立绘/精灵图动画 | [src/modules/renderer/deskpet/AGENTS.md](./src/modules/renderer/deskpet/AGENTS.md) | `src/modules/renderer/deskpet/deskpet.js` |
| 设置项 Schema、模型服务 Provider、Prompt 变量、数据目录隔离 | [src/modules/main/utils/AGENTS.md](./src/modules/main/utils/AGENTS.md) | `src/modules/main/utils/settingsSchema.js`, `src/modules/main/utils/modelService.js` |
| 主页面外壳、全局状态组装、设计令牌与深浅色主题 | [src/renderer/AGENTS.md](./src/renderer/AGENTS.md) | `src/renderer/renderer.js`, `src/renderer/styles/tokens.css` |
| 聊天气泡渲染、流式分片、思维链/工具卡片、HTML/Three 预览、安全消毒 | [src/modules/renderer/AGENTS.md](./src/modules/renderer/AGENTS.md) | `src/modules/renderer/messageRenderer.js`, `src/modules/renderer/streamManager.js` |
| 输入框、附件发送、斜杠/提及触发菜单、学习模式 | [src/modules/renderer/app/composer/AGENTS.md](./src/modules/renderer/app/composer/AGENTS.md) | `src/modules/renderer/app/composer/composerController.js` |
| 笔记库、闪卡、测验、阅读器、工作区、设置 UI 等 22 个控制器 | [src/modules/renderer/app/AGENTS.md](./src/modules/renderer/app/AGENTS.md) | `src/modules/renderer/app/store/appStore.js` |
| 学习产出物画布（伴学/导图/音频/考前简报/费曼教练） | [src/modules/renderer/app/artifacts/AGENTS.md](./src/modules/renderer/app/artifacts/AGENTS.md) | `src/modules/renderer/app/artifacts/artifactCanvasController.js` |
| 笔记库面板与笔记操作 | [src/modules/renderer/app/notes/AGENTS.md](./src/modules/renderer/app/notes/AGENTS.md) | `src/modules/renderer/app/notes/notesController.js` |
| 构建、打包、Electron UI 自动化回归与治理检查 | [scripts/AGENTS.md](./scripts/AGENTS.md) + [tests/AGENTS.md](./tests/AGENTS.md) | `scripts/verify-ui.js`, `scripts/verify-governance.js` |

---

## 核心符号与入口映射

| 符号 / 文件 | 类型 | 位置 | 作用 |
|-------------|------|------|------|
| `bootstrap()` / `registerDomainIpc()` | 函数 | `src/main/main.js` | 主进程核心服务与全部领域 IPC 初始化编排 |
| `resolveDataRootPaths()` | 函数 | `src/modules/main/utils/dataRootResolver.js` | 解析独立运行时数据根（支持 `UNISTUDY_DATA_ROOT` 覆盖） |
| `createStudyServices()` | 工厂 | `src/modules/main/study/index.js` | 创建 AI 主动记忆单例集合（供 `chatHandlers`/`studyHandlers`/`dshBridge` 共享） |
| `injectMemoryThinkingTray()` | 函数 | `src/modules/main/study/memoryThinkingTray.js` | 将召回记忆锚定到末尾真实 `user` 消息，保持 KV-Cache 前缀与严格角色交替 |
| `createUnistudyDshRuntime()` | 工厂 | `src/modules/main/dsh/runtime.mjs` | DeepSeek Harness Cordis 运行时（29 插件 + 14 工具） |
| `initializeKnowledgeBase()` | 函数 | `src/modules/main/knowledge-base/index.js` | 资料书架 libSQL 数据库、异步切片队列与检索服务入口 |
| `createDeskpetService()` | 工厂 | `src/modules/main/deskpet/petService.js` | 透明桌宠窗口、自定义 `deskpet://` 协议与 27 个 IPC 通道 |
| `LITE_KEYS` / `VIEWER_KEYS` / `DESKPET_KEYS` | 常量 | `src/preloads/shared/roles.js` | 三类窗口最小暴露 API 白名单（受 `tests/preload-contract.test.js` 强门禁） |
| `createAppStore()` | 工厂 | `src/modules/renderer/app/store/appStore.js` | 渲染层 7-Slice 状态中心（`settings/layout/session/source/reader/notes/composer`） |
| `startStreamingMessage()` / `appendStreamChunk()` | 函数 | `src/modules/renderer/streamManager.js` | 流式三分区渲染与 `WeakMap` 增量更新 |

---

## 工程约定（必须遵守）

1. **三进程严格隔离**：
   - `src/renderer/**` 与 `src/modules/renderer/**` 运行在 `contextIsolation: true, nodeIntegration: false, sandbox: true` 下，**严禁**引入 `electron`、`fs`、`child_process` 或任何 `src/modules/main/**` 模块。
   - `src/modules/main/study/**`、`src/modules/main/dsh/**`、`src/modules/main/knowledge-base/**`、`src/modules/main/chat-history/**` 保持纯 Node 领域逻辑，**严禁**直接 `require('electron')`（如需窗口或对话框，通过 `ipc/` 或依赖注入传入）。
2. **Preload 最小暴露与产物同步**：
   - 渲染层新增任何主进程能力，必须同步修改 3 处：`src/modules/main/ipc/*`、`src/preloads/shared/catalog*.js`、`src/preloads/shared/roles.js`，并执行 `npm run build:preloads` 重新生成 `src/preloads/runtime/*.bundle.js`。
3. **主进程模块制式**：
   - `src/modules/main/**` 默认 CommonJS（`.js`），仅 `src/modules/main/dsh/*.mjs` 使用 ESM，通过 `src/modules/main/dsh/bridge.js` 的动态 `import('./runtime.mjs')` 跨边界加载。
4. **渲染层状态单 Slice 写归属**：
   - 各控制器通过 `store.getState()` 读取，仅写自己归属的单一 slice；允许暴露在 `window` 上的全局桥接严格限定为 `window.sendMessage`、`window.updateSendButtonState`、`window.__unistudyDebugState`（受 `tests/renderer-architecture-guardrails.test.js` 校验）。
5. **运行时数据隔离**：
   - 所有持久化写入都必须落在 `DATA_ROOT`（Electron `userData` 或 `UNISTUDY_DATA_ROOT`），严禁写入仓库源码目录；默认演示数据放在 `src/seed/default-data-root/`。
6. **文档与术语风格**：
   - 面向用户与开发者的文档及 UI 文案使用清晰、直观的中文与标准计算机术语（例如：`学生学情档案`、`知识关联图谱`、`课后记忆整理`、`轻量混合关联检索`、`按需后置插入（保缓存）`），避免晦涩自造概念。
7. **新增文件必登记**：
   - 在 `src/` 或 `scripts/` 新增任何 `.js`/`.mjs` 源码文件时，必须在所属模块的 `AGENTS.md` 文件速查表中登记，使 `npm run verify:governance` 保持通过。

---

## 反模式与常见踩坑（Do NOT Break）

- **不要手改生成产物**：`src/preloads/runtime/*.bundle.js` 由 `npm run build:preloads` 生成；`vendor/dsh-runtime/` 由 `npm run sync:dsh` 同步。
- **不要破坏 `studyServices` 单例共享**：`src/main/main.js` 必须把 `chatHandlers.getStudyServices()` 同一实例注入 `studyHandlers` 与 `dshBridge`，禁止各自重复 `createStudyServices()` 导致学情档案/记忆缓存分裂。
- **不要破坏 LLM 严格角色交替与 KV-Cache**：给大模型注入动态记忆或上下文时，不要塞进静态 `system` prompt 头部（会击穿 KV-Cache），也不要在末尾追加孤立的 `user`/`system` 消息（会导致 DeepSeek-Reasoner / Claude / Gemini 报 400），必须走 `memoryThinkingTray.injectMemoryThinkingTray()`。
- **不要在 `diaryWallController.js` 添加静态相对 ESM `import`**：`tests/renderer-diary-wall-controller.test.js` 使用 `data:text/javascript` URL 动态加载该文件，静态相对 `import` 会导致测试失败。
- **不要忘记把新主进程测试注册进 `package.json`**：`npm run test:main` 是**显式文件列表**（不像 `test:renderer:logic` 自动 glob `tests/renderer-*.test.js`），新增主进程 `tests/*.test.js` 后必须追加到 `package.json` 的 `scripts["test:main"]`。
- **不要在 `toolProtocol.js` 删改 `—— 日记 (DailyNote) ——` 标记**：`tests/chat-prompt-resolution.test.js` 强依赖该分隔符正则。
- **不要泄漏 DOM / WebGL / ObjectURL 资源**：流式 morphdom 缓存必须用 `WeakMap`；Three.js 实验室销毁必须调用 `geometry.dispose`、`material.dispose`、`renderer.forceContextLoss?.()`、`renderer.dispose()`；临时头像预览必须 `URL.revokeObjectURL`。
- **不要提交真实 API Key 或运行期测试脏数据**：测试请使用临时目录或 `UNISTUDY_DATA_ROOT`。

---

## 常用开发与验证命令

```bash
# 1. 启动应用（隔离数据目录 / 全空首启见 start-fresh.bat / start-empty.bat）
npm start

# 2. 修改 src/preloads/ 后必须重新构建并校验产物一致性
npm run build:preloads
npm run verify:preloads

# 3. 仓库治理门禁（模块文档完整性、100% 源码登记覆盖、断链检查、进程依赖边界）
npm run verify:governance

# 4. 分层自动化测试
npm run test:main               # 主进程 + 共享逻辑 + 仓库治理单测
npm run test:renderer:logic     # 渲染层纯逻辑与架构护栏单测
npm run test:renderer:dom       # Vitest + jsdom 安全 HTML 测试
npm run verify:ui               # Electron 真实窗口端到端 UI 回归（含截图与 0 报错门禁）

# 5. 发布前全套门禁
npm run verify:release
```

GitHub Actions（`.github/workflows/ci.yml`）在推送到 `main` / `dsh` 和每个 PR 上于 Windows 跑第 2~4 步中的 `verify:governance`、`verify:preloads`、`test:main`、`test:renderer:logic`。`verify:ui` 需要真实窗口、耗时约 5 分钟，仍在本地运行。

---

## 子级模块知识库总表

| 层级 | 模块路径 | 模块知识库 | 核心职责 |
|------|----------|------------|----------|
| 主进程入口 | `src/main/` | [src/main/AGENTS.md](./src/main/AGENTS.md) | 启动序列、窗口创建、安全策略、文件监听、退出清理 |
| Preload 桥接 | `src/preloads/` | [src/preloads/AGENTS.md](./src/preloads/AGENTS.md) | 三角色最小暴露 API 目录、白名单与 bundle 构建 |
| 主进程共享 | `src/modules/main/` | [src/modules/main/AGENTS.md](./src/modules/main/AGENTS.md) | 模型客户端、上下文清洗、附件、用量、历史库、表情包、更新服务 |
| 主进程 IPC | `src/modules/main/ipc/` | [src/modules/main/ipc/AGENTS.md](./src/modules/main/ipc/AGENTS.md) | 13 个领域 IPC 路由、统一返回结构与参数校验 |
| AI 主动记忆 | `src/modules/main/study/` | [src/modules/main/study/AGENTS.md](./src/modules/main/study/AGENTS.md) | 主动记忆 v2、混合关联检索、学情档案、课后整理、日记投影 |
| DSH 运行时 | `src/modules/main/dsh/` | [src/modules/main/dsh/AGENTS.md](./src/modules/main/dsh/AGENTS.md) | Cordis 运行时桥接、FSRS-6、Quest 题卡、29 插件生态 |
| 资料书架 | `src/modules/main/knowledge-base/` | [src/modules/main/knowledge-base/AGENTS.md](./src/modules/main/knowledge-base/AGENTS.md) | 文档解析、切片队列、libSQL 向量检索、Rerank、导读与缩略图 |
| 桌面宠物(主) | `src/modules/main/deskpet/` | [src/modules/main/deskpet/AGENTS.md](./src/modules/main/deskpet/AGENTS.md) | 透明窗口、`deskpet://` 协议、换装资产、物理吸附/抛掷/漫步 |
| 主进程工具 | `src/modules/main/utils/` | [src/modules/main/utils/AGENTS.md](./src/modules/main/utils/AGENTS.md) | 数据根解析、设置 Schema、模型服务配置、Prompt 变量、首启种子 |
| 渲染层外壳 | `src/renderer/` | [src/renderer/AGENTS.md](./src/renderer/AGENTS.md) | 主页 HTML、壳层装配、图标适配、设计令牌与主题样式层 |
| 核心渲染管线 | `src/modules/renderer/` | [src/modules/renderer/AGENTS.md](./src/modules/renderer/AGENTS.md) | 气泡渲染、流式分区、HTML 消毒、CSS 作用域、预览与 Viewer |
| 桌面宠物(前) | `src/modules/renderer/deskpet/` | [src/modules/renderer/deskpet/AGENTS.md](./src/modules/renderer/deskpet/AGENTS.md) | 桌宠渲染器、生命状态机、立绘/精灵图后端、停靠显隐与气泡 |
| 应用控制器 | `src/modules/renderer/app/` | [src/modules/renderer/app/AGENTS.md](./src/modules/renderer/app/AGENTS.md) | 22 个功能控制器总图与 7-Slice Store 单一写归属矩阵 |
| 产出物画布 | `src/modules/renderer/app/artifacts/` | [src/modules/renderer/app/artifacts/AGENTS.md](./src/modules/renderer/app/artifacts/AGENTS.md) | 学习伴学/导图/音频/考前简报/费曼教练/划词条/导出 |
| 记忆中心前端 | `src/modules/renderer/app/diaryWall/` | [src/modules/renderer/app/diaryWall/AGENTS.md](./src/modules/renderer/app/diaryWall/AGENTS.md) | 日记墙、学生学情档案、知识关联图谱、课后记忆整理 UI |
| DSH 互动前端 | `src/modules/renderer/app/dshLearning/` | [src/modules/renderer/app/dshLearning/AGENTS.md](./src/modules/renderer/app/dshLearning/AGENTS.md) | 学习工作台、命令面板、观测弹窗、Three.js/SVG STEM 实验室 |
| 输入区与触发 | `src/modules/renderer/app/composer/` | [src/modules/renderer/app/composer/AGENTS.md](./src/modules/renderer/app/composer/AGENTS.md) | 消息发送、附件上传、斜杠/提及触发状态机、学习模式 |
| 资料书架前端 | `src/modules/renderer/app/source/` | [src/modules/renderer/app/source/AGENTS.md](./src/modules/renderer/app/source/AGENTS.md) | 资料书架四层解耦（Controller/Dom/Model/Operations） |
| 笔记库前端 | `src/modules/renderer/app/notes/` | [src/modules/renderer/app/notes/AGENTS.md](./src/modules/renderer/app/notes/AGENTS.md) | 笔记面板、卡片 DOM、分析/测验/闪卡联动操作 |
| 自动化脚本 | `scripts/` | [scripts/AGENTS.md](./scripts/AGENTS.md) | 构建、打包、Electron 启动、UI 回归、治理门禁与基准压测 |
| 自动化测试 | `tests/` | [tests/AGENTS.md](./tests/AGENTS.md) | 四层测试体系、架构护栏、夹具数据与新增测试规范 |

---

## 延伸阅读

- [docs/DOCUMENTATION_INDEX.md](./docs/DOCUMENTATION_INDEX.md) — 全景文档导航、功能-IPC-测试矩阵与维护规则
- [docs/module-registry.json](./docs/module-registry.json) — 机器可读模块清单（供 `scripts/verify-governance.js` 消费）
- [docs/renderer-architecture-baseline.md](./docs/renderer-architecture-baseline.md) — 渲染层架构基线与 PR4/P4/P5 护栏
- [README.md](./README.md) — 产品功能介绍、快速上手与打包分发指南
