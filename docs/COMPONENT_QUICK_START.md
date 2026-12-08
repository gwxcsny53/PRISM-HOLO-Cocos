# PRISM Pack Opening Component · 5 分钟集成指南

> 目标读者：希望在 Cocos Creator 3.8.8 宿主场景中嵌入全屏 3D 卡包撕裂与 5 卡展开表现的开发者。

---

## 1. 组件边界（先看这里）

`PrismPackOpeningComponent`（Prefab：[PrismPackOpening.prefab](file:///f:/proj/PRISM-HOLO-Cocos/assets/prefabs/PrismPackOpening.prefab)）是一个**纯表现层的全屏独占模态组件**：

- **你传入**：由服务端或宿主逻辑已经算好的 **5 张卡确定性清单** `PackOpeningRequest`。
- **组件负责**：3D 卡包、手工/点击撕裂、纸屑流光、3D 螺旋弹出与扇形展开、全息 Shader、悬念光环与程序化 Web Audio 音效，并通过事件回调汇报结果。
- **组件绝不介入**：概率抽卡、保底计数、图鉴去重、`NEW` 标记、`localStorage` / 存档写入或网络请求。

---

## 2. 最快接入（4 步）

1. 在宿主脚本中绑定 `Prefab`（UUID：`56851ec7-e56f-4d15-b057-6c8ec87847aa`）。
2. 在宿主加载完场景时实例化并 `initialize()`（只会构建默认隐藏的隔离相机与渲染树，**不修改宿主 `MainCamera`、`Canvas`、`Stage`，也不接管输入**）。
3. 宿主触发开包时，订阅事件并调用 `await opening.play(request)`；组件自动挂载并激活全屏输入租约与 `ModalInputBlocker`。
4. 全部卡牌翻开后（触发 `completed` 事件），画面会**保持停留在展开检视界面**供玩家点击放大/细看；当宿主收到 `requestNext` 或点击关闭后调用 `opening.close()`（或继续 `opening.play(nextRequest)`）即自动退出并完整归还宿主输入。

```ts
import { Component, Node, Prefab, _decorator, instantiate } from 'cc';
import { PrismPackOpeningComponent } from '../cocos/opening/PrismPackOpeningComponent';

const { ccclass, property } = _decorator;

@ccclass('MyGameController')
export class MyGameController extends Component {
    @property(Prefab)
    public openingPrefab: Prefab | null = null;

    private openingNode: Node | null = null;
    private opening: PrismPackOpeningComponent | null = null;
    private unsub: (() => void) | null = null;

    async start(): Promise<void> {
        if (!this.openingPrefab) return;
        this.openingNode = instantiate(this.openingPrefab);
        this.openingNode.parent = this.node.scene; // 推荐挂在 Scene 根下
        this.opening = this.openingNode.getComponent(PrismPackOpeningComponent)!;

        // 1. 初始化（仅构建隔离图层与默认隐藏节点）
        await this.opening.initialize({
            showDefaultHud: true,
            audioEnabled: true,
            brandCopyMode: 'host', // 使用中性“PRISM · 启封台”文案，不展示测试欧皇提示
        });

        // 2. 订阅生命周期事件
        this.unsub = this.opening.subscribe((ev) => {
            if (ev.type === 'cardRevealed') {
                console.log('Flipped:', ev.cardId, ev.variant, 'slot:', ev.slot);
            } else if (ev.type === 'completed') {
                // 此处仅代表 5 张卡全部翻开动画落定，界面仍停留在放大检视中
                console.log('Pack completed, cards:', ev.cards.length);
            } else if (ev.type === 'requestNext') {
                // 用户在完成态点击默认 HUD “再开一包”按钮，可由宿主直接切下一包或关闭
                this.opening?.close();
            } else if (ev.type === 'closed' || ev.type === 'cancelled') {
                this.setHostControlsEnabled(true);
            }
        });
    }

    async onClickOpenPack(): Promise<void> {
        if (!this.opening) return;
        this.setHostControlsEnabled(false); // 可选：停用宿主快捷键
        try {
            const handle = await this.opening.play({
                packId: 'host_pack_1001',
                themeId: 'CBL-01', // 可选：CBL-01 / CRM-02 / VLT-03 / EMR-04 / OBS-05 / RSE-06
                isGodPack: false,
                cards: [
                    { cardId: 'mochi' },
                    { cardId: 'voxel', variant: 'reverse' },
                    { cardId: 'saturn' },
                    { cardId: 'helios', variant: 'prism' },
                    { cardId: 'astral' },
                ],
            });
            const outcome = await handle.finished;
            console.log('Session finished:', outcome.status, outcome.wasCompleted);
        } catch (err) {
            this.setHostControlsEnabled(true);
            console.error(err);
        }
    }

    onDestroy(): void {
        this.unsub?.();
        this.opening?.dispose();
        this.openingNode?.destroy();
    }

    private setHostControlsEnabled(_enabled: boolean): void {
        // 宿主自身的快捷键/业务面板禁用与恢复
    }
}
```

---

## 3. 外观定制与事件接管（S4.2 新增）

无需改动组件源码，即可在 `initialize({ presentation, audioSink, hostInput })` 中整体定制卡包皮肤、卡牌光学、粒子/HUD 与输入模式：

```ts
import {
    MINIMAL_OPENING_PRESENTATION,
    type OpeningPresentationConfig,
} from '../core/opening/OpeningPresentationConfig';

const presentation: OpeningPresentationConfig = {
    pack: {
        mode: 'artwork',
        frontArtworkPath: 'mygame/pack_front',
        foilIntensity: 0.9,
        mascot: { mode: 'hidden' },
    },
    holo: {
        palette: ['#f5d76e', '#6df2a7', '#2bc47d', '#a8ffcf', '#ffd97a'],
        byRarity: { common: { enabled: false }, secret: { intensity: 1.4 } },
    },
    interaction: {
        tearMode: 'tap-to-open',
        autoReveal: 'none',
    },
    hud: {
        buttons: { shake: false, themeBadge: false },
        copy: { title: 'MY GAME // OPENING' },
    },
};

await opening.initialize({
    catalog: myCatalog,
    assets: myAssetProvider,
    presentation,
    audioSink: myExternalAudioSink, // 可选：宿主接管全部 SFX
    hostInput: {
        suspend: () => { myInputEnabled = false; },
        resume: () => { myInputEnabled = true; },
    },
});
```

> 低配设备可直接传入 `presentation: MINIMAL_OPENING_PRESENTATION`。完整字段约束、UV/封条对齐及 Shader 说明见 [COMPONENT_CUSTOMIZATION.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/COMPONENT_CUSTOMIZATION.md)。

---

## 4. 自定义卡牌目录与自定义贴图（`CardDefinitionProvider` & `CompositeOpeningAssetProvider`）

如果宿主不想完全依赖内置 `CARD_POOL`，可注入自定义 `CardDefinitionProvider` 和 `CompositeOpeningAssetProvider`：

- 通过 `CompositeOpeningAssetProvider` 的 `textures` / `effects` 映射注入宿主自有的 `Texture2D` / `EffectAsset`（**外部资产的所有权归宿主，组件不会 `destroy()` 或 `decRef()` 这些外部贴图**）。
- 组件会为每张不同几何/渐变/全息配置自动计算完整配置哈希并做缓存隔离，**即使自定义卡牌复用了 `cardId: 'mochi'`，也不会污染或串用内置 `mochi` 贴图缓存**。
- `customLoader` 若返回 `null`/`undefined` 则回退至内置 `resources.load`；若主动 `throw` 或 Reject，则会立即终止当前准备流程并通过 `ASSET_LOAD_FAILED` 错误码上报宿主（可安全重试 `play()`）。

```ts
import {
    CompositeOpeningAssetProvider,
} from '../cocos/opening/OpeningAssetProvider';

const assetProvider = new CompositeOpeningAssetProvider({
    textures: {
        'textures/custom/my-card/texture': hostOwnedTexture2D,
    },
    customLoader: {
        async loadTexture(path) {
            if (path.startsWith('cdn/')) return await fetchHostTexture(path);
            return null; // 未命中则回退到 ResourcesOpeningAssetProvider
        },
    },
});

await opening.initialize({
    catalog: {
        findCardById(id) {
            return myCustomDb.get(id) ?? DEFAULT_CARD_CATALOG_PROVIDER.findCardById(id);
        },
    },
    assets: assetProvider,
});
```

---

## 5. 隐藏默认 HUD 并挂载宿主自定义退出/控制按钮

若宿主不希望显示内置的“一键翻开 / 再开一包 / 声音 / 退出”UI，可设置 `showDefaultHud: false`，并通过 `getHostHudContainer()` 将宿主按钮挂在 `ModalInputBlocker`（`BlockInputEvents`）之上：

```ts
await opening.initialize({ showDefaultHud: false });

const slot = opening.getHostHudContainer();
const uiLayer = opening.getUiLayer();
if (slot) {
    myExitBtnNode.layer = uiLayer;
    myExitBtnNode.parent = slot;
    opening.registerHostHudTarget(myExitBtnNode, myExitBtnUITransform);
}
```

> 请务必调用 `registerHostHudTarget()`，这样点击宿主外部按钮时不会穿透触发底层 3D 翻牌或手势拖拽。

---

## 6. 图层、相机冲突与常见问题排查

| 现象 / 错误码 | 原因 | 解决方法 |
| --- | --- | --- |
| `INVALID_CONFIG` | `initialize({ presentation })` 包含未知字段（含原型链键）、越界数字、非法色值、非法资源路径或无效 `defaultThemeId` | 检查 `OpeningError.field` 报错路径并对照 [COMPONENT_CUSTOMIZATION.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/COMPONENT_CUSTOMIZATION.md)。 |
| `LAYER_CONFLICT` | 宿主相机 `visibility` 与组件默认占用层（`EDITOR = 1<<22`、`GIZMOS = 1<<21`、`SCENE_GIZMO = 1<<24`）重叠，或 `cameraPriorityBase` 不高于宿主相机 | 在 `initialize({ renderConfig: { stage3DLayer, particleLayer, uiLayer, cameraPriorityBase } })` 中改用宿主未占用的图层位掩码与更高优先级。 |
| `CANVAS_OCCUPIED` | 同一页面内已有另一 `PrismPackOpeningComponent` 实例持有 `GameCanvas` 独占输入租约 | 等待前一实例 `close()` / `cancel()` 后再 `play()`。 |
| `INVALID_REQUEST` | `cards` 长度不为 5、缺少 `packId`、包含不存在的 `cardId`、`themeId` 非法或重复自定义 `instanceId` | 检查输入参数与 `CardDefinitionProvider`。组件不会静默回退成默认 Mochi 卡。 |
| `ASSET_LOAD_FAILED` | 卡片资源路径不存在或 `customLoader` 抛错（默认 `missingTexturePolicy: 'error'`） | 捕获 `OpeningErrorException` 后向玩家提示重试；下一轮可直接 `play()` 恢复。 |
| Web Audio 未发声 | 浏览器阻止自动播音或静音 | `play()` / 用户手势拖拽时会自动恢复 AudioContext；或检查是否误设 `initialMuted: true` / `audioEnabled: false`。默认**不读写 `localStorage`**。 |

---

更多细节见：[COMPONENT_API.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/COMPONENT_API.md) · [COMPONENT_CUSTOMIZATION.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/COMPONENT_CUSTOMIZATION.md) · 参考示例：[OpeningHostDemoController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/demo/OpeningHostDemoController.ts) · [VerdantRelicTheme.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/demo/VerdantRelicTheme.ts)。
