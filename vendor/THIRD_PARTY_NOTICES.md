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

## 编排运行时（`vendor/dsh-runtime/`）

`vendor/dsh-runtime/index.mjs` 由 `scripts/` 中的同步脚本从 DeepSeek Harness 上游打包生成
（上游提交见 `manifest.json` 的 `upstreamCommit`），其中包含 Cordis 插件框架（MIT，
https://github.com/cordiverse/cordis）。DeepSeek Harness 本身的许可证以其上游仓库为准。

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

间接依赖的许可证可用 `npx license-checker --production --summary` 查看。

## 设计参考（未复制代码）

部分交互思路参考了 Varin、OpenMAIC（均为 AGPL）、DeepTutor（Apache-2.0）、VCPToolBox 等项目，
仅借鉴理念，未复制其源代码。

## 维护约定

往 `vendor/` 新增或升级文件时，在上表补一行或更新版本；`tests/third-party-notices.test.js`
会检查 `vendor/` 下每个脚本和样式文件都在本文件中出现。
