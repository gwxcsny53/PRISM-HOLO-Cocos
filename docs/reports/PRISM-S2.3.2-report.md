# PRISM-S2.3.2 · 卡牌全息 Shader 开发报告

日期：2026-12-03（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`69d8f78a9c6c8eae6f6d736e1ea5381861093f33`

---

## 1. 实现内容

在 `PRISM-HOLO-Cocos` 中完成五种稀有度（`common` / `rare` / `holo` / `ultra` / `secret`）与三种异画状态（`none` / `reverse` / `prism`）的全息材质与光学表现，覆盖 **Mochi**（Common）、**Ember**（Rare）、**Orbit**（Holo Rare）、**Helios**（Ultra Rare）、**Prismix**（Ultra Rare）与 **Astral**（Secret Rare）共 6 张代表卡及 `逆闪异画` / `棱镜星尘` 异画版本，并在 [CardPrototype.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/CardPrototype.scene) 中接入独立光学调测与单层分解可视化能力。

本阶段严格止步于 S2.3.2：未提前实现正式鼠标/触摸自由悬停倾斜或翻牌动画、5 卡飞散/扇形排布、抽卡/保底/图鉴逻辑、Ribbon/粒子/音效，也未修改 [PackPrototype.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/PackPrototype.scene) 或 `settings/v2/packages/builder.json`。

---

## 2. 原版参照基准采集（`HOLO-01`）

从只读原工程通过本地 HTTP 无头 Chrome（`1280×720`）采集了 40 张居中参照截图与样式快照，保存于 Git 忽略目录 `local/reference/s2.3.2/`：
- **代表卡与异画**：6 张代表卡 + `Mochi Reverse` + `Mochi Prism`，分别采集中性 `(0,0)`、左右 `(0,18)`、上下 `(16,0)`、组合 `(16,18)` 与背面 `(ry=180)`，共 `8 × 5 = 40` 张 `orig-*.png`。
- **CSS 级联基准**（`orig-computed-styles.json`）：采集全部分层在 `(rx=16, ry=18) -> px=87.5, py=16.7, hyp=1` 下所有 `15` 个 `(rarity × variant)` 的真实级联属性，确认 `.card.rarity-secret .foil-holo` 因同权重后序规则覆盖 `.card.variant-prism .foil-holo` 的滤镜与混合参数。

---

## 3. 核心数据与光学数学模块（`HOLO-02` / `HOLO-03`）

### 3.1 代表卡池与 MIT 角色资产（[CardData.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardData.ts)）
- 扩展 `CardFoilVariant = 'none' | 'reverse' | 'prism'`、`FOIL_VARIANT_LABELS`（`逆闪异画` / `棱镜星尘`）、`StarfieldPatternSpec` 与 `hasGoldInnerFrame` 字段。
- 完整录入 6 张代表卡定义：`MOCHI_CARD`（`001/012`）、`EMBER_CARD`（`005/012`）、`ORBIT_CARD`（`id: 'saturn'`, `008/012`，含 2 层星空纹理定义）、`HELIOS_CARD`（`011/012`）、`PRISMIX_CARD`（`010/012`，复用既有 `mascot` 资源路径）与 `ASTRAL_CARD`（`012/012`，含 1 层星空纹理与金色内框标识），汇总于 `REPRESENTATIVE_CARDS`。
- 从原工程 `assets/characters/` 复制 MIT 许可角色图至 `assets/resources/textures/cards/`：
  - [blaze.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/blaze.png)
  - [saturn.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/saturn.png)
  - [helios.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/helios.png)
  - [astral.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/astral.png)
  - 未复制任何 `assets/brand` 品牌资源。

### 3.2 零依赖光学算法模块（[CardHoloData.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardHoloData.ts)）
- **光学参数与姿态解耦**：`HOLO_MAX_TILT_DEG = 24`；`computeOpticalHoloParams(rxDeg, tiltRyDeg)` 严格使用倾斜角计算 `nx/ny/px/py/hyp`；`cssTiltToCocosEuler(cssRxDeg, cssTiltRyDeg, flipRyDeg = 0)` 将 `180°` 翻面与光学倾斜彻底隔离。
- **级联规则表**：`resolveCardHoloConfig(rarity, variant)` 精确还原全部 `15` 个 `(5 rarities × 3 variants)` 组合规则：
  - `Common (none/prism)`：限定 `art-window` 内全息遮罩（`4.8% 6.4% 36.6%`）、主层叠加 `112px` 细碎闪、`opacity = 0.46 + hyp * 0.44`、`color-dodge`；
  - `Rare / Holo / Common Reverse`：全卡范围全息、`::after` 层 `140px` 碎闪（`brightness 1.85`）、`opacity = 0.28 + hyp * 0.62`、`color-dodge`；
  - `Prism` 增益：`brightness(0.88) contrast(1.65) saturate(1.65)`（`Secret` 保持自身覆盖规则）；
  - `Ultra`：`overlay` 混合、`opacity = 0.56 + hyp * 0.44`、`50% 36%` 处 `10deg` 放射光束；
  - `Secret`：`color-dodge`、`opacity = 0.58 + hyp * 0.42`、`brightness(0.88) contrast(1.55) saturate(1.70)`、`320%` 彩虹缩放、`24deg` 粉/青射线 + `15deg` 金色射线及内嵌金边。
- **纯数学函数与 Uniform 打包**：实现 `sampleHoloRainbow`（`25%` 周期 5 色段）、`blendColorDodge` / `blendOverlay`（防 NaN/Inf 安全分支）、`applyCssColorFilters`（严格 `brightness -> contrast -> saturate` 顺序）、`evalClockwiseConicDeg`（按 `5:7` 物理长宽比修正 `12` 点钟方向 `atan(dx, -dy)`）、`evalUltraBeamAlpha`、`evalSecretBeamsRgba` 与 5 个 `vec4` 打包函数 `packHoloUniforms`。

---

## 4. 分层纹理与单 Pass 全息着色器（`HOLO-04`～`HOLO-09`）

### 4.1 Canvas 分层印刷与共享纹理缓存（[CardPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts)）
- **正面底层印刷** `buildFrontBaseTexture(card)`（`1024×1434`）：绘制金属渐变边框、内高光框、艺术窗底色渐变与多层径向辉光、`Orbit` 双层星尘点阵与 `Astral` 单层星尘点阵、窗口暗角+底部柔和地影及 `Secret` 金色内边框，**不包含铭牌文案层与右上角异画印章**。
- **铭牌与异画印章透明层** `buildFrontPlaqueTexture(card, variant)`（`1024×1434`）：绘制圆角哑光铭牌、标题、胶囊 Tag、副标题、分隔线、`NO. xxx/012` 与稀有度文字，确保后续全息层不会冲淡铭牌文案；同时在右上角（`right: 11%, top: 10%`）按变体绘制 `逆闪异画` / `棱镜星尘` 胶囊印章。
- **进程级共享静态纹理**：
  - `getSharedGlitterTexture()`：`256×256` POT 确定性多频周期噪点纹理，配置 `WrapMode.REPEAT` 与 `LINEAR` mipFilter，近似原版 `--holo-glitter` SVG `feTurbulence`；
  - `getSharedBackTexture()`：`1024×1434` 共享卡背 Guilloché 纹理（`6` 张卡与多卡并发共复用同一份 GPU 纹理）。

### 4.2 单 Pass Unlit 全息着色器（[card-holo.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-holo.effect)）
- 通过核对本机 Creator 3.8.8 `legacy/output.chunk` 确认管线采用直通 sRGB 输出，无需额外的非对称 gamma 补偿即可对齐 CSS 色彩计算空间。
- 严格采用单个不透明 Unlit Pass 完成全部 7 层合成（零额外透明覆盖 Quad，不启用 CRP / Bloom）：
  1. `BasePrint`（含窗区 `art-window` 圆角 SDF 遮罩）
  2. `Holo` 主层（`112deg` 周期性斜向彩虹 + Ultra/Secret 物理长宽比修正圆锥星芒射线 + 可选 `112px` 窗内碎闪，经 CSS Filter 链后按 `color-dodge` 或 `overlay` 混合）
  3. `Glitter ::after` 全卡层（`140px` 重复高频彩闪点阵，受彩虹色与聚焦区增强调节）
  4. `Glare` 径向光晕层（最远角归一化辐射半径、`overlay` 混合）
  5. `Plaque` 铭牌哑光覆盖层（alpha-over 压盖在前几层之上保护文本清晰度）
  6. `Clearcoat` 透明清漆层（`40% 24%` 椭圆高光斑 + `112deg` `32%..78%` 遮罩高光条带，不乘以彩虹噪点）
  7. `FoilStamp` 与 `Secret` 金色内缘修饰层（置顶保护印章轮廓与金边）
- 支持通过 `debugParams.x` 实时切换 `composite / base / holo / glitter / glare / clearcoat` 6 种单层分解调试视图。

---

## 5. 视图复用与调测控制（`HOLO-10` / `HOLO-11`）

- [CardView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardView.ts)：保持 4 个网格组件（正面、背面、闭合侧壁、+Z 浮出角色 Quad）与 `1` 个主面 Material；`CardFront` 切换使用 `card-holo.effect`；新增 `setCard`、`setFoilVariant`、`setHoloEnabled`、`setOpticalTilt`、`setHoloParams`、`setDebugLayerMode` 与 `getResourceStats`；`destroy()` 仅销毁每卡自有贴图，跳过共享卡背与共享 `256×256` 碎闪纹理；运行时循环零逐帧对象分配。
- [CardPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrototypeController.ts)：
  - 增加异步角色 PNG 加载缓存及 `cardLoadToken` 过期丢弃守卫；
  - 构建桌面与移动端自适应 3 排 `HoloDebugDock`（6 张代表卡、3 种异画、`Holo`、`Pose`、`Sweep`、`Pause`、`RX ±6`、`RY ±6`、`Reset Optics`、`Layer` 及 `Panel: ON/OFF` 折叠开关）与实时 HUD 遥测；
  - 暴露 `window.__PRISM_CARD_DEBUG__`（含临时 `setFiveCardStress(enabled)` 与帧时间/DrawCall/纹理内存统计）用于自动化验收。

---

## 6. 真实测试、双端构建与实机运行证据（`HOLO-12` / `HOLO-13`）

### 6.1 纯 TS 核心单元测试（全量 6 套均在最终代码状态下实测通过）
- `node tests/core/card-holo.test.mjs` → `CARD_HOLO_TESTS_PASSED`（验证 6 张代表卡与星空配置、`±24°` 光学参数与 `180°` 翻面零污染隔离、`25%` 周期彩虹梯度、Color Dodge/Overlay 边界安全、`brightness -> contrast -> saturate` 顺序、Clearcoat/Glare/Ultra 10°/Secret 24°+15° 圆锥计算、全部 15 个 `(rarity × variant)` 级联规则及多卡 `packHoloUniforms` 独立性）。
- 全量回归全部通过：
  - `node tests/core/card-geometry.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/pack-core.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/tear-geometry.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/tear-curl.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/tear-interaction.test.mjs` → `ALL TESTS PASSED`

### 6.2 Cocos Creator 3.8.8 CLI 双端发布构建
- `web-desktop`（`startScene=cb5d2d95-8d61-4467-886a-ecacb856a19f`）：`DESKTOP_EXIT=36`（耗时 11s，日志 `local/build-logs/build-desktop-s232.out.log`）。
- `web-mobile`（`startScene=cb5d2d95-8d61-4467-886a-ecacb856a19f`）：`MOBILE_EXIT=36`（耗时 11s，日志 `local/build-logs/build-mobile-s232.out.log`）。
- 资产导入核验：[card-holo.effect.meta](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-holo.effect.meta) 为 `"imported": true`，[CardHoloData.ts.meta](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardHoloData.ts.meta) 与 4 张新建角色图 `.meta` 均已生成；构建日志无任何脚本或着色器编译错误。

### 6.3 真实 HTTP + 无头 Chrome WebGL 运行、性能与目视对比
通过本地 HTTP（`127.0.0.1:8766`）运行 `verify-s232.mjs`，输出实测指标见 `local/reference/s2.3.2/verify-s232-metrics.json` 并逐张目视核对关键截图：
- **代表卡与 15 种组合遍历**：6 张代表卡（`mochi`/`blaze`/`saturn`/`helios`/`prismix`/`astral`）与 `mochi` Reverse/Prism 及全部 `15` 个 `(rarity × variant)` 状态切换均正常渲染；对比原版参照截图（`orig-*-combo.png` vs `cocos-*-combo.png`），彩虹倾角（`112deg`）、Mochi 窗内限定遮罩、Ember/Orbit 全卡晶闪与双层星点、Helios 10° 太阳光束、Prismix 银白棱镜、Astral 24°+15° 双层星芒与金色内框、铭牌清晰度与 Clearcoat 斜向高光高度一致。
- **姿态、单层分解与开关隔离**：`neutral (0,0)`、`lr (0,18)`、`ud (16,0)`、`back (ry=180)`（`px=50.0` 正中无翻面污染）、`side (ry=78)`（侧壁厚度连续、`charPopZ = 0.1766` 角色前移独立）、`Holo OFF vs ON` 与 `base/holo/glitter/glare/clearcoat` 五张分解图均符合预期。
- **性能与资源实测**：
  - 单卡展示（`Astral Prism`）：`Mesh=4`, `Mat=4`, `OwnedTex=4`, `SharedTex=2`, `DrawCalls=56`, `FPS=60`, `avgFrameMs=16.67ms`, `p50=16.7ms`, `p95=16.8ms`, `cpuUpdateMs=0.0ms`；
  - 5 卡并发压力测试（`setFiveCardStress(true)`，`cocos-5card-stress.png`）：`stressCardCount=5`, `DrawCalls=72`（新增 4 张卡仅增加 `16` DrawCall，平均每张 `4` 个 Mesh），`FPS=60`, `avgFrameMs=16.67ms`, `p50=16.7ms`, `p95=16.8ms`；退出压力测试后稳态恢复 `stressCardCount=1`；
  - `AutoSweep` 与 `Pause` 及 `18` 次连续切卡均无异常或残留；
  - **Web Mobile（`390×844` DPR 2）**（`cocos-mobile-orbit.png` / `cocos-mobile-astral.png`）：`DrawCalls=56`, `FPS=57`, `p50=16.7ms`, `p95=16.9~24.8ms`；底部分三排 `HoloDebugDock` 自动缩放置底且不遮挡主体卡面与铭牌。
- **控制台与网络错误**：桌面端与移动端均实测 `appErrors=0`、`pageErrors=0`、`httpErrors=0`。

---

## 7. `HOLO-A01～HOLO-A16` 验收清单

| 编号 | 验收项 | 状态 | 证据 / 说明 |
| :--- | :--- | :--- | :--- |
| `HOLO-A01` | 6 张代表卡与 3 种变体基准齐备 | **PASS** | `local/reference/s2.3.2/` 40 张原图 + `CardData.ts` 完整实现 |
| `HOLO-A02` | `nx/ny/px/py/hyp`（±24°）与 `180°` 翻面解耦 | **PASS** | `card-holo.test.mjs` 与 `cocos-mochi-back.png` 实测通过 |
| `HOLO-A03` | 15 种 `(rarity × variant)` 级联参数正确 | **PASS** | `card-holo.test.mjs` 与 `verify-s232.mjs` 15 组合全量实测通过 |
| `HOLO-A04` | `CardPrintBuilder` 分离 `basePrintTex` 与 `plaqueTex` | **PASS** | 铭牌与印章不受 `Color Dodge`/`Overlay` 冲淡 |
| `HOLO-A05` | `256×256` 共享周期闪粉与共享卡背缓存 | **PASS** | `SharedTex=2`，5 卡并发无重复生成开销 |
| `HOLO-A06` | `card-holo.effect` 单不透明 Pass 合成 7 层效果 | **PASS** | `card-holo.effect.meta` `imported: true`，单卡仅增加 1 次 DrawCall |
| `HOLO-A07` | Common 限定艺术窗与 `112px` 闪粉 | **PASS** | `cocos-mochi-common-combo.png` 铭牌区净空一致 |
| `HOLO-A08` | Reverse / Rare / Holo 全卡 `140px` 碎闪与高对比 | **PASS** | `cocos-mochi-reverse/ember/orbit-combo.png` 与原图匹配 |
| `HOLO-A09` | Prism 滤镜增强与印章保留（Secret 按级联保持独立） | **PASS** | `cocos-mochi-prism-combo.png` 与 `card-holo.test.mjs` 验证 |
| `HOLO-A10` | Ultra `10°` 放射光束与 `Overlay` 混合 | **PASS** | `cocos-helios-ultra-combo.png` 与 `cocos-prismix-ultra-combo.png` 验证 |
| `HOLO-A11` | Secret `24°+15°` 双星芒、金边与 `Color Dodge` | **PASS** | `cocos-astral-secret-combo.png` 与长宽比校正测试通过 |
| `HOLO-A12` | Glare 径向光晕与 Clearcoat 光泽条带 | **PASS** | `cocos-saturn-layer-glare.png` 与 `clearcoat.png` 单层分解验证 |
| `HOLO-A13` | `Holo OFF` / 单层分解 / `Sweep` / 调测面板响应 | **PASS** | `verify-s232.mjs` 全量操作与错误零上报 |
| `HOLO-A14` | 双端性能与资源指标达标（5 卡并发稳定） | **PASS** | 单卡 `DC=56 / 60fps`，5 卡 `DC=72 / 60fps / p95=16.8ms` |
| `HOLO-A15` | 6 套纯核心单测及 Creator 3.8.8 双端构建通过 | **PASS** | `card-holo` 等 6 套全过；`DESKTOP_EXIT=36`、`MOBILE_EXIT=36` |
| `HOLO-A16` | 用户真机/桌面实际体验与 ChatGPT 最终视觉验收 | **WAITING_USER** | 待用户在 Creator 预览/构建产物中实际确认视觉效果 |

---

## 8. 主要变更文件

- **新增**：
  - [CardHoloData.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardHoloData.ts)（含 `.meta`）
  - [card-holo.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-holo.effect)（含 `.meta`）
  - [blaze.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/blaze.png)、[saturn.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/saturn.png)、[helios.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/helios.png)、[astral.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/astral.png)（含 `.meta`）
  - [card-holo.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-holo.test.mjs)
  - [PRISM-S2.3.2-report.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.3.2-report.md)
- **修改**：
  - [CardData.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardData.ts)
  - [CardPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts)
  - [CardView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardView.ts)
  - [CardPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrototypeController.ts)
  - [ROADMAP.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md)
- **基线保持未动**：
  - `F:\proj\prism-holo-pack`（只读，`git diff` 为空）
  - [PackPrototype.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/PackPrototype.scene) 与 [builder.json](file:///F:/proj/PRISM-HOLO-Cocos/settings/v2/packages/builder.json) 均未改动。
