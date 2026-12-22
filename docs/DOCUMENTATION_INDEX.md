# UniStudy 全景文档索引（DOCUMENTATION_INDEX）

> 本索引参照 VCPToolBox 的全景文档治理体系建设，结合 UniStudy 的可执行治理脚本 `scripts/verify-governance.js`，为 AI Agent 与开发者提供高信噪比、可验证的全仓文档导航。

---

## 1. 推荐阅读顺序

| 场景 | 必读顺序 |
|------|----------|
| **首次接入本仓库** | 1. [AGENTS.md](../AGENTS.md) → 2. [docs/module-registry.json](./module-registry.json) → 3. [src/main/AGENTS.md](../src/main/AGENTS.md) → 4. [src/modules/renderer/app/AGENTS.md](../src/modules/renderer/app/AGENTS.md) |
| **新增跨进程功能（UI → IPC → 主进程）** | 1. [src/preloads/AGENTS.md](../src/preloads/AGENTS.md) → 2. [src/modules/main/ipc/AGENTS.md](../src/modules/main/ipc/AGENTS.md) → 3. 目标主进程域 `AGENTS.md` → 4. 目标前端控制器 `AGENTS.md` |
| **修改 AI 主动记忆或学习工作台** | 1. [src/modules/main/study/AGENTS.md](../src/modules/main/study/AGENTS.md) → 2. [src/modules/renderer/app/diaryWall/AGENTS.md](../src/modules/renderer/app/diaryWall/AGENTS.md) → 3. [src/modules/main/dsh/AGENTS.md](../src/modules/main/dsh/AGENTS.md) |
| **修改聊天气泡或流式渲染** | 1. [docs/renderer-architecture-baseline.md](./renderer-architecture-baseline.md) → 2. [src/modules/renderer/AGENTS.md](../src/modules/renderer/AGENTS.md) → 3. [src/renderer/AGENTS.md](../src/renderer/AGENTS.md) |
| **新增测试、脚本或打包发布** | 1. [tests/AGENTS.md](../tests/AGENTS.md) → 2. [scripts/AGENTS.md](../scripts/AGENTS.md) → 3. [docs/windows-exe-packaging.md](./windows-exe-packaging.md) |

---

## 2. 治理与模块知识库目录（21 份 `AGENTS.md` + 机器清单）

### 顶层治理文档

| 文档 | 作用 | 机器校验 |
|------|------|----------|
| [AGENTS.md](../AGENTS.md) | 全仓 AI 治理总控、快速定位表、工程约定与反模式 | `verify:governance` |
| [CLAUDE.md](../CLAUDE.md) | 兼容 AI 客户端入口指针与 5 条硬约束摘要 | `verify:governance` |
| [docs/module-registry.json](./module-registry.json) | 机器可读模块清单（目录归属、进程边界、禁用依赖、测试映射） | `verify:governance` |
| [docs/DOCUMENTATION_INDEX.md](./DOCUMENTATION_INDEX.md) | 本文件：全景文档总索引与功能矩阵 | `verify:governance` |
| [docs/PRODUCT_MAP.md](./PRODUCT_MAP.md) | 产品功能与信息架构总览（5 主入口、分组学习台、闪卡与复习打通、开发者实验室边界） | 人工维护 |

### 主进程与 Preload 模块知识库

| 模块 ID | 目录 | 文档 | 说明 |
|---------|------|------|------|
| `main-entry` | `src/main/` | [src/main/AGENTS.md](../src/main/AGENTS.md) | Electron 启动序列、主窗口与生命周期 |
| `preloads` | `src/preloads/` | [src/preloads/AGENTS.md](../src/preloads/AGENTS.md) | `lite`/`viewer`/`deskpet` 三角色桥接与构建 |
| `main-shared` | `src/modules/main/` | [src/modules/main/AGENTS.md](../src/modules/main/AGENTS.md) | 核心客户端、历史存储、表情包、更新服务 |
| `main-ipc` | `src/modules/main/ipc/` | [src/modules/main/ipc/AGENTS.md](../src/modules/main/ipc/AGENTS.md) | 13 个领域 IPC 路由层 |
| `main-study` | `src/modules/main/study/` | [src/modules/main/study/AGENTS.md](../src/modules/main/study/AGENTS.md) | AI 主动记忆 v2 与对话编排 |
| `main-dsh` | `src/modules/main/dsh/` | [src/modules/main/dsh/AGENTS.md](../src/modules/main/dsh/AGENTS.md) | DeepSeek Harness 运行时、FSRS、Quest、插件 |
| `main-kb` | `src/modules/main/knowledge-base/` | [src/modules/main/knowledge-base/AGENTS.md](../src/modules/main/knowledge-base/AGENTS.md) | 资料书架解析、切片、检索、导读 |
| `main-deskpet` | `src/modules/main/deskpet/` | [src/modules/main/deskpet/AGENTS.md](../src/modules/main/deskpet/AGENTS.md) | 透明桌宠主进程、协议与物理运动 |
| `main-utils` | `src/modules/main/utils/` | [src/modules/main/utils/AGENTS.md](../src/modules/main/utils/AGENTS.md) | 数据根、设置 Schema、模型服务与种子 |

### 渲染层、脚本与测试知识库

| 模块 ID | 目录 | 文档 | 说明 |
|---------|------|------|------|
| `renderer-shell` | `src/renderer/` | [src/renderer/AGENTS.md](../src/renderer/AGENTS.md) | 主页壳层、CSS 设计令牌与主题层 |
| `renderer-core` | `src/modules/renderer/` | [src/modules/renderer/AGENTS.md](../src/modules/renderer/AGENTS.md) | 消息渲染管线、流式管理、预览与 Viewer |
| `renderer-deskpet` | `src/modules/renderer/deskpet/` | [src/modules/renderer/deskpet/AGENTS.md](../src/modules/renderer/deskpet/AGENTS.md) | 桌宠窗口渲染器、动作状态机与立绘后端 |
| `renderer-app` | `src/modules/renderer/app/` | [src/modules/renderer/app/AGENTS.md](../src/modules/renderer/app/AGENTS.md) | 22 个前端控制器总图与 7-Slice Store |
| `renderer-artifacts` | `src/modules/renderer/app/artifacts/` | [src/modules/renderer/app/artifacts/AGENTS.md](../src/modules/renderer/app/artifacts/AGENTS.md) | 产出物画布与多模态学习视图 |
| `renderer-diary-wall` | `src/modules/renderer/app/diaryWall/` | [src/modules/renderer/app/diaryWall/AGENTS.md](../src/modules/renderer/app/diaryWall/AGENTS.md) | 主动记忆中心前端（档案/图谱/整理/日记墙） |
| `renderer-dsh-learning` | `src/modules/renderer/app/dshLearning/` | [src/modules/renderer/app/dshLearning/AGENTS.md](../src/modules/renderer/app/dshLearning/AGENTS.md) | DSH 互动学习工作台与 STEM 实验室 |
| `renderer-composer` | `src/modules/renderer/app/composer/` | [src/modules/renderer/app/composer/AGENTS.md](../src/modules/renderer/app/composer/AGENTS.md) | 输入区、附件发送、触发菜单与学习模式 |
| `renderer-source` | `src/modules/renderer/app/source/` | [src/modules/renderer/app/source/AGENTS.md](../src/modules/renderer/app/source/AGENTS.md) | 资料书架与当前话题资料面板 |
| `renderer-notes` | `src/modules/renderer/app/notes/` | [src/modules/renderer/app/notes/AGENTS.md](../src/modules/renderer/app/notes/AGENTS.md) | 笔记库面板、卡片与分析操作 |
| `scripts` | `scripts/` | [scripts/AGENTS.md](../scripts/AGENTS.md) | 构建、打包、启动、回归与治理检查脚本 |
| `tests` | `tests/` | [tests/AGENTS.md](../tests/AGENTS.md) | 四层测试体系、架构护栏与夹具规范 |

---

## 3. 核心功能—IPC—测试矩阵

| 核心业务域 | 主进程实现 | IPC 注册文件 | Preload 目录 | 核心测试 |
|------------|------------|--------------|--------------|----------|
| 对话与话题历史 | `src/modules/main/chatClient.js`, `src/modules/main/chat-history/store.js` | `src/modules/main/ipc/chatHandlers.js` | `catalogSession.js` | `tests/chat-client.test.js`, `tests/chat-history-ipc.test.js`, `tests/chat-orchestrator.test.js` |
| AI 主动记忆 v2 | `src/modules/main/study/` | `src/modules/main/ipc/studyHandlers.js` | `catalogSession.js` | `tests/cognitive-memory-v2.test.js`, `tests/study-memory.test.js`, `tests/renderer-cognitive-memory-center.test.js` |
| DeepSeek Harness / FSRS-6（ts-fsrs）/ 知识点掌握度 | `src/modules/main/dsh/` | `src/modules/main/ipc/dshHandlers.js` | `catalogSession.js` | `tests/dsh-runtime.test.js`, `tests/dsh-compiler-llm-client.test.js`, `tests/dsh-fsrs-engine.test.js`, `tests/dsh-concept-mastery.test.js`, `tests/dsh-learning-state-store.test.js`, `tests/renderer-dsh-trigger-core.test.js`, `tests/renderer-inline-quest-cards.test.js`, `tests/renderer-inline-lab-telemetry.test.js` |
| 资料书架（RAG） | `src/modules/main/knowledge-base/` | `src/modules/main/ipc/knowledgeBaseHandlers.js` | `catalogContent.js` | `tests/knowledge-base-facade.test.js`, `tests/kb-retrieval.test.js`, `tests/renderer-source.test.js` |
| 学习笔记与闪卡/测验（闪卡评分进 FSRS） | `src/modules/main/ipc/notesHandlers.js` | `src/modules/main/ipc/notesHandlers.js` | `catalogContent.js` | `tests/notes-handlers.test.js`, `tests/renderer-notes.test.js`, `tests/renderer-flashcards.test.js` |
| 桌面宠物 | `src/modules/main/deskpet/petService.js` | `src/modules/main/deskpet/petService.js` | `catalogDeskpet.js` | `tests/deskpet-main.test.js`, `tests/renderer-deskpet-model.test.js` |
| 设置、模型与主题（API Key 加密存储） | `src/modules/main/utils/settingsSchema.js`, `src/modules/main/utils/modelService.js`, `src/modules/main/utils/secretFieldCodec.js` | `settingsHandlers.js`, `modelServiceHandlers.js`, `themeHandlers.js` | `catalogShell.js` | `tests/settings-handlers.test.js`, `tests/settings-secret-codec.test.js`, `tests/model-service.test.js`, `tests/theme-handlers.test.js` |
| Agent 与 Prompt | `src/modules/main/utils/agentConfigManager.js` | `agentHandlers.js`, `promptHandlers.js` | `catalogSession.js` | `tests/agent-handlers.test.js`, `tests/prompt-variable-resolver.test.js` |
| 表情包与文件对话框 | `src/modules/main/emoticons/bundledCatalog.js`, `src/modules/main/fileManager.js` | `emoticonHandlers.js`, `fileDialogHandlers.js` | `catalogShell.js`, `catalogSession.js` | `tests/emoticon-handlers.test.js`, `tests/file-dialog-handlers.test.js` |
| 窗口导航与外链 | `src/modules/main/utils/navigationGuard.js`（由 `src/main/main.js` 挂到每个 webContents） | — | — | `tests/navigation-guard.test.js` |
| HTML / Three.js 预览沙箱 | — | — | — | `tests/renderer-html-preview.test.js`, `tests/renderer-inline-lab-telemetry.test.js` |
| 仓库治理与架构护栏 | `scripts/verify-governance.js` | — | `src/preloads/shared/roles.js` | `tests/repo-governance.test.js`, `tests/renderer-architecture-guardrails.test.js`, `tests/preload-contract.test.js`；CI：`.github/workflows/ci.yml` |

---

## 4. 历史专项与产品文档

| 文档 | 内容说明 |
|------|----------|
| [README.md](../README.md) | 产品功能总览、截图、快速启动与打包指南 |
| [docs/竞赛模块说明与答辩提纲.md](./竞赛模块说明与答辩提纲.md) | 面向竞赛 PPT 与 5 分钟答辩的 4 大核心模块大白话说明、术语避坑表与演示路线 |
| [docs/竞赛演示案例与现场操作脚本.md](./竞赛演示案例与现场操作脚本.md) | 2026 教育特化 Harness 版 3 大全新竞赛演示案例、3/5 分钟控时动线、断网兜底与即用演示样本（`.srt` / Anki 卡包） |
| [docs/项目价值定位与教育特化Harness演进.md](./项目价值定位与教育特化Harness演进.md) | 三角色价值（学生/家长/教师）、对比通用 Agent 为何 1+1>2、未来 AI 演进护城河与教育生态连接蓝图 |
| [docs/MOBILE_ROADMAP.md](./MOBILE_ROADMAP.md) | **多端演进蓝图（UniStudy Mobile）**：参考 MRiecy/VCPMobile 思路的 Tauri v2 + Rust 轻量移动伴学端、局域网零云端四阶段增量同步、FSRS 事件流无冲突融合与物理传感实验联动规划 |
| [CHANGELOG.md](../CHANGELOG.md) | 版本变更记录 |
| [docs/renderer-architecture-baseline.md](./renderer-architecture-baseline.md) | 渲染层架构基线、7-Slice Store 归属与护栏约束 |
| [docs/DESIGN.md](./DESIGN.md) | 桌面工作台 UI 设计系统（语义字阶、圆角嵌套层级、表面对比、菜单与控件规范） |
| [docs/architecture-security-review-20260411.md](./architecture-security-review-20260411.md) | Electron 沙箱、CSP、远程资源与本地文件安全审查记录 |
| [docs/lite-user-guide.md](./lite-user-guide.md) | 用户使用指南 |
| [docs/lite-regression-checklist.md](./lite-regression-checklist.md) | 回归检查清单 |
| [docs/unistudy-e2e-smoke.md](./unistudy-e2e-smoke.md) | Electron E2E smoke 验证说明 |
| [docs/windows-exe-packaging.md](./windows-exe-packaging.md) | Windows NSIS / portable 打包与分发流程 |
| [docs/development-progress.md](./development-progress.md) | 阶段性开发进度记录 |
| [docs/实验评估与消融报告.md](./实验评估与消融报告.md) | 竞赛基准与消融实验评估报告 |

---

## 5. 文档维护与防漂移机制

触发以下任意变更时，必须同步更新相关 `AGENTS.md` 并运行 `npm run verify:governance`：

1. **新增 / 删除 / 重命名源码文件**：更新所属模块的 `AGENTS.md` 文件速查表（漏记会被 `verify:governance` 自动拦截）。
2. **新增 / 调整 IPC 通道或 Preload 角色白名单**：同步更新 `src/preloads/AGENTS.md`、`src/modules/main/ipc/AGENTS.md` 并执行 `npm run build:preloads`。
3. **新增独立业务子模块**：在 `docs/module-registry.json` 注册模块、编写对应 `AGENTS.md`，并在根 `AGENTS.md` 与本索引中挂接。
4. **新增关键不变量或踩坑**：写入对应模块的「反模式」与根 `AGENTS.md`。
