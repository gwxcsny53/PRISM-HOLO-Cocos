# PRISM-S2.2.1 · 动态撕裂几何开发报告

日期：2026-12-03（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`5e9d618f7ebacf974fbd07ed950bd5a5f98a6e62`

---

## 1. 任务目标与范围边界

S2.2.1 在 S2.1、S2.1.1（单 Quad 合成吉祥物）和 S2.1.2（几何闭合与中封鳍片外向绕序）验收基线上，完成卡包顶部的 **97 点随机/转向撕裂轮廓** 与 **动态互补三维撕裂网格** 开发，并用可编程动态网格和调测按钮验证连续撕裂状态变化。

严格遵守阶段边界：
- **已完成**：纯 TS 撕裂轮廓算法、Body / TearStrip / Silver Lining / BackCenterFin / SideGusset / Foil Lip 动态构建、`DynamicPackMesh` GPU 更新封装、`pouch-tear-lip.effect`、`PackView` 与 `PackPrototypeController` 调试验证 UI、核心单测、双 Web 构建及无头 Chrome WebGL 实机连续验证。
- **未提前实现（留归 S2.2.2 及后续阶段）**：8/12 分段铰链卷曲动画、剥离飞出、指针拖拽与自动补全、开包抽卡、吉祥物皱眉表情、彩虹飘带、粒子与音频。

---

## 2. 算法对等与架构设计

核心模块保持零 `cc` / `DOM` / `window` 依赖，所有实现可定位到原项目源码：

### 2.1 TGE-01：97 点撕裂轮廓与转向算法（[TearGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearGeometry.ts)）
- **数据结构**：导出 `TEAR_SEGMENTS = 96`、`TEAR_VERTEX_COUNT = 97`、`TearDirection = 1 | -1`、`TearVertex`（`xPercent`, `yPercent`, `baseY`, `microTooth`, `lipWidth`, `bendOffset`）与 `TearContour97`，并在 [PackGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackGeometry.ts) 重新导出同一契约以避免类型分裂。
- **`generateTearLine(rng?)`**：严格对照原项目 `src/main.js:485-507`（`curlTightness = rand(0.7, 1.38)`、`slope = rand(-7.0, 7.0)`、`arch = rand(-2.8, 2.8)`、`waveFreq = rand(1.6, 3.4)`、`waveAmp = rand(0.3, 1.05)`、`startY = rand(10.6, 13.8)`；游走漂移 `drift` 每步 `rand(-0.24, 0.24)` 且 `5%` 概率叠加 `rand(-1.4, 1.4)` 并夹紧于 `[-2.1, 2.1]`；微齿 `microTooth = rand(-0.4, 0.4) + (rng < 0.14 ? rand(-1.15, 1.15) : 0)`；断茬宽度 `lipWidth = rng < 0.12 ? rand(1.2, 2.05) : rand(0.36, 1.08)`），并保留最终 `yPercent = clamp(baseY + bendOffset, 8.0, 19.5) + microTooth`（相加后不再二次 clamp）。
- **`tearYAt(contour, uPercent)` & `steerRemainingTear(contour, steerSlope, progress, dir)`**：对照 `src/main.js:509-521`，以 `pivotIdx = clamp(round((dir > 0 ? progress : 1 - progress) * 96), 0, 96)` 为支点，按 `dir = 1`（LTR）与 `dir = -1`（RTL）遍历全部未撕区顶点 `i`，依距支点水平百分比距离 `dist = abs(i - pivotIdx) * 100 / 96` 对弯曲偏移量线性叠加 `pivotBend + steerSlope * dist`，再通过 `applyVertexBend` 更新。
- **共享切口折线**：`buildCutPolyline` 与 `evalCutPolyline` 生成各网格共用的单调切口折线采样，尽量减少切口边界不对齐和缝隙风险（全量封闭连接边拓扑验证将在后续切片与卷曲阶段继续完善）。

### 2.2 TGE-02 ~ TGE-05：动态互补网格构建（[TearMeshBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearMeshBuilder.ts)）
- **网格拆分与互补性**：`buildTearMeshBundle` 在 `progress <= 1e-5` 时保持 S2.1.2 原始整包几何（仅 `bodyFront`, `bodyBack`, `bodySides` 非空，其余 7 个动态子网返回空数组）；`progress > 0` 时输出 10 组互补网格：
  - 下部袋身：`bodyFront`、`bodyBack`、`bodySides`、`bodyLipFront`、`bodyLipBack`
  - 上部撕条：`stripFront`、`stripLining`、`stripBack`、`stripSides`、`stripLipFront`
- **统一列采样与单元格裁剪（TGE-02 / TGE-03）**：正背面与撕条共用统一 `uCols` 网格列和原项目 `S2.1.2` `buildRowStops` 停靠行；沿切口区间 `[uStart, uEnd]` 用 `clipPolyByCutLine` 将每个矩形网格单元精确裁为“下方归袋身、上方归撕条”的互补凸多边形并做扇形三角化，保持正背面 `uFront + uBack = 1` 与 `vFront = vBack` 镜像契约以及全部 `-Z` / `+Z` 外向绕序。
- **背部中封鳍片与侧壁裁剪（TGE-04）**：背部中封鳍片各行及顶脊同步按 `vCut(u)` 精确截断至袋身和撕条，顶/底端盖按实际保留区间封口；仅被撕至边缘的一侧侧壁随 `vCutEdge` 裁分为 `bodySides` 与 `stripSides`，并将侧边袋身弧面鼓包顶部无缝平顺移至 `max(0.116, vCutEdge + 0.014)`，不产生悬浮侧边残片。
- **铝箔断茬与内衬（TGE-05）**：沿已撕切口生成 `bodyLipFront`、`bodyLipBack` 与 `stripLipFront` 铝箔窄带，宽度采用顶点 `lipWidth` 映射并做表面微偏置（`+0.0045`）避免与袋身 Z-fighting。
- **S2.2.2 切片预留契约**：提供 `buildTearStripSlice` 与 `TearStripSliceBundle`，已通过 12 等分面积守恒单测。

---

## 3. Cocos Creator 3.8.8 动态渲染集成

通过核对本机引擎源码 `E:\cocos\editor\Creator\3.8.8\resources\resources\3d\engine\`（`cocos/3d/misc/create-mesh.ts`、`cocos/3d/assets/mesh.ts`、`cocos/3d/framework/mesh-renderer.ts`）：
1. **动态 Mesh 封装（[DynamicPackMesh.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/DynamicPackMesh.ts)）**：
   - 使用 `utils.MeshUtils.createDynamicMesh(0, initGeom, undefined, { maxSubMeshes: 1, maxSubMeshVertices, maxSubMeshIndices })` 创建可复用的单 SubMesh GPU 缓冲，初始化写入 1 个占位三角保证 `createDynamicMesh` 正确建立全部顶点属性与 16-bit `indexView`。
   - 更新时复用预分配 `Float32Array` / `Uint16Array`，通过 `mesh.updateSubMesh(0, geom)` + `renderer.onGeometryChanged()` 刷新几何与包围盒；空几何时置 `node.active = false`；超出容量时自动 2× 扩容；进度静止时零重算、零上传。
2. **铝箔断茬与内衬着色器（[pouch-tear-lip.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-tear-lip.effect)）**：
   - 移植原 `src/styles.css:949-1016` 100° 多停靠银白铝箔断茬渐变（`modeParams.x < 0.5`）与 97° 银白内衬质感（`modeParams.x >= 0.5`），随 `glintX` 联动微高光偏移，`cullMode: back`、`depthTest: true`、`depthWrite: true`。
3. **场景视图与调试交互（[PackView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackView.ts) & [PackPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrototypeController.ts)）**：
   - `PackView` 以 10 个 `DynamicPackMesh` 与 `TearStripRoot` 替代原静态 `Front`/`Back`/`Sides`，保留 S2.1.1 单 Quad 吉祥物深度与表情渲染不变。支持 `'in-place'` 原位配合观察与 `'separate'` 掀开检查（仅变换 `TearStripRoot` 位姿，不触发网格重建）。
   - `PackPrototypeController` 在底部控制台新增第 3 行按钮：`Tear -` / `Tear +`、`Dir: LTR/RTL`、`NewLine`、`Steer -` / `Steer +`、`Strip: In/Sep`、`Reset`，并扩展 `window.__PRISM_PACK_DEBUG__`（`setTearState`、`steerTear`、`regenerateTearLine`、`resetTear`、`getStats`）。

---

## 4. 主要变更文件清单

- 新增核心与测试：
  - [TearGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearGeometry.ts)（含 `.meta`）
  - [TearMeshBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearMeshBuilder.ts)（含 `.meta`）
  - [tear-geometry.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/tear-geometry.test.mjs)
- 修改核心：
  - [PackGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackGeometry.ts)
- 新增与修改 Cocos 渲染/控制：
  - [pouch-tear-lip.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-tear-lip.effect)（含 `.meta`）
  - [DynamicPackMesh.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/DynamicPackMesh.ts)（含 `.meta`）
  - [PackView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackView.ts)
  - [PackPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrototypeController.ts)
- 文档：
  - [PRISM-S2.2.1-report.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.2.1-report.md)
  - [ROADMAP.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md)

---

## 5. 真实测试与构建验证证据

1. **核心算法与几何单测**：
   - `node tests/core/pack-core.test.mjs` → **`pack-core.test.mjs: ALL TESTS PASSED`**
   - `node tests/core/tear-geometry.test.mjs` → **`tear-geometry.test.mjs: ALL TESTS PASSED`**（覆盖同种子可复现、97 点结构、严格 X 递增、未二次 clamp、lipWidth 范围、`tearYAt`、LTR/RTL 转向、3 种子 × 2 方向 × 3 转向 × 11 进度全覆盖面积守恒、零退化面/法线方向/UV 范围校验、40+ 共有切口点验证及 12 分段切片面积守恒）。
2. **Cocos Creator 3.8.8 双 Web 构建**：
   - `web-desktop` CLI 构建（`startScene=12689b58-e405-4ae5-8b87-902dd5bebd6c`）：`DESKTOP_EXIT=36`（耗时 10.7s，0 脚本/着色器错误）。
   - `web-mobile` CLI 构建：`MOBILE_EXIT=36`（耗时 10.6s，0 脚本/着色器错误）。
   - 全部新增资产（`pouch-tear-lip.effect`、`DynamicPackMesh.ts`、`TearGeometry.ts`、`TearMeshBuilder.ts`）均具备对应 `.meta` 文件。
3. **HTTP + 无头 Chrome WebGL 实机连续验证**（`http://127.0.0.1:8766/`，截图与指标保存在本地忽略目录 `local/reference/s2.2.1/`）：
   - 关键指标实测（Desktop `1280×720`）：
     - `p=0` 未撕封口：`DC=52`、`Meshes=4`、`verts=5916`、`idx=32136`、`updateMs=2.4`
     - `p=0.25` LTR：`DC=59`、`Meshes=11`、`verts=30775`、`idx=49089`、`updateMs=21.5`
     - `p=0.50` LTR：`DC=59`、`Meshes=11`、`verts=41705`、`idx=65463`、`updateMs=22.0`（单独切换 `separate` 模式时 `updateMs=13.7`）
     - `p=0.75` LTR：`DC=59`、`Meshes=11`、`verts=52387`、`idx=81453`、`updateMs=20.4`
     - `p=1.00` 全撕：`DC=59`、`Meshes=11`、`verts=62350`、`idx=96420`、`updateMs=29.2`
     - `p=0.50` RTL：`DC=59`、`Meshes=11`、`verts=41265`、`idx=64803`、`updateMs=13.6`
     - 切回 `Reset`：`DC=52`、`Meshes=4`、`verts=5916`、`idx=32136`、`updateMs=2.1`
   - 连续压力循环（10 轮进度扫掠 `0→1` 共 210 次动态重建 + 5 次 `resetTear` + 5 次 `regenerateTearLine` + LTR/RTL 翻转 + 主题切换）：`minMs=1.6`、`avgMs=16.39`、`maxMs=57.5`；循环结束后状态一致、无内存/网格数膨胀；`web-mobile`（`390×844` DPR 2）下 3 行底部调试按钮与立体撕裂渲染清晰无遮挡。
   - 控制台错误核查：`PAGE_ERRORS=0`；1 条 `CONSOLE_ERROR`（`status 404`）经 CDP `Network.responseReceived` 定位为开发服务器根路径缺失 `http://127.0.0.1:8766/favicon.ico`，工程脚本、资源与 WebGL 渲染错误均为 **0**。

---

## 6. 验收条款对照表（TGE-A01 .. TGE-A12）

| 编号 | 验收要求 | 验证方法与结果 | 状态 |
| :--- | :--- | :--- | :--- |
| **TGE-A01** | 纯 TS 97 点撕裂轮廓与原 `main.js:451-527` 对等，无引擎依赖 | `tear-geometry.test.mjs` 全通过；静态无 `cc`/`DOM`/`window` 引用 | **PASS** |
| **TGE-A02** | 相同 RNG 种子产生完全一致的 97 点轮廓与属性 | `tear-geometry.test.mjs` 同种子逐字段全等断言 | **PASS** |
| **TGE-A03** | LTR / RTL 转向算法仅作用于未撕侧并线性递推弯曲量 | `tear-geometry.test.mjs` + 实机 `cocos-tear-steered.png` / `rtl-50.png` 视觉确认 | **PASS** |
| **TGE-A04** | Body 与 TearStrip 网格互补、面积守恒、共有切口对齐与零退化面 | `tear-geometry.test.mjs`（198 种组合零异常，40+ 切口重合点）；实机无可见裂缝 | **PASS** |
| **TGE-A05** | 正背面 UV 保持 `uFront + uBack = 1` 且印刷不镜像 | `tear-geometry.test.mjs` 校验 + `cocos-tear-back-50.png` 背面文字与条码正常 | **PASS** |
| **TGE-A06** | 背部中封鳍片随撕裂进度与轮廓精确裁剪，保持 `-Z` 外向法线 | `tear-geometry.test.mjs` + `cocos-tear-back-50.png` 鳍片干净断口 | **PASS** |
| **TGE-A07** | 侧壁（Side Gusset）仅截断被撕侧，不留悬空残片且平顺过渡 | `tear-geometry.test.mjs` + `cocos-tear-side-50.png` 实机侧面检查 | **PASS** |
| **TGE-A08** | 铝箔断茬与内衬网格贴合切口并遵循 `lipWidth` 与 `pouch-tear-lip.effect` | 实机 `ltr-50-separate.png`、`side-50.png` 银白断茬与内衬清晰无 Z-fighting | **PASS** |
| **TGE-A09** | 使用 Creator 3.8.8 `createDynamicMesh` + `updateSubMesh`，非拖拽变化零分配/零重建 | `DynamicPackMesh.ts` 复用预分配缓冲，`PackView` dirty 判断 + `stripInspectMode` 仅变换节点 | **PASS** |
| **TGE-A10** | 主题切换、`p=0` 基线、S2.1.1 吉祥物表情及 S2.1.2 闭合轮廓无回归 | `cocos-tear-ltr-0.png`、`reset.png`、`theme-crimson-50.png` 确认主题同步且无回归 | **PASS** |
| **TGE-A11** | `web-desktop` 与 `web-mobile` 双平台编译构建及实机交互 UI 可用 | CLI 双构建 `EXIT=36`；390×844 移动端 3 行控制台排版清晰 | **PASS** |
| **TGE-A12** | 10 轮连续进度扫掠、Reset 与 Regenerate 压力测试稳定 | 210 次扫掠无崩溃、无资源泄漏、`PAGE_ERRORS=0` | **PASS** |

---

## 7. S2.2.2 接入条件与已知限制

1. **S2.2.2 接入条件已就绪**：
   - `buildTearStripSlice` 已实现按 `[0..1]` 分段的 TearStrip 切分并通过 12 分段面积守恒单测，S2.2.2 可直接把 `stripFront/Lining/Back/Sides/Lip` 替换为 8/12 段铰链网格，使用 `TearContour97.curlTightness` 与原 `main.js:612-659` 物理角曲线驱动逐段卷曲。
   - `TearContour97` 实例支持在单包整个拖拽生命周期内持续原地转向并触发增量刷新。
2. **已知限制与性能备注**：
   - 在软件光栅无头 SwiftShader 环境下全量重建 `16×40` 网格平均耗时 `16.39ms`（100% 时 10 个子网共计 `62,350` 顶点 / `96,420` 索引，均在 `Uint16` 65535 上限以内）。在桌面/手机真实硬件上将显著更快；若 S2.2.2 拖拽帧预算需要进一步压缩，可在未撕区保持与上一帧相同行裁剪区间时跳过底层未变化行重组。
   - 本次仅完成 S2.2.1，停止于本阶段。原参考仓库 `F:\proj\prism-holo-pack` `git diff --exit-code` 为空（未做任何修改）。

---

## 8. 修订说明（S2.2.2 审查同步修正）

- 依据 `src/main.js:485-521` 与 [TearGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearGeometry.ts) 实际源码，更正第 2.1 节与 `TGE-A03` 中关于 `generateTearLine`（`drift` 5% 阶跃与随机范围）、`lipWidth`（12% 概率 `1.2..2.05` / 其余 `0.36..1.08`）以及 `steerRemainingTear`（全剩余顶点线性 `dist` 叠加而非前 15 顶点指数衰减）的文字描述。
- 将 `buildCutPolyline` / `TGE-A04` 对接缝与 T-junction 的表述修正为基于实测重合点与面积守恒的边界减少策略，避免未证明全量拓扑封闭前的绝对化措辞。
