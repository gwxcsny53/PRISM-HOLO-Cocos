# PRISM Pack Opening Component · API 参考手册与迁移依赖清单

本文档定义 `PrismPackOpeningComponent`（[PrismPackOpeningComponent.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PrismPackOpeningComponent.ts)）及纯 TS 核心合约（[PackOpeningTypes.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/opening/PackOpeningTypes.ts)）的完整公开接口与迁移清单。

---

## 1. 数据契约（`assets/scripts/core/opening/PackOpeningTypes.ts`）

### 1.1 `PackOpeningRequest` & `OpeningCardInput`

```ts
export interface OpeningCardInput {
    readonly cardId: string;
    readonly variant?: 'none' | 'reverse' | 'prism';
    readonly instanceId?: string; // 重复 cardId 时可自动生成唯一 instanceId，若传入重复自定义 ID 将报错
}

export type PackThemeId =
    | 'CBL-01'
    | 'CRM-02'
    | 'VLT-03'
    | 'EMR-04'
    | 'OBS-05'
    | 'RSE-06'
    | 'prism-blue'  // 兼容别名 -> VLT-03 (index 2)
    | 'solar-gold'; // 兼容别名 -> CRM-02 (index 1)

export interface PackOpeningRequest {
    readonly packId: string;
    readonly cards: readonly OpeningCardInput[]; // 必须恰好 5 张，顺序按 inputIndex 保留；slot = 4 - inputIndex
    readonly themeId?: string;                   // 默认 VLT-03 (prism-blue)
    readonly isGodPack?: boolean;                // 仅控制全闪氛围，绝不篡改 cards 数组
    readonly label?: string;
    readonly playAwakening?: boolean;
}
```

### 1.2 `CardDefinitionProvider`

```ts
export interface CardDefinitionProvider {
    findCardById(id: string): CardDefinition | undefined;
}
```

> 默认实现为 `DEFAULT_CARD_CATALOG_PROVIDER`（位于 [PackOpeningRequest.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/opening/PackOpeningRequest.ts)）。内部通过 `cloneCardDefinitionSnapshot()` 做深拷贝，不会对宿主对象执行 `Object.freeze`。

### 1.3 状态机（`OpeningState`）

```
uninitialized ──(initialize())──▶ initializing ──(ok)──▶ ready
                                       │                   │  ▲
                                    (fail)           play()│  │close() / cancel()
                                       ▼                   ▼  │
                                     error ◀────(fail)── preparing ──▶ playing ──(5张动画落定)──▶ completed
                                                                            │                         │
                                                                    dispose() / onDestroy() ──────────┴──▶ disposed
```

### 1.4 生命周期事件（`OpeningEvent`）

| `type` | 关键字段 | 触发时机 |
| --- | --- | --- |
| `ready` | — | `initialize()` 完成，进入 `ready` |
| `started` | `sessionId`, `packId`, `openingGeneration`, `themeCode`, `isGodPack`, `cards` | 资源就绪且输入租约获取成功后，进入 `playing` |
| `packOpened` | `sessionId`, `packId`, `openingGeneration`, `isGodPack` | 封条撕开、卡包爆裂、5 卡弹出启动时 |
| `cardEjected` | `instanceId`, `cardId`, `variant`, `rarity`, `inputIndex`, `slot`, `card` | 单卡从卡包弹射时刻 |
| `cardLanded` | 同上 | 单卡入轨并落地扇形槽位时刻 |
| `cardRevealed` | 同上 | 单卡翻面动作触发（自动或手工） |
| `cardRevealSettled` | 同上 | 单卡翻面弹簧与角色浮出完整落定时刻 |
| `allCardsRevealed` | `sessionId`, `packId`, `openingGeneration` | 第 5 张卡触发 `cardRevealed` |
| `completed` | `sessionId`, `packId`, `openingGeneration`, `cards` | 第 5 张卡触发 `cardRevealSettled` 后发出（每局严格 1 次）；此时状态切至 `completed`，仍停留在展开界面 |
| `requestNext` | `sessionId`, `packId`, `openingGeneration` | 默认 HUD 的“再开一包”按钮被点击 |
| `closed` | `sessionId`, `packId`, `openingGeneration`, `wasCompleted` | 宿主调用 `close()`、默认 HUD 退出按钮或 `requestNext` 后闭环完成 |
| `cancelled` | `sessionId`, `packId`, `openingGeneration`, `reason`, `phase` | `cancel()`、`onDisable()` 或中途销毁中断会话 |
| `error` | `error: OpeningError` | 初始化/校验/资源加载/层级冲突失败 |

> **回调安全语义**：回调监听器内部出现异常会被隔离；在任意事件回调内直接调用 `close()`、`cancel()` 或同步发起下一局 `play()`（重入队列 `queued` 模式）均受支持，已终止会话会自动清除待发队列事件。

### 1.5 错误码（`OpeningErrorCode`）

| 错误码 | 阶段 (`phase`) | 含义 |
| --- | --- | --- |
| `INVALID_REQUEST` | `validate` | `packId` 空、`cards.length !== 5`、`cardId` 未定义、`themeId` 非法或 `instanceId` 重复 |
| `NOT_INITIALIZED` | `play` | 未成功调用 `initialize()` |
| `ALREADY_INITIALIZING` | `initialize` | 正在初始化中重复调用 `initialize()` |
| `BUSY` | `play` | 已有进行中或滞留会话未关闭（非重入场景） |
| `CANVAS_OCCUPIED` | `prepare` | 另一个 `PrismPackOpeningComponent` 实例已占用当前 `GameCanvas` 输入租约 |
| `ASSET_LOAD_FAILED` | `prepare` | 贴图或 Effect 资源加载失败（`missingTexturePolicy === 'error'`） |
| `CANCELLED` | `prepare` / `play` | 资源准备期间或游玩期间被取消/禁用/销毁 |
| `DISPOSED` | `initialize` / `play` | 组件已调用 `dispose()` 销毁 |
| `LAYER_CONFLICT` | `initialize` | 宿主相机优先级或渲染图层位掩码冲突 |
| `INTERNAL_ERROR` | 任意 | 未预期运行时异常 |

---

## 2. 组件公开配置与方法（`PrismPackOpeningComponent`）

### 2.1 `OpeningOptions` & `OpeningRenderConfig`

```ts
export interface OpeningRenderConfig {
    readonly stage3DLayer?: number;              // 默认 Layers.Enum.EDITOR (1 << 22 = 4194304)
    readonly particleLayer?: number;             // 默认 PARTICLE_RENDER_LAYER (Layers.Enum.GIZMOS = 1 << 21 = 2097152)
    readonly uiLayer?: number;                   // 默认 Layers.Enum.SCENE_GIZMO (1 << 24 = 16777216)
    readonly cameraPriorityBase?: number;        // 默认 1073742000（高于 Cocos 默认 UI Camera 1073741824）
    readonly validateHostCameraConflicts?: boolean; // 默认 true
}

export interface OpeningHostInputAdapter {
    suspend(token: string): void;
    resume(token: string): void;
}

export interface OpeningOptions {
    readonly catalog?: CardDefinitionProvider;       // 默认 DEFAULT_CARD_CATALOG_PROVIDER
    readonly assets?: OpeningAssetProvider;          // 默认 ResourcesOpeningAssetProvider
    readonly audioEnabled?: boolean;                 // 默认 true（覆盖 presentation.audio.enabled）
    readonly initialMuted?: boolean;                 // 默认 false（覆盖 presentation.audio.initialMuted）
    readonly masterVolume?: number;                  // 默认 DEFAULT_MASTER_VOLUME（覆盖 presentation.audio.masterVolume）
    readonly reducedMotion?: boolean;                // 默认跟随系统媒体查询（覆盖 presentation.motion.reducedMotion）
    readonly showDefaultHud?: boolean;               // 默认 true（覆盖 presentation.hud.showDefaultHud）
    readonly inputMode?: 'modal';                    // 固定全屏独占模态
    readonly renderConfig?: OpeningRenderConfig;
    readonly brandCopyMode?: 'host' | 'demo';        // 默认 'host'（中性品牌文案）
    readonly audioStorage?: AudioMuteStorageAdapter | null; // 默认 null（零 localStorage）
    readonly missingTexturePolicy?: 'error' | 'placeholder'; // 生产默认 'error'
    readonly presentation?: OpeningPresentationConfig;       // S4.2 新增：完整视觉/光学/粒子/HUD/交互定制（详见 COMPONENT_CUSTOMIZATION.md）
    readonly audioSink?: ProceduralAudioInterface;           // S4.2 新增：宿主外部音频实例（宿主保留所有权，dispose 时不销毁）
    readonly audioSinkFactory?: () => ProceduralAudioInterface; // S4.2 新增：由组件按生命周期创建与销毁外部音频适配器
    readonly hostInput?: OpeningHostInputAdapter;            // S4.2 新增：宿主输入暂停/恢复生命周期协调钩子
}
```

### 2.2 核心公开方法

- `initialize(options?: OpeningOptions): Promise<void>` — 初始化内部渲染根节点、3 个专用 Camera（3D 舞台 / 粒子 / UI）、`BlockInputEvents` 全屏模态遮罩、材质网格池与音频管理器；不激活覆盖层，不接管输入。
- `play(request: PackOpeningRequest): Promise<OpeningSessionHandle>` — 校验请求、仅加载本包 5 张卡所需纹理、获取 `GameCanvas` 输入租约、开启全屏模态表现并返回 `OpeningSessionHandle`（含 `finished: Promise<OpeningSessionOutcome>`、`cancel()`、`close()`）。
- `subscribe(listener: (ev: OpeningEvent) => void): () => void` — 注册事件监听，返回取消订阅函数。
- `revealAll(): boolean` — 触发“一键翻开”其余未揭晓卡牌。
- `shake(): boolean` — 触发卡包摇晃窥视交互。
- `setPaused(paused: boolean): void` / `isPaused(): boolean` — 仅暂停/恢复组件自身开包与音效推流，不影响宿主场景逻辑。
- `setMuted(muted: boolean): void` / `isMuted(): boolean` / `setMasterVolume(v: number): void` / `getMasterVolume(): number`
- `setReducedMotion(enabled: boolean): void` / `setTimeScale(scale: number): void` / `setShowDefaultHud(visible: boolean): void`
- `cancel(reason?: string): void` — 主动中断当前准备或游玩会话并触发 `cancelled` + 退回 `ready`。
- `close(): void` — 在 `playing` 或 `completed` 状态下退出模态层，归还 `GameCanvas` 输入租约、清空动态几何与音频声部，触发 `closed` 并退回 `ready`。
- `dispose(): void` — 幂等销毁：若处于活跃会话先优雅取消，再释放相机、网格、材质、`CardPrintBuilder` 缓存作用域、AudioContext 及 `ResourcesOpeningAssetProvider` 的引用计数资产（仅 `decRef` 组件借用的资源，**不销毁宿主注入资产**）。
- `getState(): OpeningState` — 返回当前状态机状态。
- `getDiagnosticSnapshot(): OpeningDiagnosticSnapshot` — 返回实时组件状态、`presentation` 运行时配置摘要（含 `packMode`/`mascotMode`/`tearMode`/`autoReveal`/`audioRouterErrors`/`hudButtons` 等）、卡牌快照、投屏坐标、纹理缓存统计与音频遥测。
- `OpeningErrorCode` 包含 `'INVALID_CONFIG' | 'INVALID_REQUEST' | 'ASSET_LOAD_FAILED' | 'CANVAS_OCCUPIED' | 'LAYER_CONFLICT' | 'ALREADY_INITIALIZING' | 'ALREADY_DISPOSED' | 'NOT_INITIALIZED' | 'BUSY' | 'DISPOSED' | 'INTERNAL_ERROR'`（其中配置校验失败附带 `field?: string`）。
- 完整配置定制契约与 UV/Shader/宿主输入细节见：[COMPONENT_CUSTOMIZATION.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/COMPONENT_CUSTOMIZATION.md)。
- `getHostHudContainer(): Node | null` / `getUiLayer(): number` / `registerHostHudTarget(node, ui)` / `clearHostHudTargets(): void` — 当 `showDefaultHud: false` 时供宿主挂载自定义 HUD 按钮并防止点击穿透。

### 2.3 资源与音频适配器

- **`OpeningAssetProvider`（[OpeningAssetProvider.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/OpeningAssetProvider.ts)）**
  - `ResourcesOpeningAssetProvider`：对内置 `resources.load` 结果执行 `addRef()` 去重并在 `release()` 时对称 `decRef(true)`，绝不调用 `resources.releaseAll()` 或 `assetManager.releaseAll()`。
  - `CompositeOpeningAssetProvider`：按“宿主直传 `textures`/`effects` -> `customLoader` -> 可选 `fallback`（默认 `ResourcesOpeningAssetProvider`）”三级顺序解析资源；若 `customLoader` 返回 `null`/`undefined` 则回退 `fallback`，若抛出异常则直接上抛使组件触发 `ASSET_LOAD_FAILED`。
- **`AudioMuteStorageAdapter`（[ProceduralAudioManager.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/audio/ProceduralAudioManager.ts)）**
  - 默认 `audioStorage: null`（纯内存静音状态，零 `localStorage` 读写）。
  - 仅演示场景通过 `createCocosMuteStorageAdapter()` 显式注入持久化。

---

## 3. S4.3 跨项目迁移依赖清单与资产清单

如需将该组件整体迁出至独立的宿主 Cocos Creator 3.8.8 工程，需保留以下目录（**迁移时须连同对应 `.meta` 一并复制以保持 UUID 稳定；不需要复制 `assets/scripts/demo/`、测试固定牌组与调测场景**）：

### 3.1 Prefab 与入口

| 资产路径 | `.meta` UUID | 说明 | 授权 |
| --- | --- | --- | --- |
| [assets/prefabs/PrismPackOpening.prefab](file:///f:/proj/PRISM-HOLO-Cocos/assets/prefabs/PrismPackOpening.prefab) | `56851ec7-e56f-4d15-b057-6c8ec87847aa` | 可复用组件入口 Prefab（挂有 `PrismPackOpeningComponent`） | 工程源码 (MIT) |

### 3.2 纯 TypeScript 核心层（`assets/scripts/core/` — 零 `cc`/`DOM`/`window` 依赖）

| 目录/文件 | `.meta` UUID |
| --- | --- |
| `assets/scripts/core/opening/PackOpeningTypes.ts` | `51c83f18-a019-4fcd-89f6-67ad3f349205` |
| `assets/scripts/core/opening/OpeningPresentationConfig.ts` | `b91f3b39-986c-4505-b994-cc4eb6f16800` |
| `assets/scripts/core/opening/PackOpeningRequest.ts` | `1a3e27a5-970c-4add-a68f-d691bd950586` |
| `assets/scripts/core/opening/PackOpeningSession.ts` | `758bbd26-bc74-49f4-808c-5654248aad28` |
| `assets/scripts/core/opening/OpeningInputLease.ts` | `6d7b32a1-f14a-443c-b204-4affd12ee519` |
| `assets/scripts/core/audio/AudioEventTypes.ts` | `98837228-8685-4fd6-a982-266f48413332` |
| `assets/scripts/core/audio/AudioSfxMath.ts` | `ffb089d2-6c33-48bd-bba3-19ee95c5b3fc` |
| `assets/scripts/core/card/CardCatalog.ts` | `f200ad8f-17cd-4599-9c4f-6015289c2c0b` |
| `assets/scripts/core/card/CardData.ts` | `ec528d3e-411d-4345-8389-74af8d96a4b8` |
| `assets/scripts/core/card/CardFanLayout.ts` | `9fe6a705-9bcf-4ac3-b725-307a38293b22` |
| `assets/scripts/core/card/CardGeometry.ts` | `bc37ece3-912a-4a4b-b15c-dda6df2cb545` |
| `assets/scripts/core/card/CardHoloData.ts` | `6556a814-6af9-43c7-8fb7-dbfc2b9df43a` |
| `assets/scripts/core/card/CardInteractionController.ts` | `afb0b40c-d5c5-4710-8f97-5e562e4d9db0` |
| `assets/scripts/core/card/CardMotionController.ts` | `7f9face4-3680-41e1-8262-ae79c7f4edcb` |
| `assets/scripts/core/card/CardOrbitMotion.ts` | `0160a77d-8c05-46d8-9a56-4adaa0cd088b` |
| `assets/scripts/core/card/CardSpreadController.ts` | `2defcb36-32a5-4844-a117-fc590e600c89` |
| `assets/scripts/core/card/CardSpreadInteractionController.ts` | `939d2486-7301-420a-af28-5366775ae4fa` |
| `assets/scripts/core/card/CardTextureCache.ts` | `58d9a62b-6f91-45f7-93f8-4239eb95e430` |
| `assets/scripts/core/effects/OpeningParticleController.ts` | `2527d49c-505a-4d93-af2d-e2d6312df45e` |
| `assets/scripts/core/effects/PackFeedbackController.ts` | `14f2217b-f218-4fcd-8280-8644bd2b1eec` |
| `assets/scripts/core/effects/ParticleBatchGeometry.ts` | `83b006a2-bffd-4dda-acc8-e102d480e5d9` |
| `assets/scripts/core/effects/ParticlePresets.ts` | `a824370c-7cf9-46cb-86ce-db405fc1dfe2` |
| `assets/scripts/core/effects/ParticleProjection.ts` | `21871b08-b8a4-4abf-9b64-63f3e247ded0` |
| `assets/scripts/core/effects/PullBannerController.ts` | `12b26cd7-da7f-4574-a09e-11af548bfd4f` |
| `assets/scripts/core/effects/RibbonJetController.ts` | `d27bfcb8-2322-4314-90d8-1dab40156c4e` |
| `assets/scripts/core/effects/RibbonJetGeometry.ts` | `59c7823d-117e-4a82-bc66-3a3ba258d9f1` |
| `assets/scripts/core/effects/StageImpactController.ts` | `b938cc79-12eb-4dae-acfc-e8ec3a967b3f` |
| `assets/scripts/core/pack/PackGeometry.ts` | `2b6a5edb-c3a7-4547-927d-13d414b21373` |
| `assets/scripts/core/pack/PackMotionController.ts` | `08d062b9-9c1d-4de6-992a-fd3f25824c01` |
| `assets/scripts/core/pack/PackThemeData.ts` | `1322c8e8-8476-4a06-931d-be66bf71bc95` |
| `assets/scripts/core/pack/SpringValue.ts` | `36697657-d1ac-4380-8186-5d39cc844307` |
| `assets/scripts/core/pack/TearCurlController.ts` | `622468b0-b4c3-4d28-b2ae-84f297af1379` |
| `assets/scripts/core/pack/TearGeometry.ts` | `62d70c75-5d21-4782-9bec-e7cb986740e8` |
| `assets/scripts/core/pack/TearInteractionController.ts` | `b356cd4e-4da1-4ebe-bdd9-2819aa2e1fbc` |
| `assets/scripts/core/pack/TearMeshBuilder.ts` | `446f2b2a-6c19-40f8-b30b-c5cd829d3d1c` |
| `assets/scripts/core/pack/TearSequenceController.ts` | `2d59afe0-4db1-480b-aef6-fe7e65427901` |

### 3.3 Cocos 表现与适配层（`assets/scripts/cocos/`，不含 `PackOpeningController.ts` 及原型调试脚本）

| 文件路径 | `.meta` UUID | 说明 |
| --- | --- | --- |
| `assets/scripts/cocos/opening/PrismPackOpeningComponent.ts` | `685f6eef-5d24-4bf3-a05d-60b145a643de` | 生产开包组件 |
| `assets/scripts/cocos/opening/OpeningAssetProvider.ts` | `3b2b3357-bab0-4363-a198-8b61435965b9` | 资源加载与引用计数适配器 |
| `assets/scripts/cocos/opening/OpeningInputAdapter.ts` | `fd9ad51f-2f8f-4ec6-9da2-d68fcfd4cc73` | 独占输入租约与 Web 事件桥 |
| `assets/scripts/cocos/opening/OpeningLayerUtils.ts` | `6804a3da-6943-40d3-8fcf-b8f449f9486e` | 递归图层赋权工具 |
| `assets/scripts/cocos/opening/CardSpreadView.ts` | `c8f42ddc-1165-4452-aca0-a8442436fee9` | 5 卡展开视图 |
| `assets/scripts/cocos/opening/PullBannerView.ts` | `aaa6918e-0e52-4516-8df0-69610c5a2dd2` | 出货横幅视图 |
| `assets/scripts/cocos/audio/ProceduralAudioManager.ts` | `b24f73df-4f31-4d03-8450-158f160b74d7` | Web Audio 程序化合成器 |
| `assets/scripts/cocos/card/CardPrintBuilder.ts` | `8cb70b29-b7f0-46a9-97a1-9e27ebd3ef13` | 卡面实时 Canvas 印刷与缓存桥 |
| `assets/scripts/cocos/card/CardView.ts` | `2722ee87-3519-4721-8dcb-ee50b9e05f5b` | 单卡 3D 视图 |
| `assets/scripts/cocos/effects/DynamicParticleMesh.ts` | `0f0ae40a-7a80-4b93-b884-5a27f1bb87e9` | 动态粒子网格 |
| `assets/scripts/cocos/effects/DynamicRibbonMesh.ts` | `94c9f372-0f8e-4e73-a701-b1f5c92937dd` | 动态流光网格 |
| `assets/scripts/cocos/effects/OpeningParticleView.ts` | `0b02f87a-c089-48fc-b569-975ad43d69b5` | 粒子渲染视图 |
| `assets/scripts/cocos/effects/RibbonJetView.ts` | `13964c35-846e-496e-af1d-6c577d3456ec` | 彩虹 Ribbon 视图 |
| `assets/scripts/cocos/effects/StageFeedbackView.ts` | `d3ef6536-e526-4bd4-a6bc-8d53c6d82e9e` | 舞台闪光与光晕视图 |
| `assets/scripts/cocos/pack/DynamicPackMesh.ts` | `922e0c34-5665-404e-8520-771d8db78dba` | 卡包动态网格 |
| `assets/scripts/cocos/pack/PackPrintBuilder.ts` | `c92d91f6-5492-432d-9600-bd004fddcbfb` | 卡包印刷生成器（支持中性品牌配置） |
| `assets/scripts/cocos/pack/PackView.ts` | `e11f907c-f333-4c1e-8be0-59cf07a508cf` | 卡包 3D 视图 |
| `assets/scripts/cocos/pack/TearStripView.ts` | `fb5d1eb3-5f7a-4cec-863c-adf754843080` | 动态封条与铝箔衬里视图 |

### 3.4 Shaders 与纹理资产（`assets/resources/`）

所有 `assets/resources/effects/` 与当前内置角色贴图均归属 MIT 许可（详见 [LICENSE-MIT-SimpleMkt.txt](file:///f:/proj/PRISM-HOLO-Cocos/assets/resources/textures/LICENSE-MIT-SimpleMkt.txt)）：

- **Shaders (`assets/resources/effects/`)**：
  - `card-aura.effect` (`f0ff79eb-300a-4f93-a53a-86c863f53f37`)
  - `card-back.effect` (`fe401bf0-eb5f-457a-bb44-c562867cfbbf`)
  - `card-base.effect` (`bd22233e-1289-44ba-bcc0-90163a7bd59f`)
  - `card-character.effect` (`6d7fff7f-1cbb-4050-9990-695276f7e53c`)
  - `card-holo.effect` (`eca5536d-e675-4fc5-975b-fb22f6a5d18d`)
  - `opening-particles.effect` (`26a7174b-48a7-4a02-a0c3-a05287c1aac6`)
  - `pouch-foil.effect` (`7e643987-8b9d-43a4-bc51-ff1f3c042f65`)
  - `pouch-mascot.effect` (`43651c4b-fb8c-4400-89c7-f2c82ab35185`)
  - `pouch-tear-lip.effect` (`e5d69689-7b4d-42c6-ba4b-c8dc50892af6`)
  - `ribbon-jet.effect` (`3b37bd7a-44bd-467d-bf5b-fd2ad9f49717`)
  - `stage-feedback.effect` (`e009ca76-9604-4cfc-8fe0-5ddf8cc9fd69`)
- **Textures (`assets/resources/textures/`)**：
  - `mascot.png` (`fb90af61-977f-4ce1-a2d1-57f46d9289ca`, 512×512 卡包吉祥物, MIT)
  - `cards/{amethyst,astral,blaze,cloudy,helios,mochi,nebula,ripple,saturn,sprout,voxel}.png`（对应 11 张角色纹理，`Prismix` 使用整卡程序化渲染，全部 MIT 许可；若宿主完全使用自定义卡牌和贴图并注入 `CardDefinitionProvider` + `CompositeOpeningAssetProvider`，仅保留 shaders 与 `mascot.png` 即可）。
