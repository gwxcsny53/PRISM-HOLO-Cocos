# PRISM-S3.1 · 完整卡牌数据与配置体系完成报告

日期：2026-12-08（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，业务源码基线 `5a94862acf3c9dda65fcb928b57d31867312484f`，当前 HEAD `8b8e151011dc42bc9aa3084f8d5a3b94aef77a40`，经 `git diff` 核对 `src/cards-config.js` 与 `assets/characters/` 与基线完全一致）
进入阶段前基线提交：`49d7f861c637c55d0f55bd56af21ef7ddd593f61`

---

## 1. 实现概述与源码依据

本阶段依据 [cards-config.js](file:///f:/proj/prism-holo-pack/src/cards-config.js)、[main.js](file:///f:/proj/prism-holo-pack/src/main.js)（`FOIL_VARIANTS` 98–101、角色绑定 314–323、资源预加载 344–352、卡面 DOM 1102–1134）、[styles.css](file:///f:/proj/prism-holo-pack/src/styles.css)（`card-full-art` 1218–1224 与全息稀有度/异画级联）及 [LICENSE](file:///f:/proj/prism-holo-pack/LICENSE)，将原 S2 的 6 张代表卡扩展为完整的 **12 张图鉴卡池**，建立唯一静态卡池与严格查询校验、完整画窗图层模型、6 张新增角色资源与绑定、自定义角色/整卡完稿替换入口、引用计数 LRU 纹理缓存、全卡池分页预览器及 2 组扩展测试牌组，并完成 S2.4.4 人工听感验收文档收口。

本阶段未引入随机抽卡、槽位概率、三包必金保底、正式 God Pack 随机生成、收藏/NEW 判定、图鉴 UI、持久化存档或玩法切换；原有 3 组固定测试牌组（`mixed`、`foil-variant`、`all-high-rarity`）及 `luckArmed` 规则保持完全不变。

---

## 2. 12 张完整卡池清单与 36 种展示组合

唯一权威卡池 `CARD_POOL` 定义于 [CardData.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardData.ts)，严格保留原版顺序、编号 `001/012`～`012/012` 与稀有度分布（`common` 4 / `rare` 3 / `holo` 2 / `ultra` 2 / `secret` 1），不将 `id` 按显示名称重命名：

| Serial | ID | Name | Tag | Trait | Rarity | Mark / Label | 资源路径 |
|---|---|---|---|---|---|---|---|
| `001/012` | `mochi` | Mochi | `SPARK` | 初生暖焰 · Ember Puff | `common` | `◆` / `COMMON` | `textures/cards/mochi/texture` |
| `002/012` | `voxel` | Voxel | `MATRIX` | 晶格构筑 · Jade Tessera | `common` | `◆` / `COMMON` | `textures/cards/voxel/texture` |
| `003/012` | `sprout` | Sprout | `FLORA` | 晨露新芽 · Canopy Dew | `common` | `◆` / `COMMON` | `textures/cards/sprout/texture` |
| `004/012` | `cloudy` | Nimbus | `ZEPHYR` | 高空流云 · Stratosphere | `common` | `◆` / `COMMON` | `textures/cards/cloudy/texture` |
| `005/012` | `blaze` | Ember | `IGNIS` | 熔核炽羽 · Magma Core | `rare` | `◆◆` / `RARE` | `textures/cards/blaze/texture` |
| `006/012` | `ripple` | Tide | `ABYSS` | 深海潮汐 · Pelagic Pulse | `rare` | `◆◆` / `RARE` | `textures/cards/ripple/texture` |
| `007/012` | `amethyst` | Facet | `CRYSTAL` | 紫晶折射 · Geode Prism | `rare` | `◆◆` / `RARE` | `textures/cards/amethyst/texture` |
| `008/012` | `saturn` | Orbit | `COSMOS` | 星环巡游 · Celestial Ring | `holo` | `◆◆◆` / `HOLO RARE` | `textures/cards/saturn/texture` |
| `009/012` | `nebula` | Vortex | `NEBULA` | 星云坍缩 · Event Horizon | `holo` | `◆◆◆` / `HOLO RARE` | `textures/cards/nebula/texture` |
| `010/012` | `prismix` | Prismix | `ORIGIN` | 原初棱镜 · Genesis Spectrum | `ultra` | `★★★` / `ULTRA RARE` | `textures/mascot/texture`（复用） |
| `011/012` | `helios` | Helios | `SOLAR` | 曜金日冕 · Sovereign Corona | `ultra` | `★★★` / `ULTRA RARE` | `textures/cards/helios/texture` |
| `012/012` | `astral` | Astral | `RELIC` | 秘藏星骸 · Eternal Relic | `secret` | `✦✦✦` / `SECRET RARE` | `textures/cards/astral/texture` |

- **36 种展示组合**：12 张卡 × 3 种 `CardFoilVariant`（`'none'` 无标签、`'reverse'` `逆闪异画`、`'prism'` `棱镜星尘`）= 36 种展示键（`makeDisplayCombinationKey(cardId, variant)` 返回 `${cardId}:${variant}`），仅作为展示/缓存索引，不预先绑定图鉴/收藏存档键。
- **翻牌与光学级联**：复用 [CardHoloData.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardHoloData.ts) 的 15 组 `rarity × variant` 光学级联与 `RARITY_META`（`rank`、`aura`、`shockColor`、`autoFlip`）；仅 `common` + `none` 自动翻牌，其余（含 `common` + `reverse`/`prism`）全部保持手动揭晓。
- **身份区分**：严格区分基础定义 ID（如 `cloudy`）、变体（`none`/`reverse`/`prism`）与运行时实体 `instanceId`（允许同包同卡同变体拥有独立 `instanceId`）。

---

## 3. 画窗图层转换说明

CSS `background` 列表采用**从顶到底**书写（第一层在最上方），而 [CardPrintBuilder.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts) 按 Canvas 画家算法**从底到顶**绘制。本次在 `CardData.ts` 引入类型化 `WindowLayerSpec`（`linear` | `radial` | `starfield` | `tiled-linear`）及 `resolveWindowLayers(card)`（零 `eval`、零通用 CSS 解析器；已有 6 张卡保持无参数漂移）：

1. **Voxel（`002/012`，`id: 'voxel'`）**：
   - 底层 `linear 175deg`：`#1b7a64` 0%、`#0d473b` 62%、`#06211c` 100%。
   - 中层 `tiled-linear`：`28×28`（按参考卡宽 `280px` 比例映射至 `1024px` 画布）`135deg` 离屏无缝周期 tile，硬 stop 为 `0..25%` `rgba(255,255,255,0.08)`、`25%..50%` 透明、`50%..75%` `rgba(255,255,255,0.08)`、`75%..100%` 透明，`ctx.createPattern(..., 'repeat')` 平铺。
   - 顶层 `radial`：`75%×60%` center `(50%, 30%)`，`rgba(150,255,214,0.45)` → `rgba(150,255,214,0.0)` 68%（采用同 RGB 零透明 stop 防止边缘黑边）。
2. **Sprout（`003/012`，`id: 'sprout'`）**：`linear 175deg` → 底部 `radial 100%×60% @ (50%, 100%)` → 顶部 `radial 80%×55% @ (50%, 22%)`。
3. **Nimbus（`004/012`，`id: 'cloudy'`）**：`linear 175deg` → 顶部 `radial 90%×60% @ (50%, 20%)`。
4. **Tide（`006/012`，`id: 'ripple'`）**：`linear 175deg` → 中下 `radial 65%×55% @ (50%, 68%)` → 顶部 `radial 80%×50% @ (50%, 18%)`。
5. **Facet（`007/012`，`id: 'amethyst'`）**：`linear 175deg` → `radial 70%×60% @ (50%, 42%)` → 顶层 `linear 125deg` 透明晶面高光（`0%` `rgba(255,255,255,0.14)` → `32%` 透明 → `54%` `rgba(176,138,255,0.18)` → `78%` 透明）。
6. **Vortex（`009/012`，`id: 'nebula'`）**：`linear 170deg` → `radial 70%×58% @ (50%, 46%)` → 星点 `28×28` 偏移 `(6px, 8px)`，`dotRadius=1.0`, `fadeRadius=1.6`, `rgba(255,230,255,0.78)`。

---

## 4. 新增角色资源、Rig 与许可说明

所有 6 张新增 PNG 均来自原工程 `assets/characters/`（[LICENSE-MIT-SimpleMkt.txt](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/textures/LICENSE-MIT-SimpleMkt.txt) 明确 `assets/characters/` 为 MIT 许可），逐字节复制并核对 SHA256 完全一致；未复制任何 `assets/brand/` 专有资源；`Prismix` 继续复用 `assets/resources/textures/mascot.png`（`textures/mascot/texture`）。

| 文件 | 尺寸 | 字节 | SHA256 | `.meta` UUID / `subMeta` |
|---|---|---|---|---|
| `voxel.png` | `360×360` | `33981` | `786da3bf3e4fa1a8f862967014969edcb4c224d939307facdfad358eb5a881af` | `e93c4740-f2ef-4406-af4e-4b2ffdcbec68` / `6c48a` |
| `sprout.png` | `360×360` | `54961` | `6edcb56a5890ca415e55ddd6a479b715002bee29367b50611c3be635d898d646` | `66942253-256d-4c96-ae84-4a2a29fa9c48` / `6c48a` |
| `cloudy.png` | `360×360` | `13558` | `07217aa79b808bd1977e296ba7b32cb64baff8716b883c866a2ba04db02684e2` | `bc34587c-b5d1-4ad9-9c8e-ede92aaf7c7d` / `6c48a` |
| `ripple.png` | `360×360` | `48729` | `c71190616063bead94faf2de8f04d68a66414934a747159ea68c9f68e981b6dd` | `cdc1c104-7e47-4190-a56c-1b1c5ab36236` / `6c48a` |
| `amethyst.png` | `360×360` | `23739` | `f1f00873d023475a0444fa18b7f94d5a0eb80a3325e9067492b9e3a37226b8b7` | `e38d6e2c-b633-4d4f-b2dc-92b825acacc6` / `6c48a` |
| `nebula.png` | `360×360` | `79378` | `38366ea16d071876392ed4c855a9c0fcf31828b1d38c40f3a9664a04dbe8a1e9` | `8719cf68-8f9d-4104-b2bd-bc23cf787b7c` / `6c48a` |

新增绑定百分比（`rigged: true`，动态眨眼与 Joy 与已有角色一致）：
- `voxel`: `eyeLeft (40.5, 46.5, 8.2)`, `eyeRight (58.5, 45.0, 8.2)`, `mouth (50.0, 54.8, 7.6)`
- `sprout`: `eyeLeft (38.0, 52.0, 8.0)`, `eyeRight (55.0, 52.0, 8.0)`, `mouth (47.0, 60.5, 7.4)`
- `cloudy`: `eyeLeft (37.5, 50.5, 7.8)`, `eyeRight (54.5, 50.5, 7.8)`, `mouth (46.5, 58.5, 7.2)`
- `ripple`: `eyeLeft (39.5, 47.5, 7.4)`, `eyeRight (53.5, 47.5, 7.4)`, `mouth (46.8, 55.2, 6.8)`
- `amethyst`: `eyeLeft (38.5, 47.0, 8.2)`, `eyeRight (56.5, 46.0, 8.2)`, `mouth (48.0, 55.5, 7.4)`
- `nebula`: `eyeLeft (41.5, 46.5, 6.8)`, `eyeRight (53.0, 46.5, 6.8)`, `mouth (47.5, 53.8, 6.2)`

---

## 5. 卡牌素材替换指南（角色图 & Full-Art）

### A. 仅替换角色图
1. 将透明背景 PNG 放入 `assets/resources/textures/cards/<id>.png`（或在 Creator 中导入并确保 Texture 类型为 `texture`）。
2. 在 `CardDefinition.character` 中配置：
   - `image`: `'assets/characters/<id>.png'`（原始路径元数据）
   - `resourcePath`: `'textures/cards/<id>/texture'`（Cocos `resources.load` 路径）
3. 表情绑定选择：
   - 若角色已自带五官：设置 `rigged: false`，可省略 `eyeLeft`/`eyeRight`/`mouth`。`CardView` 会自动关闭动态眼睛/嘴巴/Joy 着色并保留角色主体浮出与投影。
   - 若使用程序化眨眼与 Joy：设置 `rigged: true`，并填写百分比坐标（`0～100`）：`eyeLeft: { x, y, size }`、`eyeRight: { x, y, size }`、`mouth: { x, y, width }`。`validateCardDefinition()` 会在 `rigged: true` 缺少上述字段时明确报错。

### B. 整卡完稿直出（Full-Art Cover）
1. 将整卡完稿图导入 `assets/resources/textures/...`，在 Creator 中确认为 `texture` 类型。
2. 在 `CardDefinition` 上同时明确配置（避免单字段承担两种不兼容路径语义）：
   - `fullArtImage`: `'assets/your-card.png'`（原始相对路径语义）
   - `fullArtResourcePath`: `'textures/your-card/texture'`（Cocos `resources.load` 路径；若省略，`resolveFullArtResourcePath()` 将按 `assets/<rel>.png -> textures/<rel>/texture` 派生）
3. 运行时行为：
   - `CardPrintBuilder` 按 `object-fit: cover` 中心裁切铺满 `1024×1434` 圆角正面；
   - 不绘制默认画窗与铭牌（`plaqueTex` 在铭牌区保持 `alpha=0`），保留右上角异画印章（`v_uv.y < 0.25`）、稀有度全息/Glare/Clearcoat 级联（Holo mask 保持原版稀有度规则）、卡背、侧面、倾斜与翻牌；
   - `CardView` 自动隐藏 `CardCharacter` 节点并将 `fxParams.x`（画窗地影）置 `0`；恢复常规卡牌时自动恢复角色浮出与地影。

---

## 6. 纹理缓存策略、引用安全与实测基线

### 架构与安全契约
- 新增纯 TS 模块 [CardTextureCache.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardTextureCache.ts)，在 [CardPrintBuilder.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts) 中以 `PrintTextureLease` 为单位管理 7 类桶（`frontBase`、`frontPlaque`、`frontFallback`、`sideEdge`、`charBody`、`charJoy`、`charComposite`），默认软上限 `48` 项/桶：
  - `CardView` 构造时登记租约；`setCard()` / `setFoilVariant()` **先获取并绑定新租约，再释放旧租约**；`destroy()` 幂等释放所有租约。
  - 淘汰策略：**仅淘汰 `refCount === 0` 的 LRU 项**；当所有条目均被活跃持有时允许受控临时超额，绝不销毁仍在屏幕显示或使用的纹理。
  - 缓存键纳入 `card.id`、`variant`、`isFullArt`、通过 `WeakMap<Texture2D, number>` 分配的运行时源纹理单调 ID 及配置/Rig 签名哈希（`fnv1aHex`），避免运行期替换资源或切换 `rigged`/`fullArt` 后命中陈旧纹理。
  - 维持 `acquireSharedScope()` / `releaseSharedScope()` 引用计数契约，最后一个作用域退出时销毁所有共享基础纹理、缺失占位图与缓存纹理。
  - 异步加载增加路径去重队列与 `loadToken` 过期校验；加载失败时绑定受控几何占位图 `getSharedMissingPlaceholderTexture()` 并记录明确错误，严禁静默回退 Mochi。

### 实测性能与资源基线（无头 Chrome 软件光栅 WebGL，非真机 GPU 显存）
1. **`CardPrototype` Desktop（`1280×720` → `1280×960`）**：
   - 启动耗时：`6934.5 ms`，初始 JS Heap：`31.77 MB`，DrawCalls：`37`（调试态 `64`），`fps = 57`（`p50 = 16.7 ms`、`p95 = 16.8 ms`、`max = 87.1 ms`、`cpuUpdateMs = 0~0.1 ms`）。
   - 冷缓存切卡平均耗时（含 CDP 轮询等待）：`85.78 ms`；热缓存命中切换：`45.88 ms`（缓存命中时原生 `lastTextureLoadMs = 0 ms`）。
   - 遍历全部 36 展示组合后（默认软上限 48，单卡持续复用）：`uniqueTextures = 84`（`frontBase=12`, `frontPlaque=36`, `sideEdge=12`, `charBody=12`, `charJoy=12`），理论未压缩估算总字节 `307,150,848 B`（约 `292.92 MiB`），活跃引用条目 `activeRefEntries = 5`、`hitCount = 159`、`missCount = 84`、`evictionCount = 0`。
   - 强制淘汰验证（`softLimit = 3` + 5 卡同屏）：5 卡同时显示时 `activeRefEntries = 25`，A 卡纹理保持有效；释放 4 张压测卡后 `evictionCount = 101`、`uniqueTextures` 降至 `15`，A 卡仍有效渲染。
2. **`PackOpening` Desktop（`1280×720`，10 轮连续拆封 Soak 覆盖全部 5 套牌组）**：
   - 启动耗时：`7480.4 ms`，初始 JS Heap：`42.30 MB`，10 轮后 JS Heap：`100.49 MB`。
   - 10 轮内稳态：`60 fps`、`p50 = 16.7 ms`、`p95 = 16.8 ms`、`max = 16.8~32.5 ms`、`DrawCalls = 34~38`（待机收尾 `18`）、`cpuUpdateMs = 0.2 ms`（`burstCpuMs = 1.4 ms`）。
   - 缓存统计：`uniqueTextures = 67`（约 `197.69 MiB`）、`activeRefEntries = 21`、`totalRefCount = 25`、`hitCount = 808`、`missCount = 67`、`evictionCount = 0`。
   - 音频遥测：`contextCreateCount = 1`、`activeVoiceCount = 4`（尾音）、`droppedVoiceCount = 0`、`totalCalls = 225`。

> 注：以上为无头 Chrome 软件光栅 WebGL 实测基线，理论 RGBA8 估算字节不等同于移动真机实际 GPU 显存占用；物理移动设备真机测试与 GPU 显存优化按 `ROADMAP` 归属 S5。

---

## 7. 接口与 S3.2 接入契约

- [CardCatalog.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardCatalog.ts)：提供 `CARD_POOL`、`getAllCards()`、`findCardById(id)`、`requireCardById(id)`、`findCardBySerial(serial)`、`getCardsByRarity(rarity)`、`normalizeFoilVariant(raw)`、`makeDisplayCombinationKey(cardId, variant)`、`getAllDisplayCombinations()`、`createCardInstanceId(prefix, index, cardId, variant)`、`validateCardCatalog()`、`assertValidCardCatalog()`。
- [CardData.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardData.ts)：保留 `getCardById(id)`（现严格抛错，不静默回退 Mochi）及 `getCardByIdOrDemoFallback(id)`、`resolveWindowLayers(card)`、`isFullArtCard(card)`、`resolveFullArtResourcePath(card)`、`isCharacterRigActive(card)`、`REPRESENTATIVE_CARDS`。
- [CardSpreadController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardSpreadController.ts)：支持 5 套固定测试牌组（`mixed`、`foil-variant`、`all-high-rarity`、`catalog-a`、`catalog-b`），S3.2 可通过构建 `PackOpeningData` 直接驱动正式随机生成牌组接入 `CardSpreadController` 与 `CardSpreadView`。

---

## 8. 构建与测试证据

1. **全量核心单元测试（Node v26.13.0，`TOTAL=25 FAILED=0`）**：
   - 运行命令：`tests\core\*.test.mjs` 全量 25 套测试全部通过（含新增 [card-catalog.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/card-catalog.test.mjs)、[card-window-layers.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/card-window-layers.test.mjs)、[card-texture-cache.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/card-texture-cache.test.mjs)，与原有 22 套回归全过）。
   - `assets/scripts/core/` 下 `cc` / `DOM` / `window` 依赖扫描返回 `0` 命中。
2. **Cocos Creator 3.8.8 CLI 双场景双平台构建（不修改 `builder.json`）**：
   - `CardPrototype.scene` (`cb5d2d95-8d61-4467-886a-ecacb856a19f`) → `web-desktop`（`CARD_DESKTOP_EXIT=36`，[build-card-desktop-s31.out.log](file:///f:/proj/PRISM-HOLO-Cocos/local/build-logs/build-card-desktop-s31.out.log)）& `web-mobile`（`CARD_MOBILE_EXIT=36`，[build-card-mobile-s31.out.log](file:///f:/proj/PRISM-HOLO-Cocos/local/build-logs/build-card-mobile-s31.out.log)）。
   - `PackOpening.scene` (`46ed6463-80a7-4cec-848f-66dad6c5d0a8`) → `web-desktop`（`OPENING_DESKTOP_EXIT=36`，[build-opening-desktop-s31.out.log](file:///f:/proj/PRISM-HOLO-Cocos/local/build-logs/build-opening-desktop-s31.out.log)）& `web-mobile`（`OPENING_MOBILE_EXIT=36`，[build-opening-mobile-s31.out.log](file:///f:/proj/PRISM-HOLO-Cocos/local/build-logs/build-opening-mobile-s31.out.log)）。
3. **真实 HTTP + Headless Chrome 浏览器验证（[verify-s31.mjs](file:///f:/proj/PRISM-HOLO-Cocos/local/verify-s31.mjs)，`VERIFY_S31_OK`）**：
   - 覆盖桌面 `1280×720`、`1280×960` 与移动 `390×844` DPR2、`320×568` DPR2；遥测与截图保存于 `local/reference/s3.1/`（已人工逐张审阅 12 卡正面、Voxel 晶格/异画、Facet 高光/侧背、Vortex 星点、Unrigged、Full-Art、Missing Placeholder、Catalog A/B 桌面与移动端截图）。
   - 控制台/异常/网络统计：`consoleErrors = 0`（主动触发缺失资源测试产生的 1 条预期 `Failed to load texture .../__missing_test__/texture` 日志除外）、`pageExceptions = 0`、`businessHttpFailures = 0`；Mobile 模板页面存在 1 条非业务 `/favicon.ico` 404（Creator `web-mobile` 默认模板未携带 favicon）。

---

## 9. `CAT-A01～A20` 验收矩阵

| 编号 | 验收项 | 状态 | 真实证据 |
|---|---|---|---|
| `CAT-A01` | 原始 12 张配置快照及许可依据完整 | **PASS** | `local/reference/s3.1/original-catalog-snapshot.json`（含 SHA256 与 HEAD）及 `LICENSE-MIT-SimpleMkt.txt` |
| `CAT-A02` | `CARD_POOL` 完整、顺序、ID/serial、稀有度分布正确 | **PASS** | 12 张 `001/012`～`012/012`，4/3/2/2/1，`card-catalog.test.mjs` 通过 |
| `CAT-A03` | 元数据与原版一致，现有 6 张无回归 | **PASS** | 逐字段比对原始快照 0 差异；现有 6 张截图与 22 套单测全过 |
| `CAT-A04` | 严格查询、索引、输入校验及稳定身份 | **PASS** | `CardCatalog.ts`、`getCardById` 严格报错（无静默 Mochi 回退）、唯一 `instanceId` |
| `CAT-A05` | 六张新增角色资源合法导入与绑定正确 | **PASS** | 6 PNG SHA256 100% 一致，Creator `.meta` `imported=true`（`type=texture`, `6c48a`） |
| `CAT-A06` | Voxel 晶格、Facet 透明高光、Vortex 星点正确 | **PASS** | `card-window-layers.test.mjs` 与实机截图 `card-002-voxel.png`、`card-007-amethyst.png`、`card-009-nebula.png` 目视确认 |
| `CAT-A07` | 其他画窗及卡框、铭牌、边缘色正确 | **PASS** | `card-003-sprout.png`、`card-004-cloudy.png`、`card-006-ripple.png` 及全 12 卡实测通过 |
| `CAT-A08` | 12×3 展示组合及原 15 套全息级联正确 | **PASS** | 36 组合逐一切换渲染校验与 15 级联单测通过 |
| `CAT-A09` | 角色正常表情及 `rigged=false` 配置正确 | **PASS** | `ripple` Joy+眨眼实测通过；`custom-unrigged.png` 确认 `rigged=false` 无表情残留且保留本体 |
| `CAT-A10` | `fullArtImage` 替换与默认模式往返正确 | **PASS** | `custom-fullart-prism.png` 确认 Cover 覆盖、去画窗/铭牌/角色/地影、保留印章与 Prism 全息；往返恢复正常 |
| `CAT-A11` | 缓存引用安全、淘汰及释放正确 | **PASS** | `card-texture-cache.test.mjs` 与 `softLimit=3` + 5 卡同屏实机强制淘汰测试通过 |
| `CAT-A12` | 加载去重、过期 token、资源失败处理正确 | **PASS** | 请求去重、`loadToken` 校验与 `custom-missing-placeholder.png` 受控占位确认 |
| `CAT-A13` | 完整卡牌预览器与移动端布局正确 | **PASS** | `CardPrototype` 2 页×6 卡分页选择器与 `390×844`、`320×568` 截图无遮挡溢出 |
| `CAT-A14` | 新固定牌组全流程及原固定牌组回归通过 | **PASS** | `catalog-a`/`catalog-b` 全流程与 `mixed`/`foil-variant`/`all-high-rarity` 回归通过 |
| `CAT-A15` | Luck、粒子、揭晓与音效无回归 | **PASS** | `luckCheck` 武装/卸除恢复、Common 异画不自动翻牌、10 轮 `droppedVoiceCount=0` |
| `CAT-A16` | 全量核心单测通过 | **PASS** | Node v26.13.0 下 `TOTAL=25 FAILED=0`，core 零平台依赖 |
| `CAT-A17` | 两场景双平台构建及真实浏览器验证通过 | **PASS** | 4 次 Creator CLI 构建均 `EXIT=36`，`VERIFY_S31_OK`，零业务 404/异常 |
| `CAT-A18` | 36 组合遍历、10 轮循环及性能资源统计完整 | **PASS** | `verify-s31-telemetry.json` 完整记录冷/热切换、Soak、Heap、Cache 与帧时间 |
| `CAT-A19` | 原参考工程只读、禁改范围、许可与 Git 检查通过 | **PASS** | `prism-holo-pack` `git status` 未变更；仅 MIT 角色资源入库；无越界修改 |
| `CAT-A20` | 用户人工视觉及交互验收 | **WAITING_USER** | 待用户在本地启动预览逐项确认 12 卡视觉、扩展牌组与移动端交互 |

---

## 10. 原版差异、未完成事项与风险记录

- **结构化适配**：Cocos 端在保留原版 `windowBg` 字符串的同时，增加 `WindowLayerSpec`（从底到顶顺序）与 `fullArtResourcePath`（避免单个字段混用原始相对路径与 Cocos `resources` 路径语义）。
- **延续至后续阶段的技术债 / 风险**：
  - `AudioEventRouter` 过期 `generation` 保护留待 S3.6 真实玩法集成；
  - Web Audio `Context` 运行门禁、声部上限前分配、极端视口 Ribbon 容量、双相机严格像素偏移、以及真机物理移动设备性能/显存实测继续保留至 S5。

---

## 11. 主要变更文件

- **新增资源与 `.meta`**：
  - [voxel.png](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/voxel.png)、[sprout.png](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/sprout.png)、[cloudy.png](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/cloudy.png)、[ripple.png](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/ripple.png)、[amethyst.png](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/amethyst.png)、[nebula.png](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/textures/cards/nebula.png)（含各自 `.png.meta`）
- **新增代码与 `.meta`**：
  - [CardCatalog.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardCatalog.ts)（含 `.meta`）
  - [CardTextureCache.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardTextureCache.ts)（含 `.meta`）
- **修改代码**：
  - [CardData.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardData.ts)
  - [CardSpreadController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardSpreadController.ts)
  - [CardPrintBuilder.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts)
  - [CardView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardView.ts)
  - [CardPrototypeController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrototypeController.ts)
  - [CardSpreadView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/CardSpreadView.ts)
  - [PackOpeningController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PackOpeningController.ts)
- **新增单测与文档更新**：
  - [card-catalog.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/card-catalog.test.mjs)
  - [card-window-layers.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/card-window-layers.test.mjs)
  - [card-texture-cache.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/card-texture-cache.test.mjs)
  - [PRISM-S2.4.4-report.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.4.4-report.md)、[ROADMAP.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md)、[PRISM-S3.1-report.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S3.1-report.md)
