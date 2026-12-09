# PRISM 开包表现组件定制与配置指南（S4.2）

> 适用组件：`PrismPackOpeningComponent`（[PrismPackOpening.prefab](file:///f:/proj/PRISM-HOLO-Cocos/assets/prefabs/PrismPackOpening.prefab)）  
> 核心配置模块：[OpeningPresentationConfig.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/opening/OpeningPresentationConfig.ts)  
> 示例主题参考：[VerdantRelicTheme.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/demo/VerdantRelicTheme.ts)（MIT / 纯程序化 Canvas 资产，可直接运行于 `OpeningHostDemo.scene`）

---

## 1. 设计原则与预设概览

1. **零参数即 S4.1 基线**：不传 `presentation`（或传入 `PRISM_DEFAULT_PRESENTATION`）时，表现、光学、特效、交互、音效与 HUD 与 S4.1 保持零漂移。
2. **宿主所有权隔离**：宿主通过 `OpeningAssetProvider` 注入的卡包贴图、吉祥物、卡背、牌框叠层、舞台背景、外部音效适配器均由宿主管理销毁生命周期，组件绝不 `destroy()` 或篡改宿主拥有的资产。
3. **严格初始化校验**：所有 `presentation` 字段均通过 `validateAndResolvePresentationConfig` 进行严格白名单校验与深度隔离克隆；出现未知键（含 `__proto__` / `constructor`）、越界数值、非法颜色或危险路径（`..`、`javascript:`）时，以 `OpeningErrorCode = 'INVALID_CONFIG'` 快速失败并干净回滚，绝不静默丢弃或污染后续实例。

### 内置预设

- **`PRISM_DEFAULT_PRESENTATION`**：完整 S4.1 默认表现配置。
- **`MINIMAL_OPENING_PRESENTATION`**：极简轻量模式（关闭全息折射/高光/清漆、关闭丝带/纸屑/火花/冲击波/震屏/闪屏/光环/横幅、关闭内置音效），适用于低端设备降级或调试纯卡面。

---

## 2. 完整配置项参考表（`OpeningPresentationConfig`）

### 2.1 优先级规则

`initialize(options)` 解析顺序为：  
**`options` 顶层遗留开关（`audioEnabled`、`initialMuted`、`masterVolume`、`reducedMotion`、`showDefaultHud`、`brandCopyMode`） > `options.presentation.*` > S4.1 默认值**。

### 2.2 全字段清单

#### `pack`（卡包印刷、主题、箔面与吉祥物）

| 字段路径 | 类型 | 默认值 | 约束 / 取值范围 | 运行时可变性 | 底层消费者 |
| --- | --- | --- | --- | --- | --- |
| `pack.brand` | `Partial<PackBrandConfig>` | 中性宿主文案（`HOST_PACK_BRAND`） | 8 个字符串字段（单字段最长 160 字符；空串 `""` 可省略对应印刷行） | `initialize` 固定（`play` 时同步） | `PackView` / `PackPrintBuilder` |
| `pack.themes` | `readonly PackTheme[]` | S4.1 6 主题（保留 `CBL-01..RSE-06`） | 非空数组；自定义项按顺序追加/覆盖同 code 主题；`color`/`highlight`/`shadow` 须合法 `#rrggbb` | `initialize` 固定 | `PackOpeningRequest` / `PackView` / `PrismPackOpeningComponent` |
| `pack.defaultThemeId` | `string` | `'VLT-03'` | 必须可解析为 `pack.themes` 内已有主题（或兼容 `'prism-blue'`/`'solar-gold'`） | `initialize` 固定 | `PackOpeningRequest.resolvePackTheme` |
| `pack.godPackTheme` | `Partial<PackTheme>` | `GOD_PACK_THEME` | `{ name, code, color, highlight, shadow }`，颜色须 `#rrggbb` | `initialize` 固定 | `PackPrintBuilder` / `PrismPackOpeningComponent` |
| `pack.mode` | `'procedural' \| 'artwork'` | `'procedural'` | `'artwork'` 需要至少配置对应贴图（缺失回退程序化底纹） | `initialize` 固定 | `PackPrintBuilder` / `pouch-foil.effect` |
| `pack.logoResourcePath` | `string \| null` | `null` | 非空资源路径（`<=512`，禁 `..`）或 `null` | `initialize` 预加载 | `PackPrintBuilder` |
| `pack.frontArtworkPath` | `string \| null` | `null` | 同上 | `initialize` 预加载 | `PackPrintBuilder` |
| `pack.backArtworkPath` | `string \| null` | `null` | 同上 | `initialize` 预加载 | `PackPrintBuilder` |
| `pack.topSealArtworkPath` | `string \| null` | `null` | 同上 | `initialize` 预加载 | `PackPrintBuilder` |
| `pack.bottomSealArtworkPath` | `string \| null` | `null` | 同上 | `initialize` 预加载 | `PackPrintBuilder` |
| `pack.artworkFit` | `'cover' \| 'stretch'` | `'cover'` | 枚举值 | `initialize` 固定 | `PackPrintBuilder` |
| `pack.foilIntensity` | `number` | `1.0` | 有限数值 `[0, 2]` | `initialize` 固定 | `PackView` / `TearStripView` / `pouch-foil.effect` (`shadeParams.z`) |
| `pack.mascot.mode` | `'default' \| 'custom' \| 'hidden'` | `'default'` | 枚举值；`'custom'` 须指定 `imagePath` | `initialize` 固定 | `PackView` |
| `pack.mascot.imagePath` | `string \| null` | `null` | 默认/常态吉祥物纹理路径（默认用内置 `mascot.png`） | `initialize` 预加载 | `PackView` / `pouch-mascot.effect` |
| `pack.mascot.ouchImagePath` | `string \| null` | `null` | 撕封/痛表情可替换静态纹理路径 | `initialize` 预加载 | `PackView` |
| `pack.mascot.rigged` | `boolean` | `true` | 为 `false` 时屏蔽着色器眨眼/斜视/痛嘴合成 | `initialize` 固定 | `PackView` / `pouch-mascot.effect` (`exprParams.w`) |
| `pack.mascot.rig` | `MascotRigOverride` | `MASCOT_RIG_CONFIG` | `{ eyeLeft, eyeRight, mouth, sweat }`，归一化坐标 `[0, 100]` | `initialize` 固定 | `PackView` / `pouch-mascot.effect` |
| `pack.mascot.scale` | `number` | `1.0` | 有限数值 `[0.25, 2.5]` | `initialize` 固定 | `PackView` |
| `pack.mascot.offsetX` | `number` | `0.0` | 有限数值 `[-0.5, 0.5]`（相对卡包宽度比率） | `initialize` 固定 | `PackView` |
| `pack.mascot.offsetY` | `number` | `0.0` | 有限数值 `[-0.5, 0.5]`（相对卡包高度比率） | `initialize` 固定 | `PackView` |

#### `card`（卡背、徽章、边框与叠层）

| 字段路径 | 类型 | 默认值 | 约束 / 取值范围 | 运行时可变性 | 底层消费者 |
| --- | --- | --- | --- | --- | --- |
| `card.back.mode` | `'procedural' \| 'artwork'` | `'procedural'` | 枚举值 | `initialize` 固定 | `CardPrintBuilder` / `CardView` |
| `card.back.artworkPath` | `string \| null` | `null` | 自定义卡背贴图路径（禁 `..`） | `initialize` 预加载 | `CardPrintBuilder` / `CardView` |
| `card.back.crestPath` | `string \| null` | `null` | 自定义中心徽章贴图路径 | `initialize` 预加载 | `CardView` / `CardSpreadView` |
| `card.back.showCrest` | `boolean` | `true` | 是否绘制/显示卡背中心徽章及呼吸晕 | `initialize` 固定 | `card-back.effect` (`crestParams.w`) |
| `card.back.showRarityRim` | `boolean` | `true` | 是否显示卡背稀有度光晕/镶边 | `initialize` 固定 | `CardView` |
| `card.frame.colorOverride` | `string \| null` | `null` | `#rrggbb` / `rgba(...)` 或 `null` | `initialize` 固定（参与 `CardPrintBuilder` 缓存键） | `CardPrintBuilder` |
| `card.frame.plaqueColorOverride` | `string \| null` | `null` | 同上 | 同上 | `CardPrintBuilder` |
| `card.frame.edgeColorOverride` | `string \| null` | `null` | 同上 | 同上 | `CardPrintBuilder` |
| `card.frame.overlayPath` | `string \| null` | `null` | 牌框叠层纹理路径（仅影响牌框与底版） | `initialize` 预加载 | `CardPrintBuilder` |
| `card.frame.applyOverlayToFullArt` | `boolean` | `false` | 全画（Full-Art）卡牌是否叠加 `overlayPath` | `initialize` 固定 | `CardPrintBuilder` |

#### `holo`（单卡级联全息光学，支持全局 / 按稀有度 / 按 `rarity:variant` 覆盖）

> 级联优先级：`CardHoloData` 基础 15 档 < `holo` 顶层 < `holo.byRarity[rarity]` < `holo.byRarityVariant["rarity:variant"]`。

| 字段路径 | 类型 | 默认值 | 约束 / 取值范围 | 运行时可变性 | 底层消费者 |
| --- | --- | --- | --- | --- | --- |
| `holo.enabled` | `boolean` | `true` | 是否启用全息折射/高光（`false` 时关闭） | `initialize` 固定 | `CardHoloData` / `card-holo.effect` |
| `holo.intensity` | `number` | `1.0` | 有限数值 `[0, 3]` | `initialize` 固定 | `CardHoloData` / `card-holo.effect` |
| `holo.glareIntensity` | `number` | `1.0` | 有限数值 `[0, 3]`（独立于全息强度控制） | `initialize` 固定 | `CardHoloData` / `card-holo.effect` |
| `holo.clearcoatIntensity` | `number` | `1.0` | 有限数值 `[0, 3]`（`fxParams.y` 控制） | `initialize` 固定 | `CardView` / `card-holo.effect` |
| `holo.palette` | `readonly [string,string,string,string,string]` | `HOLO_RAINBOW_STOPS` 5 色 | 严格 5 个 `#rrggbb` 颜色 | `initialize` 固定 | `CardView` / `card-holo.effect` (`rainbowStop0..4`) |
| `holo.rainbowScale` | `number \| null` | `null` | 有限数值 `[0.2, 5]` 或 `null` | `initialize` 固定 | `CardHoloData` |
| `holo.glitterEnabled` | `boolean \| null` | `null` | `boolean` 或 `null` | `initialize` 固定 | `CardHoloData` |
| `holo.glitterTileScale` | `number` | `1.0` | 有限数值 `[0.2, 4]` | `initialize` 固定 | `CardHoloData` |
| `holo.beamMode` | `'inherit' \| 'none' \| 'ultra' \| 'secret'` | `'inherit'` | 枚举值 | `initialize` 固定 | `CardHoloData` |
| `holo.mask` | `'inherit' \| 'window' \| 'full'` | `'inherit'` | `'window'` 仅画窗全息 / `'full'` 全卡面 | `initialize` 固定 | `CardHoloData` |
| `holo.goldRim` | `boolean \| null` | `null` | 是否覆写金色描边开关 | `initialize` 固定 | `CardHoloData` / `card-holo.effect` |
| `holo.byRarity` | `Partial<Record<CardRarity, CardHoloOverride>>` | `{}` | 键仅限 `common \| rare \| holo \| ultra \| secret` | `initialize` 固定 | `CardHoloData.resolveCustomizedCardHolo` |
| `holo.byRarityVariant` | `Partial<Record<RarityVariantKey, CardHoloOverride>>` | `{}` | 键格式 `"rarity:variant"`，如 `"ultra:prism"` | `initialize` 固定 | `CardHoloData.resolveCustomizedCardHolo` |

#### `effects`（流光、粒子、震屏、闪屏、验包光晕与出货横幅开关）

| 字段路径 | 类型 | 默认值 | 约束 / 取值范围 | 运行时可变性 | 底层消费者 |
| --- | --- | --- | --- | --- | --- |
| `effects.ribbon.enabled` / `palette` | `boolean` / `string[]` | `true` / `RAINBOW_PALETTE` | 1~16 个 `#rrggbb` 色值 | `initialize` 固定 | `RibbonJetController` |
| `effects.confetti.enabled` / `normalPalette` / `godPalette` / `countScale` | `boolean` / `string[]` / `number` | `true` / S4.1 配色 / `1.0` | 色板 1~16 色；`countScale` `[0, 1]`（`0` 发射 `0` 颗） | `initialize` 固定 | `OpeningParticleController` |
| `effects.sparks.enabled` / `palette` / `countScale` | `boolean` / `string[] \| null` / `number` | `true` / `null` / `1.0` | `null` 或 1~16 个 `#rrggbb`；`countScale` `[0, 1]` | `initialize` 固定 | `OpeningParticleController` |
| `effects.shockwave.enabled` / `colorOverride` / `intensity` | `boolean` / `string \| null` / `number` | `true` / `null` / `1.0` | `intensity` `[0, 2]` | `initialize` 固定 | `OpeningParticleController` |
| `effects.stageShake.enabled` / `amplitudeScale` | `boolean` / `number` | `true` / `1.0` | `amplitudeScale` `[0, 2]` | `initialize` 固定 | `StageImpactController` |
| `effects.stageFlash.enabled` / `intensity` / `ultraColor` / `secretColor` | `boolean` / `number` / `string \| null` | `true` / `1.0` / `null` | `intensity` `[0, 2]`；颜色 `#rrggbb` | `initialize` 固定 | `StageImpactController` / `StageFeedbackView` (`flareColor`) |
| `effects.packAura.enabled` / `peekColors` / `godColor` | `boolean` / `Record<CardRarity, string>` / `string \| null` | `true` / 5 稀有度默认色 | 关闭后隐藏光晕，但仍保留摇包脉冲与文案提示 | `initialize` 固定 | `PackFeedbackController` / `StageFeedbackView` |
| `effects.rarityBanner.enabled` | `boolean` | `true` | 关闭后隐藏高罕与 God Pack 出货横幅 | `initialize` 固定 | `PullBannerController` |
| `effects.cardAura.enabled` / `intensity` | `boolean` / `number` | `true` / `1.0` | `intensity` `[0, 2]` | `initialize` 固定 | `CardSpreadView` / `CardView` |

#### `audio`、`motion`、`interaction`、`hud`

| 字段路径 | 类型 | 默认值 | 约束 / 取值范围 | 运行时可变性 | 底层消费者 |
| --- | --- | --- | --- | --- | --- |
| `audio.enabled` | `boolean` | `true` | 遗留 `options.audioEnabled` 优先 | `initialize` 固定 | `AudioEventRouter` |
| `audio.initialMuted` | `boolean` | `false` | 遗留 `options.initialMuted` 优先 | 运行期可调 `setMuted(m)` | `AudioEventRouter` / `ProceduralAudioInterface` |
| `audio.masterVolume` | `number` | `0.78` | `[0, 1]`，遗留 `options.masterVolume` 优先 | 运行期可调 `setMasterVolume(v)` | `ProceduralAudioInterface` |
| `audio.events` | `Partial<Record<SfxEventName, boolean>>` | 全 `true` | 14 个标准 `SfxEventName`（如 `cardTease`, `cardFlip`, `shake`, `setRip`） | `initialize` 固定 | `AudioEventRouter` |
| `motion.timeScale` | `number` | `1.0` | 有限正数 `[0.25, 3]` | 运行期可调 `setTimeScale(v)` | `PrismPackOpeningComponent` |
| `motion.reducedMotion` | `boolean` | `false`（跟随系统） | 遗留 `options.reducedMotion` 优先 | 运行期可调 `setReducedMotion(b)` | 全部运动/粒子/音频子系统 |
| `interaction.tearMode` | `'drag' \| 'tap-to-open'` | `'drag'` | `'tap-to-open'` 禁用拖动撕开，点击（位移`<18px`）即自动拆封 | `initialize` 固定 | `TearInteractionController` |
| `interaction.autoReveal` | `'common-none' \| 'none' \| 'all'` | `'common-none'` | 落袋扇形就绪后自动翻面规则 | `initialize` 固定 | `CardSpreadController` / `CardMotionController` |
| `interaction.allowRevealAll` | `boolean` | `true` | 控制“一键翻开”按钮及对应行为 | `initialize` 固定 | `PrismPackOpeningComponent` |
| `interaction.allowSwipeReveal` | `boolean` | `true` | 是否允许横向扫过未翻开卡牌直接翻面 | `initialize` 固定 | `CardSpreadInteractionController` |
| `interaction.allowZoom` | `boolean` | `true` | 是否允许点击已翻开卡牌居中放大检视 | `initialize` 固定 | `CardSpreadController` / `CardSpreadInteractionController` |
| `interaction.allowShake` | `boolean` | `true` | 关闭后禁止摇包按钮与鼠标甩动验包 | `initialize` 固定 | `PrismPackOpeningComponent` |
| `interaction.allowPointerShake` | `boolean` | `true` | 关闭后仅响应摇包按钮或 `shake()`，不响应指针甩动 | `initialize` 固定 | `PrismPackOpeningComponent` |
| `interaction.allowAwakeningEffect` | `boolean` | `true` | 是否播放密封包觉醒闪光/震屏 | `initialize` 固定 | `PrismPackOpeningComponent` |
| `hud.showDefaultHud` | `boolean` | `true` | 遗留 `options.showDefaultHud` 优先 | 运行期可调 `setShowDefaultHud(b)` | `PrismPackOpeningComponent` |
| `hud.buttons` | `{ shake, revealAll, nextPack, close, mute, hint, themeBadge }` | 全 `true` | 隐藏的按钮 `node.active = false`，同步移除点击命中拦截 | `initialize` 固定 | `PrismPackOpeningComponent` |
| `hud.copy` | `HudCopyConfig` | S4.1 中文默认文案 | 标题、提示、按钮文案及 5 档 `peekRarityLabels` | `initialize` 固定 | `PrismPackOpeningComponent` / `PackFeedbackController` |
| `hud.colors` | `HudColorsConfig` | S4.1 默认色调 | `textPrimary`, `textSecondary`, `buttonFill`, `buttonBorder`, `buttonText` | `initialize` 固定 | `PrismPackOpeningComponent` |
| `hud.fontSizeScale` / `buttonRadius` | `number` / `number` | `1.0` / `8` | `fontSizeScale` `[0.75, 1.5]`；`buttonRadius` `[0, 24]` | `initialize` 固定 | `PrismPackOpeningComponent` |
| `hud.banner` | `HudBannerConfig` | S4.1 横幅文案/配色 | 模板仅安全替换 `{name}` 与 `{variant}`（免疫 `$&`/`$1` 注入）；含 `backgroundColor`, `textColor`, `kickerColor` | `initialize` 固定 | `PullBannerController` / `PullBannerView` |
| `hud.stage` | `HudStageBackdropConfig` | S4.1 祖母绿暗背景 | `{ backgroundTopColor, backgroundBottomColor, backgroundImagePath, backgroundFit }` | `initialize` 固定 | `PrismPackOpeningComponent` |

---

## 3. 美术资产制作、UV 规范与对齐指南

1. **卡包正面/背面整图（`pack.mode = 'artwork'`）**：
   - **渲染纹理尺寸**：内部 Canvas 合成底板为 `1024 × 1484`（比例接近 1 : 1.449），垂直方向顶部约 `7.5%` 与底部约 `7.5%` 为压边封口区（`topSealArtworkPath` / `bottomSealArtworkPath`）。
   - **裁剪模式**：`artworkFit: 'cover'` 按居中等比铺满并裁剪超界部分；`'stretch'` 直接拉伸填充。建议主视觉角色或徽章留居中安全区（Y 在 `18%~82%`），避免被上下封条压边或撕裂波浪截断。
2. **自定义卡包吉祥物（`pack.mascot`）**：
   - `mode: 'custom'` 时可传 `imagePath` 与受击图 `ouchImagePath`（如闭眼流汗/惊愕态）。
   - 若开启 `rigged: true`，请保证贴图在归一化坐标 `[0..100, 0..100]` 下眼嘴中心与 `rig`（`eyeLeft`, `eyeRight`, `mouth`, `sweat`）吻合；若贴图已自带完稿五官，应设 `rigged: false`，着色器将自动跳过动态瞳孔/痛嘴覆写。
3. **卡背与牌框叠层（`card.back` / `card.frame`）**：
   - 卡背程序化画布 `1024 × 1434`，与正面 `5:7` 圆角裁切对齐；`card.back.crestPath` 若覆盖默认菱形星芒徽章，建议提供中心透明背景 PNG（如 `160 × 160`）；不需中心徽章时设 `showCrest: false`。
   - `card.frame.overlayPath` 适合放置透明中空的角花、边框铆钉或品牌纹章；默认 `applyOverlayToFullArt: false` 会自动避开 Full-Art 全画卡牌，防止遮挡全画构图。
4. **舞台背景贴图（`hud.stage.backgroundImagePath`）**：
   - 组件内部在 Canvas 上以 `cover` 或 `stretch` 重采样绘制一份内部拷贝，绝不销毁或修改宿主传入的 `Texture2D` 实例；未传贴图且 `backgroundTopColor`/`backgroundBottomColor` 保持默认值时，严格输出 S4.1 经典祖母绿舞台光晕。

---

## 4. Shader 与外部适配器契约

### 4.1 材质与 Shader 扩展点

- `pouch-foil.effect`：`shadeParams.y` 标志自定义贴图混合模式，`shadeParams.z` 放大/衰减铝箔高光扫光（`foilIntensity`）。
- `pouch-mascot.effect`：`exprParams.w >= 0.5` 关闭程序化眼睛/嘴巴合成（静态完稿模式）。
- `card-back.effect`：`crestParams.w >= 0.5` 跳过中心徽章与高光晕。
- `card-holo.effect`：`rainbowStop0..4`（5 个 `vec4` RGB）支持自定义彩虹色带；`fxParams.y` 独立控制 Clearcoat 镜面反光；`holoStyleA.y` 独立控制 Glare。
- `stage-feedback.effect`：`flareColor` 控制超稀/秘藏拆封瞬间全屏径向闪光主色。

### 4.2 外部音效注入（`audioSink` / `audioSinkFactory`）

宿主若希望由自身音频框架接管开包 SFX，可通过 `OpeningOptions.audioSink`（或 `audioSinkFactory`）注入实现了 `ProceduralAudioInterface`（14 个事件方法 + `unlock`/`setMuted`/`setMasterVolume`/`stopActiveVoices`/`getTelemetry`/`destroy`）的实例：
- 若传入 `audioSink`，组件**不会调用** `audioSink.destroy()`（所有权归宿主）；若通过 `audioSinkFactory` 创建，组件在 `dispose()` 时销毁其新建的实例。
- `AudioEventRouter` 内置连续异常隔离（默认连续 5 次抛出即自动熔断当前会话音频并继续其余视觉流程，不会崩溃宿主主循环）。

### 4.3 宿主输入协调（`hostInput`）

实现 `OpeningHostInputAdapter`（`{ suspend(token: string): void; resume(token: string): void }`）：
- 组件在 `play()` 拿到独占租约时调用一次 `suspend(sessionId)`；
- 在 `setPaused(true)` **期间不会误恢复**宿主输入；
- 仅在会话通过 `close()`、`cancel()`、`dispose()` 或异常回滚释放租约时对称调用 `resume(sessionId)`。

---

## 5. 明确的非目标（Non-Goals）与遗留边界

- S4.2 不改变“单页面唯一活跃全屏独占模态实例”边界：同时激活多个 `PrismPackOpeningComponent` 实例仍严格返回 `CANVAS_OCCUPIED`。
- S4.2 不实现局部矩形小窗/嵌入式非全屏视口渲染。
- S4.2 保持 `OpeningHostDemo.scene` 为宿主集成验证台；独立 npm/子包拆分及跨第三方工程迁移验证将在 S4.3 执行。

---

## 6. 示例资产合规与 S4.3 迁移注意

- [VerdantRelicTheme.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/demo/VerdantRelicTheme.ts) 内含 100% 运行时 HTML5 Canvas 程序化生成的原创圣物包、封条、吉祥物、卡背、牌框角花、5 张测试卡牌及舞台背景贴图，与 [licenses](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/textures/LICENSE-MIT-SimpleMkt.txt) 下的 Built-in MIT 资产同样完全无版权风险。
- **S4.3 跨工程迁移提示**：`VerdantRelicTheme.ts` 与 `OpeningHostDemoController.ts` 属于 `assets/scripts/demo/`，迁移独立生产包时**无需复制 `demo/` 目录**，仅需按 [COMPONENT_API.md §3](file:///f:/proj/PRISM-HOLO-Cocos/docs/COMPONENT_API.md#L154) 携带 `assets/prefabs/PrismPackOpening.prefab`、`assets/scripts/core/`（含 `OpeningPresentationConfig.ts`）、`assets/scripts/cocos/` 及 `assets/resources/effects/` 即可。
