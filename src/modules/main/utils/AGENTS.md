# src/modules/main/utils 模块知识库（数据根、配置、模型服务与核心工具）

## 概览

`src/modules/main/utils/` 集中管理 UniStudy 的底层基础设施（11 个纯 Node / 低耦合模块）：运行时数据根解析、首启种子注入、全局设置 Schema 校验与自动备份、Agent 配置管理、多 Provider 模型服务路由、Prompt 变量解析、话题占位标题、上游能力推断以及主进程异步落盘日志器。

## 快速定位

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/modules/main/utils/dataRootResolver.js` | 解析独立运行时数据目录（环境变量 `UNISTUDY_DATA_ROOT` > 便携模式标记 > Electron `userData`） | `resolveDataRootPaths`, `canWriteDirectory`, `PORTABLE_MARKER_FILE`, `DEFAULT_INSTALLED_DATA_ROOT_NAME` |
| `src/modules/main/utils/bootstrapSettings.js` | 判断是否启用首启默认种子数据注入（识别 `UNISTUDY_SKIP_DEFAULT_SEED`） | `isTruthyFlag`, `shouldSeedDefaultDataRoot` |
| `src/modules/main/utils/defaultDataSeeder.js` | 首次启动将 `src/seed/default-data-root/` 复制到新数据根，并修复历史附件路径、导入种子历史与知识库；`seedDefaultDataRootIfChanged` 用数据根下 `.seed-state.json` 记录版本与种子指纹，未变化且种子目录齐全时跳过整轮补齐（仍迁移遗留 history.json），缩短启动 | `seedDefaultDataRootIfChanged`, `computeSeedFingerprint`, `seedDefaultDataRoot`, `copyMissingTree`, `hydrateHistoryAttachmentPaths`, `importSeedChatHistories`, `importSeedKnowledgeBase` |
| `src/modules/main/utils/settingsSchema.js` | 全局设置默认值、字段规范化与校验（含模型服务、学习画像、学习日志策略、`cognitiveMemory` 配置、考试安排 `examPlans`、每日复习提醒 `studyReminderEnabled`/`studyReminderTime`（`HH:MM`，默认 20:00）与开机自启 `launchAtLogin`（默认关）等） | `DEFAULT_SETTINGS`, `DEFAULT_STUDY_LOG_POLICY`, `DEFAULT_STUDY_PROFILE`, `DEFAULT_AGENT_BUBBLE_THEME_PROMPT`, `stabilizeBubbleThemePromptTime`（把旧的逐秒时间行改成末尾的日期行，保住前缀缓存）等 |
| `src/modules/main/utils/appSettingsManager.js` | `settings.json` 原子读写、Schema 补全、定期备份与损坏恢复；API Key 经 `secretCodec` 加密落盘 | `SettingsManager` |
| `src/modules/main/utils/htmlToPdf.js` | 把一页自带样式的 HTML 打成 PDF：写临时文件，在隐藏、禁用脚本、沙箱的窗口里 `loadFile` 后 `printToPDF`（A4），结束后总是关窗并删临时文件；窗口由调用方传入 `createWindow`，本文件不引 Electron，可用假窗口测试。错题本导出在用 | `renderHtmlToPdf`, `PDF_OPTIONS`, `HIDDEN_WINDOW_OPTIONS`；`tests/dsh-mistake-book.test.js` |
| `src/modules/main/utils/zipLite.js` | 不靠第三方库的小型 zip 读写（基于 Node zlib）：写入时按需压缩、UTF-8 文件名；读取时只解开 `only(name)` 选中的文件，拒绝加密、zip64、带 `..` 的文件名，并按条数/单个/总大小上限防止解压炸弹，校验 CRC；错误带 `EZIP` 和中文说明。学习记录备份在用，读 .pptx 也用它（`tests/dsh-learning-backup.test.js`） | `createZip`, `readZip`, `crc32`, `DEFAULT_LIMITS` |
| `src/modules/main/utils/pptxText.js` | 读出 PowerPoint（.pptx）里的文字：按放映顺序（`ppt/presentation.xml` 的页序，缺失时按 slideN 编号）取每页标题、正文、表格（单元格用 ` | ` 连接）和讲者备注，跳过页码/日期/页脚占位；只解开幻灯片和备注的 XML，图片视频不读；隐藏页标出 `hidden`；旧的 .ppt 不支持。聊天附件用 `pptxSlidesToText`（「第 N 页：标题」分块），课题资料用 `pptxSlidesToParagraphs`（每段的章节是所在页）（`tests/pptx-text.test.js`） | `parsePptx`, `pptxSlidesToText`, `pptxSlidesToParagraphs`, `PPTX_MIME_TYPE` |
| `src/modules/main/utils/printRichText.js` | 打印用的富文本：把题目/答案里的 Markdown（行内代码、加粗、斜体、行首标题和列表符号、换行）和 LaTeX（`$..$`、`$$..$$`、`\(..\)`、`\[..\]`）在主进程里用随包的 `vendor/katex.min.js` 渲染成静态 HTML，其余一律转义；`createPrintRichText()` 同时给出字体指向随包 `vendor/fonts` 的 KaTeX 样式；错题本 PDF 导出时交给 `buildMistakeBookHtml`（`tests/print-rich-text.test.js`） |
| `src/modules/main/utils/secretFieldCodec.js` | 把 settings.json 里所有 `*apiKey(s)` 字段用注入的系统钥匙串（Electron safeStorage）加密为 `enc:v1:`，内存与 IPC 中仍是明文；不引入 electron | `createSecretFieldCodec`、`createSafeStorageCipher`、`PLAINTEXT_CODEC` |
| `src/modules/main/utils/navigationGuard.js` | 所有窗口禁止被页面内链接跳走、禁止弹新窗口；http(s)/mailto 链接改用系统浏览器打开；由 `src/main/main.js` 在 `web-contents-created` 时挂上，不引入 electron | `attachNavigationGuard` |
| `src/modules/main/utils/externalLinkPolicy.js` | 渲染端请求“在外部打开”时的白名单：http(s)/mailto 交给系统浏览器；file: 只在是已存在的文档/图片/音视频文件时用 `shell.openPath` 打开；程序、脚本、快捷方式、网络路径、其它协议一律拒绝；不引入 electron | `classifyExternalLink`、`openExternalLinkSafely`、`OPENABLE_FILE_EXTENSIONS` |
| `src/modules/main/utils/permissionPolicy.js` | 浏览器权限默认拒绝；只允许应用自己的顶层页面用麦克风（仅音频，供语音输入；`main.js` 传入 `isMainWindowContents`，只有主窗口能用，本地打开的 HTML 预览窗口不行）、写剪贴板和全屏；由 `src/main/main.js` 在 `whenReady` 时挂到 `session.defaultSession`；不引入 electron | `attachPermissionPolicy`、`isPermissionAllowed` |
| `src/modules/main/utils/agentConfigManager.js` | `Agents/<id>/config.json` 读写缓存、Topic 原子更新与定时清理；配置缺失时的默认提示词为空，由内置导师人设兜底 | `AgentConfigManager` |
| `src/modules/main/utils/contextWindow.js` | 推算模型上下文窗口：模型自带值优先，本机模型默认 8192。是否本机：先看服务商上的 `runsLocally`（设置里可改），再看预设（Ollama / LM Studio 算，转发网关和云端预设不算），最后才按本机 11434/1234/8080/8000/1337/5000/5001 端口猜，可用 `localContextWindow` 改；没设置时用本机服务报告的实际窗口（`detected`，见 localContextProbe.js），只知道训练上限时用 8192（Ollama 用 OLLAMA_CONTEXT_LENGTH，没有就 4096），且不超过训练上限；云端默认 128000 | `resolveContextWindow`, `isLocalModelEndpoint`, `describeModelLocality`, `LOCAL_MODEL_PORTS`, `CLOUD_CONTEXT_WINDOW`, `LOCAL_CONTEXT_WINDOW`, `OLLAMA_DEFAULT_CONTEXT_WINDOW` |
| `src/modules/main/utils/localContextProbe.js` | 向本机模型服务询问聊天模型实际运行的上下文长度：Ollama 先看 `/api/ps` 里已加载模型的 `context_length`，再看 `/api/show` 里 Modelfile 的 `num_ctx`；LM Studio 看 `/api/v0/models/<id>` 的 `loaded_context_length`。训练上限只作封顶，不当成运行窗口。结果缓存一分钟，1.2 秒没回就放弃；上下文面板会说明上限从哪来 | `probeLocalContextWindow`, `detectLocalServerKind`, `clearLocalContextProbeCache` |
| `src/modules/main/utils/modelService.js` | 多 Provider 预设（OpenAI/DeepSeek/OpenRouter/SiliconFlow/DashScope/Ollama/LM Studio/兼容服务）、按任务解析模型与端点规范化 | `AIP_TEST_CHAT_ENDPOINT`, `AIP_TEST_DEFAULT_MODEL` 等预设与路由解析函数 |
| `src/modules/main/utils/promptVariableResolver.js` | 解析提示词中的 `{{CurrentDateTime}}`、学生画像、教材版本（`{{TextbookEdition}}` / `{{CurriculumGuide}}`）、每日笔记及自定义占位符 | `buildPromptVariableMap`, `resolvePromptVariables`, `resolvePromptMessageSet`, `DEFAULT_DIV_RENDER_INSTRUCTION` |
| `src/modules/main/utils/curriculumCatalog.js` | 中国中小学与上海五四制课标/教材目录（沪教版、牛津上海版、部编版、沪科物理、人教版、北师大版、苏教/译林、外研/浙教）与防超纲系统提示词护栏生成 | `TEXTBOOK_EDITIONS`, `VALID_EDITION_IDS`, `normalizeTextbookEdition`, `resolveEffectiveTextbookEdition`, `buildCurriculumPromptConstraint` |
| `src/modules/main/utils/topicTitles.js` | 默认占位话题名称生成与判定（驱动首轮对话后自动命名） | `PLACEHOLDER_TOPIC_BASE_NAME`, `buildDefaultPlaceholderTopic`, `buildPlaceholderTopicName`, `isPlaceholderTopicName` |
| `src/modules/main/utils/upstreamCapabilities.js` | 根据聊天端点推断中断地址与上游能力描述 | `normalizeChatEndpoint`, `buildInterruptEndpoint`, `describeUpstreamCapabilities` |
| `src/modules/main/utils/speechTranscription.js` | 语音口述转文字：沿用当前聊天 Provider 的地址与密钥，调用 OpenAI 兼容 `/audio/transcriptions`（默认模型 `whisper-1`，可用设置 `speechTranscriptionModel` 或请求参数覆盖），校验格式与 25MB 上限并返回中文错误 | `transcribeAudio`, `resolveTranscriptionExecution`, `buildTranscriptionEndpointFromChat` |
| `src/modules/main/utils/mainProcessLogger.js` | 主进程带缓冲与按体积轮转的文件日志器（防同步 IO 阻塞） | `createMainProcessLogger`, `DEFAULT_FLUSH_INTERVAL_MS`, `DEFAULT_MAX_FILE_BYTES` |
| `src/modules/main/utils/rendererRecovery.js` | 主窗口页面进程崩溃后自动重新加载；短时间内连续崩溃超过上限才弹中文对话框（“点此恢复”/“退出”），避免无限重载 | `attachRendererRecovery`, `RECOVERY_DIALOG` |
| `src/modules/main/utils/pdfPoppler.js` | 只在 Windows / macOS 加载 `pdf-poppler`（它在其他系统一被 require 就会 `process.exit(1)` 关掉整个应用）；其他系统抛带 `PDF_POPPLER_UNSUPPORTED` 的中文错误，调用方改走文字解析或不显示预览 | `loadPdfPoppler`, `isPdfPopplerSupported`, `isPdfPopplerUnsupportedError` |
| `src/modules/main/utils/diagnosticsReport.js` | 生成可发给老师或开发者的纯文本诊断包：版本与系统、数据目录、隐藏了密钥/令牌/密码的设置、主进程日志末尾（日志里的 sk-/Bearer/URL 密钥也会隐藏）；`DIAGNOSTICS_NOTICE` 是保存前的提示框文案（“诊断包可能含提问内容”），文件开头也写同样提醒 | `collectDiagnostics`, `buildDiagnosticsReport`, `redactSettings`, `hideInlineSecrets`, `readLogTail`, `defaultDiagnosticsFileName`, `DIAGNOSTICS_NOTICE` |
| `src/modules/main/utils/quitFlush.js` | 退出时先拦下第一次 `before-quit`，等正在写的学习记录异步保存完（最多 3 秒，失败或超时也照样退出），再次 `app.quit()` 时放行常规清理 | `createQuitFlusher` |
| `src/modules/main/utils/screenSnip.js` | 「截图提问」用系统自带的截图工具框选区域：Windows 打开 `ms-screenclip:` 后盯剪贴板等新图（旧图不算，默认 60 秒超时），macOS 跑 `screencapture -i -c` 退出后读剪贴板，其他系统返回 `unsupported`；系统调用全部注入，不引入 Electron | `snipCommand`, `imageSignature`, `captureScreenRegion`；`singleFlight` 让主进程同一时间只开一次截图，截图进行中的重复请求共用第一次的结果 |

## 核心契约

- **数据目录优先级（`dataRootResolver.js`）**：始终优先尊重 `UNISTUDY_DATA_ROOT`，确保自动化测试、`start-fresh.bat` 与 `start-empty.bat` 绝不污染用户日常数据。
- **配置变更四处同步**：在 `settingsSchema.js` 新增或修改字段时，必须同步检查：
  1. `DEFAULT_SETTINGS` 默认值与归一化校验；
  2. `src/modules/renderer/app/store/appStore.js` 初始设置切片；
  3. `src/modules/renderer/app/settings/settingsController.js` 读取与保存；
  4. `tests/settings-manager.test.js` / `tests/settings-handlers.test.js`。
- **服务任务模型分流（`modelService.js`）**：聊天、深度思考、学习工具、追问、标题、导读、图片转写、Embedding、Rerank 均支持独立任务默认模型，不可硬编码写死单一模型。

## 约定与不变量

- `SettingsManager` 与 `AgentConfigManager` 启动的清理/备份定时器必须在 `dispose()` 时全部清理，避免进程挂起。
- `defaultDataSeeder.js` 仅在目标文件缺失时补齐（`copyMissingTree`），绝不覆盖用户已有数据。
- `promptVariableResolver.js` 解析不到变量时应安全保留或使用受控默认值，避免把 `undefined` 串注入模型提示词。

## 反模式

- 不要在仓库源码目录（`src/` 或根目录）落盘运行期用户数据。
- 不要在 `modelService.js` 中提交个人真实私钥；测试预设变更需与评委运行说明保持一致。
- 不要绕过 `SettingsManager` 直接 `fs.writeFileSync('settings.json')`（会丢失原子写与自动备份保护）。

## 验证

```bash
node --test tests/quit-flush.test.js tests/data-root-resolver.test.js tests/bootstrap-settings.test.js tests/default-data-seeder.test.js tests/settings-manager.test.js tests/model-service.test.js tests/prompt-variable-resolver.test.js tests/topic-title-main.test.js tests/upstream-capabilities.test.js tests/speech-transcription.test.js tests/runtime-data-roots.test.js tests/settings-secret-codec.test.js tests/navigation-guard.test.js
```
