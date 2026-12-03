# src/modules/main/ipc 模块知识库（主进程 IPC 路由层）

## 概览

`src/modules/main/ipc/` 是主进程唯一面向渲染层的 IPC 路由集合，按业务域拆分为 12 个 handler 文件 + 1 个统一响应壳 `ipcResult.js`。所有 handler 都在 `src/main/main.js` 的 `registerDomainIpc()` 中通过 `initialize(context)` 完成依赖注入与幂等注册。

## 快速定位

| 文件 | 通道数 | 职责 | 关键导出 |
|------|--------|------|----------|
| `src/modules/main/ipc/ipcResult.js` | 0 | 统一 IPC 响应壳 `{ ok: true, ... }` / `{ ok: false, error }` | `ok`, `fail`, `normalizeErrorMessage` |
| `src/modules/main/ipc/chatHandlers.js` | 21 | 对话发送、流式广播、话题 CRUD、全文搜索、附件上传、追问/标题生成，以及共享 `studyServices` 实例持有者 | `initialize`, `getStudyServices`, `shutdown`, `__testUtils` |
| `src/modules/main/ipc/dshHandlers.js` | 39 | DeepSeek Harness 状态、Quest 编译/答题、FSRS 复习、插件开关、目标创建/暂停/继续/达成/清除、计划模式、学科讲法库 CRUD（`dsh:list-skills`/`get-skill`/`save-custom-skill`/`delete-custom-skill`）、全会话洞察（`dsh:get-session-insights`）、消息级教学反馈（`dsh:message-feedback-list`/`put`/`delete`）、可打印复盘讲义与 PPTX 导出 PDF（`dsh:export-printable-document`）、会话分叉与轨迹导出、学习记录备份（`dsh:backup-export`/`import`，限主窗口）；写操作与事件写入均只接受主窗口 | `initialize`, `isMainWindowSender` |
| `src/modules/main/ipc/studyHandlers.js` | 20 | AI 主动记忆 v2 全套读写：日志/日记墙、记忆检索、学情档案、生命周期切换、知识关联图谱、课后整理审批、渐进话题回溯 | `initialize` |
| `src/modules/main/ipc/knowledgeBaseHandlers.js` | 24(含别名) | 资料书架与文档 CRUD、导入/复制/分组、Topic 绑定、检索调试、阅读器视图、原始文档受控二进制读取（`kb:get-document-binary`）、缩略图与导读生成 | `initialize` |
| `src/modules/main/ipc/agentHandlers.js` | 11 | Agent 学科入口列表/排序/配置读写、头像保存与创建删除 | `initialize`, `getAgentConfigById` |
| `src/modules/main/ipc/fileDialogHandlers.js` | 10 | 头像/文件选择框、剪贴板图片/文本读取、外链打开、图片/文本 Viewer 子窗口创建 | `initialize` |
| `src/modules/main/ipc/notesHandlers.js` | 8 | 话题/学科笔记 CRUD、从消息/划词创建笔记、全文检索与临时附件导出 | `initialize`, `searchNotesIndex`, `exportNoteToTempAttachment` |
| `src/modules/main/ipc/settingsHandlers.js` | 6 | 全局设置读写、气泡主题与最终 System Prompt 预览、头像主题色保存 | `initialize` |
| `src/modules/main/ipc/emoticonHandlers.js` | 6 | 表情库列表、增删导入与重新生成 | `initialize`, `setupEmoticonHandlers`, `getEmoticonLibrary` |
| `src/modules/main/ipc/modelServiceHandlers.js` | 4 | 上游模型列表拉取、单 Provider 检测、批量健康检查，以及语音口述转写（`model-service:transcribe-audio`，逻辑在 `utils/speechTranscription.js`） | `initialize`, `fetchProviderModels`, `checkProvider`, `runBatchHealthCheck` |
| `src/modules/main/ipc/themeHandlers.js` | 3(含别名) | 浅色/深色/跟随系统主题切换、持久化与多窗口广播 | `initialize`, `broadcastThemeUpdate` |
| `src/modules/main/ipc/promptHandlers.js` | 1 | 获取指定 Agent 当前生效的系统提示词 | `initialize` |

## 核心契约

- **幂等注册**：每个 handler 文件内部维护注册标记（如 `ipcHandlersRegistered` / `isInitialized`），允许重复调用 `initialize()` 更新依赖上下文而不重复绑定 `ipcMain.handle`。
- **延迟就绪守卫**：`knowledgeBaseHandlers.js` 通过 `withKnowledgeBaseReady(...)` 保证延迟初始化完成后再执行资料书架操作。
- **双通道别名兼容**：`knowledgeBaseHandlers.js` 与 `themeHandlers.js` 同时注册旧短横线通道名（如 `list-knowledge-bases`）与新命名空间通道名（如 `kb:list`），修改时切勿随意移除旧别名以免破坏兼容调用或测试。
- **共享单例**：`studyHandlers.js` 优先使用 `options.studyServices`（由 `main.js` 从 `chatHandlers.getStudyServices()` 传入），确保对话写入、主动记忆检索与前端记忆中心共享同一内存态和定时器。

## 约定与不变量

- 错误不应以未捕获异常形式穿透 IPC；优先使用 `ipcResult.js` 的 `ok()` / `fail()` 返回结构化错误，并在失败时提供安全回退载荷（如 `{ items: [] }`）。
- 涉及用户文件路径（导入、导出、打开 Viewer、读取本地文件）必须在主进程做路径合法性与存在性校验，不能轻信渲染层传入字符串。
- 凡改动任何 IPC 通道名或参数签名，必须同步检查 `src/preloads/shared/catalog*.js`、`src/preloads/shared/roles.js` 并运行 `npm run build:preloads`。

## 反模式

- 不要把复杂算法（检索打分、文档切片、Prompt 编排）直接塞进 `ipc/*.js`，应放在 `study/`、`knowledge-base/`、`dsh/` 或 `utils/`，让 IPC 层保持薄路由。
- 不要在 `studyHandlers.js` 绕过注入的 `studyServices` 重复创建第二套 `studyLogStore` / `learnerProfileStore`。
- 不要绕过 `getMainWindow()` 闭包去永久缓存已销毁的 `BrowserWindow` 实例（参见 `tests/chat-window-getter.test.js`）。

## 验证

```bash
node --test tests/agent-handlers.test.js tests/chat-history-ipc.test.js tests/chat-window-getter.test.js tests/emoticon-handlers.test.js tests/file-dialog-handlers.test.js tests/knowledge-base-handlers.test.js tests/model-service.test.js tests/notes-handlers.test.js tests/settings-handlers.test.js tests/theme-handlers.test.js tests/cognitive-memory-v2.test.js
```
