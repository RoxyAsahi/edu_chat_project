# src/modules/renderer/deskpet 模块知识库（透明桌面宠物窗口前端）

## 概览

`src/modules/renderer/deskpet/` 是透明无边框桌面宠物窗口的独立前端渲染器（12 个文件），通过 `window.deskpetAPI`（`PRELOAD_ROLES.DESKPET`）与主进程 `src/modules/main/deskpet/petService.js` 双向通信。支持双渲染后端（静态表情立绘 `imageBackend` 与精灵图帧动画 `spriteBackend`）、自主生命状态机、点击穿透精准命中、情绪气泡与内联快速提问输入栏。

## 快速定位

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/modules/renderer/deskpet/deskpet.html` | 桌宠透明窗口 HTML 骨架（角色画布、气泡、悬浮停靠 Dock、内联输入框） | — |
| `src/modules/renderer/deskpet/deskpet.css` | 桌宠画布、气泡、动画与透明背景样式 | — |
| `src/modules/renderer/deskpet/dock.css` | 悬浮快捷操作 Dock 与内联输入条样式 | — |
| `src/modules/renderer/deskpet/deskpet.js` | 桌宠渲染主控：初始化握手、订阅 `deskpetAPI` 推送事件、拖拽/滚轮缩放、点击命中上报与后端切换；启动时从脚底弹出亮相并开心蹦一下（`body.is-entering`，减少动态效果时跳过） | 主入口脚本 |
| `src/modules/renderer/deskpet/lifeModel.js` | 桌宠自主生命状态机与动作微动效（呼吸、跳跃、思考、发言、待机动作时长与特效符号） | `ACTION_MS`, `LIFE_FX_SYMBOL`, `createLifeMotion`, `createPetLife` |
| `src/modules/renderer/deskpet/emotionLook.js` | 情绪标签解析、从对话文本推断情绪、表情色环与立绘 URL 解析 | `EMOTION_LABEL`, `EMOTION_EMOJI`, `EMOTION_RING`, `extractEmotionTag`, `inferEmotionFromText`, `resolvePortraitUrl` |
| `src/modules/renderer/deskpet/imageBackend.js` | 静态多表情立绘渲染后端（如 Nova Chibi / Unico 套装） | `createImageBackend` |
| `src/modules/renderer/deskpet/spriteBackend.js` | 精灵图（Spritesheet）逐帧渲染后端（如内置 Unico 精灵动画，按 Codex 8×9 格式排布） | `createSpriteBackend` |
| `src/modules/renderer/deskpet/spriteAnimation.js` | 精灵图行列索引、帧率与朝向映射（纯逻辑） | `SPRITE_ROWS`, `CELL`, `ANIMATION_SPEEDS`, `lookCell`, `spriteState`, `spriteFps` |
| `src/modules/renderer/deskpet/figure.js` | 角色剪影尺寸测量、宽高比与窗口适配计算（纯逻辑） | `measureSilhouette`, `silhouetteAspect`, `fitSilhouette` |
| `src/modules/renderer/deskpet/dockVisibility.js` | 光标靠近检测、Dock 显隐滞后与点击穿透门控（纯逻辑） | `createDockVisibility`, `createCursorHitGate` |
| `src/modules/renderer/deskpet/bubbleText.js` | 将回复摘要裁剪清洗为桌宠短气泡文案（纯逻辑） | `toBubbleText` |

## 核心契约

- 仅依赖 `window.deskpetAPI`（`DESKPET_KEYS` 24 个接口），严禁访问 `window.chatAPI` 或主工作台 DOM。
- 所有角色图片与精灵图统一通过 `deskpet://` 自定义协议加载（由主进程 `petAssets.js` 提供），禁止拼装本地 `file://` 路径。
- `lifeModel.js`、`emotionLook.js`、`spriteAnimation.js`、`figure.js`、`dockVisibility.js`、`bubbleText.js` 保持零 DOM / 纯函数设计，方便在 `tests/renderer-deskpet-model.test.js` 直接单测。

## 约定与不变量

- 切换换装或卸载后端时必须先停止上一个后端的 `requestAnimationFrame` 循环，防止双循环叠加掉帧。
- 透明区域点击穿透状态（`setInteractive`）必须与光标命中区域严格同步，避免透明窗口挡住用户桌面其他软件点击。

## 反模式

- 不要在桌宠窗口引入 Node/Electron API 或重型第三方渲染库。
- 不要在 `emotionLook.js` 缺少对应情绪立绘时返回空 URL，必须回退到默认 `portrait.webp`。

## 验证

```bash
node --test tests/renderer-deskpet-model.test.js tests/deskpet-main.test.js
```
