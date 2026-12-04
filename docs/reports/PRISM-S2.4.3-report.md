# PRISM-S2.4.3 · 稀有度特效与舞台反馈报告

日期：2026-12-04（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，源码基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`81a187bb4801afc690300be94004b09bf16e7b93`

---

## 1. 原版参考基准与采集证据（`FEEDBACK-01`）

通过临时静态 HTTP (`127.0.0.1:8768`) + 无头 Chromium (`local/reference/s2.4.3/capture-orig-s243.mjs`) 对只读原工程进行真实交互录制，采集 `orig-s243-reference.json` 与 5 张参考截图（`orig-s243-shake-peek.png`、`orig-s243-luck-awaken.png`、`orig-s243-godpack-burst-banner.png`、`orig-s243-card-impact-banner.png`、`orig-s243-mobile-390x844.png`），直接实证以下源码事实：
- **摇包验包**（`src/main.js:1010-1066`、`src/cards-config.js:30-36`）：6 档提示文案、透明 Common 光晕（`rgba(180, 195, 220, 0.0)`）、`0.32s` 冷却、`tearState.p.to <= 0.05` 门控与顶部 `4` 点封口火花（`lx ∈ [18, 82], ly = 8, lz = 8`）。
- **快速指针移动感应**（`src/main.js:1913-1930, 2021`）：未拆封未拖拽且 `tearState.p.to === 0` 时，单次横向位移 `vx > 34` 累加至 `pointerShakeEnergy > 290` 自动触发 `shakePackPeek()`，同时按 `exp(-dt * 4.5)` 衰减。
- **欧皇武装**（`src/main.js:1578-1621, 1732`）：密封未撕裂点击立即切换 God Pack 皮肤（`GOD PACK · OMNI`）、`ry.configure(0.62, 0.24); ry.x -= 360; y.v -= 260` 觉醒、金绿双环 + `18/30` 火花并调用 `shakePackPeek()`，**不触发舞台震动**；拆封时消费 `luckArmed = false`。
- **舞台震动、径向闪光与出货横幅**（`src/main.js:170-178, 1233-1238, 1740-1742`、`src/styles.css:5-10, 274-331, 398-478`）：`ultra`（震动 `0.26s` / 闪光 `0.44s`）与 `secret`（震动 `0.38s` / 闪光 `0.58s`），31 采样 `--spring-css` 弹窗横幅（`0.42s` 入场，`top: 74px`，卡片 `2900ms` / God Pack `3600ms`）。

---

## 2. 纯 TS 核心架构（零引擎依赖）

新增 3 个与 `cc` / `DOM` / `window` 零耦合的纯 TypeScript 控制器，并增强 3 个已有核心控制器：
1. [StageImpactController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/StageImpactController.ts)：实现 CSS 分段 `cubic-bezier(0.22, 1, 0.36, 1)` 牛顿+二分求根解算器（`solveCubicBezierEaseOut`），独立推进震动（`0.26s` / `0.38s`）与径向闪光（`0.44s` / `0.58s`）计时器，支持覆盖重播与 Reduced Motion 归零。
2. [PullBannerController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/PullBannerController.ts)：精确内置 31 采样 `SPRING_CSS_LUT`，驱动 `0.42s` 弹簧入场（`scale: 0.84 -> ~1.033 -> 1.0`、`offsetYCss: -10 -> 0`）与 latest-wins 覆盖（`ULTRA RARE HIT` / `SECRET RARE DISCOVERED` / `GOD PACK TRIGGERED`），Reduced Motion 保留完整停留时长。
3. [PackFeedbackController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/PackFeedbackController.ts)：统一封装 6 档摇包验包、指针横向能量检测、`0.32s` 冷却、`1.35s` 光晕过渡与 God Pack `2.2s` 呼吸光晕优先级覆盖（`.pack-aura.god-mode`），以及独立于 `selectedBaseDeckId` / `isGodPack` 的 `luckArmed` 状态机。
4. [PackMotionController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackMotionController.ts)：新增 `interruptIntroForPeek()`（中断入场但不触发抓取挤压）、`applyPeekImpulse(...)`（CSS→Cocos 速度冲量换算）与 `triggerLuckAwakening(...)`（非归一化 `ry.x -= 360` 完整旋转 + 向上速度跃起）。
5. [CardSpreadController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardSpreadController.ts)：修复 `FIXED_HIGH_RARITY_ENTRIES` 第 5 槽位（由 `EMBER_CARD` (`rare`) 替换为唯一实例 `high_4_orbit_none` (`ORBIT_CARD`, `holo`)，确保 5 张全高罕 `Holo+`），新增 `swapSealedDeck()` 支持密封态无损实时换包且保持 `openingGeneration` 不变。

---

## 3. Ultra / Secret 舞台震动与双相机同步

- **精确关键帧**（对照 `styles.css:430-443`）：
  - `ultra`（`0.26s`）：`0%(0,0) -> 25%(-4,3) -> 55%(4,-2) -> 80%(-2,1) -> 100%(0,0)` CSS px；
  - `secret`（`0.38s`）：`0%(0,0) -> 18%(-7,5) -> 38%(7,-4) -> 60%(-5,-2) -> 82%(3,2) -> 100%(0,0)` CSS px；
  - 每个关键帧区间独立应用 `cubic-bezier(0.22, 1, 0.36, 1)`。
- **双相机像素锁步同步**（[PackOpeningController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PackOpeningController.ts)、[OpeningParticleView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/effects/OpeningParticleView.ts)）：
  - `MainCamera` 以 `(baseX - shakeX * pxToWorld, baseY + shakeY * pxToWorld, 4.9)` 偏移，使背景、阴影、卡包光晕、卡包、彩虹流光与 5 张卡牌在屏幕坐标同步移动；
  - `ParticleCamera` 通过 `setCameraShakeOffset(shakeX, shakeY)` 平移 `(-shakeX, shakeY, 1000)`，并在投影/纸屑原点传入减去 `lastAppliedShakeXCss/Y` 的未震动基准坐标，杜绝纸屑双重偏移与射线拾取失准；
  - `UICamera`（Top HUD、Bottom HUD、`PullBannerView`）保持完全静止。

---

## 4. 高稀有度径向闪光着色器与层次（`stage-feedback.effect`）

- [stage-feedback.effect](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/effects/stage-feedback.effect) + [StageFeedbackView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/effects/StageFeedbackView.ts)：
  - **Technique 0 (`stage-flare`)**：使用预乘 Screen 混合（`blendSrc: one_minus_dst_color`, `blendDst: one`, `blendSrcAlpha: zero`, `blendDstAlpha: one`），`StageImpactFlareQuad` 位于 `PARTICLE_RENDER_LAYER (z = 50)`（纸屑 `z = 0..22.5` 之上、HUD 之下），复用无 `fwidth` 解析片元渐变：Ultra 金绿（`0.44s`）、Secret 金粉青（`0.58s`），随震动同步偏移并附加 `+48px` 安全过扫避免露边。
  - **独立时长验证**：实测在 `ultra` 触发后 `310ms` 窗口内，`shakeActive === false`（`0.26s` 已结束）而 `flareActive === true`（`0.44s` 持续衰减）。

---

## 5. Ultra / Secret / God Pack 出货横幅（`PullBannerView`）

- [PullBannerView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PullBannerView.ts) 挂接于 `UI_2D` 顶部容器（不绑定 `Button`，不拦截任何射线点击）：
  - **动态文案与异画后缀**：`GOD PACK TRIGGERED` / `欧皇全闪包降临 · 5 张全高罕悬念卡`（`3600ms`）；`ULTRA RARE HIT` / `超稀有金卡 · <Name> [(逆闪异画|棱镜星尘)]`（`2900ms`）；`SECRET RARE DISCOVERED` / `秘藏幻彩出货 · <Name> [(逆闪异画|棱镜星尘)]`（`2900ms`）。
  - **响应式 `cssToUi` 定位修正**：在无头真机对照审核时曾发现竖屏 `390×844` 下 `Canvas` `uiH ≈ 2770` 与 `Widget` 晚一帧更新导致横幅和底部按钮缩放失调的问题；已统一在 `PackOpeningController.ts` 引入 `view.getVisibleSize().height` 与 `lastUiH` 变更追踪，并由 `PullBannerView.applyFrame(..., uiHeight)` 按 `cssToUi = uiHeight / viewportH` 精确映射，使横幅在 `1280×960`、`1280×720`、`390×844` 与 `320×568` 上均锁定 `top ≈ 74px` 且宽度自适应不溢出。

---

## 6. 摇包验包、快速指针感应、验包光晕与 God Pack 呼吸光晕

- **正式交互与门控**：底部 HUD 新增 `摇包验包` 按钮（密封且 `tearTargetProgress <= 0.05` 时可见），并接入全局 `pointermove` 快速横向甩动检测（`vx > 34` 累计 `> 290`，`exp(-dt * 4.5)` 衰减，仅 `(enter || idle) && !dragging && tearTargetProgress === 0` 生效）；受 `0.32s` 模拟时钟冷却约束。
- **6 档感应与火花/光晕**：顶部 `4` 点局部封口（`lx ∈ [18, 82], ly = 8, lz = 8`）按 `4 * (4 + maxRank)` 颗发射火花；`PackPeekAuraQuad`（Technique 1 `pack-aura`, `z = -0.55`）按 `1.56w × 1.28h` 柔和渲染，保留 Common 透明光晕并复现 `.god-mode`（`rgba(255, 198, 64, 0.65)`, `2.2s` `0.76 <-> 0.98` / `1.0 <-> 1.09`）覆盖 `.active` 的 CSS 级联优先级。

---

## 7. 欧皇武装与 360° 炫金觉醒动画

- 底部 HUD 新增 `欧皇待命` / `欧皇已装填` 开关按钮（武装态金色高亮描边），`luckArmed` 状态与 `selectedBaseDeckId` / `currentDeck.isGodPack` 严格分离，覆盖全部 4 场景：
  1. **密封未撕裂开启**：无损实时换为 `all-high-rarity` 神包皮肤、启用 `.god-mode` 呼吸光晕、触发非归一化 `ry.x -= 360` 觉醒旋转 + 上跃冲量 + 金绿双环与 `30/18` 火花 + 冷却允许时的 `shakePackPeek`，**不触发舞台震动**。
  2. **密封未撕裂关闭**：立即恢复 `selectedBaseDeckId` 对应的普通测试牌组与卡包外观。
  3. **拆封爆破时消费**：`onPackOpened` 触发 `consumeLuckOnBurst()`，按钮还原为 `欧皇待命`。
  4. **拆封后/撕裂中武装**：仅保留 `luckArmed = true`，不扰动当前正在飞舞或扇形排列的卡牌，下一包（点击 `再开一包`）自动以 God Pack 形态入场。

---

## 8. S2.4.2 粒子系统技术债修复结果（`FEEDBACK-16`）

已在 [OpeningParticleController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/OpeningParticleController.ts) 完成全部三项修复并通过单测验证：
1. **严格 Generation 校验**：`emitScreenSparks`、`pushShockRing`、`emitTearSparks`、`emitPackBurst`、`emitCardReveal` 入口优先判定 `generation === this.currentGeneration`，在修改 `reducedMotion`、`sparkCarry`、`lastBurstGeneration`、`revealedKeys` 之前拦截过旧事件；已发射短寿命火花/圆环保留自然生命周期结束。
2. **`emitPackBurst` 幂等缺陷修复**：抽出私有 `configureConfettiPool(openingGeneration, isGodPack, coarsePointer)`，替代原 `emitPackBurst` 内误调会重置 `lastBurstGeneration = -1` 的 `prepareForNewPack`，确保同一 `openingGeneration` 绝对幂等且 Reduced Motion 下同样保持单次消费语义。
3. **新增正式 S2.4.3 发射器与遥测字段**：新增 `'shake-peek'` 与 `'luck-awaken'` `ParticleEmissionSource`，新增 `emitShakePeekSparks()` / `emitLuckAwakenBurst()` 及 `peekSparkCount` / `luckSparkCount` / `luckRingCount` 遥测字段。

---

## 9. 语义事件契约与无障碍适配

- **S2.4.4 音效预留事件**（写入 `eventLog`）：`packPeek:<rarity>`、`luckArmed`、`luckUnarmed`、`luckAwakened`、`stageImpact`、`pullBannerShown`，供 S2.4.4 音频阶段直接挂接，零破坏现有事件格式。
- **Reduced Motion 无障碍**：保留验包感应文案与静态提示，禁用强物理速度脉冲、封口火花、觉醒双环与舞台震动/径向闪光；God Pack 待机光晕静态保持 `opacity = 0.76, scale = 1.0`；出货横幅保留显示与自动计时隐藏并跳过 `0.42s` 弹簧位移缩放。

---

## 10. 性能基准、ON/OFF 对照与 10-Cycle Soak（无头 Chromium + SwiftShader）

> 说明：以下帧率与耗时采集自 `verify-s243.mjs`（Windows 无头 Chrome SwiftShader 软件光栅环境），作为当前桌面软件光栅参考基线，不代表真实硬件 GPU 极限。

| 场景阶段 | FPS | `avg` / `p50` / `p95` / `max` (ms) | `cpuUpdateMs` | DrawCalls | 资源状态 (`uniqueCachedPrintTextures`) |
|---|---|---|---|---|---|
| **A. 密封待机 (`A_sealedIdle`)** | 58 | 17.3 / 16.7 / 16.9 / 156.3 | 0.2 ms | 15 | 25 |
| **C. 欧皇觉醒 (`C_awaken`)** | 60 | 16.7 / 16.7 / 17.5 / 33.0 | 0.6 ms | 18 | 33 |
| **D. 神包爆发 (`D_burst`)** | 57 | 17.5 / 16.7 / 16.9 / 41.4 | 5.1 ms | 63 | 33 |
| **G. Secret 揭晓冲击 (`G_secretImpact`)** | 60 | 16.67 / 16.7 / 17.3 / 33.1 | 1.7 ms | 38 | 33 |
| **H. Feedback 关闭对照 (`H_feedbackOff`)** | 60 | 16.66 / 16.7 / 17.1 / 32.9 | 0.3 ms | 33 | 33 |

- **Feedback ON / OFF 差值**：Feedback 开启时额外几何体（`PackPeekAuraQuad` + `StageImpactFlareQuad`）至多贡献 1–2 个额外 DrawCall（含横幅胶囊 UI 在 `G_secretImpact` 为 `38` vs `H_feedbackOff` 为 `33`），FPS 保持 `60 FPS`、`p50 = 16.7ms`。
- **10-Cycle 连续拆封 Soak 回归**：覆盖摇包验包、交替欧皇武装、完整撕裂、Skip Spread、一键翻开与再开一包共 10 轮（`openingGeneration = 23`），结果：`poolOverflowCount = 0`、`droppedParticleCount = 0`、结束态 `drawCalls = 16`、`consoleErrors = 0`、`pageExceptions = 0`。

---

## 11. 单元测试、双 Web 构建与实机浏览器验收矩阵

- **全量核心单元测试（Node 26, `TOTAL=20 FAILED=0`）**：新增 [stage-impact.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/stage-impact.test.mjs)、[pull-banner.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/pull-banner.test.mjs)、[pack-feedback.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/pack-feedback.test.mjs)，并同步收紧 [card-spread.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/card-spread.test.mjs) 校验 `all-high-rarity` 全员为 `Holo/Ultra/Secret`；核查 `assets/scripts/core/` 零 `cc`/`DOM`/`window` 依赖。
- **Cocos Creator 3.8.8 CLI 双 Web 构建**：`web-desktop` (`DESKTOP_EXIT=36`)、`web-mobile` (`MOBILE_EXIT=36`)；6 个新增资源/脚本 `.meta` 文件均已生成并正确导入。
- **实机 Chromium WebGL 验证（`VERIFY_S243_OK`）**：覆盖 `1440×1080`（`web-desktop` `1280×960` 画布）、`1280×720`、`1280×960`、`390×844` DPR 2 与 `320×568`，已人工核对原版与 Cocos 截图对照。

| 编号 | 验收项 | 状态 | 证据 / 说明 |
|---|---|---|---|
| `FEEDBACK-A01` | 原版参考基准与截图完整 | **PASS** | `orig-s243-reference.json` + 5 张 `orig-s243-*.png` |
| `FEEDBACK-A02` | `StageImpactController` 与 CSS 贝塞尔震动曲线正确 | **PASS** | `stage-impact.test.mjs`、`0.26s`/`0.38s` 分段求根验证通过 |
| `FEEDBACK-A03` | Ultra/Secret 阶段 Screen 径向闪光与独立时长正确 | **PASS** | `stage-feedback.effect` + `310ms` 窗口 `shakeActive=false, flareActive=true` |
| `FEEDBACK-A04` | 双相机舞台震动同步且 HUD/Banner 静止、射线准确 | **PASS** | `MainCamera` + `ParticleCamera.setCameraShakeOffset` + UI 静止 |
| `FEEDBACK-A05` | `PullBannerController` 31 点弹簧曲线与 latest-wins 顶替 | **PASS** | `pull-banner.test.mjs` + `s243-ultra-impact-flare.png` -> `s243-secret-impact-banner.png` |
| `FEEDBACK-A06` | Ultra / Secret / God Pack 横幅文案、异画后缀与停留时长 | **PASS** | `2900ms`/`3600ms`、`(逆闪异画)` / `(棱镜星尘)` 均验证 |
| `FEEDBACK-A07` | 摇包验包按钮及 6 档稀有度文案与光晕色正确 | **PASS** | `pack-feedback.test.mjs` + `s243-shake-peek-normal.png` (`秘藏幻彩神迹`) |
| `FEEDBACK-A08` | Common 透明光晕保留与 `<= 0.05` / `0.32s` 冷却门控 | **PASS** | 单测与实机连续连击拦截验证均通过 |
| `FEEDBACK-A09` | 4 点封口火花投影对齐（`4*(4+maxRank)` 颗） | **PASS** | 实机 `peekSparkCount = 36` 且落点于袋口缝隙 |
| `FEEDBACK-A10` | 快速指针横向甩动能量累计与指数衰减自动触发 | **PASS** | `vx > 34`, `> 290`, `exp(-dt*4.5)` + `s243-pointer-shake-peek.png` |
| `FEEDBACK-A11` | God Pack `2.2s` 待机呼吸光晕与 `.active` 优先级覆盖 | **PASS** | `pack-feedback.test.mjs` + `s243-luck-awaken-360.png` |
| `FEEDBACK-A12` | `all-high-rarity` 测试牌组 5 卡全 Holo+ 且 ID 唯一 | **PASS** | 第 5 槽位更新为 `high_4_orbit_none` (`ORBIT_CARD`) |
| `FEEDBACK-A13` | 欧皇武装与基础牌组/God Pack 状态严格分离 | **PASS** | `luckArmed` 与 `selectedBaseDeckId` / `isGodPack` 独立管理 |
| `FEEDBACK-A14` | 密封态开启欧皇：即时换肤、360° 觉醒旋转、金绿双环火花、无舞台震动 | **PASS** | `s243-luck-awaken-360.png`、`luckRingCount>=2`、`shakeActive=false` |
| `FEEDBACK-A15` | 密封态取消欧皇实时恢复普通测试牌组 | **PASS** | 实机 `sUnarm.luckArmed === false && sUnarm.isGodPack === false` |
| `FEEDBACK-A16` | 拆封消费 `luckArmed` 且 `open`/`spread` 武装延时至下一包 | **PASS** | `sGodBurst.luckArmed === false`、`sNextGod.isGodPack === true` |
| `FEEDBACK-A17` | S2.4.2 粒子技术债修复（Generation 拦截 + `emitPackBurst` 幂等） | **PASS** | `configureConfettiPool` 抽出 + `pack-feedback.test.mjs` 第 6 组 |
| `FEEDBACK-A18` | `shake-peek` / `luck-awaken` 正式粒子通道与遥测计数器 | **PASS** | `peekSparkCount`, `luckSparkCount`, `luckRingCount` 独立计数 |
| `FEEDBACK-A19` | `Reduced Motion` 全项无障碍降级 | **PASS** | `s243-reduced-motion.png`（静态光晕 `0.76`、静止横幅、零震动） |
| `FEEDBACK-A20` | 桌面 `1280×720` / `1280×960` / `1440×1080` 横幅与 HUD 适配 | **PASS** | `s243-desktop-1280x720-peek.png` 与 `verify-s243-metrics.json` |
| `FEEDBACK-A21` | 移动竖屏 `390×844` DPR 2 与窄屏 `320×568` `cssToUi` 自适应 | **PASS** | `s243-mobile-390x844-banner.png`、`s243-narrow-320x568.png` 实图核验 |
| `FEEDBACK-A22` | Debug Dock 第 5 排控制与 `__PRISM_OPENING_DEBUG__` 遥测 | **PASS** | 5 组调试按钮 + `feedback` 完整状态对象与事件记录 |
| `FEEDBACK-A23` | 全量 20 套核心单测及 Cocos 3.8.8 双端构建 | **PASS** | `TOTAL=20 FAILED=0`、`DESKTOP_EXIT=36`、`MOBILE_EXIT=36` |
| `FEEDBACK-A24` | 实机 30 场景、A–H 性能对照与 10 轮 Soak 零错零泄漏 | **PASS** | `VERIFY_S243_OK`、`consoleErrors=0`、`poolOverflowCount=0` |
| `FEEDBACK-A25` | 用户实际视觉与交互验收 | **WAITING_USER** | 停止于 S2.4.3，等待用户评审与人工视觉验收 |

---

## 12. 差异、未完成项与风险说明

1. **原版差异说明**：
   - 原版 [main.js](file:///f:/proj/prism-holo-pack/src/main.js#L1019-L1036) 的 `shakePackPeek()` 与 `.stage::after` 径向闪光在 `Reduced Motion` 下行为不完全一致（`shakePackPeek` 未拦截粒子）；Cocos 版在 `Reduced Motion` 下显式保留验包感应提示与静态光晕、关闭强位移脉冲/封口火花/觉醒双环，行为更一致。
   - 渲染载体从原版 DOM/CSS animation + Canvas2D 移植为 Cocos `MainCamera`/`ParticleCamera`/`StageFeedbackView` 与 `PullBannerView`。
2. **未完成项及边界**：
   - 暂不涉及抽卡权重、保底进度条、12 卡完整图鉴/收藏/NEW 徽标与 Web Audio 程序化音效（留待 S2.4.4 / S3）；
   - **真机实测缺失**：移动端验证仅在无头 Chrome `390×844` DPR 2 与 `320×568` 仿真环境完成，未经真实 iOS Safari / Android 手机实机触控测试（留待 S5）。
3. **本阶段主要变更文件**：
   - 新增核心：`StageImpactController.ts`、`PullBannerController.ts`、`PackFeedbackController.ts`（及 `.meta`）
   - 更新核心：`PackMotionController.ts`、`CardSpreadController.ts`、`OpeningParticleController.ts`
   - 新增/更新表现层与着色器：`stage-feedback.effect`、`StageFeedbackView.ts`、`PullBannerView.ts`（及 `.meta`）、`OpeningParticleView.ts`、`PackOpeningController.ts`
   - 新增/更新测试与文档：`tests/core/stage-impact.test.mjs`、`pull-banner.test.mjs`、`pack-feedback.test.mjs`、`card-spread.test.mjs`、`docs/reports/PRISM-S2.4.3-report.md`、`docs/porting/ROADMAP.md`
