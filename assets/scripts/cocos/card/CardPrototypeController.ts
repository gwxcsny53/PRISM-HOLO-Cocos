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
import {
    type CardDefinition,
    type CardFoilVariant,
    MOCHI_CARD,
    REPRESENTATIVE_CARDS,
    getCardById,
} from '../../core/card/CardData';
import {
    HOLO_DEBUG_LAYER_MODES,
    type HoloDebugLayerMode,
    cssTiltToCocosEuler,
} from '../../core/card/CardHoloData';
import { CardView } from './CardView';

const { ccclass } = _decorator;

export type CardInspectView = 'front' | 'back' | 'side';

interface CardDebugHook {
    setView: (view: CardInspectView) => void;
    setEuler: (rx: number, ry: number, rz: number) => void;
    selectCard: (cardId: string) => void;
    setVariant: (variant: CardFoilVariant) => void;
    setHoloEnabled: (enabled: boolean) => void;
    setOpticalTilt: (rxDeg: number, ryDeg: number) => void;
    setPoseLinked: (linked: boolean) => void;
    setLayerMode: (mode: HoloDebugLayerMode) => void;
    setAutoSweep: (running: boolean, paused?: boolean) => void;
    setFiveCardStress: (enabled: boolean) => void;
    getStats: () => {
        cardId: string;
        cardName: string;
        rarity: string;
        variant: CardFoilVariant;
        serial: string;
        view: CardInspectView;
        eulerDeg: [number, number, number];
        holoEnabled: boolean;
        poseLinked: boolean;
        layerMode: HoloDebugLayerMode;
        autoSweep: boolean;
        sweepPaused: boolean;
        optRxDeg: number;
        optRyDeg: number;
        px: number;
        py: number;
        hyp: number;
        meshCount: number;
        materialCount: number;
        ownedTextureCount: number;
        sharedTextureCount: number;
        estimatedBytes: number;
        stressCardCount: number;
        drawCalls: number;
        fps: number;
        avgFrameMs: number;
        p50FrameMs: number;
        p95FrameMs: number;
        cpuUpdateMs: number;
        dims: { width: number; height: number; thickness: number; cornerRadius: number };
        charPopZ: number;
    };
}

/**
 * Standalone scene entry controller for `CardPrototype.scene`.
 * Supports switching across 6 representative cards x 3 foil variants, holo layer debugging,
 * optical tilt / pose-linked inspection, Auto Sweep, and optional 5-card stress profiling.
 */
@ccclass('CardPrototypeController')
export class CardPrototypeController extends Component {
    private mainCamera: Camera | null = null;
    private cardRoot: Node | null = null;
    private cardView: CardView | null = null;
    private stressCardViews: CardView[] = [];

    private baseEffectAsset: EffectAsset | null = null;
    private holoEffectAsset: EffectAsset | null = null;
    private readonly charTexCache = new Map<string, Texture2D>();

    private backdropMesh: Mesh | null = null;
    private backdropMat: Material | null = null;
    private backdropTex: Texture2D | null = null;

    private shadowMesh: Mesh | null = null;
    private shadowMat: Material | null = null;
    private shadowTex: Texture2D | null = null;

    private activeCard: CardDefinition = MOCHI_CARD;
    private activeVariant: CardFoilVariant = 'none';
    private holoEnabled = true;
    private poseLinked = false;
    private autoSweep = false;
    private sweepPaused = false;
    private sweepClockSec = 0;
    private optRxDeg = 0;
    private optRyDeg = 0;
    private layerMode: HoloDebugLayerMode = 'composite';
    private currentView: CardInspectView = 'front';
    private currentEuler: [number, number, number] = [0, 0, 0];
    private cardLoadToken = 0;
    private debugDockVisible = true;

    private titleLabel: Label | null = null;
    private subtitleLabel: Label | null = null;
    private holoDockNode: Node | null = null;
    private viewButtons: Map<CardInspectView, Graphics> = new Map();
    private cardButtons: Map<string, Graphics> = new Map();
    private variantButtons: Map<CardFoilVariant, Graphics> = new Map();
    private holoBtnLabel: Label | null = null;
    private poseBtnLabel: Label | null = null;
    private sweepBtnLabel: Label | null = null;
    private pauseBtnLabel: Label | null = null;
    private layerBtnLabel: Label | null = null;
    private dockToggleLabel: Label | null = null;

    private measuredFps = 60;
    private measuredFrameMs = 16.7;
    private cpuUpdateMs = 0;
    private fpsFrames = 0;
    private fpsAccumSec = 0;
    private readonly frameSamplesMs: number[] = [];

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
        this.cardRoot = scene?.getChildByName('CardRoot') ?? scene ?? this.node;
        this.buildStageBackdrop(stageNode);
        this.buildUi();
        this.loadInitialAssets();
        this.registerDebugHook();
    }

    onDestroy(): void {
        this.clearStressCards();
        this.cardView?.destroy();
        this.backdropMesh?.destroy();
        this.backdropMat?.destroy();
        this.backdropTex?.destroy();
        this.shadowMesh?.destroy();
        this.shadowMat?.destroy();
        this.shadowTex?.destroy();
    }

    update(dt: number): void {
        const t0 = performance.now();
        if (this.cardView && this.autoSweep && !this.sweepPaused) {
            this.sweepClockSec += dt;
            // Smooth cycle covering horizontal, vertical, and diagonal combinations
            const ph = this.sweepClockSec * 1.4;
            this.optRyDeg = Math.round(Math.sin(ph) * 22 * 10) / 10;
            this.optRxDeg = Math.round(Math.sin(ph * 0.7 + 0.6) * 20 * 10) / 10;
            this.syncOpticsAndPose();
        }
        this.cpuUpdateMs = performance.now() - t0;

        const dtMs = dt * 1000;
        if (dtMs > 0 && dtMs < 500) {
            this.frameSamplesMs.push(dtMs);
            if (this.frameSamplesMs.length > 90) this.frameSamplesMs.shift();
        }
        this.fpsFrames++;
        this.fpsAccumSec += dt;
        if (this.fpsAccumSec >= 0.35) {
            this.measuredFps = Math.round(this.fpsFrames / this.fpsAccumSec);
            this.measuredFrameMs = (this.fpsAccumSec / this.fpsFrames) * 1000;
            this.fpsFrames = 0;
            this.fpsAccumSec = 0;
            this.refreshUi();
        }
    }

    private loadInitialAssets(): void {
        let baseEff: EffectAsset | null = null;
        let holoEff: EffectAsset | null = null;
        let initCharTex: Texture2D | null = null;

        const tryAssemble = () => {
            if (!baseEff || !holoEff || !initCharTex || this.cardView) return;
            this.baseEffectAsset = baseEff;
            this.holoEffectAsset = holoEff;
            this.cardView = new CardView(this.cardRoot ?? this.node, this.activeCard, {
                baseEffect: baseEff,
                holoEffect: holoEff,
                characterBodyTexture: initCharTex,
            });
            this.setInspectView('front');
            this.syncOpticsAndPose();
            this.refreshUi();
        };

        resources.load('effects/card-base', EffectAsset, (err, asset) => {
            if (err) { console.error('Failed to load effects/card-base:', err); return; }
            baseEff = asset;
            tryAssemble();
        });

        resources.load('effects/card-holo', EffectAsset, (err, asset) => {
            if (err) { console.error('Failed to load effects/card-holo:', err); return; }
            holoEff = asset;
            tryAssemble();
        });

        this.loadCharacterTexture(MOCHI_CARD.character.resourcePath, (tex) => {
            initCharTex = tex;
            tryAssemble();
        });
    }

    private loadCharacterTexture(resourcePath: string, cb: (tex: Texture2D) => void): void {
        const cached = this.charTexCache.get(resourcePath);
        if (cached && cached.isValid) {
            cb(cached);
            return;
        }
        resources.load(resourcePath, Texture2D, (err, asset) => {
            if (err) {
                console.error(`Failed to load texture ${resourcePath}:`, err);
                return;
            }
            this.charTexCache.set(resourcePath, asset);
            cb(asset);
        });
    }

    private selectCard(cardId: string): void {
        const card = getCardById(cardId);
        this.activeCard = card;
        const reqToken = ++this.cardLoadToken;
        this.loadCharacterTexture(card.character.resourcePath, (tex) => {
            // Stale async request guard (`HOLO-10` rule 12)
            if (reqToken !== this.cardLoadToken) return;
            this.cardView?.setCard(card, tex);
            this.refreshUi();
        });
        this.refreshUi();
    }

    private setVariant(variant: CardFoilVariant): void {
        this.activeVariant = variant;
        this.cardView?.setFoilVariant(variant);
        this.refreshUi();
    }

    private setHoloEnabled(enabled: boolean): void {
        this.holoEnabled = enabled;
        this.cardView?.setHoloEnabled(enabled);
        this.refreshUi();
    }

    private setLayerMode(mode: HoloDebugLayerMode): void {
        this.layerMode = mode;
        this.cardView?.setDebugLayerMode(mode);
        this.refreshUi();
    }

    private setOpticalTilt(rxDeg: number, ryDeg: number): void {
        this.optRxDeg = Math.max(-24, Math.min(24, rxDeg));
        this.optRyDeg = Math.max(-24, Math.min(24, ryDeg));
        this.syncOpticsAndPose();
        this.refreshUi();
    }

    private setInspectView(view: CardInspectView): void {
        this.currentView = view;
        if (view === 'front') {
            this.currentEuler = [0, 0, 0];
        } else if (view === 'back') {
            this.currentEuler = [0, 180, 0];
        } else {
            this.currentEuler = [0, 78, 0];
        }
        this.syncOpticsAndPose();
        this.refreshUi();
    }

    private applyEuler(rx: number, ry: number, rz: number): void {
        this.currentEuler = [rx, ry, rz];
        this.cardView?.setEulerAngles(rx, ry, rz);
        this.refreshUi();
    }

    private syncOpticsAndPose(): void {
        if (!this.cardView) return;
        this.cardView.setOpticalTilt(this.optRxDeg, this.optRyDeg);
        if (this.poseLinked && this.currentView === 'front') {
            const e = cssTiltToCocosEuler(this.optRxDeg, this.optRyDeg, 0);
            this.currentEuler = e;
            this.cardView.setEulerAngles(e[0], e[1], e[2]);
        } else {
            this.cardView.setEulerAngles(this.currentEuler[0], this.currentEuler[1], this.currentEuler[2]);
        }
    }

    private setFiveCardStress(enabled: boolean): void {
        this.clearStressCards();
        if (!enabled || !this.baseEffectAsset || !this.holoEffectAsset || !this.cardRoot) {
            return;
        }
        const slots: Array<{ cardId: string; variant: CardFoilVariant; x: number; y: number }> = [
            { cardId: 'blaze', variant: 'none', x: -1.35, y: 0.25 },
            { cardId: 'saturn', variant: 'none', x: -0.68, y: -0.15 },
            { cardId: 'helios', variant: 'prism', x: 0.68, y: -0.15 },
            { cardId: 'astral', variant: 'reverse', x: 1.35, y: 0.25 },
        ];
        const fallbackTex = this.charTexCache.get(this.activeCard.character.resourcePath);
        if (!fallbackTex) return;
        for (const s of slots) {
            const def = getCardById(s.cardId);
            const cv = new CardView(this.cardRoot, def, {
                baseEffect: this.baseEffectAsset,
                holoEffect: this.holoEffectAsset,
                characterBodyTexture: fallbackTex,
            });
            cv.setFoilVariant(s.variant);
            cv.setOpticalTilt(this.optRxDeg, this.optRyDeg);
            cv.root.setPosition(s.x, s.y, -0.35);
            cv.root.setScale(0.55, 0.55, 0.55);
            this.loadCharacterTexture(def.character.resourcePath, (t) => {
                if (cv.root.isValid) cv.setCard(def, t);
            });
            this.stressCardViews.push(cv);
        }
    }

    private clearStressCards(): void {
        for (const cv of this.stressCardViews) {
            cv.destroy();
        }
        this.stressCardViews.length = 0;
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

        // Top-left status & live telemetry HUD
        const topPanel = new Node('TopStatus');
        topPanel.layer = Layers.Enum.UI_2D;
        topPanel.parent = controls;
        topPanel.addComponent(UITransform).setContentSize(620, 58);
        const topW = topPanel.addComponent(Widget);
        topW.isAlignTop = true;
        topW.isAlignLeft = true;
        topW.top = 12;
        topW.left = 18;

        this.titleLabel = this.makeText(topPanel, 'Title', 'PRISM · Mochi', 16, 17);
        this.subtitleLabel = this.makeText(topPanel, 'Subtitle', 'FPS --', -14, 13);

        // Top-right view buttons (Front / Back / Side / Reset + Dock toggle)
        const dock = new Node('CardViewDock');
        dock.layer = Layers.Enum.UI_2D;
        dock.parent = controls;
        dock.addComponent(UITransform).setContentSize(450, 42);
        const dockW = dock.addComponent(Widget);
        const canvasW = this.node.getComponent(UITransform)?.width || 1280;
        if (canvasW >= 780) {
            dockW.isAlignTop = true;
            dockW.isAlignRight = true;
            dockW.top = 12;
            dockW.right = 18;
        } else {
            dockW.isAlignTop = true;
            dockW.isAlignRight = true;
            dockW.top = 56;
            dockW.right = 8;
            dock.setScale(0.72, 0.72, 1);
        }

        const btnDefs: Array<{ id: string; label: string; x: number; view?: CardInspectView; onClick: () => void }> = [
            { id: 'FrontBtn', label: 'Front', x: -176, view: 'front', onClick: () => this.setInspectView('front') },
            { id: 'BackBtn', label: 'Back', x: -88, view: 'back', onClick: () => this.setInspectView('back') },
            { id: 'SideBtn', label: 'Side', x: 0, view: 'side', onClick: () => this.setInspectView('side') },
            { id: 'ResetBtn', label: 'Reset', x: 88, onClick: () => this.setInspectView('front') },
        ];
        for (const def of btnDefs) {
            const { bg } = this.makeButton(dock, def.id, def.x, 0, 80, 32, def.label, def.onClick);
            if (def.view) this.viewButtons.set(def.view, bg);
        }
        const tglBtn = this.makeButton(dock, 'OpticsDockToggleBtn', 176, 0, 84, 32, 'Panel: ON', () => {
            this.debugDockVisible = !this.debugDockVisible;
            if (this.holoDockNode) this.holoDockNode.active = this.debugDockVisible;
            this.refreshUi();
        });
        this.dockToggleLabel = tglBtn.label;

        // Compact bottom-anchored Holo Debug Dock (scaled on mobile so card remains unobstructed)
        const holoDock = new Node('HoloDebugDock');
        this.holoDockNode = holoDock;
        holoDock.layer = Layers.Enum.UI_2D;
        holoDock.parent = controls;
        holoDock.addComponent(UITransform).setContentSize(760, 122);
        const hDockW = holoDock.addComponent(Widget);
        hDockW.isAlignBottom = true;
        hDockW.isAlignHorizontalCenter = true;
        hDockW.bottom = 10;
        if (canvasW < 780) {
            const s = Math.max(0.47, (canvasW - 16) / 760);
            holoDock.setScale(s, s, 1);
        }

        // Row 1: 6 Representative Cards
        const r1Y = 38;
        const cardSpacing = 114;
        const cardStartX = -((REPRESENTATIVE_CARDS.length - 1) * cardSpacing) * 0.5;
        REPRESENTATIVE_CARDS.forEach((c, idx) => {
            const b = this.makeButton(holoDock, `CardBtn_${c.id}`, cardStartX + idx * cardSpacing, r1Y, 104, 30, c.name, () => {
                this.selectCard(c.id);
            });
            this.cardButtons.set(c.id, b.bg);
        });

        // Row 2: 3 Variants + Holo + Pose + Sweep + Pause
        const r2Y = 0;
        const variants: Array<{ v: CardFoilVariant; lbl: string; x: number }> = [
            { v: 'none', lbl: 'None', x: -306 },
            { v: 'reverse', lbl: 'Reverse', x: -220 },
            { v: 'prism', lbl: 'Prism', x: -134 },
        ];
        for (const item of variants) {
            const b = this.makeButton(holoDock, `VarBtn_${item.v}`, item.x, r2Y, 78, 30, item.lbl, () => {
                this.setVariant(item.v);
            });
            this.variantButtons.set(item.v, b.bg);
        }

        this.holoBtnLabel = this.makeButton(holoDock, 'HoloToggleBtn', -36, r2Y, 96, 30, 'Holo: ON', () => {
            this.setHoloEnabled(!this.holoEnabled);
        }).label;

        this.poseBtnLabel = this.makeButton(holoDock, 'PoseToggleBtn', 68, r2Y, 96, 30, 'Pose: Flat', () => {
            this.poseLinked = !this.poseLinked;
            this.syncOpticsAndPose();
            this.refreshUi();
        }).label;

        this.sweepBtnLabel = this.makeButton(holoDock, 'SweepBtn', 176, r2Y, 100, 30, 'Sweep: OFF', () => {
            this.autoSweep = !this.autoSweep;
            if (!this.autoSweep) this.sweepPaused = false;
            this.refreshUi();
        }).label;

        this.pauseBtnLabel = this.makeButton(holoDock, 'SweepPauseBtn', 278, r2Y, 88, 30, 'Pause', () => {
            this.sweepPaused = !this.sweepPaused;
            this.refreshUi();
        }).label;

        // Row 3: Optical RX -/+, Optical RY -/+, Reset Optics, Layer Mode
        const r3Y = -38;
        this.makeButton(holoDock, 'RxMinusBtn', -296, r3Y, 82, 30, 'RX -6', () => {
            this.autoSweep = false;
            this.setOpticalTilt(this.optRxDeg - 6, this.optRyDeg);
        });
        this.makeButton(holoDock, 'RxPlusBtn', -206, r3Y, 82, 30, 'RX +6', () => {
            this.autoSweep = false;
            this.setOpticalTilt(this.optRxDeg + 6, this.optRyDeg);
        });
        this.makeButton(holoDock, 'RyMinusBtn', -116, r3Y, 82, 30, 'RY -6', () => {
            this.autoSweep = false;
            this.setOpticalTilt(this.optRxDeg, this.optRyDeg - 6);
        });
        this.makeButton(holoDock, 'RyPlusBtn', -26, r3Y, 82, 30, 'RY +6', () => {
            this.autoSweep = false;
            this.setOpticalTilt(this.optRxDeg, this.optRyDeg + 6);
        });
        this.makeButton(holoDock, 'ResetOptBtn', 82, r3Y, 114, 30, 'Reset Optics', () => {
            this.autoSweep = false;
            this.sweepPaused = false;
            this.setOpticalTilt(0, 0);
        });
        this.layerBtnLabel = this.makeButton(holoDock, 'LayerModeBtn', 228, r3Y, 150, 30, 'Layer: Composite', () => {
            const idx = HOLO_DEBUG_LAYER_MODES.indexOf(this.layerMode);
            const next = HOLO_DEBUG_LAYER_MODES[(idx + 1) % HOLO_DEBUG_LAYER_MODES.length];
            this.setLayerMode(next);
        }).label;

        this.refreshUi();
    }

    private refreshUi(): void {
        const optics = this.cardView?.getOptics();
        const stats = this.cardView?.getResourceStats();
        const dc = director.root?.device?.numDrawCalls ?? 0;

        if (this.titleLabel) {
            this.titleLabel.string = `PRISM · ${this.activeCard.name} (${this.activeCard.rarityLabel}) | Var: ${this.activeVariant.toUpperCase()} | ${this.activeCard.serial}`;
        }
        if (this.subtitleLabel) {
            const px = optics ? optics.px.toFixed(1) : '50.0';
            const py = optics ? optics.py.toFixed(1) : '50.0';
            const hyp = optics ? optics.hyp.toFixed(2) : '0.00';
            const mCnt = stats?.meshCount ?? 0;
            const matCnt = stats?.materialCount ?? 0;
            const texCnt = (stats?.ownedTextureCount ?? 0) + (stats?.sharedTextureCount ?? 0);
            this.subtitleLabel.string =
                `px:${px} py:${py} hyp:${hyp} | M:${mCnt} Mat:${matCnt} T:${texCnt} DC:${dc} | ${this.measuredFps}fps (${this.measuredFrameMs.toFixed(1)}ms)`;
        }

        for (const [view, bg] of this.viewButtons.entries()) {
            this.paintButtonBg(bg, 80, 32, view === this.currentView);
        }
        for (const [cid, bg] of this.cardButtons.entries()) {
            this.paintButtonBg(bg, 104, 30, cid === this.activeCard.id);
        }
        for (const [v, bg] of this.variantButtons.entries()) {
            this.paintButtonBg(bg, 78, 30, v === this.activeVariant);
        }
        if (this.holoBtnLabel) this.holoBtnLabel.string = this.holoEnabled ? 'Holo: ON' : 'Holo: OFF';
        if (this.poseBtnLabel) this.poseBtnLabel.string = this.poseLinked ? 'Pose: Tilt' : 'Pose: Flat';
        if (this.sweepBtnLabel) this.sweepBtnLabel.string = this.autoSweep ? 'Sweep: ON' : 'Sweep: OFF';
        if (this.pauseBtnLabel) this.pauseBtnLabel.string = this.sweepPaused ? 'Resume' : 'Pause';
        if (this.layerBtnLabel) this.layerBtnLabel.string = `Layer: ${this.layerMode}`;
        if (this.dockToggleLabel) this.dockToggleLabel.string = this.debugDockVisible ? 'Panel: ON' : 'Panel: OFF';
    }

    private makeText(parent: Node, name: string, text: string, y: number, size: number): Label {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.parent = parent;
        node.setPosition(-300, y, 0);
        const ui = node.addComponent(UITransform);
        ui.setContentSize(620, size + 10);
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
        lblNode.addComponent(UITransform).setContentSize(w - 6, h);
        const label = lblNode.addComponent(Label);
        label.string = text;
        label.fontSize = 13;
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
            selectCard: (cardId: string) => this.selectCard(cardId),
            setVariant: (variant: CardFoilVariant) => this.setVariant(variant),
            setHoloEnabled: (enabled: boolean) => this.setHoloEnabled(enabled),
            setOpticalTilt: (rxDeg: number, ryDeg: number) => {
                this.autoSweep = false;
                this.setOpticalTilt(rxDeg, ryDeg);
            },
            setPoseLinked: (linked: boolean) => {
                this.poseLinked = linked;
                this.syncOpticsAndPose();
                this.refreshUi();
            },
            setLayerMode: (mode: HoloDebugLayerMode) => this.setLayerMode(mode),
            setAutoSweep: (running: boolean, paused = false) => {
                this.autoSweep = running;
                this.sweepPaused = paused;
                this.refreshUi();
            },
            setFiveCardStress: (enabled: boolean) => this.setFiveCardStress(enabled),
            getStats: () => {
                const res = this.cardView?.getResourceStats();
                const optics = this.cardView?.getOptics();
                const sorted = this.frameSamplesMs.slice().sort((a, b) => a - b);
                const p50 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.5)] : this.measuredFrameMs;
                const p95 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.95)] : this.measuredFrameMs;
                return {
                    cardId: this.activeCard.id,
                    cardName: this.activeCard.name,
                    rarity: this.activeCard.rarity,
                    variant: this.activeVariant,
                    serial: this.activeCard.serial,
                    view: this.currentView,
                    eulerDeg: this.currentEuler,
                    holoEnabled: this.holoEnabled,
                    poseLinked: this.poseLinked,
                    layerMode: this.layerMode,
                    autoSweep: this.autoSweep,
                    sweepPaused: this.sweepPaused,
                    optRxDeg: this.optRxDeg,
                    optRyDeg: this.optRyDeg,
                    px: Number((optics?.px ?? 50).toFixed(2)),
                    py: Number((optics?.py ?? 50).toFixed(2)),
                    hyp: Number((optics?.hyp ?? 0).toFixed(3)),
                    meshCount: res?.meshCount ?? 0,
                    materialCount: res?.materialCount ?? 0,
                    ownedTextureCount: res?.ownedTextureCount ?? 0,
                    sharedTextureCount: res?.sharedTextureCount ?? 0,
                    estimatedBytes: res?.estimatedTotalBytes ?? 0,
                    stressCardCount: 1 + this.stressCardViews.length,
                    drawCalls: director.root?.device?.numDrawCalls ?? 0,
                    fps: this.measuredFps,
                    avgFrameMs: Number(this.measuredFrameMs.toFixed(2)),
                    p50FrameMs: Number(p50.toFixed(2)),
                    p95FrameMs: Number(p95.toFixed(2)),
                    cpuUpdateMs: Number(this.cpuUpdateMs.toFixed(3)),
                    dims: {
                        width: this.cardView?.dims.width ?? 0,
                        height: this.cardView?.dims.height ?? 0,
                        thickness: this.cardView?.dims.thickness ?? 0,
                        cornerRadius: this.cardView?.dims.cornerRadius ?? 0,
                    },
                    charPopZ: this.cardView?.getCharPopWorldZ() ?? 0,
                };
            },
        };
        (globalThis as unknown as { __PRISM_CARD_DEBUG__?: CardDebugHook }).__PRISM_CARD_DEBUG__ = hook;
    }
}
