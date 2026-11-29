# src/preloads 模块知识库（Preload 沙箱桥接层）

## 概览

`src/preloads/` 定义 Electron 渲染进程与主进程之间唯一的受控边界，采用**三角色最小暴露模型**，通过 `contextBridge.exposeInMainWorld` 暴露不可变 API，并由 `scripts/build-preloads.js` 构建为独立单文件 bundle 到 `src/preloads/runtime/`。

| 窗口角色 | 入口源码 | 构建产物 | 暴露到 `window` 的对象 | 白名单常量 |
|----------|----------|----------|------------------------|------------|
| 主工作台 | `src/preloads/lite.js` | `src/preloads/runtime/lite.bundle.js` | `window.chatAPI` | `LITE_KEYS` |
| 文本/图片查看器 | `src/preloads/viewer.js` | `src/preloads/runtime/viewer.bundle.js` | `window.utilityAPI` | `VIEWER_KEYS` |
| 透明桌面宠物 | `src/preloads/deskpet.js` | `src/preloads/runtime/deskpet.bundle.js` | `window.deskpetAPI` | `DESKPET_KEYS` |

## 快速定位

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/preloads/lite.js` | 主窗口 preload 入口，按 `LITE_KEYS` 暴露 `chatAPI` | `bootstrapPreload('lite', ...)` |
| `src/preloads/viewer.js` | Viewer 辅助窗口 preload 入口，按 `VIEWER_KEYS` 暴露 `utilityAPI` | `bootstrapPreload('viewer', ...)` |
| `src/preloads/deskpet.js` | 桌宠窗口 preload 入口，按 `DESKPET_KEYS` 暴露 `deskpetAPI` | `bootstrapPreload('deskpet', ...)` |
| `src/preloads/shared/roles.js` | 三角色白名单权威定义（`SHELL_KEYS` / `SESSION_KEYS` / `CONTENT_KEYS` / `LITE_KEYS` / `VIEWER_KEYS` / `DESKPET_KEYS`） | `ROLE_API_NAMES`, `*_KEYS` |
| `src/preloads/shared/catalog.js` | 聚合 5 个分域目录工厂为完整 API 目录 | `createCatalog` |
| `src/preloads/shared/catalogShell.js` | 窗口控制、设置、主题、更新、剪贴板、模型服务检测与语音转写（`transcribeAudio`）API | `createShellCatalog` |
| `src/preloads/shared/catalogSession.js` | Agent/Topic、聊天流、附件、表情包、AI 主动记忆 v2、DSH 学习接口（含 `dshExportBackup` / `dshImportBackup` 学习记录备份） | `createSessionCatalog` |
| `src/preloads/shared/catalogContent.js` | 资料书架（KnowledgeBase）与学习笔记（Notes）接口 | `createContentCatalog` |
| `src/preloads/shared/catalogDeskpet.js` | 主窗口控制桌宠接口与桌宠窗口双向通信接口 | `createDeskpetMainCatalog`, `createDeskpetWindowCatalog` |
| `src/preloads/shared/apiFactory.js` | 统一封装 `invoke` / `send` / `on` 订阅清理器与隔离桩 | `command`, `query`, `subscription`, `createOps` |
| `src/preloads/shared/bootstrap.js` | 按角色白名单裁剪目录并通过 `contextBridge` 暴露 | `bootstrapPreload` |

## 核心契约

- 新增任何前端可调用 IPC 方法的**三步联动流程**：
  1. 在 `src/modules/main/ipc/*.js`（或 `petService.js` / `main.js`）注册 `ipcMain.handle` / `ipcMain.on`。
  2. 在 `src/preloads/shared/catalog*.js` 添加对应绑定（使用 `query` / `command` / `subscription`）。
  3. 在 `src/preloads/shared/roles.js` 将方法名加入对应角色的 `*_KEYS` 白名单。
  4. 运行 `npm run build:preloads` 重建 `src/preloads/runtime/*.bundle.js`。
- `subscription(...)` 必须返回取消订阅函数，防止渲染层反复绑定导致监听器泄漏。

## 约定与不变量

- `src/preloads/**` 严禁依赖 `src/renderer/**`、`src/modules/renderer/**` 或 `src/modules/main/**` 业务实现。
- `tests/preload-contract.test.js` 严格校验每个角色的暴露键集合与 `roles.js` 完全一致，且不包含未授权键（如 `viewer` 不能访问设置或聊天写操作）。
- `scripts/ensure-preloads.js` 在 `verify:release` 中强制核对源码与 `src/preloads/runtime/*.bundle.js` 字节一致。

## 反模式

- **绝对不要手工编辑 `src/preloads/runtime/*.bundle.js`**，任何改动都会被构建脚本覆盖或导致校验失败。
- 不要把原生 `ipcRenderer` 对象或其 `invoke`/`send`/`on` 裸函数直接暴露到 `window`。
- 不要在改完 `catalog*.js` 或 `roles.js` 后忘记执行 `npm run build:preloads`。

## 验证

```bash
npm run build:preloads && npm run verify:preloads
node --test tests/preload-contract.test.js tests/preload-paths.test.js
```
