# UniStudy Design System (`docs/DESIGN.md`)

> 面向开发者与 AI Agent 的 UniStudy 桌面端统一视觉与交互规范。参考 ZCode `DESIGN.md` 的精密桌面工作台纪律，并结合 UniStudy 长时间自主学习的护眼与专注需求制定。**修改或新增任何 UI 前，必须优先遵守本规范。**

---

## 1. 产品气质（Product Character）

UniStudy 是一套面向长时间自主学习的桌面级 AI 学习工作台。界面应当显得**沉静、精密、高信息密度、低视觉噪音**，而不是花哨的营销落地页。

- **优先服务**：长时间连续学习（低眼疲劳）、高信息可读性（教材/公式/题目/记忆并行）、键盘快捷流（`Ctrl+K`、`/`、`1-4`）、浅色/深色双主题一致（均满足 WCAG AA ≥ 4.5:1 对比度）。
- **明确避免**：大面积花哨渐变、高饱和度满屏品牌色块、把所有按钮都做成大药丸（`999px`）或主按钮、层级模糊的卡片叠卡片、无理由的巨型柔和阴影。

---

## 2. 语义字阶（Typography Scale）

全局界面字号统一受 `--ui-font-size`（默认 `14px`）驱动，严禁通过改动 `html` 根字号来缩放界面；新增组件必须使用语义字阶变量，避免随意发明 `11.5px / 12.5px / 13.5px` 等零散字号：

| CSS Token | 公式 | 默认值 | 核心语义角色 |
|---|---|---|---|
| `--text-ui-xl` | `calc(var(--ui-font-size) + 4px)` | `18px` | 页面级标题、Markdown `h1` |
| `--text-ui-lg` | `calc(var(--ui-font-size) + 2px)` | `16px` | 区块主标题、弹窗标题、Markdown `h2` |
| `--text-ui-base` | `var(--ui-font-size)` | `14px` | 正文、对话气泡正文、主要控件与表单项 |
| `--text-ui-caption` | `calc(var(--ui-font-size) - 1px)` | `13px` | 紧凑控件、菜单行、次级按钮、卡片标题 |
| `--text-ui-sm` | `calc(var(--ui-font-size) - 2px)` | `12px` | 辅助说明、表单副文案、时间戳、行内代码 |
| `--text-ui-xs` | `calc(var(--ui-font-size) - 3px)` | `11px` | 分组小标、徽章、键盘快捷键、弱元数据 |

- **等宽与数字对齐**：代码、快捷键（`Ctrl+K`、`/today`）、模板变量（`{{StudentName}}`）、工具名使用 `--font-family-monospace`；所有统计数字、百分比、倒计时、复习天数必须开启 `font-variant-numeric: tabular-nums`。
- **防裁切铁律**：Flex / Grid 容器中含长文本的子项必须加 `min-width: 0`；问候语与多字标签允许自然换行或优雅省略，严禁无提示硬截断。

---

## 3. 圆角嵌套层级（Radius Hierarchy）

圆角由**可见圆角容器的嵌套层级**决定，而不是由组件“重不重要”决定：

| 容器角色 | Token | 像素值 | 说明 |
|---|---|---|---|
| 弹窗 / 命令面板外壳 | `--ui-radius-dialog` | `16px` | 独立模态框、设置弹窗、`Ctrl+K` 面板 |
| 主内容卡片 / 顶层面板 | `--ui-radius-card` | `12px` | 首页 Bento 卡片、复习卡片、资料卡片 |
| 菜单与下拉浮层外壳 | `--ui-radius-menu` | `10px` | 胶囊下拉菜单、`/` 触发菜单、右键菜单 |
| 常规按钮 / 输入框 / 嵌套子卡 | `--ui-radius-control` | `8px` | 按钮、Input/Select/Textarea、嵌套状态块 |
| 菜单行 / 紧凑徽章 / 快捷键 | `--ui-radius-menu-item` | `6px` | 菜单选项 hover/selected、kbd、标签 |
| 微小控件 | `--ui-radius-xs` | `4px` | 极小角标、行内代码胶囊 |

- **特批例外**：仅**主聊天输入框外壳**（`18px`）、**Toast 提示条**（`14px`）与**圆形头像/真实药丸切换器**（`999px`）可跳出上述阶梯；普通操作按钮与功能卡片不得无故使用 `999px`。

---

## 4. 表面层次、菜单与控件纪律

- **表面分层（Light & Dark 对等）**：画布（`--dsw-specific-sidebar-fill`）→ 主工作区（`--dsw-alias-bg-base`）→ 卡片（`--dsw-alias-bg-layer-1` + `1px` 细描边）→ 浮动菜单/弹窗（`--ui-popup-bg` + `--ui-popup-border` + 紧凑阴影）。
- **深度原则**：优先用明暗背景差 + `1px` 细腻边框建立层次，普通卡片不使用大面积柔光阴影。
- **菜单统一规范**：所有下拉菜单、右键菜单、`/` 命令浮层统一使用 `padding: 4px`、`gap: 2px`、行圆角 `6px`、**不给普通菜单行加行间横线边框**（仅用弱分隔线区分功能分组）；选中项优先用克制的微弱底色 + 右侧对勾标识，而非高饱和色块。
- **表单输入**：默认安静融入卡片（`8px` 圆角、`1px` 边框、无默认发光阴影），仅在聚焦时切换清晰焦点边框。
- **分屏拖拽分隔线**：保持透明可拖拽热区，仅在悬停/聚焦/拖拽时沿面板边缘（两端按面板圆角内缩）浮现 `2px` 圆头细线指示器。
- **克制动效**：状态切换快速低干扰（`120ms–180ms`），始终尊重 `@media (prefers-reduced-motion: reduce)`。
