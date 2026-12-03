# PRISM-S2.1.1 · 吉祥物表情渲染修复报告

日期：2026-12-03（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`bdb10e6ce7ee5252dfb6bb4e000d29805d3451f9`

---

## 1. 吉祥物问题根因（经 Creator 3.8.8 引擎源码核实）

在 S2.1 初版实现中，`MascotShadow`、`MascotBody`、`EyeLeft`、`EyeRight`、`Mouth` 被建为 5 个独立的透明 `MeshRenderer`（均使用 `depthTest = true`、`depthWrite = false`、`AlphaBlend`）。

经核查本机 Cocos Creator 3.8.8 引擎渲染源码：
- **`cocos/rendering/scene-culling.ts:41-46`**：透明渲染对象排序深度取 `Vec3.dot(model.worldBounds.center - camera.position, camera.forward)`。
- **`cocos/rendering/render-queue.ts:44-46`**：`transparentCompareFn` 按 `(a.priority - b.priority) || (a.hash - b.hash) || (b.depth - a.depth) || (a.shaderId - b.shaderId)` 从后向前绘制。

由于 `EyeLeft`（`x ≈ -0.095`）、`EyeRight`（`x ≈ +0.088`）和 `Mouth`（`y ≈ -0.046`）相对 `MascotBody` 的局部 `Z` 偏移仅有 `+0.004`，当卡包绕 Y 轴倾斜超过约 2.5° 或绕 X 轴倾斜超过约 5° 时，局部偏移在相机前向向量上的投影发生反转，导致部分眼睛或嘴部的 `worldBounds.center` 深度大于 `MascotBody` 中心深度。引擎透明排序随之将 `MascotBody` 排在眼睛/嘴部**之后**绘制，在 `depthWrite = false` 条件下用身体贴图直接覆盖五官，产生单眼、双眼或嘴部在鼠标移动/倾斜时神秘消失的问题。

此外，原实现将局部投影偏移直接映射到 `EyeLeft` / `EyeRight` 的 3D 节点平移而未精确按视口投影的卡包中心和显示高度归一化，与原版 `main.js:2057-2062` 瞳孔位移比例存在偏差。

---

## 2. 修复前后的渲染结构

| 维度 | 修复前（S2.1） | 修复后（S2.1.1） |
|---|---|---|
| 角色节点结构 | `MascotRig` 下 5 个子节点：`MascotShadow`、`MascotBody`、`EyeLeft`、`EyeRight`、`Mouth` | 单一节点 `MascotQuad`（1 Mesh + 1 Material + 1 MeshRenderer） |
| 透明排序依赖 | 5 个独立透明渲染器按 `worldBounds.center` 深度逐帧重排 | **零跨节点透明排序竞争**，所有层级在单次 Fragment Pass 内确定性合成 |
| 合成顺序 | 不稳定（随旋转角反转） | 固定顺序：`1. 投影` → `2. 身体(含色相偏移)` → `3. 左眼` → `4. 右眼` → `5. 嘴部` |
| 深度/背面剔除 | `cullMode: none`, `depthTest: true`, `depthWrite: false` | `cullMode: back`, `depthTest: true`, `depthWrite: false`（保留卡包遮挡，杜绝背面/侧面穿透） |
| 运行时 DrawCalls | **40**（桌面/移动均 40） | **36**（桌面/移动均 **36**，减少 4 个 DrawCall） |
| 程序化 Mesh 数 | **6** | **4**（Front, Back, Sides, MascotQuad） |

---

## 3. 具体实现方式

1. **单 Quad 确定性 Alpha 合成 Shader**：[pouch-mascot.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-mascot.effect)
   - 复用现有静态生成贴图 `mainTexture`（`mascot.png`）、`eyeTexture`、`mouthTexture`（不每帧重建纹理）。
   - Uniform 控制：`hueParams`（身体色相偏移 `hueShiftDeg`、投影透明度和 Y 偏移）、`eyeLeftRect`、`eyeRightRect`、`mouthRect`（严格按 `MASCOT_RIG_CONFIG`）、`exprParams`（`pupilUvX, pupilUvY, eyeScaleY`）。
   - 片段着色器采用精确直线 Alpha 的 Porter-Duff Over 公式合成：
     - 仅对身体贴图应用 Rodrigues RGB 色相旋转（±22°），五官保持原始黑色与高光白，不串色；
     - 眼睛采样先绕各自矩形中心逆缩放 `eyeScaleY`，再减去 `pupilOffset`，超出 `[0, 1]` 严格返回透明（无纹理重复或边缘拉伸）；
     - 嘴部固定采样 `mouthRect`，不参与瞳孔跟随、眨眼缩放与色相偏移；
     - 启用 `cullMode: back` 与 `depthTest: true`，保留卡包自身遮挡并杜绝背面五官穿透。
2. **还原原项目瞳孔与眨眼行为**：
   - [PackPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrototypeController.ts)：按主相机 `fov = 45°`、距离及当前卡包位置实时换算屏幕显示高度 `packScreenH` 与卡包眼部中心 `(packCenterUiX, packCenterUiY)`，输出归一化偏移 `relX, relY`。
   - [PackMotionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackMotionController.ts)：保留原瞳孔弹簧参数（`response = 0.18, bounce = 0.3`）、原最大位移映射（`min(1, dist / (260/410)) * (0.035 / 0.78)` UV 单位）、`2.2–5.4s` 随机眨眼间隔、`165ms` 眨眼时长与 `1 → 0.08 → 1` 垂直比例，指针离开平滑回正。
   - [PackView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackView.ts)：单 `MascotQuad` 绑定与零逐帧对象分配更新。

---

## 4. MASCOT-01 至 MASCOT-09 验收结果

全部检验均经由真实发布构建（`web-desktop` / `web-mobile`）+ 本地 HTTP 服务（`127.0.0.1:8766`）+ 无头 Chrome WebGL 连续运行及截屏复核（对照截图保存于本地忽略目录 `local/reference/s2.1.1/`）：

| 编号 | 状态 | 实测证据 |
|---|---|---|
| MASCOT-01 | PASS | `mascot-01-front-neutral.png`：默认正面双眼、高光及嘴部完整清晰。 |
| MASCOT-02 | PASS | 真实鼠标连续移动至画布四角（`mascot-02-corner-tl/tr/br/bl.png`），双眼与嘴部均持续完整可见，无任何消失。 |
| MASCOT-03 | PASS | 上下左右边缘最大单轴与组合倾角实测（`rx ∈ [-15.57°, +14.02°]`, `ry ∈ [-21.23°, +21.95°]`，`mascot-03-edge-*.png`），五官无错误覆盖。 |
| MASCOT-04 | PASS | 连续 24 秒实时采样记录 5 次完整自然眨眼（`t = 5006ms/0.114`, `8280ms/0.157`, `11539ms/0.104`, `15993ms/0.129`, `20103ms/0.089`），并抓取真实闭眼帧 `mascot-04-mid-blink.png`（`eyeScaleY = 0.171`），均能闭合与恢复。 |
| MASCOT-05 | PASS | `mascot-04-mid-blink.png` 清晰显示双眼闭合时嘴部保持原始弧度与位置，未随眨眼变形或消失。 |
| MASCOT-06 | PASS | 触发画布 `mouseleave` 后等待回正（`mascot-06-leave-recenter.png`），`pupilOffset` 收敛至 `(-1.9e-14, -1.1e-12)`，双眼自然回中。 |
| MASCOT-07 | PASS | 入场旋转（`mascot-07-intro-spin.png`）、侧面 74°（`mascot-07-side.png`）与背面 180°（`mascot-07-back.png`）下均无正面五官穿透。 |
| MASCOT-08 | PASS | 实测遍历 6 种主题（`COBALT`~`ROSE`）及 God Pack 模式（`mascot-08-crimson.png`, `mascot-08-god-pack.png`），表现一致。 |
| MASCOT-09 | PASS | `web-desktop` 与 `web-mobile` CLI 构建均退出码 **36**；HTTP 运行 `desktopLogs` 与 `mobileLogs` 均 **0** 错误/警告/异常；`mascot-09-mobile.png`（`390×844`）渲染正常。 |

- **核心单测**：`node tests/core/pack-core.test.mjs` → `pack-core.test.mjs: ALL TESTS PASSED`（含瞳孔 UV 边界、回正及 25 秒内 >= 5 次自然眨眼闭恢复断言）。

---

## 5. DrawCall 变化

- **Web Desktop**：DrawCalls 由 **40 → 36**（`-4`），程序化 Mesh 由 **6 → 4**（`-2`），SwiftShader 软件渲染 FPS **26–30**（33.4–39.1ms）。
- **Web Mobile**：DrawCalls 由 **40 → 36**（`-4`），程序化 Mesh 由 **6 → 4**（`-2`），SwiftShader 软件渲染 FPS **19–20**（49.1–53.4ms）。

---

## 6. 剩余问题

1. **极端下偏角度下瞳孔与嘴角邻近**：严格沿用原项目 `MASCOT_CONFIG`（`eyeLeft.y=45.5, size=7.4`、`mouth.y=52.5`）与 `maxShift = packWidth * 0.035` 时，鼠标移动到正下方/右下方极边缘时左眼外沿会贴近嘴角（与原版数学公式完全一致；因本阶段保留原项目规则与位移参数未擅自缩小跟随幅度）。
2. **移动真机待测**：`web-mobile` 已在无头桌面浏览器 `390×844` 视口运行通过，真实手机触控与硬件 GPU 帧率待用户实机确认。
3. **本阶段边界**：已完成 S2.1.1 修复，停止于 S2.1.1，不进入 S2.2。
