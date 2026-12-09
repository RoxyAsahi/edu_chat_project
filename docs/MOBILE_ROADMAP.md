# UniStudy Mobile · 移动端伴学协同架构规划（v1.0 Blueprint）

> **当前状态**：架构规划与双端协议设计阶段（桌面端已完成本地状态解耦与数据备份准备，移动端按 M1 → M3 分阶段推进）  
> **核心工程参考**：深度借鉴并教育特化改造开源项目 **[MRiecy/VCPMobile (Project Avatar)](https://github.com/MRiecy/VCPMobile)** 的双轨三层轻量原生架构、局域网 Delta Sync V2 协议、Android 存储去重管道与语义层级规范。

---

## 1. 为什么规划移动端：不是“桌面塞进小屏”，而是「桌面深学 + 移动碎片闭环」

真实的中小学与大学自主学习，天然横跨两类不可互相替代的物理场景：

- **课桌深度学习（30–90 分钟，桌面端主战场）**：对照教材 PDF/PPTX 原文框选切题、操作 Three.js 3D 几何/物理动手实验、在草稿白板手画辅助线、进行限时闭卷自测、深度整理整章笔记与学情档案。
- **随身碎片巩固（2–10 分钟，移动端主战场）**：课间与通勤途中的 **3 分钟遗忘曲线闪卡速刷**、拿到纸质试卷后 **随手拍题自动入库**、睡前 **听讲音频概览与语音口述费曼自述**，以及把手机本身变成中学物理实验的 **便携传感器采集节点**。

因此，**UniStudy 不止是一个桌面端软件**，而是以「**本地优先、隐私零云端、桌面深学 + 移动随身协同**」为目标的个人全场景学习系统：

| 维度 | UniStudy Desktop（桌面端 · 已完整落地） | UniStudy Mobile（移动端 · 本规划蓝图） | 双端协同闭环 |
|---|---|---|---|
| **典型场景** | 书桌精读、深度推导、实验探究、闭卷自测 | 课间/通勤刷卡、随手拍错题、睡前听讲与语音复述 | 碎片采集与巩固无缝汇入主学习库 |
| **交互范式** | 三栏高信息密度工作台 + 侧栏伴读 + 快捷键 | 单手拇指流 + BottomSheet + SlidePage 虚拟页面栈 + 触觉反馈 | 各端尊重物理形态，拒绝生硬缩放 |
| **核心能力** | 课本 RAG、引导学、3D/HTML 沙箱实验、白板、家校简报 | 闪卡手势速刷、相机拍题零拷贝归档、锁屏听讲/口述、物理传感采集 | 同一套 FSRS-6 队列、同一套学科资料与主动记忆 |
| **隐私边界** | 全量数据落盘本机 `userData` | 私有沙盒 SQLite WAL + 外部内容寻址附件库 | **零第三方商业云**，回家连同一 Wi-Fi 局域网端到端增量同步 |

---

## 2. 移动端技术选型与双轨三层架构（复用 VCPMobile Double-Track 3-Tier）

移动端坚决不沿用桌面端 Electron（避免数百 MB 内存开销与后台续航压力），而是复用 **MRiecy (`VCPMobile`)** 验证成熟的 **Tauri v2 + Rust (Tokio) + 轻量前端 + Kotlin 原生插件** 双轨三层物理隔离架构：

```mermaid
flowchart TB
    subgraph Desktop["UniStudy Desktop（Electron · 桌面端本地中枢）"]
        D_Core["本地数据层<br/>学科配置 / 话题历史 / 资料书架 / learning-state.json"]
        D_Sync["轻量局域网同步桥（Node.js）<br/>chokidar 索引 · Canonical SHA-256 · WS 信令 + HTTP 数据"]
        D_Core <--> D_Sync
    end

    subgraph Mobile["UniStudy Mobile（Tauri v2 · Double-Track 3-Tier）"]
        subgraph L1["1. Rendering Layer（轻量 WebView 渲染层）"]
            M_UI["单手学习视图：闪卡速刷 / 拍题入库 / 语音费曼 / 听讲概览<br/>11 级 Semantic Z-Index + SlidePage + Operation Aegis 返回栈"]
        end
        subgraph L2["2. IPC Bridge Layer（Tauri v2 双轨通道）"]
            M_TrackA["Request-Response 轨<br/>invoke() 配置/CRUD/刷卡打分"]
            M_TrackB["Streaming 轨<br/>Channel/SSE 后端驱动流式推送"]
        end
        subgraph L3["3. Core Layer（Rust + Tokio 异步内存安全内核）"]
            M_Stream["Backend-Driven Streaming 引擎<br/>LinesCodec 低峰值解析"]
            M_Sync["Delta Sync V2 + Phase 4 教育状态机<br/>SHA-256 哈希冒泡 / NetworkAwareSemaphore"]
            M_FSRS["共享 FSRS-6 排期与 Append-Only 事件日志<br/>SQLite WAL 并发落盘"]
            M_Sensor["分布式设备能力层<br/>相机 / 语音 / 通知 / 加速度与光线传感器"]
        end
        subgraph L4["4. Native Layer（单一自定义插件 tauri-plugin-unistudy-mobile）"]
            M_KT["Kotlin 原生桥接<br/>Scoped Storage 穿透 / StreamKeepaliveService 保活 / KeyboardInsets"]
        end

        M_UI <--> M_TrackA
        M_UI <--> M_TrackB
        M_TrackA <--> M_Stream
        M_TrackA <--> M_Sync
        M_TrackA <--> M_FSRS
        M_TrackB <--> M_Stream
        M_Sync <--> M_FSRS
        M_Stream <--> M_KT
        M_Sensor <--> M_KT
    end

    D_Sync <==>|"局域网双通道<br/>WebSocket (信令/Manifest) + HTTP (NDJSON/附件)"| M_Sync
```

### 复用的三大核心端侧设计决策
1. **Backend-Driven Streaming（后端事件驱动流式渲染）**：
   - AI 讲解与追问的消息生命周期全部由 Rust 侧 `StreamEvent`（`thinking` / `content` / `quest-card` / `end` / `error`）驱动，前端仅做纯状态投影，不做消息预创建或内容猜测，彻底根治弱网与切后台造成的前后端消息错位。
   - 使用 `LinesCodec` 分行流式解析，避免移动端长篇推导或大段教学卡片触发 WebView 内存峰值 OOM。
2. **双轨 IPC 物理隔离**：
   - **指令轨（Request-Response）**：闪卡打分、拍题归档、学科切换走强类型 `invoke -> Result<T, String>`（Rust 侧严禁 `unwrap()`）。
   - **流式轨（Streaming Channel）**：AI 流式讲解、同步进度条、传感器采样流走异步 `Channel` 推送，确保网络与磁盘 IO 永不阻塞 UI 主线程。
3. **单一自定义原生插件收口 + 官方插件优先**：
   - 遵循 VCPMobile 插件选型三原则：常规能力优先采用官方 `tauri-plugin-haptics`（刷卡触觉反馈）、`tauri-plugin-opener`、`tauri-plugin-barcode-scanner`（局域网一键扫码配对）；Android 特有的前台保活、软键盘 Insets、生命周期监听与 Scoped Storage 文件流式拉取，统一收敛进单一自定义插件 `tauri-plugin-unistudy-mobile`。

---

## 3. 零第三方云依赖：教育特化四阶段局域网增量同步协议（Delta Sync V2+）

在面向青少年的教育场景中，**数据主权与未成年人隐私保护是底线**——学生的纸质错题照片、薄弱点诊断与学习对话不应被迫上传至商业云服务器。借鉴 **VCPMobile Delta Sync V2** 的“WebSocket 信令面 + HTTP 数据面 + SHA-256 确定性哈希”架构，UniStudy 扩展为**四阶段教育增量同步协议**：

```mermaid
sequenceDiagram
    autonumber
    participant M as UniStudy Mobile (Rust)
    participant D as UniStudy Desktop (本地同步桥)

    Note over M,D: 同局域网 Wi-Fi 扫码配对（一次性 Token + 本地局域网直连）
    M->>D: WS 握手 (ws://lan-ip:port?token=...)
    D-->>M: Handshake ACK + Protocol V2+

    rect rgb(245, 248, 255)
        Note over M,D: Phase 1 · 学科与学情元数据指纹比对 (WS + HTTP)
        M->>D: SYNC_MANIFEST (subjects / learner_profile / avatars SHA-256)
        D-->>M: SYNC_DIFF_RESULTS (PULL / PUSH / DELETE / SKIP)
        M<<->>D: HTTP 并发批量拉取/推送变更元数据
    end

    rect rgb(245, 252, 248)
        Note over M,D: Phase 2 · 话题与资料书架 Merkle 树比对
        M->>D: PHASE_START (topic & kb_documents)
        D-->>M: 话题与资料库 Merkle Hash 摘要列表
        M<<->>D: 仅同步哈希不一致的话题与资料索引
    end

    rect rgb(255, 250, 242)
        Note over M,D: Phase 3 · 消息 NDJSON 流式传输 + 附件 CAS 物理去重
        M->>D: Message Diff Batch (按指纹比对缺失消息)
        M<<->>D: HTTP NDJSON 流式拉取/推送消息 + 按 SHA-256 跳过已存在拍题图片
    end

    rect rgb(248, 245, 255)
        Note over M,D: Phase 4 · UniStudy 独创：教育状态机 Append-Only 事件融合
        M->>D: REVIEW_EVENTS_MANIFEST (FSRS 刷卡日志 + 把握度校准 + 主动记忆日记)
        D-->>M: 缺失事件集合 (按 review_event_id 幂等去重)
        M<<->>D: 合并事件日志 → 双端确定性重放 FSRS-6 与掌握度模型
    end
```

### 为什么新增「Phase 4 · 教育状态机 Append-Only 事件融合」？
普通聊天软件使用 **LWW（Last-Write-Wins，最后写入覆盖）** 即可解决大多数配置冲突；但教育学习数据有一个致命陷阱：
- 如果学生在通勤地铁上用手机复习了 10 张数学薄弱卡，回家前又忘记同步，晚上直接在电脑上做了 5 道语文题——若对 `learning-state.json` 直接做文件级 LWW，电脑端的文件就会把手机端刷过的 10 张数学卡全部覆盖丢失！
- **UniStudy 的解法**：在沿用 VCPMobile 的 `Canonical JSON + SHA-256` 确定性哈希与双向软删除（`deleted_at`）基础上，把高频复习数据拆为 **Append-Only 不可变学习事件流**（每条记录带唯一 `event_id`、卡号 `card_id`、评分 `rating`、作答前把握度 `confidence` 与毫秒时间戳）。双端同步时只做集合并集（Union）并按时间顺序确定性重放 `ts-fsrs` 状态机，保证 **任意离线顺序操作都满足最终一致、永不丢复习记录**。

---

## 4. Android 工程深水区治理（复刻 VCPMobile 实战经验）

为避免移动端沦为“PPT 概念”，本规划直接吸收 `VCPMobile` 在 Android 真机与国产 ROM（ColorOS / EMUI / HarmonyOS / HyperOS）上验证过的四项工程红线：

### 4.1 物理存储拓扑与「零拷贝拍题归档」管道
- **双区沙盒分离**：
  - **内部私有沙盒**（`/data/user/0/com.unistudy.mobile/files/`）：存放 WAL 模式 SQLite 核心数据库（学科、话题、复习日志、密钥），防外部应用窥探。
  - **外部专属沙盒**（`.../Android/data/com.unistudy.mobile/files/`）：存放内容寻址附件库 `attachments/{sha256}.ext` 与原生硬解缩略图库 `thumbnails/`（短边 200px）。
- **Scoped Storage 零拷贝流式归档**：
  - 学生连续拍摄 20 张高清试卷照片时，Kotlin 插件通过 `contentResolver` 以 **64KB 分片流式写入内部 `cacheDir`**，流式读取的同时计算 `SHA-256` 并调用系统硬件接口生成 `200px` 缩略图；
  - 完成后交由 Rust 层校验 `attachments/` 去重——已存在则秒删缓存，不存在则在同分区内调用 `fs::rename`（仅修改 Inode 指针，**0.001 秒零闪存拷贝**）原子归档；
  - PDF/DOCX 文本提取完全在 Rust 后台静默入库，**严禁将大段原文经 JNI 回传 WebView**，彻底防止老旧安卓平板/手机 OOM 闪退。

### 4.2 Android 13/14+ 前台保活与系统事件桥接
- **锁屏听讲概览 & 语音费曼保活**：采用 `StreamKeepaliveService`（`START_STICKY` + `IMPORTANCE_HIGH` + Android 14+ `FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING`），并在 `AndroidManifest.xml` 中同时声明 `POST_NOTIFICATIONS` 与运行时动态申请，防止在国产 ROM 上出现通知渠道静默禁用、锁屏杀流的问题。
- **零抖动输入与生命周期同步**：通过 `KeyboardInsetsManager.kt` 与 `LifecycleBridge.kt` 直接调用 `evaluateJavascript` 注入标准 `window.CustomEvent`（绕开 Tauri 插件 `trigger()` 与全局 `listen()` 不互通的坑），确保移动端对话输入框贴合软键盘零跳动，前后台切换时自动触发断点续同步。
- **屏幕常亮优化**：刷题/专注计时期间的 `FLAG_KEEP_SCREEN_ON` 直接在 Rust 侧通过 Raw JNI 一次性设置/清除，避免跨语言序列化开销。

### 4.3 11 级 Semantic Z-Index 与 Operation Aegis 返回键栈
全面消除移动端弹窗/抽屉/全屏看图时的 `z-[999]` 魔法数字混乱，建立 11 级语义化层级体系（间隔 10 预留扩展）：

`content(0) < local(10) < drawer(20) < overlay(30) < page(40–49 SlidePage) < sheet(50 BottomSheet) < dialog(60) < viewer(70 试卷全屏看图) < editor(80) < toast(90) < boot(100) < gate(110 权限门禁)`

同时接入 **Operation Aegis 模态历史栈**：通过 `MainActivity.onWebViewCreate()` 拦截 Android 物理返回键/全面屏侧滑手势，按 **LIFO（后进先出）** 依次关闭全屏试卷查看器 → BottomSheet → 侧滑抽屉 → SlidePage 页面栈，防止学生手势误退中断复习会话。

### 4.4 手机作为「分布式物理学习传感器节点」（Cyber-Physical Learning Node）
延续 `VCPMobile/distributed/` 将手机转化为 14+ 原生设备能力节点的构想，并深度结合中小学理科探究场景：
- **遗忘曲线黄金窗口本地提醒**：依托本地 `POST_NOTIFICATIONS` 与本地 FSRS 队列，无需服务器推送即可在遗忘临界点发起轻提醒。
- **理科实验真实传感器联动（竞赛远期高光）**：通过手机原生加速度计、陀螺仪、光线传感器、麦克风分贝计采集真实物理量（例如用手机测**单摆周期**、**斜面加速度**、**光照强度随距离平方反比衰减**），经局域网实时回传到 UniStudy 桌面端互动实验沙箱（`UniStudyLab`），实现「**手机做真实物理测量 → 电脑端自动拟合曲线与误差分析 → AI 引导归纳物理定律**」的虚实融合学习体验。

---

## 5. 与现有桌面端的代码基础衔接及分阶段路线图

当前 UniStudy 桌面端（`UniStudy-dsh`）已提前打好向双端平滑演进的数据底座：
- 数据集中落在可独立迁移的 `UNISTUDY_DATA_ROOT` 目录；
- 学习核心状态 `DshLearningState/learning-state.json` 已具备 7 份滚动原子备份与损坏自愈机制；
- 附件已由主进程集中落盘管理，消息结构与模型服务（OpenAI-compatible）完全解耦。

### 分阶段实施计划（诚实务实、步步可验）

| 阶段 | 里程碑目标 | 关键工程交付 | 验收标准 |
|---|---|---|---|
| **M1 · 桌面端局域网同步桥** | 桌面端具备作为本地同步中枢的能力 | 在 `src/modules/main/` 新增可选开关的本地同步模块（WebSocket 信令 + HTTP 数据端点 + 一次性局域网扫码配对 + `learning-state` 事件日志化） | 本机双进程模拟同步测试通过，离线冲突合并 0 丢卡 |
| **M2 · UniStudy Mobile MVP（Android）** | 跑通「课间刷卡 + 随手拍题 + 回家同步」核心闭环 | 基于 Tauri v2 + Rust 构建 Android APK：单手 FSRS 闪卡速刷（含把握度先选后答与触觉反馈）、相机拍题零拷贝 CAS 归档、局域网四阶段增量同步 | Android 真机冷启 < 1.5s，连拍 20 张试卷无 OOM，局域网同步与桌面端 SHA-256 一致 |
| **M3 · 语音伴学与物理传感联动** | 拓展睡前听讲与虚实融合实验场景 | Android 14 `StreamKeepaliveService` 后台听讲概览与语音费曼口述转写；加速度/光线传感器采集回传桌面端 `UniStudyLab` 拟合实验数据 | 锁屏 10 分钟听讲不断流；实测单摆/光照数据可在桌面端实时绘制拟合曲线 |
