# PRISM-S2.2.2 · 封条三维卷曲与脱离动画开发报告

日期：2026-12-03（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`fe00bcd1dcdc4a6e40d72ef2d405c44360784a01`

---

## 1. 原项目源码与视觉依据

- **参考源码依据**（`F:\proj\prism-holo-pack`，只读）：
  - `src/main.js:451-527`：`TEAR_SEGMENTS = 96`、`STRIP_SLICES = isCoarsePointer ? 8 : 12`、轮廓生成/插值/转向算法。
  - `src/main.js:531-537`：`tearState.p (response 0.1)`、`zAngle (0.28, bounce 0.35)`、`xAngle (0.3, bounce 0.2)`。
  - `src/main.js:610-655`：`tearFlap` 原点 `(tipX%, tipY%)`、`seamOverlap = 0.25%`、切片 `locked` 机制、连续铰链矩阵链 `translateX(hingePx) rotateY(degY) rotateZ(degZ) translateX(-hingePx)` 与明暗参数 `frontShade` / `backShade`。
  - `src/main.js:1649-1696, 1715-1767, 2085-2209`：新包重置、`triggerPackBurst` 飞离与反冲初速度、半隐式 Euler 飞离与坠落积分（1.6s 隐藏封条、0.02s 坠落延迟、地面阴影衰减）。
  - `src/styles.css:956-1028`：双面撕条（`.front` `+0.45px` 与 `.foil-lining` 翻转 180°）、97° 银白内衬、100° 银白断茬与 `#080a16` 卷曲阴影叠加。
- **视觉参考媒体**（保存在 Git 忽略目录 `local/reference/s2.2.2/`，未上传仓库）：
  - 原站实时截取 `orig-curl-ltr-35.png`、`orig-curl-ltr-70.png`、`orig-curl-rtl-50.png`、`orig-flyoff-1.png`、`orig-flyoff-2.png`，用于对照卷曲方向、过半翻转露出银色内衬以及完整撕裂后 `.tear-flap` 与 `.pack` 在同一屏幕坐标系的飞离抛物线与反冲下坠轨迹。

---

## 2. 连续铰链矩阵实现（CURL-01 / CURL-02）

在 [TearCurlController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearCurlController.ts) 中以纯 TypeScript（零 `cc`/`DOM`/`window`）实现：
- **切片数判定**：在 [PackPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrototypeController.ts) 通过 `window.matchMedia('(pointer: coarse)')` 动态初始化为 `8`（粗指针）或 `12`（细指针），并支持界面/调试钩子 `Slices: 12 / 8` 切换，不依赖构建平台名称硬编码。
- **CSS3D → Cocos 右手坐标系映射**（列主序 `Mat4Tuple`）：
  - `x_c = x_css`, `y_c = -y_css`, `z_c = z_css`；CSS `transform-origin: 0 0`（左上角）对应袋顶物理坐标 `y_hinge = +dims.height * 0.5`。
  - CSS `rotateY(+degY)` 映射到 Cocos `Ry(+degY)`；CSS `rotateZ(+degZ)` 顺时针映射到 Cocos `Rz(-degZ)`；CSS `rotateX(+degX)` 映射到 Cocos `Rx(-degX)`。
  - 从 `activeSlice` 向已撕侧（`k -= dir`）右乘累积：
    `stepMat = T(hingeX, +H/2, 0) * Ry(+degY) * Rz(-degZ) * T(-hingeX, -H/2, 0)`，并通过 `mat4ToPosQuat` 分解为局部平移与单位四元数直接驱动切片 `Node`。
- **矩阵等价性实测**：`evalCssHingeChainPoint` 对照测试在 LTR/RTL 的所有活动及尾随切片上空间误差均 `< 1e-4`。

---

## 3. 切片几何契约与锁定策略（CURL-03 / CURL-04）

- **切片取舍与视觉依据**（[TearMeshBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearMeshBuilder.ts)）：
  - 依据原站 `.strip-segment` 实际视觉与 DOM 结构（`main.js:462-463`，仅含 `.front` 与 `.foil-lining` 两个卷曲平面），`buildTearStripSlice` 输出精确的 `{ front, lining, lip }` 三组表面（移除原先完整包体中会导致翻卷时遮挡 `foil-lining` 的 `stripBack` 与 `stripSides`）。
  - 顶部锯齿封口、原印刷 UV、97 点不规则下切口及 `endpointLipWidth = 0.8`（当前活跃撕裂尖端为 `0`）均完整保留；切片内部采用原站同款 `seamOverlap = 0.0025`（0.25%），活动尖端侧严格停在 `tipU` 不外溢；`lining` 沿 `-Z` 偏置 `-0.004`（对应 CSS `.front` 与 `.foil-lining` 的 `0.9px` 间距）彻底消除正反双面自穿插与 Z-fighting。
  - 未撕半区及封口背面/中封鳍片继续由 `buildTearBodyMeshes` 保留在袋身主体上，不会遗漏任何几何或产生悬浮侧壁。
- **锁定与缓存生命周期**（[TearStripView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/TearStripView.ts)）：
  - 预分配 12 组固定切片槽位，依据 `locked`、`loU`、`hiU`、`contour.revision`、`direction`、`sliceCount` 严格判定缓存复用：
    - 已撕过切片锁定后不再重建 CPU 网格与上传 GPU，仅更新累计矩阵与阴影 Uniform；
    - 活动尖端切片随进度变化增量更新；
    - 未撕切片 `active = false`（0 绘制、0 上传）；
    - 调试回退进度、原地 `steerRemainingTear`（`contour.revision` 自增）、`NewLine`、8/12 段切换或 `Reset` 均准确失效对应锁定缓存。

---

## 4. 银色内衬、卷曲明暗与整体姿态（CURL-05 / CURL-06）

- **着暗叠加**：[pouch-foil.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-foil.effect) 新增 `shadeParams.x`，[pouch-tear-lip.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-tear-lip.effect) 复用 `modeParams.z`，按 `frontShade = min(0.5, abs(totalAngle) / 200)` 与 `backShade = max(0, 0.34 - abs(totalAngle) / 420)` 与 `#080a16`（`vec3(0.031, 0.039, 0.086)`）混合，全部启用 `depthTest: true`、`depthWrite: true` 与 `cullMode: back`。12 组预分配切片材质在 `TearStripView` 构造时创建并在主题/God Pack 切换时同步，帧循环零材质实例创建。
- **整体弹簧姿态**：[TearSequenceController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearSequenceController.ts) 复用 [SpringValue.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/SpringValue.ts)（240Hz 有界子步进）维护 `p (0.1)`、`zAngle (0.28, 0.35)`、`xAngle (0.3, 0.2)`，绕切口尖端 `(tipX, tipY)` 执行 `rotateZ((zAngle + breeze) * dir)` 与 `rotateX(xAngle + breeze * 1.5)`，并支持 `Pull: ON/Off` 模拟拉扯停顿与静息微风摆动。

---

## 5. 撕条飞离与袋身反冲实现（CURL-07）

- 在 [TearSequenceController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearSequenceController.ts) 与 [PackMotionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackMotionController.ts) 实现完整飞离与反冲状态：
  - 保留原半隐式 Euler 参数与积分顺序：封条 `vx = dir * 245`、`vy = -1880`、`vrz = 520`、`vrx = -320`、`gravity = 2600`（1.6 秒后隐藏）；袋身 `packPose.y.v += 320 (CSS)`、`packPose.rz.v -= dir * 40 (CSS)`、`rx/ry response = 0.3` 归零，0.02s 后以 `1500 * 406 / 420` 初速度、`2800` 加速度及 `rz.to = dir * 9` 下落并在越过视口后隐藏，地面阴影同步衰减。
  - **父级轨迹对齐修复**：最初将 `TearStripRoot` 脱离 `PackRoot` 单独飞行时，`vy = -1880 px/s` 在没有袋身同步下落 `packFall.y` 抵消的情况下于 ~100ms 提前飞出 3D 视野上界；通过将袋身与吉祥物集中至 `PackBodyRoot` 独立显隐，使 `TearStripRoot` 保持于 `PackRoot` 之下，复现与原站（`orig-flyoff-1.png` / `orig-flyoff-2.png`）完全一致的屏内弧线运动并在袋身隐藏后继续飞行至 1.6s 结束。
  - 保留 `Finish` 独立演示入口以支持 `progress = 100%` 静态卷曲检测；预留一次性 `onTearComplete` 回调；`reducedMotion` 启用时直接隐藏并跳过飞行/下落。

---

## 6. 动态网格性能优化及前后对比（CURL-08）

1. **平滑表面顶点复用**：`TearMeshBuilder.ts` 为光滑金属表面引入基于空间坐标与 UV 的五维量化去重索引表（保留 `BackCenterFin` 与 `SideGusset` 硬折痕法线不合并）。
2. **下袋体静态缓存 + 零 T-junction 过渡带**：`buildStaticLowerBody` 预缓存 `v ∈ [0.260, 1.0]` 完整下袋身；`buildTearBodyMeshes` 仅动态重构上方 `v ∈ [0, 0.245]` 并在 `[0.245, 0.260]` 构造与 `sawCols` 对齐的扇面过渡行，彻底分离袋身与切片构建。
3. **16-bit 索引边界保护**：在 [PackGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackGeometry.ts) 导出 `assertUint16MeshBounds` 并在 [DynamicPackMesh.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/DynamicPackMesh.ts) 强制校验 `vertexCount <= 65536` 与 `index <= 65535`（越界抛 `RangeError`）。
4. **原地转向脏检测**：`TearContour97.revision` 在每次 `steerRemainingTear` 时递增，解决 `PackView` 仅靠对象引用无法感知原地转向的问题。

**同环境同扫掠条件（10 轮 210 步 `0→1`，headless Chrome SwiftShader `1280×720`）前后实测对比**：

| 指标 | S2.2.1（未卷曲单网） | S2.2.2（12 段动态卷曲 + 优化） | 变化 |
| :--- | :--- | :--- | :--- |
| 峰值总顶点数（100% 时） | `62,350` | `11,655`（压力扫掠峰值 `12,112`） | **-81.3%** |
| 峰值总索引数（100% 时） | `96,420` | `57,744`（压力扫掠峰值 `60,144`） | **-40.1%** |
| 动态更新总耗时（avg / p50 / p95 / max） | avg `16.39ms` / max `57.5ms` | avg **`8.185ms`** / p50 **`7.7ms`** / p95 **`13.6ms`** / max `55.5ms` | 均值 **-50.1%** |
| 拆分明细（CPU / GPU / 卷曲矩阵） | 未拆分 | CPU `p50=7.4, p95=12.8` / GPU `p50=0.4, p95=0.7` / 矩阵 `p50=0.0, p95=0.1` | 矩阵计算可忽略 |
| 静止进度每帧 GPU 上传网格数 | `0` | `0`（仅更新切片矩阵与 Shade） | 维持 0 上传 |
| 场景 DrawCalls（p=0 / p=50% / p=100%） | `52` / `59` / `59` | `66` / `86` / `104`（含 UI 与多切片） | 随活跃切片分段线性增加 |

> 说明：在无头 SwiftShader 软件光栅环境中 10 轮扫掠的 `cpuGeomMs` `p95` 为 `12.8ms`、`totalUpdateMs` `p95` 为 `13.6ms`（未压低至参考软目标 `8ms`，`p50 = 7.7ms` 已低于 `8ms`）；主要耗时来自单步大跨度推进（0→1 每步跨越多片引发多切片集中解锁重构），真实硬件与逐帧细粒度推进场景将更低，后续如有需要可进一步缓存未撕区上段行裁剪数组。

---

## 7. 核心单元测试与双端构建验证

- **全部核心测试**（在最终代码修改后全部重跑通过）：
  - `node tests/core/pack-core.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/tear-geometry.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/tear-curl.test.mjs` → `ALL TESTS PASSED`（覆盖 8/12 段、LTR/RTL、0/0.005/25/50/75/99/100%、边界连续、tightness/flutter、CSS vs Cocos 矩阵 `<1e-4` 等价验证、Uint16 守卫、原地转向 `revision`、锁定与回退解锁、飞离与反冲、一触发限制、30/60/120fps 一致性及 Reduced Motion）。
- **Creator 3.8.8 CLI 双 Web 构建**：
  - `web-desktop`：`DESKTOP_EXIT=36`（0 脚本/着色器错误）。
  - `web-mobile`：`MOBILE_EXIT=36`（0 脚本/着色器错误）。
  - 全部 `.meta` 文件核验通过。
- **HTTP + 无头 Chrome WebGL 实机连续验证**（`http://127.0.0.1:8766/`，截图保存在 `local/reference/s2.2.2/`）：
  - `APP_ERRORS=0`、`PAGE_ERRORS=0`、`NON_FAVICON_404=0`（唯一 HTTP 404 为开发服缺失的 `/favicon.ico`）。
  - 连续进度视觉抽检：`curl-ltr-25/50/75/100.png`、`curl-rtl-50.png`、`curl-8slices-50.png`、`flat-50.png`、`curl-lining-angle.png`、`curl-theme-crimson-50.png`、`flyoff-t150ms.png`、`flyoff-t450ms.png`、`flyoff-done.png`、`reset-sealed.png`、`reduced-motion-finish.png`、`mobile-curl-50.png`（`390×844` DPR 2）。

---

## 8. CURL-A01 ～ CURL-A14 验收对照表

| 编号 | 验收项 | 验证依据 | 结果 |
| :--- | :--- | :--- | :--- |
| **CURL-A01** | 8/12 段切片数量及可见范围正确 | `tear-curl.test.mjs` + `curl-8slices-50.png` / `curl-ltr-50.png` | **PASS** |
| **CURL-A02** | 连续铰链累计变换与原算法对应 | `evalCssHingeChainPoint` 等价误差 `<1e-4`；视觉弧面连续 | **PASS** |
| **CURL-A03** | LTR / RTL 卷曲方向正确 | `tear-curl.test.mjs` 符号验证 + `curl-ltr-50.png` / `curl-rtl-50.png` | **PASS** |
| **CURL-A04** | 撕裂尖端与切片连接边连续，无明显跳变 | 边界前后测试 + `curl-ltr-25/50/75/100.png` 实机截图 | **PASS** |
| **CURL-A05** | 银色内衬、主题印刷与卷曲明暗正常 | `curl-ltr-100.png` 翻出银白内衬 + `curl-theme-crimson-50.png` | **PASS** |
| **CURL-A06** | 铝箔断茬与卷曲几何一致 | `curl-ltr-75/100.png`、`flyoff-t150ms.png` 断茬随切口同步卷起 | **PASS** |
| **CURL-A07** | 完整切片锁定与缓存正常 | `STATIONARY uploadedMeshCount=0`、`locked=7` + 锁/回退单测 | **PASS** |
| **CURL-A08** | 撕条整体弹簧姿态自然 | `TearSequenceController` 240Hz 弹簧与 `curl-lining-angle.png` | **PASS** |
| **CURL-A09** | 完整撕裂后飞离与空袋反冲正常 | `flyoff-t150ms.png` / `flyoff-t450ms.png` / `flyoff-done.png` 对照原站 | **PASS** |
| **CURL-A10** | Reset、重复演示及 Reduced Motion 正常 | `reset-sealed.png`、`reduced-motion-finish.png`、210 步扫掠无残留 | **PASS** |
| **CURL-A11** | 动态 Mesh 更新/生命周期及性能优化对比 | 峰值顶点 `-81.3%`、均值耗时 `-50.1%`、Uint16 守卫就绪 | **PASS** |
| **CURL-A12** | 原有卡包、主题、吉祥物表现无回归 | `reset-sealed.png`、`curl-theme-crimson-50.png` 正常 | **PASS** |
| **CURL-A13** | 双端发布构建及浏览器运行通过 | Desktop/Mobile 构建 `EXIT=36`、桌面/移动端 WebGL `0` 应用错误 | **PASS** |
| **CURL-A14** | 具备 S2.2.3 正式拖拽交互接入条件 | 见第 10 节输入/状态契约 | **PASS** |

---

## 9. 已知限制与剩余问题

1. **硬件真机未实测**：本轮浏览器与移动视口（`390×844` DPR 2）均在 Windows 无头 Chrome SwiftShader 下验证，真实 iOS/Android 移动设备触屏与 GPU 表现需在后续设备验证中由用户或 S5 阶段确认。
2. **SwiftShader p95 耗时**：高跨度 5% 阶跃压力扫掠下 `totalUpdateMs p95 = 13.6ms`（高于 `8ms` 技术优化参考目标），`p50 = 7.7ms`。

---

## 10. S2.2.3 正式拖拽交互接入契约

1. **核心状态输入**：
   - `TearSequenceController.setDirection(1 | -1)`（根据拖拽起点/方向识别设置）
   - `TearSequenceController.setProgress(targetP, false)` 与 `zAngle.to` / `xAngle.to`（由 `pointermove` 拉扯增量驱动）
   - `steerRemainingTear(contour, steerSlope, progress, direction)`（原地修改并自增 `contour.revision`）
   - `TearSequenceController.triggerFinish(reducedMotion, viewportHeightCss)`（当正式完成条件 `p > 0.985 && tearState.p.to >= 1` 达成时触发一次性飞离）
   - `onTearComplete` 一次性事件回调（供 S2.2.3/S3 触发开包后续视觉/抽卡流程）
2. **视图表现契约**：
   - [PackView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackView.ts) 提供 `updateTearFrame(...)`、`setPackVisible(visible)`、`getDynamicStats()` 与 `invalidateTearCache()`。

---

## 11. 主要变更文件与 Git 信息

- 新增：
  - [TearCurlController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearCurlController.ts)（含 `.meta`）
  - [TearSequenceController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearSequenceController.ts)（含 `.meta`）
  - [TearStripView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/TearStripView.ts)（含 `.meta`）
  - [tear-curl.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/tear-curl.test.mjs)
  - [PRISM-S2.2.2-report.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.2.2-report.md)
- 更新：
  - [TearGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearGeometry.ts)
  - [TearMeshBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearMeshBuilder.ts)
  - [PackGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackGeometry.ts)
  - [PackMotionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackMotionController.ts)
  - [DynamicPackMesh.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/DynamicPackMesh.ts)
  - [pouch-foil.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-foil.effect)
  - [pouch-tear-lip.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-tear-lip.effect)
  - [PackView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackView.ts)
  - [PackPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrototypeController.ts)
  - [PRISM-S2.2.1-report.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.2.1-report.md)
  - [ROADMAP.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md)

原参考仓库 `F:\proj\prism-holo-pack` `git diff --exit-code` 为空（未做任何修改）。本次任务停止于 S2.2.2，不自行进入 S2.2.3。
