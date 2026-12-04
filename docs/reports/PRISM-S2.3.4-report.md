# PRISM-S2.3.4 · 五张卡牌飞出、排列及完整拆封流程衔接报告

日期：2026-12-04（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`2fd2e2dcb0c792a38e33579b060b017340829e6e`

---

## 1. 原版流程规则与基准采集（`SPREAD-01`）

从只读原工程通过本地 HTTP + 无头 Chromium 采集参考基准至 Git 忽略目录 `local/reference/s2.3.4/`（`orig-s234-reference.json`、`orig-s234-*.png`，输出 `CAPTURE_ORIG_S234_OK {"wideCount":5,"mobileCount":5,"reducedCount":0}`）：
- **撕裂→出包过渡**（`src/main.js:1243-1340, 1715-1793, 2212-2247`）：卡包完成拆封瞬间记录当前卡包姿态快照并进入 `open`；5 张卡以 `slot = 4 - idx` 反序入栈、`sinceOpen > idx * 0.022` 错峰弹射，初速 `-(1260 + rng()*190) * packHeightCss / 420`。
- **实时袋口高度判定**（`src/main.js:2217-2223`）：实时计算袋口下沉高度 `mouthY = packPoseY + packFallY + packHeight * (maxTearY / 100 - 0.5)`，当 5 张已弹出卡均满足 `pose.y + cardH * 0.36 < mouthY` 时同步触发螺旋入轨。
- **螺旋入轨与扇形排布**（`src/main.js:1069-1073, 1136-1179, 1355-1409`）：`ORBIT_DURATION_SEC = 1.22` 平滑螺旋汇入目标槽位；`vh > vw * 1.15` 时自动切换至移动端 2-1-2 竖屏布局（中心卡 `slot = 2` 提升至 `z = 40`），横向空间不足时启用重叠紧排扇形（`isTight`）。
- **Spread 门控、揭晓、一键翻开与放大退避**（`src/main.js:1265-1452, 1803-1938`）：Normal 模式 `orbitStartedAt + 1.22 + 0.22s` 进入 `spread`（Reduced Motion 为 `+0.1s`）；仅 Common None 按 `110 + slot * 85 ms` 自动翻开；`triggerFlipAll` 按 `RARITY_META.rank` 升序以 `145ms` 节拍批量翻牌；点击已揭晓卡唯一放大检视，其余卡退出/退避至 `retreat-for-zoom`。

---

## 2. 阶段架构与模块职责

- **纯 TS 核心层（零 `cc` / `DOM` / `window` 依赖）**：
  - [CardFanLayout.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardFanLayout.ts)：响应式桌面宽扇、紧排重叠扇与移动端 `vh > vw * 1.15` 2-1-2 槽位计算（`PORTRAIT_ASPECT_THRESHOLD = 1.15`）。
  - [CardOrbitMotion.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardOrbitMotion.ts)：`1.22s` 螺旋轨道插值、`smoothStep`、`createOrbitInitState`、`stepOrbitPose` 与 `SPREAD_READY_DELAY_AFTER_ORBIT_SEC = 0.22` / `SPREAD_READY_REDUCED_DELAY_SEC = 0.1`。
  - [CardSpreadController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardSpreadController.ts)：3 组固定测试牌组（`mixed`、`foil-variant`、`all-high-rarity`）、一次性 `startPackOpening` 快照、错峰弹出与 `inside` 隐藏、袋口实时判定、轨道交接、`spreadReady` 门控、`triggerFlipAll` 队列、唯一放大与退避、`depthRank`/`zIndex`、`updateViewportLayout`、`resetForNewPack`（生成代数隔离）与 9 项生命周期事件。
  - [CardSpreadInteractionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardSpreadInteractionController.ts)：单主指针锁定与多指隔离、`CARD_DRAG_THRESHOLD_CSS_PX = 6` 防误触、`spread` 专属滑动翻牌与松手不触发放大、`pickHoveredSpreadCard`（`stageOriginClientX/Y` 对齐）及键盘 `[0, 4]` 限幅导航/激活/`Escape` 退出。
  - [CardMotionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardMotionController.ts)：新增 `externalDisplayMode`（`'normal' | 'retreat-for-zoom'`）、`setSettled`、`updateFanPose`、`step(..., depthZBiasWorld)` 与 `buildUnmanagedFrame`。
- **Cocos 表现层与场景**：
  - [CardSpreadView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/CardSpreadView.ts)：预热并复用 5 张隐藏 `CardView` 池、支持 `applyDeck`（带 `deckLoadToken` 防异步竞态）、`applyItems`、按 `zIndex` 降序与射线距离 `t` 优先的严格三维圆角矩形命中 `hitTestStrict3D`（排除卡背光环与角色外凸）及屏幕投影导出。
  - [PackOpeningController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PackOpeningController.ts)：统一主相机 `(0, -0.06, 4.9), fov=45°` 标尺与 CSS/Cocos Y 轴符号转换（`packFallYCss = -seqState.packFallOffsetY / pxToWorld`）；在 `TearSequenceController.onTearComplete` 设置 `pendingOpenBurst` 并于 `update()` 紧接步进后同步启动卡牌弹出；单一 Web Pointer + 捕获期 `window.keydown` 路由、正式 HUD（`一键翻开 (N)` / `再开一包`）与可折叠 Debug 面板（3 组牌组切换、God Pack、Finish/Skip/Pause/SlowMo/Reduced Motion）。
  - [PackOpening.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/PackOpening.scene)（UUID `46ed6463-80a7-4cec-848f-66dad6c5d0a8`）：全新独立完整开包流程场景，原 `PackPrototype.scene` 与 `CardPrototype.scene` 保持未改。

---

## 3. S2.3.3 技术债修复与纹理共享优化

1. **`setFiveCardStress` 异步竞态修复**（[CardPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrototypeController.ts#L563-L565)）：先执行 `clearStressCards()`，再递增分配 `const myToken = ++this.stressToken`，避免后续销毁旧卡片时提前使新批次异步回调 token 失效。
2. **共享纹理作用域引用计数**（[CardPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts#L472-L501)、[CardPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrototypeController.ts#L222-L278)）：新增 `acquireSharedScope()` / `releaseSharedScope()`，仅当作用域引用归零时释放共享纹理与缓存印刷图，避免多控制器切换过早销毁公共 GPU 资源。
3. **有界不可变卡面印刷缓存**（[CardPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts#L503-L600)、[CardView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardView.ts#L46-L195)）：为 `CardViewAssets` 新增 `useSharedPrintCache`，`CardSpreadView` 下 5 张卡与重复卡牌（`foil-variant` 中 3×Mochi）及 Play-Again 复用 `CardPrintBuilder` 缓存的 Base/Plaque/Side/CharBody/CharJoy 纹理（每卡独立拥有 Material，实例销毁不误删共享纹理；实测 settled spread `totalOwnedTextures = 0`、`uniqueCachedPrintTextures = 25`）。

---

## 4. 三维遮挡、坐标系与 Z-Fighting 方案

- 3D 实体卡厚度 `0.0286`、`CardView` 角色层沿 `+Z` 浮出；在 `inside` 阶段保持 `visible = false`，`ejected` 弹出期间通过 `depthZBiasWorld = -0.078 - idx * 0.034` 将 5 张卡有序排在透明/不透明撕裂袋身与飞离封条后方，袋身自然遮挡未出袋下半部分并杜绝片面穿透；进入 `orbit` 前 `u ∈ [0, 0.45]` 平滑过渡至扇形层级 `(depthRank - 3) * 0.004 + (elevated ? 0.014 : 0) + (isZoomed ? 0.05 : 0)`。

---

## 5. 核心单测与构建、真机/无头浏览器验证

### 5.1 核心单元测试（Node 12/12 全通过）
- 新增 4 套测试：[card-fan-layout.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-fan-layout.test.mjs)、[card-orbit.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-orbit.test.mjs)、[card-spread.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-spread.test.mjs)、[card-spread-interaction.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-spread-interaction.test.mjs)。
- 叠加既有 8 套（`card-geometry`、`card-holo`、`card-interaction`、`card-motion`、`pack-core`、`tear-curl`、`tear-geometry`、`tear-interaction`）共计 **12 套核心单测全部通过**（`TOTAL=12 FAILED=0`）。

### 5.2 Creator 3.8.8 CLI 双平台构建
- `web-desktop`（`startScene=46ed6463-80a7-4cec-848f-66dad6c5d0a8`）：**`DESKTOP_EXIT=36`**。
- `web-mobile`（`startScene=46ed6463-80a7-4cec-848f-66dad6c5d0a8`）：**`MOBILE_EXIT=36`**。

### 5.3 无头 Chrome WebGL（SwiftShader）实机流程与性能数据
通过 `http://127.0.0.1:8766` 执行 CDP 脚本，输出 `VERIFY_S234_OK {"metricsPath":"F:\\proj\\PRISM-HOLO-Cocos\\local\\reference\\s2.3.4\\verify-s234-metrics.json","scenarios":15,"errors":0}`，**`consoleErrors = []`、`pageExceptions = []`**：
- **功能场景实测**：桌面封包悬停 (`drawCalls=11`) → 拖拽+点击拆封 (`burstCpuMs=1.1ms`, `ejectedCount=5`) → 袋口清出同轨螺旋 (`orbit`, `drawCalls=40`) → 桌面宽扇落定 (`drawCalls=30`, Common Mochi 自动揭晓，Astral/Helios/Orbit/Ember 显露对应卡背悬念光环，`unionBounds.width=1250.32px`) → 空白背景点击防误触 → 单击揭晓 Blaze (`charOpacity=1`) → 滑动翻开 Orbit（抬起 `zoomedInstanceId=null`）→ 点击 `一键翻开` 全部揭晓 (`unrevealedCount=0`, `onAllCardsRevealed`) → Zoom+邻卡退避 + `Escape` 退出 → `ArrowRight/Left/Enter/Escape` 键盘导航 → `foil-variant`（3×Mochi 唯一 `instanceId` + 异画待手动）→ `all-high-rarity`（God Pack 5 张全待手动）→ Reduced Motion 直达扇形 → 10 次连续 `再开一包` Soak 循环（全程 `drawCalls=72`、`uniqueCachedPrintTextures=35` 零增长）。
- **跨视口与移动端实测（`web-mobile`）**：`800×600` 窄屏宽扇（`unionBounds=[16.2..775.46]`）、运行态切至 `390×844` DPR 2 保持已揭晓状态并自动重组 2-1-2 竖屏扇形（`unionBounds=[6.92..384.6, 46.55..744.88]`）、移动端触摸滑动撕封→点选揭晓→唯一放大全卡安全区落框（`[17.5..370.28, 116.24..608.11]`，`drawCalls=30`）。
- **无头 SwiftShader 帧耗时统计**（`verify-s234-metrics.json`）：
  - `A_idlePack`：p50 `40.1ms`、p95 `53.4ms`、max `65.6ms`
  - `B_orbit`：p50 `26.8ms`、p95 `40.1ms`、max `53.3ms`、`long50=1/36`
  - `C_settledSpread`：p50 `40.0ms`、p95 `40.1ms`、max `53.3ms`、`long50=1/30`
  - `D_zoomed`：p50 `53.3ms`、p95 `53.5ms`
  - `E_mobile390Spread`：p50 `66.7ms`、p95 `144.4ms`（SwiftShader 软件光栅下大视口全息透明着色器填充）
- **实机视觉截屏确认**：已目视核验 `s234-desktop-pack-idle.png`、`s234-desktop-eject.png`、`s234-desktop-orbit.png`、`s234-desktop-fan.png`、`s234-desktop-zoom-retreat.png`、`s234-desktop-reduced.png`、`s234-narrow-800x600-fan.png`、`s234-mobile-390x844-fan.png`、`s234-mobile-390x844-zoom.png`（存于本地忽略目录 `local/reference/s2.3.4/`）。

---

## 6. 验收核查表（`SPREAD-A01 ～ SPREAD-A25`）

| 编号 | 验收项 | 状态 | 证据 / 说明 |
|---|---|---|---|
| `SPREAD-A01` | 原项目 S2.3.4 参考流程与截屏采集 | **PASS** | `CAPTURE_ORIG_S234_OK`（`local/reference/s2.3.4/orig-s234-reference.json`） |
| `SPREAD-A02` | 核心模块零 `cc` / `DOM` / `window` 依赖 | **PASS** | `CardFanLayout`、`CardOrbitMotion`、`CardSpreadController`、`CardSpreadInteractionController` 纯 TS |
| `SPREAD-A03` | 固定 3 组测试牌组与唯一 `instanceId` | **PASS** | `mixed`、`foil-variant`（3×Mochi 唯一 ID）、`all-high-rarity` 单测+实测通过 |
| `SPREAD-A04` | 统一相机与 CSS/Cocos 坐标系对齐 | **PASS** | `(0, -0.06, 4.9)` `fov=45°` 实时投影反算与 Y 轴反转验证通过 |
| `SPREAD-A05` | 撕裂→出包一次性快照及次序时序对接 | **PASS** | `pendingOpenBurst` 于 `tearSequence.step` 后触发，防重入单测+实机通过 |
| `SPREAD-A06` | `idx * 22ms` 错峰弹出与 `inside` 防穿模隐藏 | **PASS** | `card-spread.test.mjs` + `s234-desktop-eject.png` |
| `SPREAD-A07` | 袋口 `mouthY` 实时清出判定与防 Z-fighting | **PASS** | `depthZBiasWorld = -0.078 - idx * 0.034` 实机出袋无穿透 |
| `SPREAD-A08` | `1.22s` 螺旋入轨与 `ORBIT+0.22s` Spread 门控 | **PASS** | `card-orbit.test.mjs` + `s234-desktop-orbit.png` |
| `SPREAD-A09` | 桌面宽扇 / 窄屏紧排（`isTight`）/ 移动端 2-1-2 布局 | **PASS** | `card-fan-layout.test.mjs` + `1280×960` / `800×600` / `390×844` 实屏通过 |
| `SPREAD-A10` | 运行态动态 Resize 保持已揭晓状态 | **PASS** | `800×600` → `390×844` 实测已揭晓状态保持与重排通过 |
| `SPREAD-A11` | 仅 Common None 按 `110 + slot * 85 ms` 自动翻牌 | **PASS** | `mixed` 与 `foil-variant` 实测确认 |
| `SPREAD-A12` | 悬停排他高光倾斜、卡背光环与 Joy 表情 | **PASS** | `s234-desktop-fan.png`、`s234-desktop-zoom-retreat.png` |
| `SPREAD-A13` | 严格 3D `zIndex` 命中（点击揭晓 vs 6px 拖拽拦截） | **PASS** | `Blaze` 点击揭晓 + 背景防误触实测通过 |
| `SPREAD-A14` | `spread` 态滑动翻牌且松手绝不触发放大 | **PASS** | `Orbit` 滑动翻开且 `zoomedInstanceId === null` |
| `SPREAD-A15` | `一键翻开 (N)` 稀有度升序 `145ms` 节拍及 UI 显隐 | **PASS** | `card-spread.test.mjs` + `07_flip_all` 实测通过 |
| `SPREAD-A16` | 唯一放大检视与邻卡 `'retreat-for-zoom'` 退避 | **PASS** | `s234-desktop-zoom-retreat.png`、`s234-mobile-390x844-zoom.png` |
| `SPREAD-A17` | 外界点击、`Escape` 与切换点卡退出放大 | **PASS** | `card-spread-interaction.test.mjs` + `08_zoom_and_escape` 实测通过 |
| `SPREAD-A18` | 多指并发隔离、UI 优先拦截与捕获期键盘导航 | **PASS** | `card-spread-interaction.test.mjs` + `09_keyboard_nav` 实测通过 |
| `SPREAD-A19` | Reduced Motion 直达扇形（`+0.1s` 门控）与调试控制 | **PASS** | `12_reduced_motion`、`s234-desktop-reduced.png` |
| `SPREAD-A20` | `再开一包` 状态清零、队列隔离与 10 次 Soak 无泄漏 | **PASS** | `soak10` 10 轮 `drawCalls=72`、`uniqueCachedPrintTextures=35` |
| `SPREAD-A21` | `CardPrototypeController.setFiveCardStress` 竞态修复 | **PASS** | 已先 `clearStressCards()` 后分配 `myToken` 并随双端构建编译 |
| `SPREAD-A22` | 共享纹理作用域引用计数与有界印刷纹理缓存 | **PASS** | `acquireSharedScope/releaseSharedScope` + 48 上限缓存，0 per-card owned tex |
| `SPREAD-A23` | 全部 12 套核心单元测试通过 | **PASS** | `TOTAL=12 FAILED=0` |
| `SPREAD-A24` | 双 Web 平台 CLI 构建 + 无头 WebGL 零报错全量跑通 | **PASS** | `DESKTOP_EXIT=36`、`MOBILE_EXIT=36`、`VERIFY_S234_OK`（`errors:0`） |
| `SPREAD-A25` | 停止于 S2.3.4 等待用户与外部体验终审（未进 S2.4/S3） | **WAITING_USER** | 停止于本阶段并提交，等待人类/ChatGPT 审阅 |

---

## 7. 未纳入本阶段范围项与后续契约

- 真实 12 张随机抽卡池、保底逻辑、收藏/图鉴、NEW 徽章、High-Rarity 横幅、Ribbon 彩带、火花/纸屑、冲击波、Bloom 及音效均严格留待 **S2.4 / S3**，经由 `CardSpreadController.setEvents()` 对接（`onPackOpened`、`onCardEjected`、`onOrbitStarted`、`onCardLanded`、`onSpreadReady`、`onCardRevealed`、`onRevealAnimationSettled`、`onAllCardsRevealed`、`onPackReset`）。

---

## 8. 主要变更文件与基线声明

- **新增**：
  - [CardFanLayout.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardFanLayout.ts)（含 `.meta`）
  - [CardOrbitMotion.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardOrbitMotion.ts)（含 `.meta`）
  - [CardSpreadController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardSpreadController.ts)（含 `.meta`）
  - [CardSpreadInteractionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardSpreadInteractionController.ts)（含 `.meta`）
  - [CardSpreadView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/CardSpreadView.ts)（含 `.meta`）
  - [PackOpeningController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PackOpeningController.ts)（含 `.meta`）
  - [PackOpening.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/PackOpening.scene)（含 `.meta`）
  - [card-fan-layout.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-fan-layout.test.mjs)
  - [card-orbit.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-orbit.test.mjs)
  - [card-spread.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-spread.test.mjs)
  - [card-spread-interaction.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-spread-interaction.test.mjs)
  - [PRISM-S2.3.4-report.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.3.4-report.md)
- **修改**：
  - [CardMotionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardMotionController.ts)
  - [CardPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts)
  - [CardView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardView.ts)
  - [CardPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrototypeController.ts)
  - [ROADMAP.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md)
- **基线保持未动**：
  - `F:\proj\prism-holo-pack`（只读，`git diff --exit-code` = `0`）
  - [PackPrototype.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/PackPrototype.scene)、[CardPrototype.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/CardPrototype.scene) 与 [builder.json](file:///F:/proj/PRISM-HOLO-Cocos/settings/v2/packages/builder.json) 均未修改。
