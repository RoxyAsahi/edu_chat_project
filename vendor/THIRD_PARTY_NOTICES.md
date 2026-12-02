# 第三方组件声明（Third-Party Notices）

UniStudy 随安装包附带下列第三方开源组件。各组件版权归原作者所有，按各自许可证使用；
完整许可证文本见各项目主页。本文件随 `vendor/` 目录一起打包。

## 随包附带的前端库（`vendor/`）

| 文件 | 组件 | 版本 | 许可证 | 项目主页 |
| --- | --- | --- | --- | --- |
| `three.min.js` | three.js | r160 | MIT | https://github.com/mrdoob/three.js |
| `katex.min.js`、`katex.min.css`、`auto-render.min.js`、`fonts/KaTeX_*.woff2` | KaTeX | 0.16.9 | MIT | https://github.com/KaTeX/KaTeX |
| `marked.min.js` | marked | 15.0.12 | MIT | https://github.com/markedjs/marked |
| `purify.min.js` | DOMPurify | 3.0.6 | Apache-2.0 或 MPL-2.0（双许可，任选其一） | https://github.com/cure53/DOMPurify |
| `highlight.min.js`、`atom-one-dark.min.css`、`atom-one-light.min.css` | highlight.js | 11.9.0 | BSD-3-Clause | https://github.com/highlightjs/highlight.js |
| `mermaid.min.js` | Mermaid | — | MIT | https://github.com/mermaid-js/mermaid |
| `morphdom.min.js` | morphdom | — | MIT | https://github.com/patrick-steele-idem/morphdom |
| `Sortable.min.js` | SortableJS | 1.15.6 | MIT | https://github.com/SortableJS/Sortable |
| `anime.min.js` | anime.js | 3.2.1 | MIT | https://github.com/juliangarnier/anime |
| `html2canvas.min.js` | html2canvas | 1.4.1 | MIT | https://github.com/niklasvh/html2canvas |
| `lucide.min.js` | Lucide | 1.14.0 | ISC | https://github.com/lucide-icons/lucide |
| `pixi.min.js`、`pixi-unsafe-eval.min.js` | PixiJS | 8.20.1 | MIT | https://github.com/pixijs/pixijs |
| `emoji-picker-element.bundle.js` | emoji-picker-element | — | Apache-2.0 | https://github.com/nolanlawson/emoji-picker-element |
| `pyodide.js`、`pyodide.asm.js` | Pyodide（加载器） | 0.25.x | MPL-2.0 | https://github.com/pyodide/pyodide |
| `office-viewers/pptx-renderer.mjs` | @aiden0z/pptx-renderer | 1.4.0 | Apache-2.0 | https://github.com/aiden0z/pptx-renderer |
| `office-viewers/docx-preview.mjs` | docx-preview（含 JSZip） | 0.4.1 | Apache-2.0 / MIT | https://github.com/VolodymyrBaydalka/docxjs |
| `office-viewers/pdfjs/*` | pdfjs-dist（含 CMap 与标准字体） | 5.4.296 | Apache-2.0 | https://github.com/mozilla/pdf.js |
| `office-viewers/xlsx.mjs` | SheetJS (`xlsx`) | 0.18.5 | Apache-2.0 | https://github.com/SheetJS/sheetjs |

## 编排运行时（`vendor/dsh-runtime/`）

`vendor/dsh-runtime/index.mjs` 由 `scripts/` 中的同步脚本从 DeepSeek Harness 上游打包生成
（上游提交见 `manifest.json` 的 `upstreamCommit`），其中包含 Cordis 插件框架（MIT，
https://github.com/cordiverse/cordis）。DeepSeek Harness 本身的许可证待确认。

## 通过 npm 安装的运行依赖

| 组件 | 许可证 | 项目主页 |
| --- | --- | --- |
| Electron | MIT | https://github.com/electron/electron |
| ts-fsrs | MIT | https://github.com/open-spaced-repetition/ts-fsrs |
| @libsql/client | MIT | https://github.com/tursodatabase/libsql-client-ts |
| chokidar | MIT | https://github.com/paulmillr/chokidar |
| electron-updater | MIT | https://github.com/electron-userland/electron-builder |
| fs-extra | MIT | https://github.com/jprichardson/node-fs-extra |
| mammoth | BSD-2-Clause | https://github.com/mwilliamson/mammoth.js |
| pdf-parse | MIT | https://gitlab.com/autokent/pdf-parse |
| pdf-poppler | ISC | https://github.com/kb47/pdf-poppler |
| sharp | Apache-2.0 | https://github.com/lovell/sharp |
| xlsx | Apache-2.0 | https://github.com/SheetJS/sheetjs |

间接依赖的许可证可用 `npx license-checker --production --summary` 查看。

## 源自 VCPChat 的代码与素材

UniStudy 最初是在 VCPChat（https://github.com/lioensky/VCPChat ，许可证为
CC BY-NC-SA 4.0：署名、非商业使用、相同方式共享）的基础上改出来的，下列文件全部或部分来自 VCPChat，
其版权归 VCPChat 作者所有。判断依据：文件头写明移植自 VCPChat，或与本机 VCPChat 副本（提交 d0f6377，
2026-04-07）同名且有 30% 以上的代码行相同。这些文件之后大多经过改写，但仍属于 VCPChat 的衍生作品。

- 桌宠：`src/modules/main/deskpet/` 下的 `edgeSnap.js`、`throwMotion.js`、`wander.js`；
  `src/modules/renderer/deskpet/` 下的 `bubbleText.js`、`dockVisibility.js`、`figure.js`、`imageBackend.js`、
  `lifeModel.js`、`spriteAnimation.js`、`spriteBackend.js`
- 消息渲染：`src/modules/renderer/` 下的 `messageRenderer.js`、`contentPipeline.js`、`contentProcessor.js`、
  `visibilityOptimizer.js`、`streamManager.js`、`animation.js`、`domBuilder.js`、`colorUtils.js`、
  `imageHandler.js`、`emoticonUrlFixer.js`、`emoticonManager.js`、`messageContextMenu.js`、
  `interruptHandler.js`、`markdownCodeDomainScanner.js`、`inputEnhancerLite.js`、`pretext-bridge.js`、
  `pretext.bundle.js`、`ui-helpers.js`、`text-viewer.html`、`text-viewer.js`、`image-viewer.html`、
  `image-viewer.js`
- 聊天搜索：`src/modules/renderer/app/chat/chatSearchUtils.js`
- 主进程：`src/modules/main/` 下的 `fileManager.js`、`contextSanitizer.js`、`modelUsageTracker.js`、
  `ipc/agentHandlers.js`、`ipc/fileDialogHandlers.js`、`utils/agentConfigManager.js`、
  `utils/appSettingsManager.js`、`services/preloadPaths.js`；`src/preloads/shared/apiFactory.js`
- 提示词模块：`src/Promptmodules/original-prompt-module.js`、`src/Promptmodules/prompt-modules.css`
- 样式：`src/styles/` 下的 `base.css`、`layout.css`、`themes.css`、`chat.css`、`search.css`、`animations.css`、
  `notifications.css`、`components.css`、`messageRenderer.css`；`src/renderer/styles/chat.css` 的部分规则
- 素材：`src/assets/` 下的 `default_avatar.png`、
  `default_user_avatar.png`、`icon.png`、`font/MavenPro-ExtraBold.ttf`（原 VCPChat `src/assets/deskpet/nova/` 第三方角色立绘已移除，内置桌宠现全部采用 UniStudy 原生 Unico 形象）

此外 `src/main/main.js`、`src/renderer/renderer.js`、`src/modules/main/ipc/` 里的其余处理器、
`src/preloads/shared/` 等文件沿用了 VCPChat 的整体结构和少量代码，相同的代码行不到 30%，未逐一列出。

项目自身的许可证尚未确定：在作者选定之前，仓库不附 LICENSE 文件，`package.json` 里的 `MIT` 也不应视为
对上述衍生文件的授权。

## 项目自有素材

- `src/assets/deskpet/codex/unico/`：Unico 桌宠精灵图（8×9 格，沿用 Codex 精灵图的排布格式）。
  角色是 UniStudy 自己的形象 Unico，以 `src/assets/emoticons/表情包/` 里的 Unico 表情为参考，由作者本机的
  OpenAI Codex CLI 生图后切帧拼成。原先来源不明的刻晴、乐奈精灵图已删除。
- `src/assets/illustrations/unico/`：空状态、搜不到结果、空聊天、设置页、答题反馈、闪卡过完一轮、实验与学习记录为空、空白的一周、知识地图为空、学习成果与话题列表为空、错题全部改对、记忆为空、没有可分析的笔记、闭卷自测、专注小结、连不上模型服务、学习记录恢复、费曼自述里的“AI 同学”、听讲概览、学习统计为空、闯关空关卡、表情面板为空、笔记总览没有分析报告、首页学习空间介绍、满 30 天起的连续学习庆祝、首页问候挥手、等待回复时想事情、完成提示、新手引导（每一步一个动作，含“出发学习”）、启动加载页、加载状态与成就用的 Unico 小插画，同样由作者本机的 Codex CLI 生成，
  抠成透明背景的 WebP。

## 编排运行时的上游许可证

`vendor/dsh-runtime/` 中 DeepSeek Harness 部分的许可证尚未确认（见上文“编排运行时”一节），
确认前请不要把它当作 MIT 或其他宽松许可证。

## 设计参考（未复制代码）

部分交互思路参考了 Varin、OpenMAIC（均为 AGPL）、DeepTutor（Apache-2.0）和 VCPToolBox，
这几个项目只借鉴了理念，没有复制它们的源代码。

## 维护约定

往 `vendor/` 新增或升级文件时，在上表补一行或更新版本；`tests/third-party-notices.test.js`
会检查 `vendor/` 下每个脚本和样式文件都在本文件中出现。
