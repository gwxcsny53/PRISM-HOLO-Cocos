# PRISM-S2.2.3 · 完整卡包撕裂交互开发报告

日期：2026-12-03（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`21a99750a2699b0ea461b8444d990245b7d8c9c1`

---

## 1. 原项目源码与视觉依据

- **参考源码依据**（`F:\proj\prism-holo-pack`，只读）：
  - `src/main.js:263-338` & `src/styles.css:845-955, 1028-1060`：吉祥物表情贴图、`> <` 闭眼与 wavy 嘴巴、青色汗滴与微小颤抖（`.pack.wincing` / `.pack.tearing`）、眨眼抑制。
  - `src/main.js:1698-1777`：`triggerPackBurst` 完整撕裂后一次性触发流程与状态切换、斜向摆动与反冲参数。
  - `src/main.js:1816-1968`：`.grab-zone`（`inset: -24px -16px -8px; border-radius: 14px`）指针按下/移动/释放、`setPointerCapture`、`enter` 入场中断、6px 拖拽判定、8px 且 `|dx| >= 0.5|dy|` 水平撕裂判定、方向锁定、单调 `tearState.p.to` 推进与续撕、垂直拉扯阻尼 `tug` 与 `squeezeSpring`、54% 松手自动完成阈值、点击直接开包、拖拽后合成 `click` 抑制、`blur`/`pointercancel`/`lostpointercapture` 清理及键盘（`Enter`/`Space`）触发。
  - `src/main.js:2017-2132, 2173`：主循环内 `tearState.p.x > 0.985 && tearState.p.to >= 1` 触发完整飞离、拖拽阻尼（`0.25`）对三维倾斜的抑制、拖拽期间静止轻微扭动（idle nudge）抑制。
- **视觉参考媒体**（保存在 Git 忽略目录 `local/reference/s2.2.3/`，未上传仓库）：
  - 原站实时截取 `orig-tug-vertical.png`、`orig-tear-wince.png`、`orig-release-under54.png`、`orig-release-over54.png`、`orig-click-open.png`，对照纵向拉扯拉伸、横向撕裂挤扁与咬牙流汗表情、不足 54% 恢复微笑、超过 54% 自动飞离与单击开包效果。

---

## 2. 命中区域与统一 Web Pointer 输入（INT-01 / INT-02）

- **3D 射线命中区域扩展**（[PackPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrototypeController.ts)）：
  - 通过 `mainCamera.screenPointToRay`（左下角原点、相机渲染缓冲像素尺寸 `cam.camera.width` / `cam.camera.height`）投射射线至卡包局部平面的包围区，并将屏幕空间向四周扩展映射至原站 `.grab-zone` 同等余量（左/右 `16px`、上 `24px`、下 `8px`），确保静态、倾斜与部分撕裂状态下均能精准命中，且不干扰右上角与调试面板 UI 按钮点击（`isClientPointOverUi` 先行拦截）。
- **单一 Web Pointer + Pointer Capture 适配器**：
  - 统一绑定 Canvas `pointerdown` / `lostpointercapture` / `click` / `keydown` 与 Window `pointermove` / `pointerup` / `pointercancel` / `blur` 与 `documentElement.pointerleave`，设置 `canvas.style.touchAction = 'none'` 与可聚焦 `tabIndex`。
  - 使用原生 `setPointerCapture(e.pointerId)`，使拖出卡包或浏览器 Canvas 边界后仍持续追踪并顺利完成撕裂（`Case 8` 拖出右边界外 `160px` 实测通过）。

---

## 3. 核心交互状态机与动作手势规则（INT-03 / INT-04 / INT-05）

在纯 TypeScript 模块 [TearInteractionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearInteractionController.ts)（零 `cc`/`DOM`/`window` 依赖）与 [TearSequenceController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearSequenceController.ts) 中完整移植：
- **阶段门控与入场打断**：在 `enter` / `idle` 阶段允许抓取；抓取 `enter` 中卡包时调用 `motion.interruptIntroForGrab()` 立即同步姿态并切换至 `idle`；开包进入 `open` 阶段后不再响应重复拖拽或点击。
- **双阈值手势识别与方向锁定**：
  - 移动距离达到 `6px` 置位 `dragMoved = true`；水平位移达到 `8px` 且 `|dx| >= 0.5 * |dy|` 时锁定撕裂方向（`direction = 1` LTR 或 `-1` RTL），同一次拖拽内锁定方向不变，纵向拖动超过阈值产生阻尼拉扯而不推进 `p.to`。
  - 使用原站 `0.62 * packWidth` 撕裂跨度计算进度，结合动态插值 `tearState.p.x` 作为 `steerRemainingTear` 的起点推进撕裂路径，松手后保留进度，支持再次抓取并按 `abs(dx)` 继续拉扯推进（`INT-05`）。
- **54% 松手规则与单击/键盘开包**：
  - 松手时若已开启水平撕裂且 `p.to >= 0.54`（`54%`），自动设定 `p.to = 1` 触发完整撕开；不足 `54%` 时停止推进、清空挤扁目标并恢复吉祥物常态表情。
  - 有效点击（未发生 `dragMoved` 且非拖拽后合成 `click`）或键盘 `Enter`/`Space` 在 `idle` 状态直接启动自动开包（`isKeyboard` 或非拖拽快速点按）。
  - 拖拽结束后通过 `didDragMove` 锁存与 `lastDragEndMs`（180ms 窗口）精确抑制紧随 `pointerup` 产生的合成 `click`，避免拖拽不足 54% 松手时误触开包；松手在包外后超过窗口会清除锁存，不吞掉用户下一次真实点击。
- **爆裂完成与一次性回调**：
  - 主循环每帧通过 `checkAutoBurst` 检测 `p.x > 0.985 && p.to >= 1`，切换 `stageState = 'open'`、执行 `triggerFinish` 飞离与反冲下落，并保证 `onPackOpened` 在每次完整开包时仅触发一次。

---

## 4. 挤扁回弹、纵向拉扯、三维阻尼与单 Quad 咬牙流汗（INT-06 / INT-07）

- **运动动力学扩展**（[PackMotionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackMotionController.ts)）：
  - 新增 `squeezeSpring = new SpringValue(0, 0.3, 0.45)` 与纵向阻力位移 `computeVerticalTugCss`，驱动根节点三维非等比缩放 `scale = [1 + 0.03 * sq, 1 - 0.06 * sq, 1]`。
  - 拖拽移动时施加油门阻尼 `dragDamp = dragMoved ? 0.25 : 1` 抑制过度倾斜；撕裂与完整打开期间抑制自动眨眼与闲置轻微扭动（`idleNudge`）；切入拖撕时叠加 `idleNudgeZAngleKick = 115` 瞬时角动量。
- **单 Quad 吉祥物咬牙流汗 Shader 合成**（[PackPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrintBuilder.ts)、[pouch-mascot.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-mascot.effect)、[PackView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackView.ts)）：
  - 在 `PackPrintBuilder` 启动期一次性生成 `ouchTexture`（`> <` 闭眼与 wavy `~` 嘴型叠加）与 `sweatTexture`（高光青色汗滴），避免帧内分配。
  - 保留 S2.1.1 通过验收的单 Quad 四层 Alpha 合成架构：同一 Fragment Shader 内通过 `winceParams`（`winceWeight`、`shakeX`、`sweatAlpha`、`sweatPhase`）平滑切换微笑眼睛/嘴巴与咬牙流汗形态，无多透明网格深度排序穿帮风险。

---

## 5. 切片局部顶点版本号缓存与正式模式默认态（INT-08 / INT-09）

- **局部顶点版本缓存**（[TearGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearGeometry.ts)、[TearStripView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/TearStripView.ts)）：
  - `TearContour97` 新增长度 97 的 `vertexRevisions` 与 `globalRevision`；`steerRemainingTear` 仅将本次发生转向修正的局部顶点写入最新 `revision`，未触及的前序顶点版本号保持不变。
  - `TearStripView` 使用 `getMaxVertexRevisionInRange` 与 `shouldRebuildTearSlice` 对每条可见切片独立判断，未受后续转向影响且已锁定的切片不触发 `rebuild` 与 GPU 重新上传。
  - `PackPrototypeController` 在 `onWindowPointerMove` 内置 `tearDirty = true`，在 `update` 中每帧合并重建网格一次，防止高刷新率指针事件导致同帧重复重构。
- **正式模式与调试隔离**：
  - 默认以正式交互模式启动（`Debug: OFF`，隐藏 `ControlsDock` 调试按钮栏），画面简洁呈现右上角 `New Pack` 与 `Debug: OFF` 切换按钮，支持按需展开全部调试控制，并将完整状态字段与只读评测回调暴露至 `__PRISM_PACK_DEBUG__`。

---

## 6. 测试、构建与浏览器实测证据

### 6.1 核心单元测试（全部在最终状态重跑通过）

- `node tests/core/pack-core.test.mjs` → `pack-core.test.mjs: ALL TESTS PASSED`
- `node tests/core/tear-geometry.test.mjs` → `tear-geometry.test.mjs: ALL TESTS PASSED`
- `node tests/core/tear-curl.test.mjs` → `tear-curl.test.mjs: ALL TESTS PASSED`
- `node tests/core/tear-interaction.test.mjs` → `tear-interaction.test.mjs: ALL TESTS PASSED`（覆盖入场打断、6px/8px 阈值、方向锁定、单调推进、续撕、54% 阈值、单击与合成 `click` 抑制、键盘、`pointercancel`/`lostpointercapture`/`blur`、`checkAutoBurst`、一次性 `onPackOpened`、`squeezeSpring`、局部切片 `vertexRevisions` 增量缓存等核心规则）

### 6.2 Cocos Creator 3.8.8 CLI 双 Web 发布构建

- `web-desktop` 构建：`DESKTOP_EXIT=36`（耗时 `10.799s`，零脚本/着色器错误，日志 `local/build-logs/build-desktop-s223.out.log`）。
- `web-mobile` 构建：`MOBILE_EXIT=36`（耗时 `9.561s`，零脚本/着色器错误，日志 `local/build-logs/build-mobile-s223.out.log`）。
- 资产 `.meta` 检查：`TearInteractionController.ts.meta` 已自动生成并保留。

### 6.3 真实 HTTP + 无头 Chrome WebGL 鼠标/触摸/键盘交互验证

通过本地 HTTP 服务（`http://127.0.0.1:8766`）运行 `verify-s223.mjs`（主用例）与 `verify-s223-extra.mjs`（回调、键盘与 `Debug` 开关补充校验），运行期间 `APP_ERRORS=0`、`PAGE_ERRORS=0`、`NON_FAVICON_404=0`：

- **桌面端交互实测**（`1280×720`）：
  - 默认正式模式：`debugPanelVisible = false`；扩展命中区测试（中心、`top - 12px` 均命中，包外 `-80px` 拒绝对齐）。
  - 纵向拉扯（`cocos-s223-tug-vertical.png`）：`dragMoved = true`、`pTo = 0`、`verticalTugCss = 60.94`、`squeezeX = -0.6889`、`packScale = [0.9793, 1.0413, 1]`、`feedback.tugging = true`。
  - 横向 36% LTR 拖撕（`cocos-s223-tear-wince.png`）：`pTo = 0.36`、`pX = 0.35999`、`direction = 1`、`feedback = { tugging: false, tearing: true, wincing: true, autoCompleting: false }`、`squeezeX = 0.9976`、`packScale = [1.0299, 0.9401, 1]`，实机视觉可见 `> <` 闭眼、`~` 嘴、青色汗滴与封条卷曲。
  - 不足 54% 松手（`cocos-s223-release-under54.png`）：保持 `pTo = 0.36`、`stageState = 'idle'`、`wincing = false` 恢复微笑、`squeezeX` 回弹至 `-0.0126`、`completeCount = 0`。
  - 二次抓取越过 54% 松手（`cocos-s223-release-over54-flyoff.png`）：松手自动补全至 `pTo = 1`、`stageState = 'open'`、`completeCount = 1`，触发撕条飞离与空袋反冲隐藏。
  - RTL 反向拖撕（`cocos-s223-rtl-drag.png`）与中途 `blur` 清理：`pTo = 0.4`、`direction = -1` 实时渲染正常，`blur` 后自动结束拖拽（`isDragging = false`、`pointerId = null`、`wincing = false`）。
  - 拖拽外延出 Canvas 右边界外 `160px`（`Case 8`）仍通过 Pointer Capture 稳定完赛。
  - 直接单击（`cocos-s223-click-open.png`）、`Enter` 与 `Space` 键开包均正常进入 `open`，且 `setOnPackOpened` 每次完整开包严格触发 `1` 次、开包后追加点击不再重复回调（`afterClickCb: 1, afterExtraCb: 1, afterEnterCb: 2, afterSpaceCb: 3`）。
  - `Debug: OFF` 按钮点击切换实测 `dbgOn: true -> dbgOff: false`。
  - `reducedMotion = true` 点击直接完成开包且跳过飞行/反冲（`packVisible = false, isFlying = false`）。
- **连续拖拽性能遥测**（`24` 帧采样，无头 Chrome SwiftShader 软件光栅环境）：
  - `cpuGeomMs`：`min = 3.8ms` / `p50 = 7.3ms` / `p95 = 8.8ms` / `max = 14.8ms` / `avg = 7.45ms`
  - `gpuUploadMs`：`min = 0.3ms` / `p50 = 0.4ms` / `p95 = 0.5ms` / `max = 0.9ms` / `avg = 0.42ms`
  - `avgFrameMs`：`avg = 34.06ms`（SwiftShader 软件光栅受限于 ~30fps） / `avgUploadedMeshes = 10`
- **移动端触摸验证**（`web-mobile` `390×844` DPR 2，`cocos-s223-mobile-touch.png`）：
  - 真实 `touchStart` + `touchMove` 单次连续拖动实现 `pTo = 0.49412`、`direction = 1`、`wincing = true`、`squeezeX = 1.0002`、`packScale = [1.0300, 0.9400, 1]`，画面布局与顶部按钮无裁切、无报错。

---

## 7. INT-A01 ～ INT-A16 验收对照表

| 编号 | 验收项 | 验证依据 | 结果 |
| :--- | :--- | :--- | :--- |
| **INT-A01** | 扩展 `.grab-zone` 3D 射线命中且 UI 按钮不穿透 | `hitTestClientPoint`（包内/上边 `+12px`/包外 `-80px`）+ `Debug` 点击切换 | **PASS** |
| **INT-A02** | 单一 Web Pointer 适配与 Pointer Capture 出界追踪 | `Case 8` 拖出右边界 `160px` 完成开包 | **PASS** |
| **INT-A03** | 入场动画打断并平滑过渡至拖拽 | `tear-interaction.test.mjs` + `interruptIntroForGrab` | **PASS** |
| **INT-A04** | 6px 拖拽判定与 8px / `0.5|dy|` 水平阈值 | `tear-interaction.test.mjs` + `tugState` / `winceState` | **PASS** |
| **INT-A05** | LTR / RTL 方向锁定与 `steerRemainingTear` 转向 | `cocos-s223-tear-wince.png` / `cocos-s223-rtl-drag.png` + 单测 | **PASS** |
| **INT-A06** | 松手保留进度与再次抓取 `abs(dx)` 续撕 | `relUnder54` → 二次抓取续撕 → `relOver54` | **PASS** |
| **INT-A07** | 54% 自动完成松手阈值规则 | `relUnder54 (36%)` 停留，`>=54%` 松手自动 `pTo = 1` | **PASS** |
| **INT-A08** | 单击开包与拖拽后合成 `click` 抑制 | `clickOpen`、`afterClickCb = 1`、`tear-interaction.test.mjs` | **PASS** |
| **INT-A09** | `pointercancel`/`lostpointercapture`/`blur` 与键盘 `Enter`/`Space` | `blurState` 干净重置 + `verify-s223-extra.mjs` `Enter`/`Space` | **PASS** |
| **INT-A10** | `p.x > 0.985 && p.to >= 1` 爆裂飞离与一次性回调 | `afterExtraCb = 1` + `tear-interaction.test.mjs` | **PASS** |
| **INT-A11** | 纵向拉扯位移与 `squeezeSpring` 挤扁缩放 | `tugState (60.94)` + `winceState (squeezeX=0.9976)` | **PASS** |
| **INT-A12** | 单 Quad 吉祥物咬牙闭眼/wavy 嘴/青色汗滴与 Blink 抑制 | `cocos-s223-tear-wince.png` / `cocos-s223-mobile-touch.png` | **PASS** |
| **INT-A13** | 切片局部顶点版本缓存与每帧合并网格重建 | `shouldRebuildTearSlice` 单测 + 连续拖拽 `DRAG_PERF` | **PASS** |
| **INT-A14** | 正式模式默认隐藏 Debug Dock 并可点击切换 | 默认 `debugPanelVisible = false`，点击后 `true -> false` | **PASS** |
| **INT-A15** | 核心测试与 Creator 双端构建全通过 | 4 套 Node 单测全通过 + Desktop/Mobile `EXIT=36` | **PASS** |
| **INT-A16** | Web Desktop 与 Web Mobile 浏览器实时交互零错误 | `APP_ERRORS=0`、`PAGE_ERRORS=0`、`NON_FAVICON_404=0` | **PASS** |

---

## 8. 已知限制

1. **真实物理触屏设备未实测**：本轮 `web-mobile` 触摸拖拽与性能测试均在 Windows 无头 Chrome SwiftShader 软件光栅 + `390×844`（DPR 2）触摸模拟下完成，尚未在真机 iOS/Android Safari 与物理触摸屏上实机操作体验。
2. **SwiftShader 帧耗时**：在软件光栅无头环境下拖撕时 `avgFrameMs = 34.06ms`（~30fps 渲染管线），`cpuGeomMs p95 = 8.8ms` / `p50 = 7.3ms`，真机 GPU 表现待实际设备与用户验收确认。

---

## 9. 主要变更文件

- 新增：
  - [TearInteractionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearInteractionController.ts)（含 `.meta`）
  - [tear-interaction.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/tear-interaction.test.mjs)
  - [PRISM-S2.2.3-report.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.2.3-report.md)
- 更新：
  - [TearGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearGeometry.ts)
  - [PackMotionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackMotionController.ts)
  - [TearSequenceController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearSequenceController.ts)
  - [PackPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrintBuilder.ts)
  - [pouch-mascot.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-mascot.effect)
  - [PackView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackView.ts)
  - [TearStripView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/TearStripView.ts)
  - [PackPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrototypeController.ts)
  - [ROADMAP.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md)

原参考仓库 `F:\proj\prism-holo-pack` `git diff --exit-code` 为空（未做任何修改）。本次任务停止于 S2.2.3，不提前实现后续抽卡、卡牌或粒子/音效阶段。
