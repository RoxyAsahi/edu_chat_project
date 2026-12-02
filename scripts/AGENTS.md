# scripts 模块知识库（构建、打包、UI 回归与治理自动化脚本）

## 概览

`scripts/` 包含 UniStudy 的全部工程自动化工具（20 个脚本，含 `scripts/lib/` 共享库），覆盖：Preload 构建与一致性校验、仓库治理门禁、Electron 启动与打包、DSH 运行时同步、端到端 UI 自动化回归、知识库联调验证与性能/竞赛基准压测。

## 快速定位

### 核心构建、启动与治理脚本

| 文件 | 对应 npm 命令 | 职责 |
|------|---------------|------|
| `scripts/build-preloads.js` | `npm run build:preloads` | 构建 `lite` / `viewer` / `deskpet` 三角色 preload bundle 到 `src/preloads/runtime/` |
| `scripts/ensure-preloads.js` | `npm run verify:preloads` | 校验 `src/preloads/runtime/*.bundle.js` 与源码完全一致，过期即退出非零 |
| `scripts/verify-governance.js` | `npm run verify:governance` | 校验全仓模块 `AGENTS.md` 完整性、100% 源码文件覆盖、断链检查与三进程依赖边界 |
| `scripts/launch-electron.js` | `npm start` | 构建检查并拉起本地 Electron 运行应用 |
| `scripts/package-electron.js` | `npm run pack` / `npm run dist` | 调用 `electron-builder` 执行目录版或安装包构建 |
| `scripts/after-pack-win.js` | `build.afterPack` 钩子 | Windows 打包后校验与产物整理：用 rcedit 写入图标和版本信息，rcedit 由 `scripts/lib/rcedit-path.js` 查找 |
| `scripts/sync-dsh-runtime.js` | `npm run sync:dsh` | 从外部 DSH 工作区同步依赖到 `vendor/dsh-runtime/` |
| `scripts/sync-office-viewers.js` | `npm run sync:office-viewers` | 将 PPTX / DOCX / PDF / XLSX 纯前端离线预览引擎打包到 `vendor/office-viewers/` |

### 共享脚本库 (`scripts/lib/`)

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `scripts/lib/electron-binary.js` | 跨平台解析本地 Electron 可执行文件路径 | `resolveElectronBinary`, `resolveElectronBinaryRelativePath` |
| `scripts/lib/preload-bundles.js` | Preload 源码打包与内容生成核心实现 | `RUNTIME_DIR`, `buildBundleSource`, `buildPreloadBundles` |
| `scripts/lib/runtime-data-roots.js` | 为 smoke/E2E 创建隔离临时数据目录并从夹具填充 | `resolveFixtureDataRoot`, `ensureFixtureDataRoot`, `seedDataRootFromFixture`, `createTempDataRootFromFixture` |
| `scripts/lib/rcedit-path.js` | 查找 rcedit.exe：`UNISTUDY_RCEDIT`、`electron-winstaller/vendor`、`rcedit` 包、electron-builder 的 winCodeSign 缓存；都找不到时列出查过的路径和修复办法 | `resolveRceditPath`, `describeMissingRcedit` |

### 端到端回归、知识库验证与压测脚本

| 文件 | 对应 npm 命令 | 职责 |
|------|---------------|------|
| `scripts/verify-ui.js` | `npm run verify:ui` | 启动真实 Electron 窗口，自动遍历核心学习界面、明暗主题、窄屏、主动记忆中心与桌宠，校验 0 页面/控制台报错并存档截图 |
| `scripts/electron-unistudy-smoke.js` | `npm run test:e2e:smoke` | 完整 UniStudy Electron 功能 smoke 验证 |
| `scripts/electron-preload-bridge-smoke.js` | `npm run test:e2e:preload-bridge` | 三角色 Preload 桥接与安全隔离真机 smoke |
| `scripts/electron-citation-ui-smoke.js` | `npm run test:e2e:citation-smoke` | 资料书架引用渲染与跳转阅读器 smoke |
| `scripts/kb-endpoint-normalization.js` | `npm run test:kb:endpoints` | Embedding / Rerank 端点规范化校验 |
| `scripts/kb-smoke.js` | `npm run test:kb:smoke` | 资料书架本地解析/切片/检索 smoke |
| `scripts/kb-real-service-validation.js` | `npm run test:kb:real` | 接入真实上游模型的资料书架联调验证 |
| `scripts/perf-baseline.js` | `npm run perf:baseline` | 关键链路耗时基线采集 |
| `scripts/run-competition-benchmark.mjs` | `npm run benchmark:dsh` | 竞赛评估与消融实验基准测试脚本 |
| `scripts/run-tutor-bench.mjs` | `npm run bench:tutor` | 本地辅导质量基准：`--self-test` 自检评分规则，`--replay <file>` 回放已录回复做回归，`--live` 用 `UNISTUDY_BENCH_BASE_URL`/`_API_KEY`/`_MODEL` 调 OpenAI 兼容接口（系统提示词与应用一致：导师人设 + 题卡协议 + 引导学规则，不带学习者档案）；报告与回复 JSONL 默认写到 `.tmp/tutor-bench/` |

## 核心契约

- 所有启动 Electron 的脚本都必须设置隔离的 `UNISTUDY_DATA_ROOT`（推荐使用 `scripts/lib/runtime-data-roots.js`），严禁污染开发者本机 `userData`。
- `verify-governance.js` 读取 `docs/module-registry.json` 作为唯一权威模块清单，既支持 CLI 直接执行，也导出校验函数供 `tests/repo-governance.test.js` 调用。

## 约定与不变量

- `package.json` 中的 `verify:release` 门禁链：`ensure-preloads.js` → `test:main`（含 `repo-governance.test.js`）→ `test:renderer:logic` → `verify:ui`。
- 除 `run-competition-benchmark.mjs`、`run-tutor-bench.mjs` 外，其余脚本统一采用 CommonJS（`.js`），避免依赖未安装的全局工具。

## 反模式

- 不要在 smoke / 回归脚本里硬编码开发机绝对用户目录（如 `C:\Users\...`）作为必选输入。
- 不要绕过 `scripts/lib/preload-bundles.js` 在别处拷贝一份 preload 构建逻辑。

## 验证

```bash
npm run verify:preloads && npm run verify:governance
node --test tests/electron-binary-path.test.js tests/runtime-data-roots.test.js tests/repo-governance.test.js
```
