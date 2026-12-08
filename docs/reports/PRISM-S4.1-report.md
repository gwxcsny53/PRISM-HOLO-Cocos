# PRISM-S4.1 完成报告：可复用卡包开启表现组件抽离与宿主集成验证

> **阶段**：S4.1（Component Decoupling & Host Integration）  
> **引擎**：Cocos Creator 3.8.8（目标 `Web Desktop` / `Web Mobile`）  
> **状态**：`COMPLETED`（待人工视觉、听感及交互验收，`COMP-A22: WAITING_USER`）  
> **前置基线**：S3.1 PASS（`docs/reports/PRISM-S3.1-report.md`）

---

## 1. 定位调整、基线审计与最终目录职责

### 1.1 产品定位收口
自 S4.1 起，项目定位从“仿原版独立开包 H5 游戏”正式调整为**“可嵌入宿主游戏的可复用全屏模态卡包开启表现组件”**。所有抽卡概率、保底计数、收藏图鉴、`NEW` 标记、`localStorage` 持久化与网络交互均移交宿主负责；组件只消费宿主传入的确定性 5 张卡清单 `PackOpeningRequest`，提供完整的 3D 卡包撕裂、粒子流光、5 卡飞出/展开/翻面/全息着色与程序化音效表现，并通过标准生命周期事件向外通知状态。

### 1.2 S3.1 基线耦合审计与清理
1. `CardCatalog.ts` 原持有内置 5 组固定测试牌组（`TestDeckId` / `FIXED_TEST_DECKS`）及隐式 Mochi 回退逻辑 -> 已迁移至 [DemoFixedDecks.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/demo/DemoFixedDecks.ts)，生产目录解析严格拒绝未知卡 ID（`INVALID_REQUEST`）。
2. `PackFeedbackController.ts` 原内含测试专用的“欧皇武装（Luck-Armed）”强制替换 `all-high-rarity` 牌组策略 -> 已抽离为独立策略工具 [DemoLuckStrategy.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/demo/DemoLuckStrategy.ts)；同时修复 S2.4.3 `samplePointerMove()` 自动窥视门禁（仅限 `'idle'` 且指针在卡包矩形外/弹窗开启时清零采样能量）。
3. `ProceduralAudioManager.ts` 原直接读写 `sys.localStorage` -> 改为通过可选 `AudioMuteStorageAdapter` 注入（生产默认 `audioStorage: null`，零持久化读写；`PackOpening.scene` Demo 显式通过 `createCocosMuteStorageAdapter()` 开启 opt-in 存储）。
4. `CardCatalog.ts` 与 `CardPrintBuilder.ts` 的 `computeCardFrontConfigHash` 升级为完整序列化 `frameGradient`、`plaqueGradient`、`windowLinearGradient`、`windowRadialLayers`、`windowStarPattern`、`windowLayers` 等全量渲染字段，彻底消除“宿主复用内置 `cardId` 但更换配色或画层时的缓存误命中/串图”。

### 1.3 最终分层与目录职责

```
assets/
├── prefabs/
│   └── PrismPackOpening.prefab           # 生产可复用 Prefab（挂有 PrismPackOpeningComponent）
├── resources/
│   ├── effects/                          # 11 支 MIT Unlit/粒子/流光/全息 Effect
│   └── textures/                         # mascot.png + 11 角色图（MIT）
├── scenes/
│   ├── PackOpening.scene                 # 保留原 Demo 验证台（5 牌组 + Luck + Debug）
│   ├── CardPrototype.scene               # 单卡全息 36 组合调测台
│   └── OpeningHostDemo.scene             # 新增独立宿主集成验证台（含 3D 自转方块、宿主 HUD 与相机隔离）
└── scripts/
    ├── core/                             # 零 cc / DOM / window 依赖的纯 TS 核心
    │   ├── opening/                      # PackOpeningTypes / PackOpeningRequest / PackOpeningSession / OpeningInputLease
    │   ├── card/                         # 几何/扇形/弹簧/全息/5 卡编排/引用计数缓存
    │   ├── pack/                         # 卡包几何/撕裂contour/卷曲/主题（含中性 HOST_PACK_BRAND）
    │   ├── effects/                      # Ribbon / 粒子 / 震动 / 横幅 / 摇包
    │   └── audio/                        # Sfx 数学与代际安全路由
    ├── cocos/                            # Cocos 3.8.8 表现层与适配层
    │   ├── opening/
    │   │   ├── PrismPackOpeningComponent.ts # 生产全屏模态组件
    │   │   ├── OpeningAssetProvider.ts      # ResourcesOpeningAssetProvider / CompositeOpeningAssetProvider
    │   │   ├── OpeningInputAdapter.ts       # Web Canvas 租约与原生事件桥
    │   │   ├── OpeningLayerUtils.ts         # 递归 Layer 工具
    │   │   ├── CardSpreadView.ts / PullBannerView.ts
    │   │   └── PackOpeningController.ts     # Demo 薄适配层（保留 __PRISM_OPENING_DEBUG__ 与 Luck）
    │   ├── audio/ / card/ / effects/ / pack/
    └── demo/                             # Demo 测试规则与宿主演示台（不进入生产包体核心路径）
        ├── DemoFixedDecks.ts
        ├── DemoLuckStrategy.ts
        └── OpeningHostDemoController.ts
```

---

## 2. 生产入口、API 类型与最小接入说明

- **组件脚本**：[PrismPackOpeningComponent.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PrismPackOpeningComponent.ts)（UUID：`685f6eef-5d24-4bf3-a05d-60b145a643de`）
- **Prefab**：[PrismPackOpening.prefab](file:///f:/proj/PRISM-HOLO-Cocos/assets/prefabs/PrismPackOpening.prefab)（UUID：`56851ec7-e56f-4d15-b057-6c8ec87847aa`）
- **核心合约**：[PackOpeningTypes.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/opening/PackOpeningTypes.ts)、[PackOpeningRequest.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/opening/PackOpeningRequest.ts)、[PackOpeningSession.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/opening/PackOpeningSession.ts)、[OpeningInputLease.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/opening/OpeningInputLease.ts)
- **调用约束与文档**：详见 [COMPONENT_QUICK_START.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/COMPONENT_QUICK_START.md) 与 [COMPONENT_API.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/COMPONENT_API.md)。

---

## 3. 外部数据、自定义目录、顺序、重复卡与 God Pack 纯表现语义

- **确定性 5 卡输入**：`validateAndBuildPackOpeningData` 严格校验 `packId` 非空、`cards.length === 5`、`cardId` 通过 `CardDefinitionProvider` 可查且配置完整、theme 属于 6 主题编码或 legacy 别名（`prism-blue` / `solar-gold`）。
- **顺序与重复卡**：输入按 `inputIndex`（0..4）原样保留，映射扇形槽位 `slot = 4 - inputIndex`；重复的 `{ cardId: 'mochi' }` 自动分配互异的 `instanceId`（例如实测 `prism_sess_2_0_mochi_none` 与 `prism_sess_2_1_mochi_none`），在独立翻面及点击放大检视时互不冲突。
- **自定义目录与隔离缓存**：支持宿主传入自定义 `CardDefinitionProvider`（如 `host-custom-001` Solaris）；当宿主覆盖内置 `cardId: 'mochi'` 的渐变与贴图时，`computeCardFrontConfigHash` 完整纳入渐变及图层哈希，实测同批混排不串图。
- **God Pack 纯表现**：`isGodPack: true` 与 `playAwakening: true` 只驱动卡包/粒子/横幅全闪觉醒，当 5 张卡包含非全闪稀有度时（`god-mixed` 实测 `[mochi, sprout, blaze, saturn, astral]`），`brandCopyMode: 'host'` 使用中性横幅且绝不篡改宿主传入卡组；`PackThemeData.HOST_PACK_BRAND` 输出中性品牌文案。

---

## 4. Demo 业务分离与静态依赖审计

- **Core 纯净扫描**：对 `assets/scripts/core/**/*.ts` 非注释代码扫描 `\bwindow\.|\bdocument\.|\blocalStorage\b|from ['"]cc['"]|demo/` -> **`CORE_CLEAN: 0 matches`**。
- **生产适配层解耦扫描**：对 `PrismPackOpeningComponent.ts`、`OpeningAssetProvider.ts`、`OpeningInputAdapter.ts`、`OpeningLayerUtils.ts`、`ProceduralAudioManager.ts` 与 `core/opening/*.ts` 扫描 `TestDeckId|FIXED_TEST_DECKS|DemoLuckStrategy|__PRISM_OPENING_DEBUG__|sys\.localStorage|demo/` -> **`PROD_DECOUPLED: 0 matches`**。
- **受保护文件差异检查**：`git diff -- settings/v2/packages/builder.json assets/scenes/PackOpening.scene` -> **`PROTECTED_UNCHANGED: empty diff`**。

---

## 5. 状态机、事件时序、重入、取消与错误处理

1. **状态机**（`PackOpeningSession`）：支持 `uninitialized -> initializing -> ready -> preparing -> playing -> completed -> disposed` 与 `error`；`close()`、`cancel()`、完成态与销毁路径全部归一化收敛回 `ready` 或 `disposed`。
2. **事件顺序与一次性**：每张卡先发出 `cardRevealed`，翻转与角色浮出动画落定后发出 `cardRevealSettled`；第 5 张触发 `allCardsRevealed`，第 5 张落定后发出**恰好一次 `completed`**；界面维持开放等待宿主 `close()` 或 `requestNext`。
3. **重入与错误隔离修复**：在浏览器实测 Scenario 9（在 `cardRevealed` 回调内同步调用 `opening.close()` 配合 `reducedMotion`）中捕获并修复了一个深层时序缺陷：`CardSpreadController.startPackOpening()` 原在触发 `onPackOpened()` 之前先行执行了 `item.motion.setSettled()`，导致 Reduced Motion 模式下首卡自动翻面并同步触发 `cardRevealed -> close()` 将 `this.snapshot` 清空，随后触发 `TypeError`。修复后 `startPackOpening()` 先携带 `openingGeneration` 校验顺序分发 `onPackOpened -> onOrbitStarted -> onCardLanded`，最后再执行 `setSettled()`，实测归零控制台报错。

---

## 6. Prefab、宿主场景、Camera/Layer 与输入恢复

- **`OpeningHostDemo.scene`**：UUID `b38aa465-a0b7-4953-9444-a650f36400b9`，挂载宿主控制器 [OpeningHostDemoController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/demo/OpeningHostDemoController.ts)（UUID：`f56745cd-37c8-45f6-a547-478a2bc7916f`），场景内包含持续自转的 3D 方块（验证主相机独立运转）、宿主状态/计数器 UI、9 个测试按钮以及可自定义外部退出条容器测试。
- **Layer / Camera 隔离**：组件在默认 `EDITOR (1<<22)`、`GIZMOS (1<<21)`、`SCENE_GIZMO (1<<24)` 与相机基础优先级 `1073742000` 上运行，跳过同组件多实例内部相机冲突检查的同时对宿主相机冲突报 `LAYER_CONFLICT`。实测宿主 `MainCamera`（`priority: 0, visibility: 1822425087, clearFlags: 7, position: [0,0,3.5], fov: 45`）与 `UICamera` 在开包前后完全不变。
- **输入租约与 `ModalInputBlocker`**：未调用 `play()` 时组件输入未绑定（`inputBound: false`）、覆盖层隐藏（`overlayActive: false`），宿主按键 `KeyH` 与按钮点击均生效；`play()` 后通过 `OpeningInputLeaseManager` 获取独占租约并修改 `touchAction`/`tabIndex`，全屏 `BlockInputEvents` 拦截底层按钮，宿主输入停用；支持通过 `showDefaultHud: false` + `getHostHudContainer()` + `registerHostHudTarget()` 在屏蔽底层按钮的同时允许点击宿主“宿主翻开 / 宿主退出开包”而不穿透；`close()` / `cancel()` / `onDisable()` 后原样归还租约与样式。

---

## 7. 资源所有权、共享缓存、音频隔离与代际修复

- **`ResourcesOpeningAssetProvider`**：按需求哈希收集 5 张卡贴图去重加载，借用资产统一 `addRef()`，组件 `dispose()` 时对称 `decRef(true)`，绝不调用 `resources.releaseAll()`。
- **`CompositeOpeningAssetProvider`**：支持宿主自有纹理透传（外部资源不被组件销毁）与 `customLoader`。若 `customLoader` 返回 `null`/`undefined` 则回退至内置 `ResourcesOpeningAssetProvider`，若主动 Reject/Throw 则直接上抛 `ASSET_LOAD_FAILED` 而不静默兜底。
- **`ProceduralAudioManager` & `AudioEventRouter`**：所有 SFX 入口前置代际校验（`bindGeneration` / `isStaleGeneration`），取消或关闭时立即 `stopAllSessionAudio()` + `stopActiveVoices()`；Host Demo 下 `localStorageLength` 在静音切换与完整 10+5 轮 Soak 后始终保持 `0`。

---

## 8. 单元测试、双端 CLI 构建与浏览器回归结果

### 8.1 纯 TS 核心单元测试（全量 28 套）
- 执行命令：`$files = Get-ChildItem tests\core\*.test.mjs | Sort-Object Name; node --test ($files.FullName)`
- 结果：**`tests 28 / pass 28 / fail 0 / skipped 0`（耗时 3118.93 ms）**（包含 S3.1 原 25 套全量回归 + 新增 `opening-request.test.mjs`、`opening-session.test.mjs`、`opening-input-audio-assets.test.mjs` 3 套）。

### 8.2 Cocos Creator 3.8.8 CLI 构建（6 目标全部 `EXIT=36`）

| 目标场景 & 平台 | `startScene` UUID | `outputName` | 退出码 | 构建日志 |
| --- | --- | --- | --- | --- |
| `OpeningHostDemo` Web Desktop | `b38aa465-a0b7-4953-9444-a650f36400b9` | `web-desktop-host` | **36** | `local/build-logs/build-host-desktop-s41.{out,err}.log` |
| `OpeningHostDemo` Web Mobile | `b38aa465-a0b7-4953-9444-a650f36400b9` | `web-mobile-host` | **36** | `local/build-logs/build-host-mobile-s41.{out,err}.log` |
| `PackOpening` Web Desktop | `46ed6463-80a7-4cec-848f-66dad6c5d0a8` | `web-desktop` | **36** | `local/build-logs/build-opening-desktop-s41.{out,err}.log` |
| `PackOpening` Web Mobile | `46ed6463-80a7-4cec-848f-66dad6c5d0a8` | `web-mobile` | **36** | `local/build-logs/build-opening-mobile-s41.{out,err}.log` |
| `CardPrototype` Web Desktop | `cb5d2d95-8d61-4467-886a-ecacb856a19f` | `web-desktop-card` | **36** | `local/build-logs/build-card-desktop-s41.{out,err}.log` |
| `CardPrototype` Web Mobile | `cb5d2d95-8d61-4467-886a-ecacb856a19f` | `web-mobile-card` | **36** | `local/build-logs/build-card-mobile-s41.{out,err}.log` |

> 各 `.err.log` 仅含 Creator 通用 `EPERM temp/logs/project.log` / `mainBundleCompressionType` 常规告警，零脚本语法或缺类错误。

### 8.3 无头 Chrome 端到端验证（`node local/verify-s41.mjs` -> `VERIFY_S41_OK`）
- **Host Desktop（1320×1120 窗口含完整 1280×960 `#GameDiv`，以及 `1280×960` 复测）**：
  - 全 18 项 COMP-11 场景通过：空闲期宿主自转/按钮/`KeyH`、真实鼠标拖拽撕包、5 卡按序入扇 (`slot = 4 - i`)、真实点击翻开/放大/退出放大、同卡重复实例 (`prism_sess_2_0_mochi_none` vs `prism_sess_2_1_mochi_none`) 独立缩放、God Pack 不篡改宿主卡组、自定义 `host-custom-001` 与同 ID `mochi` 覆盖防串图、非法请求 (`INVALID_REQUEST`)、资源失败与重试 (`ASSET_LOAD_FAILED` -> `playPreset("mixed")` 成功)、中途 `cancel()`、`cardRevealed` 回调内重入 `close()`、隐藏默认 HUD 下真实点击 `HostExtExitBtn` 退出且不穿透宿主、双实例 `CANVAS_OCCUPIED` 抢占/释放切换、`onDisable()` 自动取消、暂停时宿主 3D 方块持续转动与 `window.blur` 捕获清理、零 `localStorage` 写入。
  - **错误统计**：`consoleErrors: 0`、`pageExceptions: 0`、`businessHttpFailures: 0`、`faviconFailures: 0`。
- **Host Mobile（`390×844` DPR2 竖屏 -> `844×390` 横屏 -> `320×568` 小屏）**：
  - 真实触摸撕裂、`revealAll()` 与屏幕旋转布局适配通过。
  - **错误统计**：`consoleErrors: 0`、`pageExceptions: 0`、`businessHttpFailures: 0`、`faviconFailures: 1`（`web-mobile` 默认无 `favicon.ico` 导致的非业务 404）。
- **`PackOpening.scene` & `CardPrototype.scene` 回归**：
  - `PackOpening.scene` 全 5 组固定牌组（`catalog-a` / `catalog-b` / `mixed` / `foil-variant` / `all-high-rarity`）+ Luck 开关全部回归通过，全部稳定运行于 **60 FPS**（`p50 = 16.7 ms`、`p95 = 16.8–16.9 ms`、`max = 19.1–21.5 ms`、`DrawCalls = 45–53`、`cpuUpdateMs = 0.3–0.6 ms`），`droppedVoiceCount = 0`，`postHeapMb = 46.69 MiB`。
  - `CardPrototype.scene` 渲染 `astral / prism`（`meshCount = 5`），0 报错。

---

## 9. 多轮播放 / 销毁性能、资源统计与已知限制

- **Soak A（10 轮同实例连续开包 `mixed/duplicates/god-mixed/custom-card/custom-mochi-override` 循环）**：
  - 第 1 轮后缓存纹理总数恒定在 **`79`**（第 1～10 轮 `missCount` 始终 `79`、`hitCount` 从 `296` 线性升至 `521`），`evictionCount = 0`、`deferredDisposalCount = 0`，代际 `openingGeneration` 递增 `13 -> 22`，音频 `droppedVoiceCount = 0`；JS Heap 在 GC 回收区间波动在 `45.79 ~ 94.74 MiB`（启动 `34.68 MiB`、Soak 后 `80.39 MiB`）。
- **Soak B（5 轮组件销毁再实例化 `reinstantiateOpening()` -> `play` -> `cancel`）**：
  - 单轮重建+取消耗时 `449.2 ~ 453.7 ms`，JS Heap 稳定在 `51.97 ~ 54.24 MiB`，每轮收尾 `ownedPointerCaptures: 0`、`state: 'ready'`。
- **已知限制**：
  1. 本轮所有浏览器实测运行于本机无头 Chrome，物理 iOS/Android 真机性能与 Web Audio 解锁体验留待 S5 验证。
  2. `OpeningHostDemo` 在桌面预览时受 Cocos 默认 `web-desktop` 模板固定 `1280×960` 容器高度影响，过矮桌面窗口会产生页内滚动条。
  3. 依据阶段禁止范围，多实例同屏并行、局部视口嵌入与独立工程跨仓库迁移（S4.3）尚未实施。

---

## 10. 阶段验收矩阵（`COMP-A01 ～ COMP-A22`）

| 编号 | 验收项目 | 状态 | 实际证据 |
| --- | --- | --- | --- |
| COMP-A01 | S3.1 基线审计、依赖图与路线调整完整 | **PASS** | `docs/porting/ROADMAP.md`、`RULE-PARITY-SPEC.md` 已更新；基线审计与目录职责落盘 |
| COMP-A02 | 生产 Runtime 不依赖 TestDeckId/固定牌组/Luck 换牌策略 | **PASS** | `PROD_DECOUPLED: 0 matches`（`core/opening` 与生产组件均无 `demo/`/`FIXED_TEST_DECKS`/`Luck` 依赖） |
| COMP-A03 | 五卡外部数据注入、校验、顺序、重复实例及快照正确 | **PASS** | `opening-request.test.mjs` 与 Chrome `realTearAndFlow`、`duplicateCards` 通过（`slot = 4 - inputIndex`、互异 `instanceId`） |
| COMP-A04 | 宿主自定义 CardDefinition provider 真实可用 | **PASS** | `host-custom-001` 与同 ID `mochi` 覆盖实机渲染无串图（`host-custom-card.png`） |
| COMP-A05 | God Pack、摇包、觉醒只影响表现，不改变输入奖励 | **PASS** | `god-mixed` 实机保留 `[mochi, sprout, blaze, saturn, astral]`（`host-god-mixed.png`） |
| COMP-A06 | initialize/play/ready/close/cancel/dispose 接口可用 | **PASS** | `opening-session.test.mjs` 与 Host Demo 全生命周期通过 |
| COMP-A07 | 揭晓及落定事件、completed 与终止 Promise 一次性正确 | **PASS** | 实测 `revealedCount=5, settledCount=5, completedCount=1`；完成后保持停留在放大检视界面 |
| COMP-A08 | 过期代际、回调重入及回调错误隔离正确 | **PASS** | `opening-session.test.mjs` + Chrome Scenario 9（修复并实测通过 `cardRevealed` 内重入 `close()` 零 Console Error） |
| COMP-A09 | Prefab 真正可在同工程宿主场景实例化且不切场景 | **PASS** | `OpeningHostDemo.scene` 动态实例化 `PrismPackOpening.prefab` 运行开包并销毁重建 5 轮通过 |
| COMP-A10 | 自有相机/Layer/节点及宿主隔离正确 | **PASS** | 宿主 `MainCamera` / `UICamera` 属性快照前后完全一致；`LAYER_CONFLICT` 校验已单测覆盖 |
| COMP-A11 | Input 租约、命中、UI 门禁及宿主输入恢复正确 | **PASS** | 空闲宿主按键/点击正常 -> 开包时屏蔽宿主输入 -> 退出后恢复，`ownedPointerCaptures: 0` |
| COMP-A12 | 并发播放拒绝、disable/enable、销毁与重播正确 | **PASS** | 双实例第二家返回 `CANVAS_OCCUPIED`，首家关闭后次家成功；`onDisable()` 自动取消回 `ready` |
| COMP-A13 | 默认 HUD、requestNext、隐藏 HUD 及 Demo Debug 隔离 | **PASS** | `showDefaultHud: false` 配合 `getHostHudContainer()` 外部按钮无穿透退出（`host-no-hud-external-btn.png`） |
| COMP-A14 | 资源按需准备、注入、加载失败与重试正确 | **PASS** | `collectRequiredCardTexturePaths` 仅加载所需卡图；`ASSET_LOAD_FAILED` 后重试成功 |
| COMP-A15 | 纹理租约与外部资源所有权、异步取消正确 | **PASS** | `ResourcesOpeningAssetProvider` 对称 `addRef`/`decRef`；`CompositeOpeningAssetProvider` 不销毁宿主纹理 |
| COMP-A16 | 音效时序、代际、无存储及生命周期正确 | **PASS** | `audio-event-routing.test.mjs` + Chrome `droppedVoiceCount=0` + `localStorageLength=0` |
| COMP-A17 | 旧 Demo 五牌组、Luck 与 S2/S3.1 表现无回归 | **PASS** | `PackOpening.scene` 全 5 组 60 FPS、`CardPrototype.scene` 0 报错、`builder.json`/`PackOpening.scene` 零改动 |
| COMP-A18 | 现有 25 套及新增核心测试全量通过 | **PASS** | 全 28 套核心单测 `28/28` PASS |
| COMP-A19 | 双端实际构建、宿主场景真实浏览器测试通过 | **PASS** | Creator 3.8.8 CLI 6 次构建全部 `EXIT=36`；无头 Chrome 桌面 + 移动（含横竖屏 resize）`VERIFY_S41_OK` |
| COMP-A20 | 多轮播放/销毁、资源/性能统计及宿主快照完整 | **PASS** | Soak A（10 轮恒定 79 缓存纹理）与 Soak B（5 轮重建）及 `verify-s41-telemetry.json` 完整落盘 |
| COMP-A21 | API/Quick Start/依赖清单、路线图、许可及 Git 检查 | **PASS** | `COMPONENT_QUICK_START.md`、`COMPONENT_API.md`（含 UUID 清单）、`TOTAL_METAS=111 DUP_UUIDS=0 MISSING_METAS=0` |
| COMP-A22 | 用户人工视觉、听感、宿主交互与组件接入验收 | **WAITING_USER** | 见下方用户人工验收清单，等待用户手测并审查报告/源码 |

---

## 11. 交付文件清单、资源许可与验收提醒

- **新增文件**：
  - `assets/prefabs/PrismPackOpening.prefab`（+ `.meta`）
  - `assets/scenes/OpeningHostDemo.scene`（+ `.meta`）
  - `assets/scripts/core/opening/{PackOpeningTypes,PackOpeningRequest,PackOpeningSession,OpeningInputLease}.ts`（+ `.meta`）
  - `assets/scripts/cocos/opening/{PrismPackOpeningComponent,OpeningAssetProvider,OpeningInputAdapter,OpeningLayerUtils}.ts`（+ `.meta`）
  - `assets/scripts/demo/{DemoFixedDecks,DemoLuckStrategy,OpeningHostDemoController}.ts`（+ `.meta`）
  - `tests/core/{opening-request,opening-session,opening-input-audio-assets}.test.mjs`
  - `docs/{COMPONENT_QUICK_START,COMPONENT_API}.md`、`docs/reports/PRISM-S4.1-report.md`
  - 本地未跟踪验证脚本/截图/日志（已忽略，不入仓）：`local/verify-s41.mjs`、`local/build-logs/*-s41.*`、`local/reference/s4.1/*`
- **主要变更文件**：
  - Core：`AudioEventTypes.ts`、`CardCatalog.ts`、`CardSpreadController.ts`、`PackFeedbackController.ts`、`PullBannerController.ts`、`PackThemeData.ts`
  - Cocos：`ProceduralAudioManager.ts`、`CardPrintBuilder.ts`、`CardView.ts`、`OpeningParticleView.ts`、`RibbonJetView.ts`、`StageFeedbackView.ts`、`CardSpreadView.ts`、`PullBannerView.ts`、`PackPrintBuilder.ts`、`PackView.ts`、`TearStripView.ts`、`PackOpeningController.ts`
  - Tests & Docs：`tests/core/{audio-event-routing,card-catalog,card-spread,card-spread-interaction,pack-feedback}.test.mjs`、`docs/porting/{ROADMAP,RULE-PARITY-SPEC}.md`
- **资源许可**：所有纳入仓库的着色器、内置角色纹理与卡包吉祥物纹理（`assets/resources/textures/`）遵循 MIT 协议（`assets/resources/textures/LICENSE-MIT-SimpleMkt.txt`）；原参考工程未修改且未引入专有品牌素材。

### 待用户人工验收项（对应 `COMP-A22`）
- [ ] 打开 `OpeningHostDemo.scene` 实机体验：空闲宿主自转与按键正常、传入 5 张测试卡与重复卡独立放大、God Pack 纯表现、自定义卡不串图、隐藏默认 HUD 后外部退出不穿透、取消/关闭后宿主恢复及手机竖屏/横屏适配。
- [ ] 打开 `PackOpening.scene` 确认 5 组演示牌组、欧皇武装与音效无回归。
- [ ] 审阅 `docs/COMPONENT_QUICK_START.md` 与 `docs/COMPONENT_API.md`，确认是否按预计继续下一阶段（S4.2 / S4.3 / S5）。
