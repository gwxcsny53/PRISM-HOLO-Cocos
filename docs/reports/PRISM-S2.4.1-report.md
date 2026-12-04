# PRISM-S2.4.1 · 彩虹 Ribbon 与流光喷射报告

日期：2026-12-04（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，源码基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`491fa55d7fb32cd56f8d319e0812732da8c9ff70`

---

## 1. 原版参考基准采集（`JET-01`）

从只读原工程通过本地 HTTP (`127.0.0.1:8767`) + 无头 Chromium 采集 `local/reference/s2.4.1/orig-s241-reference.json` 及对照截图（`CAPTURE_ORIG_S241_OK {"outPath":"F:\\proj\\PRISM-HOLO-Cocos\\local\\reference\\s2.4.1\\orig-s241-reference.json","sealedBands":0,"ltr50Bands":0,"wait3sBands":31,"coarseSeams":18,"reducedBurstVis":"hidden"}`）：
- **核心算法来源**（`src/main.js:655-855, 1660-1765, 1960-1985, 2065-2205`）：32 道彩虹条带 (`RAINBOW_PALETTE` 7 色循环 + 随机相位偏移)、33 条共享波浪边界 (`ox = 3 + 94*j/32`, `phase = j*0.35 + rand(-0.1,0.1)`, 三角函数叠加与 `waveCarry` 喷射加速)、`jetGlowSpring`（240Hz、`response=0.5, damping=0`）、每条带的 `growth` 弹簧（`response=0.4, damping=0.3`）、撕裂微冲量 `deltaProgress * 6`、`lightenHex(color, 0.7)` 根亮端色、Fine 径向透明遮罩（`JET_SPAN=1500`）与 `0.92s` 喷射排空。
- **精细模式 / 粗糙指针 / Reduced Motion**：Fine 模式步长 `JET_STEP_FINE = 2.5`、生成 0.4 SVG 宽白色接缝高光、`blur` 外晕及 10 个内部光点；Coarse 模式（`pointer: coarse`）切换 `JET_STEP_COARSE = 3.5`、跳过白缝与外晕、保留 32 道主体彩带与 10 个内部光点；Reduced Motion 下冻结 `animT = 0`（沿用实际 `pointAlongEdge` 静止波形曲线，射程收缩为短虹晕存根 `45 + topRoom * 0.6`）并在爆破瞬间直接隐藏。

---

## 2. 模块架构与新增/变更文件

### 2.1 纯 TypeScript 核心层（零 `cc` / `DOM` / `window` 依赖）
- [RibbonJetController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/RibbonJetController.ts)：负责状态机、240Hz 弹簧步进、`fitBounds` 裁剪区及最大长度计算、方向性激活与 `deltaProgress * 6` 冲量、`RibbonFrozenAnchor` 冻结与 `exp(-dt/0.05)` 指数姿态衰减、4 个 `fadeStops`、10 个内部浮动光点（零逐帧对象分配）、`pointAlongEdge` 与边界量化函数。
- [RibbonJetGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/RibbonJetGeometry.ts)：预分配 `RibbonMeshBuffer`（`positions` / `uvs` / `colors` RGBA 0..1 / `Uint16` `indices`）与 `RibbonJetGeometryBuilder`，单次遍历采样 33 条共享边并用双指针距离并合对左右不等 `iStart` / `len` 的条带进行无裂缝三角化；同步产出柔和外晕裙边（`glowMesh`）、合并白缝（`seamsMesh`）和 10 个光点四边形（`motesMesh`）及分段耗时统计（`curveSampleMs` / `triangulateMs`）。

### 2.2 Cocos 3.8.8 渲染适配层与着色器
- [ribbon-jet.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/ribbon-jet.effect)：基于 Creator 3.8.8 `legacy/input` + `legacy/output`（`CCFragOutput`）编写；`technique 0 (ribbon-bands)` 在着色器内完成 SVG 空间径向距离与 `fadeStops` 四段**线性插值（Linear）**透明衰减及整体 `glowAlpha` 缩放；`technique 1 (ribbon-motes)` 按 QUAD UV 计算径向发光衰减与白心提亮；均启用 `cullMode: none`、`depthTest: true`、`depthWrite: false` 与标准 Alpha 混合（避免高亮度饱和叠加泛白）。
- [DynamicRibbonMesh.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/effects/DynamicRibbonMesh.ts)：参照 Creator 3.8.8 `IDynamicGeometry.colors` 接口封装 4 分量 RGBA 动态网格创建与子网格就地更新，支持超出初始容量时自动扩容重建（上限受 `UINT16_MAX_INDEX + 1 = 65536` 约束）及零帧更新时清理隐藏。
- [RibbonJetView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/effects/RibbonJetView.ts)：在场景根节点下创建独立于 `PackRootAnchor` 的兄弟节点 `RibbonAnchorRoot` 与 4 个动态 `MeshRenderer` 子节点（Glow、Bands、Seams、Motes），按 `frozenAnchor` 同步位置/欧拉角/挤压缩放，支持图层隔离模式（`all` / `band-only` / `seam-only` / `glow-only` / `mote-only`）与性能计时采集。

### 2.3 `PackOpeningController.ts` 接入与关键修复
- [PackOpeningController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PackOpeningController.ts)：
  - 预加载 `effects/ribbon-jet`（资源计数器同步由 `9` 增至 `10 + uniqueCharPaths.length`）并在 `tryInitializeStage()` 创建 `RibbonJetView`。
  - 在 `update()` 中保存首步 `firstTearDelta` 再传入 `ribbonJet.step(...)`（确保跨阈值瞬间不丢失末段冲量与位置）。
  - 联调修复：**`packFalling` 传入改为 `this.tearSequence.getPackFallState() !== null`**，避免空袋坠出视口（`yCss >= viewportHeightCss`，约 `0.42s`）后 `seqState.packFalling` 回落 `false` 导致 `frozenAnchor` 提前解冻，与原版 `src/main.js:2188` `if (!packFall)` 语义严格一致。
  - 在 `onWindowResize` 调用 `ribbonJet.fitBounds(...)`；在 `resetForPlayAgain()` 与 `loadInitialAssets()` 调用重置；在 `onDestroy()` 销毁 `RibbonJetView`。
  - 新增 Debug Dock 第 3 行 Ribbon 控件（开关 / Auto·Fine·Coarse / Bounds / Layer 循环）、`RibbonDebugOverlay`（`Graphics` 绘制 `clipBbox` 线框与 `jetStartY` 准星）及 `window.__PRISM_OPENING_DEBUG__` 扩展。

---

## 3. 坐标系、空间遮挡与视觉对照说明

- **数学一致性与视觉等价说明**：
  - 数值规则（7 色序列、32 带/33 边、240Hz 弹簧参数、Radial Fade `1500`、Fine `JET_STEP_FINE = 2.5` / Coarse `JET_STEP_COARSE = 3.5`、10 Mote 随机重生、Burst `0.92s` 排空及 `exp(-dt/0.05)` 锚点衰减）与原版一致。
  - **已记录边界风险（留至 S5 验证）**：`RibbonJetView` 当前按固定 `maxSamplesPerEdge = 160` 预分配每条边界采样容量；在极端超宽/超高视口比下可能触发单边采样截断保护，将在 S5 极端分辨率专项测试中核验。
  - 视觉实现上由原版 SVG `<feGaussianBlur>` + CSS `mask-image` 等价移植为 Cocos 动态顶点属性渐变 + GPU 片元径向衰减着色器 + 外扩低透明度柔光裙边（Glow Mesh）。
- **深度遮挡关系**：`RibbonAnchorRoot` 位于铝箔袋开口后方（`localZWorld = -6 * pxToWorld`），`depthTest: true` / `depthWrite: false`：未撕开的铝箔正面自然遮挡光流根部；撕裂缺口处显露动态彩带；爆破后飞离封条在前、5 张弹出的卡牌沿各自相机深度顺畅穿过光流区域；未改动现有 `PackPrototype.scene`、`CardPrototype.scene`、`DynamicPackMesh.ts` 与 `builder.json`。

---

## 4. 核心单元测试结果（Node 14/14 全通过）

运行目录：`F:\proj\PRISM-HOLO-Cocos`，执行全部 `tests/core/*.test.mjs`：
- 新增 2 套 Ribbon 单测：[ribbon-jet.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/ribbon-jet.test.mjs)、[ribbon-geometry.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/ribbon-geometry.test.mjs)。
- 连同既有 12 套核心单测（`card-fan-layout`、`card-geometry`、`card-holo`、`card-interaction`、`card-motion`、`card-orbit`、`card-spread`、`card-spread-interaction`、`pack-core`、`tear-curl`、`tear-geometry`、`tear-interaction`）共计 **`TOTAL=14 FAILED=0`**。

---

## 5. 双平台构建与无头 Chromium 实机验证

### 5.1 Cocos Creator 3.8.8 CLI 构建
- `web-desktop`（`startScene=46ed6463-80a7-4cec-848f-66dad6c5d0a8`）：**`DESKTOP_EXIT=36`**。
- `web-mobile`（`startScene=46ed6463-80a7-4cec-848f-66dad6c5d0a8`）：**`MOBILE_EXIT=36`**。
- 所有新增 `.effect` 与 `.ts` 资源均已生成对应 `.meta`（`"imported": true`）。

### 5.2 无头 Chromium（SwiftShader WebGL）实机全流程与性能基准

通过本地 HTTP (`http://127.0.0.1:8766`) 运行 `verify-s241.mjs`（数据保存于本地忽略目录 `local/reference/s2.4.1/verify-s241-metrics.json`），最终输出 **`VERIFY_S241_OK`（`screenshots=13`、`soakCycles=10`、`consoleErrors=0`、`pageExceptions=0`）**：

| 场景 / 指标 | 实测观测结果 |
|---|---|
| Sealed 初始态 (`01_sealed`) | `ribbonActive=false`, `activeBandCount=0`, `vertexCount=0` |
| LTR 渐进撕裂 (`16% / 30% / 50%`) + 松手等待 3s | 带数 `3 -> 9 -> 16 -> 17` 持续增长；`<54%` 松手保持 `idle`，等待 `>3s` 后仍保持 `glowAlpha=1`, `vertexCount=4615` 正常渲染 |
| 续撕 75% / RTL 反向带倾角 | Re-grab `progress=0.871` 激活 `29` 道彩带；RTL `tipX=38.82`, `activeBandCount=20`, `anchorEulerDeg=[5.35, -0.17, -0.9]` |
| Burst 喷射与空袋下沉分离 | `t≈0.09s`: `32` 道全开 (`farDist=254.79, tailDist=27.1`)；`t≈0.66s`: `anchorFrozen=true`, `anchorY=5.46` 冻结而 `packFallOffsetY=-3.683` 下沉、`tailDist=109.43` 上收消散；5 卡螺旋入轨；`t>0.92s` 标记 `drained=true` 并在落定扇形时完全清零 |
| 完整开包后卡牌交互与 3 套固定牌组 | `mixed` 单击 Blaze 揭晓 + `flipAll()` + Astral 放大检视 (`zoomed="mixed_0_astral"`) 通过；`foil-variant` 缩放切换保留部分撕裂状态；`all-high-rarity` 切牌清理干净 |
| Reduced Motion 模式 | 半撕展示静态彩虹短存根 (`activeBandCount=18`)，爆破帧立即隐藏 (`afterBurstActive=false`) |
| Mobile Coarse (`390×844` DPR 2 触摸) | 自动识别 `coarsePointer=true`；触摸滑动激活 `18` 道彩带、`vertexCount=1390`、`drawCalls=36`、`curveSampleMs=0`（Skips seams & glow） |
| `web-desktop` (`1280×960` 画布) | Fine 模式渲染 `25` 道彩带、`vertexCount=6532`、`drawCalls=47` |
| 10 次连续 `再开一包` Soak | 10 轮循环均正常收束至 `ribbonActive=false, vertexCount=0`，`drawCalls` 稳定在 `29~30`、`meshUpdateCount` 自 `1422` 收敛至 `1462`（落定态不再增长） |

#### Ribbon ON vs OFF 实测对比（`75% idle`, `1280×720` Fine 模式, 无头 SwiftShader）
- **Ribbon ON** (`activeBandCount=29`)：`fps=27.2`, `p50=40ms`, `p95=40.1ms`, `max=40.1ms`, `long50=0`, `cpuUpdateMs=1.2ms`（其中 `curveSampleMs=0.1ms`, `triangulateMs=0.4ms`, `uploadMs=0.5ms`, `ribbonTotalCpuMs=1.0ms`）, `drawCalls=50`, `vertexCount=7297`, `indexCount=21291`。
- **Ribbon OFF**（同一状态关闭）：`fps=29.0`, `p50=40ms`, `p95=40.1ms`, `max=40.1ms`, `long50=0`, `cpuUpdateMs=0.2ms`, `drawCalls=46`。
- **增量开销**：CPU 帧更新增加 `1.0ms`，GPU Draw Call 严格固定增加 **+4**（Glow + Bands + Seams + Motes）。

#### 视觉截图目视核查
已逐一查看 `local/reference/s2.4.1/` 下全部截屏并对比原版参考图：`s241-sealed.png`、`s241-ltr-50.png`、`s241-partial-wait3s.png`、`s241-ltr-75.png`、`s241-bounds-debug.png`、`s241-rtl-50-tilted.png`、`s241-burst-150ms.png`、`s241-burst-650ms.png`、`s241-cards-emerge.png`、`s241-spread-done.png`、`s241-reduced-motion-50.png`、`s241-coarse-mobile-50.png`、`s241-desktop-960.png`。未发现 Z-fighting、高光过曝泛白或封口遮挡穿帮；**注：移动端仅在 Chrome 移动仿真（`390×844` DPR 2 触控）验证，尚未在物理真机（iOS Safari / Android Chrome）运行**。

---

## 6. 验收矩阵（`JET-A01 ～ JET-A20`）

| 编号 | 验收项 | 状态 | 证据 / 说明 |
|---|---|---|---|
| `JET-A01` | 原项目参考采集与对照截屏 | **PASS** | `CAPTURE_ORIG_S241_OK` (`orig-s241-reference.json`) |
| `JET-A02` | 核心算法纯 TS 零引擎/DOM 依赖 | **PASS** | `RibbonJetController.ts` / `RibbonJetGeometry.ts` |
| `JET-A03` | 32 彩虹条带 + 33 共享边界无裂缝三角化 | **PASS** | 共享采样缓存 + 面积守卫，`ribbon-geometry.test.mjs` 通过 |
| `JET-A04` | 7 色序列与根亮端饱和线性渐变 | **PASS** | `RAINBOW_PALETTE` + `lightenHex(..., 0.7)` 顶点插值 |
| `JET-A05` | 240Hz 弹簧 + `deltaProgress * 6` 冲量 | **PASS** | `stepSprings(..., 240)` 与首步 delta 保留验证通过 |
| `JET-A06` | LTR / RTL 双向激活与 `partial <54%` 驻留 | **PASS** | `s241-partial-wait3s.png`、`s241-rtl-50-tilted.png` |
| `JET-A07` | 精细模式白缝高光与柔和外晕 | **PASS** | Fine 模式 seams + glow mesh 渲染确认 |
| `JET-A08` | 10 个内部浮动光点循环与不重复渲染溢出 | **PASS** | `RibbonMoteState[10]` + `ribbon-motes` Pass 验证 |
| `JET-A09` | 独立 `RibbonAnchorRoot` 冻结与指数衰减 | **PASS** | `packFalling = getPackFallState() !== null`，`at650ms` 确认冻结 |
| `JET-A10` | `0.92s` 爆破喷射上收与无泄漏归零 | **PASS** | `drained=true` 后自动隐藏，`spread-done` 顶点清零 |
| `JET-A11` | `pointer: coarse` 自动降载与接缝/外晕裁剪 | **PASS** | `step=3.5`、seams=0、glow=0（`s241-coarse-mobile-50.png`） |
| `JET-A12` | `Reduced Motion` 静态存根与爆破即隐 | **PASS** | `s241-reduced-motion-50.png` 与 `afterBurstActive=false` |
| `JET-A13` | 3D 遮挡（铝箔正面、缺口与 5 卡穿行） | **PASS** | `s241-ltr-75.png`、`s241-cards-emerge.png`、`s241-burst-650ms.png` |
| `JET-A14` | 运行态 Resize、Reset 与 3 组牌组兼容性 | **PASS** | `foil-variant` Resize + `all-high-rarity` Mid-Tear Reset |
| `JET-A15` | Debug Dock 控件、Bounds 叠加层与调试钩子 | **PASS** | `s241-bounds-debug.png` + `__PRISM_OPENING_DEBUG__.getState().ribbon` |
| `JET-A16` | 全量核心单元测试通过 | **PASS** | `TOTAL=14 FAILED=0` |
| `JET-A17` | 双 Web 平台构建通过与 `.meta` 完整 | **PASS** | `DESKTOP_EXIT=36`、`MOBILE_EXIT=36` |
| `JET-A18` | 无头浏览器 Desktop + Mobile 实测 0 报错 | **PASS** | `VERIFY_S241_OK` (`consoleErrors=0`, `pageExceptions=0`, 10-Cycle Soak) |
| `JET-A19` | 禁改范围隔离与 ON/OFF 性能记录 | **PASS** | 原仓库/既有场景/`DynamicPackMesh.ts`/`builder.json` 未改；增量 `+1.0ms / +4 DrawCalls` |
| `JET-A20` | 用户真实操作视觉验收 | **WAITING_USER** | 停止于 S2.4.1，等待用户验收反馈 |
