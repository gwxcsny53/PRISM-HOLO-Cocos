# PRISM-S2.3.1 · 卡牌基础三维表现开发报告

日期：2026-12-03（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`56107055456debdaf98f932e5f313a8c348c9987`

---

## 1. 实现内容

在 `PRISM-HOLO-Cocos` 中完成单张收藏卡牌原型（以原版 `CARD_POOL` 的 **Mochi · `001/012` · Common** 为测试卡牌），并在独立场景 [CardPrototype.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/CardPrototype.scene) 中实现正面、背面、侧面与角色 Z 轴独立浮出的基础三维表现。本阶段严格止步于基础卡牌，未修改 `PackPrototype.scene` 与项目默认启动场景，也未提前引入全息流光、鼠标/触摸倾斜或翻牌动画。

---

## 2. 几何实现方式（S2.3.1-B）

在零 `cc` / `DOM` / `window` 依赖的纯 TypeScript 模块 [CardGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardGeometry.ts) 中实现圆角矩形立体卡牌几何：
- **严格比例与厚度**：
  - 宽度：`DEFAULT_PACK_DIMENSIONS.width * 0.84`（`1.1592`）；
  - 高度：`width * 7 / 5`（`1.62288`，严格 `5:7` 宽高比）；
  - 圆角半径：`width * 0.052`（`0.0602784`，宽度的 `5.2%`）；
  - 物理厚度：`width * (5.8 / 235.2) ≈ 0.02859`（对应原站正面 `+0.6px` 至背面 `-5.2px`）；
  - 角色浮出层（`computeCardCharQuadLayout`）：宽度 `dims.width * 0.77`、`1:1` 比例、`left 11.5% / top 5.2%`，局部偏移 `frontZ + dims.width * 0.14`（对应 `settled` 状态下 `translateZ(14% * W)`）。
- **网格拓扑与防错保障**：
  - `buildRoundedRectPerimeter` 按逆时针生成 `4 * (cornerSegments + 1) = 36` 个唯一圆角外轮廓点及解析法线 `(nx, ny)`、周长参数 `arcU`。
  - **正面**（`buildCardFrontMesh`）：位于 `z = +thickness / 2`，法线 `(0, 0, +1)`，逆时针扇形绕序，`u = (hw + x) / w, v = (hh - y) / h`。
  - **背面**（`buildCardBackMesh`）：位于 `z = -thickness / 2`，法线 `(0, 0, -1)`，反向绕序，`u = (hw - x) / w, v = (hh - y) / h`（满足 `uFront + uBack = 1`），绕 Y 轴旋转 `180°` 查看背面文字与徽章不镜像。
  - **连续侧壁**（`buildCardSideMesh`）：连接 `±thickness / 2` 的闭合循环边缘带，光滑外法线 `(nx, ny, 0)` 与朝外绕序，`arcU` 在接缝处平滑收尾至 `1.0`。
  - **角色 Quad**（`buildCardCharacterQuadMesh`）：独立 `+Z` 平面（不并入卡框网格），保留后续 Z 轴浮出动画能力。
  - 所有网格均通过 `assertUint16MeshBounds` 进行 `Uint16` 顶点/索引守卫。

---

## 3. 数据、材质与纹理实现方式（S2.3.1-A / C / D / E）

1. **卡牌数据契约**（[CardData.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardData.ts)）：
   - 完整移植 `CardRarity`、`RARITY_META`（5 种稀有度）及 `MOCHI_CARD`（`id: 'mochi'`, `name: 'Mochi'`, `tag: 'SPARK'`, `trait: '初生暖焰 · Ember Puff'`, `serial: '001/012'`, `rarity: 'common'`, `rarityMark: '◆'`, `rarityLabel: 'COMMON'`, `edgeColor: '#8c6d5e'`, `textColor: '#231712'` 与全部渐变结构化定义），并保留 `CARD_POOL_PROTOTYPE` 扩展入口。
2. **MIT 角色资产复制**：
   - 从原工程复制 MIT 许可字符图至 [mochi.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/mochi.png)（已生成 `.meta`），保留 [LICENSE-MIT-SimpleMkt.txt](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/LICENSE-MIT-SimpleMkt.txt)，未复制任何 `assets/brand` 品牌资产。
3. **Canvas 2D 高清印刷纹理**（[CardPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts)）：
   - 使用按 CSS 渐变角转换的 `createCssLinearGradient` 与椭圆 `fillEllipticalRadialGradient` 绘制 Canvas 渐变（绝不向 `fillStyle` 传入 CSS 渐变字符串）：
     - **正面 `1024×1434`**：`155deg` 金属框渐变、内嵌高光线框、`art-window`（`left/right 6.4%`, `top 4.8%`, `height 58.6%`）与两层径向火光+暗角+底部地影、下方独立 `card-plaque`（`top 65.4%`, `bottom 4.8%`）含 `Mochi`、`SPARK` 胶囊标签、`初生暖焰 · Ember Puff`、分割线、`NO. 001/012` 与 `◆ COMMON`。
     - **背面 `1024×1434`**：深蓝黑 `155deg` 渐变、同心径向暗纹、精确缩放自 `viewBox 0 0 200 280` 的 Guilloché 双圆角框/切角斜线/虚线圆环/±32°椭圆轨/四角星徽章、中央 `47.2%` 金边徽章与 `◆` 宝石、`ARCHIVE · S01` 与 `PRISM COLLECTIBLE` 标牌。
     - **角色独立透明贴图 `512×512`**：将加载的 `mochi.png` 角色底图叠加柔和投影及眼部高光/微笑嘴形绘制于独立透明画布。
     - **侧壁层压纹理 `16×64`**：基于 `#8c6d5e` 的三层卡芯色带过渡。
4. **基础 Unlit 着色器与视图控制**：
   - [card-base.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-base.effect)：仅包含基础 Unlit `opaque`（technique 0，正面/背面/侧壁 `depthWrite: true, cullMode: back`）与 `transparent`（technique 1，角色 Quad `alpha discard < 0.004`），无任何全息或镜面反射特效。
   - [CardView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardView.ts)：构建并管理 4 个独立 `MeshRenderer` 与材质/贴图生命周期，`destroy()` 统一释放自建 `Mesh`、`Material` 与 `Texture2D`。
   - [CardPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrototypeController.ts)：搭建展示背景、地面柔影与视角调试按钮（`Front` / `Back` / `Side` / `Reset`），初始显示 `Mochi` 正面。

---

## 4. 真实测试与构建验证证据

### 4.1 纯 TS 核心单元测试（最终代码状态下全部重跑通过）

- `node tests/core/card-geometry.test.mjs` → `card-geometry.test.mjs: ALL TESTS PASSED`（验证 Mochi 数据字段、5:7 比例、5.2% 圆角、厚度、77% 角色盒与 14% Z 浮出、正背面法线方向、非镜像背面 UV `uFront + uBack = 1`、侧壁闭合缝与外法线一致性、零退化三角形、Uint16 边界）
- 现有全量回归：
  - `node tests/core/pack-core.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/tear-geometry.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/tear-curl.test.mjs` → `ALL TESTS PASSED`
  - `node tests/core/tear-interaction.test.mjs` → `ALL TESTS PASSED`

### 4.2 Cocos Creator 3.8.8 CLI 双端发布构建

- `web-desktop`（`startScene=cb5d2d95-8d61-4467-886a-ecacb856a19f`）：`DESKTOP_EXIT=36`（零脚本/Shader/资源导入错误，日志 `local/build-logs/build-desktop-s231.out.log`）
- `web-mobile`（`startScene=cb5d2d95-8d61-4467-886a-ecacb856a19f`）：`MOBILE_EXIT=36`（零脚本/Shader/资源导入错误，日志 `local/build-logs/build-mobile-s231.out.log`）
- `settings/v2/packages/builder.json` `git diff` 为空（未更改项目默认启动场景）；`PackPrototype.scene` 未做修改。

### 4.3 真实 HTTP + 无头 Chrome WebGL 运行与截图目视验证

通过 `http://127.0.0.1:8766` 运行 `verify-s231.mjs`，截图存于 Git 忽略目录 `local/reference/s2.3.1/` 并已逐张目视核对：
- **Web Desktop（`1280×720`）**：
  - `desktop-front.png`：正面布局、字体、圆角、内框高光、暗角地影及 Mochi 透明立绘均清晰正确。
  - `desktop-back.png`：点击 `Back` 按钮切换 `ry = 180°`， Guilloché 星盘纹路、中央徽章与 `ARCHIVE · S01` / `PRISM COLLECTIBLE` 阅读方向正确无镜像。
  - `desktop-side.png`（`78°`）与 `desktop-edge90.png`（`90°`）：侧面卡身厚度连续光滑无破面，Mochi 角色 Quad 在 `+Z` 前方 `charPopZ = 0.1766` 处清晰浮出，正背面无 Z-fighting。
  - 点击 `Reset` 恢复正面 `0°`。
- **Web Mobile（`390×844` DPR 2）**：
  - `mobile-front.png`、`mobile-back.png`：竖屏卡牌、地面阴影及右上角操作按钮布局正常、清晰无裁切。
- 控制台错误统计：`APP_ERRORS=0`、`PAGE_ERRORS=0`、`NON_FAVICON_404=0`。

---

## 5. 主要变更文件

- 新增：
  - [mochi.png](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/mochi.png)（含 `.meta` 与父目录 `.meta`）
  - [card-base.effect](file:///F:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-base.effect)（含 `.meta`）
  - [CardData.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardData.ts)（含 `.meta`）
  - [CardGeometry.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardGeometry.ts)（含 `.meta`）
  - [CardPrintBuilder.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts)（含 `.meta`）
  - [CardView.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardView.ts)（含 `.meta`）
  - [CardPrototypeController.ts](file:///F:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrototypeController.ts)（含 `.meta`）
  - [CardPrototype.scene](file:///F:/proj/PRISM-HOLO-Cocos/assets/scenes/CardPrototype.scene)（含 `.meta`）
  - [card-geometry.test.mjs](file:///F:/proj/PRISM-HOLO-Cocos/tests/core/card-geometry.test.mjs)
  - [PRISM-S2.3.1-report.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.3.1-report.md)
- 更新：
  - [ROADMAP.md](file:///F:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md)

---

## 6. 未完成项与后续留白

1. **真实物理设备尚未验证**：桌面与移动端浏览器效果均在 headless Chrome SwiftShader 软件光栅中检查，真实桌面显示器与手机真机视觉尚待用户操作体验验收。
2. **S2.3.2 及后续留白**：全息衍生、动态反光、星尘清漆、鼠标/触摸倾斜、弹簧翻牌、五张飞出与扇形轨道排列及 12 卡池/抽卡/图鉴逻辑按规划留待后续阶段。
3. 原参考工程 `F:\proj\prism-holo-pack` `git diff --exit-code` 为空（严格只读）。本次提交后停止于 S2.3.1，等待用户验收。
