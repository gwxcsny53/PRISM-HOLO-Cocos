# PRISM-S4.2 · 组件配置与自定义能力完成报告

> **阶段状态**：`IMPLEMENTATION & AUTOMATED VERIFICATION PASS` · `CFG-A25: WAITING_USER`  
> **目标引擎**：Cocos Creator 3.8.8（Web Desktop / Web Mobile）  
> **基线提交**：`b7eed5ff31752ad8916edc4ca859adb0bfd56206`（S4.1 完结）  
> **报告日期**：2026-12-08

---

## 1. 实现摘要（CFG-01 ~ CFG-10）

1. **S4.1 基线收口与归档（CFG-01）**：
   - 更新 [PRISM-S4.1-report.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S4.1-report.md)（`COMP-A22: PASS`，16/16 用户人工验收通过）及 [ROADMAP.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md)；
   - 归档 S4.1 关键截图与遥测至本地未跟踪目录 `local/reference/s4.2/baseline/`。
2. **统一强类型配置、校验与预设（CFG-02）**：
   - 在 [PackOpeningTypes.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/opening/PackOpeningTypes.ts) 新增 `'INVALID_CONFIG'` 错误码与 `OpeningError.field` 精确报错路径；
   - 新增 [OpeningPresentationConfig.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/opening/OpeningPresentationConfig.ts)（UUID `b91f3b39-986c-4505-b994-cc4eb6f16800`），提供 `OpeningPresentationConfig`、`ResolvedOpeningPresentationConfig`、`createDefaultOpeningPresentationConfig`、`PRISM_DEFAULT_PRESENTATION`、`MINIMAL_OPENING_PRESENTATION` 与严格白名单校验器 `validateAndResolvePresentationConfig`（拒绝未知字段、原型链键 `__proto__`/`constructor`、非有限/越界数值、非法色值、不匹配调色板与 `..`/`javascript:` 不安全路径；维持“顶层遗留开关 > `presentation.*` > S4.1 默认”优先级并深拷贝隔离输入）。
3. **卡包外观、自定义主题目录、贴图及吉祥物（CFG-03）**：
   - [PackOpeningRequest.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/opening/PackOpeningRequest.ts)：支持按组件实例自定义 `themes` 与 `defaultThemeId` 解析，并兼容 `prism-blue` / `solar-gold` 遗留别名；
   - [pouch-foil.effect](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-foil.effect) 与 [pouch-mascot.effect](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/effects/pouch-mascot.effect)：扩展 `artworkMode`、`foilIntensity`（`shadeParams.y/z`）及 `unriggedFlag`（`exprParams.w`）；
   - [PackPrintBuilder.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackPrintBuilder.ts)、[TearStripView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/TearStripView.ts)、[PackView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/pack/PackView.ts)：支持自定义正面/背面/上下压边封条图（`cover`/`stretch`）、程序化 Logo/空串省略、自定义 `godPackTheme` 标签及 `mascot`（`default`/`custom`/`hidden`、自定义五官 `rig`、`rigged:false`、`ouchImagePath`、`scale`/`offsetX/Y`），绝不销毁宿主注入贴图。
4. **单卡背面/边框叠层与 3 级联全息 Shader（CFG-04 ~ CFG-05）**：
   - [card-back.effect](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-back.effect) 新增 `crestParams.w` 支持隐藏中心徽章及呼吸晕；
   - [card-holo.effect](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/effects/card-holo.effect) 扩展 5 段彩虹色板 `rainbowStop0..4` 与独立清漆缩放 `fxParams.y`，并将 Glare 与 Clearcoat 从 `opticsParams.w` 解耦；
   - [CardHoloData.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardHoloData.ts) 实现 `resolveCustomizedCardHolo`（`基础 15 档 < 全局 < byRarity < byRarityVariant` 级联）及 `sampleHoloRainbowWithPalette`；
   - [CardPrintBuilder.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardPrintBuilder.ts)、[CardView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/card/CardView.ts)、[CardSpreadView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/CardSpreadView.ts) 完成卡背模式/贴图、牌框叠层（`applyOverlayToFullArt` 默认 `false` 避开全画卡）、边框/铭牌色值覆写（计入缓存键，杜绝跨实例缓存污染）。
5. **特效、舞台背景、音频路由与交互定制（CFG-06 ~ CFG-08）**：
   - 流光（[RibbonJetController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/RibbonJetController.ts)）、粒子/纸屑/冲击波（[OpeningParticleController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/OpeningParticleController.ts)）、舞台震动/闪光（[StageImpactController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/StageImpactController.ts)、[stage-feedback.effect](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/effects/stage-feedback.effect)、[StageFeedbackView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/effects/StageFeedbackView.ts)）、验包光晕（[PackFeedbackController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/PackFeedbackController.ts)）与出货横幅（[PullBannerController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/effects/PullBannerController.ts)、[PullBannerView.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PullBannerView.ts)）全数支持按实例独立调色与开关；`{name}`/`{variant}` 模板免疫 `$&`/`$1` 注入；
   - [AudioEventTypes.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/audio/AudioEventTypes.ts) 新增事件过滤、外部音频异常熔断隔离（连续 5 次抛错自动停用不崩组件）与无条件 `setRip(0)` 归零；[ProceduralAudioManager.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/audio/ProceduralAudioManager.ts) 在 Web Audio 节点创建前执行 48 路声部上限门控；
   - [TearInteractionController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/pack/TearInteractionController.ts)、[CardMotionController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardMotionController.ts)、[CardSpreadController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardSpreadController.ts)、[CardSpreadInteractionController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardSpreadInteractionController.ts) 实现 `drag`/`tap-to-open`、`autoReveal`（`common-none`/`none`/`all`）、`allowSwipeReveal`、`allowZoom` 独立开关。
6. **组件整合、宿主契约与示例主题（CFG-09 ~ CFG-10）**：
   - [PackOpeningSession.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/opening/PackOpeningSession.ts) 将 `onTerminate` 后置收敛与事件派发包裹在 `try/finally` 内，确保 `handle.finished` 必达；
   - [PrismPackOpeningComponent.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PrismPackOpeningComponent.ts) 接入全部 `presentation`、`audioSink`/`audioSinkFactory`、`hostInput`（`suspend(token)`/`resume(token)` 及暂停期保护）、HUD 显隐/文案/配色/圆角/字体缩放、舞台自定义背景图/渐变（默认不传时 100% 保持 S4.1 祖母绿舞台），以及初始化与播放事务级失败回滚；
   - 新增原创程序化主题示例 [VerdantRelicTheme.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/demo/VerdantRelicTheme.ts)（UUID `aae79ecc-cebc-48b1-9f08-4dddd7bea701`），并扩展 [OpeningHostDemoController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/demo/OpeningHostDemoController.ts) 提供一键主题、轻量模式、交互/音频/输入/异常注入全场景验证台。

---

## 2. 主要变更文件与资产 UUID

- **新增核心/测试/演示/文档文件**：
  - `assets/scripts/core/opening/OpeningPresentationConfig.ts`（`.meta` UUID: `b91f3b39-986c-4505-b994-cc4eb6f16800`）
  - `assets/scripts/demo/VerdantRelicTheme.ts`（`.meta` UUID: `aae79ecc-cebc-48b1-9f08-4dddd7bea701`）
  - `tests/core/opening-presentation-config.test.mjs`、`tests/core/opening-presentation-routing.test.mjs`、`tests/core/opening-customization.test.mjs`
  - `docs/COMPONENT_CUSTOMIZATION.md`、`docs/reports/PRISM-S4.2-report.md`
- **更新文件**：
  - 核心：`PackOpeningTypes.ts`、`PackOpeningRequest.ts`、`PackOpeningSession.ts`、`CardData.ts`、`CardHoloData.ts`、`CardMotionController.ts`、`CardSpreadController.ts`、`CardSpreadInteractionController.ts`、`TearInteractionController.ts`、`RibbonJetController.ts`、`OpeningParticleController.ts`、`StageImpactController.ts`、`PackFeedbackController.ts`、`PullBannerController.ts`、`AudioEventTypes.ts`
  - Shader & 表现层：`pouch-foil.effect`、`pouch-mascot.effect`、`card-back.effect`、`card-holo.effect`、`stage-feedback.effect`、`PackPrintBuilder.ts`、`TearStripView.ts`、`PackView.ts`、`CardPrintBuilder.ts`、`CardView.ts`、`CardSpreadView.ts`、`StageFeedbackView.ts`、`PullBannerView.ts`、`ProceduralAudioManager.ts`、`PrismPackOpeningComponent.ts`
  - Demo & 文档：`OpeningHostDemoController.ts`、`docs/COMPONENT_QUICK_START.md`、`docs/COMPONENT_API.md`、`docs/porting/ROADMAP.md`、`docs/reports/PRISM-S4.1-report.md`
- **受保护资产核查**（`git diff --name-only` 输出为空）：
  - `settings/v2/packages/builder.json`：未修改
  - `assets/scenes/PackOpening.scene`：未修改
  - `assets/scenes/CardPrototype.scene`：未修改

---

## 3. 自动化测试、构建与实机运行证据

### 3.1 纯 TypeScript 核心单元测试与静态检查

- **全量核心单测**：`node --test` 运行全部 **31 套** `tests/core/*.test.mjs`（含 S4.2 新增 3 套共 10 项测试），结果：**38/38 PASS（0 失败）**，最近一次全量通过退出码 `TEST_EXIT=0`（耗时 `3782.8 ms` / 修复 `HOLO_ROOT_KEYS` 后重跑 `7417.9 ms` 均 38/38 通过）。
- **静态纯净度与 UUID 唯一性检查**：
  - `assets/scripts/core/` 共 36 个 `.ts` 文件：`cc` / `window` / `document` / `localStorage` / `demo/` 违规数为 **0**；
  - `assets/scripts/cocos/opening/`（排除 `PackOpeningController.ts`）共 6 个 `.ts` 文件：`demo/` / `TestDeckId` / `FIXED_TEST_DECKS` / `DemoLuckStrategy` / `__PRISM_OPENING_DEBUG__` / `sys.localStorage` 违规数为 **0**；
  - `assets/` 下全部 113 个 `.meta` 文件：重复 UUID 为 **0**，缺失 `.meta` 为 **0**。

### 3.2 Cocos Creator 3.8.8 CLI 全目标构建

| 目标场景 & 平台 | StartScene UUID | Output Directory | 构建退出码 | 备注 |
| --- | --- | --- | --- | --- |
| `OpeningHostDemo` Web Desktop | `b38aa465-a0b7-4953-9444-a650f36400b9` | `build/web-desktop-host` | **36** | 含 `HOLO_ROOT_KEYS` & `VerdantRelicTheme` 修复后最终重构建 |
| `OpeningHostDemo` Web Mobile | `b38aa465-a0b7-4953-9444-a650f36400b9` | `build/web-mobile-host` | **36** | 同上 |
| `PackOpening` Web Desktop | `46ed6463-80a7-4cec-848f-66dad6c5d0a8` | `build/web-desktop` | **36** | `VERIFY_S42_OK` 实机回归通过 |
| `PackOpening` Web Mobile | `46ed6463-80a7-4cec-848f-66dad6c5d0a8` | `build/web-mobile` | **36** | 构建通过 |
| `CardPrototype` Web Desktop | `cb5d2d95-8d61-4467-886a-ecacb856a19f` | `build/web-desktop-card` | **36** | `VERIFY_S42_OK` 实机回归通过（`astral` prism） |
| `CardPrototype` Web Mobile | `cb5d2d95-8d61-4467-886a-ecacb856a19f` | `build/web-mobile-card` | **36** | 构建通过 |

### 3.3 无头 Chrome 端到端与性能/Soak 验证（`local/verify-s42.mjs` → `VERIFY_S42_OK`）

- 真实产物：`local/reference/s4.2/verify-s42-telemetry.json` 及截图 `s42-default-idle.png`、`s42-default-sealed.png`、`s42-default-spread.png`、`s42-default-completed.png`、`s42-verdant-sealed.png`、`s42-verdant-spread.png`、`s42-verdant-zoom.png`、`s42-verdant-completed.png`、`s42-verdant-procedural-logo.png`、`s42-mascot-unrigged.png`、`s42-mascot-hidden.png`、`s42-god-verdant.png`、`s42-minimal-completed.png`、`s42-hud-custom.png`、`s42-mobile-verdant-390x844.png`、`s42-mobile-844x390.png`、`s42-mobile-320x568.png`、`s42-reg-packopening.png`、`s42-reg-cardprototype.png`。
- **错误统计**：WebGL Console Errors = `0`，Page Exceptions = `0`，业务 HTTP 失败 = `0`，`localStorage` 长度全程 = `0`。
- **Default / Custom / Minimal 性能对照**（Desktop `1320×1120` 稳定阶段实测）：

| 模式 | FPS | Avg Frame (ms) | P95 Frame (ms) | Draw Calls | Unique Print Textures |
| --- | --- | --- | --- | --- | --- |
| Default (`PRISM_DEFAULT`) | 60.0 | 16.67 | 16.80 | 72 | 30 |
| Custom (`VERDANT RELIC`) | 60.0 | 16.66 | 16.70 | 71 | 25 |
| Minimal (`MINIMAL_OPENING`) | 60.0 | 16.67 | 16.70 | 66 | 30 |

- **宿主契约与 Soak 稳定性**：
  - `HOST-01` 外部 `DemoCustomAudioSink`：真实完整开包触发 `totalCalls = 54`（含 `packArrive=1, grab=1, ouch=1, setRip=37, burst=1, shake=1, swirl=1, cardLand=5, cardFlip=5`）；
  - `HOST-02` `hostInput`：`play()` 挂起（`suspendCount=1`），`setPaused(true)` 期间维持禁用，`close()` 后对称恢复（`resumeCount=1`）；
  - `HOST-03` 异常与事务回滚：`INVALID_CONFIG` 错误码与字段精确抛出；`failAfterCoreLoad` 与 `failAfterLeaseBeforeActivate` 注入故障后输入租约与 `hostInput` 干净恢复且可立即重试成功；
  - `SOAK-01`（10 轮同实例连续切换 + 5 轮销毁重建切换主题）：JS Heap `51.62 MB → 58.61 MB`（无单调泄漏，同实例第 10 轮结束回落至 `55.50 MB`），`droppedVoiceCount = 0`，`scopeRefCount = 1`。

---

## 4. 验收项清单（`CFG-A01` ~ `CFG-A25`）

| 验收项 | 内容 | 状态 | 证据位置 |
| --- | --- | --- | --- |
| `CFG-A01` | S4.1 报告 `COMP-A22` & 基线归档完成 | **PASS** | [PRISM-S4.1-report.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S4.1-report.md) · `local/reference/s4.2/baseline/` |
| `CFG-A02` | `DEFAULT-01` 不传 `presentation` 外观与 S4.1 零漂移 | **PASS** | `s42-default-completed.png` vs `baseline/` |
| `CFG-A03` | `DEFAULT-02` 原有 `PackOpening` & `CardPrototype` 无回归 | **PASS** | `VERIFY_S42_OK` (`s42-reg-packopening.png`, `s42-reg-cardprototype.png`) |
| `CFG-A04` | 严格 `INVALID_CONFIG` 校验与 `__proto__`/越界拒绝 | **PASS** | `opening-presentation-config.test.mjs` · `HOST-03` |
| `CFG-A05` | 顶层遗留开关优先于 `presentation.*` 覆盖规则 | **PASS** | `opening-presentation-config.test.mjs` |
| `CFG-A06` | 自定义卡包正/背/上下封条/程序化 Logo/`foilIntensity` | **PASS** | `s42-verdant-sealed.png`, `s42-verdant-procedural-logo.png` |
| `CFG-A07` | 自定义卡包 `themes` 目录与 `defaultThemeId` / 遗留别名 | **PASS** | `opening-presentation-routing.test.mjs` · `s42-verdant-sealed.png` |
| `CFG-A08` | 自定义吉祥物（自定义五官、`rigged:false`、`hidden`、`ouch`） | **PASS** | `s42-verdant-sealed.png`, `s42-mascot-unrigged.png`, `s42-mascot-hidden.png` |
| `CFG-A09` | 自定义卡背模式/贴图/徽章开关/稀有度光环开关 | **PASS** | `s42-verdant-zoom.png` |
| `CFG-A10` | 自定义牌框/铭牌/侧边色值覆写与角花叠层（含全画过滤） | **PASS** | `s42-verdant-completed.png` · `applyOverlayToFullArt:false` |
| `CFG-A11` | 3 级联全息参数与 5 色板 `rainbowStop0..4`/glare/clearcoat 解耦 | **PASS** | `opening-customization.test.mjs` · `s42-verdant-completed.png` |
| `CFG-A12` | 流光、纸屑、火花、冲击波调色与 `countScale=0`/开关幂等 | **PASS** | `opening-customization.test.mjs` · `s42-minimal-completed.png` |
| `CFG-A13` | 舞台震屏/闪光颜色与 `packAura:false` 下验包脉冲提示保留 | **PASS** | `opening-customization.test.mjs` |
| `CFG-A14` | 出货横幅自定义模板（防 `$&`/`$1`）与混合 God Pack 文案守卫 | **PASS** | `opening-customization.test.mjs` · `s42-verdant-completed.png` |
| `CFG-A15` | 交互定制：`tap-to-open`、`autoReveal`（`common-none`/`none`/`all`） | **PASS** | `opening-customization.test.mjs` · `VERIFY_S42_OK` (`CUSTOM-06`, `CUSTOM-07`) |
| `CFG-A16` | `allowSwipeReveal`/`allowZoom`/`allowShake`/`allowPointerShake` 门控 | **PASS** | `opening-customization.test.mjs` · `PrismPackOpeningComponent.ts` |
| `CFG-A17` | 舞台自定义背景图（非破坏所有权）与默认 HUD 按钮/颜色/字体/圆角 | **PASS** | `s42-verdant-sealed.png`, `s42-hud-custom.png` |
| `CFG-A18` | 外部 `audioSink`/`audioSinkFactory` 接入、过滤、熔断与声部限流 | **PASS** | `opening-presentation-routing.test.mjs` · `HOST-01` (`totalCalls=54`) |
| `CFG-A19` | `hostInput` 对称挂起/恢复及 `setPaused(true)` 期间不误恢复 | **PASS** | `HOST-02` (`suspend=1, resume=1`) |
| `CFG-A20` | `initialize`/`play` 失败事务回滚与 `PackOpeningSession` `finally` 收敛 | **PASS** | `opening-presentation-routing.test.mjs` · `HOST-03` |
| `CFG-A21` | `VerdantRelicTheme.ts` 原创程序化示例主题及 `MINIMAL` 轻量模式 | **PASS** | `s42-verdant-completed.png`, `s42-minimal-completed.png` |
| `CFG-A22` | 移动端自适应（`390×844` DPR2 触摸拖拽 / `844×390` / `320×568`） | **PASS** | `MOBILE-01` (`s42-mobile-*.png`) |
| `CFG-A23` | 10 轮连续 + 5 轮销毁切换 Soak 稳定性与无内存/纹理/音频泄漏 | **PASS** | `SOAK-01` (`51.62 → 58.61 MB`, 0 错误) |
| `CFG-A24` | 完整定制文档与 API/QuickStart/Roadmap 更新及纯净度审查 | **PASS** | [COMPONENT_CUSTOMIZATION.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/COMPONENT_CUSTOMIZATION.md) · 纯净度扫描 |
| **`CFG-A25`** | **用户最终人工视觉、定制配置与真机/桌面体验确认** | **WAITING_USER** | 交付后由用户审阅 |

---

## 5. 已知问题与限制

1. **桌面默认模板容器高度**：与 S4.1 一致，`OpeningHostDemo` 在桌面预览使用 Cocos Creator 默认 `web-desktop` 模板（窗口极矮时外层页面带默认页脚与滚动条），属于外层宿主演示网页模板行为。
2. **S4.2 边界说明**：多实例同屏并行渲染、局部视口嵌入、独立 npm 子包发布与跨第三方工程迁移将在后续 S4.3 验证，当前阶段按计划于 S4.2 交付后停止。
