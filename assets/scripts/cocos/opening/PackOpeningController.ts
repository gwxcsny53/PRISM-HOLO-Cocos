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
import { type TearContour97, type TearDirection, generateTearLine } from '../../core/pack/TearGeometry';
import { isLocalPackPointHit } from '../../core/pack/TearInteractionController';
import { TearInteractionController } from '../../core/pack/TearInteractionController';
import { ORIG_PACK_HEIGHT_PX, TearSequenceController } from '../../core/pack/TearSequenceController';
import { CardPrintBuilder } from '../card/CardPrintBuilder';
import { PackView } from '../pack/PackView';
import { RibbonJetController } from '../../core/effects/RibbonJetController';
import { CardSpreadView, type ProjectedCardScreenRect, type SpreadResourceSummary } from './CardSpreadView';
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
    finishTear: () => boolean;
    skipToSpread: () => void;
    flipAll: () => number;
    playAgain: () => void;
    hitTestCardClientPoint: (clientX: number, clientY: number) => string | null;
    hitTestPackClientPoint: (clientX: number, clientY: number) => boolean;
    clearEventLog: () => void;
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

    private readonly packMotion = new PackMotionController();
    private tearContour: TearContour97 = generateTearLine();
    private readonly tearSequence = new TearSequenceController();
    private readonly tearInteraction = new TearInteractionController(this.tearSequence);

    private activeDeckId: TestDeckId = 'mixed';
    private readonly spread = new CardSpreadController(getFixedTestDeck('mixed'));
    private readonly spreadInteraction = new CardSpreadInteractionController();
    private readonly ribbonJet = new RibbonJetController();

    private ribbonEnabled = true;
    private ribbonPointerMode: 'auto' | 'fine' | 'coarse' = 'auto';
    private ribbonBoundsVisible = false;
    private ribbonDebugGfx: Graphics | null = null;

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
    private lastViewportW = 0;
    private lastViewportH = 0;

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
    private spreadDockNode: Node | null = null;
    private flipAllBtnNode: Node | null = null;
    private flipAllBtnLabel: Label | null = null;
    private playAgainBtnNode: Node | null = null;
    private debugToggleLabel: Label | null = null;
    private debugDockNode: Node | null = null;
    private debugInfoLabel: Label | null = null;
    private pauseBtnLabel: Label | null = null;
    private slowMoBtnLabel: Label | null = null;
    private reducedBtnLabel: Label | null = null;
    private godBtnLabel: Label | null = null;
    private ribbonBtnLabel: Label | null = null;
    private pointerModeBtnLabel: Label | null = null;
    private ribbonLayerBtnLabel: Label | null = null;
    private ribbonBoundsBtnLabel: Label | null = null;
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

        this.tearSequence.setOnTearComplete(() => {
            this.pendingOpenBurst = true;
        });

        this.spread.setEvents({
            onPackOpened: (snap) => this.pushEvent('onPackOpened', snap.openingGeneration),
            onCardEjected: (ctx) => this.pushCardEvent('onCardEjected', ctx),
            onOrbitStarted: (gen) => this.pushEvent('onOrbitStarted', gen),
            onCardLanded: (ctx) => this.pushCardEvent('onCardLanded', ctx),
            onSpreadReady: (gen) => {
                this.pushEvent('onSpreadReady', gen);
                this.refreshUi();
            },
            onCardRevealed: (ctx) => {
                this.pushCardEvent('onCardRevealed', ctx);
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
            this.mainCamera.node.setPosition(0, -0.06, 4.9);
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
        this.tearInteraction.reset();
        this.spreadInteraction.reset(this.spread);
        this.activePackPointerId = null;
        this.tearDirty = false;
    }

    update(dt: number): void {
        if (this.isDestroyed || !this.packView || !this.spreadView) return;
        const t0 = performance.now();

        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        if (Math.abs(m.rectWidth - this.lastViewportW) > 0.5 || Math.abs(m.rectHeight - this.lastViewportH) > 0.5) {
            this.lastViewportW = m.rectWidth;
            this.lastViewportH = m.rectHeight;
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

        let seqState = this.tearSequence.step(
            effectiveDt,
            this.tearContour,
            dims,
            this.reducedMotion,
            this.pendingJustBurst,
        );
        // Preserve first tear progression before optional checkAutoBurst zero-dt re-step (`JET-04`)
        const firstTearDelta = seqState.deltaProgress;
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

        // Advance 32-band rainbow Ribbon jet (`JET-04 ~ JET-12`) with unified clock and burst guard
        if (this.ribbonView && this.ribbonEnabled) {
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

        const charPathsSet = new Set<string>();
        const deckKeys = Object.keys(FIXED_TEST_DECKS) as TestDeckId[];
        for (const k of deckKeys) {
            for (const entry of FIXED_TEST_DECKS[k].entries) {
                charPathsSet.add(entry.cardDefinition.character.resourcePath);
            }
        }
        const uniqueCharPaths = Array.from(charPathsSet);
        const charTexMap = new Map<string, Texture2D>();

        const totalNeeded = 10 + uniqueCharPaths.length;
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

            const fallbackTex = charTexMap.values().next().value ?? mascotTex;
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
            this.packMotion.triggerIntro(this.reducedMotion);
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
                if (updated) {
                    this.tearDirty = true;
                    this.refreshUi();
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
            const ended = this.tearInteraction.endDrag(e.pointerId, 'up', this.packMotion, hitEnd);
            try {
                if (game.canvas?.hasPointerCapture?.(e.pointerId)) {
                    game.canvas.releasePointerCapture(e.pointerId);
                }
            } catch {
                // ignore synthetic pointer release errors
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
        this.spreadInteraction.onPointerUp(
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
        this.refreshUi();
    };

    private readonly onWindowPointerCancel = (e: PointerEvent): void => {
        if (this.activePackPointerId === e.pointerId) {
            this.activePackPointerId = null;
        }
        if (this.tearInteraction.endDrag(e.pointerId, 'cancel', this.packMotion, false)) {
            this.tearDirty = true;
        }
        this.spreadInteraction.onPointerCancelOrLostCapture(e.pointerId, this.spread);
        this.pointer.inside = false;
    };

    private readonly onLostPointerCapture = (e: PointerEvent): void => {
        if (this.activePackPointerId === e.pointerId) {
            this.activePackPointerId = null;
        }
        if (this.tearInteraction.endDrag(e.pointerId, 'lostcapture', this.packMotion, false)) {
            this.tearDirty = true;
        }
        this.spreadInteraction.onPointerCancelOrLostCapture(e.pointerId, this.spread);
        this.pointer.inside = false;
    };

    private readonly onWindowBlur = (): void => {
        this.activePackPointerId = null;
        if (this.tearInteraction.endDrag(undefined, 'blur', this.packMotion, false)) {
            this.tearDirty = true;
        }
        this.spreadInteraction.onWindowBlur(this.spread);
        this.pointer.inside = false;
    };

    private readonly onDocumentLeave = (e: PointerEvent): void => {
        if (e.target === document.documentElement) {
            this.pointer.inside = false;
            this.spreadInteraction.onPointerLeave(e.pointerId, this.spread);
        }
    };

    private readonly onWindowKeyDown = (e: KeyboardEvent): void => {
        if (this.isDestroyed) return;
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
            this.refreshUi();
        }
    };

    /* ---------- State Transitions & Actions ---------- */

    private triggerFinishOpening(): boolean {
        if (!this.packView || !this.spreadView) return false;
        if (this.spread.stageState === 'open' || this.spread.stageState === 'spread') return false;

        this.activePackPointerId = null;
        this.tearInteraction.endDrag(undefined, 'reset', this.packMotion);
        this.packMotion.setStageOpen();
        const canvasH = game.canvas?.getBoundingClientRect().height || 720;
        const fired = this.tearSequence.triggerFinish(this.reducedMotion, canvasH);
        if (fired) {
            this.pendingJustBurst = !this.reducedMotion;
            if (this.reducedMotion) {
                this.packView.setPackVisible(false);
            }
            this.syncTearImmediate();
        }
        return fired;
    }

    private resetForPlayAgain(nextDeckId?: TestDeckId): void {
        if (!this.packView || !this.spreadView) return;

        if (nextDeckId) {
            this.activeDeckId = nextDeckId;
        }
        const deck = getFixedTestDeck(this.activeDeckId);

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

        // Top-right Debug Toggle (`Debug: OFF` by default)
        const topActions = new Node('TopActions');
        topActions.layer = Layers.Enum.UI_2D;
        topActions.parent = controls;
        topActions.addComponent(UITransform).setContentSize(116, 40);
        const actW = topActions.addComponent(Widget);
        actW.isAlignTop = true;
        actW.isAlignRight = true;
        actW.top = 14;
        actW.right = 18;
        const dbgBtn = this.makeButton(topActions, 'DebugToggleBtn', 0, 0, 108, 32, 'Debug: OFF', () => {
            this.debugPanelVisible = !this.debugPanelVisible;
            this.refreshUi();
        });
        this.debugToggleLabel = dbgBtn.label;

        // Bottom Formal Action Dock (`一键翻开 (N)` & `再开一包` + Hint)
        const bottomHud = new Node('BottomFormalHud');
        bottomHud.layer = Layers.Enum.UI_2D;
        bottomHud.parent = controls;
        bottomHud.addComponent(UITransform).setContentSize(520, 80);
        const bottomW = bottomHud.addComponent(Widget);
        bottomW.isAlignBottom = true;
        bottomW.isAlignHorizontalCenter = true;
        bottomW.bottom = 12;

        this.hintLabel = this.makeText(bottomHud, 'HintLabel', '按住卡包拖动撕开 · 点击直接拆封', 0, 24, 14, 'center');

        const spreadDock = new Node('SpreadActionDock');
        this.spreadDockNode = spreadDock;
        spreadDock.layer = Layers.Enum.UI_2D;
        spreadDock.parent = bottomHud;
        spreadDock.addComponent(UITransform).setContentSize(340, 42);
        spreadDock.setPosition(0, -12, 0);

        const flipAllBtn = this.makeButton(spreadDock, 'FlipAllBtn', -78, 0, 148, 36, '一键翻开 (5)', () => {
            this.spread.triggerFlipAll();
            this.refreshUi();
        });
        this.flipAllBtnNode = flipAllBtn.node;
        this.flipAllBtnLabel = flipAllBtn.label;
        this.paintButtonBg(flipAllBtn.bg, 148, 36, true);

        const playAgainBtn = this.makeButton(spreadDock, 'PlayAgainBtn', 84, 0, 132, 36, '再开一包', () => {
            this.resetForPlayAgain();
        });
        this.playAgainBtnNode = playAgainBtn.node;

        // Ribbon Anchor/Bounds overlay (`JET-15`, hidden by default)
        const ribbonDbgNode = new Node('RibbonDebugOverlay');
        ribbonDbgNode.layer = Layers.Enum.UI_2D;
        ribbonDbgNode.parent = controls;
        ribbonDbgNode.addComponent(UITransform).setContentSize(1280, 720);
        this.ribbonDebugGfx = ribbonDbgNode.addComponent(Graphics);
        ribbonDbgNode.active = false;

        // Collapsible Debug Dock (hidden by default)
        const debugDock = new Node('DebugDock');
        this.debugDockNode = debugDock;
        debugDock.layer = Layers.Enum.UI_2D;
        debugDock.parent = controls;
        debugDock.addComponent(UITransform).setContentSize(720, 186);
        const dbgW = debugDock.addComponent(Widget);
        dbgW.isAlignBottom = true;
        dbgW.isAlignHorizontalCenter = true;
        dbgW.bottom = 78;

        // Row 1: 3 Fixed Test Decks
        const r1Y = 66;
        const deckConfigs: Array<{ id: TestDeckId; label: string; x: number }> = [
            { id: 'mixed', label: 'Deck: Mixed', x: -210 },
            { id: 'foil-variant', label: 'Deck: Foil', x: -70 },
            { id: 'all-high-rarity', label: 'Deck: GodPack', x: 70 },
        ];
        for (const cfg of deckConfigs) {
            const btn = this.makeButton(debugDock, `Deck_${cfg.id}`, cfg.x, r1Y, 130, 30, cfg.label, () => {
                this.resetForPlayAgain(cfg.id);
            });
            this.deckButtons.set(cfg.id, btn.bg);
        }
        const godBtn = this.makeButton(debugDock, 'GodPackToggleBtn', 215, r1Y, 120, 30, 'God: OFF', () => {
            if (!this.packView) return;
            this.packView.setGodPack(!this.packView.getGodPack());
            this.refreshUi();
        });
        this.godBtnLabel = godBtn.label;

        // Row 2: Flow & Timing Controls
        const r2Y = 30;
        this.makeButton(debugDock, 'FinishBtn', -235, r2Y, 102, 30, 'Finish Tear', () => {
            this.triggerFinishOpening();
        });
        this.makeButton(debugDock, 'SkipBtn', -124, r2Y, 102, 30, 'Skip Spread', () => {
            const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
            void m;
            this.spread.skipToSpread(this.tmpViewport);
            this.spreadView?.applyItems(this.spread.items);
            this.refreshUi();
        });
        const pauseBtn = this.makeButton(debugDock, 'PauseBtn', -18, r2Y, 94, 30, 'Pause: OFF', () => {
            this.setPausedState(!this.paused);
        });
        this.pauseBtnLabel = pauseBtn.label;

        const slowBtn = this.makeButton(debugDock, 'SlowMoBtn', 90, r2Y, 106, 30, 'Speed: 1.0x', () => {
            this.timeScale = this.timeScale < 0.9 ? 1 : 0.25;
            this.refreshUi();
        });
        this.slowMoBtnLabel = slowBtn.label;

        const redBtn = this.makeButton(debugDock, 'ReducedBtn', 214, r2Y, 122, 30, 'Reduced: OFF', () => {
            this.reducedMotion = !this.reducedMotion;
            this.spread.setReducedMotion(this.reducedMotion);
            this.refreshUi();
        });
        this.reducedBtnLabel = redBtn.label;

        // Row 3: Ribbon Debug Controls (`JET-15`)
        const r3Y = -6;
        const ribbonBtn = this.makeButton(debugDock, 'RibbonToggleBtn', -215, r3Y, 124, 30, 'Ribbon: ON', () => {
            this.ribbonEnabled = !this.ribbonEnabled;
            this.ribbonView?.setEnabled(this.ribbonEnabled);
            this.refreshUi();
        });
        this.ribbonBtnLabel = ribbonBtn.label;

        const ptrModeBtn = this.makeButton(debugDock, 'PointerModeBtn', -78, r3Y, 130, 30, 'Mode: Auto', () => {
            const order: Array<'auto' | 'fine' | 'coarse'> = ['auto', 'fine', 'coarse'];
            this.ribbonPointerMode = order[(order.indexOf(this.ribbonPointerMode) + 1) % order.length];
            this.refreshUi();
        });
        this.pointerModeBtnLabel = ptrModeBtn.label;

        const layerBtn = this.makeButton(debugDock, 'RibbonLayerBtn', 72, r3Y, 146, 30, 'Layer: All', () => {
            const modes: RibbonLayerDebugMode[] = ['all', 'band-only', 'seam-only', 'glow-only', 'mote-only'];
            const cur = this.ribbonView?.getLayerMode() ?? 'all';
            const next = modes[(modes.indexOf(cur) + 1) % modes.length];
            this.ribbonView?.setLayerMode(next);
            this.refreshUi();
        });
        this.ribbonLayerBtnLabel = layerBtn.label;

        const boundsBtn = this.makeButton(debugDock, 'RibbonBoundsBtn', 218, r3Y, 124, 30, 'Bounds: OFF', () => {
            this.setRibbonBoundsVisible(!this.ribbonBoundsVisible);
        });
        this.ribbonBoundsBtnLabel = boundsBtn.label;

        // Row 4: Live Orbit / Ribbon / Frame Telemetry
        this.debugInfoLabel = this.makeText(debugDock, 'DebugInfo', 'Stage: -- | Gen: 0', 0, -46, 13, 'center');

        this.rescaleUiForViewport();
        this.refreshUi();
    }

    private setPausedState(paused: boolean): void {
        this.paused = paused;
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
        if (this.debugDockNode) {
            const scale = vw < 760 ? Math.max(0.48, (vw - 16) / 720) : 1;
            this.debugDockNode.setScale(scale, scale, 1);
        }
        if (this.spreadDockNode) {
            const scale = vw < 420 ? Math.max(0.84, (vw - 24) / 340) : 1;
            this.spreadDockNode.setScale(scale, scale, 1);
        }
    }

    private refreshUi(): void {
        const stage = this.spread.stageState;
        const unrevealed = this.spread.getUnrevealedCount();
        const isSpread = stage === 'spread';
        const isGod = this.packView?.getGodPack() ?? false;
        const themeIdx = this.packView?.getThemeIndex() ?? 2;
        const theme = PACK_THEMES[themeIdx] ?? PACK_THEMES[2];

        if (this.stageSubLabel) {
            const modeTag = this.activeDeckId === 'mixed' ? 'MIXED' : this.activeDeckId === 'foil-variant' ? 'FOIL-VAR' : 'GOD-HIGH';
            this.stageSubLabel.string = `${modeTag} · ${isGod ? 'GOD PACK' : theme.code} · ${stage.toUpperCase()} (${this.measuredFps} FPS)`;
        }

        if (this.hintLabel) {
            this.hintLabel.node.active = !this.debugPanelVisible;
            if (stage === 'enter' || stage === 'idle') {
                this.hintLabel.string = this.tearSequence.p.to > 0 ? '继续拖动或点击封口拆封' : '按住卡包拖动撕开 · 点击直接拆封';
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

        if (this.spreadDockNode) {
            this.spreadDockNode.active = isSpread;
        }
        if (this.flipAllBtnNode && this.flipAllBtnLabel) {
            this.flipAllBtnNode.active = isSpread && unrevealed > 0;
            this.flipAllBtnLabel.string = `一键翻开 (${unrevealed})`;
        }
        if (this.playAgainBtnNode) {
            this.playAgainBtnNode.active = isSpread;
            this.playAgainBtnNode.setPosition(unrevealed > 0 ? 84 : 0, 0, 0);
        }

        if (this.debugToggleLabel) {
            this.debugToggleLabel.string = this.debugPanelVisible ? 'Debug: ON' : 'Debug: OFF';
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
        this.deckButtons.forEach((gfx, id) => {
            this.paintButtonBg(gfx, 130, 30, this.activeDeckId === id);
        });
        if (this.debugInfoLabel && this.debugPanelVisible) {
            const dc = director.root?.device?.numDrawCalls ?? 0;
            const orbitS = this.spread.orbitStartedAtSec !== null ? this.spread.orbitStartedAtSec.toFixed(2) : '--';
            const ribV = this.ribbonView?.getTelemetry().vertexCount ?? 0;
            this.debugInfoLabel.string = `Gen ${this.spread.openingGeneration} | Orbit@${orbitS}s | Rib ${this.ribbonJet.activeBandCount}/32 V:${ribV} | DC:${dc} (${this.cpuUpdateMs.toFixed(2)}ms)`;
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

    private paintButtonBg(g: Graphics, w: number, h: number, active: boolean): void {
        g.clear();
        g.fillColor = active ? new Color(36, 132, 78, 235) : new Color(20, 26, 23, 215);
        g.strokeColor = active ? new Color(116, 236, 168, 255) : new Color(255, 255, 255, 72);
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
            finishTear: () => this.triggerFinishOpening(),
            skipToSpread: () => {
                this.computeMetrics(this.tmpViewport, this.tmpProj);
                this.spread.skipToSpread(this.tmpViewport);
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
        };
        (globalThis as unknown as { __PRISM_OPENING_DEBUG__?: OpeningDebugHook }).__PRISM_OPENING_DEBUG__ = hook;
    }
}
