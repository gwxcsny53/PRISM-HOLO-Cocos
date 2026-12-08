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
    Mat4,
    Material,
    Mesh,
    MeshRenderer,
    Node,
    Texture2D,
    UITransform,
    Vec2,
    Vec3,
    Widget,
    director,
    game,
    geometry,
    resources,
    utils,
} from 'cc';
import {
    CARD_POOL,
    type CardDefinition,
    type CardFoilVariant,
    ORBIT_CARD,
    resolveFullArtResourcePath,
} from '../../core/card/CardData';
import { findCardById, requireCardById } from '../../core/card/CardCatalog';
import {
    HOLO_DEBUG_LAYER_MODES,
    type HoloDebugLayerMode,
    cssTiltToCocosEuler,
} from '../../core/card/CardHoloData';
import {
    CardInteractionController,
    type CardPointerEventInput,
    type StableCardHoverLayout,
    isLocalCardPointHit,
} from '../../core/card/CardInteractionController';
import {
    type CardMotionFrame,
    CardMotionController,
    type CardViewportMetrics,
} from '../../core/card/CardMotionController';
import { CardPrintBuilder } from './CardPrintBuilder';
import { CardView } from './CardView';

const { ccclass } = _decorator;

export type CardInspectView = 'front' | 'back' | 'side';
export type CardPrototypeMode = 'formal' | 'material-debug';
export type CustomAssetTestMode = 'normal' | 'unrigged' | 'full-art' | 'missing-asset';

const CARDS_PER_PAGE = 6;

interface UiTargetRef {
    node: Node;
    ui: UITransform;
}

interface CardDebugHook {
    // S2.3.2 compatibility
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
    // S2.3.3 extensions
    setInteractionMode: (mode: CardPrototypeMode) => void;
    setReducedMotion: (enabled: boolean) => void;
    setTimeScale: (scale: number) => void;
    advanceTime: (dtSec: number) => void;
    resetCard: () => void;
    triggerReveal: () => boolean;
    getMotionState: () => Record<string, unknown>;
    getCardScreenBounds: () => {
        left: number;
        right: number;
        top: number;
        bottom: number;
        width: number;
        height: number;
        centerX: number;
        centerY: number;
        fanWidth: number;
        fanHeight: number;
        fanCenterX: number;
        fanCenterY: number;
    } | null;
    getStats: () => Record<string, unknown>;
    // S3.1 catalog, custom asset & cache verification extensions
    getCatalogIds: () => string[];
    getPage: () => number;
    setPage: (page: number) => void;
    setCustomAssetMode: (mode: CustomAssetTestMode) => void;
    setCacheSoftLimit: (maxEntries: number) => number;
    getCacheStats: () => ReturnType<typeof CardPrintBuilder.getDetailedCacheStats>;
    getActiveCardInfo: () => Record<string, unknown>;
}

/**
 * Scene controller for `CardPrototype.scene`:
 * Defaults to **Formal Interactive Mode** (`Orbit` Holo Rare, unrevealed, real mouse/touch/keyboard interaction)
 * while preserving full S2.3.2 Material Debug controls behind the `Debug: OFF/ON` toggle.
 */
@ccclass('CardPrototypeController')
export class CardPrototypeController extends Component {
    private mainCamera: Camera | null = null;
    private cardRoot: Node | null = null;
    private cardView: CardView | null = null;
    private stressCardViews: CardView[] = [];
    private groundShadowNode: Node | null = null;

    private baseEffectAsset: EffectAsset | null = null;
    private holoEffectAsset: EffectAsset | null = null;
    private charEffectAsset: EffectAsset | null = null;
    private backEffectAsset: EffectAsset | null = null;
    private auraEffectAsset: EffectAsset | null = null;
    private readonly charTexCache = new Map<string, Texture2D>();
    private readonly inflightTexLoads = new Map<string, Array<(tex: Texture2D | null) => void>>();
    private testFullArtTex: Texture2D | null = null;
    private customAssetMode: CustomAssetTestMode = 'normal';
    private currentPage = 0;
    private lastLoadError: string | null = null;
    private lastTextureLoadMs = 0;

    private backdropMesh: Mesh | null = null;
    private backdropMat: Material | null = null;
    private backdropTex: Texture2D | null = null;

    private shadowMesh: Mesh | null = null;
    private shadowMat: Material | null = null;
    private shadowTex: Texture2D | null = null;

    // Default Orbit (`saturn`, Holo Rare) unrevealed for formal S2.3.3 testing
    private activeCard: CardDefinition = ORBIT_CARD;
    private activeVariant: CardFoilVariant = 'none';
    private mode: CardPrototypeMode = 'formal';
    private reducedMotion = false;
    private timeScale = 1;

    private readonly motion = new CardMotionController(ORBIT_CARD);
    private readonly interaction = new CardInteractionController();
    private lastFrame: CardMotionFrame | null = null;
    private onRevealCount = 0;
    private onRevealSettledCount = 0;
    private cardHasFocus = true;
    private uiFocused = false;

    // Material Debug Mode states (isolated from formal mode)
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
    private stressToken = 0;
    private isDestroyed = false;

    // UI nodes & labels
    private titleLabel: Label | null = null;
    private subtitleLabel: Label | null = null;
    private formalDockNode: Node | null = null;
    private debugDockNode: Node | null = null;
    private debugTopBarNode: Node | null = null;
    private modeToggleLabel: Label | null = null;
    private reducedBtnLabel: Label | null = null;
    private viewButtons: Map<CardInspectView, Graphics> = new Map();
    private formalSlotButtons: Array<{ node: Node; bg: Graphics; label: Label }> = [];
    private dbgSlotButtons: Array<{ node: Node; bg: Graphics; label: Label }> = [];
    private formalPageLabel: Label | null = null;
    private variantButtons: Map<CardFoilVariant, Graphics> = new Map();
    private holoBtnLabel: Label | null = null;
    private poseBtnLabel: Label | null = null;
    private sweepBtnLabel: Label | null = null;
    private pauseBtnLabel: Label | null = null;
    private layerBtnLabel: Label | null = null;
    private readonly interactiveUiTargets: UiTargetRef[] = [];

    // Telemetry
    private measuredFps = 60;
    private measuredFrameMs = 16.7;
    private cpuUpdateMs = 0;
    private fpsFrames = 0;
    private fpsAccumSec = 0;
    private readonly frameSamplesMs: number[] = [];

    // Scratch math objects (zero per-frame allocations)
    private readonly tmpRay = new geometry.Ray();
    private readonly tmpInvWorld = new Mat4();
    private readonly tmpLocalO = new Vec3();
    private readonly tmpLocalD = new Vec3();
    private readonly tmpVec2 = new Vec2();
    private readonly tmpCornerLocal = new Vec3();
    private readonly tmpCornerWorld = new Vec3();
    private readonly tmpCornerScreen = new Vec3();
    private readonly tmpViewport: CardViewportMetrics = {
        viewportWidthCss: 1280,
        viewportHeightCss: 720,
        referenceCardWidthCss: 245,
        cardWorldWidth: 1.1592,
        cameraDistanceZ: 4.1,
        zoomSafeScaleMultiplier: 1,
    };
    private readonly tmpHoverLayout: StableCardHoverLayout = {
        viewportLeftCss: 0,
        viewportTopCss: 0,
        viewportWidthCss: 1280,
        viewportHeightCss: 720,
        referenceCardWidthCss: 245,
        fanCenterClientX: 640,
        fanCenterClientY: 360,
        fanWidthCss: 245,
        fanHeightCss: 343,
        fanRzDeg: 0,
        zoomCenterClientX: 640,
        zoomCenterClientY: 331,
        zoomWidthCss: 338,
        zoomHeightCss: 473,
    };

    private webEventsBound = false;

    start(): void {
        CardPrintBuilder.acquireSharedScope();
        const initIdx = CARD_POOL.findIndex((c) => c.id === this.activeCard.id);
        this.currentPage = initIdx >= 0 ? Math.floor(initIdx / CARDS_PER_PAGE) : 0;
        if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
            this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        }
        this.motion.setCallbacks({
            onCardRevealed: () => {
                this.onRevealCount++;
                this.refreshUi();
            },
            onRevealAnimationSettled: () => {
                this.onRevealSettledCount++;
                this.refreshUi();
            },
        });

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
        this.bindWebInputs();
        this.loadInitialAssets();
        this.registerDebugHook();
    }

    onDestroy(): void {
        if (this.isDestroyed) return;
        this.isDestroyed = true;
        this.cardLoadToken++;
        this.stressToken++;
        this.unbindWebInputs();
        this.interaction.reset(this.motion);
        this.motion.cancelAutoFlip();
        this.clearStressCards();
        this.cardView?.destroy();
        this.cardView = null;
        this.inflightTexLoads.clear();

        if (this.testFullArtTex && this.testFullArtTex.isValid) {
            this.testFullArtTex.destroy();
        }
        this.testFullArtTex = null;

        this.backdropMesh?.destroy();
        this.backdropMat?.destroy();
        this.backdropTex?.destroy();
        this.shadowMesh?.destroy();
        this.shadowMat?.destroy();
        this.shadowTex?.destroy();

        CardPrintBuilder.releaseSharedScope();

        const g = globalThis as unknown as { __PRISM_CARD_DEBUG__?: CardDebugHook };
        if (g.__PRISM_CARD_DEBUG__) {
            delete g.__PRISM_CARD_DEBUG__;
        }
    }

    onDisable(): void {
        this.interaction.reset(this.motion);
    }

    update(dt: number): void {
        if (this.isDestroyed) return;
        const t0 = performance.now();

        if (this.cardView) {
            if (this.mode === 'formal') {
                this.updateMetrics(this.tmpViewport, this.tmpHoverLayout);
                const scaledDt = Math.max(0, dt) * this.timeScale;
                const frame = this.motion.step(scaledDt, this.tmpViewport);
                this.lastFrame = frame;
                this.cardView.applyMotionFrame(frame);
                this.updateGroundShadow(frame);
            } else if (this.autoSweep && !this.sweepPaused) {
                this.sweepClockSec += dt;
                const ph = this.sweepClockSec * 1.4;
                this.optRyDeg = Math.round(Math.sin(ph) * 22 * 10) / 10;
                this.optRxDeg = Math.round(Math.sin(ph * 0.7 + 0.6) * 20 * 10) / 10;
                this.syncMaterialDebugPose();
            }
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

    private updateGroundShadow(frame: CardMotionFrame): void {
        if (!this.groundShadowNode) return;
        this.groundShadowNode.setPosition(frame.worldPosition[0], -0.94 + frame.worldPosition[1] * 0.15, 0);
        const s = Math.max(0.65, 1.0 - frame.worldPosition[1] * 0.22) * frame.worldScale;
        this.groundShadowNode.setScale(s, 1, s);
    }

    private loadInitialAssets(): void {
        let baseEff: EffectAsset | null = null;
        let holoEff: EffectAsset | null = null;
        let charEff: EffectAsset | null = null;
        let backEff: EffectAsset | null = null;
        let auraEff: EffectAsset | null = null;
        let initCharTex: Texture2D | null = null;
        let doneCount = 0;
        const loadToken = ++this.cardLoadToken;

        const tryAssemble = () => {
            if (this.isDestroyed || loadToken !== this.cardLoadToken || this.cardView) return;
            if (!baseEff || !initCharTex || doneCount < 6) return;

            this.baseEffectAsset = baseEff;
            this.holoEffectAsset = holoEff;
            this.charEffectAsset = charEff;
            this.backEffectAsset = backEff;
            this.auraEffectAsset = auraEff;

            this.cardView = new CardView(this.cardRoot ?? this.node, this.activeCard, {
                baseEffect: baseEff,
                holoEffect: holoEff,
                charEffect: charEff,
                backEffect: backEff,
                auraEffect: auraEff,
                characterBodyTexture: initCharTex,
                useSharedPrintCache: true,
            });
            this.resetInteractiveCard();
        };

        const markOne = () => {
            doneCount++;
            tryAssemble();
        };

        resources.load('effects/card-base', EffectAsset, (err, asset) => {
            if (this.isDestroyed) return;
            if (err) { console.error('Failed to load effects/card-base:', err); return; }
            baseEff = asset;
            markOne();
        });
        resources.load('effects/card-holo', EffectAsset, (err, asset) => {
            if (this.isDestroyed) return;
            if (err) console.error('Failed to load effects/card-holo:', err);
            else holoEff = asset;
            markOne();
        });
        resources.load('effects/card-character', EffectAsset, (err, asset) => {
            if (this.isDestroyed) return;
            if (err) console.error('Failed to load effects/card-character:', err);
            else charEff = asset;
            markOne();
        });
        resources.load('effects/card-back', EffectAsset, (err, asset) => {
            if (this.isDestroyed) return;
            if (err) console.error('Failed to load effects/card-back:', err);
            else backEff = asset;
            markOne();
        });
        resources.load('effects/card-aura', EffectAsset, (err, asset) => {
            if (this.isDestroyed) return;
            if (err) console.error('Failed to load effects/card-aura:', err);
            else auraEff = asset;
            markOne();
        });
        this.loadCharacterTexture(this.activeCard.character.resourcePath, (tex) => {
            if (this.isDestroyed) return;
            initCharTex = tex;
            markOne();
        });
    }

    private loadTextureResource(resourcePath: string, cb: (tex: Texture2D | null) => void): void {
        const cached = this.charTexCache.get(resourcePath);
        if (cached && cached.isValid) {
            this.lastTextureLoadMs = 0;
            cb(cached);
            return;
        }
        const existingWaiters = this.inflightTexLoads.get(resourcePath);
        if (existingWaiters) {
            existingWaiters.push(cb);
            return;
        }
        const waiters: Array<(tex: Texture2D | null) => void> = [cb];
        this.inflightTexLoads.set(resourcePath, waiters);
        const loadT0 = performance.now();
        resources.load(resourcePath, Texture2D, (err, asset) => {
            const elapsed = performance.now() - loadT0;
            const callbacks = this.inflightTexLoads.get(resourcePath) ?? waiters;
            this.inflightTexLoads.delete(resourcePath);
            if (this.isDestroyed) return;
            if (err || !asset) {
                this.lastLoadError = `Failed to load texture ${resourcePath}: ${String(err ?? 'null asset')}`;
                console.error(`[CardPrototypeController] ${this.lastLoadError}`);
                this.lastTextureLoadMs = elapsed;
                for (const fn of callbacks) fn(null);
                return;
            }
            this.lastLoadError = null;
            this.lastTextureLoadMs = elapsed;
            this.charTexCache.set(resourcePath, asset);
            for (const fn of callbacks) fn(asset);
        });
    }

    private loadCharacterTexture(resourcePath: string, cb: (tex: Texture2D) => void): void {
        this.loadTextureResource(resourcePath, (tex) => {
            if (this.isDestroyed) return;
            if (tex && tex.isValid) {
                cb(tex);
                return;
            }
            cb(CardPrintBuilder.getSharedMissingPlaceholderTexture());
        });
    }

    private getTotalPages(): number {
        return Math.max(1, Math.ceil(CARD_POOL.length / CARDS_PER_PAGE));
    }

    private setPage(page: number): void {
        const total = this.getTotalPages();
        const next = ((Math.floor(page) % total) + total) % total;
        if (next === this.currentPage) return;
        this.currentPage = next;
        this.refreshUi();
    }

    private buildEffectiveCardDefinition(): {
        card: CardDefinition;
        fullArtTex: Texture2D | null;
    } {
        if (this.customAssetMode === 'unrigged') {
            return {
                card: {
                    ...this.activeCard,
                    character: {
                        resourcePath: this.activeCard.character.resourcePath,
                        image: this.activeCard.character.image,
                        rigged: false,
                    },
                },
                fullArtTex: null,
            };
        }
        if (this.customAssetMode === 'full-art') {
            if (!this.testFullArtTex || !this.testFullArtTex.isValid) {
                this.testFullArtTex = CardPrintBuilder.createTestFullArtGeometricTexture();
            }
            return {
                card: {
                    ...this.activeCard,
                    fullArtImage: 'assets/test/geometric-cover.png',
                    fullArtResourcePath: 'test/geometric-cover',
                },
                fullArtTex: this.testFullArtTex,
            };
        }
        if (this.customAssetMode === 'missing-asset') {
            return {
                card: {
                    ...this.activeCard,
                    character: {
                        ...this.activeCard.character,
                        resourcePath: 'textures/cards/__missing_test__/texture',
                        image: 'assets/characters/__missing_test__.png',
                    },
                },
                fullArtTex: null,
            };
        }
        const fullPath = resolveFullArtResourcePath(this.activeCard);
        return {
            card: this.activeCard,
            fullArtTex: fullPath ? this.charTexCache.get(fullPath) ?? null : null,
        };
    }

    private applyEffectiveActiveCard(): void {
        const { card: effectiveCard, fullArtTex } = this.buildEffectiveCardDefinition();
        const reqToken = ++this.cardLoadToken;
        this.interaction.reset(this.motion);
        this.motion.cancelAutoFlip();

        this.loadCharacterTexture(effectiveCard.character.resourcePath, (tex) => {
            if (this.isDestroyed || reqToken !== this.cardLoadToken) return;
            this.cardView?.setCard(effectiveCard, tex, undefined, fullArtTex);
            if (this.mode === 'formal') {
                this.resetInteractiveCard(effectiveCard);
            } else {
                this.cardView?.setMaterialDebugPresentation();
                this.syncMaterialDebugPose();
                this.refreshUi();
            }
        });
        this.refreshUi();
    }

    private setCustomAssetMode(mode: CustomAssetTestMode): void {
        if (this.customAssetMode === mode) return;
        this.customAssetMode = mode;
        this.applyEffectiveActiveCard();
    }

    private resetInteractiveCard(cardOverride?: CardDefinition): void {
        const card = cardOverride ?? this.buildEffectiveCardDefinition().card;
        this.interaction.reset(this.motion);
        this.onRevealCount = 0;
        this.onRevealSettledCount = 0;
        this.motion.resetForCard(card, {
            variant: this.activeVariant,
            reducedMotion: this.reducedMotion,
            slotIndex: 0,
            cardIdx: 0,
            settled: true,
        });
        if (this.cardView && this.mode === 'formal') {
            this.updateMetrics(this.tmpViewport, this.tmpHoverLayout);
            const frame = this.motion.step(0, this.tmpViewport);
            this.lastFrame = frame;
            this.cardView.applyMotionFrame(frame);
            this.updateGroundShadow(frame);
        }
        this.refreshUi();
    }

    private selectCard(cardId: string): void {
        const card = findCardById(cardId);
        if (!card) {
            console.error(`[CardPrototypeController] Unknown cardId "${cardId}"; refusing silent fallback.`);
            return;
        }
        this.activeCard = card;
        this.customAssetMode = 'normal';
        const idx = CARD_POOL.indexOf(card);
        if (idx >= 0) {
            this.currentPage = Math.floor(idx / CARDS_PER_PAGE);
        }
        this.applyEffectiveActiveCard();
    }

    private setVariant(variant: CardFoilVariant): void {
        this.activeVariant = variant;
        const { fullArtTex } = this.buildEffectiveCardDefinition();
        this.cardView?.setFoilVariant(variant, fullArtTex);
        if (this.mode === 'formal') {
            this.resetInteractiveCard();
        } else {
            this.refreshUi();
        }
    }

    private setInteractionMode(nextMode: CardPrototypeMode): void {
        if (this.mode === nextMode) return;
        this.mode = nextMode;
        this.interaction.reset(this.motion);
        this.autoSweep = false;
        this.sweepPaused = false;

        if (nextMode === 'material-debug') {
            this.motion.setPaused(true);
            this.cardView?.setMaterialDebugPresentation();
            this.setInspectView('front');
        } else {
            this.motion.setPaused(false);
            this.clearStressCards();
            this.cardView?.setHoloEnabled(true);
            this.cardView?.setDebugLayerMode('composite');
            this.holoEnabled = true;
            this.layerMode = 'composite';
            this.resetInteractiveCard();
        }
        this.refreshUi();
    }

    private enterMaterialDebug(): void {
        if (this.mode !== 'material-debug') {
            this.setInteractionMode('material-debug');
        }
    }

    private setReducedMotion(enabled: boolean): void {
        this.reducedMotion = enabled;
        this.motion.setReducedMotion(enabled);
        this.refreshUi();
    }

    private setHoloEnabled(enabled: boolean): void {
        this.enterMaterialDebug();
        this.holoEnabled = enabled;
        this.cardView?.setHoloEnabled(enabled);
        this.refreshUi();
    }

    private setLayerMode(mode: HoloDebugLayerMode): void {
        this.enterMaterialDebug();
        this.layerMode = mode;
        this.cardView?.setDebugLayerMode(mode);
        this.refreshUi();
    }

    private setOpticalTilt(rxDeg: number, ryDeg: number): void {
        this.enterMaterialDebug();
        this.optRxDeg = Math.max(-24, Math.min(24, rxDeg));
        this.optRyDeg = Math.max(-24, Math.min(24, ryDeg));
        this.syncMaterialDebugPose();
        this.refreshUi();
    }

    private setInspectView(view: CardInspectView): void {
        this.enterMaterialDebug();
        this.currentView = view;
        if (view === 'front') this.currentEuler = [0, 0, 0];
        else if (view === 'back') this.currentEuler = [0, 180, 0];
        else this.currentEuler = [0, 78, 0];
        this.syncMaterialDebugPose();
        this.refreshUi();
    }

    private applyEuler(rx: number, ry: number, rz: number): void {
        this.enterMaterialDebug();
        this.currentEuler = [rx, ry, rz];
        this.cardView?.setEulerAngles(rx, ry, rz);
        this.refreshUi();
    }

    private syncMaterialDebugPose(): void {
        if (!this.cardView || this.mode !== 'material-debug') return;
        this.cardView.setMaterialDebugPresentation();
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
        const myToken = ++this.stressToken;
        if (!enabled || !this.baseEffectAsset || !this.holoEffectAsset || !this.cardRoot || this.isDestroyed) {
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
            const def = requireCardById(s.cardId);
            const cv = new CardView(this.cardRoot, def, {
                baseEffect: this.baseEffectAsset,
                holoEffect: this.holoEffectAsset,
                charEffect: this.charEffectAsset,
                backEffect: this.backEffectAsset,
                auraEffect: this.auraEffectAsset,
                characterBodyTexture: fallbackTex,
                useSharedPrintCache: true,
            });
            cv.setFoilVariant(s.variant);
            cv.setMaterialDebugPresentation();
            cv.setOpticalTilt(this.optRxDeg, this.optRyDeg);
            cv.root.setPosition(s.x, s.y, -0.35);
            cv.root.setScale(0.55, 0.55, 0.55);
            this.loadCharacterTexture(def.character.resourcePath, (t) => {
                if (this.isDestroyed || myToken !== this.stressToken || !cv.root.isValid) return;
                cv.setCard(def, t);
            });
            this.stressCardViews.push(cv);
        }
    }

    private clearStressCards(): void {
        this.stressToken++;
        for (const cv of this.stressCardViews) {
            cv.destroy();
        }
        this.stressCardViews.length = 0;
    }

    /* ---------- Coordinate Mapping & Strict 3D Hit Test ---------- */

    private updateMetrics(vpOut: CardViewportMetrics, hoverOut: StableCardHoverLayout): {
        rectLeft: number;
        rectTop: number;
        rectWidth: number;
        rectHeight: number;
    } {
        const rect = game.canvas?.getBoundingClientRect();
        const rectLeft = rect?.left ?? 0;
        const rectTop = rect?.top ?? 0;
        const rectWidth = Math.max(1, rect?.width ?? 1280);
        const rectHeight = Math.max(1, rect?.height ?? 720);

        const camZ = this.mainCamera?.node.position.z ?? 4.1;
        const fovRad = ((this.mainCamera?.fov ?? 45) * Math.PI) / 180;
        const visibleWorldH = 2 * camZ * Math.tan(fovRad * 0.5);
        const pxToWorld = visibleWorldH / rectHeight;
        const cardWWorld = this.cardView?.dims.width ?? 1.1592;
        const baseCardWCss = cardWWorld / pxToWorld;

        // Check viewport safe-area zoom clamp (`CARD-INT-10`, preserves exact core formula & avoids edge clipping)
        const rawZoomScale = Math.min(1.32, (rectWidth * 0.78) / Math.max(1, baseCardWCss));
        const perspZoom = 1400 / (1400 - 260);
        const rawProjW = baseCardWCss * rawZoomScale * perspZoom;
        const rawProjH = rawProjW * 1.4;
        const safeW = rectWidth * 0.88;
        const safeH = rectHeight * 0.76;
        const zoomSafeMul = Math.min(1, safeW / Math.max(1, rawProjW), safeH / Math.max(1, rawProjH));

        vpOut.viewportWidthCss = rectWidth;
        vpOut.viewportHeightCss = rectHeight;
        vpOut.referenceCardWidthCss = baseCardWCss;
        vpOut.cardWorldWidth = cardWWorld;
        vpOut.cameraDistanceZ = camZ;
        vpOut.zoomSafeScaleMultiplier = zoomSafeMul;

        // Baseline fan center on screen via live camera projection (`fan = 0,0,0`)
        let fanCenterClientX = rectLeft + rectWidth * 0.5;
        let fanCenterClientY = rectTop + rectHeight * 0.5;
        let zoomCenterClientX = rectLeft + rectWidth * 0.5;
        let zoomCenterClientY = rectTop + rectHeight * 0.46;
        if (this.mainCamera) {
            const camW = this.mainCamera.camera?.width || rectWidth;
            const camH = this.mainCamera.camera?.height || rectHeight;
            this.tmpCornerLocal.set(0, 0, 0);
            this.mainCamera.worldToScreen(this.tmpCornerLocal, this.tmpCornerScreen);
            fanCenterClientX = rectLeft + (this.tmpCornerScreen.x / camW) * rectWidth;
            fanCenterClientY = rectTop + (1 - this.tmpCornerScreen.y / camH) * rectHeight;

            const zoomYWorld = (rectHeight * 0.04) * (cardWWorld / Math.max(1, baseCardWCss));
            const zoomZWorld = camZ * (260 / 1400);
            this.tmpCornerLocal.set(0, zoomYWorld, zoomZWorld);
            this.mainCamera.worldToScreen(this.tmpCornerLocal, this.tmpCornerScreen);
            zoomCenterClientX = rectLeft + (this.tmpCornerScreen.x / camW) * rectWidth;
            zoomCenterClientY = rectTop + (1 - this.tmpCornerScreen.y / camH) * rectHeight;
        }

        const fanPersp = 1400 / Math.max(120, 1400 - this.motion.fan.z);
        const fanW = baseCardWCss * this.motion.fan.s * fanPersp;
        const zoomW = rawProjW * zoomSafeMul;

        hoverOut.viewportLeftCss = rectLeft;
        hoverOut.viewportTopCss = rectTop;
        hoverOut.viewportWidthCss = rectWidth;
        hoverOut.viewportHeightCss = rectHeight;
        hoverOut.referenceCardWidthCss = baseCardWCss;
        hoverOut.fanCenterClientX = fanCenterClientX + this.motion.fan.x * fanPersp;
        hoverOut.fanCenterClientY = fanCenterClientY + this.motion.fan.y * fanPersp;
        hoverOut.fanWidthCss = fanW;
        hoverOut.fanHeightCss = fanW * 1.4;
        hoverOut.fanRzDeg = this.motion.fan.rz;
        hoverOut.zoomCenterClientX = zoomCenterClientX;
        hoverOut.zoomCenterClientY = zoomCenterClientY;
        hoverOut.zoomWidthCss = zoomW;
        hoverOut.zoomHeightCss = zoomW * 1.4;

        return { rectLeft, rectTop, rectWidth, rectHeight };
    }

    /**
     * Exact 3D ray-plane strict rounded-rectangle hit test against the card's own front/back XY plane
     * (`pad = 0`, excludes back suspense aura & extruded character Z overhang).
     */
    private hitTestCardStrict3D(clientX: number, clientY: number): boolean {
        if (!this.cardView || !this.mainCamera) return false;
        const rect = game.canvas?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return false;

        const u = (clientX - rect.left) / rect.width;
        const vTopDown = (clientY - rect.top) / rect.height;
        if (u < 0 || u > 1 || vTopDown < 0 || vTopDown > 1) return false;

        const camW = this.mainCamera.camera?.width || rect.width;
        const camH = this.mainCamera.camera?.height || rect.height;
        this.mainCamera.screenPointToRay(u * camW, (1 - vTopDown) * camH, this.tmpRay);

        Mat4.invert(this.tmpInvWorld, this.cardView.root.worldMatrix);
        Vec3.transformMat4(this.tmpLocalO, this.tmpRay.o, this.tmpInvWorld);
        Vec3.transformMat4Normal(this.tmpLocalD, this.tmpRay.d, this.tmpInvWorld);

        if (Math.abs(this.tmpLocalD.z) < 1e-6) return false;
        const t = (0 - this.tmpLocalO.z) / this.tmpLocalD.z;
        if (t <= 0) return false;

        const hx = this.tmpLocalO.x + this.tmpLocalD.x * t;
        const hy = this.tmpLocalO.y + this.tmpLocalD.y * t;
        return isLocalCardPointHit(hx, hy, this.cardView.dims);
    }

    private isClientPointOverUi(clientX: number, clientY: number): boolean {
        const rect = game.canvas?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return false;
        const uiTrans = this.node.getComponent(UITransform);
        const uiW = uiTrans?.width || 1280;
        const uiH = uiTrans?.height || 720;
        const uiX = ((clientX - rect.left) / rect.width) * uiW;
        const uiY = (1 - (clientY - rect.top) / rect.height) * uiH;
        this.tmpVec2.set(uiX, uiY);

        for (let i = 0; i < this.interactiveUiTargets.length; i++) {
            const t = this.interactiveUiTargets[i];
            if (!t.node.activeInHierarchy) continue;
            if (t.ui.getBoundingBoxToWorld().contains(this.tmpVec2)) {
                return true;
            }
        }
        return false;
    }

    private getCardScreenBounds(): {
        left: number;
        right: number;
        top: number;
        bottom: number;
        width: number;
        height: number;
        centerX: number;
        centerY: number;
        fanWidth: number;
        fanHeight: number;
        fanCenterX: number;
        fanCenterY: number;
    } | null {
        if (!this.cardView || !this.mainCamera) return null;
        const rect = this.updateMetrics(this.tmpViewport, this.tmpHoverLayout);
        const camW = this.mainCamera.camera?.width || rect.rectWidth;
        const camH = this.mainCamera.camera?.height || rect.rectHeight;
        const hw = this.cardView.dims.width * 0.5;
        const hh = this.cardView.dims.height * 0.5;
        const wm = this.cardView.root.worldMatrix;

        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;

        const corners: ReadonlyArray<[number, number]> = [
            [-hw, -hh],
            [+hw, -hh],
            [+hw, +hh],
            [-hw, +hh],
        ];
        for (const c of corners) {
            this.tmpCornerLocal.set(c[0], c[1], 0);
            Vec3.transformMat4(this.tmpCornerWorld, this.tmpCornerLocal, wm);
            this.mainCamera.worldToScreen(this.tmpCornerWorld, this.tmpCornerScreen);
            const cx = rect.rectLeft + (this.tmpCornerScreen.x / camW) * rect.rectWidth;
            const cy = rect.rectTop + (1 - this.tmpCornerScreen.y / camH) * rect.rectHeight;
            if (cx < minX) minX = cx;
            if (cx > maxX) maxX = cx;
            if (cy < minY) minY = cy;
            if (cy > maxY) maxY = cy;
        }
        return {
            left: minX,
            right: maxX,
            top: minY,
            bottom: maxY,
            width: maxX - minX,
            height: maxY - minY,
            centerX: (minX + maxX) * 0.5,
            centerY: (minY + maxY) * 0.5,
            fanWidth: this.tmpHoverLayout.fanWidthCss,
            fanHeight: this.tmpHoverLayout.fanHeightCss,
            fanCenterX: this.tmpHoverLayout.fanCenterClientX,
            fanCenterY: this.tmpHoverLayout.fanCenterClientY,
        };
    }

    /* ---------- Unified Web Pointer & Keyboard Wiring ---------- */

    private readonly handlePointerDown = (e: PointerEvent): void => {
        if (this.isDestroyed) return;
        this.updateMetrics(this.tmpViewport, this.tmpHoverLayout);
        const overUi = this.isClientPointOverUi(e.clientX, e.clientY);
        this.uiFocused = overUi;
        if (!overUi) {
            this.cardHasFocus = true;
            this.motion.setKeyboardFocus(false);
        }
        const evInput = this.buildPointerInput(e, overUi);
        const res = this.interaction.onPointerDown(evInput, this.motion, this.tmpHoverLayout, this.mode === 'formal');
        if (res.captured && game.canvas?.setPointerCapture) {
            try { game.canvas.setPointerCapture(e.pointerId); } catch {}
        }
    };

    private readonly handlePointerMove = (e: PointerEvent): void => {
        if (this.isDestroyed) return;
        this.updateMetrics(this.tmpViewport, this.tmpHoverLayout);
        const overUi = this.isClientPointOverUi(e.clientX, e.clientY);
        if (!overUi && e.pointerType === 'mouse') {
            this.motion.setKeyboardFocus(false);
        }
        const evInput = this.buildPointerInput(e, overUi);
        this.interaction.onPointerMove(evInput, this.motion, this.tmpHoverLayout, this.mode === 'formal');
    };

    private readonly handlePointerUp = (e: PointerEvent): void => {
        if (this.isDestroyed) return;
        this.updateMetrics(this.tmpViewport, this.tmpHoverLayout);
        const overUi = this.isClientPointOverUi(e.clientX, e.clientY);
        const evInput = this.buildPointerInput(e, overUi);
        this.interaction.onPointerUp(evInput, this.motion, this.tmpHoverLayout, this.mode === 'formal');
        if (game.canvas?.releasePointerCapture) {
            try { game.canvas.releasePointerCapture(e.pointerId); } catch {}
        }
        this.refreshUi();
    };

    private readonly handlePointerCancel = (e: PointerEvent): void => {
        if (this.isDestroyed) return;
        this.interaction.onPointerCancelOrLostCapture(e.pointerId, this.motion);
    };

    private readonly handlePointerLeave = (e: PointerEvent): void => {
        if (this.isDestroyed) return;
        this.interaction.onPointerLeave(e.pointerId, this.motion);
    };

    private readonly handleWindowBlur = (): void => {
        if (this.isDestroyed) return;
        this.interaction.onWindowBlur(this.motion);
    };

    private readonly handleWindowResize = (): void => {
        if (this.isDestroyed) return;
        this.interaction.reset(this.motion);
        this.updateMetrics(this.tmpViewport, this.tmpHoverLayout);
    };

    private readonly handleKeyDown = (e: KeyboardEvent): void => {
        if (this.isDestroyed || this.mode !== 'formal') return;
        if (e.key === 'Tab') {
            this.uiFocused = false;
            this.cardHasFocus = true;
            this.motion.setKeyboardFocus(true);
            return;
        }
        const outcome = this.interaction.onKeyDown(
            e.key,
            e.repeat,
            this.cardHasFocus,
            this.uiFocused,
            this.motion,
            true,
        );
        if (outcome !== 'none') {
            if (e.key === ' ') e.preventDefault();
            this.refreshUi();
        }
    };

    private buildPointerInput(e: PointerEvent, overUi: boolean): CardPointerEventInput {
        return {
            pointerId: e.pointerId,
            pointerType: e.pointerType || 'mouse',
            button: e.button,
            clientX: e.clientX,
            clientY: e.clientY,
            strictHitCard3D: this.hitTestCardStrict3D(e.clientX, e.clientY),
            overUi,
        };
    }

    private bindWebInputs(): void {
        if (this.webEventsBound || typeof window === 'undefined') return;
        this.webEventsBound = true;
        const canvas = game.canvas;
        canvas?.addEventListener('pointerdown', this.handlePointerDown);
        canvas?.addEventListener('lostpointercapture', this.handlePointerCancel);
        canvas?.addEventListener('pointerleave', this.handlePointerLeave);
        window.addEventListener('pointermove', this.handlePointerMove);
        window.addEventListener('pointerup', this.handlePointerUp);
        window.addEventListener('pointercancel', this.handlePointerCancel);
        window.addEventListener('blur', this.handleWindowBlur);
        window.addEventListener('resize', this.handleWindowResize);
        window.addEventListener('keydown', this.handleKeyDown, true);
    }

    private unbindWebInputs(): void {
        if (!this.webEventsBound || typeof window === 'undefined') return;
        this.webEventsBound = false;
        const canvas = game.canvas;
        canvas?.removeEventListener('pointerdown', this.handlePointerDown);
        canvas?.removeEventListener('lostpointercapture', this.handlePointerCancel);
        canvas?.removeEventListener('pointerleave', this.handlePointerLeave);
        window.removeEventListener('pointermove', this.handlePointerMove);
        window.removeEventListener('pointerup', this.handlePointerUp);
        window.removeEventListener('pointercancel', this.handlePointerCancel);
        window.removeEventListener('blur', this.handleWindowBlur);
        window.removeEventListener('resize', this.handleWindowResize);
        window.removeEventListener('keydown', this.handleKeyDown, true);
    }

    /* ---------- Stage Visuals & UI Layout ---------- */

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
        this.groundShadowNode = shadowNode;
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
        this.interactiveUiTargets.length = 0;
        const controls = new Node('CardPrototypeControls');
        controls.layer = Layers.Enum.UI_2D;
        controls.parent = this.node;
        controls.addComponent(UITransform).setContentSize(1280, 720);
        const ctrlW = controls.addComponent(Widget);
        ctrlW.isAlignTop = ctrlW.isAlignBottom = ctrlW.isAlignLeft = ctrlW.isAlignRight = true;
        ctrlW.top = ctrlW.bottom = ctrlW.left = ctrlW.right = 0;

        const canvasW = this.node.getComponent(UITransform)?.width || 1280;
        const isMobileLayout = canvasW < 780;

        // Top-left status & hint / telemetry HUD
        const topPanel = new Node('TopStatus');
        topPanel.layer = Layers.Enum.UI_2D;
        topPanel.parent = controls;
        topPanel.addComponent(UITransform).setContentSize(620, 58);
        const topW = topPanel.addComponent(Widget);
        topW.isAlignTop = true;
        topW.isAlignLeft = true;
        topW.top = 12;
        topW.left = 18;
        if (isMobileLayout) topPanel.setScale(0.76, 0.76, 1);

        this.titleLabel = this.makeText(topPanel, 'Title', 'PRISM · Orbit', 16, 17);
        this.subtitleLabel = this.makeText(topPanel, 'Subtitle', 'Unrevealed · Click/Tap card to reveal', -14, 13);

        // Top-right Formal Action Bar (Reset + Reduced Motion + Debug toggle)
        const topActions = new Node('FormalTopBar');
        topActions.layer = Layers.Enum.UI_2D;
        topActions.parent = controls;
        topActions.addComponent(UITransform).setContentSize(310, 38);
        const taW = topActions.addComponent(Widget);
        taW.isAlignTop = true;
        taW.isAlignRight = true;
        taW.top = 12;
        taW.right = 18;
        if (isMobileLayout) {
            taW.top = 56;
            taW.right = 10;
            topActions.setScale(0.78, 0.78, 1);
        }

        this.makeButton(topActions, 'FormalResetBtn', -104, 0, 96, 32, 'New / Reset', () => {
            this.uiFocused = true;
            if (this.mode === 'material-debug') {
                this.setInteractionMode('formal');
            } else {
                this.resetInteractiveCard();
            }
        });
        this.reducedBtnLabel = this.makeButton(topActions, 'ReducedBtn', 0, 0, 96, 32, 'Motion: Full', () => {
            this.uiFocused = true;
            this.setReducedMotion(!this.reducedMotion);
        }).label;
        this.modeToggleLabel = this.makeButton(topActions, 'ModeToggleBtn', 104, 0, 96, 32, 'Debug: OFF', () => {
            this.uiFocused = true;
            this.setInteractionMode(this.mode === 'formal' ? 'material-debug' : 'formal');
        }).label;

        // Bottom Formal Card + Variant Strip (compact, scales on mobile)
        const formalDock = new Node('FormalCardDock');
        this.formalDockNode = formalDock;
        formalDock.layer = Layers.Enum.UI_2D;
        formalDock.parent = controls;
        formalDock.addComponent(UITransform).setContentSize(760, 74);
        const fdW = formalDock.addComponent(Widget);
        fdW.isAlignBottom = true;
        fdW.isAlignHorizontalCenter = true;
        fdW.bottom = 10;
        if (isMobileLayout) {
            const s = Math.max(0.47, (canvasW - 16) / 760);
            formalDock.setScale(s, s, 1);
        }

        const cardSpacing = 98;
        const cardStartX = -((CARDS_PER_PAGE - 1) * cardSpacing) * 0.5;
        this.makeButton(formalDock, 'FormalPrevPageBtn', -334, 18, 56, 28, '◀', () => {
            this.uiFocused = true;
            this.setPage(this.currentPage - 1);
        });
        this.formalSlotButtons = [];
        for (let slot = 0; slot < CARDS_PER_PAGE; slot++) {
            const b = this.makeButton(formalDock, `FormalCardSlot_${slot}`, cardStartX + slot * cardSpacing, 18, 92, 28, '', () => {
                this.uiFocused = true;
                const card = CARD_POOL[this.currentPage * CARDS_PER_PAGE + slot];
                if (card) this.selectCard(card.id);
            });
            this.formalSlotButtons.push(b);
        }
        this.makeButton(formalDock, 'FormalNextPageBtn', 334, 18, 56, 28, '▶', () => {
            this.uiFocused = true;
            this.setPage(this.currentPage + 1);
        });

        const pageLblNode = new Node('FormalPageLabel');
        pageLblNode.layer = Layers.Enum.UI_2D;
        pageLblNode.parent = formalDock;
        pageLblNode.setPosition(-276, -18, 0);
        pageLblNode.addComponent(UITransform).setContentSize(140, 24);
        this.formalPageLabel = pageLblNode.addComponent(Label);
        this.formalPageLabel.fontSize = 13;
        this.formalPageLabel.lineHeight = 16;
        this.formalPageLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
        this.formalPageLabel.verticalAlign = Label.VerticalAlign.CENTER;
        this.formalPageLabel.color = new Color(210, 232, 220, 235);

        const fVariants: Array<{ v: CardFoilVariant; lbl: string; x: number }> = [
            { v: 'none', lbl: 'Var: None', x: -120 },
            { v: 'reverse', lbl: 'Var: Reverse', x: 0 },
            { v: 'prism', lbl: 'Var: Prism', x: 120 },
        ];
        for (const item of fVariants) {
            const b = this.makeButton(formalDock, `FormalVarBtn_${item.v}`, item.x, -18, 106, 28, item.lbl, () => {
                this.uiFocused = true;
                this.setVariant(item.v);
            });
            this.variantButtons.set(`formal_${item.v}` as CardFoilVariant, b.bg);
        }

        // Material Debug Mode Bar (Top View Buttons + Bottom S2.3.2 Dock, hidden by default!)
        const dbgTop = new Node('CardViewDock');
        this.debugTopBarNode = dbgTop;
        dbgTop.layer = Layers.Enum.UI_2D;
        dbgTop.parent = controls;
        dbgTop.addComponent(UITransform).setContentSize(360, 38);
        const dockW = dbgTop.addComponent(Widget);
        dockW.isAlignTop = true;
        dockW.isAlignRight = true;
        dockW.top = isMobileLayout ? 94 : 52;
        dockW.right = isMobileLayout ? 10 : 18;
        if (isMobileLayout) dbgTop.setScale(0.75, 0.75, 1);

        const btnDefs: Array<{ id: string; label: string; x: number; view?: CardInspectView; onClick: () => void }> = [
            { id: 'FrontBtn', label: 'Front', x: -132, view: 'front', onClick: () => this.setInspectView('front') },
            { id: 'BackBtn', label: 'Back', x: -44, view: 'back', onClick: () => this.setInspectView('back') },
            { id: 'SideBtn', label: 'Side', x: 44, view: 'side', onClick: () => this.setInspectView('side') },
            { id: 'ResetViewBtn', label: 'Reset Pose', x: 132, onClick: () => this.setInspectView('front') },
        ];
        for (const def of btnDefs) {
            const { bg } = this.makeButton(dbgTop, def.id, def.x, 0, 82, 30, def.label, def.onClick);
            if (def.view) this.viewButtons.set(def.view, bg);
        }
        dbgTop.active = false;

        const holoDock = new Node('HoloDebugDock');
        this.debugDockNode = holoDock;
        holoDock.layer = Layers.Enum.UI_2D;
        holoDock.parent = controls;
        holoDock.addComponent(UITransform).setContentSize(760, 122);
        const hDockW = holoDock.addComponent(Widget);
        hDockW.isAlignBottom = true;
        hDockW.isAlignHorizontalCenter = true;
        hDockW.bottom = 10;
        if (isMobileLayout) {
            const s = Math.max(0.47, (canvasW - 16) / 760);
            holoDock.setScale(s, s, 1);
        }

        this.makeButton(holoDock, 'DbgPrevPageBtn', -334, 38, 56, 30, '◀', () => {
            this.setPage(this.currentPage - 1);
        });
        this.dbgSlotButtons = [];
        for (let slot = 0; slot < CARDS_PER_PAGE; slot++) {
            const b = this.makeButton(holoDock, `DbgCardSlot_${slot}`, cardStartX + slot * cardSpacing, 38, 92, 30, '', () => {
                const card = CARD_POOL[this.currentPage * CARDS_PER_PAGE + slot];
                if (card) this.selectCard(card.id);
            });
            this.dbgSlotButtons.push(b);
        }
        this.makeButton(holoDock, 'DbgNextPageBtn', 334, 38, 56, 30, '▶', () => {
            this.setPage(this.currentPage + 1);
        });

        const dVariants: Array<{ v: CardFoilVariant; lbl: string; x: number }> = [
            { v: 'none', lbl: 'None', x: -306 },
            { v: 'reverse', lbl: 'Reverse', x: -220 },
            { v: 'prism', lbl: 'Prism', x: -134 },
        ];
        for (const item of dVariants) {
            const b = this.makeButton(holoDock, `DbgVarBtn_${item.v}`, item.x, 0, 78, 30, item.lbl, () => {
                this.setVariant(item.v);
            });
            this.variantButtons.set(`dbg_${item.v}` as CardFoilVariant, b.bg);
        }

        this.holoBtnLabel = this.makeButton(holoDock, 'HoloToggleBtn', -36, 0, 96, 30, 'Holo: ON', () => {
            this.setHoloEnabled(!this.holoEnabled);
        }).label;
        this.poseBtnLabel = this.makeButton(holoDock, 'PoseToggleBtn', 68, 0, 96, 30, 'Pose: Flat', () => {
            this.poseLinked = !this.poseLinked;
            this.syncMaterialDebugPose();
            this.refreshUi();
        }).label;
        this.sweepBtnLabel = this.makeButton(holoDock, 'SweepBtn', 176, 0, 100, 30, 'Sweep: OFF', () => {
            this.autoSweep = !this.autoSweep;
            if (!this.autoSweep) this.sweepPaused = false;
            this.refreshUi();
        }).label;
        this.pauseBtnLabel = this.makeButton(holoDock, 'SweepPauseBtn', 278, 0, 88, 30, 'Pause', () => {
            this.sweepPaused = !this.sweepPaused;
            this.refreshUi();
        }).label;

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

        holoDock.active = false;
        this.refreshUi();
    }

    private refreshUi(): void {
        const isDbg = this.mode === 'material-debug';
        if (this.formalDockNode) {
            this.formalDockNode.active = !isDbg && !this.motion.zoomed;
        }
        if (this.debugDockNode) {
            this.debugDockNode.active = isDbg;
        }
        if (this.debugTopBarNode) {
            this.debugTopBarNode.active = isDbg;
        }

        if (this.titleLabel) {
            const stateTag = isDbg
                ? 'DEBUG'
                : this.motion.zoomed
                    ? 'ZOOMED'
                    : this.motion.revealed
                        ? 'REVEALED'
                        : 'UNREVEALED';
            const customTag = this.customAssetMode !== 'normal' ? ` | ${this.customAssetMode.toUpperCase()}` : '';
            this.titleLabel.string =
                `PRISM · ${this.activeCard.serial} ${this.activeCard.name} (${this.activeCard.rarityLabel}) | ${this.activeVariant.toUpperCase()} | ${stateTag}${customTag}`;
        }

        if (this.subtitleLabel) {
            if (!isDbg) {
                if (this.motion.zoomed) {
                    this.subtitleLabel.string = 'Move/Drag to tilt · Click card / outside / Esc to exit zoom';
                } else if (this.motion.revealed) {
                    this.subtitleLabel.string = 'Hover/Drag to tilt · Click card to inspect · New/Reset to replay';
                } else if (this.motion.shouldAutoFlip()) {
                    this.subtitleLabel.string = 'Common card · Auto-revealing on settle...';
                } else {
                    this.subtitleLabel.string = 'Hover card to feel suspense · Click/Tap card to reveal';
                }
            } else {
                const optics = this.cardView?.getOptics();
                const stats = this.cardView?.getResourceStats();
                const dc = director.root?.device?.numDrawCalls ?? 0;
                const px = optics ? optics.px.toFixed(1) : '50.0';
                const py = optics ? optics.py.toFixed(1) : '50.0';
                const hyp = optics ? optics.hyp.toFixed(2) : '0.00';
                const mCnt = stats?.meshCount ?? 0;
                const matCnt = stats?.materialCount ?? 0;
                const texCnt = (stats?.ownedTextureCount ?? 0) + (stats?.sharedTextureCount ?? 0);
                this.subtitleLabel.string =
                    `px:${px} py:${py} hyp:${hyp} | M:${mCnt} Mat:${matCnt} T:${texCnt} DC:${dc} | ${this.measuredFps}fps (${this.measuredFrameMs.toFixed(1)}ms)`;
            }
        }

        for (const [view, bg] of this.viewButtons.entries()) {
            this.paintButtonBg(bg, 82, 30, view === this.currentView);
        }
        const totalPages = this.getTotalPages();
        const pageOffset = this.currentPage * CARDS_PER_PAGE;
        for (let slot = 0; slot < CARDS_PER_PAGE; slot++) {
            const card = CARD_POOL[pageOffset + slot];
            const fBtn = this.formalSlotButtons[slot];
            const dBtn = this.dbgSlotButtons[slot];
            const isActive = Boolean(card && card.id === this.activeCard.id);
            const labelText = card ? `${Number(card.serial.slice(0, 3))}.${card.name}` : '-';
            if (fBtn) {
                fBtn.node.active = Boolean(card);
                fBtn.label.string = labelText;
                this.paintButtonBg(fBtn.bg, 92, 28, isActive);
            }
            if (dBtn) {
                dBtn.node.active = Boolean(card);
                dBtn.label.string = labelText;
                this.paintButtonBg(dBtn.bg, 92, 30, isActive);
            }
        }
        if (this.formalPageLabel) {
            const startNo = pageOffset + 1;
            const endNo = Math.min(CARD_POOL.length, pageOffset + CARDS_PER_PAGE);
            this.formalPageLabel.string = `Page ${this.currentPage + 1}/${totalPages} (${startNo}-${endNo})`;
        }
        for (const [key, bg] of this.variantButtons.entries()) {
            const v = String(key).replace(/^(formal|dbg)_/, '');
            this.paintButtonBg(bg, key.startsWith('formal_') ? 106 : 78, key.startsWith('formal_') ? 28 : 30, v === this.activeVariant);
        }

        if (this.modeToggleLabel) this.modeToggleLabel.string = isDbg ? 'Debug: ON' : 'Debug: OFF';
        if (this.reducedBtnLabel) this.reducedBtnLabel.string = this.reducedMotion ? 'Motion: Red.' : 'Motion: Full';
        if (this.holoBtnLabel) this.holoBtnLabel.string = this.holoEnabled ? 'Holo: ON' : 'Holo: OFF';
        if (this.poseBtnLabel) this.poseBtnLabel.string = this.poseLinked ? 'Pose: Tilt' : 'Pose: Flat';
        if (this.sweepBtnLabel) this.sweepBtnLabel.string = this.autoSweep ? 'Sweep: ON' : 'Sweep: OFF';
        if (this.pauseBtnLabel) this.pauseBtnLabel.string = this.sweepPaused ? 'Resume' : 'Pause';
        if (this.layerBtnLabel) this.layerBtnLabel.string = `Layer: ${this.layerMode}`;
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
        const ui = node.addComponent(UITransform);
        ui.setContentSize(w, h);
        const bg = node.addComponent(Graphics);
        this.paintButtonBg(bg, w, h, false);
        node.addComponent(Button);
        node.on(Button.EventType.CLICK, onClick, this);
        this.interactiveUiTargets.push({ node, ui });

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
                this.enterMaterialDebug();
                this.poseLinked = linked;
                this.syncMaterialDebugPose();
                this.refreshUi();
            },
            setLayerMode: (mode: HoloDebugLayerMode) => this.setLayerMode(mode),
            setAutoSweep: (running: boolean, paused = false) => {
                this.enterMaterialDebug();
                this.autoSweep = running;
                this.sweepPaused = paused;
                this.refreshUi();
            },
            setFiveCardStress: (enabled: boolean) => this.setFiveCardStress(enabled),
            setInteractionMode: (mode: CardPrototypeMode) => this.setInteractionMode(mode),
            setReducedMotion: (enabled: boolean) => this.setReducedMotion(enabled),
            setTimeScale: (scale: number) => {
                this.timeScale = Math.max(0, scale);
            },
            advanceTime: (dtSec: number) => {
                if (this.mode !== 'formal' || !this.cardView) return;
                this.updateMetrics(this.tmpViewport, this.tmpHoverLayout);
                const frame = this.motion.step(dtSec, this.tmpViewport);
                this.lastFrame = frame;
                this.cardView.applyMotionFrame(frame);
                this.updateGroundShadow(frame);
            },
            resetCard: () => this.resetInteractiveCard(),
            triggerReveal: () => {
                const ok = this.motion.reveal();
                this.refreshUi();
                return ok;
            },
            getCardScreenBounds: () => this.getCardScreenBounds(),
            getMotionState: () => {
                const f = this.lastFrame;
                return {
                    mode: this.mode,
                    cardId: this.activeCard.id,
                    rarity: this.activeCard.rarity,
                    variant: this.activeVariant,
                    reducedMotion: this.reducedMotion,
                    timeScale: this.timeScale,
                    clockSec: Number(this.motion.clockSec.toFixed(4)),
                    settled: this.motion.settled,
                    revealed: this.motion.revealed,
                    frontShown: this.motion.frontShown,
                    hovered: this.motion.hovered,
                    zoomed: this.motion.zoomed,
                    kbFocused: this.motion.kbFocused,
                    autoFlipScheduled: this.motion.autoFlipScheduled,
                    flippedAt: Number(this.motion.flippedAt.toFixed(4)),
                    touchHoldUntil: Number(this.motion.touchHoldUntil.toFixed(4)),
                    flipDeg: Number(this.motion.flip.x.toFixed(3)),
                    poseX: Number(this.motion.pose.x.x.toFixed(2)),
                    poseY: Number(this.motion.pose.y.x.toFixed(2)),
                    poseZ: Number(this.motion.pose.z.x.toFixed(2)),
                    poseScale: Number(this.motion.pose.s.x.toFixed(4)),
                    rxDeg: f ? Number(f.rxDeg.toFixed(3)) : 0,
                    tiltRyDeg: f ? Number(f.tiltRyDeg.toFixed(3)) : 0,
                    totalRyDeg: f ? Number(f.totalRyDeg.toFixed(3)) : 180,
                    rzDeg: f ? Number(f.rzDeg.toFixed(3)) : 0,
                    hx: Number(this.motion.hx.toFixed(3)),
                    hy: Number(this.motion.hy.toFixed(3)),
                    px: f ? Number(f.optics.px.toFixed(2)) : 50,
                    py: f ? Number(f.optics.py.toFixed(2)) : 50,
                    hyp: f ? Number(f.optics.hyp.toFixed(3)) : 0,
                    charPopZ: this.cardView?.getCharPopWorldZ() ?? 0,
                    charOpacity: f ? Number(f.charOpacity.toFixed(3)) : 0,
                    charShadowAlpha: f ? Number(f.charShadowAlpha.toFixed(3)) : 0,
                    eyeScaleY: f ? Number(f.expression.eyeScaleY.toFixed(3)) : 1,
                    normalOpacity: f ? Number(f.expression.normalOpacity.toFixed(3)) : 1,
                    joyOpacity: f ? Number(f.expression.joyOpacity.toFixed(3)) : 0,
                    joyScale: f ? Number(f.expression.joyScale.toFixed(3)) : 0.86,
                    isBlinking: f?.expression.isBlinking ?? false,
                    backAuraActive: f?.backAura.active ?? false,
                    backGlowAlpha: f ? Number(f.backAura.glowAlpha.toFixed(3)) : 0,
                    backCrestScale: f ? Number(f.backAura.crestScale.toFixed(3)) : 1,
                    backCrestGlow: f ? Number(f.backAura.crestGlow.toFixed(3)) : 0,
                    onRevealCount: this.onRevealCount,
                    onRevealSettledCount: this.onRevealSettledCount,
                };
            },
            getStats: () => {
                const res = this.cardView?.getResourceStats();
                const optics = this.cardView?.getOptics();
                const effectiveCard = this.buildEffectiveCardDefinition().card;
                const sorted = this.frameSamplesMs.slice().sort((a, b) => a - b);
                const p50 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.5)] : this.measuredFrameMs;
                const p95 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.95)] : this.measuredFrameMs;
                const maxMs = sorted.length ? sorted[sorted.length - 1] : this.measuredFrameMs;
                return {
                    mode: this.mode,
                    cardId: this.activeCard.id,
                    renderedCardId: this.cardView?.card.id ?? null,
                    renderedVariant: this.cardView?.getFoilVariant() ?? null,
                    cardName: this.activeCard.name,
                    rarity: this.activeCard.rarity,
                    variant: this.activeVariant,
                    serial: this.activeCard.serial,
                    resourcePath: effectiveCard.character.resourcePath,
                    customAssetMode: this.customAssetMode,
                    currentPage: this.currentPage,
                    totalPages: this.getTotalPages(),
                    lastLoadError: this.lastLoadError,
                    lastTextureLoadMs: Number(this.lastTextureLoadMs.toFixed(2)),
                    boundTextures: this.cardView?.getBoundTextureStatus() ?? null,
                    cacheStats: CardPrintBuilder.getDetailedCacheStats(),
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
                    maxFrameMs: Number(maxMs.toFixed(2)),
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
            getCatalogIds: () => CARD_POOL.map((c) => c.id),
            getPage: () => this.currentPage,
            setPage: (page: number) => this.setPage(page),
            setCustomAssetMode: (mode: CustomAssetTestMode) => this.setCustomAssetMode(mode),
            setCacheSoftLimit: (maxEntries: number) => CardPrintBuilder.setPrintCacheSoftLimit(maxEntries),
            getCacheStats: () => CardPrintBuilder.getDetailedCacheStats(),
            getActiveCardInfo: () => {
                const effectiveCard = this.buildEffectiveCardDefinition().card;
                return {
                    id: effectiveCard.id,
                    name: effectiveCard.name,
                    serial: effectiveCard.serial,
                    rarity: effectiveCard.rarity,
                    variant: this.activeVariant,
                    resourcePath: effectiveCard.character.resourcePath,
                    rigged: effectiveCard.character.rigged,
                    customAssetMode: this.customAssetMode,
                    boundTextures: this.cardView?.getBoundTextureStatus() ?? null,
                    lastLoadError: this.lastLoadError,
                };
            },
        };
        (globalThis as unknown as { __PRISM_CARD_DEBUG__?: CardDebugHook }).__PRISM_CARD_DEBUG__ = hook;
    }
}
