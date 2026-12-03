# PRISM-S2.2.3.1 · 卡包手势误触修复报告

日期：2026-12-03（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`dc6f38b32a93e7ab8b36392074f8005620e8bffb`

---

## 1. 误触根因分析与事件日志复现

### 1.1 根因定位

在基线提交 `dc6f38b` 中，[PackPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrototypeController.ts) 存在两处叠加缺陷：
1. **手势归属缺失（`onCanvasClick` 与时间窗口竞态）**：`onCanvasPointerDown` 检查起点未命中后未记录该次无效手势；浏览器在同一 `GameCanvas` 上完成 `pointerdown(包外) -> pointermove(进入包内) -> pointerup(包内)` 后仍会合成 `click` 事件，`onCanvasClick` 仅凭当下坐标 `hitTestPack(e.clientX, e.clientY)` 与 180ms 的 `lastDragEndMs` 窗口判定有效，导致空白处划入卡包松手直接触发 `TearInteractionController.onClick` 自动拆封。
2. **命中范围过宽**：旧 `hitTestPack` 沿用原站 `.grab-zone` 扩展边距（左/右 `+16px`、上 `+24px`、下 `+8px`），且在已撕开区域保留整矩形外包框，允许明显空白边缘命中。

### 1.2 真实浏览器复现对照日志

无头 Chrome CDP 在基线 build（`dc6f38b`）与修复后 build 上执行完全相同的误触手势：**卡包左侧空白 `x ≈ bounds.left - 80` 按下 → 水平拖入卡包中心 `x ≈ bounds.centerX` → 松手**，真实捕获的 DOM 事件链对比如下（完整原始日志存于 Git 忽略目录 `local/reference/s2.2.3.1/before-repro-log.json` 与 `after-repro-log.json`）：

- **修复前（`before-repro-log.json`，基线 `dc6f38b`）**：
  - `t=6128.1ms` `canvas pointerdown` `(401.9, 558.8)` → `hitPack: false`, `isDragging: false`, `pTo: 0`
  - `t=6621.6ms..7228.8ms` `window pointermove` 进入卡包 `(474.8..645.0, 558.8)` → `hitPack: true`, `isDragging: false`, `pTo: 0`
  - `t=7586.8ms` `window pointerup` `(645.0, 558.8)` → `hitPack: true`, `isDragging: false`, `pTo: 0`
  - `t=7587.3ms` **`canvas click`** `(645.0, 558.0)` → `hitPack: true`, **`pTo: 1`（误触发自动拆封，最终 `stageState: "open"`, `completeCount: 1`）**
  - 另实测基线包左侧 `-10px` 空白处 `edgeHitBeforeAtLeftMinus10px: true`。

- **修复后（`after-repro-log.json`）**：
  - `t=5681.3ms` `canvas pointerdown` `(396.9, 558.7)` → `hitPack: false`, `isDragging: false`, `pTo: 0`, `openCbCount: 0`
  - `t=5824.7ms..6025.5ms` `window pointermove` 进入卡包 `(496.3..645.3, 558.7)` → `hitPack: true`, `isDragging: false`, `pTo: 0`, `openCbCount: 0`
  - `t=6049.8ms` `window pointerup` `(645.3, 558.7)` → `hitPack: true`, `isDragging: false`, `pTo: 0`, `openCbCount: 0`
  - `t=6050.1ms` **`canvas click`** `(645.0, 558.0)` → 已被忽略，**`pTo: 0`, `openCbCount: 0`, `stageState: "idle"`**。

---

## 2. 修复方案实现（FIX-01 ～ FIX-03）

### 2.1 FIX-01：完整指针手势生命周期与归属绑定

1. **纯 TS 状态机重构**（[TearInteractionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearInteractionController.ts)）：
   - 新增 `PointerGestureRecord`（记录 `pointerId`、`pointerType`、`hitPack`、`sessionStarted`、`startX/Y`、`moved`、`canceled`、`endedNormally`、`clickConsumed`）并维护按指针 ID 索引的 `gestures` 映射表。
   - 仅当主按键 `button === 0`、无活跃会话且 `hitPack === true` 时建立拖拽会话（`sessionStarted = true`）；起点在包外的手势或第二指并发触控仅以 `sessionStarted = false` 记录，在移动、抬起或取消时绝不建立会话、绝不继承首指资格、绝不触发拆封。
   - 移除 180ms 时间窗口锁存与外部 `onClick` 入口，直接在合法 `endDrag(pointerId, 'up', motion, endHitPack)` 路径处理未移动点击：必须同时满足 `endHitPack && record.hitPack && record.sessionStarted && !record.canceled && !record.clickConsumed && stageState === 'idle'` 且一次性置位 `clickConsumed = true`。
   - `pointercancel`、`lostpointercapture`、`blur`、`reset` 与 `checkAutoBurst` 均清理会话并置无效/消费标记，杜绝异常中断后残留点击资格；另保留独立仅限键盘触发的 `onKeyboardActivate(motion)`（由 `Enter` / `Space` 调用）。
2. **Cocos 输入适配层清理**（[PackPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrototypeController.ts)）：
   - 移除 `onCanvasClick`、`lastDragEndMs` 及 Canvas `click` 监听。
   - `onCanvasPointerDown` 仅在 `onPointerDown(..., hit)` 返回 `true` 时调用 `cancelAutoDemo()` 与 `setPointerCapture`。
   - `onWindowPointerUp` 实时计算 `endHit` 并调用 `endDrag(e.pointerId, 'up', this.motion, endHit)`；`onDisable()` 与 `resetTear()` 调用 `this.tearInteraction.reset()` 清空旧指针跟踪。

### 2.2 FIX-02：收紧命中范围、扣除撕离空白与可选 Debug 覆盖层

1. **零外扩严格局部命中**（`isLocalPackPointHit`）：
   - 默认参数 `STRICT_PACK_HIT_PADDING = { padX: 0, padTop: 0, padBot: 0 }`（鼠标与触摸一致）。
   - `hitTestPack` 通过 `packView.root.worldMatrix` 求逆变换射线并与包体局部 `z = 0` 平面求交，自动跟随当前移动、三维倾斜及挤压缩放姿态；`getPackGrabClientBounds` 同步投影 4 个角点计算实景包围框。
   - 当 `tearProgress > 1e-3` 时，针对已撕离横向区间（LTR `u < p` 或 RTL `u > 1 - p`）查询 `tearYAt` 折线高度 `vCut`，若命中点位于 `v < vCut` 的已移除空白区域则拒绝命中（同时保留完整其余袋身与未撕封口可抓取）。
2. **可选 Debug 命中区域可视化**：
   - 新增 `HitAreaDebugOverlay`（`Graphics` 组件）及调试面板开关 `Hit: OFF/ON`（默认关闭，仅在展开 Debug Dock 后可见），可实时绘制严格贴合当前包体倾斜姿态与锯齿缺口的投影多边形（已由 `hitbox-debug-overlay.png` 验证贴合）。

### 2.3 FIX-03：已验收玩法与参数保留

未修改 `6px` 拖拽阈值、`8px` 横向阈值、`0.5` 横纵比、`0.85 * packWidth` 撕裂距离计算、方向锁定、单调进度、54% 松手规则、多次续撕、完整拆封阈值、咬牙流汗与挤扁/8或12段卷曲/飞离动画。本次唯一有意偏离原站之处即正式模式取消外部 `.grab-zone` 额外边距（`padX = padTop = padBot = 0`）。

---

## 3. HIT-01 ～ HIT-15 双端实测验收矩阵

通过本地 HTTP 服务（`http://127.0.0.1:8766`）运行 `verify-s2231.mjs`，分别在 **Web Desktop（`1280×720` 真实鼠标/键盘）** 与 **Web Mobile（`390×844` DPR 2 真实触摸仿真）** 上逐项执行，所有无效手势均校验 `isDragging === false`、`pTo` 不变、`feedback.tearing === false`、`feedback.autoCompleting === false`、`openCbCount` 不变：

| 编号 | 测试场景 | Web Desktop 实测 | Web Mobile 实测 | 结论 |
| :--- | :--- | :--- | :--- | :--- |
| **HIT-01** | 卡包左侧空白按下并滑入包内松手 | `pTo=0`, `openCb=0`, 未拆封（含日志与截图） | `pTo=0`, `openCb=0`, 未拆封 | **PASS** |
| **HIT-02** | 卡包右侧空白按下并滑入包内松手 | `pTo=0`, `openCb=0`, 未拆封 | `pTo=0`, `openCb=0`, 未拆封 | **PASS** |
| **HIT-03** | 卡包左侧按下横穿整包至右侧松手 | `pTo=0`, `openCb=0`, 未拆封 | `pTo=0`, `openCb=0`, 未拆封 | **PASS** |
| **HIT-04** | 卡包上下空白向包内滑动松手 | 上下均 `pTo=0`, `openCb=0` | 上下均 `pTo=0`, `openCb=0` | **PASS** |
| **HIT-05** | 紧贴卡包四边外 `6~8px` 点击 | 左/右/上/下外侧均 `pTo=0`, `openCb=0` | 左/右外侧均 `pTo=0`, `openCb=0` | **PASS** |
| **HIT-06** | 包内按下并拖出右侧外部 | 正常撕裂完成，`pTo=1`, `openCb=1` | 正常撕裂完成，`pTo=1`, `openCb=3` | **PASS** |
| **HIT-07** | 包内正常点击 | 自动拆封 1 次，二次点击不重触 | 自动拆封 1 次 | **PASS** |
| **HIT-08** | 拖动 `<54%` 松手（含合成 `click`） | 保持进度 `pTo=0.41317`, `openCb` 未变 | 保持进度 `pTo=0.4375`, `openCb=0` | **PASS** |
| **HIT-09** | 续撕超过 `54%` 松手 | 自动完成 `pTo=1`, `openCb +1` | 自动完成 `pTo=1`, `openCb +1` | **PASS** |
| **HIT-10** | 按下后触发 `blur` / `pointercancel` / `touchcancel` | `blur` 与 `pointercancel` 均无残留点击 | `touchCancel` 后 `pTo=0`, `openCb` 未变 | **PASS** |
| **HIT-11** | Reset 后收到旧指针 `move`/`up` | 新包保持 `pTo=0`, 未撕裂/未开包 | 新包保持 `pTo=0`, 未撕裂/未开包 | **PASS** |
| **HIT-12** | 第二根手指介入与随后抬起 | 单元测试覆盖 2 指隔离与不继承 | 真双指 `id:1` 拖动与首指重置后抬起均 `pTo=0` | **PASS** |
| **HIT-13** | 倾斜/悬浮/局部撕裂下动态边界核验 | 倾斜中心命中 `true`、外侧 `-8px` `false` + Debug 贴合图 | 同核核心 `worldMatrix` 射线逻辑 | **PASS** |
| **HIT-14** | 部分撕裂后点击左上已移除空白区 | `hitTest=false`, 点击不拆封（`pTo=0.41317` 不变） | 点击后保留 `pTo=0.4375`, `openCb=0` | **PASS** |
| **HIT-15** | `Enter` / `Space` 键盘开包 | `Enter` 与 `Space` 各唯一触发 1 次拆封 | N/A（桌面键盘路径） | **PASS** |

---

## 4. 构建、单元测试与本地媒体证据

- **核心单元测试（最终状态重跑全部通过）**：
  - `node tests/core/pack-core.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/tear-geometry.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/tear-curl.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/tear-interaction.test.mjs` → `ALL TESTS PASSED`
- **Cocos Creator 3.8.8 CLI 双端构建**：
  - `web-desktop`：`DESKTOP_EXIT=36`（零脚本/着色器错误，日志 `local/build-logs/build-desktop-s2231.out.log`）
  - `web-mobile`：`MOBILE_EXIT=36`（零脚本/着色器错误，日志 `local/build-logs/build-mobile-s2231.out.log`）
- **浏览器错误与已知限制说明**：
  - `pageErrors = 0`、`nonFavicon404 = 0`；无头 Chrome 执行 `Input.dispatchTouchEvent('touchCancel')` 测试 `HIT-10` 时，Chromium `Log.entryAdded` 产生一条引擎内置 `touchcancel` 调用 `preventDefault()` 的常规干预提示（`"Ignored attempt to cancel a touchcancel event with cancelable=false..."`），未导致任何脚本异常或功能失败。
  - 本机未安装 `ffmpeg`，修复前后过程视觉录证以关键帧序列与截图形式保留于 Git 忽略目录 `local/reference/s2.2.3.1/`：`before-frames/`、`before-misclick-open.png`、`after-fix-ignored.png`、`hitbox-debug-overlay.png`、`mobile-after-fix.png`。
  - **未测项**：尚未在物理 iOS/Android 手机真机触屏上实测体验，需后续真机或用户实机操作验收确认。

---

## 5. 主要变更文件

- 更新：
  - [TearInteractionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearInteractionController.ts)
  - [PackPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrototypeController.ts)
  - [tear-interaction.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/tear-interaction.test.mjs)
  - [ROADMAP.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md)
- 新增：
  - [PRISM-S2.2.3.1-report.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.2.3.1-report.md)

原参考仓库 `F:\proj\prism-holo-pack` `git diff --exit-code` 为空（未做任何修改）。本次任务停止于 S2.2.3.1，等待用户实际操作验收，不提前进入 S2.3。
