# PRISM-S2.3.3 · 卡牌三维倾斜与翻转交互开发报告

日期：2026-12-03（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`c05010a90c164a678f77db9d2e0c1dece4ae04d4`

---

## 1. 原版交互规则及源码依据（`CARD-INT-01`）

从只读原工程通过本地 HTTP 无头 Chrome（`1280×720` 与 `390×844` DPR 2）采集单卡交互基准至 Git 忽略目录 `local/reference/s2.3.3/`（`orig-s233-*.png` 与 `orig-s233-reference.json`），核对全部交互规则如下：
- **阻尼弹簧与 240Hz 子步进**（`src/main.js:356-381, 2018, 2078-2082`）：半隐式欧拉积分，`dt` 上限 `0.05s`，最高 `240Hz` 子步进。
- **翻牌与自动揭晓**（`src/main.js:1198-1241, 1335-1353`）：仅已落定未揭晓卡牌触发 `flipCard`，当即置 `revealed = true`、`flippedAt = clockSec`，普通~Holo `flip.configure(0.44, 0.25)` + 冲量 `z.v += 280, y.v -= 135`，Ultra/Secret `flip.configure(0.58, 0.25)` + `z.v += 540, y.v -= 250`；仅 `RARITY_META[rarity].autoFlip && !foilVariant` 在 `110 + slot * 85 ms` 自动翻牌。
- **悬浮/悬停/震颤/检视**（`src/main.js:2250-2341`）：`active = isZoomed || isHoveredTarget || clockSec < touchHoldUntil || kbFocused`；未揭晓 `tiltSign = -1`、已揭晓 `+1`；未揭晓高罕悬停叠加 `sin(clockSec * 44) * (rank - 1.5) * 0.55` 震颤；键盘焦点叠加 `0.22 / 0.16` 温和漂移。
- **角色浮出与表情**（`src/main.js:263-333, 2249-2253, 2280-2283`；`src/styles.css:867-903, 1401-1426`）：`!frontShown && flip.x < 90` 触发 `frontShown`，从 `1px` 沿 `+Z` 浮出至 `0.14 * cardW`（`0.65s --spring-css`，透明度 `0.14s`）；已揭晓待机随机眨眼（`165ms`、`cubic-bezier(0.77, 0, 0.175, 1)`、`25%` 连眨两次）；`revealed && hovered` 切换至 Joy 表情并隐藏普通眨眼。
- **卡背悬念光环与放大检视**（`src/styles.css:1102-1204, 2155-2162`；`src/main.js:1310-1320, 1412-1452, 1908-1995`）：`Common` 无外框光环，`Rare/Holo/Ultra` 对应固定稀有度光晕，`Secret` 为 `1.5s` 粉 `#ff66dc` / 青 `#5ce6ff` 循环呼吸；卡背悬停徽章放大至 `1.14`；揭晓后 `< 0.24s` 冷却防误放大。

---

## 2. 卡牌运动核心与状态设计（`CARD-INT-02`）

新增纯 TypeScript 模块 [CardMotionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardMotionController.ts)（零 `cc`/`DOM`/`window` 依赖）：
- **弹簧复用**：直接使用 [SpringValue.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/SpringValue.ts) 的 `SpringValue`、`createSpringGroup` 与 `stepSprings`（`maxDt = 0.05`、`substepRate = 240`），无第二套弹簧实现。
- **非互斥状态模型**：完整维护 `settled`、`revealed`、`frontShown`、`hovered`、`wasHovered`、`zoomed`、`kbFocused`、`touchHoldUntil`、`flippedAt`、`autoFlipScheduled`、`slotIndex`、`cardIdx`、`clockSec`。
- **S2.3.4 预留契约**：提供 `setSettled(slotPose, slotIndex)` 接口与 `CardFanPose` 结构体；落定后配置 `pose` 弹簧 `(0.5, 0.22)`，初始 `flip` 弹簧 `(180°, 0.46, 0.24)`。

---

## 3. 自动揭晓与翻牌动画（`CARD-INT-03`）

- **揭晓条件与事件**：仅 `settled && !revealed` 可调用 `reveal()`；立即设置 `revealed = true`、`flippedAt = clockSec` 并一次性触发 `onCardRevealed`（重复调用返回 `false`）；当 `|flip.x| < 1.2 && |flip.v| < 6` 时触发一次表现层 `onRevealAnimationSettled`。不提前执行收藏/NEW/出货横幅/粒子/音效。
- **物理与异画语义**：`shouldAutoFlip()` 显式判断 `Boolean(RARITY_META[rarity].autoFlip) && variant === 'none'`（避免 `'none'` 字符串 truthiness 错误），`Common Reverse`/`Common Prism` 及 `Rare/Holo/Ultra/Secret` 均等待手动点击；普通卡基于内部时钟在 `(110 + slotIndex * 85) ms` 自动翻牌，可被 `Reset`/换卡/取消/切换模式安全中止；Reduced Motion 下 `Common None` 立即揭晓。

---

## 4. 鼠标与触摸输入适配（`CARD-INT-04`）

新增纯 TypeScript 输入状态机 [CardInteractionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardInteractionController.ts) 与 [CardPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrototypeController.ts) 统一 Web Pointer + 捕获期键盘事件接线：
- **双轨命中检测分离**：
  - **悬停坐标（Hover）**：基于稳定的非倾斜基线投影盒（Zoom 态采用中心放大参考盒并按原版 Clamp 至 `[0, 1]`）计算 `hx/hy`，防止倾斜或前移导致悬停边界抖动。
  - **点击与触摸起点（Click/Tap）**：基于实景三维旋转后卡牌 `worldMatrix` 逆变换射线与局部 `z = 0` 平面的严格圆角矩形 SDF 命中 `isLocalCardPointHit`（`pad = 0`），排除外扩悬念光环与角色前浮突出区域。
- **手势归属与异常保护**：严格按 `pointerId` 锁定主指针，卡外按下滑入卡内不触发揭晓；并发第二指针直接隔离；`pointercancel`/`lostpointercapture`/`pointerleave`/`blur`/`resize`/换卡/模式切换清空手势状态；Cocos UI 按钮通过 `UITransform` 世界包围盒优先拦截。
- **触摸反馈与适配阈值**：触摸拖动实时刷新斜倾并将 `touchHoldUntil = clockSec + 1.1` 保留反馈 `1.1s` 后回弹，不留下永久悬停；抬起若移动超过 `CARD_DRAG_THRESHOLD_CSS_PX = 6` CSS px 则拒绝误触发翻面或放大（该 `6px` 拖拽防误触阈值为 Cocos Web Pointer 输入适配约束）。
- **键盘导航隔离**：核对 Creator 3.8.8 源码 `pal/input/web/keyboard-input.ts:62` 后确认引擎会在 `GameCanvas` 上对 `keydown` 调用 `stopPropagation()`，故在 `window` 使用捕获阶段（`capture: true`）监听 `Tab`/`Enter`/`Space`/`Escape` 并区分 UI 焦点。

---

## 5. 坐标、相机及组合旋转映射（`CARD-INT-06`）

在 [CardHoloData.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardHoloData.ts) 中新增：
- **全三轴组合四元数** `cssCardRotationToQuat(rz, rx, totalRy)`：实现精确对称变换 `S * Rz_css(rz) * Rx_css(rx) * Ry_css(totalRy) * S = Rz(-rz) * Rx(-rx) * Ry(+totalRy)`（单测已验证任意三轴组合下卡面四角与浮出角色顶点与显式 CSS 矩阵误差 `< 1e-5`）。
- **透视尺度映射** `mapCssPoseToCocosWorld`：以活相机 `fov=45°, z=4.1` 下实时反算的基准屏幕宽度 `baseCardWCss` 对齐 `cardWorldWidth / baseCardWCss` 映射 X/Y（反转 Y 轴），并用 `camZ * (poseZ / 1400)` 精确对齐 CSS `perspective: 1400px` 深度放大率。

---

## 6. 全息参数联动（`CARD-INT-06`）

每帧在 `frontShown` 为真后将弹簧耦合速度倾角 `rx = pose.rx.x - clamp(pose.y.v * 0.006, -8, 8)` 与 `tiltRy = pose.ry.x + clamp(pose.x.v * 0.008, -12, 12)` 写入复用的 `OpticalHoloParams` 结构并传给 [CardView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardView.ts)，严格排除 `flip.x`（`180°`）与 `rz` 悬念震颤对光学方向的污染；未跨过 `90°` 前跳过正面不可见 Uniform 上传。

---

## 7. 角色浮出、眨眼及 Joy 表情（`CARD-INT-07` / `08`）

- 新增单 Quad 透明合成着色器 [card-character.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-character.effect)，并在 [CardPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts) 拆分为干净角色体+投影 `buildCharacterBodyTexture`、每卡 `buildCharacterJoyTexture`（忠实还原 `joyOverlaySvg` 腮红、弯眼与开口笑嘴）以及跨卡共享的 `getSharedEyeTexture()`、`getSharedMouthTexture()`。
- 更新 [card-holo.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-holo.effect) 新增 `fxParams.x` (`charShadowAlpha`)，在艺术窗内动态渲染随 `frontShown` 渐显（`0.4s`）的角色地影，全过程零重绘 `basePrintTex`。
- 翻牌严格在 `!frontShown && flip.x < 90` 时触发浮出（按 `SPRING_CSS_LUT` `0.65s` 从 `1px` 过渡至 `0.14 * W`，不透明度 `0.14s`）；待机支持首次 `0.8~3.2s`、后续 `2.2~5.4s`、`25%` 概率连眨两次（单次 `165ms`）；`revealed && hovered` 时切换 Joy 并隐藏眨眼。

---

## 8. 卡背稀有度悬念（`CARD-INT-09`）

- 新增 [card-aura.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-aura.effect) 与 [CardGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardGeometry.ts) 的 `buildCardBackAuraQuadMesh`（朝 `-Z` 且 `cullMode: back`，不参与点击命中）：在 `settled && !revealed && rarity !== 'common'` 时显示 `Rare (#7c6bff)` / `Holo (#3ad8ff)` / `Ultra (#ffbe2e)` / `Secret (1.5s #ff66dc <-> #5ce6ff)` 外部悬念光晕。
- 新增 [card-back.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-back.effect) 与共享拆分纹理 `getSharedBackBaseTexture()` / `getSharedBackCrestTexture()`：在不修改共享底层纹理的前提下，通过着色器独立缩放中央徽章（悬停时 `0.3s` `--spring-css` 至 `1.14` 倍）与边框/徽章光晕，Reduced Motion 下停止 Secret 周期闪烁。

---

## 9. 放大检视（`CARD-INT-10`）

- 严格遵守 `!revealed -> reveal()`、揭晓后 `< 0.24s` 冷却期拦截、达到 `0.24s` 后切换 `zoomed`；目标值遵循 `x = 0, y = -vh * 0.04, z = 260, rz = 0, s = min(1.32, vw * 0.78 / refCardW)`。
- 针对竖屏移动端（`390×844`）相机固定 `45°` 视锥下基线宽度占屏比较高的情况，由适配层计算安全边界系数 `zoomSafeScaleMultiplier`（桌面实测仅微约束顶部 HUD 净空、移动竖屏夹紧至约 `88%` 宽×`76%` 高安全区），保留核心原始公式不篡改并支持放大态连续倾斜及 `点击卡牌 / 点击外部 / Escape` 三路退出。

---

## 10. S2.3.2 技术债收尾（`CARD-INT-11`）

1. **Uniform 与零分配优化**：在 `CardHoloData.ts` 新增 `computeOpticalHoloParamsInto` / `packHoloUniformsInto`，`CardView` 与 `CardPrototypeController` 全程复用预分配 `OpticalHoloParams`、`PackedCardHoloUniforms`、`Vec4`、`Mat4`、`Ray`、`CardViewportMetrics` 与 `CardMotionFrame` 并配合脏标记跳过静止帧重复 `setProperty`。
2. **安全完整回退**：当 `holoEffect` 缺失时记录明确错误，并使用 `buildCompositeFrontFallbackTexture`（包含底座+地影+铭牌+异画印章的完整合成纹理），避免无文字降级。
3. **异步与销毁生命周期安全**：为初始加载、切换卡牌、5 卡压力测试分别设置递增 Token，并在 `onDestroy()` 置 `isDestroyed = true`、移除全部监听、注销 `window.__PRISM_CARD_DEBUG__`、幂等防重入 `CardView.destroy()`；共享纹理（卡背底图/徽章/碎闪/眼睛/嘴巴）仅由场景退出调用 `CardPrintBuilder.releaseSharedTextures()` 统一释放。

---

## 11. 资源与性能实测（`§17`）

在无头 Chrome 真实 HTTP（`127.0.0.1:8766`）下采集 `local/reference/s2.3.3/verify-s233-metrics.json`（单卡相较 S2.3.2 增加 1 个 `-Z` 卡背悬念光环 Quad 与对应材质，故单卡 `Mesh=5, Mat=5`；共享基础纹理拆分为底纹+徽章+眼+嘴+碎闪共 5 张共享小纹理）：

| 场景状态 | 卡牌数 | Mesh / Mat | 拥有 / 共享纹理 | DrawCalls | FPS / avgFrameMs | p50 / p95 / max (ms) | cpuUpdateMs |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 单卡空闲（Orbit 正式态） | 1 | `5 / 5` | `5 / 5` | `32` | `57 / 17.51` | `16.7 / 32.8 / 71.4` | `0.2` |
| 持续鼠标悬停倾斜 | 1 | `5 / 5` | `5 / 5` | `32` | `46 / 21.88` | `16.7 / 33.2 / 66.6` | `0.1` |
| 翻牌过 90° 瞬间 | 1 | `5 / 5` | `5 / 5` | `32` | `52 / 19.28` | `16.7 / 33.3 / 66.7` | `0.0` |
| 表情切换（Helios Joy） | 1 | `5 / 5` | `5 / 5` | `32` | `50 / 20.00` | `16.7 / 33.1 / 66.6` | `0.1` |
| 放大检视（隐藏底部条） | 1 | `5 / 5` | `5 / 5` | `14` | `54 / 18.46` | `16.7 / 33.1 / 100.1` | `0.1` |
| 5 卡并发压力测试（调试态） | 5 | `5 / 5` | `5 / 5` | `76` | `60 / 16.66` | `16.7 / 21.9 / 173.3` | `0.0` |

> 说明：连续倾斜与翻牌过程不重建卡面网格、不逐帧上传或重绘 Canvas；无头 Chrome 桌面测试窗口 `1280×720`（`web-desktop` 画布渲染尺寸 `1280×960`）。

---

## 12. 全部纯核心单元测试结果（`CARD-INT-13`）

在最终代码状态下全部 8 套纯 TS 单元测试通过（零失败）：
- `node tests/core/card-motion.test.mjs` → `CARD_MOTION_TESTS_PASSED`
- `node tests/core/card-interaction.test.mjs` → `CARD_INTERACTION_TESTS_PASSED`
- `node tests/core/card-holo.test.mjs` → `CARD_HOLO_TESTS_PASSED`
- `node tests/core/card-geometry.test.mjs` → `ALL TESTS PASSED`
- `node tests/core/pack-core.test.mjs` → `ALL TESTS PASSED`
- `node tests/core/tear-geometry.test.mjs` → `ALL TESTS PASSED`
- `node tests/core/tear-curl.test.mjs` → `ALL TESTS PASSED`
- `node tests/core/tear-interaction.test.mjs` → `ALL TESTS PASSED`

---

## 13. `CARD-INT-A01～A20` 逐项验收

| 编号 | 验收项 | 状态 | 证据 / 说明 |
| :--- | :--- | :--- | :--- |
| `CARD-INT-A01` | 卡牌运动核心及 240Hz 弹簧正确 | **PASS** | `card-motion.test.mjs` 验证 `30/60/120fps` 子步进一致性及冲量 |
| `CARD-INT-A02` | 普通卡与异画自动揭晓规则正确 | **PASS** | `Common None` 110ms 自动翻开；`Reverse/Prism` 与高罕手动等待 |
| `CARD-INT-A03` | 五种稀有度翻牌响应和冲量正确 | **PASS** | `0.44s/+280/-135` 与 `0.58s/+540/-250` 单测及实机 `astralImpulse` 验证 |
| `CARD-INT-A04` | 揭晓事件一次性触发 | **PASS** | `onRevealCount === 1`，重复揭晓与二次点击不再触发 |
| `CARD-INT-A05` | 鼠标悬停、倾斜和离开回弹正确 | **PASS** | 未揭晓/已揭晓 Y 轴符号反转、四角倾角及离场回弹通过 `verify-s233.mjs` |
| `CARD-INT-A06` | 触摸倾斜及 1.1 秒反馈正确 | **PASS** | 移动端真实 `touchStart/Move/End` 验证 `hovered` 保持 ~`1.1s` 后回弹 |
| `CARD-INT-A07` | 空闲悬浮及高罕悬念震颤正确 | **PASS** | `idleWave` 相位差与 Secret 悬停震颤/揭晓停止通过单测与实机验证 |
| `CARD-INT-A08` | 翻牌矩阵、坐标转换及全息联动正确 | **PASS** | 三轴四元数矩阵与显式 CSS 矩阵误差 `<1e-5`；翻面 `180°` 不污染 `px/py` |
| `CARD-INT-A09` | 跨越 90° 角色浮出正常，无穿插 | **PASS** | `flip === 90` 不显示、`< 90` 触发浮出并达 `0.14*W`，`cocos-s233-flip-mid90.png` 目视确认 |
| `CARD-INT-A10` | 眨眼及 Joy 表情正常 | **PASS** | 实机验证 6s 内自然眨眼及 Helios Joy 表情切换（`cocos-s233-revealed-joy.png`） |
| `CARD-INT-A11` | 五种稀有度卡背悬念表现正确 | **PASS** | `Common` 无外框光晕，其余按 `RARITY_META` 着色 |
| `CARD-INT-A12` | Secret 呼吸光环及徽章悬停变化正确 | **PASS** | `cocos-s233-astral-secret-aura.png` 与 `orbitBackHover` 实测 `crestScale > 1.08` |
| `CARD-INT-A13` | 放大检视及三种退出方式正确 | **PASS** | `0.24s` 冷却生效；点击卡牌、点击外部、`Escape` 三路退出与 `Tab+Enter` 全通过 |
| `CARD-INT-A14` | 卡外手势、多指针及异常输入无误触 | **PASS** | 卡外按住滑入、`>6px` 拖拽、并发双指、`cancel/blur` 隔离全通过 |
| `CARD-INT-A15` | Reset、换卡及模式切换正常 | **PASS** | `formal <-> material-debug` 互切、`Reset`、5 卡压力创建与清理均干净无残留 |
| `CARD-INT-A16` | Reduced Motion 行为正确 | **PASS** | `Common None` 立即揭晓、静态光晕、无震颤过冲 |
| `CARD-INT-A17` | 资源生命周期及 Uniform 更新优化正常 | **PASS** | Zero-alloc Uniform 复用、异步防过期、完整回退与共享纹理保护到位 |
| `CARD-INT-A18` | S2.3.1/S2.3.2 视觉表现无回归 | **PASS** | `cocos-s233-debug-mode.png` 与 `cocos-s233-zoomed-tilt.png` 目视确认无退化 |
| `CARD-INT-A19` | 全部核心测试、双端构建及真实输入测试通过 | **PASS** | 8 套单测全过，`DESKTOP_EXIT=36`/`MOBILE_EXIT=36`，`VERIFY_S233_OK` 全零错误 |
| `CARD-INT-A20` | 用户实际体验验收，具备 S2.3.4 接入条件 | **WAITING_USER** | 待用户实操桌面/移动端构建与 ChatGPT 最终代码视觉验收 |

---

## 14. 双端构建与真实浏览器操作证据（`CARD-INT-14`）

- **Creator 3.8.8 CLI**：
  - `web-desktop`（`startScene=cb5d2d95-8d61-4467-886a-ecacb856a19f`）：`DESKTOP_EXIT=36`（`local/build-logs/build-desktop-s233.out.log`）。
  - `web-mobile`（`startScene=cb5d2d95-8d61-4467-886a-ecacb856a19f`）：`MOBILE_EXIT=36`（`local/build-logs/build-mobile-s233.out.log`）。
  - 4 个着色器 `.meta`（`card-holo` / `card-character` / `card-back` / `card-aura`）全部 `"imported": true`，构建日志无脚本或 Shader 错误。
- **真实浏览器操作（`verify-s233.mjs`）**：通过 Chrome CDP 真实鼠标（`mouseMoved`/`mousePressed`/`mouseReleased`）、键盘（`Tab`/`Enter`/`Escape`）与移动触摸（`touchStart`/`touchMove`/`touchEnd`）验证全部 20 项交互场景，截图存于 `local/reference/s2.3.3/`（`cocos-s233-orbit-back-hover.png`、`cocos-s233-flip-mid90.png`、`cocos-s233-astral-secret-aura.png`、`cocos-s233-revealed-joy.png`、`cocos-s233-zoomed-tilt.png`、`cocos-s233-debug-mode.png`、`cocos-s233-mobile-touch.png`），`appErrors=0`、`pageErrors=0`、`httpErrors=0`。

---

## 15. 原版与 Cocos 已知差异

1. **6 CSS px 拖拽防误触阈值**：Cocos Web Pointer 适配层增加 `CARD_DRAG_THRESHOLD_CSS_PX = 6`，防止移动触摸倾角拖动后在抬起瞬间误触发翻牌或放大（原版依赖 DOM `click` 判定）。
2. **移动端竖屏安全区域放大系数**：保留核心公式 `min(1.32, vw * 0.78 / refW)`，在此基础上经 `zoomSafeScaleMultiplier` 约束最大投影占屏比例（`<= 88%` 宽 × `<= 76%` 高），避免 `390×844` 竖屏相机透视下 `z = 260` 倾斜裁剪或遮挡顶部控制栏。
3. **捕获期键盘监听**：由于 Creator 3.8.8 引擎默认在 `GameCanvas` 上阻断 `keydown` 冒泡，使用 `window.addEventListener('keydown', ..., true)` 响应 `Tab`/`Enter`/`Space`/`Escape`。

---

## 16. S2.3.4 接入契约

后续 S2.3.4 五卡螺旋轨道与扇形展开可直接对接以下稳定接口：
- `CardMotionController.setSettled(slotPose: Partial<CardFanPose>, slotIndex: number)`：设置每张卡的 `fan` 基准槽位并按 `110 + slotIndex * 85 ms` 自动调度 `Common None` 翻牌。
- `CardMotionController.resetForCard(card, { variant, reducedMotion, slotIndex, cardIdx, fanPose, settled })`：保持多卡 `idleWave` 相位偏移（`cardIdx * 1.9`）。
- `CardMotionController.setCallbacks({ onCardRevealed, onRevealAnimationSettled, onHoverChange })`：接入音效、粒子或牌组统计。

---

## 17. 主要变更文件与基线声明

- **新增**：
  - [CardMotionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardMotionController.ts)（含 `.meta`）
  - [CardInteractionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardInteractionController.ts)（含 `.meta`）
  - [card-character.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-character.effect)（含 `.meta`）
  - [card-back.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-back.effect)（含 `.meta`）
  - [card-aura.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-aura.effect)（含 `.meta`）
  - [card-motion.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-motion.test.mjs)
  - [card-interaction.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-interaction.test.mjs)
  - [PRISM-S2.3.3-report.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.3.3-report.md)
- **修改**：
  - [CardGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardGeometry.ts)
  - [CardHoloData.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardHoloData.ts)
  - [card-holo.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-holo.effect)
  - [CardPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts)
  - [CardView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardView.ts)
  - [CardPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrototypeController.ts)
  - [ROADMAP.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md)
- **基线保持未动**：
  - `F:\proj\prism-holo-pack`（只读，`git diff --exit-code` 为 `0`）
  - [PackPrototype.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/PackPrototype.scene) 与 [builder.json](file:///F:/proj/PRISM-HOLO-Cocos/settings/v2/packages/builder.json) 均未修改。
