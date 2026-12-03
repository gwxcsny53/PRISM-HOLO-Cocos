import {
    _decorator,
    Button,
    Camera,
    Color,
    Component,
    EffectAsset,
    Graphics,
    ImageAsset,
    Label,
    Layers,
    Material,
    Mesh,
    MeshRenderer,
    Node,
    Texture2D,
    UITransform,
    Vec3,
    Widget,
    director,
    resources,
    utils,
} from 'cc';
import { MOCHI_CARD } from '../../core/card/CardData';
import { CardView } from './CardView';

const { ccclass } = _decorator;

export type CardInspectView = 'front' | 'back' | 'side';

interface CardDebugHook {
    setView: (view: CardInspectView) => void;
    setEuler: (rx: number, ry: number, rz: number) => void;
    getStats: () => {
        cardId: string;
        cardName: string;
        rarity: string;
        serial: string;
        view: CardInspectView;
        eulerDeg: [number, number, number];
        meshCount: number;
        drawCalls: number;
        dims: { width: number; height: number; thickness: number; cornerRadius: number };
        charPopZ: number;
    };
}

/**
 * Standalone scene entry controller for `CardPrototype.scene`.
 * Presents Mochi (001/012 Common) with basic Unlit shaders and simple Front/Back/Side/Reset inspection controls.
 */
@ccclass('CardPrototypeController')
export class CardPrototypeController extends Component {
    private mainCamera: Camera | null = null;
    private cardView: CardView | null = null;

    private backdropMesh: Mesh | null = null;
    private backdropMat: Material | null = null;
    private backdropTex: Texture2D | null = null;

    private shadowMesh: Mesh | null = null;
    private shadowMat: Material | null = null;
    private shadowTex: Texture2D | null = null;

    private currentView: CardInspectView = 'front';
    private currentEuler: [number, number, number] = [0, 0, 0];

    private titleLabel: Label | null = null;
    private subtitleLabel: Label | null = null;
    private viewButtons: Map<CardInspectView, Graphics> = new Map();

    start(): void {
        const scene = this.node.scene;
        const camNode = scene?.getChildByName('MainCamera') ?? scene?.getChildByName('Main Camera') ?? null;
        this.mainCamera = camNode?.getComponent(Camera) ?? null;
        if (this.mainCamera) {
            this.mainCamera.node.setPosition(0, -0.08, 4.1);
            this.mainCamera.node.setRotationFromEuler(0, 0, 0);
            this.mainCamera.fov = 45;
            this.mainCamera.near = 0.2;
            this.mainCamera.far = 100;
        }

        const stageNode = scene?.getChildByName('Stage') ?? this.createChildNode(scene ?? this.node, 'Stage');
        this.buildStageBackdrop(stageNode);
        this.buildUi();
        this.loadAssetsAndBuildCard(scene ?? this.node);
        this.registerDebugHook();
    }

    onDestroy(): void {
        this.cardView?.destroy();
        this.backdropMesh?.destroy();
        this.backdropMat?.destroy();
        this.backdropTex?.destroy();
        this.shadowMesh?.destroy();
        this.shadowMat?.destroy();
        this.shadowTex?.destroy();
    }

    private loadAssetsAndBuildCard(sceneRoot: Node): void {
        let baseEffect: EffectAsset | null = null;
        let charBodyTex: Texture2D | null = null;

        const tryAssemble = () => {
            if (!baseEffect || !charBodyTex || this.cardView) return;
            const cardRoot = sceneRoot.getChildByName('CardRoot') ?? sceneRoot;
            this.cardView = new CardView(cardRoot, MOCHI_CARD, {
                baseEffect,
                characterBodyTexture: charBodyTex,
            });
            this.setInspectView('front');
        };

        resourcesLoadEffect('effects/card-base', (asset) => {
            baseEffect = asset;
            tryAssemble();
        });

        resourcesLoadTexture(MOCHI_CARD.character.resourcePath, (asset) => {
            charBodyTex = asset;
            tryAssemble();
        });
    }

    private setInspectView(view: CardInspectView): void {
        this.currentView = view;
        if (view === 'front') {
            this.applyEuler(0, 0, 0);
        } else if (view === 'back') {
            this.applyEuler(0, 180, 0);
        } else {
            this.applyEuler(0, 78, 0);
        }
        this.refreshUi();
    }

    private applyEuler(rx: number, ry: number, rz: number): void {
        this.currentEuler = [rx, ry, rz];
        this.cardView?.setEulerAngles(rx, ry, rz);
        this.refreshUi();
    }

    private buildStageBackdrop(stageNode: Node): void {
        this.backdropTex = this.createBackdropTexture();

        const bgW = 16;
        const bgH = 11;
        this.backdropMesh = utils.MeshUtils.createMesh({
            positions: [
                -bgW * 0.5, +bgH * 0.5, 0,
                -bgW * 0.5, -bgH * 0.5, 0,
                +bgW * 0.5, -bgH * 0.5, 0,
                +bgW * 0.5, +bgH * 0.5, 0,
            ],
            normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
            uvs: [0, 0, 0, 1, 1, 1, 1, 0],
            indices: [0, 1, 2, 0, 2, 3],
            minPos: new Vec3(-bgW * 0.5, -bgH * 0.5, -0.01),
            maxPos: new Vec3(bgW * 0.5, bgH * 0.5, 0.01),
        });
        this.backdropMat = new Material();
        this.backdropMat.initialize({
            effectName: 'builtin-unlit',
            defines: { USE_TEXTURE: true },
        });
        this.backdropMat.setProperty('mainTexture', this.backdropTex);
        this.backdropMat.setProperty('mainColor', Color.WHITE);

        const bgNode = new Node('StageBackdrop3D');
        bgNode.parent = stageNode;
        bgNode.setPosition(0, 0, -5);
        const bgMr = bgNode.addComponent(MeshRenderer);
        bgMr.mesh = this.backdropMesh;
        bgMr.setSharedMaterial(this.backdropMat, 0);
        bgMr.shadowCastingMode = 0;
        bgMr.receiveShadow = 0;

        if (this.mainCamera) {
            this.mainCamera.clearFlags = Camera.ClearFlag.SOLID_COLOR | Camera.ClearFlag.DEPTH | Camera.ClearFlag.STENCIL;
            this.mainCamera.clearColor = new Color(7, 11, 9, 255);
            this.mainCamera.priority = 0;
        }
        const uiCam = this.node.getComponentInChildren(Camera);
        if (uiCam) {
            uiCam.priority = 1073741824;
            uiCam.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
        }

        this.shadowTex = this.createGroundShadowTexture();
        this.shadowMesh = utils.MeshUtils.createMesh({
            positions: [
                -0.68, 0, -0.18,
                -0.68, 0, +0.18,
                +0.68, 0, +0.18,
                +0.68, 0, -0.18,
            ],
            normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
            uvs: [0, 0, 0, 1, 1, 1, 1, 0],
            indices: [0, 1, 2, 0, 2, 3],
            minPos: new Vec3(-0.68, -0.01, -0.18),
            maxPos: new Vec3(0.68, 0.01, 0.18),
        });
        this.shadowMat = new Material();
        this.shadowMat.initialize({
            effectName: 'builtin-unlit',
            technique: 1,
            defines: { USE_TEXTURE: true },
        });
        this.shadowMat.setProperty('mainTexture', this.shadowTex);
        this.shadowMat.setProperty('mainColor', Color.WHITE);

        const shadowNode = new Node('CardGroundShadow');
        shadowNode.parent = stageNode;
        shadowNode.setPosition(0, -0.94, 0);
        const mr = shadowNode.addComponent(MeshRenderer);
        mr.mesh = this.shadowMesh;
        mr.setSharedMaterial(this.shadowMat, 0);
        mr.shadowCastingMode = 0;
        mr.receiveShadow = 0;
    }

    private createBackdropTexture(): Texture2D {
        const w = 512;
        const h = 512;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d')!;

        const g = ctx.createRadialGradient(w * 0.5, h * 0.25, 10, w * 0.5, h * 0.5, w * 0.72);
        g.addColorStop(0.0, 'rgb(30, 42, 36)');
        g.addColorStop(0.55, 'rgb(12, 18, 15)');
        g.addColorStop(1.0, 'rgb(6, 9, 8)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
        for (let i = 0; i < 16; i++) {
            const x = (w / 16) * i;
            ctx.fillRect(x, 0, 2, h);
        }

        const tex = new Texture2D();
        tex.image = new ImageAsset(canvas);
        tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        return tex;
    }

    private createGroundShadowTexture(): Texture2D {
        const w = 256;
        const h = 128;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d')!;
        const g = ctx.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, w * 0.48);
        g.addColorStop(0.0, 'rgba(0, 0, 0, 0.56)');
        g.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
        g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);

        const tex = new Texture2D();
        tex.image = new ImageAsset(canvas);
        tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        return tex;
    }

    private buildUi(): void {
        const controls = new Node('CardPrototypeControls');
        controls.layer = Layers.Enum.UI_2D;
        controls.parent = this.node;
        controls.addComponent(UITransform).setContentSize(1280, 720);
        const ctrlW = controls.addComponent(Widget);
        ctrlW.isAlignTop = ctrlW.isAlignBottom = ctrlW.isAlignLeft = ctrlW.isAlignRight = true;
        ctrlW.top = ctrlW.bottom = ctrlW.left = ctrlW.right = 0;

        // Top-left status header
        const topPanel = new Node('TopStatus');
        topPanel.layer = Layers.Enum.UI_2D;
        topPanel.parent = controls;
        topPanel.addComponent(UITransform).setContentSize(520, 58);
        const topW = topPanel.addComponent(Widget);
        topW.isAlignTop = true;
        topW.isAlignLeft = true;
        topW.top = 14;
        topW.left = 18;

        this.titleLabel = this.makeText(
            topPanel,
            'Title',
            `PRISM · Card Prototype · ${MOCHI_CARD.name} (${MOCHI_CARD.serial})`,
            18,
            18,
        );
        this.subtitleLabel = this.makeText(topPanel, 'Subtitle', 'VIEW: FRONT (0°, 0°, 0°) | MESH: --', -14, 13);

        // Debug view dock (Front / Back / Side / Reset): top-right on desktop, bottom-center on mobile
        const dock = new Node('CardViewDock');
        dock.layer = Layers.Enum.UI_2D;
        dock.parent = controls;
        dock.addComponent(UITransform).setContentSize(372, 42);
        const dockW = dock.addComponent(Widget);
        const canvasW = this.node.getComponent(UITransform)?.width || 1280;
        if (canvasW >= 780) {
            dockW.isAlignTop = true;
            dockW.isAlignRight = true;
            dockW.top = 14;
            dockW.right = 18;
        } else {
            dockW.isAlignBottom = true;
            dockW.isAlignHorizontalCenter = true;
            dockW.bottom = 18;
            const s = Math.max(0.75, (canvasW - 24) / 372);
            dock.setScale(s, s, 1);
        }

        const btnDefs: Array<{ id: string; label: string; x: number; view?: CardInspectView; onClick: () => void }> = [
            { id: 'FrontBtn', label: 'Front', x: -135, view: 'front', onClick: () => this.setInspectView('front') },
            { id: 'BackBtn', label: 'Back', x: -45, view: 'back', onClick: () => this.setInspectView('back') },
            { id: 'SideBtn', label: 'Side', x: 45, view: 'side', onClick: () => this.setInspectView('side') },
            { id: 'ResetBtn', label: 'Reset', x: 135, onClick: () => this.setInspectView('front') },
        ];

        for (const def of btnDefs) {
            const { bg } = this.makeButton(dock, def.id, def.x, 0, 82, 34, def.label, def.onClick);
            if (def.view) {
                this.viewButtons.set(def.view, bg);
            }
        }
        this.refreshUi();
    }

    private refreshUi(): void {
        if (this.subtitleLabel) {
            const [rx, ry, rz] = this.currentEuler;
            const meshes = this.cardView?.getMeshCount() ?? 0;
            this.subtitleLabel.string = `VIEW: ${this.currentView.toUpperCase()} (${rx}°, ${ry}°, ${rz}°) | MESH: ${meshes}`;
        }
        for (const [view, bg] of this.viewButtons.entries()) {
            this.paintButtonBg(bg, 82, 34, view === this.currentView);
        }
    }

    private makeText(parent: Node, name: string, text: string, y: number, size: number): Label {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.parent = parent;
        node.setPosition(-250, y, 0);
        const ui = node.addComponent(UITransform);
        ui.setContentSize(520, size + 10);
        ui.setAnchorPoint(0, 0.5);
        const label = node.addComponent(Label);
        label.string = text;
        label.fontSize = size;
        label.lineHeight = size + 4;
        label.horizontalAlign = Label.HorizontalAlign.LEFT;
        label.color = Color.WHITE;
        return label;
    }

    private makeButton(
        parent: Node,
        name: string,
        x: number,
        y: number,
        w: number,
        h: number,
        text: string,
        onClick: () => void,
    ): { node: Node; bg: Graphics; label: Label } {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.parent = parent;
        node.setPosition(x, y, 0);
        node.addComponent(UITransform).setContentSize(w, h);
        const bg = node.addComponent(Graphics);
        this.paintButtonBg(bg, w, h, false);
        node.addComponent(Button);
        node.on(Button.EventType.CLICK, onClick, this);

        const lblNode = new Node(`${name}_Label`);
        lblNode.layer = Layers.Enum.UI_2D;
        lblNode.parent = node;
        lblNode.addComponent(UITransform).setContentSize(w - 8, h);
        const label = lblNode.addComponent(Label);
        label.string = text;
        label.fontSize = 14;
        label.lineHeight = 16;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.color = Color.WHITE;

        return { node, bg, label };
    }

    private paintButtonBg(g: Graphics, w: number, h: number, active: boolean): void {
        g.clear();
        g.fillColor = active ? new Color(36, 132, 78, 235) : new Color(22, 28, 25, 210);
        g.strokeColor = active ? new Color(116, 236, 168, 255) : new Color(255, 255, 255, 70);
        g.lineWidth = 1.5;
        g.roundRect(-w * 0.5, -h * 0.5, w, h, 8);
        g.fill();
        g.stroke();
    }

    private createChildNode(parent: Node, name: string): Node {
        const n = new Node(name);
        n.parent = parent;
        return n;
    }

    private registerDebugHook(): void {
        const hook: CardDebugHook = {
            setView: (view: CardInspectView) => this.setInspectView(view),
            setEuler: (rx: number, ry: number, rz: number) => this.applyEuler(rx, ry, rz),
            getStats: () => ({
                cardId: MOCHI_CARD.id,
                cardName: MOCHI_CARD.name,
                rarity: MOCHI_CARD.rarity,
                serial: MOCHI_CARD.serial,
                view: this.currentView,
                eulerDeg: this.currentEuler,
                meshCount: this.cardView?.getMeshCount() ?? 0,
                drawCalls: director.root?.device?.numDrawCalls ?? 0,
                dims: {
                    width: this.cardView?.dims.width ?? 0,
                    height: this.cardView?.dims.height ?? 0,
                    thickness: this.cardView?.dims.thickness ?? 0,
                    cornerRadius: this.cardView?.dims.cornerRadius ?? 0,
                },
                charPopZ: this.cardView?.getCharPopWorldZ() ?? 0,
            }),
        };
        (globalThis as unknown as { __PRISM_CARD_DEBUG__?: CardDebugHook }).__PRISM_CARD_DEBUG__ = hook;
    }
}

function resourcesLoadEffect(path: string, cb: (asset: EffectAsset) => void): void {
    resources.load(path, EffectAsset, (err, asset) => {
        if (err) {
            console.error(`Failed to load effect ${path}:`, err);
            return;
        }
        cb(asset);
    });
}

function resourcesLoadTexture(path: string, cb: (asset: Texture2D) => void): void {
    resources.load(path, Texture2D, (err, asset) => {
        if (err) {
            console.error(`Failed to load texture ${path}:`, err);
            return;
        }
        cb(asset);
    });
}
