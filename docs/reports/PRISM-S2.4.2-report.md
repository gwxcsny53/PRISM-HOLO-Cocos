# PRISM-S2.4.2 · 撕裂火花、庆祝纸屑与冲击波粒子系统报告

日期：2026-12-04（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，源码基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`e832b5dedfe3fab261d1b3189ea38b959d901c3a`

---

## 1. 原版粒子源码分析与基准采集（`FX-01`）

通过本地 HTTP (`127.0.0.1:8768`) + 无头 Chromium 对只读原工程完成采集（`CAPTURE_ORIG_S242_OK {"outPath":"F:\\proj\\PRISM-HOLO-Cocos\\local\\reference\\s2.4.2\\orig-s242-reference.json","screenshots":7,"burst150Fills":14,"burst150Arcs":0,"godBurstPeakFills":252,"mobileBurstFills":104,"reducedMotionFills":0}`）：
- **粒子结构与渲染顺序**（`src/main.js:563-585, 856-861, 2366-2470`, `src/styles.css:1562-1568`）：`confettiCanvas` 作为全屏顶层 2D Overlay（位于 `#scene` 三维卡包与卡牌之上、`pointer-events: none`），单帧上限 `dt <= 0.05`，按 **1. `shockRings` -> 2. `sparkParticles` -> 3. `confettiBits`** 固定顺序清屏重绘（标准 `src_alpha` / `one_minus_src_alpha` 透明混合，非 Additive）。
- **摇包 / Luck 武装参考预留**：额外读取 `src/main.js:1585-1612, 1988-2001` 的 `luckArmed` 双环+火花与 `shakePackPeek` 顶部 4 点微火花配置并保留纯数据预设函数，本阶段不接入正式交互。

---

## 2. 三类粒子状态与纯 TS 核心架构（`FX-02`）

新增 4 个零 `cc` / `DOM` / `window` 依赖的纯 TypeScript 模块：
- [ParticleProjection.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/ParticleProjection.ts)：原版 `stageToScreen`（`persp = 1400 / Math.max(200, 1400 - z)`）、纸屑 `computeConfettiPersp`（保护极端除零）、`packLocalToStageCoords`（严格 `rotateZ -> rotateY -> rotateX`，不含 squeeze）及 2D 翻滚投影矩阵。
- [ParticlePresets.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/ParticlePresets.ts)：完整配置表、7 色与 God Pack 6 色数组、拆封双环/火花、5 稀有度 × 3 异画揭晓预设，及 S2.4.3/S3 预留预设（`getReservedLuckArmPreset`、`getReservedShakePackSparkPreset`）。
- [OpeningParticleController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/OpeningParticleController.ts)：定义 `SparkParticle`（弧度制 `rot/spin`）、`ConfettiParticle`（角度制 `rot/rot0/spin`、`insidePouch`）与 `ShockRing`，预分配三组有界粒子池（Confetti `260`/上限 `520`、Sparks `512`/上限 `1024`、Rings `32`/上限 `64`），记录溢出与丢弃统计。
- [ParticleBatchGeometry.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/ParticleBatchGeometry.ts)：预分配 `ParticleMeshBuffer`，按正交屏幕 CSS 像素坐标批量生成 Rings / Sparks / Confetti 几何缓冲区与 `geometryCpuMs` 耗时统计。

---

## 3. 撕裂尖端四芒星火花算法（`FX-05`）

- 维护独立包内 `sparkCarry`：仅当 `stageBeforeTear === 'idle' && progress > 0 && deltaProgress > 0 && !reducedMotion` 时累计 `sparkCarry += deltaProgress * 46`，`emitCount = Math.min(6, Math.floor(sparkCarry))`，随后 `sparkCarry -= emitCount`。
- 尖端位置按方向取 `tipX = direction > 0 ? progress * 100 : 100 - progress * 100`、`tipY = tearYAt(contour, tipX)`、`localZ = +8px`，经主相机投影至 Canvas 局部坐标发射（颜色 `['#ffffff','#dce8ff','#ffd454','#5ce6ff','#ff66dc']`，速度 `70..250`，重力 `640`，生命 `0.18..0.42`，缩放 `0.45..0.95`）。
- 在 `PackOpeningController.update()` 中于 `checkAutoBurst()` 前保存 `stageBeforeTear` 与 `firstTearDelta`，既保留爆破前一帧的最后段撕裂推进，又防止零时间步重演重复发射。

---

## 4. 纸屑初始化、袋内推进与出袋判定（`FX-06 ～ FX-08`）

- **预加载**（`getConfettiPoolCount`）：`coarsePointer ? 120 : isGodPack ? 260 : 210`，形状 `i % 3` 循环（Circle / RoundRect / 4-pt Star），配色普通 8 色 / God Pack 6 色循环。
- **发射初始化**（按 `openingGeneration` 幂等）：`lx = rand(6,94)`、`ly = tearYAt(lx) + rand(1,16)`、`lz = rand(4.5,7.0)`、`upSpeed = rand(900,2550)`、`spreadAngle = ((lx-50)/50 + rand(-0.5,0.5)) * clamp(vw/1000, 0.5, 1)`、`burstSpeed = rand(520,2650)`、`termVel = 260 + 400*pow(rng,1.5)`、`dragCoeff = 2600/termVel^2`、`age = i < 48 ? 0 : -rand(0,0.22)`。
- **袋内运动与动态出袋**：`insidePouch` 阶段仅递增 `ly -= upSpeed*dt/packHeight*100`、`rot += spin*dt` 保持不可见；一旦 `ly <= tearYAt(contour, lx)`，立即采用**该帧真实卡包姿态及 `fallYCss`** 经 `packLocalToStageCoords` 转入舞台三维坐标，记录 `rot0 = rot` 并赋予喷射初速，此后完全脱离卡包节点独立运动。

---

## 5. 纸屑空气阻力、翻滚矩阵与三种解析形状（`FX-09 ～ FX-10`）

- **单步欧拉积分**（严格对齐 `dt <= 0.05`）：`z += vz*dt`、`vy += 2600*dt`、`vx += (sin(phase)*flutterAmp + driftX)*dt`，阻力 `1 / (1 + dragCoeff * min(1, 0.06 + age/0.45) * speed * dt)`，`tumbleRate = 0.35 + speed/800`，至 `y >= vh/2 + 40` 回收（附非有限与 `age > 25s` 异常兜底守卫）。
- **翻滚与形状**：严格保留有符号 `foreshorten = cos((rot - rot0) * 0.7 * deg)`（负值翻转三角形绕序并保持正反面一致，跳过 `< 0.025` 奇异退化帧）；三种形状在片元着色器中用解析 SDF 绘制：**Circle** `r = 4.4`、**Rounded Rect** `6.8 × 12, r = 2`、**4-Point Star** `tip = 6, inner = 1.3`（与 Spark 的 `7 / 1.4` 区分）。

---

## 6. 通用火花运动与冲击波公式（`FX-04`、`FX-11`）

- **火花**：直接欧拉积分（不改用 240Hz 弹簧），`vy += g*dt`、`vx *= 1 - min(0.9, 2.4*dt)`、`rot += spin*dt`，`renderScale = scale*(1 - u*0.65)`、`alpha = (1 - u)^1.25`。
- **冲击波**：延迟 `age < 0` 等待，`ease = 1 - (1 - u)^3`，`radius = r0 + (r1 - r0)*ease`，`alpha = (1 - u)^1.6 * 0.9`，`lineWidth = max(0.5, width*(1 - u*0.7))`；采用 64 段平滑圆环带（`1.25px` 抗锯齿羽化边），发射后原点锁定屏幕坐标，不跟随卡牌或卡包。

---

## 7. 各稀有度、异画与拆封发射配置（`FX-12 ～ FX-13`）

- **完全拆封**（`onPackOpened` 一次触发）：发射口 `(50, 16, +20px)` 投影，双冲击波（`0.22w->1.35w`、`0.18w->1.65w` 延迟 `-0.05s`）+ `coarse ? 24 : 42` 火花。
- **卡牌揭晓**（`onCardRevealed` 即时捕获世界坐标 + `24px` 深度，`baseRadius = packWidth * 0.34 * persp`，同 `openingGeneration + instanceId` 幂等不因放大检视重复触发）：
  - `common + 'none'`：零火花、零冲击波。
  - `common` 异画（`reverse` / `prism`）与 `rare`：1 环 `1.75R` + `15` 火花；`holo`：1 环 `1.75R` + `24` 火花（均不受 `coarsePointer` 缩减）。
  - `ultra`：2 环 `['#ffd454','#ffffff']`（`-0.05s` 交错）+ `24 / 40` 金色系火花。
  - `secret`：3 环 `['#ff5cd6','#ffd454','#5ce6ff']`（`-0.055s` 阶梯）+ `34 / 58` 幻彩火花。

---

## 8. 坐标适配与独立正交粒子渲染层（`FX-03`、`FX-14`）

- 创建独立节点与相机 [OpeningParticleView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/effects/OpeningParticleView.ts)：使用未占用的 `PARTICLE_RENDER_LAYER = 1 << 21`，正交 `ParticleCamera`（`priority = 500`, `clearFlags = ClearFlag.DONT_CLEAR`, `orthoHeight = vh * 0.5`），实现 **1 世界单位 = 1 CSS 像素**，自然跨桌面/高 DPR 移动端自适应，严格渲染于三维场景（`MainCamera priority=0`）之上、UI HUD（`UICamera priority=1073741824`）之下，不参与点击射线。
- 三组发射点全部复用 `MainCamera.worldToScreen` 与 Canvas 局部 CSS 像素互转；纸屑舞台投影附加主相机 `(0, -0.06, 4.9)` 偏移 `originOffsetX/Y`，使出袋位置精准对齐三维铝箔裂口。

---

## 9. 动态网格、粒子着色器与对象池（`FX-14`、`FX-15`）

- [opening-particles.effect](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/effects/opening-particles.effect)：单 Shader 文件 3 个 Technique（`particle-rings` / `particle-sparks` / `particle-confetti`），`cullMode: none`、`depthTest: false`、`depthWrite: false`、标准 Alpha 混合；在 `position.z` 中编码像素级 AA 宽度（Confetti 同时编码 `shapeIdx * 10`），避免 GLSL ES 1.0 `fwidth()` 兼容性风险。
- [DynamicParticleMesh.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/effects/DynamicParticleMesh.ts)：独立动态网格适配器（不改 `DynamicPackMesh.ts` / `DynamicRibbonMesh.ts`），支持 `IDynamicGeometry.colors` 与空闲自动隐藏（停止 GPU 缓冲上传）。

---

## 10. 生命周期与统一时钟接入（`FX-15`～`FX-17`）

- [PackOpeningController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PackOpeningController.ts) 接入统一 `effectiveDt`、`paused`、`timeScale` 与 `reducedMotion`：
  - 新增 `particles.bindGeneration(gen)` 同步处理 `CardSpreadController.startPackOpening` / `skipToSpread` 对 `openingGeneration` 的递增。
  - `resetForPlayAgain` 时替换纸屑池并重置 `sparkCarry = 0`、保留已发射短寿命火花/圆环自然消散；`onDestroy` 彻底清理。
  - 运行态切换 `Reduced Motion = ON` 时立即回收并隐藏现存动态粒子。

---

## 11. 上一阶段（S2.4.1）技术债处理结果（`FX-15.2`、`FX-15.3`）

1. **Ribbon 调试隐藏时钟缺陷修复**：在 `PackOpeningController.update()` 中将 `this.ribbonJet.step(...)` 移出 `this.ribbonEnabled` 渲染开关守卫之外，确保逻辑时钟与弹簧衰落持续推进，隐藏后再开启已消散光流不再复活（实测验证 `drainedWhileHidden: true, activeAfterRestore: false`）。
2. **`PRISM-S2.4.1-report.md` 参数勘误修正**：已更正 `phase = j * 0.35 + rand(-0.1, 0.1)`、`JET_STEP_FINE = 2.5`、`JET_STEP_COARSE = 3.5`、着色器线性遮罩（Linear）、Reduced Motion 实际波形（`animT = 0` 静态曲线）与固定 `maxSamplesPerEdge = 160` 极端视口风险说明（留至 S5 验证）。

---

## 12. 性能基准实测数据（无头 Chromium + SwiftShader，`FX-21`）

> 说明：以下帧率、帧耗时与 CPU 耗时采自 Windows 无头 Chrome SwiftShader 软件光栅环境，仅作为当前基线参考，不代表真实移动硬件 GPU 耗时；`uploadCpuMs` 仅度量 CPU 侧 `updateSubMesh` 调用开销。

| 场景编号 | FPS | p50 / p95 / max (ms) | `cpuUpdateMs` | DrawCalls | 粒子状态 (`C / S / R` · `Verts` · `FX DC`) |
|---|---|---|---|---|---|
| **A. 密封待机** (`A_sealed`) | 39.7 | 26.7 / 40.1 / 40.1 | 0.2 ms | 11 | `0 / 0 / 0` · `0` · `0` |
| **B. 部分撕裂 Ribbon+火花** | 29.8 | 40.0 / 40.1 / 40.1 | 1.0 ms | 41 | `0 / 0 / 0` · `0` · `0` |
| **C/D. 普通包 210 纸屑** | 37.1 | 26.7 / 40.0 / 40.1 | 0.4 ms | 42 | `208 / 0 / 0` · `808` · `1` |
| **E. 神包 260 纸屑** | 42.0 | 26.6 / 26.8 / 26.8 | 0.4 ms | 57 | `259 / 0 / 0` · `1024` · `1` |
| **F. 五卡轨道与纸屑共存** | 41.4 | 26.7 / 26.8 / 26.8 | 0.3 ms | 36 | `252 / 0 / 0` · `1000` · `1` |
| **G/H. 高稀有度并发揭晓** | 26.6 | 40.0 / 40.1 / 40.1 | 0.2 ms | 28 | （脉冲结束后回收，`long50 = 0`） |
| **I. 粒子全回收空闲** | 33.1 | 26.7 / 40.1 / 40.1 | 0.2 ms | 30 | `0 / 0 / 0` · `0` · `0` |
| **J. 10 轮连续 Soak 结束态** | — | — | — | 30 | `overflow = 0, drops = 0`, `uniqueCachedPrintTextures = 35` 恒定 |

- **拆封三批次并发峰值**（`web-desktop 1280×960` burst）：`activeDrawCalls = 3`（Rings + Sparks + Confetti）。

---

## 13. 同环境 Particles ON / OFF 对照

在同一 `spread` 阶段持续触发测试爆发并采样（`1280×720`）：
- **Particles ON**：`fps = 32.5`, `p50 = 26.7ms`, `p95 = 40.0ms`, `cpuUpdateMs = 0.2ms`, `drawCalls = 31`, `vertexCount = 92`, `activeDrawCalls = 1`, `geomMs = 0.1ms`。
- **Particles OFF**：`fps = 34.1`, `p50 = 26.7ms`, `p95 = 40.1ms`, `cpuUpdateMs = 0.2ms`, `drawCalls = 30`, `vertexCount = 0`, `activeDrawCalls = 0`（粒子物理时钟持续推进，渲染提交准确关闭）。

---

## 14. 全量核心单元测试（Node `17 / 17` 全部通过）

在 `F:\proj\PRISM-HOLO-Cocos` 下运行全部 `tests/core/*.test.mjs`：
- 新增 3 套粒子单测：[particle-presets.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/particle-presets.test.mjs)、[particle-simulation.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/particle-simulation.test.mjs)、[particle-geometry.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/particle-geometry.test.mjs)。
- 叠加既有 14 套核心单测共计 **`TOTAL=17 FAILED=0`**。

---

## 15. 验收矩阵（`FX-A01 ～ FX-A25`）

| 编号 | 验收项 | 状态 | 证据 / 说明 |
|---|---|---|---|
| `FX-A01` | 原版动态参考与数值基准完整 | **PASS** | `CAPTURE_ORIG_S242_OK`（`orig-s242-reference.json` + 7 截屏） |
| `FX-A02` | 纯 TS 粒子核心与独立配置正确 | **PASS** | `ParticleProjection/Presets/Controller/BatchGeometry` 零引擎依赖 |
| `FX-A03` | 撕裂尖端 LTR/RTL 火花位置正确 | **PASS** | `s242-ltr-partial-sparks.png`、`s242-rtl-fast-sparks.png` |
| `FX-A04` | 推进量累计、发射上限及停止规则正确 | **PASS** | `deltaProgress*46`、`cap=6`、`particle-simulation.test.mjs` 通过 |
| `FX-A05` | 普通包及 God Pack 纸屑数量和配色正确 | **PASS** | Fine 210/260、Coarse 120，`s242-burst-godpack.png` 确认 |
| `FX-A06` | 袋内预备、错峰启动及真实撕裂轮廓出袋 | **PASS** | 前 48 个 `age=0`、动态实时 `packLocalToStageCoords` |
| `FX-A07` | 纸屑重力、阻力、飘动及速度积分正确 | **PASS** | `2600` 重力、终速阻力与 `vh/2+40` 回收验证通过 |
| `FX-A08` | 三种纸屑形状与翻滚效果正确 | **PASS** | 有符号 `foreshorten` + 3 种解析 SDF 形状确认 |
| `FX-A09` | 四芒星火花运动、缩放及淡出正确 | **PASS** | `(1-u)^1.25` 与 `7/1.4` SDF，`s242-flip-all-high.png` |
| `FX-A10` | 通用圆环扩散、线宽及透明度正确 | **PASS** | 64 段平滑圆环带 + `ease=1-(1-u)^3` + `1.25px` AA |
| `FX-A11` | 完全拆封双环及爆发火花正确 | **PASS** | `s242-burst-normal.png`、`s242-desktop-960-burst.png` |
| `FX-A12` | Common None 及异画粒子规则正确 | **PASS** | Mochi None=0；Reverse/Prism 各 +15 火花与 1 环 |
| `FX-A13` | Rare / Holo 揭晓粒子正确 | **PASS** | Rare 15 火花 1 环、Holo 24 火花 1 环，Coarse 不缩减 |
| `FX-A14` | Ultra 双环及金色火花正确 | **PASS** | `2` 错峰金白环 + `40/24` 火花（`s242-flip-all-high.png`） |
| `FX-A15` | Secret 三环及幻彩火花正确 | **PASS** | `3` 环（粉/金/青）+ `58/34` 火花（`s242-reveal-secret.png`） |
| `FX-A16` | 揭晓事件一次性及多卡并发正确 | **PASS** | 滑动/点击/一键翻开多发并发，放大检视不重复 |
| `FX-A17` | 真实卡包、卡牌坐标与屏幕发射点对齐 | **PASS** | `MainCamera.worldToScreen` 与舞台原点对齐验证通过 |
| `FX-A18` | 屏幕空间渲染层及原始绘制顺序正确 | **PASS** | 独立 `ParticleCamera (priority=500)`：Rings -> Sparks -> Confetti |
| `FX-A19` | Coarse 与 Reduced Motion 正确 | **PASS** | `s242-mobile-coarse-burst.png`（120/24）与 RM 零发射 |
| `FX-A20` | Resize、暂停、Reset 及再开一包正常 | **PASS** | 横竖屏、`Pause` 冻结、爆破中重开立即清旧纸屑 |
| `FX-A21` | Ribbon 调试开关时钟缺陷修复及报告更正 | **PASS** | `ribbonJet.step` 常驻推进 + `PRISM-S2.4.1-report.md` 修订 |
| `FX-A22` | 粒子池、动态缓冲区、批次及资源复用 | **PASS** | 预分配池零丢弃零溢出，额外 DrawCalls 1~3 |
| `FX-A23` | 全部核心测试及双端真实浏览器测试通过 | **PASS** | `TOTAL=17 FAILED=0`；`VERIFY_S242_OK` (`console=0, exc=0`) |
| `FX-A24` | 性能对照、长帧及多轮资源统计完整 | **PASS** | A~J + ON/OFF + 10-Cycle Soak 记录完整 |
| `FX-A25` | 用户实际视觉体验验收 | **WAITING_USER** | 停止于 S2.4.2，待评审与用户视觉验收 |

---

## 16. 双端构建与真实浏览器证据

- **Cocos Creator 3.8.8 CLI 构建**：`web-desktop` (`DESKTOP_EXIT=36`)、`web-mobile` (`MOBILE_EXIT=36`)；7 个新资源 `.meta` 均为 `"imported": true`。
- **真实浏览器实测**：运行 `verify-s242.mjs` 覆盖 Desktop `1280×720`、`web-desktop 1280×960` 与 Mobile `390×844` DPR 2（含横竖屏 Resize），输出 `VERIFY_S242_OK`（`consoleErrors = 0`, `pageExceptions = 0`, `soakCycles = 10`）。已逐帧对比 `local/reference/s2.4.2/` 下 9 张 Cocos 截图与 7 张原版基准图。

---

## 17. 原版与 Cocos 实现差异说明

1. **渲染介质差异**：原版采用浏览器 2D Canvas (`ctx2d.fill(Path2D)` / `arc()` / `stroke()`)；Cocos 端改为独立正交相机的 3 批次动态 `MeshRenderer` + 片元解析 SDF Shader，避免创建额外 DOM Canvas，并保留标准 Alpha 透明与无过曝效果。
2. **每包清理微调**：原版 `enterFreshPack` 未显式清零 `sparkCarry`；Cocos 端在 `prepareForNewPack` 中将 `sparkCarry` 与前一包尚未落底的 `confetti` 池明确清零/替换（同时保留短寿命火花和圆环自然结束），杜绝上一包末梢参数泄漏到新包。

---

## 18. 未完成项及风险说明

- **物理手机实机未测**：本阶段移动端测试仅在无头 Chrome `390×844` DPR 2 仿真环境执行，**未经物理 iOS Safari / Android Chrome 真机实测**，不得宣称真机验收通过。
- **SwiftShader 软件光栅极限**：无头基准 FPS（~26–42 FPS）受限于 CPU 软件光栅填充率，真实 GPU 与移动低端机需在 S5 专项压测。

---

## 19. 后续 S2.4.3 / S2.4.4 接入契约

- `ParticlePresets.ts` 已预留 `getReservedLuckArmPreset()` 与 `getReservedShakePackSparkPreset()`。
- `OpeningParticleController` 暴露公开 `emitScreenSparks(...)` 与冲击波触发扩展点，后续 **S2.4.3（摇包 / Luck 武装 / 出货横幅 / 舞台震动）** 与 **S2.4.4（Web Audio 程序化音效）** 可直接复用统一 `openingGeneration` 与屏幕坐标投影管线，无需改动粒子核心池结构。

---

## 20. 主要文件与提交状态

- 新增核心：`assets/scripts/core/effects/ParticleProjection.ts`、`ParticlePresets.ts`、`OpeningParticleController.ts`、`ParticleBatchGeometry.ts`
- 新增渲染与着色：`assets/resources/effects/opening-particles.effect`、`assets/scripts/cocos/effects/DynamicParticleMesh.ts`、`OpeningParticleView.ts`
- 接入与报告：`assets/scripts/cocos/opening/PackOpeningController.ts`、`docs/reports/PRISM-S2.4.1-report.md`、`docs/reports/PRISM-S2.4.2-report.md`、`docs/porting/ROADMAP.md`
- 新增单测：`tests/core/particle-presets.test.mjs`、`particle-simulation.test.mjs`、`particle-geometry.test.mjs`
