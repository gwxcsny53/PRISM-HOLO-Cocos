# PRISM-S2.1 · 卡包三维表现开发报告

日期：2026-12-03（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`df951027750952931cfd006c0ff0fb2a222c1c16`

---

## 1. 原项目视觉及源码依据

### 源码依据（`F:\proj\prism-holo-pack`）
- 卡包尺寸与结构：`src/styles.css:12-19`（`0.69:1` 宽高比、`crimp-h = 6.8%`、`pack-depth = 16px` 名义厚度）、`index.html:115-160`（`.pouch-face.front` / `.pouch-face.back` / `.mascot-slot`）。
- 包装轮廓与金属材质：`src/styles.css:527-624`（28 齿上下锯齿、`y = 11.4%` V 型易撕缺口、热压封口槽、左右弧面边缘光影、纵向金属拉丝、枕式中心高光、108° 游走镜面反光带、黑金幻彩 God Pack）。
- 包装丝印与背面细节：`src/styles.css:654-837`（`PRISM` 字标、主题胶囊、撕裂引导线、金属内框、星轨圆环、底部规格、背面中封鳍片 `.back-fin` 与条码 `.back-barcode`）。
- 角色表情绑定：`src/cards-config.js:38-44`、`src/main.js:263-275, 313-338`。
- 侧边与折痕：`src/main.js:384-448`（左右各 9 片 × 13 点 `sin(pi*i/12)^0.8` 侧边弧度；顶部随机反光折痕与底部褶皱阴影）。
- 弹簧、入场与交互：`src/main.js:356-381, 529-530, 1624-1696, 2017-2063, 2168-2185`（`response=0.7, bounce=0.28`、900ms `enter → idle`、±22° Y / ±16° X 倾斜、瞳孔跟随、自然眨眼与动态材质映射）。
- 主题数据：`src/cards-config.js:9-27`（`COBALT / CBL-01`、`CRIMSON / CRM-02`、`VIOLET / VLT-03`、`EMERALD / EMR-04`、`OBSIDIAN / OBS-05`、`ROSE / RSE-06`）。

### 原项目参考截图（本地忽略目录 `local/reference/s2.1/`）
通过只读访问本地服务 `http://127.0.0.1:4180/`（未修改任何原项目文件）采集：
- `orig-front-dark.png`：暗房聚光正面（VIOLET 主题、顶部锯齿、虚线撕裂引导、吉祥物与星轨环）。
- `orig-front-light.png`：白昼展台正面与地面柔和投影。
- `orig-tilt-glint.png`：鼠标偏移引发的 3D 倾斜、斜向反光带移动及吉祥物瞳孔跟随。
- `orig-god-pack.png`：欧皇黑金幻彩外观与金色锯齿/胶囊标签。
- `orig-max-tilt-side.png`：最大偏转（~22.5°）下的侧边弧度与 V 型缺口。
- `orig-side.png`（72°）与 `orig-back.png`（180°）：通过浏览器内存只读覆盖 `.pack` transform 采集侧边 9 层 gusset 轮廓、背面中封鳍片压纹、说明框及条码。

---

## 2. 实际采用的网格方案

实现于纯 TypeScript 核心模块 [PackGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackGeometry.ts)（不依赖 `cc`、`DOM` 或 `window`），通过 `utils.MeshUtils.createMesh` 转换为 Cocos `Mesh`：

- **尺度与比例**：高度 `H = 2.0`，宽度 `W = 2.0 * 0.69 = 1.38`（严格保持 `0.69:1`），名义厚度 `D = 0.092`（以原 `16/410 ≈ 0.039` 为基准针对 3D 透视可读性微调）。
- **局部坐标与统一 UV**：
  - `X ∈ [-W/2, +W/2]`（左→右），`Y ∈ [-H/2, +H/2]`（底→顶），`Z ∈ [-D/2, +D/2]`（背→正）。
  - `U ∈ [0, 1]` 对应**观察视角左到右**（正面 `uPos`，背面 `1 - uPos` 确保背面印刷不镜像）；`V ∈ [0, 1]` 对应**顶到底**（与 Cocos WebGL `UNPACK_FLIP_Y_WEBGL = false` 一致）。
- **三大独立几何构建器**：
  1. `buildFrontMesh`（`+Z` 正面）：57 列（对应 28 组精确锯齿齿尖与齿谷，`toothW = W / 28`, `toothH = toothW / 2`）× 40+ 特征行，精确采样 `crimpRatio = 0.068` 封口肩部与 `v = 0.114` 两侧 V 型激光易撕缺口（`u = 0.047` / `0.953`），结合 `sin^0.72 * sin^0.65` 枕式鼓包曲面与封口压扁过渡。
  2. `buildBackMesh`（`-Z` 背面 + 物理中封鳍片）：背面基础曲面法线与 CCW 绕序朝向 `-Z`，并在 `u ∈ [0.445, 0.555]` 区间附加沿 `-Z` 隆起的梯形斜边物理中封鳍片（无共面重叠，避免 Z-fighting）。
  3. `buildSideGussetMesh`（连续左右侧边）：融合原项目 9 角度（`80°..-80°`，延伸至 `±90°` 衔接正背边缘）与 13 点 `sin(pi*i/12)^0.8` 纵向鼓包曲线，生成水密连续的左右弧面铝箔侧边，无需创建 18 个独立 Renderer。

---

## 3. Shader 分层和参数

自定义 Unlit Shader，禁用场景 Skybox HDR 与 ACES ToneMapping 以保证与原 CSS sRGB 色彩一致，使用 `#include <legacy/output>` 直接输出精确 sRGB 色彩：

### 包装材质：[pouch-foil.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-foil.effect)（Opaque 单 Pass，背面剔除，深度读写开启）
1. **主题 / 欧皇底色层**：普通包基于 `baseColor`、`highlightColor`、`shadowColor` 计算随 `glintX` 偏移的枕式径向金属渐变；God Pack 模式切换为 `#3d3159 → #1c172e → #0b0914` 暗紫黑基底叠加 128° 金/品红/青幻彩渐层。
2. **高频纵向拉丝**：`sin(uv.x * 620.0)` 铝箔拉丝细纹。
3. **左右弧面明暗转折**：限定在主体区域（`crimpRatio .. 1 - crimpRatio`）内的高光边缘线与压暗滚边。
4. **热压封口压纹与内折痕线**：`v < 0.068` 与 `v > 0.932` 区域生成 64 周期热压凹凸槽，God Pack 模式自动转为金色压脊；封口内缘绘制 1px 明暗交界线。
5. **预烘焙折痕与褶皱贴图（`creaseMap`）**：创建新包或点击 `Intro` 时由 [PackPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrintBuilder.ts) 一次性生成 512×512 贴图（R 通道存顶部随机反光折痕，随 `shinePosition` 20–80 与 `shineOpacity` 0.5–1.0 移动；G 通道存底部随机褶皱阴影），**不每帧重建**。
6. **印刷图元合成（`printMap`）**：离屏 Canvas 绘制 `1024×1484` 正/背面印刷（PRISM 字标、主题胶囊、撕裂指引线、内框、星轨圆环、底部规格、背面说明框与条码）并在片元内直混。
7. **背面中封鳍片压纹（`isBack > 0.5`）**：在 `uv.y < 0.775` 且 `uv.x ∈ [0.445, 0.555]` 区间叠加纵向金属压纹，使鳍片覆盖背面说明框但让位给底部白色条码，还原原版 `z-index` 层次。
8. **宽幅 108° 游走反光带**：随 `glintX ∈ [-1.5, 3]` 位移、以 `glintOpacity ∈ [0.45, 1]` 柔光叠加并限定在袋身纵向遮罩内。
9. **侧边模式（`isSide > 0.5`）**：按 `uv.x`（前→后深度比）及视角法线渲染折边高光、背面阴影与竖向微纹。

### 吉祥物材质：[pouch-mascot.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-mascot.effect)（Transparent AlphaBlend，`depthWrite: false`）
- 复刻原 MIT 角色贴图 [mascot.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/mascot.png) 与阴影层；支持 `hueParams.x` 精确 Rodrigues RGB 色相旋转（±22° 随倾斜角度变化）以及 `hueParams.y` 纯黑投影模式；眼部与微笑嘴型独立 quad 叠加，无 Z-fighting。

---

## 4. 场景结构

保留原 [EnvironmentTest.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/EnvironmentTest.scene) 未作任何改动；新建独立场景 [PackPrototype.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/PackPrototype.scene)：

```text
PackPrototype (Scene)
├── MainCamera (Perspective, pos=(0, -0.06, 4.9), FOV=45, priority=0, Clear=SOLID_COLOR|DEPTH|STENCIL)
├── Stage
│   ├── StageBackdrop3D (自制暗房/白昼展台占位贴图，z=-5，不含任何原品牌资产)
│   └── GroundShadow (底部随位移/悬浮缩放的透明柔影)
├── PackRootAnchor
│   └── PackRoot
│       ├── Front (Procedural Mesh + pouch-foil)
│       ├── Back (Procedural Mesh + Center Fin + pouch-foil)
│       ├── Sides (Procedural Continuous Gusset Mesh + pouch-foil)
│       └── MascotRig (MascotShadow, MascotBody, EyeLeft, EyeRight, Mouth + pouch-mascot)
└── Canvas (挂载 PackPrototypeController)
    ├── Camera (UI_2D Ortho, priority=1073741824, Clear=DEPTH_ONLY)
    └── PrototypeControls
        ├── TopStatus (当前主题/模式 + FPS / 帧时间 / DrawCalls / Mesh 数)
        └── ControlsDock (6 主题按钮、God 切换、Stage 暗亮切换、Intro 重播、Free/Front/Side/Back 视角、Reduced Motion 切换)
```

---

## 5. 动画算法与坐标转换

实现于纯 TypeScript 模块 [SpringValue.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/SpringValue.ts) 与 [PackMotionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackMotionController.ts)：

- **半隐式 Euler 阻尼弹簧**：完全一致实现 `omega = 2π / response`、`k = omega²`、`c = 4π(1 - bounce) / response`，帧 `dt` 上限 `0.05s`，子步长不超过 `1/240s`；主姿态采用 `response = 0.7, bounce = 0.28`，瞳孔跟随采用 `response = 0.18, bounce = 0.3`。
- **入场与闲置周期**：入场初值由右上方大角度旋转切入（`x = +2.2, y = +0.24, ry = -200°, rz = -16°`），并在 `900ms` 后切换为 `idle`（`reducedMotion` 下立即静止为 `0ms`）；闲置态包含 `sin(1.4t)` 悬浮、`sin(0.9t)*1.6°` 摆动、4.2–7.0s 随机轻推与 2.2–5.4s 自然眨眼（165ms）。
- **CSS3D → Cocos 右手坐标系转换**：
  - CSS `+Y` 向下 → Cocos `-Y`；
  - CSS `rotateX(+deg)` 上沿后仰 → Cocos `euler.x = -deg`（鼠标上移 `ny = -1` 时 `rx = -16°`）；
  - CSS `rotateY(+deg)` 右侧后退 → Cocos `euler.y = +deg`（鼠标右移 `nx = +1` 时 `ry = +22°`）；
  - CSS `rotateZ(+deg)` 顺时针 → Cocos `euler.z = -deg`。
  - 对应 `shineOpacity` 与 `hueShift` 反算回原 `cssRx = -euler.x` 以保持反光映射方向一致。

---

## 6. 后续 S2.2 动态撕裂接入方式

本阶段已在几何、UV 与数据契约层为 S2.2 预留清晰接入点，未过度封装：

1. **契约接口**：[PackGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackGeometry.ts) 已定义 `TearVertex`、`TearContour97` 与 `PackFaceOptions`。
2. **97 点动态轮廓注入**：S2.2 生成 96 段 97 点扰动撕裂边界 `tearVertices`（`xPercent ∈ [0, 100]`, `yPercent ∈ [8.0, 19.5]`, `lipWidth`）后，按 `v = yPercent / 100` 将袋身网格拆分为：
   - **主体袋身（Body）**：在撕裂点 `tipX` 已撕区段使用 `tearYAt(u)` 作为顶部裁剪边界，生成铝箔亮边唇线（`lipWidth`）与对应 UV（保持 `uv = (u, v)` 不变，因此 `printMap` 上的 `◀ TEAR SEAL ⟶`、虚线与折痕会随拓扑精确裁剪，不会出现整张不可裁剪覆盖层）；
   - **卷曲撕条（TearStrip）**：取 `0 .. tearYAt(u)` 区域按粗/细指针划分为 8 或 12 段子切片网格或关节节点链，继续沿用统一 `(u, v)` 使顶部锯齿与撕裂提示文字随撕条一起卷曲飞离；
   - **侧边收口（Sides）**：已撕端通过 `options.vRange = [tearVAtEdge, 0.918]` 重新采样 `buildSideGussetMesh` 顶部起始位置，与原 `main.js:603-608` 对齐。

---

## 7. 主要变更文件

| 文件 | 职责 |
|---|---|
| [SpringValue.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/SpringValue.ts) | 纯 TS 半隐式 Euler 阻尼弹簧及 240Hz 子步进 |
| [PackThemeData.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackThemeData.ts) | 6 种主题色板、God Pack 色板、品牌文案与吉祥物绑定坐标 |
| [PackGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackGeometry.ts) | 正/背（含中封鳍片）/连续侧边程序化网格与 S2.2 撕裂接口 |
| [PackMotionController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackMotionController.ts) | 纯 TS 入场、悬浮、鼠标/触摸倾斜、瞳孔、眨眼与动态材质参数 |
| [pack-core.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/pack-core.test.mjs) | 脱离 Creator 独立运行的数值/几何/纯度校验脚本 |
| [pouch-foil.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-foil.effect) | 9 层金属铝箔 Unlit 自定义 Shader（含 God Pack、鳍片、拉丝、折痕与反光） |
| [pouch-mascot.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-mascot.effect) | 支持实时 RGB 色相偏移与投影模式的透明 Unlit Shader |
| [PackPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrintBuilder.ts) | 正/背面印刷、预烘焙折痕贴图、瞳孔与微笑贴图生成器 |
| [PackView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackView.ts) | 包装三维节点装配、材质驱动与零逐帧分配更新 |
| [PackPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrototypeController.ts) | 展台背景占位、输入响应、调试 UI 与实时性能统计 |
| [PackPrototype.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/PackPrototype.scene) | S2.1 独立验证场景（及 `.meta`） |
| [mascot.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/mascot.png) | 原项目 MIT 吉祥物贴图（附 [LICENSE-MIT-SimpleMkt.txt](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/LICENSE-MIT-SimpleMkt.txt)） |
| [ROADMAP.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md) / [PRISM-S1.1-report.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S1.1-report.md) | 同步阶段状态与历史记录 |

---

## 8. 逐项验收（S2.1-01 至 S2.1-12）

| 编号 | 状态 | 真实证据 |
|---|---|---|
| S2.1-01 | PASS | `DEFAULT_PACK_DIMENSIONS` 严格保持 `0.69:1`（`1.38 : 2.0`），测试脚本断言通过；实机截图 `cocos-front-dark.png` 与 `orig-front-dark.png` 轮廓比例一致。 |
| S2.1-02 | PASS | 正面、背面、连续左右侧边完整，背面文字与条码无镜像（`cocos-back.png`），正背与鳍片之间无穿面、裂缝或 Z-fighting。 |
| S2.1-03 | PASS | `cocos-front-dark.png`、`cocos-side.png`、`cocos-back.png` 清晰可见 28 齿锯齿、6.8% 热压封口、`11.4%` V 型缺口、弧形侧边厚度与背面中封鳍片。 |
| S2.1-04 | PASS | `pouch-foil.effect` 实现枕式梯度、纵向拉丝、压纹槽、一次生成折痕/褶皱、108° 反光与边缘转折，多层金属质感明确。 |
| S2.1-05 | PASS | 6 种主题与 God Pack 黑金幻彩外观可通过 UI 与调试接口正常切换（实测 `VIOLET`、`EMERALD`、`GOD PACK` 等，数据表覆盖全部 6 主题）。 |
| S2.1-06 | PASS | 入场弹簧、900ms 状态切换、鼠标跟随倾斜（实测 `(rx=-7.19°, ry=14.29°, rz=-0.95°)`）、指针离开回正与动态反光均实测通过。 |
| S2.1-07 | PASS | 正/背面印刷、条码、MIT 吉祥物、星轨圆环、瞳孔跟随及自然眨眼表现正常（`cocos-front-dark.png`、`cocos-tilt-glint.png`、`cocos-back.png`）。 |
| S2.1-08 | PASS | 统一 `U/V/Z` 坐标、三面分离几何与 `TearContour97` 契约已就绪，第 6 节给出 S2.2 接入方案。 |
| S2.1-09 | PASS | Creator 3.8.8 CLI 双端构建均完成 `Register PackPrototypeController` 与 Effect 编译，0 缺失脚本、Effect 或资源错误。 |
| S2.1-10 | PASS | `web-desktop` 与 `web-mobile` 官方 CLI 构建均以退出码 **36** 成功，且经本机 HTTP + Chrome WebGL 实测运行，控制台 error/exception 均为 **0**。 |
| S2.1-11 | PARTIAL（真机待测） | Desktop 视口（`1440×1080`）与 Mobile 视口（`390×844`）均可用；基线数据见第 9 节。**移动真机未进行实地触控与性能测试，明确标记为 UNTESTED。** |
| S2.1-12 | PASS（待用户签收） | 已在 `local/reference/s2.1/` 保存原站与 Cocos 正/侧/背/反光/God Pack 对照截图，待用户最终视觉确认。 |

---

## 9. 实际运行、构建与性能基线

- **核心数值测试**：`node tests/core/pack-core.test.mjs` → `pack-core.test.mjs: ALL TESTS PASSED`（包含弹簧收敛、回弹过冲 `(1.02, 1.1)`、NaN 保护、30/60/120fps 步长稳定性、0.05s `dt` 夹紧、几何/UV 边界、900ms 入场状态与纯度检查）。
- **Web Desktop 构建**：`E:\cocos\editor\Creator\3.8.8\CocosCreator.exe --project F:\proj\PRISM-HOLO-Cocos --build "platform=web-desktop;startScene=12689b58-e405-4ae5-8b87-902dd5bebd6c"` → **退出码 36**（日志：`local/build-logs/s21-desktop.log`）。
- **Web Mobile 构建**：同参数 `platform=web-mobile` → **退出码 36**（日志：`local/build-logs/s21-mobile.log`）。
- **HTTP 与无头 Chrome WebGL 运行检查**（`http://127.0.0.1:8766/`，SwiftShader 软件 WebGL 渲染环境）：
  - `web-desktop`（`1440×1080`）：场景加载 ~12.9ms，FPS **24**，平均帧时间 **41.22ms**，DrawCalls **40**，程序化 Mesh **6**（含正/背/侧边/吉祥物体/眼/嘴+阴影/背景），控制台 error/exception **0**。
  - `web-mobile`（`390×844` DPR 2）：场景加载 ~11.4ms，FPS **16**，平均帧时间 **63.96ms**，DrawCalls **40**，程序化 Mesh **6**，控制台 error/exception **0**。
  - 注：上述帧率为无头 Chrome SwiftShader CPU 软件光栅化基线，不代表硬件 GPU 或移动真机实际帧率。

---

## 10. 当前视觉差异与已知问题

1. **展台背景差异**：遵循品牌版权要求，Cocos 版使用自制程序化渐变与立柱纹理占位背景，未复制原项目 `assets/brand/` 专有光学玻璃展台贴图与品牌字标。
2. **Web Desktop 默认模板尺寸**：Creator 3.8.8 `web-desktop` 默认发布模板分辨率为 `1280×960` 居中卡片（带标题栏），在高度 ≤ 800px 的桌面窗口中需轻微滚动才能看到底部调试按钮；`1440×1080` 或全屏下完整显示（后续正式游戏阶段可根据需求调整发布模板适配全视口）。
3. **DrawCalls 基线（40）**：调试 UI（15+ 个按钮与独立 Label/Graphics）占用了大部分 UI DrawCalls；卡包 3D 本体（正/背/侧/阴影/吉祥物/双眼/嘴）本身仅占少量 DrawCalls。
4. **移动真机待测**：本次仅在桌面无头浏览器模拟 `390×844` 移动视口，尚未在真实手机硬件上验证触控响应与帧率。

---

## 11. 用户需要进行的人工操作

1. 在 Creator 3.8.8 中打开 `assets/scenes/PackPrototype.scene`（或通过 HTTP 启动 `build/web-desktop/` 与 `build/web-mobile/`）进行正面、侧面、背面、6 主题、God Pack、暗亮舞台与动态反光的**最终视觉验收**。
2. 在**移动真机浏览器**中打开 `web-mobile` 构建，确认触摸倾斜、释放回正与实际帧率表现。
3. 验收通过后指示是否进入 **S2.2（卡包动态撕裂、97 点轮廓更新与卷曲封条）**。
