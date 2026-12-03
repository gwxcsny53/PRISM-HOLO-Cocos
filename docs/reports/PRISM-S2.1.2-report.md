# PRISM-S2.1.2 · 卡包几何收尾报告

日期：2026-12-03（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`20765ca47cb2c381154a32bed511559da17d4ed1`

---

## 1. 排查确认的几何问题

针对 [PackGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackGeometry.ts) 逐项审计发现以下三类结构性缺陷：

1. **GEO-01（背部中封鳍片三角形绕序反转）**：
   - `buildBackMesh` 中鳍片顶点沿 `+finHalfW`（`+X`）→ `-finHalfW`（`-X`）排列（与 `buildFaceGrid` 从 `-X` 到 `+X` 相反），却沿用了背面网格 `(tl, br, bl)` / `(tl, tr, br)` 索引绕序，导致几何法线实际朝向 **`+Z`（袋身内部）**。在 `pouch-foil.effect` 开启 `cullMode: back` 时，物理 3D 鳍片从背面观察会被完全背面剔除，同时鳍片上下两端无封口三角面。
2. **GEO-02（锯齿零面积退化三角形与边界未闭合/T-junction）**：
   - `buildFaceGrid` 首行锯齿谷底（`v = toothV`）与第 1 行（`rows[1] = toothV`）重合、底行锯齿谷底与倒数第 2 行重合，每张正背面各产生 56 个零面积退化三角形（共 112 个）。
   - `buildSideGussetMesh` 原先仅在 `[0.115, 0.918]` 区间独立均匀采样 13 行，与正面/背面的 `buildRowStops` 特征行（`0.068` 封口肩部、`0.100`、`0.106`、`0.114` 激光易撕缺口、`0.122`、`0.900` 等）不对齐，存在 T-junction；且上下锯齿封口边缘（`0..toothV` 与 `1-toothV..1`）以及肩部/缺口处未闭合。
3. **GEO-03（`vRange` 裁剪范围不一致）**：
   - `buildBackMesh` 中封鳍片固定使用 `buildRowStops(dims, 0.02, 0.98)`，忽略了传入的 `options?.vRange`，导致裁剪时鳍片会伸出背面主体之外。
   - `buildSideGussetMesh` 将侧边硬编码截断到 `[0.115, 0.918]`，且空区间分支会写入一个零面积占位三角形。

---

## 2. 修复方式

全部修改严格局限在 [PackGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackGeometry.ts) 与测试 [pack-core.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/pack-core.test.mjs)，保留原有外观轮廓、尺寸比例（`0.69:1`）、Shader（含 `cullMode: back`）、主题、动画与 S2.1.1 吉祥物实现不变：

1. **修正背部中封鳍片绕序与端盖封口（GEO-01）**：
   - 保持鳍片顶点由观察者左 `+finHalfW`（`u = 0.445`）至右 `-finHalfW`（`u = 0.555`）排列以确保与背面 UV 一致，将鳍片侧面与顶脊索引改为 `(tl, bl, br)` / `(tl, br, tr)`，使所有鳍片面法线朝向 `-Z` 及外侧斜边。
   - 新增鳍片顶部（`+Y` 朝外）与底部（`-Y` 朝外）封口三角形，保证物理鳍片闭合且在 `cullMode: back` 下正常渲染。
2. **消除零面积三角形并闭合全部接缝（GEO-02）**：
   - `buildFaceGrid` 引入 `pushNonDegenerateTriangle`，在锯齿谷底重合边跳过零面积半三角形，每半齿仅保留有效锯齿三角形。
   - `buildSideGussetMesh` 改为与正面/背面共用 `buildRowStops(dims, sideVMin, sideVMax)`（`sideVMin = vMin <= 1e-6 ? toothV : vMin`，`sideVMax = vMax >= 1 - 1e-6 ? 1 - toothV : vMax`），使左右侧边前后缘（`±90°`）与正背边缘顶点位置 1:1 精确吻合，同时在 `v ∈ (0.116, 0.916)` 保留原 `sin(pi*t)^0.8` 弧面鼓包，封口肩部与 `0.114` 缺口平滑收平。
   - 新增 `appendSawtoothSealCap`，当 `vRange` 包含顶部或底部锯齿边缘时，在正背锯齿边缘之间生成朝向 `+Y` / `-Y` 的封口三角带，实现整包封口闭合；空子区间返回空网格而非零面积占位三角形。
3. **统一 `vRange` 裁剪与明确 UV 镜像关系（GEO-03）**：
   - 三大构建器统一通过 `normalizeVRange` 规范 `[vMin, vMax] ∈ [0, 1]`。
   - `buildBackMesh` 将鳍片纵向范围裁剪至 `[max(vMin, 0.02), min(vMax, 0.98)]`，若区间为空则不生成鳍片。
   - 保持并验证物理坐标与 UV 关系：正面 `uFront = uPos`、背面 `uBack = 1 - uPos`（同物理 `(x, y)` 满足 `uFront + uBack = 1` 且 `vFront = vBack`），确保背面印刷与条码不镜像。

---

## 3. 测试与回归验收结果

### 3.1 几何单测（GEO-04，[pack-core.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/pack-core.test.mjs)）
运行 `node tests/core/pack-core.test.mjs` → **`pack-core.test.mjs: ALL TESTS PASSED`**：
- **三角形绕序与几何法线**：逐三角面校验正面全部朝 `+Z`、背面及鳍片朝 `-Z`（鳍片上下端盖朝 `+Y`/`-Y`）、左右侧壁朝 `-X`/`+X`、上下锯齿封口朝 `+Y`/`-Y`。
- **零面积三角形检查**：正面、背面、侧边及裁剪网格中所有三角形面积 `> 1e-9`（0 个退化三角形）。
- **边界一致性与封口闭合**：验证正面/背面所有左右边缘顶点及上下锯齿外缘顶点均在 `buildSideGussetMesh` 中存在 `< 1e-5` 匹配点。
- **`vRange` 裁剪范围**：验证 `[0.2, 0.8]` 与 `[0.0, 0.15]` 裁剪下正面、背面（含中封鳍片）与侧边的顶点 Y 坐标及 `uv.v` 严格落入对应范围。
- **正背面 UV 镜像**：逐点验证同 `(x, y)` 处 `uFront + uBack = 1` 且 `vFront = vBack`。

### 3.2 构建与实机回归
- **Creator 3.8.8 CLI 构建**：`web-desktop` 与 `web-mobile`（启动场景 `PackPrototype.scene`）均以退出码 **36** 成功（日志位于本地忽略目录 `local/build-logs/s212-*.log`）。
- **HTTP + 无头 Chrome WebGL 回归验证**（`http://127.0.0.1:8766/`，截图位于本地忽略目录 `local/reference/s2.1.2/`）：
  - `s212-front.png`、`s212-tilt-corner.png`：正面轮廓、材质、主题、动态反光及 S2.1.1 吉祥物表情无任何回归（DrawCalls **36**，Meshes **4**）。
  - `s212-side.png`：74° 侧视下上下锯齿封口闭合、肩部与 `11.4%` V 型缺口衔接完整、无裂缝。
  - `s212-back-angled.png`、`s212-back-180.png`：背面 `cullMode: back` 下物理隆起的中封鳍片高光与倒角清晰可见，背面印刷与条码正常不镜像。
  - `s212-mobile.png`（`390×844` DPR 2）：渲染正常；`desktopLogs` 与 `mobileLogs` 控制台 error/warning/exception 均为 **0**。

---

## 4. S2.2 动态撕裂接入条件

完成 S2.1.2 几何收尾后，S2.2 可直接基于当前统一模型与契约实现 97 点动态撕裂：
1. **统一接口契约**：`TearVertex`、`TearContour97` 与 `PackFaceOptions` 已保留在 `PackGeometry.ts`，可直接接收原项目 `96` 段 `97` 点扰动轮廓（`xPercent`, `yPercent`, `lipWidth`）。
2. **一致的拓扑与 UV 裁剪基准**：正背面与侧边已共用 `buildRowStops` 特征停靠点与 `vRange` 规范化逻辑，且已消除锯齿谷底退化面；S2.2 可按撕裂边界 `tearYAt(u)` 将上部 `0 .. tearV` 拆为 8/12 段卷曲撕条网格、将下部 `tearV .. 1` 作为主体袋身，同时复用 `sideVMin = tearVAtEdge` 裁剪侧边顶部起点。
3. **防穿透与防镜像就绪**：背面与中封鳍片均已修正为正确 `-Z` 外向绕序及 `cullMode: back`；正背面维持 `uFront + uBack = 1` 与 `vFront = vBack`，撕条翻卷露出铝箔内衬或背面印刷时无需额外修补坐标翻转。

---

## 5. 变更文件与边界确认

- [PackGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/PackGeometry.ts)
- [pack-core.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/pack-core.test.mjs)
- [PRISM-S2.1.2-report.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.1.2-report.md)

原参考仓库 `F:\proj\prism-holo-pack` 未修改（`git diff --exit-code` 为空）。本次仅完成几何收尾，停止于 S2.1.2，不进入 S2.2，等待代码审查。
