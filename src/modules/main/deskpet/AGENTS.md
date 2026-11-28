# src/modules/main/deskpet 模块知识库（桌面宠物主进程服务）

## 概览

`src/modules/main/deskpet/` 实现透明置顶桌面宠物的主进程控制层（6 个文件）：负责 `deskpet://` 自定义协议资源服务、透明无边框置顶窗口管理、内置与用户导入换装包解析、偏好设置持久化、27 个桌宠 IPC 通道，以及边缘吸附、抛掷惯性与随机漫步物理运动模型。前端渲染位于 `src/modules/renderer/deskpet/`。

## 快速定位

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/modules/main/deskpet/petService.js` | 桌宠主服务：窗口生命周期、协议处理、27 个 IPC 路由、主窗口对话流联动、右键菜单与快捷键 | `DESKPET_SCHEME`, `createDeskpetService` |
| `src/modules/main/deskpet/petAssets.js` | 内置（`src/assets/deskpet/`）与用户换装资产发现、路径防穿越校验、`deskpet://` URL 拼装与导入删除 | `DESKPET_SCHEME`, `DESKPET_HOST`, `EMOTION_KEYS`, `petUrl`, `createPetAssets` |
| `src/modules/main/deskpet/petPrefs.js` | 桌宠缩放/透明度/位置/漫步/停靠偏好默认值、边界裁剪与窗口预留区常量 | `SCALE_MIN`, `SCALE_MAX`, `OPACITY_MIN`, `OPACITY_MAX`, `TOP_RESERVE`, `FOOT_RESERVE` |
| `src/modules/main/deskpet/edgeSnap.js` | 屏幕边缘吸附、贴边藏身与平滑过渡关键帧计算（纯函数） | `SNAP_DIP`, `TUCK_FROM`, `TUCK_SHOW`, `snapPosition`, `tuckPosition`, `snapFrames` |
| `src/modules/main/deskpet/throwMotion.js` | 拖拽松手速度估算与带边界反弹的抛掷轨迹计算（纯函数） | `THROW_MIN_SPEED`, `releaseVelocity`, `throwPath` |
| `src/modules/main/deskpet/wander.js` | 桌宠桌面随机漫步目标与步行帧插值（纯函数） | `WANDER`, `wanderTarget`, `walkFrames` |

## 核心契约

- **协议预注册顺序**：`DESKPET_SCHEME`（`deskpet`）必须在 `src/main/main.js` 顶层（`app.whenReady()` 之前）通过 `protocol.registerSchemesAsPrivileged` 注册，随后在 `petService.initialize()` 中绑定 `protocol.handle`。
- **透明窗口与点击穿透**：桌宠窗口采用独立 `PRELOAD_ROLES.DESKPET`（仅暴露 `window.deskpetAPI`），根据渲染层上报的命中态切换 `setIgnoreMouseEvents(ignore, { forward: true })`。
- **对话流联动**：`chatHandlers` 将流式事件通过 `onChatStreamEvent` 回调通知 `deskpetService.handleChatStreamEvent(...)`，驱动桌宠思考/发言/工具状态与情绪气泡。
- **纯数学运动模块**：`edgeSnap.js`、`throwMotion.js`、`wander.js`、`petPrefs.js` 不依赖 Electron，可直接单测。

## 约定与不变量

- `petService.js` 通过构造参数接收 `electron` 依赖对象（依赖注入），便于在 `tests/deskpet-main.test.js` 中完全 mock Electron API。
- `petAssets.js` 处理自定义协议与换装导入时必须限制在授权目录内，拒绝 `..` 路径穿越。
- 主窗口关闭或应用退出时必须调用 `deskpetService.dispose()`，注销全局快捷键、定时器并关闭桌宠窗口。

## 反模式

- 不要在桌宠窗口加载 `PRELOAD_ROLES.LITE`（会越权暴露全量聊天/设置 API）。
- 不要把 `edgeSnap` / `throwMotion` / `wander` 与 `BrowserWindow` 实例硬耦合。
- 不要遗漏 `dispose()` 中的定时器清理，否则退出时可能残留幽灵窗口或 `Object has been destroyed` 异常。

## 验证

```bash
node --test tests/deskpet-main.test.js tests/renderer-deskpet-model.test.js
```
