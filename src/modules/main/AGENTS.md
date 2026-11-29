# src/modules/main 模块知识库（主进程共享基础层与子域总览）

## 概览

`src/modules/main/` 存放全部主进程业务与基础设施模块。本知识库直接治理顶层 4 个共享核心文件及 3 个轻量业务子域（`chat-history/`、`emoticons/`、`services/`），其余 6 个复杂子域各有独立 `AGENTS.md`。

## 快速定位

### 顶层共享核心模块

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/modules/main/chatClient.js` | OpenAI-compatible 模型请求客户端、SSE 流式解析、重试、中断控制与错误归一化 | `initialize`, `send`, `interrupt`, `buildRequestHeaders`, `getActiveRequestCount` |
| `src/modules/main/contextSanitizer.js` | 发送给大模型前的消息数组清洗（多模态内容、角色字段、空块过滤） | `contextSanitizer` |
| `src/modules/main/fileManager.js` | 附件集中落盘到 `UserData/attachments/`、哈希去重、Base64 与文本读取（.pptx 按页读出标题、正文和讲者备注；扫描版 PDF 转图经 `utils/pdfPoppler.js`，Linux 上退回文字） | `initializeFileManager`, `storeFile`, `getFileAsBase64`, `getTextContent` |
| `src/modules/main/modelUsageTracker.js` | 模型调用频次、热门模型与收藏模型持久化（写入 `<DATA_ROOT>`） | `initializeModelUsageTracker`, `recordModelUsage`, `getHotModels`, `toggleFavoriteModel` |

### 轻量业务子域（由本知识库统一治理）

| 文件 | 所属子域 | 职责 | 关键导出 |
|------|----------|------|----------|
| `src/modules/main/chat-history/store.js` | `chat-history/` | 基于 `@libsql/client` 的聊天历史持久化、分页查询与全文检索，同时兼容 `history.json` | `createChatHistoryStore`, `extractContentText` |
| `src/modules/main/emoticons/bundledCatalog.js` | `emoticons/` | 内置学习表情包目录扫描、伪路径映射与表情提示词构建 | `loadBundledEmoticonCatalog`, `loadBundledEmoticonPromptData`, `DEFAULT_EMOTICON_PROMPT` |
| `src/modules/main/services/appUpdater.js` | `services/` | 封装 `electron-updater` 检查更新、下载进度广播与安装重启 | `UPDATE_CHANNELS`, `initialize`, `getInfo`, `checkForUpdates`, `downloadUpdate`, `quitAndInstall` |
| `src/modules/main/services/studyReminder.js` | `services/` | 每日复习提醒：读取 `studyReminderEnabled`/`studyReminderTime`/`launchAtLogin`，到点且有到期卡时发一次系统通知（“今天 N 张该复习，约 M 分钟”，每卡约 40 秒），托盘菜单模板、开机自启参数与 `--hidden` 托盘启动判断；纯逻辑加可注入时钟的调度器 | `createStudyReminder`, `readReminderSettings`, `reminderNotification`, `estimateReviewMinutes`, `isReminderDue`, `buildTrayMenuTemplate`, `loginItemOptions`, `isHiddenLaunch` |
| `src/modules/main/services/preloadPaths.js` | `services/` | 解析并校验 `lite`/`viewer`/`deskpet` 三类预构建 preload bundle 路径 | `PRELOAD_ROLES`, `resolveProjectPreload`, `resolveAppPreload`, `resolveValidatedPreload` |

### 独立治理的 6 大主进程子域

| 子域目录 | 模块知识库 | 说明 |
|----------|------------|------|
| `src/modules/main/ipc/` | [ipc/AGENTS.md](./ipc/AGENTS.md) | 13 个领域 IPC 路由处理器 |
| `src/modules/main/study/` | [study/AGENTS.md](./study/AGENTS.md) | AI 主动记忆 v2、混合检索、学情档案、课后整理与对话编排 |
| `src/modules/main/dsh/` | [dsh/AGENTS.md](./dsh/AGENTS.md) | DeepSeek Harness 运行时桥接、FSRS、Quest 与 29 插件 |
| `src/modules/main/knowledge-base/` | [knowledge-base/AGENTS.md](./knowledge-base/AGENTS.md) | 资料书架文档解析、切片、libSQL 向量检索与导读 |
| `src/modules/main/deskpet/` | [deskpet/AGENTS.md](./deskpet/AGENTS.md) | 透明桌宠窗口管理、`deskpet://` 协议与物理运动 |
| `src/modules/main/utils/` | [utils/AGENTS.md](./utils/AGENTS.md) | 数据根、设置 Schema、模型服务配置、Prompt 变量与首启种子 |

## 核心契约

- `chatClient.send(...)` 管理 `activeRequests` 映射与 `AbortController`，支持按 `requestId` 精准中断；所有上游错误需通过统一格式返回给 `chatHandlers` 与 `dsh/unistudyLlmAdapter.mjs`。
- `fileManager` 保存附件时返回稳定内部引用对象（含本地路径与元信息），历史记录不存储浏览器临时 `blob:` URL。
- `chat-history/store.js` 不依赖 `electron`，可在纯 Node 单测中直接实例化临时目录测试。

## 约定与不变量

- 全部采用 CommonJS（`module.exports`），除 `dsh/*.mjs` 外不要引入 ESM-only 同步 `require`。
- 所有磁盘写入路径必须基于初始化时注入的 `dataRoot` / `userDataDir` / `agentDir`，禁止使用 `process.cwd()` 写运行数据。
- `preloadPaths.js` 解析路径必须指向 `src/preloads/runtime/<role>.bundle.js`，保证打包为 `asar` 后依然可读。

## 反模式

- 不要在 `chat-history/store.js` 中引入 `electron`（保持纯 Node 可测）。
- 不要绕开 `contextSanitizer.js` 直接把含前端 UI 字段的原始消息透传给模型上游。
- 不要在 `appUpdater.js` 的开发模式下未判断打包态直接触发 `autoUpdater.checkForUpdates()` 导致未签名报错。

## 验证

```bash
node --test tests/chat-client.test.js tests/chat-history-store.test.js tests/model-usage-tracker.test.js tests/app-updater-service.test.js tests/preload-paths.test.js tests/emoticon-handlers.test.js tests/study-reminder.test.js
```
