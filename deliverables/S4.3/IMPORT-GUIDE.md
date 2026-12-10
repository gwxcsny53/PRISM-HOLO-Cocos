# S4.3 独立工程导入说明

适用 Cocos Creator 3.8.8；源 commit `34a855dbaa845f34e078780ba66773a5e56cd104`。本包是轻量迁移候选包，尚未在独立工程中验证。

1. 使用 Cocos Creator 3.8.8 创建全新 3D 工程并打开。将 `PRISM-S4.3-migration.zip` 解压到工程根目录，使 ZIP 内 `assets/` 的内容合并到新工程的 `assets/` 中。保留全部 `.meta`，不要更名；如目标工程已有同名文件，先停止并检查，避免覆盖。等待 Creator 导入和编译结束，查看控制台是否报错。
2. 创建并保存一个宿主场景，保留场景中的主 Camera；创建一个空节点 `Host`。在资源管理器中右键 `assets/scripts` 创建 TypeScript 脚本 `MigrationHost`，用下列代码替换其内容，等待编译，将脚本拖到 `Host` 节点上。
3. 在 `Host` 的 Inspector 中将 `assets/prefabs/PrismPackOpening.prefab` 拖到 `Opening Prefab` 属性。检查宿主 Camera 的 Visibility 不包含组件默认占用的 `EDITOR`、`GIZMOS` 和 `SCENE_GIZMO` 层，且优先级低于组件的默认值；如出现 `LAYER_CONFLICT`，请保留错误信息供排查，不要关闭冲突检查。
4. 使用 Creator 的浏览器预览运行场景。示例启动一次五卡流程，点击或拖动撕开，揭晓全部卡牌，然后使用默认 HUD 退出。浏览器的音频策略可能要求先进行用户手势才能发声。
5. 请反馈 Creator 版本、新工程导入/编译结果、是否能撕开/揭晓/关闭以及 Console 中完整错误或截图。出现缺资源、脚本、Shader 或显示异常时保留原始日志，以便修复并重新打包。

```ts
import { _decorator, Component, instantiate, Node, Prefab } from 'cc';
import { PrismPackOpeningComponent } from './cocos/opening/PrismPackOpeningComponent';
const { ccclass, property } = _decorator;

@ccclass('MigrationHost')
export class MigrationHost extends Component {
    @property(Prefab)
    openingPrefab: Prefab | null = null;
    private opening: PrismPackOpeningComponent | null = null;
    private openingNode: Node | null = null;
    private unsubscribe: (() => void) | null = null;

    async start(): Promise<void> {
        try {
            if (!this.openingPrefab) throw new Error('请在 Inspector 绑定 Opening Prefab');
            this.openingNode = instantiate(this.openingPrefab);
            this.openingNode.parent = this.node.scene;
            this.opening = this.openingNode.getComponent(PrismPackOpeningComponent);
            if (!this.opening) throw new Error('Prefab 上未找到 PrismPackOpeningComponent');
            this.unsubscribe = this.opening.subscribe((event) => {
                console.log('[Migration]', event.type, event);
                if (event.type === 'requestNext') this.opening?.close();
            });
            await this.opening.initialize({ showDefaultHud: true, brandCopyMode: 'host' });
            const session = await this.opening.play({
                packId: 'migration-test',
                cards: [
                    { cardId: 'mochi' }, { cardId: 'voxel', variant: 'reverse' },
                    { cardId: 'saturn' }, { cardId: 'helios', variant: 'prism' },
                    { cardId: 'astral' },
                ],
            });
            console.log('[Migration] started');
            console.log('[Migration] finished', await session.finished);
        } catch (error) { console.error('[Migration] failed', error); }
    }

    onDestroy(): void {
        this.unsubscribe?.();
        this.opening?.dispose();
        this.openingNode?.destroy();
    }
}
```

以上脚本放在 `assets/scripts/MigrationHost.ts`，其相对导入路径以此位置为准。组件是全屏模态；完成翻牌不自动关闭，可用默认 HUD 退出。不要将 `library/`、`temp/`、`build/` 或源工程场景复制进新工程。资源许可随包位于 `assets/resources/textures/LICENSE-MIT-SimpleMkt.txt`。该接入示例尚待独立工程实际编译和运行验证。
