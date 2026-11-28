# tests 模块知识库（四层测试体系与架构护栏）

## 概览

`tests/` 构成 UniStudy 的四层自动化质量防线（87 个测试文件 + 隔离夹具目录 `tests/fixtures/`），由 Node 原生 `node:test`、Vitest（jsdom）与真实 Electron 受控 E2E 组成。除业务回归外，还包含三道**架构与治理强门禁**：`tests/repo-governance.test.js`、`tests/renderer-architecture-guardrails.test.js`、`tests/preload-contract.test.js`。

## 快速定位

| 测试层 | 运行命令 | 文件匹配方式 | 覆盖范围 |
|--------|----------|--------------|----------|
| **1. 主进程与治理单测** | `npm run test:main` | **`package.json` 显式清单**（39 个文件） | `study/`（含 `cognitive-memory-v2.test.js`）、`dsh/`、`deskpet/`、`knowledge-base/`、`ipc/`、`utils/`、`preload-contract.test.js`、`repo-governance.test.js` |
| **2. 渲染层纯逻辑与架构护栏** | `npm run test:renderer:logic` | 自动通配 `tests/renderer-*.test.js`（44 个文件） | 渲染管线、流式管理、主动记忆中心、Artifacts 模型、DeskPet 模型、Store、控制器逻辑与 `renderer-architecture-guardrails.test.js` |
| **3. 渲染层 DOM 安全单测** | `npm run test:renderer:dom` | Vitest + jsdom `tests/renderer/safe-html.test.js` | DOMPurify 消毒与 XSS 防护 |
| **4. 受控 E2E 测试** | `npm run test:e2e:controlled` | 串行执行 `tests/e2e/*.test.js`（3 个文件） | `controlled.test.js`、`emoji-picker.test.js`、`topic-title.test.js` |

### 关键架构护栏测试

| 测试文件 | 守护的红线 |
|----------|------------|
| `tests/repo-governance.test.js` | 全仓模块 `AGENTS.md` 存在与结构完整、100% 源码文件登记覆盖、零断链、三进程依赖边界 |
| `tests/renderer-architecture-guardrails.test.js` | `renderer.js` 无可变状态缓存、`storeView.js` 永久退役、3 个受控 `window.*` 桥接、`WeakMap` 防泄漏、WebGL 释放、扁平思考指示器样式、核心 npm 脚本名 |
| `tests/preload-contract.test.js` | `LITE_KEYS` / `VIEWER_KEYS` / `DESKPET_KEYS` 与 `roles.js` 100% 严格匹配，零越权暴露 |
| `tests/chat-prompt-resolution.test.js` | Prompt 变量解析与 `toolProtocol.js` 内 `—— 日记 (DailyNote) ——` 标记完整性 |
| `tests/renderer-diary-wall-controller.test.js` | 以 `data:text/javascript` URL 加载 `diaryWallController.js`（禁止静态相对 ESM import） |

## 核心契约

- **主进程测试显式注册**：在 `tests/` 新增主进程测试文件（非 `renderer-*` 前缀）后，**必须**将其加入 `package.json` 的 `scripts["test:main"]`，否则不会随 `npm run test:main` 或 `verify:release` 执行！
- **测试夹具隔离**：所有写盘测试必须使用 `os.tmpdir()` + `fs.mkdtemp()` 或 `tests/fixtures/` 只读拷贝，测试结束后清理临时目录，严禁改写仓库内置夹具 `tests/fixtures/`。

## 约定与不变量

- 渲染层逻辑单测命名必须以 `tests/renderer-*.test.js` 开头，自动纳入 `npm run test:renderer:logic`。
- `tests/e2e/*.test.js` 必须使用 `--test-concurrency=1` 串行运行，避免多 Electron 实例抢占端口或窗口焦点。
- 不要在测试中依赖真实外网 LLM API（真实联调应走独立的 `scripts/kb-real-service-validation.js`）。

## 反模式

- 不要新增主进程 `tests/*.test.js` 后忘记写入 `package.json` 的 `test:main`。
- 不要为了“让测试通过”去放宽 `renderer-architecture-guardrails.test.js`、`preload-contract.test.js` 或 `repo-governance.test.js` 中的核心安全/边界断言。
- 不要在测试里留下未 `.unref()` 的定时器导致 `node --test` 跑完后进程卡死不退出。

## 验证

```bash
npm run test:main
npm run test:renderer
```
