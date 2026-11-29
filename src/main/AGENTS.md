# src/main 模块知识库（Electron 主进程入口）

## 概览

`src/main/` 承载 Electron 主进程唯一启动入口 `src/main/main.js`，负责：自定义协议预注册、安全日志接管、独立数据目录初始化、窗口创建与沙箱配置、全部核心与领域 IPC 注册、历史文件防抖监听，以及退出时资源优雅释放。本模块**只做启动编排与生命周期装配**，具体业务逻辑全部下沉到 `src/modules/main/`。

## 快速定位

| 文件 | 职责 | 关键符号 / 区域 |
|------|------|-----------------|
| `src/main/main.js` | Electron 主进程入口、10 步启动序列、窗口管理、文件监听、退出清理 | `installSafeConsoleWrite()`, `ensureDataRootPaths()`, `createWindow()`, `initializeCoreServices()`, `registerCoreIpc()`, `registerDomainIpc()`, `startDeferredServices()`, `bootstrap()`, `showStartupSplash()`（服务启动期间先显示 `renderer/splash.html`，并在日志记录启动耗时）, `startStudyReminder()`（窗口加载后启动每日复习提醒；开启时托盘常驻、关闭按钮改为收到托盘，`before-quit` 与安装更新前置 `isQuitting` 才真正关窗；开机自启只在打包版调用 `setLoginItemSettings`；打包版单实例锁，第二次启动唤出已有窗口）；退出由 `createQuitFlusher` 先等学习记录写完，`session-end`/`powerMonitor` 的 `shutdown` 时同步落盘；导出诊断包前先弹“可能含提问内容”提示 |

## 核心契约

### 启动序列（严格顺序，不可颠倒）
1. **顶层协议预注册**：在 `app.whenReady()` 之前调用 `protocol.registerSchemesAsPrivileged([{ scheme: DESKPET_SCHEME }])`（桌面宠物自定义协议 `deskpet://`）。
2. **日志防崩溃接管**：`installSafeConsoleWrite()` 接管 `console.*` 并写入 `<DATA_ROOT>/.tmp/main-process.log`，屏蔽 `EPIPE` 断管异常；`unhandledRejection` 与 `uncaughtExceptionMonitor` 也写进这份日志（后者只记录，不改变默认的崩溃行为）。
3. **窗口创建**：`createWindow()` 强制 `contextIsolation: true, nodeIntegration: false, sandbox: true`，加载 `PRELOAD_ROLES.LITE` bundle，并挂上 `rendererRecovery`：页面进程崩溃会自动重新加载，连续崩溃才询问学生。所有 webContents 在 `web-contents-created` 时挂上 `navigationGuard`：页面内链接不能把窗口跳走，http(s)/mailto 改由系统浏览器打开。
4. **核心服务初始化**：`initializeCoreServices()` 解析 `DATA_ROOT`、按需执行默认种子数据拷贝、启动 `SettingsManager`（含自动备份）、`AgentConfigManager`、`fileManager`、`modelUsageTracker`。
5. **核心 IPC 注册**：`registerCoreIpc()` 注册窗口控制、历史文件 watcher、Markdown 导出、`renderer:fatal-error` 与 `appUpdater` 与诊断包导出通道（9 个 `ipcMain.handle` 通道）。
6. **领域 IPC 注册**：`registerDomainIpc()` 依次初始化 `emoticonHandlers`、`settingsHandlers`、`modelServiceHandlers`、`fileDialogHandlers`、`agentHandlers`、`deskpetService`、`chatHandlers`、`dshHandlers`、`dshBridge`（非阻塞）、`knowledgeBaseHandlers`、`notesHandlers`、`studyHandlers`、`promptHandlers`、`themeHandlers`。
7. **延迟服务预热**：`startDeferredServices()` 异步启动 `knowledgeBase.initializeKnowledgeBase()`，避免阻塞首屏加载。

### 单例共享契约
- `chatHandlers.initialize(...)` 内部创建唯一的 `studyServices` 实例；`registerDomainIpc()` 必须将 `chatHandlers.getStudyServices()` 同步注入 `dshBridge.initialize(...)` 与 `studyHandlers.initialize(...)`。

## 约定与不变量

- 主进程直接注册的 IPC 通道：`renderer:fatal-error`、`watcher:start`、`watcher:stop`、`export-topic-as-markdown`、`app:get-update-info`、`app:check-for-updates`、`app:download-update`、`app:quit-and-install`、`app:export-diagnostics`（设置 → 关于里的“导出诊断包”，存成 .txt 并在文件夹中显示）、`app:capture-screen-region`（输入框“截图提问”，经 `screenSnip.js` 调系统截图工具，返回 PNG base64）。
- 历史文件监听器 `fileWatcher` 使用 2000ms `INTERNAL_SAVE_WINDOW_MS` 防抖与 `isEditingInProgress` 保护，防止自身保存触发渲染层重载。
- `app.on('before-quit')` 必须对称释放 `deskpetService`、`fileWatcher`、`settingsManager`、`agentConfigManager`、`dshBridge`、`chatHandlers`、`knowledgeBase` 与 `mainProcessLogger`。

## 反模式

- 不要在 `app.whenReady()` 之后注册 `protocol.registerSchemesAsPrivileged`（Electron 会直接抛错导致桌宠图集失效）。
- 不要把业务规则直接堆进 `src/main/main.js`；新能力应放入 `src/modules/main/` 对应子域并在 `registerDomainIpc()` 装配。
- 不要在 `registerDomainIpc()` 中跳过 `chatHandlers.getStudyServices()` 而重新实例化 `studyServices`。
- 不要关闭主窗口的 `contextIsolation` 或 `sandbox`，也不要开启 `nodeIntegration`。

## 验证

```bash
npm run test:main
node --test tests/preload-paths.test.js tests/data-root-resolver.test.js tests/default-data-seeder.test.js tests/chat-window-getter.test.js
```

## 待在安装包上实测

单测只能覆盖逻辑，下面几项要装上打包版本才看得出来：

- Windows 复习提醒通知能弹出（依赖 `app.setAppUserModelId('com.unistudy.desktop')`，须与 `package.json` 的 `build.appId` 一致）。
- 关窗后缩到托盘、托盘菜单的待复习数、开机自启（`--hidden` 启动不弹窗）。
- “截图提问”在 Windows 安装版能拉起系统截图（`ms-screenclip:`），截完自动加进输入框。
- 复习页“错题本 · 导出 PDF”：另存为对话框、中文字体正常、导出后在文件夹里定位到文件。
