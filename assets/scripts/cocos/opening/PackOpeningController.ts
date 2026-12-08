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
    view,
} from 'cc';
import { CARD_POOL, type CardFoilVariant, type CardRarity } from '../../core/card/CardData';
import { DEFAULT_CARD_DIMENSIONS } from '../../core/card/CardGeometry';
import type { CardViewportMetrics } from '../../core/card/CardMotionController';
import {
    type CardEventContext,
    CardSpreadController,
    FIXED_TEST_DECKS,
    type PackOpenSnapshot,
    type TestDeckId,
    getFixedTestDeck,
} from '../../core/card/CardSpreadController';
import {
    CardSpreadInteractionController,
    type SpreadViewportProjection,
} from '../../core/card/CardSpreadInteractionController';
import { DEFAULT_PACK_DIMENSIONS } from '../../core/pack/PackGeometry';
import { PackMotionController, type PointerInputState } from '../../core/pack/PackMotionController';
import { PACK_THEMES } from '../../core/pack/PackThemeData';
import { TEAR_BASE_Y, type TearContour97, type TearDirection, generateTearLine, tearYAt } from '../../core/pack/TearGeometry';
import { isLocalPackPointHit } from '../../core/pack/TearInteractionController';
import { TearInteractionController } from '../../core/pack/TearInteractionController';
import { ORIG_PACK_HEIGHT_PX, TearSequenceController } from '../../core/pack/TearSequenceController';
import { ORBIT_DURATION_SEC } from '../../core/card/CardOrbitMotion';
import {
    AudioEventRouter,
    type AudioTelemetry,
    type SfxEventName,
} from '../../core/audio/AudioEventTypes';
import { ProceduralAudioManager } from '../audio/ProceduralAudioManager';
import { CardPrintBuilder } from '../card/CardPrintBuilder';
import { PackView } from '../pack/PackView';
import { OpeningParticleController } from '../../core/effects/OpeningParticleController';
import {
    type PackAuraFrame,
    PackFeedbackController,
    type ShakePeekResult,
    type ShakePeekSource,
} from '../../core/effects/PackFeedbackController';
import { type PackStagePose, STAGE_PERSP_FOCAL } from '../../core/effects/ParticleProjection';
import { PullBannerController, type PullBannerFrame } from '../../core/effects/PullBannerController';
import { RibbonJetController } from '../../core/effects/RibbonJetController';
import { StageImpactController, type StageImpactFrame } from '../../core/effects/StageImpactController';
import { OpeningParticleView } from '../effects/OpeningParticleView';
import { StageFeedbackView } from '../effects/StageFeedbackView';
import { CardSpreadView, type ProjectedCardScreenRect, type SpreadResourceSummary } from './CardSpreadView';
import { PullBannerView, type PullBannerScreenRect } from './PullBannerView';
import { RibbonJetView, type RibbonLayerDebugMode } from '../effects/RibbonJetView';

const { ccclass } = _decorator;

interface UiTargetRef {
    node: Node;
    ui: UITransform;
}

export interface OpeningEventLogItem {
    event: string;
    generation: number;
    instanceId?: string;
    idx?: number;
    slot?: number;
    cardId?: string;
    timeSec: number;
}

interface OpeningDebugHook {
    isReady: () => boolean;
    getState: () => {
        ready: boolean;
        stageState: string;
        packStageState: string;
        openingGeneration: number;
        deckId: TestDeckId;
        isGodPack: boolean;
        themeIndex: number;
        reducedMotion: boolean;
        paused: boolean;
        timeScale: number;
        debugPanelVisible: boolean;
        packVisible: boolean;
        packFallOffsetY: number;
        packPosition: [number, number, number];
        tearProgress: number;
        clockSec: number;
        openedAtSec: number;
        orbitStartedAtSec: number | null;
        spreadReady: boolean;
        unrevealedCount: number;
        zoomedInstanceId: string | null;
        focusedSlot: number | null;
        cards: Array<
            ProjectedCardScreenRect & {
                worldPos: [number, number, number];
                cssX: number;
                cssY: number;
                cssZ: number;
                cssScale: number;
                rxDeg: number;
                tiltRyDeg: number;
                flipDeg: number;
                rzDeg: number;
                elevated: boolean;
                charOpacity: number;
                charPopWorldZOffset: number;
                backAuraActive: boolean;
                backGlowAlpha: number;
            }
        >;
        unionBounds: { left: number; right: number; top: number; bottom: number; width: number; height: number } | null;
        viewport: {
            rectLeft: number;
            rectTop: number;
            rectWidth: number;
            rectHeight: number;
            baseCardWidthCss: number;
            packWidthCss: number;
            packHeightCss: number;
            zoomSafeScaleMultiplier: number;
        };
        ui: {
            flipAllVisible: boolean;
            flipAllLabel: string;
            playAgainVisible: boolean;
            hintText: string;
        };
        stats: {
            fps: number;
            avgFrameMs: number;
            p50FrameMs: number;
            p95FrameMs: number;
            maxFrameMs: number;
            cpuUpdateMs: number;
            maxCpuUpdateMs: number;
            burstCpuMs: number;
            drawCalls: number;
            resources: SpreadResourceSummary | null;
        };
        ribbon: {
            enabled: boolean;
            coarsePointer: boolean;
            layerMode: RibbonLayerDebugMode;
            boundsVisible: boolean;
            ribbonActive: boolean;
            activeBandCount: number;
            tipX: number;
            colorOffset: number;
            jetStartY: number;
            jetRadius0: number;
            jetReach: number;
            farDist: number;
            tailDist: number;
            waveCarry: number;
            glowAlpha: number;
            drained: boolean;
            anchorFrozen: boolean;
            anchorPosCss: [number, number];
            anchorEulerDeg: [number, number, number];
            anchorScale: [number, number];
            vertexCount: number;
            indexCount: number;
            meshUpdateCount: number;
            curveSampleMs: number;
            triangulateMs: number;
            uploadMs: number;
            totalCpuMs: number;
            activeDrawCallsEstimate: number;
        };
        particles: {
            enabled: boolean;
            layers: { rings: boolean; sparks: boolean; confetti: boolean };
            originsVisible: boolean;
            activeConfettiCount: number;
            insidePouchConfettiCount: number;
            visibleConfettiCount: number;
            activeSparkCount: number;
            activeRingCount: number;
            pendingRingCount: number;
            sparkCarry: number;
            totalEmittedSparks: number;
            totalLaunchedConfetti: number;
            totalEmittedRings: number;
            tearSparkCount: number;
            packBurstSparkCount: number;
            revealSparkCount: number;
            peekSparkCount: number;
            luckSparkCount: number;
            luckRingCount: number;
            poolCapacity: { confetti: number; sparks: number; rings: number };
            poolOverflowCount: number;
            droppedParticleCount: number;
            vertexCount: number;
            indexCount: number;
            meshUploadCount: number;
            activeDrawCalls: number;
            simulationCpuMs: number;
            geometryCpuMs: number;
            uploadCpuMs: number;
        };
        feedback: {
            enabled: boolean;
            luckArmed: boolean;
            luckLabel: string;
            selectedBaseDeckId: TestDeckId;
            effectiveSealedDeckId: TestDeckId;
            peekCount: number;
            awakenCount: number;
            lastPeekLabel: string;
            lastHintText: string;
            cooldownRemainingSec: number;
            pointerShakeEnergy: number;
            packAura: PackAuraFrame;
            stageImpact: StageImpactFrame;
            pullBanner: PullBannerFrame & { rect: PullBannerScreenRect | null };
            viewDrawCalls: number;
            auraVisible: boolean;
            flareVisible: boolean;
        };
        audio: AudioTelemetry;
        eventLog: OpeningEventLogItem[];
    };
    selectDeck: (id: TestDeckId) => void;
    setTheme: (index: number) => void;
    setGodPack: (enabled: boolean) => void;
    setReducedMotion: (enabled: boolean) => void;
    setPaused: (paused: boolean) => void;
    setTimeScale: (scale: number) => void;
    setDebugPanelVisible: (visible: boolean) => void;
    setRibbonEnabled: (enabled: boolean) => void;
    setRibbonPointerMode: (mode: 'auto' | 'fine' | 'coarse') => void;
    setRibbonLayerMode: (mode: RibbonLayerDebugMode) => void;
    setRibbonBoundsVisible: (visible: boolean) => void;
    setParticlesEnabled: (enabled: boolean) => void;
    setParticleLayers: (layers: { rings?: boolean; sparks?: boolean; confetti?: boolean }) => void;
    setParticleOriginsVisible: (visible: boolean) => void;
    setFeedbackEnabled: (enabled: boolean) => void;
    shakePackPeek: () => boolean;
    toggleLuckArmed: () => boolean;
    triggerDebugImpact: (rarity: 'ultra' | 'secret') => boolean;
    showDebugGodBanner: () => void;
    emitTestBurst: () => void;
    previewRevealParticles: (rarity: CardRarity, foilVariant?: CardFoilVariant) => boolean;
    unlockAudio: () => void;
    setMuted: (muted: boolean) => void;
    toggleMute: () => boolean;
    setMasterVolume: (volume: number) => void;
    setRipIntensity: (intensity: number) => void;
    playDebugSfx: (event: SfxEventName, arg1?: unknown, arg2?: unknown) => void;
    finishTear: () => boolean;
    skipToSpread: () => void;
    flipAll: () => number;
    playAgain: () => void;
    hitTestCardClientPoint: (clientX: number, clientY: number) => string | null;
    hitTestPackClientPoint: (clientX: number, clientY: number) => boolean;
    clearEventLog: () => void;
    getCacheStats: () => ReturnType<typeof CardPrintBuilder.getDetailedCacheStats>;
    setCacheSoftLimit: (maxEntries: number) => number;
}

function computeMaxTearY(contour: TearContour97): number {
    let maxY = 10.6;
    for (let i = 0; i < contour.vertices.length; i++) {
        if (contour.vertices[i].yPercent > maxY) {
            maxY = contour.vertices[i].yPercent;
        }
    }
    return maxY;
}

/**
 * Scene entry controller for `PackOpening.scene` (`PRISM-S2.3.4`).
 * Unifies sealed booster pack tearing (`PackView` + `TearSequenceController`) with
 * staggered 5-card ejection, bag-mouth orbit trigger, spiral trajectory, responsive
 * fan spread, Flip-All / swipe / single reveal, zoom inspection, and Play-Again loop.
 */
@ccclass('PackOpeningController')
export class PackOpeningController extends Component {
    private mainCamera: Camera | null = null;
    private packRootAnchor: Node | null = null;
    private cardsRootAnchor: Node | null = null;

    private backdropMesh: Mesh | null = null;
    private backdropMat: Material | null = null;
    private backdropTex: Texture2D | null = null;
    private shadowNode: Node | null = null;
    private shadowMesh: Mesh | null = null;
    private shadowMat: Material | null = null;
    private shadowTex: Texture2D | null = null;

    private packView: PackView | null = null;
    private spreadView: CardSpreadView | null = null;
    private ribbonView: RibbonJetView | null = null;
    private particleView: OpeningParticleView | null = null;
    private stageFeedbackView: StageFeedbackView | null = null;
    private pullBannerView: PullBannerView | null = null;

    private readonly packMotion = new PackMotionController();
    private tearContour: TearContour97 = generateTearLine();
    private readonly tearSequence = new TearSequenceController();
    private readonly tearInteraction = new TearInteractionController(this.tearSequence);

    private activeDeckId: TestDeckId = 'mixed';
    private readonly spread = new CardSpreadController(getFixedTestDeck('mixed'));
    private readonly spreadInteraction = new CardSpreadInteractionController();
    private readonly ribbonJet = new RibbonJetController();
    private readonly particles = new OpeningParticleController();
    private readonly stageImpact = new StageImpactController();
    private readonly pullBanner = new PullBannerController();
    private readonly packFeedback = new PackFeedbackController();
    private readonly audio = new ProceduralAudioManager();
    private readonly audioRouter = new AudioEventRouter(this.audio);

    private ribbonEnabled = true;
    private ribbonPointerMode: 'auto' | 'fine' | 'coarse' = 'auto';
    private ribbonBoundsVisible = false;
    private ribbonDebugGfx: Graphics | null = null;

    private particlesEnabled = true;
    private feedbackEnabled = true;
    private particleOriginsVisible = false;
    private particlePreviewIdx = 0;
    private particleDebugGfx: Graphics | null = null;
    private readonly tmpPackStagePose: PackStagePose = {
        xCss: 0,
        yCss: 0,
        fallYCss: 0,
        rxDeg: 0,
        ryDeg: 0,
        rzDeg: 0,
        packWidthCss: 280,
        packHeightCss: 406,
    };

    private reducedMotion = false;
    private paused = false;
    private timeScale = 1;
    private debugPanelVisible = false;
    private uiFocused = false;
    private pendingJustBurst = false;
    private pendingOpenBurst = false;
    private tearDirty = false;
    private activePackPointerId: number | null = null;
    private isDestroyed = false;

    private lastPackPos: [number, number, number] = [0, 0, 0];
    private lastPackEulerDeg: [number, number, number] = [0, 0, 0];
    private lastPackFallOffsetY = 0;
    private lastPackVisible = true;
    private lastAppliedShakeXCss = 0;
    private lastAppliedShakeYCss = 0;
    private lastViewportW = 0;
    private lastViewportH = 0;
    private lastUiH = 0;

    private readonly eventLog: OpeningEventLogItem[] = [];

    private readonly pointer: PointerInputState = {
        nx: 0,
        ny: 0,
        relX: 0,
        relY: 0,
        inside: false,
    };

    // Scratch math buffers (zero per-frame heap churn)
    private readonly tmpRay = new geometry.Ray();
    private readonly tmpInvWorld = new Mat4();
    private readonly tmpLocalO = new Vec3();
    private readonly tmpLocalD = new Vec3();
    private readonly tmpVec2 = new Vec2();
    private readonly tmpPos = new Vec3();
    private readonly tmpScale = new Vec3(1, 1, 1);
    private readonly tmpShadowColor = new Color(255, 255, 255, 255);
    private readonly tmpOriginWorld = new Vec3();
    private readonly tmpOriginScreen = new Vec3();
    private readonly baseCameraPos = new Vec3(0, -0.06, 4.9);
    private readonly tmpImpactFrame: StageImpactFrame = {
        shakeKind: 'none',
        flareKind: 'none',
        shakeActive: false,
        flareActive: false,
        shakeXCss: 0,
        shakeYCss: 0,
        flareOpacity: 0,
        shakeElapsedSec: 0,
        shakeDurationSec: 0,
        flareElapsedSec: 0,
        flareDurationSec: 0,
        impactTriggerCount: 0,
    };
    private readonly tmpBannerFrame: PullBannerFrame = {
        visible: false,
        kicker: '',
        title: '',
        opacity: 0,
        scale: 1,
        offsetYCss: 0,
        elapsedSec: 0,
        durationSec: 2.9,
        remainingSec: 0,
        showCount: 0,
    };
    private readonly tmpAuraFrame: PackAuraFrame = {
        visible: false,
        active: false,
        godMode: false,
        opacity: 0,
        scale: 0.86,
        colorCss: 'rgba(255, 196, 56, 0.58)',
        rgba: [1, 0.77, 0.22, 0.58],
    };

    private readonly tmpViewport: CardViewportMetrics = {
        viewportWidthCss: 1280,
        viewportHeightCss: 720,
        referenceCardWidthCss: 205.6,
        cardWorldWidth: DEFAULT_CARD_DIMENSIONS.width,
        cameraDistanceZ: 4.9,
        zoomSafeScaleMultiplier: 1,
    };

    private readonly tmpProj: SpreadViewportProjection = {
        viewportLeftCss: 0,
        viewportTopCss: 0,
        viewportWidthCss: 1280,
        viewportHeightCss: 720,
        referenceCardWidthCss: 205.6,
        stageOriginClientX: 640,
        stageOriginClientY: 360,
        zoomCenterClientX: 640,
        zoomCenterClientY: 330,
        zoomWidthCss: 280,
        zoomHeightCss: 392,
    };

    // UI references
    private titleLabel: Label | null = null;
    private stageSubLabel: Label | null = null;
    private hintLabel: Label | null = null;
    private bottomHudNode: Node | null = null;
    private bottomHudWidget: Widget | null = null;
    private bottomActionsNode: Node | null = null;
    private shakePeekBtnNode: Node | null = null;
    private flipAllBtnNode: Node | null = null;
    private flipAllBtnLabel: Label | null = null;
    private playAgainBtnNode: Node | null = null;
    private luckBtnNode: Node | null = null;
    private luckBtnBg: Graphics | null = null;
    private luckBtnLabel: Label | null = null;
    private muteToggleBg: Graphics | null = null;
    private muteToggleLabel: Label | null = null;
    private debugToggleLabel: Label | null = null;
    private debugDockNode: Node | null = null;
    private debugInfoLabel: Label | null = null;
    private debugAudioMuteLabel: Label | null = null;
    private debugAudioVolLabel: Label | null = null;
    private pauseBtnLabel: Label | null = null;
    private slowMoBtnLabel: Label | null = null;
    private reducedBtnLabel: Label | null = null;
    private godBtnLabel: Label | null = null;
    private ribbonBtnLabel: Label | null = null;
    private pointerModeBtnLabel: Label | null = null;
    private ribbonLayerBtnLabel: Label | null = null;
    private ribbonBoundsBtnLabel: Label | null = null;
    private particlesBtnLabel: Label | null = null;
    private particleLayerBtnLabel: Label | null = null;
    private particlePreviewBtnLabel: Label | null = null;
    private particleOriginsBtnLabel: Label | null = null;
    private feedbackBtnLabel: Label | null = null;
    private readonly deckButtons: Map<TestDeckId, Graphics> = new Map();
    private readonly interactiveUiTargets: UiTargetRef[] = [];

    // Telemetry
    private fpsFrames = 0;
    private fpsAccumSec = 0;
    private measuredFps = 60;
    private measuredFrameMs = 16.7;
    private cpuUpdateMs = 0;
    private maxCpuUpdateMs = 0;
    private burstCpuMs = 0;
    private readonly frameSamplesMs: number[] = [];
    private webEventsBound = false;

    start(): void {
        CardPrintBuilder.acquireSharedScope();

        if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
            this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        }
        this.spread.setReducedMotion(this.reducedMotion);
        this.stageImpact.setReducedMotion(this.reducedMotion);
        this.pullBanner.setReducedMotion(this.reducedMotion);
        this.particles.setReducedMotion(this.reducedMotion);
        this.audioRouter.setReducedMotion(this.reducedMotion);

        this.tearSequence.setOnTearComplete(() => {
            this.pendingOpenBurst = true;
        });

        this.spread.setEvents({
            onPackOpened: (snap) => {
                this.pushEvent('onPackOpened', snap.openingGeneration);
                this.audioRouter.onPackOpened(snap.openingGeneration, snap.deck.isGodPack);
                this.packFeedback.consumeLuckOnBurst();
                this.particles.bindGeneration(snap.openingGeneration);
                const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
                const [mx, my] = this.projectPackLocalToCanvasCss(50, 16, 20, m);
                this.particles.emitPackBurst(
                    snap.openingGeneration,
                    snap.deck.isGodPack,
                    this.getEffectiveCoarsePointer(),
                    this.reducedMotion,
                    this.tearContour,
                    m.packWidthCss,
                    m.rectWidth,
                    mx,
                    my,
                );
                if (this.feedbackEnabled) {
                    if (snap.deck.isGodPack) {
                        this.pullBanner.showGodPackBanner();
                        this.pushEvent('pullBannerShown', snap.openingGeneration);
                    }
                    if (this.stageImpact.trigger(snap.deck.isGodPack ? 'secret' : 'ultra', this.reducedMotion)) {
                        this.pushEvent('stageImpact', snap.openingGeneration);
                    }
                }
            },
            onCardEjected: (ctx) => this.pushCardEvent('onCardEjected', ctx),
            onOrbitStarted: (gen) => {
                this.pushEvent('onOrbitStarted', gen);
                this.audioRouter.onOrbitStarted(gen, ORBIT_DURATION_SEC);
            },
            onCardLanded: (ctx) => {
                this.pushCardEvent('onCardLanded', ctx);
                this.audioRouter.onCardLanded(ctx.slot);
            },
            onSpreadReady: (gen) => {
                this.pushEvent('onSpreadReady', gen);
                this.refreshUi();
            },
            onCardHoverChanged: (ctx, hovered, revealed) => {
                this.audioRouter.onCardHoverChanged(ctx.slot, ctx.cardDefinition.rarity, hovered, revealed);
            },
            onCardRevealed: (ctx) => {
                this.pushCardEvent('onCardRevealed', ctx);
                this.audioRouter.onCardRevealed(ctx.cardDefinition.rarity, ctx.slot);
                const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
                const { sx, sy, baseRadius } = this.projectCardRevealToCanvasCss(ctx.instanceId, m);
                this.particles.emitCardReveal(
                    ctx.openingGeneration,
                    ctx.instanceId,
                    ctx.cardDefinition.rarity,
                    ctx.foilVariant,
                    sx,
                    sy,
                    baseRadius,
                    this.getEffectiveCoarsePointer(),
                    this.reducedMotion,
                );
                if (this.feedbackEnabled && (ctx.cardDefinition.rarity === 'ultra' || ctx.cardDefinition.rarity === 'secret')) {
                    if (this.stageImpact.trigger(ctx.cardDefinition.rarity, this.reducedMotion)) {
                        this.pushEvent('stageImpact', ctx.openingGeneration);
                    }
                    if (this.pullBanner.showCardPullBanner(ctx.cardDefinition, ctx.foilVariant)) {
                        this.pushEvent('pullBannerShown', ctx.openingGeneration);
                    }
                }
                this.refreshUi();
            },
            onRevealAnimationSettled: (ctx) => {
                this.pushCardEvent('onRevealAnimationSettled', ctx);
                this.refreshUi();
            },
            onAllCardsRevealed: (gen) => {
                this.pushEvent('onAllCardsRevealed', gen);
                this.refreshUi();
            },
            onPackReset: (gen) => {
                this.pushEvent('onPackReset', gen);
                this.refreshUi();
            },
        });

        const scene = this.node.scene;
        const camNode = scene?.getChildByName('MainCamera') ?? scene?.getChildByName('Main Camera') ?? null;
        this.mainCamera = camNode?.getComponent(Camera) ?? null;
        if (this.mainCamera) {
            this.baseCameraPos.set(0, -0.06, 4.9);
            this.mainCamera.node.setPosition(this.baseCameraPos);
            this.mainCamera.node.setRotationFromEuler(0, 0, 0);
            this.mainCamera.fov = 45;
            this.mainCamera.near = 0.2;
            this.mainCamera.far = 100;
            this.mainCamera.clearColor = new Color(7, 11, 9, 255);
        }

        const rootParent = scene ?? this.node;
        const stageNode = rootParent.getChildByName('Stage') ?? this.createChildNode(rootParent, 'Stage');
        this.packRootAnchor = rootParent.getChildByName('PackRootAnchor') ?? this.createChildNode(rootParent, 'PackRootAnchor');
        this.cardsRootAnchor = rootParent.getChildByName('CardsRoot') ?? this.createChildNode(rootParent, 'CardsRoot');

        this.buildStageBackdrop(stageNode);
        this.buildUi();
        this.bindWebInputs();
        this.loadInitialAssets();
        this.registerDebugHook();
    }

    onDestroy(): void {
        if (this.isDestroyed) return;
        this.isDestroyed = true;

        this.unbindWebInputs();
        this.tearInteraction.reset();
        this.spreadInteraction.reset(this.spread);

        this.packView?.destroy();
        this.packView = null;
        this.spreadView?.destroy();
        this.spreadView = null;
        this.ribbonView?.destroy();
        this.ribbonView = null;
        this.particleView?.destroy();
        this.particleView = null;
        this.stageFeedbackView?.destroy();
        this.stageFeedbackView = null;
        this.pullBannerView?.destroy();
        this.pullBannerView = null;
        this.particles.resetAll();
        this.audio.destroy();

        this.shadowMesh?.destroy();
        this.shadowMat?.destroy();
        this.shadowTex?.destroy();
        this.backdropMesh?.destroy();
        this.backdropMat?.destroy();
        this.backdropTex?.destroy();

        CardPrintBuilder.releaseSharedScope();

        const g = globalThis as unknown as { __PRISM_OPENING_DEBUG__?: OpeningDebugHook };
        if (g.__PRISM_OPENING_DEBUG__) {
            delete g.__PRISM_OPENING_DEBUG__;
        }
    }

    onDisable(): void {
        this.audioRouter.onStopRip();
        this.tearInteraction.reset();
        this.spreadInteraction.reset(this.spread);
        this.activePackPointerId = null;
        this.tearDirty = false;
    }

    update(dt: number): void {
        if (this.isDestroyed || !this.packView || !this.spreadView) return;
        const t0 = performance.now();

        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        const liveUiH = view.getVisibleSize().height || this.node.getComponent(UITransform)?.height || 720;
        if (
            Math.abs(m.rectWidth - this.lastViewportW) > 0.5 ||
            Math.abs(m.rectHeight - this.lastViewportH) > 0.5 ||
            Math.abs(liveUiH - this.lastUiH) > 0.5
        ) {
            this.lastViewportW = m.rectWidth;
            this.lastViewportH = m.rectHeight;
            this.lastUiH = liveUiH;
            this.spread.updateViewportLayout(m.rectWidth, m.rectHeight, m.baseCardWidthCss);
            this.ribbonJet.fitBounds(m.rectWidth, m.rectHeight, m.packWidthCss, m.packHeightCss, this.reducedMotion);
            this.rescaleUiForViewport();
        }

        const effectiveDt = this.paused ? 0 : Math.max(0, dt) * this.timeScale;
        const dims = this.packView.dims ?? DEFAULT_PACK_DIMENSIONS;
        const pxToWorldOrig = dims.height / ORIG_PACK_HEIGHT_PX;

        const motionInput = this.tearInteraction.getMotionInput(pxToWorldOrig);
        const packMotionState = this.packMotion.update(
            effectiveDt,
            this.pointer,
            'interactive',
            this.reducedMotion,
            motionInput,
        );

        if (this.packMotion.getStageState() === 'idle' && this.spread.stageState === 'enter') {
            this.spread.setStageIdle();
        }

        if (packMotionState.idleNudgeZAngleKick !== 0) {
            this.tearSequence.applyIdleNudgeKick(packMotionState.idleNudgeZAngleKick);
        }

        // Preserve pre-transition tear stage & delta before optional checkAutoBurst zero-dt re-step (`JET-04`, `FX-05`)
        const stageBeforeTear = this.spread.stageState;
        let seqState = this.tearSequence.step(
            effectiveDt,
            this.tearContour,
            dims,
            this.reducedMotion,
            this.pendingJustBurst,
        );
        const firstTearDelta = seqState.deltaProgress;
        const firstTearProgress = seqState.progress;
        const firstTearDirection = seqState.direction;
        this.pendingJustBurst = false;

        if (!this.paused && this.tearInteraction.checkAutoBurst(this.packMotion, this.reducedMotion, m.rectHeight)) {
            this.pendingJustBurst = !this.reducedMotion;
            if (this.reducedMotion) {
                this.packView.setPackVisible(false);
            }
            seqState = this.tearSequence.step(0, this.tearContour, dims, this.reducedMotion, this.pendingJustBurst);
            this.pendingJustBurst = false;
        }

        if (seqState.justBurst && !this.reducedMotion) {
            this.packMotion.enterBurstRecoil(seqState.direction, pxToWorldOrig);
        } else if (seqState.packKickDyWorld !== 0 || seqState.packKickDrzCocosDeg !== 0) {
            this.packMotion.applyTearKick(
                seqState.packKickDyWorld,
                seqState.packKickDrzCocosDeg,
                seqState.deltaProgress,
            );
        }
        if (seqState.packFalling) {
            this.packMotion.setBurstFallRotation(seqState.direction);
        }

        // Update continuous aluminum-foil rip audio using raw frame `dt` (`PRISM-S2.4.4`)
        const tearFeedback = this.tearInteraction.getFeedback();
        const isActivelyTearing = this.tearInteraction.isDragging() || tearFeedback.autoCompleting;
        this.audioRouter.onTearProgressFrame(stageBeforeTear, firstTearDelta, dt, this.paused, isActivelyTearing);

        const ribbonBurstTick = Boolean(seqState.justBurst || this.pendingOpenBurst);

        // Start staggered card ejection cleanly right after tearSequence burst initializes `packFall`
        if (this.pendingOpenBurst) {
            this.pendingOpenBurst = false;
            this.packMotion.setStageOpen();
            const burstStartMs = performance.now();
            const snap: Omit<PackOpenSnapshot, 'openingGeneration'> = {
                packPoseXCss: packMotionState.position[0] / m.pxToWorld,
                packPoseYCss: -packMotionState.position[1] / m.pxToWorld,
                packPoseRxDeg: -packMotionState.eulerDeg[0],
                packPoseRyDeg: packMotionState.eulerDeg[1],
                packPoseRzDeg: -packMotionState.eulerDeg[2],
                packWidthCss: m.packWidthCss,
                packHeightCss: m.packHeightCss,
                maxTearY: computeMaxTearY(this.tearContour),
                tearDirection: seqState.direction,
                reducedMotion: this.reducedMotion,
                deck: this.spread.getDeck(),
            };
            this.spread.startPackOpening(snap, this.tmpViewport);
            this.burstCpuMs = performance.now() - burstStartMs;
            this.refreshUi();
        }

        // Apply pack transform, mascot wince/blink, and 97-pt tear silhouette + flying strip
        this.packView.setPackVisible(seqState.packVisible);
        this.packView.applyMotionState(packMotionState, seqState.packFallOffsetY);
        this.packView.applyMascotFeedback(effectiveDt, this.tearInteraction.getFeedback(), this.reducedMotion);
        this.packView.updateTearFrame(
            this.tearContour,
            seqState,
            12,
            'curl',
            'in-place',
            this.reducedMotion ? 0 : 1,
            this.tearDirty,
        );
        this.tearDirty = false;

        this.lastPackPos = packMotionState.position;
        this.lastPackEulerDeg = packMotionState.eulerDeg;
        this.lastPackFallOffsetY = seqState.packFallOffsetY;
        this.lastPackVisible = seqState.packVisible;

        if (this.shadowNode) {
            const showShadow = seqState.groundShadowAlpha > 0.01 && seqState.packVisible;
            this.shadowNode.active = showShadow;
            if (showShadow) {
                this.tmpPos.set(packMotionState.position[0], -1.14, -0.02);
                this.shadowNode.setPosition(this.tmpPos);
                const s = 1 - packMotionState.position[1] * 0.35;
                this.tmpScale.set(s, s, 1);
                this.shadowNode.setScale(this.tmpScale);
                if (this.shadowMat) {
                    this.tmpShadowColor.a = Math.round(255 * seqState.groundShadowAlpha);
                    this.shadowMat.setProperty('mainColor', this.tmpShadowColor);
                }
            }
        }

        // Advance 5-card spread state machine (world -> CSS Y sign inverted!)
        const packFallYCss = -seqState.packFallOffsetY / m.pxToWorld;
        this.spread.step(
            effectiveDt,
            packFallYCss,
            -packMotionState.eulerDeg[0],
            packMotionState.eulerDeg[1],
            this.tmpViewport,
        );
        this.spreadView.applyItems(this.spread.items);

        // Advance 32-band rainbow Ribbon jet unconditionally (`FX-15.2`: keep unified clock even when hidden!)
        this.ribbonJet.step({
            dt: effectiveDt,
            stageState: this.spread.stageState,
            progress: seqState.progress,
            deltaProgress: firstTearDelta,
            direction: seqState.direction,
            justBurst: ribbonBurstTick,
            packFalling: this.tearSequence.getPackFallState() !== null,
            packPoseXCss: packMotionState.position[0] / m.pxToWorld,
            packPoseYCss: -packMotionState.position[1] / m.pxToWorld,
            packPoseRxDeg: packMotionState.eulerDeg[0],
            packPoseRyDeg: packMotionState.eulerDeg[1],
            packPoseRzDeg: packMotionState.eulerDeg[2],
            packSqueeze: this.packMotion.squeezeSpring.x,
            viewportWidthCss: m.rectWidth,
            viewportHeightCss: m.rectHeight,
            packWidthCss: m.packWidthCss,
            packHeightCss: m.packHeightCss,
            reducedMotion: this.reducedMotion,
            coarsePointer: this.getEffectiveCoarsePointer(),
        });
        if (this.ribbonView && this.ribbonEnabled) {
            this.ribbonView.applyFrame(this.ribbonJet, {
                viewportWidthCss: m.rectWidth,
                packWidthCss: m.packWidthCss,
                packHeightCss: m.packHeightCss,
                pxToWorld: m.pxToWorld,
            });
        } else {
            this.ribbonView?.hideAllMeshes();
        }
        if (this.ribbonBoundsVisible) {
            this.renderRibbonDebugOverlay(m);
        }

        // Advance Tear-Tip Sparks + Confetti / Burst / Reveal Particle System (`FX-05`, `FX-14`, `FX-17`)
        if (stageBeforeTear === 'idle' && firstTearProgress > 0 && firstTearDelta > 0 && !this.reducedMotion) {
            const tipX = firstTearDirection > 0 ? firstTearProgress * 100 : 100 - firstTearProgress * 100;
            const tipY = tearYAt(this.tearContour, tipX);
            const [sx, sy] = this.projectPackLocalToCanvasCss(tipX, tipY, 8, m);
            this.particles.emitTearSparks(
                stageBeforeTear,
                firstTearProgress,
                firstTearDelta,
                sx,
                sy,
                this.reducedMotion,
                this.spread.openingGeneration,
            );
        }

        this.tmpPackStagePose.xCss = packMotionState.position[0] / m.pxToWorld;
        this.tmpPackStagePose.yCss = -packMotionState.position[1] / m.pxToWorld;
        this.tmpPackStagePose.fallYCss = packFallYCss;
        this.tmpPackStagePose.rxDeg = -packMotionState.eulerDeg[0];
        this.tmpPackStagePose.ryDeg = packMotionState.eulerDeg[1];
        this.tmpPackStagePose.rzDeg = -packMotionState.eulerDeg[2];
        this.tmpPackStagePose.packWidthCss = m.packWidthCss;
        this.tmpPackStagePose.packHeightCss = m.packHeightCss;

        this.particles.step(effectiveDt, this.tmpPackStagePose, this.tearContour, {
            viewportWidthCss: m.rectWidth,
            viewportHeightCss: m.rectHeight,
        });

        // Advance Stage Shake, Radial Screen Flare, Pack/God Aura & Pull Banner (`PRISM-S2.4.3`)
        const impactFrame = this.stageImpact.step(effectiveDt, this.tmpImpactFrame);
        const auraFrame = this.packFeedback.step(
            effectiveDt,
            this.spread.stageState,
            this.spread.getDeck().isGodPack,
            this.reducedMotion,
            this.tmpAuraFrame,
        );
        const bannerFrame = this.pullBanner.step(effectiveDt, this.tmpBannerFrame);

        const shakeX = this.feedbackEnabled ? impactFrame.shakeXCss : 0;
        const shakeY = this.feedbackEnabled ? impactFrame.shakeYCss : 0;

        // Capture base origin BEFORE applying camera shake offset so confetti keeps single-shift alignment
        const baseOriginOffsetX = this.tmpProj.stageOriginClientX - m.rectLeft - m.rectWidth * 0.5 - this.lastAppliedShakeXCss;
        const baseOriginOffsetY = this.tmpProj.stageOriginClientY - m.rectTop - m.rectHeight * 0.5 - this.lastAppliedShakeYCss;

        if (this.mainCamera) {
            this.tmpPos.set(
                this.baseCameraPos.x - shakeX * m.pxToWorld,
                this.baseCameraPos.y + shakeY * m.pxToWorld,
                this.baseCameraPos.z,
            );
            this.mainCamera.node.setPosition(this.tmpPos);
        }
        this.particleView?.setCameraShakeOffset(shakeX, shakeY);
        this.lastAppliedShakeXCss = shakeX;
        this.lastAppliedShakeYCss = shakeY;

        if (this.particleView && this.particlesEnabled) {
            this.particleView.applyFrame(this.particles, {
                viewportWidthCss: m.rectWidth,
                viewportHeightCss: m.rectHeight,
                originOffsetX: baseOriginOffsetX,
                originOffsetY: baseOriginOffsetY,
            });
        } else {
            this.particleView?.hideAllMeshes();
        }
        if (this.stageFeedbackView) {
            this.stageFeedbackView.applyFrame(
                impactFrame,
                auraFrame,
                dims.width,
                dims.height,
                m.rectWidth,
                m.rectHeight,
            );
        }
        if (this.pullBannerView) {
            this.pullBannerView.applyFrame(bannerFrame, m.rectWidth, m.rectHeight, liveUiH);
        }
        if (this.particleOriginsVisible) {
            this.renderParticleDebugOverlay(m);
        }

        this.cpuUpdateMs = performance.now() - t0;
        if (this.cpuUpdateMs > this.maxCpuUpdateMs) {
            this.maxCpuUpdateMs = this.cpuUpdateMs;
        }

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

    /* ---------- Asset Preloading & Pool Setup ---------- */

    private loadInitialAssets(): void {
        let foilEff: EffectAsset | null = null;
        let mascotEff: EffectAsset | null = null;
        let lipEff: EffectAsset | null = null;
        let mascotTex: Texture2D | null = null;

        let cardBaseEff: EffectAsset | null = null;
        let cardHoloEff: EffectAsset | null = null;
        let cardCharEff: EffectAsset | null = null;
        let cardBackEff: EffectAsset | null = null;
        let cardAuraEff: EffectAsset | null = null;
        let ribbonEff: EffectAsset | null = null;
        let particleEff: EffectAsset | null = null;
        let stageFeedbackEff: EffectAsset | null = null;

        const charPathsSet = new Set<string>();
        for (const card of CARD_POOL) {
            charPathsSet.add(card.character.resourcePath);
        }
        const deckKeys = Object.keys(FIXED_TEST_DECKS) as TestDeckId[];
        for (const k of deckKeys) {
            for (const entry of FIXED_TEST_DECKS[k].entries) {
                charPathsSet.add(entry.cardDefinition.character.resourcePath);
            }
        }
        const uniqueCharPaths = Array.from(charPathsSet);
        const charTexMap = new Map<string, Texture2D>();

        const totalNeeded = 12 + uniqueCharPaths.length;
        let done = 0;

        const tryAssemble = () => {
            if (this.isDestroyed || done < totalNeeded) return;
            if (!foilEff || !mascotEff || !lipEff || !mascotTex || !cardBaseEff) return;
            if (this.packView || this.spreadView) return;

            this.packView = new PackView(this.packRootAnchor ?? this.node, {
                foilEffect: foilEff,
                mascotEffect: mascotEff,
                lipEffect: lipEff,
                mascotTexture: mascotTex,
            });
            const initDeck = this.spread.getDeck();
            this.applyPackThemeForDeck(initDeck.isGodPack, initDeck.themeId);

            if (ribbonEff) {
                const siblingParent = this.node.scene ?? this.node;
                this.ribbonView = new RibbonJetView(siblingParent, ribbonEff);
                this.ribbonView.setEnabled(this.ribbonEnabled);
            }
            if (particleEff) {
                const siblingParent = this.node.scene ?? this.node;
                this.particleView = new OpeningParticleView(siblingParent, particleEff);
                this.particleView.setEnabled(this.particlesEnabled);
            }
            if (stageFeedbackEff && this.particleView) {
                const siblingParent = this.node.scene ?? this.node;
                const stageNode = siblingParent.getChildByName('Stage') ?? siblingParent;
                this.stageFeedbackView = new StageFeedbackView(stageNode, this.particleView.rootNode, stageFeedbackEff);
                this.stageFeedbackView.setEnabled(this.feedbackEnabled);
            }

            const fallbackTex = CardPrintBuilder.getSharedMissingPlaceholderTexture();
            this.spreadView = new CardSpreadView(this.cardsRootAnchor ?? this.node, initDeck, {
                baseEffect: cardBaseEff,
                holoEffect: cardHoloEff,
                charEffect: cardCharEff,
                backEffect: cardBackEff,
                auraEffect: cardAuraEff,
                fallbackCharTexture: fallbackTex,
                preloadedCharTextures: charTexMap,
            });

            const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
            this.ribbonJet.resetForNewPack(
                {
                    viewportWidthCss: m.rectWidth,
                    viewportHeightCss: m.rectHeight,
                    packWidthCss: m.packWidthCss,
                    packHeightCss: m.packHeightCss,
                },
                this.reducedMotion,
                this.getEffectiveCoarsePointer(),
            );
            this.particles.prepareForNewPack(
                this.spread.openingGeneration,
                initDeck.isGodPack,
                this.getEffectiveCoarsePointer(),
                this.reducedMotion,
                true,
            );
            this.packMotion.triggerIntro(this.reducedMotion);
            this.audioRouter.onPackArrive();
            this.tearDirty = true;
            this.syncTearImmediate();
            this.rescaleUiForViewport();
            this.refreshUi();
        };

        const markDone = () => {
            done++;
            tryAssemble();
        };

        resources.load('effects/pouch-foil', EffectAsset, (e, a) => {
            if (!e) foilEff = a;
            else console.error(e);
            markDone();
        });
        resources.load('effects/pouch-mascot', EffectAsset, (e, a) => {
            if (!e) mascotEff = a;
            else console.error(e);
            markDone();
        });
        resources.load('effects/pouch-tear-lip', EffectAsset, (e, a) => {
            if (!e) lipEff = a;
            else console.error(e);
            markDone();
        });
        resources.load('textures/mascot/texture', Texture2D, (e, a) => {
            if (!e) mascotTex = a;
            else console.error(e);
            markDone();
        });
        resources.load('effects/card-base', EffectAsset, (e, a) => {
            if (!e) cardBaseEff = a;
            else console.error(e);
            markDone();
        });
        resources.load('effects/card-holo', EffectAsset, (e, a) => {
            if (!e) cardHoloEff = a;
            else console.error(e);
            markDone();
        });
        resources.load('effects/card-character', EffectAsset, (e, a) => {
            if (!e) cardCharEff = a;
            else console.error(e);
            markDone();
        });
        resources.load('effects/card-back', EffectAsset, (e, a) => {
            if (!e) cardBackEff = a;
            else console.error(e);
            markDone();
        });
        resources.load('effects/card-aura', EffectAsset, (e, a) => {
            if (!e) cardAuraEff = a;
            else console.error(e);
            markDone();
        });
        resources.load('effects/ribbon-jet', EffectAsset, (e, a) => {
            if (!e) ribbonEff = a;
            else console.error(e);
            markDone();
        });
        resources.load('effects/opening-particles', EffectAsset, (e, a) => {
            if (!e) particleEff = a;
            else console.error(e);
            markDone();
        });
        resources.load('effects/stage-feedback', EffectAsset, (e, a) => {
            if (!e) stageFeedbackEff = a;
            else console.error(e);
            markDone();
        });

        for (const p of uniqueCharPaths) {
            resources.load(p, Texture2D, (err, asset) => {
                if (!err && asset) {
                    charTexMap.set(p, asset);
                } else {
                    console.error(`Failed to preload ${p}:`, err);
                }
                markDone();
            });
        }
    }

    private applyPackThemeForDeck(isGodPack: boolean, themeId: 'prism-blue' | 'solar-gold'): void {
        if (!this.packView) return;
        this.packView.setGodPack(isGodPack);
        if (!isGodPack) {
            this.packView.setTheme(themeId === 'solar-gold' ? 1 : 2);
        }
    }

    /** Projects local pouch coordinates `(lx%, ly%, localZCss)` through `MainCamera` into Canvas-local CSS `(sx, sy)`. */
    private projectPackLocalToCanvasCss(
        lxPercent: number,
        lyPercent: number,
        localZCss: number,
        m: { rectWidth: number; rectHeight: number; pxToWorld: number },
    ): [number, number] {
        const dims = this.packView?.dims ?? DEFAULT_PACK_DIMENSIONS;
        const localX = (lxPercent / 100 - 0.5) * dims.width;
        const localY = (0.5 - lyPercent / 100) * dims.height;
        const localZ = localZCss * m.pxToWorld;
        this.tmpOriginWorld.set(localX, localY, localZ);
        if (this.packRootAnchor) {
            Vec3.transformMat4(this.tmpOriginWorld, this.tmpOriginWorld, this.packRootAnchor.worldMatrix);
        }
        if (!this.mainCamera) {
            return [m.rectWidth * 0.5 + this.tmpOriginWorld.x / m.pxToWorld, m.rectHeight * 0.5 - this.tmpOriginWorld.y / m.pxToWorld];
        }
        const camW = this.mainCamera.camera?.width || m.rectWidth;
        const camH = this.mainCamera.camera?.height || m.rectHeight;
        this.mainCamera.worldToScreen(this.tmpOriginWorld, this.tmpOriginScreen);
        return [
            (this.tmpOriginScreen.x / camW) * m.rectWidth - this.lastAppliedShakeXCss,
            (1 - this.tmpOriginScreen.y / camH) * m.rectHeight - this.lastAppliedShakeYCss,
        ];
    }

    /** Captures exact current card pose (`worldPosition + 24px Z`) synchronously at `onCardRevealed` (`FX-13`). */
    private projectCardRevealToCanvasCss(
        instanceId: string,
        m: { rectWidth: number; rectHeight: number; pxToWorld: number; packWidthCss: number },
    ): { sx: number; sy: number; baseRadius: number } {
        const item = this.spread.items.find((it) => it.instanceId === instanceId);
        const f = item?.lastFrame;
        const cssZ = f ? f.cssZ : 0;
        const persp = STAGE_PERSP_FOCAL / Math.max(200, STAGE_PERSP_FOCAL - (cssZ + 24));
        const baseRadius = m.packWidthCss * 0.34 * persp;

        if (!this.mainCamera) {
            const x = m.rectWidth * 0.5 + (f ? f.cssX : 0) * persp;
            const y = m.rectHeight * 0.4 + (m.rectHeight * 0.1 + (f ? f.cssY : 0)) * persp;
            return { sx: x, sy: y, baseRadius };
        }

        const wp = f ? f.worldPosition : [0, 0, 0];
        this.tmpOriginWorld.set(wp[0], wp[1], wp[2] + 24 * m.pxToWorld);
        const camW = this.mainCamera.camera?.width || m.rectWidth;
        const camH = this.mainCamera.camera?.height || m.rectHeight;
        this.mainCamera.worldToScreen(this.tmpOriginWorld, this.tmpOriginScreen);
        return {
            sx: (this.tmpOriginScreen.x / camW) * m.rectWidth - this.lastAppliedShakeXCss,
            sy: (1 - this.tmpOriginScreen.y / camH) * m.rectHeight - this.lastAppliedShakeYCss,
            baseRadius,
        };
    }

    /* ---------- Unified Coordinates, Metrics & Strict 3D Raycast ---------- */

    private computeMetrics(
        vpOut: CardViewportMetrics,
        projOut: SpreadViewportProjection,
    ): {
        rectLeft: number;
        rectTop: number;
        rectWidth: number;
        rectHeight: number;
        visibleWorldH: number;
        pxToWorld: number;
        baseCardWidthCss: number;
        packWidthCss: number;
        packHeightCss: number;
    } {
        const rect = game.canvas?.getBoundingClientRect();
        const rectLeft = rect?.left ?? 0;
        const rectTop = rect?.top ?? 0;
        const rectWidth = Math.max(1, rect?.width ?? 1280);
        const rectHeight = Math.max(1, rect?.height ?? 720);

        const camZ = this.mainCamera?.node.position.z ?? 4.9;
        const fovRad = ((this.mainCamera?.fov ?? 45) * Math.PI) / 180;
        const visibleWorldH = 2 * camZ * Math.tan(fovRad * 0.5);
        const pxToWorld = visibleWorldH / rectHeight;

        const cardWWorld = this.spreadView?.getCardWorldWidth() ?? DEFAULT_CARD_DIMENSIONS.width;
        const baseCardWidthCss = cardWWorld / pxToWorld;

        const packDims = this.packView?.dims ?? DEFAULT_PACK_DIMENSIONS;
        const packHeightCss = packDims.height / pxToWorld;
        const packWidthCss = packDims.width / pxToWorld;

        const rawZoomScale = Math.min(1.32, (rectWidth * 0.78) / Math.max(1, baseCardWidthCss));
        const perspZoom = 1400 / (1400 - 260);
        const rawProjW = baseCardWidthCss * rawZoomScale * perspZoom;
        const rawProjH = rawProjW * 1.4;
        const zoomSafeMul = Math.min(1, (rectWidth * 0.88) / Math.max(1, rawProjW), (rectHeight * 0.74) / Math.max(1, rawProjH));

        vpOut.viewportWidthCss = rectWidth;
        vpOut.viewportHeightCss = rectHeight;
        vpOut.referenceCardWidthCss = baseCardWidthCss;
        vpOut.cardWorldWidth = cardWWorld;
        vpOut.cameraDistanceZ = camZ;
        vpOut.zoomSafeScaleMultiplier = zoomSafeMul;

        let stageOriginX = rectLeft + rectWidth * 0.5;
        let stageOriginY = rectTop + rectHeight * 0.5;
        let zoomCenterX = rectLeft + rectWidth * 0.5;
        let zoomCenterY = rectTop + rectHeight * 0.46;

        if (this.mainCamera) {
            const camW = this.mainCamera.camera?.width || rectWidth;
            const camH = this.mainCamera.camera?.height || rectHeight;
            this.tmpOriginWorld.set(0, 0, 0);
            this.mainCamera.worldToScreen(this.tmpOriginWorld, this.tmpOriginScreen);
            stageOriginX = rectLeft + (this.tmpOriginScreen.x / camW) * rectWidth;
            stageOriginY = rectTop + (1 - this.tmpOriginScreen.y / camH) * rectHeight;

            const zoomYWorld = rectHeight * 0.04 * pxToWorld;
            const zoomZWorld = camZ * (260 / 1400);
            this.tmpOriginWorld.set(0, zoomYWorld, zoomZWorld);
            this.mainCamera.worldToScreen(this.tmpOriginWorld, this.tmpOriginScreen);
            zoomCenterX = rectLeft + (this.tmpOriginScreen.x / camW) * rectWidth;
            zoomCenterY = rectTop + (1 - this.tmpOriginScreen.y / camH) * rectHeight;
        }

        const zoomW = rawProjW * zoomSafeMul;
        projOut.viewportLeftCss = rectLeft;
        projOut.viewportTopCss = rectTop;
        projOut.viewportWidthCss = rectWidth;
        projOut.viewportHeightCss = rectHeight;
        projOut.referenceCardWidthCss = baseCardWidthCss;
        projOut.stageOriginClientX = stageOriginX;
        projOut.stageOriginClientY = stageOriginY;
        projOut.zoomCenterClientX = zoomCenterX;
        projOut.zoomCenterClientY = zoomCenterY;
        projOut.zoomWidthCss = zoomW;
        projOut.zoomHeightCss = zoomW * 1.4;

        return {
            rectLeft,
            rectTop,
            rectWidth,
            rectHeight,
            visibleWorldH,
            pxToWorld,
            baseCardWidthCss,
            packWidthCss,
            packHeightCss,
        };
    }

    private hitTestPackStrict3D(clientX: number, clientY: number): boolean {
        if (!this.packView || !this.mainCamera || !this.lastPackVisible || this.packMotion.getStageState() === 'open') {
            return false;
        }
        const rect = game.canvas?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return false;
        const u = (clientX - rect.left) / rect.width;
        const vTopDown = (clientY - rect.top) / rect.height;
        if (u < 0 || u > 1 || vTopDown < 0 || vTopDown > 1) return false;

        const camW = this.mainCamera.camera?.width || rect.width;
        const camH = this.mainCamera.camera?.height || rect.height;
        this.mainCamera.screenPointToRay(u * camW, (1 - vTopDown) * camH, this.tmpRay);

        Mat4.invert(this.tmpInvWorld, this.packView.root.worldMatrix);
        Vec3.transformMat4(this.tmpLocalO, this.tmpRay.o, this.tmpInvWorld);
        Vec3.transformMat4Normal(this.tmpLocalD, this.tmpRay.d, this.tmpInvWorld);

        if (Math.abs(this.tmpLocalD.z) < 1e-6) return false;
        const t = (0 - this.tmpLocalO.z) / this.tmpLocalD.z;
        if (t <= 0) return false;

        const hx = this.tmpLocalO.x + this.tmpLocalD.x * t;
        const hy = this.tmpLocalO.y + this.tmpLocalD.y * t;
        return isLocalPackPointHit(
            hx,
            hy,
            this.packView.dims,
            this.tearContour,
            this.tearSequence.p.x,
            this.tearSequence.getDirection(),
        );
    }

    private hitTestCardsStrict3D(clientX: number, clientY: number): string | null {
        if (!this.spreadView || !this.mainCamera) return null;
        const rect = game.canvas?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return null;
        const u = (clientX - rect.left) / rect.width;
        const vTopDown = (clientY - rect.top) / rect.height;
        if (u < 0 || u > 1 || vTopDown < 0 || vTopDown > 1) return null;

        const camW = this.mainCamera.camera?.width || rect.width;
        const camH = this.mainCamera.camera?.height || rect.height;
        this.mainCamera.screenPointToRay(u * camW, (1 - vTopDown) * camH, this.tmpRay);
        const hitItem = this.spreadView.hitTestStrict3D(this.tmpRay, this.spread.items);
        return hitItem?.instanceId ?? null;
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

    private updatePackPointerFromClient(clientX: number, clientY: number): void {
        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        const nx = Math.max(-1, Math.min(1, ((clientX - m.rectLeft) / m.rectWidth) * 2 - 1));
        const ny = Math.max(-1, Math.min(1, ((clientY - m.rectTop) / m.rectHeight) * 2 - 1));

        const uiTrans = this.node.getComponent(UITransform);
        const uiW = uiTrans?.width || 1280;
        const uiH = uiTrans?.height || 720;
        const camY = this.mainCamera?.node.position.y ?? -0.06;
        const packH = (this.packView?.dims ?? DEFAULT_PACK_DIMENSIONS).height;
        const packScreenUiH = uiH * (packH / m.visibleWorldH);
        const pixelsPerUnit = uiH / m.visibleWorldH;

        const uiX = ((clientX - m.rectLeft) / m.rectWidth) * uiW;
        const uiY = (1 - (clientY - m.rectTop) / m.rectHeight) * uiH;
        const packCenterUiX = uiW * 0.5 + this.lastPackPos[0] * pixelsPerUnit;
        const packCenterUiY = uiH * 0.5 + (this.lastPackPos[1] - camY) * pixelsPerUnit + packScreenUiH * 0.02;

        this.pointer.nx = nx;
        this.pointer.ny = ny;
        this.pointer.relX = (uiX - packCenterUiX) / packScreenUiH;
        this.pointer.relY = (packCenterUiY - uiY) / packScreenUiH;
        this.pointer.inside = true;
    }

    /* ---------- Unified Single-Router Pointer & Capture-Phase Keyboard Inputs ---------- */

    private bindWebInputs(): void {
        const canvas = game.canvas;
        if (!canvas || this.webEventsBound) return;
        this.webEventsBound = true;
        canvas.style.touchAction = 'none';
        if (canvas.tabIndex < 0) canvas.tabIndex = 0;

        canvas.addEventListener('pointerdown', this.onCanvasPointerDown);
        canvas.addEventListener('lostpointercapture', this.onLostPointerCapture);
        window.addEventListener('pointermove', this.onWindowPointerMove);
        window.addEventListener('pointerup', this.onWindowPointerUp);
        window.addEventListener('pointercancel', this.onWindowPointerCancel);
        window.addEventListener('blur', this.onWindowBlur);
        window.addEventListener('resize', this.onWindowResize);
        window.addEventListener('keydown', this.onWindowKeyDown, true);
        document.documentElement?.addEventListener('pointerleave', this.onDocumentLeave);
        document.addEventListener('visibilitychange', this.onVisibilityChange);
    }

    private unbindWebInputs(): void {
        const canvas = game.canvas;
        if (canvas && this.webEventsBound) {
            canvas.removeEventListener('pointerdown', this.onCanvasPointerDown);
            canvas.removeEventListener('lostpointercapture', this.onLostPointerCapture);
        }
        if (this.webEventsBound) {
            window.removeEventListener('pointermove', this.onWindowPointerMove);
            window.removeEventListener('pointerup', this.onWindowPointerUp);
            window.removeEventListener('pointercancel', this.onWindowPointerCancel);
            window.removeEventListener('blur', this.onWindowBlur);
            window.removeEventListener('resize', this.onWindowResize);
            window.removeEventListener('keydown', this.onWindowKeyDown, true);
            document.documentElement?.removeEventListener('pointerleave', this.onDocumentLeave);
            document.removeEventListener('visibilitychange', this.onVisibilityChange);
            this.webEventsBound = false;
        }
    }

    private readonly onWindowResize = (): void => {
        if (this.isDestroyed) return;
        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        this.lastViewportW = m.rectWidth;
        this.lastViewportH = m.rectHeight;
        this.spread.updateViewportLayout(m.rectWidth, m.rectHeight, m.baseCardWidthCss);
        this.ribbonJet.fitBounds(m.rectWidth, m.rectHeight, m.packWidthCss, m.packHeightCss, this.reducedMotion);
        this.rescaleUiForViewport();
    };

    private readonly onCanvasPointerDown = (e: PointerEvent): void => {
        if (this.isDestroyed || !this.packView || !this.spreadView) return;
        this.audio.unlock();
        const overUi = this.isClientPointOverUi(e.clientX, e.clientY);
        if (overUi) {
            this.uiFocused = true;
            return;
        }
        this.uiFocused = false;
        try {
            game.canvas?.focus?.();
        } catch {
            // ignore focus restrictions
        }

        const stage = this.spread.stageState;
        if (stage === 'enter' || stage === 'idle') {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            this.updatePackPointerFromClient(e.clientX, e.clientY);
            const hit = this.hitTestPackStrict3D(e.clientX, e.clientY);
            const accepted = this.tearInteraction.onPointerDown(
                {
                    pointerId: e.pointerId,
                    clientX: e.clientX,
                    clientY: e.clientY,
                    button: e.button,
                    pointerType: e.pointerType,
                },
                this.packMotion,
                hit,
            );
            if (accepted) {
                this.audioRouter.onPackGrabbed();
                this.tearSequence.cancelAutoDemo();
                if (this.activePackPointerId === null) {
                    this.activePackPointerId = e.pointerId;
                    try {
                        game.canvas?.setPointerCapture(e.pointerId);
                    } catch {
                        // ignore capture errors on synthetic pointers
                    }
                }
            }
            return;
        }

        // Open / Spread phases route cleanly to multi-card spread interaction
        this.pointer.inside = false;
        this.computeMetrics(this.tmpViewport, this.tmpProj);
        const strictHitId = this.hitTestCardsStrict3D(e.clientX, e.clientY);
        const res = this.spreadInteraction.onPointerDown(
            {
                pointerId: e.pointerId,
                pointerType: e.pointerType || 'mouse',
                button: e.button,
                clientX: e.clientX,
                clientY: e.clientY,
                strictHitInstanceId: strictHitId,
                overUi: false,
            },
            this.spread,
            this.tmpProj,
        );
        if (res.captured) {
            try {
                game.canvas?.setPointerCapture(e.pointerId);
            } catch {
                // ignore synthetic pointer errors
            }
        }
    };

    private readonly onWindowPointerMove = (e: PointerEvent): void => {
        if (this.isDestroyed || !this.packView || !this.spreadView) return;
        const overUi = this.isClientPointOverUi(e.clientX, e.clientY);
        const stage = this.spread.stageState;

        if (stage === 'enter' || stage === 'idle') {
            if (!overUi) {
                this.updatePackPointerFromClient(e.clientX, e.clientY);
            } else {
                this.pointer.inside = false;
            }
            if (this.tearInteraction.isDragging() || this.tearInteraction.hasTrackedPointer(e.pointerId)) {
                const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
                const wasWincing = this.tearInteraction.getFeedback().wincing;
                const updated = this.tearInteraction.onPointerMove(
                    {
                        pointerId: e.pointerId,
                        clientX: e.clientX,
                        clientY: e.clientY,
                        buttons: e.buttons,
                        pointerType: e.pointerType,
                    },
                    this.packMotion,
                    this.tearContour,
                    m.packWidthCss,
                    m.packHeightCss,
                );
                if (!wasWincing && this.tearInteraction.getFeedback().wincing) {
                    this.audioRouter.onTearWinceStart();
                }
                if (updated) {
                    this.tearDirty = true;
                    this.refreshUi();
                }
            } else if (this.feedbackEnabled) {
                const peekRes = this.packFeedback.samplePointerMove(
                    e.clientX,
                    stage,
                    this.tearSequence.p.to,
                    this.tearInteraction.isDragging(),
                    this.spread.getDeck(),
                    this.reducedMotion,
                );
                if (peekRes && peekRes.triggered) {
                    this.applyShakePeekResult(peekRes);
                }
            }
            return;
        }

        this.pointer.inside = false;
        this.computeMetrics(this.tmpViewport, this.tmpProj);
        this.spreadInteraction.onPointerMove(
            {
                pointerId: e.pointerId,
                pointerType: e.pointerType || 'mouse',
                button: e.button,
                clientX: e.clientX,
                clientY: e.clientY,
                strictHitInstanceId: null,
                overUi,
            },
            this.spread,
            this.tmpProj,
        );
    };

    private readonly onWindowPointerUp = (e: PointerEvent): void => {
        if (this.isDestroyed || !this.packView || !this.spreadView) return;
        const overUi = this.isClientPointOverUi(e.clientX, e.clientY);
        const stage = this.spread.stageState;

        if (stage === 'enter' || stage === 'idle') {
            if (this.activePackPointerId === e.pointerId) {
                this.activePackPointerId = null;
            }
            const hitEnd = !overUi && this.hitTestPackStrict3D(e.clientX, e.clientY);
            const hadMovedDrag = this.tearInteraction.hasMovedDrag();
            const wasWincing = this.tearInteraction.getFeedback().wincing;
            const pToBefore = this.tearSequence.p.to;
            const ended = this.tearInteraction.endDrag(e.pointerId, 'up', this.packMotion, hitEnd);
            try {
                if (game.canvas?.hasPointerCapture?.(e.pointerId)) {
                    game.canvas.releasePointerCapture(e.pointerId);
                }
            } catch {
                // ignore synthetic pointer release errors
            }
            if (!wasWincing && this.tearInteraction.getFeedback().wincing) {
                this.audioRouter.onTearWinceStart();
            }
            if (ended && hadMovedDrag && pToBefore <= 0.54) {
                this.audioRouter.onTearRelease(wasWincing, true);
            } else if (ended && !this.tearInteraction.getFeedback().autoCompleting) {
                this.audioRouter.onStopRip();
            }
            if (ended) {
                this.tearDirty = true;
            }
            if (e.pointerType !== 'mouse') {
                this.pointer.inside = false;
            }
            this.refreshUi();
            return;
        }

        this.computeMetrics(this.tmpViewport, this.tmpProj);
        const strictHitId = !overUi ? this.hitTestCardsStrict3D(e.clientX, e.clientY) : null;
        const upRes = this.spreadInteraction.onPointerUp(
            {
                pointerId: e.pointerId,
                pointerType: e.pointerType || 'mouse',
                button: e.button,
                clientX: e.clientX,
                clientY: e.clientY,
                strictHitInstanceId: strictHitId,
                overUi,
            },
            this.spread,
            this.tmpProj,
        );
        if (upRes.outcome === 'zoomed' || upRes.outcome === 'unzoomed' || upRes.outcome === 'zoom-outside-exit') {
            this.audioRouter.onUiClick();
        }
        this.refreshUi();
    };

    private readonly onWindowPointerCancel = (e: PointerEvent): void => {
        if (this.activePackPointerId === e.pointerId) {
            this.activePackPointerId = null;
        }
        const hadMovedDrag = this.tearInteraction.hasMovedDrag();
        const wasWincing = this.tearInteraction.getFeedback().wincing;
        const pToBefore = this.tearSequence.p.to;
        const ended = this.tearInteraction.endDrag(e.pointerId, 'cancel', this.packMotion, false);
        if (ended && hadMovedDrag && pToBefore <= 0.54) {
            this.audioRouter.onTearRelease(wasWincing, true);
        } else {
            this.audioRouter.onStopRip();
        }
        if (ended) {
            this.tearDirty = true;
        }
        this.spreadInteraction.onPointerCancelOrLostCapture(e.pointerId, this.spread);
        this.pointer.inside = false;
    };

    private readonly onLostPointerCapture = (e: PointerEvent): void => {
        if (this.activePackPointerId === e.pointerId) {
            this.activePackPointerId = null;
        }
        const hadMovedDrag = this.tearInteraction.hasMovedDrag();
        const wasWincing = this.tearInteraction.getFeedback().wincing;
        const pToBefore = this.tearSequence.p.to;
        const ended = this.tearInteraction.endDrag(e.pointerId, 'lostcapture', this.packMotion, false);
        if (ended && hadMovedDrag && pToBefore <= 0.54) {
            this.audioRouter.onTearRelease(wasWincing, true);
        } else {
            this.audioRouter.onStopRip();
        }
        if (ended) {
            this.tearDirty = true;
        }
        this.spreadInteraction.onPointerCancelOrLostCapture(e.pointerId, this.spread);
        this.pointer.inside = false;
    };

    private readonly onWindowBlur = (): void => {
        this.activePackPointerId = null;
        const hadMovedDrag = this.tearInteraction.hasMovedDrag();
        const wasWincing = this.tearInteraction.getFeedback().wincing;
        const pToBefore = this.tearSequence.p.to;
        const ended = this.tearInteraction.endDrag(undefined, 'blur', this.packMotion, false);
        if (ended && hadMovedDrag && pToBefore <= 0.54) {
            this.audioRouter.onTearRelease(wasWincing, true);
        } else {
            this.audioRouter.onStopRip();
        }
        if (ended) {
            this.tearDirty = true;
        }
        this.spreadInteraction.onWindowBlur(this.spread);
        this.packFeedback.clearPointerTracking();
        this.pointer.inside = false;
    };

    private readonly onVisibilityChange = (): void => {
        if (document.hidden) {
            this.audioRouter.onStopRip();
        }
    };

    private readonly onDocumentLeave = (e: PointerEvent): void => {
        if (e.target === document.documentElement) {
            this.pointer.inside = false;
            this.packFeedback.clearPointerTracking();
            this.spreadInteraction.onPointerLeave(e.pointerId, this.spread);
        }
    };

    private readonly onWindowKeyDown = (e: KeyboardEvent): void => {
        if (this.isDestroyed) return;
        this.audio.unlock();
        const target = e.target as HTMLElement | null;
        const active = document.activeElement as HTMLElement | null;
        const isFormField =
            (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) ||
            (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT'));
        if (isFormField) return;

        if (e.key === 'Tab') {
            this.uiFocused = false;
        }

        const stage = this.spread.stageState;
        if (stage === 'enter' || stage === 'idle') {
            if (!e.repeat && !this.uiFocused && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                this.triggerFinishOpening();
            }
            return;
        }

        const res = this.spreadInteraction.onKeyDown(e.key, e.repeat, this.uiFocused, this.spread);
        if (res.action !== 'none') {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Escape') {
                e.preventDefault();
            }
            if (res.action === 'zoomed' || res.action === 'unzoomed' || res.action === 'escape-zoom') {
                this.audioRouter.onUiClick();
            }
            this.refreshUi();
        }
    };

    /* ---------- State Transitions & Actions ---------- */

    private triggerFinishOpening(): boolean {
        if (!this.packView || !this.spreadView) return false;
        if (this.spread.stageState === 'open' || this.spread.stageState === 'spread') return false;

        this.activePackPointerId = null;
        const wasWincing = this.tearInteraction.getFeedback().wincing;
        this.tearInteraction.endDrag(undefined, 'reset', this.packMotion);
        this.packMotion.setStageOpen();
        const canvasH = game.canvas?.getBoundingClientRect().height || 720;
        const fired = this.tearSequence.triggerFinish(this.reducedMotion, canvasH);
        if (fired) {
            if (!wasWincing) {
                this.audioRouter.onTearWinceStart();
            }
            this.pendingJustBurst = !this.reducedMotion;
            if (this.reducedMotion) {
                this.packView.setPackVisible(false);
            }
            this.syncTearImmediate();
        }
        return fired;
    }

    private triggerShakePackPeek(source: ShakePeekSource = 'button'): boolean {
        if (!this.feedbackEnabled || !this.packView) return false;
        const res = this.packFeedback.triggerShakePeek(
            this.spread.stageState,
            this.tearSequence.p.to,
            this.spread.getDeck(),
            source,
            this.reducedMotion,
        );
        if (!res.triggered) return false;
        this.applyShakePeekResult(res);
        return true;
    }

    private applyShakePeekResult(res: ShakePeekResult): void {
        if (res.interruptedEnter) {
            this.packMotion.interruptIntroForPeek();
            this.spread.setStageIdle();
        }
        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        this.packMotion.applyPeekImpulse(
            res.rzVelDeg,
            res.xVelCssPx,
            res.yUpVelCssPx,
            res.squeezeVelImpulse,
            m.pxToWorld,
            this.reducedMotion,
        );

        if (!this.reducedMotion && res.sparkPoints.length > 0) {
            const screenPts: Array<{ x: number; y: number }> = [];
            for (let i = 0; i < res.sparkPoints.length; i++) {
                const pt = res.sparkPoints[i];
                const [sx, sy] = this.projectPackLocalToCanvasCss(pt.lx, pt.ly, pt.lz, m);
                screenPts.push({ x: sx, y: sy });
            }
            this.particles.emitShakePeekSparks(
                this.spread.openingGeneration,
                res.topRarity,
                res.isGodPack,
                screenPts,
                this.reducedMotion,
            );
        }

        this.audioRouter.onShakePeek(res.maxRank);
        this.pushEvent(`packPeek:${res.topRarity}`, this.spread.openingGeneration);
        this.refreshUi();
    }

    private handleToggleLuckArmed(): boolean {
        const decision = this.packFeedback.toggleLuckArmed(this.spread.stageState, this.tearSequence.p.to);
        this.pushEvent(decision.luckArmed ? 'luckArmed' : 'luckUnarmed', this.spread.openingGeneration);

        if ((decision.action === 'awaken-sealed' || decision.action === 'restore-sealed') && this.packView && this.spreadView) {
            const nextDeck = getFixedTestDeck(decision.nextDeckId);
            this.activeDeckId = nextDeck.id;
            const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
            this.spread.swapSealedDeck(nextDeck, this.tmpViewport);
            this.spreadView.applyDeck(nextDeck);
            this.applyPackThemeForDeck(nextDeck.isGodPack, nextDeck.themeId);
            this.particles.prepareForNewPack(
                this.spread.openingGeneration,
                nextDeck.isGodPack,
                this.getEffectiveCoarsePointer(),
                this.reducedMotion,
                false,
            );

            if (decision.shouldAwakenAnimation && this.feedbackEnabled) {
                this.packMotion.triggerLuckAwakening(m.pxToWorld, this.reducedMotion);
                if (!this.reducedMotion) {
                    const [sx, sy] = this.projectPackLocalToCanvasCss(50, 50, 18, m);
                    this.particles.emitLuckAwakenBurst(
                        this.spread.openingGeneration,
                        sx,
                        sy,
                        m.packWidthCss,
                        this.getEffectiveCoarsePointer(),
                        this.reducedMotion,
                    );
                }
                this.pushEvent('luckAwakened', this.spread.openingGeneration);
                if (decision.shouldShakePeek) {
                    this.triggerShakePackPeek('awaken');
                }
            }
        }

        this.refreshUi();
        return decision.luckArmed;
    }

    private resetForPlayAgain(nextDeckId?: TestDeckId): void {
        if (!this.packView || !this.spreadView) return;

        if (nextDeckId) {
            this.packFeedback.setSelectedBaseDeckId(nextDeckId);
            if (this.packFeedback.isLuckArmed()) {
                this.packFeedback.consumeLuckOnBurst();
            }
            this.activeDeckId = nextDeckId;
        } else {
            this.activeDeckId = this.packFeedback.getDeckIdForFreshPack();
        }
        const deck = getFixedTestDeck(this.activeDeckId);

        this.stageImpact.reset();
        this.pullBanner.hide();
        this.packFeedback.resetForNewPack(false);
        this.audioRouter.onResetForNewPack();
        this.lastAppliedShakeXCss = 0;
        this.lastAppliedShakeYCss = 0;
        if (this.mainCamera) {
            this.mainCamera.node.setPosition(this.baseCameraPos);
        }
        this.particleView?.setCameraShakeOffset(0, 0);

        this.activePackPointerId = null;
        this.pendingJustBurst = false;
        this.pendingOpenBurst = false;
        this.tearInteraction.reset();
        this.spreadInteraction.reset(this.spread);

        this.tearContour = generateTearLine();
        this.tearSequence.reset();
        this.packView.resetStripAttachment();
        this.packView.invalidateTearCache();
        this.packView.regenerateCreases();
        this.packView.resetMascotFeedback();
        this.packView.setPackVisible(true);
        this.applyPackThemeForDeck(deck.isGodPack, deck.themeId);

        this.packMotion.triggerIntro(this.reducedMotion);
        this.audioRouter.onPackArrive();

        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        this.spreadView.applyDeck(deck);
        this.spread.resetForNewPack(deck, this.tmpViewport);
        this.spreadView.applyItems(this.spread.items);
        this.ribbonJet.resetForNewPack(
            {
                viewportWidthCss: m.rectWidth,
                viewportHeightCss: m.rectHeight,
                packWidthCss: m.packWidthCss,
                packHeightCss: m.packHeightCss,
            },
            this.reducedMotion,
            this.getEffectiveCoarsePointer(),
        );
        this.ribbonView?.hideAllMeshes();
        this.particles.prepareForNewPack(
            this.spread.openingGeneration,
            deck.isGodPack,
            this.getEffectiveCoarsePointer(),
            this.reducedMotion,
            false,
        );

        this.tearDirty = true;
        this.syncTearImmediate();
        this.refreshUi();
    }

    private syncTearImmediate(): void {
        if (!this.packView) return;
        const dims = this.packView.dims ?? DEFAULT_PACK_DIMENSIONS;
        const seqState = this.tearSequence.step(0, this.tearContour, dims, this.reducedMotion, false);
        this.packView.setPackVisible(seqState.packVisible);
        this.packView.updateTearFrame(
            this.tearContour,
            seqState,
            12,
            'curl',
            'in-place',
            this.reducedMotion ? 0 : 1,
            true,
        );
        this.tearDirty = false;
        this.lastPackFallOffsetY = seqState.packFallOffsetY;
        this.lastPackVisible = seqState.packVisible;
    }

    private pushEvent(event: string, generation: number): void {
        this.eventLog.push({ event, generation, timeSec: Number(this.spread.clockSec.toFixed(4)) });
        if (this.eventLog.length > 64) this.eventLog.shift();
    }

    private pushCardEvent(event: string, ctx: CardEventContext): void {
        this.eventLog.push({
            event,
            generation: ctx.openingGeneration,
            instanceId: ctx.instanceId,
            idx: ctx.idx,
            slot: ctx.slot,
            cardId: ctx.cardDefinition.id,
            timeSec: Number(this.spread.clockSec.toFixed(4)),
        });
        if (this.eventLog.length > 64) this.eventLog.shift();
    }

    /* ---------- Procedural Stage Backdrop & Shadow ---------- */

    private buildStageBackdrop(stageNode: Node): void {
        this.backdropTex = this.createBackdropTexture();

        const bgW = 18;
        const bgH = 12;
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
        this.backdropMat.initialize({ effectName: 'builtin-unlit', defines: { USE_TEXTURE: true } });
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
        const sw = 1.65;
        const sd = 0.56;
        this.shadowMesh = utils.MeshUtils.createMesh({
            positions: [
                -sw * 0.5, 0, -sd * 0.5,
                -sw * 0.5, 0, +sd * 0.5,
                +sw * 0.5, 0, +sd * 0.5,
                +sw * 0.5, 0, -sd * 0.5,
            ],
            normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
            uvs: [0, 0, 0, 1, 1, 1, 1, 0],
            indices: [0, 1, 2, 0, 2, 3],
            minPos: new Vec3(-sw * 0.5, -0.01, -sd * 0.5),
            maxPos: new Vec3(sw * 0.5, 0.01, sd * 0.5),
        });
        this.shadowMat = new Material();
        this.shadowMat.initialize({
            effectName: 'builtin-unlit',
            technique: 1,
            defines: { USE_TEXTURE: true },
        });
        this.shadowMat.setProperty('mainTexture', this.shadowTex);
        this.shadowMat.setProperty('mainColor', new Color(255, 255, 255, 190));

        this.shadowNode = new Node('PackGroundShadow');
        this.shadowNode.parent = stageNode;
        this.shadowNode.setPosition(0, -1.14, -0.02);
        const shMr = this.shadowNode.addComponent(MeshRenderer);
        shMr.mesh = this.shadowMesh;
        shMr.setSharedMaterial(this.shadowMat, 0);
        shMr.shadowCastingMode = 0;
        shMr.receiveShadow = 0;
    }

    private createBackdropTexture(): Texture2D {
        const w = 512;
        const h = 512;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#070b09';
        ctx.fillRect(0, 0, w, h);

        const glow = ctx.createRadialGradient(w * 0.5, h * 0.36, 12, w * 0.5, h * 0.36, w * 0.62);
        glow.addColorStop(0, 'rgba(30, 56, 44, 0.72)');
        glow.addColorStop(0.65, 'rgba(13, 21, 17, 0.38)');
        glow.addColorStop(1, 'rgba(7, 11, 9, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = 'rgba(255, 255, 255, 0.024)';
        for (let x = 0; x < w; x += 12) {
            const edgeFactor = Math.abs(x / w - 0.5) * 2;
            if (edgeFactor > 0.32) {
                ctx.fillRect(x, 0, 2, h);
            }
        }

        const tex = new Texture2D();
        tex.image = new ImageAsset(canvas);
        tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        tex.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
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
        g.addColorStop(0, 'rgba(0, 0, 0, 0.68)');
        g.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        const tex = new Texture2D();
        tex.image = new ImageAsset(canvas);
        tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        return tex;
    }

    /* ---------- Minimal Formal HUD + Collapsible Debug Panel ---------- */

    private buildUi(): void {
        const controls = new Node('OpeningControls');
        controls.layer = Layers.Enum.UI_2D;
        controls.parent = this.node;
        controls.addComponent(UITransform).setContentSize(1280, 720);
        const ctrlWidget = controls.addComponent(Widget);
        ctrlWidget.isAlignTop = ctrlWidget.isAlignBottom = ctrlWidget.isAlignLeft = ctrlWidget.isAlignRight = true;
        ctrlWidget.top = ctrlWidget.bottom = ctrlWidget.left = ctrlWidget.right = 0;

        // Top-left Formal Header
        const topPanel = new Node('TopStatus');
        topPanel.layer = Layers.Enum.UI_2D;
        topPanel.parent = controls;
        topPanel.addComponent(UITransform).setContentSize(460, 52);
        const topW = topPanel.addComponent(Widget);
        topW.isAlignTop = true;
        topW.isAlignLeft = true;
        topW.top = 14;
        topW.left = 18;
        this.titleLabel = this.makeText(topPanel, 'Title', 'PRISM · 启封台', 0, 10, 19, 'left');
        this.stageSubLabel = this.makeText(topPanel, 'Subtitle', 'MIXED · READY', 0, -14, 13, 'left');

        // Top-right Mute & Debug Toggle (`Debug: OFF` by default)
        const topActions = new Node('TopActions');
        topActions.layer = Layers.Enum.UI_2D;
        topActions.parent = controls;
        topActions.addComponent(UITransform).setContentSize(204, 40);
        const actW = topActions.addComponent(Widget);
        actW.isAlignTop = true;
        actW.isAlignRight = true;
        actW.top = 14;
        actW.right = 18;
        const muteBtn = this.makeButton(topActions, 'MuteToggleBtn', -56, 0, 84, 32, '声音: 开', () => {
            this.audio.toggleMute();
            this.refreshUi();
        });
        this.muteToggleBg = muteBtn.bg;
        this.muteToggleLabel = muteBtn.label;
        const dbgBtn = this.makeButton(topActions, 'DebugToggleBtn', 46, 0, 106, 32, 'Debug: OFF', () => {
            this.audioRouter.onUiClick();
            this.debugPanelVisible = !this.debugPanelVisible;
            this.refreshUi();
        });
        this.debugToggleLabel = dbgBtn.label;

        // Floating Pull Banner (`top: 74px`, unaffected by stage shake)
        this.pullBannerView = new PullBannerView(controls);

        // Bottom Formal Action Dock (`摇包验包`, `一键翻开 (N)`, `再开一包`, `欧皇待命/欧皇已装填` + Hint)
        const bottomHud = new Node('BottomFormalHud');
        this.bottomHudNode = bottomHud;
        bottomHud.layer = Layers.Enum.UI_2D;
        bottomHud.parent = controls;
        bottomHud.addComponent(UITransform).setContentSize(520, 86);
        const bottomW = bottomHud.addComponent(Widget);
        this.bottomHudWidget = bottomW;
        bottomW.isAlignBottom = true;
        bottomW.isAlignHorizontalCenter = true;
        bottomW.bottom = 12;

        this.hintLabel = this.makeText(bottomHud, 'HintLabel', '按住卡包拖动撕开 · 点击直接拆封', 0, 28, 14, 'center');

        const actionDock = new Node('BottomActionDock');
        this.bottomActionsNode = actionDock;
        actionDock.layer = Layers.Enum.UI_2D;
        actionDock.parent = bottomHud;
        actionDock.addComponent(UITransform).setContentSize(480, 42);
        actionDock.setPosition(0, -12, 0);

        const shakePeekBtn = this.makeButton(actionDock, 'ShakePeekBtn', -84, 0, 132, 36, '摇包验包', () => {
            this.triggerShakePackPeek('button');
        });
        this.shakePeekBtnNode = shakePeekBtn.node;

        const flipAllBtn = this.makeButton(actionDock, 'FlipAllBtn', -154, 0, 140, 36, '一键翻开 (5)', () => {
            this.audioRouter.onUiClick();
            this.spread.triggerFlipAll();
            this.refreshUi();
        });
        this.flipAllBtnNode = flipAllBtn.node;
        this.flipAllBtnLabel = flipAllBtn.label;
        this.paintButtonBg(flipAllBtn.bg, 140, 36, true);

        const playAgainBtn = this.makeButton(actionDock, 'PlayAgainBtn', 0, 0, 128, 36, '再开一包', () => {
            this.audioRouter.onUiClick();
            this.resetForPlayAgain();
        });
        this.playAgainBtnNode = playAgainBtn.node;

        const luckBtn = this.makeButton(actionDock, 'LuckSwitchBtn', 84, 0, 144, 36, '欧皇待命', () => {
            this.audioRouter.onUiClick();
            this.handleToggleLuckArmed();
        });
        this.luckBtnNode = luckBtn.node;
        this.luckBtnBg = luckBtn.bg;
        this.luckBtnLabel = luckBtn.label;

        // Ribbon Anchor/Bounds overlay (`JET-15`, hidden by default)
        const ribbonDbgNode = new Node('RibbonDebugOverlay');
        ribbonDbgNode.layer = Layers.Enum.UI_2D;
        ribbonDbgNode.parent = controls;
        ribbonDbgNode.addComponent(UITransform).setContentSize(1280, 720);
        this.ribbonDebugGfx = ribbonDbgNode.addComponent(Graphics);
        ribbonDbgNode.active = false;

        // Particle emitter origin overlay (`FX-18`, hidden by default)
        const particleDbgNode = new Node('ParticleDebugOverlay');
        particleDbgNode.layer = Layers.Enum.UI_2D;
        particleDbgNode.parent = controls;
        particleDbgNode.addComponent(UITransform).setContentSize(1280, 720);
        this.particleDebugGfx = particleDbgNode.addComponent(Graphics);
        particleDbgNode.active = false;

        // Collapsible Debug Dock (hidden by default)
        const debugDock = new Node('DebugDock');
        this.debugDockNode = debugDock;
        debugDock.layer = Layers.Enum.UI_2D;
        debugDock.parent = controls;
        debugDock.addComponent(UITransform).setContentSize(720, 300);
        const dbgW = debugDock.addComponent(Widget);
        dbgW.isAlignBottom = true;
        dbgW.isAlignHorizontalCenter = true;
        dbgW.bottom = 86;

        // Row 1: 5 Fixed Test Decks (3 baseline + 2 catalog verification decks) + God toggle
        const r1Y = 120;
        const deckConfigs: Array<{ id: TestDeckId; label: string; x: number }> = [
            { id: 'mixed', label: 'Deck: Mixed', x: -290 },
            { id: 'foil-variant', label: 'Deck: Foil', x: -180 },
            { id: 'all-high-rarity', label: 'Deck: GodPack', x: -70 },
            { id: 'catalog-a', label: 'Deck: Cat A', x: 40 },
            { id: 'catalog-b', label: 'Deck: Cat B', x: 150 },
        ];
        for (const cfg of deckConfigs) {
            const btn = this.makeButton(debugDock, `Deck_${cfg.id}`, cfg.x, r1Y, 104, 30, cfg.label, () => {
                this.audioRouter.onUiClick();
                this.resetForPlayAgain(cfg.id);
            });
            this.deckButtons.set(cfg.id, btn.bg);
        }
        const godBtn = this.makeButton(debugDock, 'GodPackToggleBtn', 266, r1Y, 112, 30, 'God: OFF', () => {
            if (!this.packView) return;
            this.audioRouter.onUiClick();
            this.packView.setGodPack(!this.packView.getGodPack());
            this.refreshUi();
        });
        this.godBtnLabel = godBtn.label;

        // Row 2: Flow & Timing Controls
        const r2Y = 84;
        this.makeButton(debugDock, 'FinishBtn', -235, r2Y, 102, 30, 'Finish Tear', () => {
            this.audioRouter.onUiClick();
            this.triggerFinishOpening();
        });
        this.makeButton(debugDock, 'SkipBtn', -124, r2Y, 102, 30, 'Skip Spread', () => {
            this.audioRouter.onUiClick();
            const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
            void m;
            this.spread.skipToSpread(this.tmpViewport);
            this.particles.bindGeneration(this.spread.openingGeneration);
            this.spreadView?.applyItems(this.spread.items);
            this.refreshUi();
        });
        const pauseBtn = this.makeButton(debugDock, 'PauseBtn', -18, r2Y, 94, 30, 'Pause: OFF', () => {
            this.audioRouter.onUiClick();
            this.setPausedState(!this.paused);
        });
        this.pauseBtnLabel = pauseBtn.label;

        const slowBtn = this.makeButton(debugDock, 'SlowMoBtn', 90, r2Y, 106, 30, 'Speed: 1.0x', () => {
            this.audioRouter.onUiClick();
            this.timeScale = this.timeScale < 0.9 ? 1 : 0.25;
            this.refreshUi();
        });
        this.slowMoBtnLabel = slowBtn.label;

        const redBtn = this.makeButton(debugDock, 'ReducedBtn', 214, r2Y, 122, 30, 'Reduced: OFF', () => {
            this.audioRouter.onUiClick();
            this.reducedMotion = !this.reducedMotion;
            this.spread.setReducedMotion(this.reducedMotion);
            this.particles.setReducedMotion(this.reducedMotion);
            this.stageImpact.setReducedMotion(this.reducedMotion);
            this.pullBanner.setReducedMotion(this.reducedMotion);
            this.audioRouter.setReducedMotion(this.reducedMotion);
            this.refreshUi();
        });
        this.reducedBtnLabel = redBtn.label;

        // Row 3: Ribbon Debug Controls (`JET-15`)
        const r3Y = 48;
        const ribbonBtn = this.makeButton(debugDock, 'RibbonToggleBtn', -215, r3Y, 124, 30, 'Ribbon: ON', () => {
            this.audioRouter.onUiClick();
            this.ribbonEnabled = !this.ribbonEnabled;
            this.ribbonView?.setEnabled(this.ribbonEnabled);
            this.refreshUi();
        });
        this.ribbonBtnLabel = ribbonBtn.label;

        const ptrModeBtn = this.makeButton(debugDock, 'PointerModeBtn', -78, r3Y, 130, 30, 'Mode: Auto', () => {
            this.audioRouter.onUiClick();
            const order: Array<'auto' | 'fine' | 'coarse'> = ['auto', 'fine', 'coarse'];
            this.ribbonPointerMode = order[(order.indexOf(this.ribbonPointerMode) + 1) % order.length];
            this.refreshUi();
        });
        this.pointerModeBtnLabel = ptrModeBtn.label;

        const layerBtn = this.makeButton(debugDock, 'RibbonLayerBtn', 72, r3Y, 146, 30, 'Layer: All', () => {
            this.audioRouter.onUiClick();
            const modes: RibbonLayerDebugMode[] = ['all', 'band-only', 'seam-only', 'glow-only', 'mote-only'];
            const cur = this.ribbonView?.getLayerMode() ?? 'all';
            const next = modes[(modes.indexOf(cur) + 1) % modes.length];
            this.ribbonView?.setLayerMode(next);
            this.refreshUi();
        });
        this.ribbonLayerBtnLabel = layerBtn.label;

        const boundsBtn = this.makeButton(debugDock, 'RibbonBoundsBtn', 218, r3Y, 124, 30, 'Bounds: OFF', () => {
            this.audioRouter.onUiClick();
            this.setRibbonBoundsVisible(!this.ribbonBoundsVisible);
        });
        this.ribbonBoundsBtnLabel = boundsBtn.label;

        // Row 4: Particle Debug Controls (`FX-18`)
        const r4Y = 12;
        const fxBtn = this.makeButton(debugDock, 'ParticlesToggleBtn', -235, r4Y, 102, 30, 'FX: ON', () => {
            this.audioRouter.onUiClick();
            this.particlesEnabled = !this.particlesEnabled;
            this.particleView?.setEnabled(this.particlesEnabled);
            this.refreshUi();
        });
        this.particlesBtnLabel = fxBtn.label;

        const pLayerBtn = this.makeButton(debugDock, 'ParticleLayerBtn', -114, r4Y, 122, 30, 'FX-L: ALL', () => {
            this.audioRouter.onUiClick();
            const cur = this.particleView?.getLayerVisibility() ?? { rings: true, sparks: true, confetti: true };
            if (cur.rings && cur.sparks && cur.confetti) {
                this.particleView?.setLayerVisibility({ rings: true, sparks: false, confetti: false });
            } else if (cur.rings && !cur.sparks) {
                this.particleView?.setLayerVisibility({ rings: false, sparks: true, confetti: false });
            } else if (cur.sparks && !cur.confetti) {
                this.particleView?.setLayerVisibility({ rings: false, sparks: false, confetti: true });
            } else {
                this.particleView?.setLayerVisibility({ rings: true, sparks: true, confetti: true });
            }
            this.refreshUi();
        });
        this.particleLayerBtnLabel = pLayerBtn.label;

        this.makeButton(debugDock, 'TestBurstBtn', 0, r4Y, 92, 30, 'Test Burst', () => {
            this.audioRouter.onUiClick();
            const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
            const [mx, my] = this.projectPackLocalToCanvasCss(50, 16, 20, m);
            this.particles.emitDebugTestBurst(
                mx,
                my,
                m.packWidthCss,
                this.packView?.getGodPack() ?? false,
                this.getEffectiveCoarsePointer(),
            );
            this.refreshUi();
        });

        const previewBtn = this.makeButton(debugDock, 'PreviewRarityBtn', 118, r4Y, 128, 30, 'Preview: Foil', () => {
            this.audioRouter.onUiClick();
            const presets: Array<{ rarity: CardRarity; foil: CardFoilVariant; label: string }> = [
                { rarity: 'common', foil: 'reverse', label: 'Preview: Foil' },
                { rarity: 'rare', foil: 'none', label: 'Preview: Rare' },
                { rarity: 'holo', foil: 'none', label: 'Preview: Holo' },
                { rarity: 'ultra', foil: 'none', label: 'Preview: Ultra' },
                { rarity: 'secret', foil: 'none', label: 'Preview: Secret' },
            ];
            const spec = presets[this.particlePreviewIdx % presets.length];
            this.particlePreviewIdx = (this.particlePreviewIdx + 1) % presets.length;
            const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
            this.particles.emitDebugRevealPreview(
                spec.rarity,
                spec.foil,
                m.rectWidth * 0.5,
                m.rectHeight * 0.5,
                m.packWidthCss * 0.34,
                this.getEffectiveCoarsePointer(),
            );
            if (this.particlePreviewBtnLabel) {
                this.particlePreviewBtnLabel.string = spec.label;
            }
            this.refreshUi();
        });
        this.particlePreviewBtnLabel = previewBtn.label;

        const origBtn = this.makeButton(debugDock, 'OriginsBtn', 238, r4Y, 96, 30, 'Origins: OFF', () => {
            this.audioRouter.onUiClick();
            this.setParticleOriginsVisible(!this.particleOriginsVisible);
        });
        this.particleOriginsBtnLabel = origBtn.label;

        // Row 5: S2.4.3 Feedback Debug Controls (`FEEDBACK-15`)
        const r5Y = -24;
        const fbToggleBtn = this.makeButton(debugDock, 'FeedbackToggleBtn', -235, r5Y, 118, 30, 'Feedback: ON', () => {
            this.audioRouter.onUiClick();
            this.feedbackEnabled = !this.feedbackEnabled;
            this.stageFeedbackView?.setEnabled(this.feedbackEnabled);
            if (!this.feedbackEnabled) {
                this.stageImpact.reset();
                this.pullBanner.hide();
            }
            this.refreshUi();
        });
        this.feedbackBtnLabel = fbToggleBtn.label;

        this.makeButton(debugDock, 'ImpactUltraBtn', -112, r5Y, 112, 30, 'Impact: Ultra', () => {
            this.audioRouter.onUiClick();
            if (this.feedbackEnabled) {
                this.stageImpact.trigger('ultra', this.reducedMotion);
                this.pullBanner.show('ULTRA RARE HIT', '超稀有金卡 · Helios (逆闪异画)');
            }
            this.refreshUi();
        });

        this.makeButton(debugDock, 'ImpactSecretBtn', 8, r5Y, 116, 30, 'Impact: Secret', () => {
            this.audioRouter.onUiClick();
            if (this.feedbackEnabled) {
                this.stageImpact.trigger('secret', this.reducedMotion);
                this.pullBanner.show('SECRET RARE DISCOVERED', '秘藏幻彩出货 · Astral (棱镜星尘)');
            }
            this.refreshUi();
        });

        this.makeButton(debugDock, 'TestGodBannerBtn', 128, r5Y, 112, 30, 'God Banner', () => {
            this.audioRouter.onUiClick();
            if (this.feedbackEnabled) {
                this.pullBanner.showGodPackBanner();
            }
            this.refreshUi();
        });

        this.makeButton(debugDock, 'DebugPeekBtn', 238, r5Y, 96, 30, 'Debug Peek', () => {
            this.triggerShakePackPeek('debug');
        });

        // Row 6: S2.4.4 Audio Controls
        const r6Y = -60;
        const audioMuteBtn = this.makeButton(debugDock, 'AudioMuteBtn', -235, r6Y, 104, 30, 'SFX: ON', () => {
            this.audio.toggleMute();
            this.refreshUi();
        });
        this.debugAudioMuteLabel = audioMuteBtn.label;

        this.makeButton(debugDock, 'AudioVolDownBtn', -126, r6Y, 96, 30, 'Vol -10%', () => {
            this.audio.unlock();
            this.audio.setMasterVolume(this.audio.getMasterVolume() - 0.1);
            this.audioRouter.onUiClick();
            this.refreshUi();
        });

        const volUpBtn = this.makeButton(debugDock, 'AudioVolUpBtn', -18, r6Y, 104, 30, 'Vol+: 78%', () => {
            this.audio.unlock();
            this.audio.setMasterVolume(this.audio.getMasterVolume() + 0.1);
            this.audioRouter.onUiClick();
            this.refreshUi();
        });
        this.debugAudioVolLabel = volUpBtn.label;

        this.makeButton(debugDock, 'TestGodBurstSfxBtn', 100, r6Y, 114, 30, 'SFX: GodBurst', () => {
            this.audio.unlock();
            this.audio.burst(true);
            this.refreshUi();
        });

        this.makeButton(debugDock, 'TestSecretFlipSfxBtn', 228, r6Y, 122, 30, 'SFX: SecretFlip', () => {
            this.audio.unlock();
            this.audio.cardFlip('secret', 2);
            this.refreshUi();
        });

        // Row 7: Live Orbit / Ribbon / Particles / Feedback / Audio Telemetry
        this.debugInfoLabel = this.makeText(debugDock, 'DebugInfo', 'Stage: -- | Gen: 0', 0, -102, 13, 'center');

        this.rescaleUiForViewport();
        this.refreshUi();
    }

    private setPausedState(paused: boolean): void {
        this.paused = paused;
        if (paused) {
            this.audioRouter.onStopRip();
        }
        this.tearSequence.setPaused(paused);
        this.spread.setPaused(paused);
        this.refreshUi();
    }

    private getEffectiveCoarsePointer(): boolean {
        if (this.ribbonPointerMode === 'coarse') return true;
        if (this.ribbonPointerMode === 'fine') return false;
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            ? window.matchMedia('(pointer: coarse)').matches
            : false;
    }

    private setParticleOriginsVisible(visible: boolean): void {
        this.particleOriginsVisible = visible;
        if (this.particleDebugGfx) {
            this.particleDebugGfx.node.active = visible;
            if (!visible) {
                this.particleDebugGfx.clear();
            } else {
                const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
                this.renderParticleDebugOverlay(m);
            }
        }
        this.refreshUi();
    }

    private renderParticleDebugOverlay(m: { rectWidth: number; rectHeight: number }): void {
        const gfx = this.particleDebugGfx;
        if (!gfx || !this.particleOriginsVisible) return;
        gfx.clear();

        const uiTrans = this.node.getComponent(UITransform);
        const uiW = uiTrans?.width || 1280;
        const uiH = uiTrans?.height || 720;

        for (let i = 0; i < this.particles.originMarkers.length; i++) {
            const mk = this.particles.originMarkers[i];
            if (mk.ttl <= 0) continue;
            const ux = (mk.x / m.rectWidth - 0.5) * uiW;
            const uy = (0.5 - mk.y / m.rectHeight) * uiH;
            gfx.strokeColor =
                mk.source === 'pack-burst'
                    ? new Color(255, 212, 84, 240)
                    : mk.source === 'card-reveal'
                      ? new Color(255, 102, 220, 240)
                      : new Color(92, 230, 255, 240);
            gfx.lineWidth = 2;
            gfx.circle(ux, uy, 8);
            gfx.moveTo(ux - 11, uy);
            gfx.lineTo(ux + 11, uy);
            gfx.moveTo(ux, uy - 11);
            gfx.lineTo(ux, uy + 11);
            gfx.stroke();
        }
    }

    private setRibbonBoundsVisible(visible: boolean): void {
        this.ribbonBoundsVisible = visible;
        if (this.ribbonDebugGfx) {
            this.ribbonDebugGfx.node.active = visible;
            if (!visible) {
                this.ribbonDebugGfx.clear();
            } else {
                const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
                this.renderRibbonDebugOverlay(m);
            }
        }
        this.refreshUi();
    }

    private renderRibbonDebugOverlay(m: {
        rectLeft: number;
        rectTop: number;
        rectWidth: number;
        rectHeight: number;
        pxToWorld: number;
        packWidthCss: number;
        packHeightCss: number;
    }): void {
        const gfx = this.ribbonDebugGfx;
        if (!gfx || !this.ribbonBoundsVisible || !this.mainCamera) return;
        gfx.clear();

        const uiTrans = this.node.getComponent(UITransform);
        const uiW = uiTrans?.width || 1280;
        const uiH = uiTrans?.height || 720;
        const camW = this.mainCamera.camera?.width || m.rectWidth;
        const camH = this.mainCamera.camera?.height || m.rectHeight;

        const unit = m.packWidthCss / 100;
        const svgTopLocalYCss = -m.packHeightCss * 0.5 + m.packHeightCss * 0.106 - m.packWidthCss * 0.6;
        const b = this.ribbonJet.clipBbox;
        const anchorNode = this.ribbonView?.anchorNode;
        if (!anchorNode) return;
        const wm = anchorNode.worldMatrix;

        const svgToUi = (sx: number, sy: number): [number, number] => {
            const lx = (sx - 50) * unit * m.pxToWorld;
            const ly = -(svgTopLocalYCss + sy * unit) * m.pxToWorld;
            this.tmpOriginWorld.set(lx, ly, 0);
            Vec3.transformMat4(this.tmpOriginWorld, this.tmpOriginWorld, wm);
            this.mainCamera!.worldToScreen(this.tmpOriginWorld, this.tmpOriginScreen);
            const u = this.tmpOriginScreen.x / camW;
            const v = this.tmpOriginScreen.y / camH;
            return [(u - 0.5) * uiW, (v - 0.5) * uiH];
        };

        const [x0, y0] = svgToUi(b.x, b.y);
        const [x1, y1] = svgToUi(b.x + b.width, b.y);
        const [x2, y2] = svgToUi(b.x + b.width, b.y + b.height);
        const [x3, y3] = svgToUi(b.x, b.y + b.height);
        gfx.strokeColor = new Color(92, 230, 255, 220);
        gfx.lineWidth = 1.6;
        gfx.moveTo(x0, y0);
        gfx.lineTo(x1, y1);
        gfx.lineTo(x2, y2);
        gfx.lineTo(x3, y3);
        gfx.close();
        gfx.stroke();

        // Anchor origin crosshair at (50, jetStartY)
        const [ax, ay] = svgToUi(50, this.ribbonJet.jetStartY);
        gfx.strokeColor = new Color(255, 212, 84, 240);
        gfx.lineWidth = 2.0;
        gfx.moveTo(ax - 10, ay);
        gfx.lineTo(ax + 10, ay);
        gfx.moveTo(ax, ay - 10);
        gfx.lineTo(ax, ay + 10);
        gfx.stroke();
    }

    private rescaleUiForViewport(): void {
        const rect = game.canvas?.getBoundingClientRect();
        const vw = rect?.width ?? 1280;
        const vh = rect?.height ?? 720;
        const uiH = view.getVisibleSize().height || this.node.getComponent(UITransform)?.height || 720;
        const cssToUi = uiH / Math.max(1, vh);
        if (this.debugDockNode) {
            const scale = cssToUi * (vw < 760 ? Math.max(0.48, (vw - 16) / 720) : 1);
            this.debugDockNode.setScale(scale, scale, 1);
        }
        if (this.bottomHudNode) {
            const narrowFit = vw < 480 ? Math.max(0.72, (vw - 16) / 460) : 1;
            const hudScale = cssToUi * narrowFit;
            this.bottomHudNode.setScale(hudScale, hudScale, 1);
            if (this.bottomHudWidget) {
                this.bottomHudWidget.bottom = 12 * cssToUi;
                this.bottomHudWidget.updateAlignment();
            }
        }
        if (this.bottomActionsNode) {
            this.bottomActionsNode.setScale(1, 1, 1);
        }
    }

    private refreshUi(): void {
        const stage = this.spread.stageState;
        const unrevealed = this.spread.getUnrevealedCount();
        const isSealed = stage === 'enter' || stage === 'idle';
        const isSpread = stage === 'spread';
        const isGod = this.packView?.getGodPack() ?? false;
        const luckArmed = this.packFeedback.isLuckArmed();
        const themeIdx = this.packView?.getThemeIndex() ?? 2;
        const theme = PACK_THEMES[themeIdx] ?? PACK_THEMES[2];

        if (this.stageSubLabel) {
            const modeTag =
                this.activeDeckId === 'mixed'
                    ? 'MIXED'
                    : this.activeDeckId === 'foil-variant'
                      ? 'FOIL-VAR'
                      : this.activeDeckId === 'all-high-rarity'
                        ? 'GOD-HIGH'
                        : this.activeDeckId === 'catalog-a'
                          ? 'CATALOG-A'
                          : 'CATALOG-B';
            this.stageSubLabel.string = `${modeTag} · ${isGod ? 'GOD PACK' : theme.code} · ${stage.toUpperCase()} (${this.measuredFps} FPS)`;
        }

        if (this.hintLabel) {
            this.hintLabel.node.active = !this.debugPanelVisible;
            if (isSealed) {
                const peekHint = this.packFeedback.getLastHintText();
                if (this.tearSequence.p.to > 0) {
                    this.hintLabel.string = '继续拖动或点击封口拆封';
                } else if (peekHint) {
                    this.hintLabel.string = peekHint;
                } else {
                    this.hintLabel.string = '按住封口横向拖动撕开 · 可先摇包透视稀有度';
                }
            } else if (stage === 'open') {
                this.hintLabel.string = '';
            } else {
                this.hintLabel.string = this.spread.zoomedInstanceId
                    ? '点击或按 Esc 退出检视'
                    : unrevealed > 0
                      ? '点击/滑动翻开卡牌 · 已翻开卡牌点击放大'
                      : '点击任意卡牌放大检视 · 再开一包重置';
            }
        }

        if (this.shakePeekBtnNode) {
            this.shakePeekBtnNode.active = isSealed && this.tearSequence.p.to <= 0.05;
            this.shakePeekBtnNode.setPosition(-84, 0, 0);
        }
        if (this.flipAllBtnNode && this.flipAllBtnLabel) {
            this.flipAllBtnNode.active = isSpread && unrevealed > 0;
            this.flipAllBtnLabel.string = `一键翻开 (${unrevealed})`;
            this.flipAllBtnNode.setPosition(-154, 0, 0);
        }
        if (this.playAgainBtnNode) {
            this.playAgainBtnNode.active = isSpread;
            this.playAgainBtnNode.setPosition(unrevealed > 0 ? 0 : -84, 0, 0);
        }
        if (this.luckBtnNode && this.luckBtnBg && this.luckBtnLabel) {
            this.luckBtnNode.active = true;
            this.luckBtnLabel.string = this.packFeedback.getLuckLabel();
            this.paintButtonBg(this.luckBtnBg, 144, 36, false, luckArmed);
            const luckX = isSealed
                ? (this.tearSequence.p.to <= 0.05 ? 84 : 0)
                : isSpread
                  ? (unrevealed > 0 ? 154 : 84)
                  : 0;
            this.luckBtnNode.setPosition(luckX, 0, 0);
        }

        const audioMuted = this.audio.isMuted();
        const audioVolPct = Math.round(this.audio.getMasterVolume() * 100);
        if (this.muteToggleLabel) {
            this.muteToggleLabel.string = audioMuted ? '声音: 静音' : '声音: 开';
        }
        if (this.muteToggleBg) {
            this.paintButtonBg(this.muteToggleBg, 84, 32, !audioMuted);
        }
        if (this.debugToggleLabel) {
            this.debugToggleLabel.string = this.debugPanelVisible ? 'Debug: ON' : 'Debug: OFF';
        }
        if (this.debugAudioMuteLabel) {
            this.debugAudioMuteLabel.string = audioMuted ? 'SFX: MUTE' : 'SFX: ON';
        }
        if (this.debugAudioVolLabel) {
            this.debugAudioVolLabel.string = `Vol+: ${audioVolPct}%`;
        }
        if (this.debugDockNode) {
            this.debugDockNode.active = this.debugPanelVisible;
        }
        if (this.pauseBtnLabel) {
            this.pauseBtnLabel.string = this.paused ? 'Pause: ON' : 'Pause: OFF';
        }
        if (this.slowMoBtnLabel) {
            this.slowMoBtnLabel.string = this.timeScale < 0.9 ? 'Speed: 0.25x' : 'Speed: 1.0x';
        }
        if (this.reducedBtnLabel) {
            this.reducedBtnLabel.string = this.reducedMotion ? 'Reduced: ON' : 'Reduced: OFF';
        }
        if (this.godBtnLabel) {
            this.godBtnLabel.string = isGod ? 'God: ON' : 'God: OFF';
        }
        if (this.ribbonBtnLabel) {
            this.ribbonBtnLabel.string = this.ribbonEnabled ? 'Ribbon: ON' : 'Ribbon: OFF';
        }
        if (this.pointerModeBtnLabel) {
            this.pointerModeBtnLabel.string =
                this.ribbonPointerMode === 'auto'
                    ? `Mode: Auto(${this.getEffectiveCoarsePointer() ? 'C' : 'F'})`
                    : this.ribbonPointerMode === 'coarse'
                      ? 'Mode: Coarse'
                      : 'Mode: Fine';
        }
        if (this.ribbonLayerBtnLabel) {
            const lm = this.ribbonView?.getLayerMode() ?? 'all';
            this.ribbonLayerBtnLabel.string = `Layer: ${lm}`;
        }
        if (this.ribbonBoundsBtnLabel) {
            this.ribbonBoundsBtnLabel.string = this.ribbonBoundsVisible ? 'Bounds: ON' : 'Bounds: OFF';
        }
        if (this.particlesBtnLabel) {
            this.particlesBtnLabel.string = this.particlesEnabled ? 'FX: ON' : 'FX: OFF';
        }
        if (this.particleLayerBtnLabel) {
            const l = this.particleView?.getLayerVisibility() ?? { rings: true, sparks: true, confetti: true };
            this.particleLayerBtnLabel.string =
                l.rings && l.sparks && l.confetti
                    ? 'FX-L: ALL'
                    : l.rings
                      ? 'FX-L: Ring'
                      : l.sparks
                        ? 'FX-L: Spark'
                        : 'FX-L: Confetti';
        }
        if (this.particleOriginsBtnLabel) {
            this.particleOriginsBtnLabel.string = this.particleOriginsVisible ? 'Origins: ON' : 'Origins: OFF';
        }
        if (this.feedbackBtnLabel) {
            this.feedbackBtnLabel.string = this.feedbackEnabled ? 'Feedback: ON' : 'Feedback: OFF';
        }
        this.deckButtons.forEach((gfx, id) => {
            this.paintButtonBg(gfx, 104, 30, this.activeDeckId === id);
        });
        if (this.debugInfoLabel && this.debugPanelVisible) {
            const dc = director.root?.device?.numDrawCalls ?? 0;
            const orbitS = this.spread.orbitStartedAtSec !== null ? this.spread.orbitStartedAtSec.toFixed(2) : '--';
            const ribV = this.ribbonView?.getTelemetry().vertexCount ?? 0;
            const pTel = this.particles.getTelemetry();
            const aTel = this.audio.getTelemetry();
            this.debugInfoLabel.string = `Gen ${this.spread.openingGeneration} | Orbit@${orbitS}s | Rib ${this.ribbonJet.activeBandCount}/32 V:${ribV} | FX C:${pTel.visibleConfettiCount}/${pTel.activeConfettiCount} S:${pTel.activeSparkCount} R:${pTel.activeRingCount} | SFX V:${aTel.activeVoiceCount}/D:${aTel.droppedVoiceCount} | DC:${dc} (${this.cpuUpdateMs.toFixed(2)}ms)`;
        }
    }

    private makeText(
        parent: Node,
        name: string,
        text: string,
        x: number,
        y: number,
        fontSize: number,
        align: 'left' | 'center',
    ): Label {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.parent = parent;
        node.setPosition(x, y, 0);
        node.addComponent(UITransform).setContentSize(align === 'left' ? 460 : 520, fontSize + 10);
        const label = node.addComponent(Label);
        label.string = text;
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 4;
        label.horizontalAlign = align === 'left' ? Label.HorizontalAlign.LEFT : Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.color = new Color(236, 244, 240, 245);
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
        this.interactiveUiTargets.push({ node, ui });

        const bg = node.addComponent(Graphics);
        this.paintButtonBg(bg, w, h, false);

        const button = node.addComponent(Button);
        button.transition = Button.Transition.SCALE;
        button.zoomScale = 0.96;
        node.on(Button.EventType.CLICK, onClick);

        const lblNode = new Node('Label');
        lblNode.layer = Layers.Enum.UI_2D;
        lblNode.parent = node;
        lblNode.addComponent(UITransform).setContentSize(w - 8, h);
        const label = lblNode.addComponent(Label);
        label.string = text;
        label.fontSize = 13;
        label.lineHeight = 16;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.color = Color.WHITE;

        return { node, bg, label };
    }

    private paintButtonBg(g: Graphics, w: number, h: number, active: boolean, goldHighlight = false): void {
        g.clear();
        if (goldHighlight) {
            g.fillColor = new Color(92, 68, 18, 240);
            g.strokeColor = new Color(255, 206, 84, 255);
        } else {
            g.fillColor = active ? new Color(36, 132, 78, 235) : new Color(20, 26, 23, 215);
            g.strokeColor = active ? new Color(116, 236, 168, 255) : new Color(255, 255, 255, 72);
        }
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

    /* ---------- Debug Inspection Hook (`__PRISM_OPENING_DEBUG__`) ---------- */

    private registerDebugHook(): void {
        const hook: OpeningDebugHook = {
            isReady: () => Boolean(this.packView && this.spreadView),
            getState: () => {
                const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
                const proj = this.spreadView
                    ? this.spreadView.getProjectedCardMetrics(
                          this.mainCamera,
                          { left: m.rectLeft, top: m.rectTop, width: m.rectWidth, height: m.rectHeight },
                          this.spread.items,
                      )
                    : { cards: [], unionBounds: null };

                const sorted = this.frameSamplesMs.slice().sort((a, b) => a - b);
                const p50 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.5)] : this.measuredFrameMs;
                const p95 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.95)] : this.measuredFrameMs;
                const maxMs = sorted.length ? sorted[sorted.length - 1] : this.measuredFrameMs;
                const unrevealed = this.spread.getUnrevealedCount();

                return {
                    ready: Boolean(this.packView && this.spreadView),
                    stageState: this.spread.stageState,
                    packStageState: this.packMotion.getStageState(),
                    openingGeneration: this.spread.openingGeneration,
                    deckId: this.activeDeckId,
                    isGodPack: this.packView?.getGodPack() ?? false,
                    themeIndex: this.packView?.getThemeIndex() ?? 2,
                    reducedMotion: this.reducedMotion,
                    paused: this.paused,
                    timeScale: this.timeScale,
                    debugPanelVisible: this.debugPanelVisible,
                    packVisible: this.lastPackVisible,
                    packFallOffsetY: this.lastPackFallOffsetY,
                    packPosition: this.lastPackPos,
                    tearProgress: this.tearSequence.p.x,
                    clockSec: this.spread.clockSec,
                    openedAtSec: this.spread.openedAtSec,
                    orbitStartedAtSec: this.spread.orbitStartedAtSec,
                    spreadReady: this.spread.spreadReady,
                    unrevealedCount: unrevealed,
                    zoomedInstanceId: this.spread.zoomedInstanceId,
                    focusedSlot: this.spread.focusedSlot,
                    cards: proj.cards.map((pc, i) => {
                        const it = this.spread.items[i];
                        const f = it?.lastFrame;
                        return {
                            ...pc,
                            worldPos: f ? [...f.worldPosition] : [0, 0, 0],
                            cssX: f ? f.cssX : 0,
                            cssY: f ? f.cssY : 0,
                            cssZ: f ? f.cssZ : 0,
                            cssScale: f ? f.cssScale : 1,
                            rxDeg: f ? f.rxDeg : 0,
                            tiltRyDeg: f ? f.tiltRyDeg : 0,
                            flipDeg: f ? f.flipDeg : 180,
                            rzDeg: f ? f.rzDeg : 0,
                            elevated: it?.elevated ?? false,
                            charOpacity: f ? f.charOpacity : 0,
                            charPopWorldZOffset: f ? f.charPopWorldZOffset : 0,
                            backAuraActive: f ? f.backAura.active : false,
                            backGlowAlpha: f ? f.backAura.glowAlpha : 0,
                        };
                    }),
                    unionBounds: proj.unionBounds,
                    viewport: {
                        rectLeft: m.rectLeft,
                        rectTop: m.rectTop,
                        rectWidth: m.rectWidth,
                        rectHeight: m.rectHeight,
                        baseCardWidthCss: Number(m.baseCardWidthCss.toFixed(2)),
                        packWidthCss: Number(m.packWidthCss.toFixed(2)),
                        packHeightCss: Number(m.packHeightCss.toFixed(2)),
                        zoomSafeScaleMultiplier: Number((this.tmpViewport.zoomSafeScaleMultiplier ?? 1).toFixed(4)),
                    },
                    ui: {
                        flipAllVisible: Boolean(this.flipAllBtnNode?.activeInHierarchy),
                        flipAllLabel: this.flipAllBtnLabel?.string ?? '',
                        playAgainVisible: Boolean(this.playAgainBtnNode?.activeInHierarchy),
                        hintText: this.hintLabel?.node.activeInHierarchy ? this.hintLabel.string : '',
                    },
                    stats: {
                        fps: this.measuredFps,
                        avgFrameMs: Number(this.measuredFrameMs.toFixed(2)),
                        p50FrameMs: Number(p50.toFixed(2)),
                        p95FrameMs: Number(p95.toFixed(2)),
                        maxFrameMs: Number(maxMs.toFixed(2)),
                        cpuUpdateMs: Number(this.cpuUpdateMs.toFixed(3)),
                        maxCpuUpdateMs: Number(this.maxCpuUpdateMs.toFixed(3)),
                        burstCpuMs: Number(this.burstCpuMs.toFixed(3)),
                        drawCalls: director.root?.device?.numDrawCalls ?? 0,
                        resources: this.spreadView?.getResourceSummary() ?? null,
                    },
                    ribbon: (() => {
                        const rTel = this.ribbonView?.getTelemetry();
                        const tipX =
                            this.tearSequence.getDirection() > 0
                                ? this.tearSequence.p.x * 100
                                : 100 - this.tearSequence.p.x * 100;
                        const a = this.ribbonJet.frozenAnchor;
                        return {
                            enabled: this.ribbonEnabled,
                            coarsePointer: this.getEffectiveCoarsePointer(),
                            layerMode: this.ribbonView?.getLayerMode() ?? 'all',
                            boundsVisible: this.ribbonBoundsVisible,
                            ribbonActive: this.ribbonJet.shouldRender && this.ribbonEnabled,
                            activeBandCount: this.ribbonJet.activeBandCount,
                            tipX: Number(tipX.toFixed(2)),
                            colorOffset: this.ribbonJet.colorOffset,
                            jetStartY: Number(this.ribbonJet.jetStartY.toFixed(3)),
                            jetRadius0: Number(this.ribbonJet.jetRadius0.toFixed(3)),
                            jetReach: Number(this.ribbonJet.jetReach.toFixed(2)),
                            farDist: Number(this.ribbonJet.farDist.toFixed(2)),
                            tailDist: Number(this.ribbonJet.tailDist.toFixed(2)),
                            waveCarry: Number(this.ribbonJet.waveCarry.toFixed(3)),
                            glowAlpha: Number(this.ribbonJet.glowAlpha.toFixed(4)),
                            drained: this.ribbonJet.jetDrained,
                            anchorFrozen: a.frozen,
                            anchorPosCss: [Number(a.xCss.toFixed(2)), Number(a.yCss.toFixed(2))],
                            anchorEulerDeg: [Number(a.rxDeg.toFixed(2)), Number(a.ryDeg.toFixed(2)), Number(a.rzDeg.toFixed(2))],
                            anchorScale: [Number(a.scaleX.toFixed(4)), Number(a.scaleY.toFixed(4))],
                            vertexCount: rTel?.vertexCount ?? 0,
                            indexCount: rTel?.indexCount ?? 0,
                            meshUpdateCount: rTel?.meshUpdateCount ?? 0,
                            curveSampleMs: rTel?.curveSampleMs ?? 0,
                            triangulateMs: rTel?.triangulateMs ?? 0,
                            uploadMs: rTel?.uploadMs ?? 0,
                            totalCpuMs: rTel?.totalCpuMs ?? 0,
                            activeDrawCallsEstimate: rTel?.activeDrawCallsEstimate ?? 0,
                        };
                    })(),
                    particles: (() => {
                        const simTel = this.particles.getTelemetry();
                        const vTel = this.particleView?.getTelemetry();
                        return {
                            enabled: this.particlesEnabled,
                            layers: this.particleView?.getLayerVisibility() ?? {
                                rings: true,
                                sparks: true,
                                confetti: true,
                            },
                            originsVisible: this.particleOriginsVisible,
                            activeConfettiCount: simTel.activeConfettiCount,
                            insidePouchConfettiCount: simTel.insidePouchConfettiCount,
                            visibleConfettiCount: simTel.visibleConfettiCount,
                            activeSparkCount: simTel.activeSparkCount,
                            activeRingCount: simTel.activeRingCount,
                            pendingRingCount: simTel.pendingRingCount,
                            sparkCarry: simTel.sparkCarry,
                            totalEmittedSparks: simTel.totalEmittedSparks,
                            totalLaunchedConfetti: simTel.totalLaunchedConfetti,
                            totalEmittedRings: simTel.totalEmittedRings,
                            tearSparkCount: simTel.tearSparkCount,
                            packBurstSparkCount: simTel.packBurstSparkCount,
                            revealSparkCount: simTel.revealSparkCount,
                            peekSparkCount: simTel.peekSparkCount,
                            luckSparkCount: simTel.luckSparkCount,
                            luckRingCount: simTel.luckRingCount,
                            poolCapacity: simTel.poolCapacity,
                            poolOverflowCount: simTel.poolOverflowCount,
                            droppedParticleCount: simTel.droppedParticleCount,
                            vertexCount: vTel?.vertexCount ?? 0,
                            indexCount: vTel?.indexCount ?? 0,
                            meshUploadCount: vTel?.meshUploadCount ?? 0,
                            activeDrawCalls: vTel?.activeDrawCalls ?? 0,
                            simulationCpuMs: simTel.simulationCpuMs,
                            geometryCpuMs: vTel?.geometryCpuMs ?? 0,
                            uploadCpuMs: vTel?.uploadCpuMs ?? 0,
                        };
                    })(),
                    feedback: (() => {
                        const isGod = this.packView?.getGodPack() ?? false;
                        const imp = this.stageImpact.getFrame();
                        const ban = this.pullBanner.getFrame();
                        const aur = this.packFeedback.getAuraFrame(this.spread.stageState, isGod, this.reducedMotion);
                        const fbTel = this.stageFeedbackView?.getTelemetry();
                        return {
                            enabled: this.feedbackEnabled,
                            luckArmed: this.packFeedback.isLuckArmed(),
                            luckLabel: this.packFeedback.getLuckLabel(),
                            selectedBaseDeckId: this.packFeedback.getSelectedBaseDeckId(),
                            effectiveSealedDeckId: this.packFeedback.getEffectiveSealedDeckId(),
                            peekCount: this.packFeedback.getPeekCount(),
                            awakenCount: this.packFeedback.getAwakenCount(),
                            lastPeekLabel: this.packFeedback.getLastPeekLabel(),
                            lastHintText: this.packFeedback.getLastHintText(),
                            cooldownRemainingSec: Number(this.packFeedback.getCooldownRemainingSec().toFixed(4)),
                            pointerShakeEnergy: Number(this.packFeedback.getPointerShakeEnergy().toFixed(2)),
                            packAura: aur,
                            stageImpact: imp,
                            pullBanner: {
                                ...ban,
                                rect: this.pullBannerView?.getScreenRect() ?? null,
                            },
                            viewDrawCalls: fbTel?.activeDrawCalls ?? 0,
                            auraVisible: fbTel?.auraVisible ?? false,
                            flareVisible: fbTel?.flareVisible ?? false,
                        };
                    })(),
                    audio: this.audio.getTelemetry(),
                    eventLog: this.eventLog.slice(),
                };
            },
            selectDeck: (id: TestDeckId) => {
                this.resetForPlayAgain(id);
            },
            setTheme: (index: number) => {
                this.packView?.setTheme(index);
                this.refreshUi();
            },
            setGodPack: (enabled: boolean) => {
                this.packView?.setGodPack(enabled);
                this.refreshUi();
            },
            setReducedMotion: (enabled: boolean) => {
                this.reducedMotion = enabled;
                this.spread.setReducedMotion(enabled);
                this.particles.setReducedMotion(enabled);
                this.stageImpact.setReducedMotion(enabled);
                this.pullBanner.setReducedMotion(enabled);
                this.audioRouter.setReducedMotion(enabled);
                this.refreshUi();
            },
            setPaused: (paused: boolean) => {
                this.setPausedState(paused);
            },
            setTimeScale: (scale: number) => {
                this.timeScale = Math.max(0.05, Math.min(4, scale));
                this.refreshUi();
            },
            setDebugPanelVisible: (visible: boolean) => {
                this.debugPanelVisible = visible;
                this.refreshUi();
            },
            setRibbonEnabled: (enabled: boolean) => {
                this.ribbonEnabled = enabled;
                this.ribbonView?.setEnabled(enabled);
                this.refreshUi();
            },
            setRibbonPointerMode: (mode: 'auto' | 'fine' | 'coarse') => {
                this.ribbonPointerMode = mode;
                this.refreshUi();
            },
            setRibbonLayerMode: (mode: RibbonLayerDebugMode) => {
                this.ribbonView?.setLayerMode(mode);
                this.refreshUi();
            },
            setRibbonBoundsVisible: (visible: boolean) => {
                this.setRibbonBoundsVisible(visible);
            },
            setParticlesEnabled: (enabled: boolean) => {
                this.particlesEnabled = enabled;
                this.particleView?.setEnabled(enabled);
                this.refreshUi();
            },
            setParticleLayers: (layers: { rings?: boolean; sparks?: boolean; confetti?: boolean }) => {
                this.particleView?.setLayerVisibility(layers);
                this.refreshUi();
            },
            setParticleOriginsVisible: (visible: boolean) => {
                this.setParticleOriginsVisible(visible);
            },
            setFeedbackEnabled: (enabled: boolean) => {
                this.feedbackEnabled = enabled;
                this.stageFeedbackView?.setEnabled(enabled);
                if (!enabled) {
                    this.stageImpact.reset();
                    this.pullBanner.hide();
                }
                this.refreshUi();
            },
            shakePackPeek: () => this.triggerShakePackPeek('debug'),
            toggleLuckArmed: () => this.handleToggleLuckArmed(),
            triggerDebugImpact: (rarity: 'ultra' | 'secret') => {
                if (!this.feedbackEnabled) return false;
                const ok = this.stageImpact.trigger(rarity, this.reducedMotion);
                if (rarity === 'secret') {
                    this.pullBanner.show('SECRET RARE DISCOVERED', '秘藏幻彩出货 · Astral (棱镜星尘)');
                } else {
                    this.pullBanner.show('ULTRA RARE HIT', '超稀有金卡 · Helios (逆闪异画)');
                }
                this.refreshUi();
                return ok;
            },
            showDebugGodBanner: () => {
                if (!this.feedbackEnabled) return;
                this.pullBanner.showGodPackBanner();
                this.refreshUi();
            },
            emitTestBurst: () => {
                const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
                const [mx, my] = this.projectPackLocalToCanvasCss(50, 16, 20, m);
                this.particles.emitDebugTestBurst(
                    mx,
                    my,
                    m.packWidthCss,
                    this.packView?.getGodPack() ?? false,
                    this.getEffectiveCoarsePointer(),
                );
                this.refreshUi();
            },
            previewRevealParticles: (rarity: CardRarity, foilVariant: CardFoilVariant = 'none') => {
                const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
                const ok = this.particles.emitDebugRevealPreview(
                    rarity,
                    foilVariant,
                    m.rectWidth * 0.5,
                    m.rectHeight * 0.5,
                    m.packWidthCss * 0.34,
                    this.getEffectiveCoarsePointer(),
                );
                this.refreshUi();
                return ok;
            },
            unlockAudio: () => {
                this.audio.unlock();
                this.refreshUi();
            },
            setMuted: (muted: boolean) => {
                this.audio.setMuted(muted);
                this.refreshUi();
            },
            toggleMute: () => {
                const res = this.audio.toggleMute();
                this.refreshUi();
                return res;
            },
            setMasterVolume: (volume: number) => {
                this.audio.setMasterVolume(volume);
                this.refreshUi();
            },
            setRipIntensity: (intensity: number) => {
                this.audio.setRip(intensity);
            },
            playDebugSfx: (event: SfxEventName, arg1?: unknown, arg2?: unknown) => {
                this.audio.unlock();
                switch (event) {
                    case 'packArrive':
                        this.audio.packArrive();
                        break;
                    case 'grab':
                        this.audio.grab();
                        break;
                    case 'ouch':
                        this.audio.ouch();
                        break;
                    case 'setRip':
                        this.audio.setRip(typeof arg1 === 'number' ? arg1 : 0);
                        break;
                    case 'relief':
                        this.audio.relief();
                        break;
                    case 'boing':
                        this.audio.boing();
                        break;
                    case 'burst':
                        this.audio.burst(Boolean(arg1));
                        break;
                    case 'shake':
                        this.audio.shake(typeof arg1 === 'number' ? arg1 : 2);
                        break;
                    case 'swirl':
                        this.audio.swirl(typeof arg1 === 'number' ? arg1 : ORBIT_DURATION_SEC);
                        break;
                    case 'cardLand':
                        this.audio.cardLand(typeof arg1 === 'number' ? arg1 : 2);
                        break;
                    case 'cardTease':
                        this.audio.cardTease((arg1 as CardRarity) || 'ultra', typeof arg2 === 'number' ? arg2 : 2);
                        break;
                    case 'cardFlip':
                        this.audio.cardFlip((arg1 as CardRarity) || 'secret', typeof arg2 === 'number' ? arg2 : 2);
                        break;
                    case 'cardHover':
                        this.audio.cardHover(typeof arg1 === 'number' ? arg1 : 2);
                        break;
                    case 'click':
                        this.audio.click();
                        break;
                }
            },
            finishTear: () => this.triggerFinishOpening(),
            skipToSpread: () => {
                this.computeMetrics(this.tmpViewport, this.tmpProj);
                this.spread.skipToSpread(this.tmpViewport);
                this.particles.bindGeneration(this.spread.openingGeneration);
                this.spreadView?.applyItems(this.spread.items);
                this.refreshUi();
            },
            flipAll: () => {
                const n = this.spread.triggerFlipAll();
                this.refreshUi();
                return n;
            },
            playAgain: () => {
                this.resetForPlayAgain();
            },
            hitTestCardClientPoint: (clientX: number, clientY: number) => this.hitTestCardsStrict3D(clientX, clientY),
            hitTestPackClientPoint: (clientX: number, clientY: number) => this.hitTestPackStrict3D(clientX, clientY),
            clearEventLog: () => {
                this.eventLog.length = 0;
            },
            getCacheStats: () => CardPrintBuilder.getDetailedCacheStats(),
            setCacheSoftLimit: (maxEntries: number) => CardPrintBuilder.setPrintCacheSoftLimit(maxEntries),
        };
        (globalThis as unknown as { __PRISM_OPENING_DEBUG__?: OpeningDebugHook }).__PRISM_OPENING_DEBUG__ = hook;
    }
}
