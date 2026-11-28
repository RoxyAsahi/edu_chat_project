# CLAUDE.md

本仓库的唯一权威 AI 协作与模块治理规范位于根目录 **[AGENTS.md](./AGENTS.md)**（以及各子目录下的 `AGENTS.md`）。

在阅读源码或改动任何模块之前，请按以下顺序定位上下文：

1. 先读 **[AGENTS.md](./AGENTS.md)** 的「快速定位表」与「工程约定 / 反模式」。
2. 进入目标子目录后，先读该目录（或最近父目录）的 **`AGENTS.md`**。
3. 需要查阅全仓模块注册表、IPC 通道总览或测试矩阵时，查看 **[docs/DOCUMENTATION_INDEX.md](./docs/DOCUMENTATION_INDEX.md)** 与 **[docs/module-registry.json](./docs/module-registry.json)**。

## 改动前必记 5 条硬约束

1. **进程边界**：`src/renderer/**` 与 `src/modules/renderer/**` 严禁引入 `electron`/`fs`/`src/modules/main/**`；`study/`、`dsh/`、`knowledge-base/` 严禁直接 `require('electron')`。
2. **Preload 同步**：修改 `src/preloads/` 后必须运行 `npm run build:preloads` 并验证 `npm run verify:preloads`。
3. **单测注册**：新增主进程 `tests/*.test.js` 必须显式加入 `package.json` 的 `scripts["test:main"]`。
4. **文档零漂移**：在 `src/` 或 `scripts/` 新增或删除源码文件后，必须同步更新所属模块的 `AGENTS.md`，并运行 `npm run verify:governance` 确保通过。
5. **发布门禁**：涉及运行时逻辑变更后运行 `npm run verify:release`（或对应子集 `npm run test:main && npm run test:renderer:logic`）。
