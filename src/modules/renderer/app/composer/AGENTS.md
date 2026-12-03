# src/modules/renderer/app/composer 模块知识库（输入区、斜杠/提及触发与学习模式）

## 概览

`src/modules/renderer/app/composer/` 负责聊天输入区的全部交互与发送编排（7 个文件）：文本输入与快捷键、附件粘贴/拖拽/上传、发送锁与流式中断、历史消息归一化、DSH 斜杠指令 `/` 与 `@` 资料/工具提及触发菜单状态机，以及苏格拉底/伴学等学习模式切换。本模块是 `appStore` 中 `composer` slice 的唯一写入归属者。

## 快速定位

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/modules/renderer/app/composer/composerController.js` | 输入区主控：消息发送、附件预览与落盘、流式事件接入 `streamManager`、中断恢复、重发与编辑发送 | `createComposerController` |
| `src/modules/renderer/app/composer/composerUtils.js` | 历史消息结构归一化、附件格式转换与发送负载整理（纯逻辑） | `normalizeHistory` 等 |
| `src/modules/renderer/app/composer/dshComposerController.js` | 增强输入区：斜杠命令面板、引用/工具提及补全、计划/目标快捷条与学习模式 UI 绑定；`/today` 读设置里的考试安排调整当天的复习比例，考前 3 天先打开闭卷自测；`/preview`、`/recap` 填好课前预习/课后复盘请求（classCards.js） | `createDshComposerController` |
| `src/modules/renderer/app/composer/dshTriggerCore.js` | `/` 与 `@` 触发词解析、候选分组与键盘导航菜单状态机（纯逻辑） | `activeAtToken`, `formatMentionToken`, `detectTrigger`, `MENU_CLOSED`, `seedGroups`, `menuReduce` |
| `src/modules/renderer/app/composer/studyModeModel.js` | 学习模式档位归一化、按话题持久化读写（学科类助手的话题默认开启引导学，翻译、写作、闲聊类助手默认关闭）、「看完整解析」时找回题目原文（当前消息太短就取上一条够长的提问）与中文辅导规则临时指令构造（情绪优先、先问理由、按水平调整、低投入降门槛；`unlocked` 表示学生点了「看完整解析」的那一轮）（纯逻辑） | `STUDY_MODE_LEVELS`, `normalizeStudyModeLevel`, `buildStudyModeTopicKey`, `readPersistedStudyMode`, `writePersistedStudyMode`, `looksLikeSubjectAgent`, `pickUnlockQuestion`, `buildSocraticStudyModeTemporaryMessages` |
| `src/modules/renderer/app/composer/requestErrorGuide.js` | 请求失败时的中文引导卡：把错误分成没配模型、密钥失效、额度/限流、超时、断网几类，在出错的回复下面放一张带「去设置」按钮的卡片（打开设置的模型服务分区）；其他错误不出卡，仍只走提示条；断网或超时（含系统报告离线）时，若本机有到期复习卡，卡里再加一颗「先离线复习 N 张」，点了打开复习队列（N 由 `getDueReviewCount` 取，打开由 `onOfflineReview` 接，都由 `renderer.js` 经 composerController 传入，不传时不出这一颗） | `classifyRequestError`, `describeRequestError`, `canReviewOffline`, `appendOfflineReviewOffer`, `showRequestErrorGuide` |
| `src/modules/renderer/app/composer/screenshotQuestion.js` | 「截图提问」纯逻辑：优先用框选截图，没有截图工具时才退回剪贴板里的图（放弃或超时不拿旧图顶替），失败时的中文提示，草稿为空时填入“先别直接给答案，先问我的思路”的引导式提问 | `SCREENSHOT_GUIDED_PROMPT`, `screenshotDraft`, `pickScreenshotImage`, `needsClipboardFallback`, `screenshotFailureMessage` |
| `src/modules/renderer/app/composer/sessionReferenceModel.js` | `@历史话题` 跨会话只读引用纯逻辑（参考 `@deepseek-ai/dsh-session-reference`）：过滤同学科可引用历史话题并按轮次/字符上限构造结构化问答摘录，供 `composerController.injectSelection` 安全注入本轮上下文 | `filterReferenceTopics`, `buildCrossSessionExcerpt`；`tests/renderer-edu-synergy.test.js` |

## 核心契约

- 发送前通过 `composerController.js` 统一走 `chatAPI.sendChatRequest(...)`，并将流式事件分发到 `streamManager`（含 `memory_recall` 召回事件、`tool_*` 工具事件、`reasoning` 与正文 chunk）。
- `dshTriggerCore.js` 与 `studyModeModel.js` 保持纯函数设计，供单测直接验证触发状态机与模式切换逻辑。
- 请求失败（准备失败、`response.error`、流式 `type === 'error'`）时，`composerController.js` 在原有提示条之外调用 `showRequestErrorGuide`，按钮经 `deps.openSettingsModal('services', trigger)` 打开模型服务设置；引导卡只放在界面上，不写进对话历史。
- 发送态切换时同步更新 `window.updateSendButtonState` 并协调 `deskpetMainBridge` 的思考/空闲状态。

## 约定与不变量

- 仅允许 `composerController.js` 写入 `composer` store slice；其他控制器只读。
- 输入法组合输入期间（`event.isComposing`）按回车不得误触发发送。
- 粘贴图片或拖拽文件必须先经主进程 `handleFilePaste` / `handleFileDrop` 集中落盘，历史记录只存返回的受控附件对象。
- 「截图提问」按钮 `#screenshotAskBtn` 由 `composerController.js` 绑定：`chatAPI.captureScreenRegion()` 取图（不可用时 `readImageFromClipboard()`），经 `handleFilePaste` 落盘成附件；只在草稿为空时填引导式提问，不自动发送，也不改引导学开关。

## 反模式

- 不要在 `composerController.js` 直接修改 `session` 或 `settings` slice 的内部状态，应通过依赖回调委托给对应控制器。
- 不要把复杂的 `@` / `/` 菜单按键状态机直接写死在 DOM `keydown` 监听器里，应保持在 `dshTriggerCore.js` 的 `menuReduce` 中演进。

## 验证

```bash
node --test tests/renderer-composer.test.js tests/renderer-composer-send.test.js tests/renderer-dsh-trigger-core.test.js tests/renderer-study-mode.test.js tests/renderer-request-error-guide.test.js
```
