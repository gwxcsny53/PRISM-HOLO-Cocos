import {
    _decorator,
    BlockInputEvents,
    Button,
    Camera,
    Canvas,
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
    utils,
    view,
} from 'cc';
import {
    AudioEventRouter,
    type AudioTelemetry,
    type ProceduralAudioInterface,
    type SfxEventName,
} from '../../core/audio/AudioEventTypes';
import { DEFAULT_MASTER_VOLUME } from '../../core/audio/AudioSfxMath';
import type { CardFoilVariant, CardRarity } from '../../core/card/CardData';
import { DEFAULT_CARD_DIMENSIONS } from '../../core/card/CardGeometry';
import type { CardViewportMetrics } from '../../core/card/CardMotionController';
import { ORBIT_DURATION_SEC } from '../../core/card/CardOrbitMotion';
import {
    type CardEventContext,
    CardSpreadController,
    type PackOpenSnapshot,
} from '../../core/card/CardSpreadController';
import {
    CardSpreadInteractionController,
    type SpreadViewportProjection,
} from '../../core/card/CardSpreadInteractionController';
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
import {
    type OpeningPresentationConfig,
    type ResolvedOpeningPresentationConfig,
    createDefaultOpeningPresentationConfig,
    validateAndResolvePresentationConfig,
} from '../../core/opening/OpeningPresentationConfig';
import {
    DEFAULT_CARD_CATALOG_PROVIDER,
    areAllEntriesHighRarity,
    resolvePackTheme,
    validateAndBuildPackOpeningData,
} from '../../core/opening/PackOpeningRequest';
import {
    type OpeningEventListener,
    PackOpeningSession,
} from '../../core/opening/PackOpeningSession';
import {
    type CardDefinitionProvider,
    type OpeningCardSnapshot,
    type OpeningError,
    OpeningErrorException,
    type OpeningEvent,
    type OpeningSessionHandle,
    type OpeningState,
    type PackOpeningData,
    type PackOpeningRequest,
} from '../../core/opening/PackOpeningTypes';
import { DEFAULT_PACK_DIMENSIONS } from '../../core/pack/PackGeometry';
import { PackMotionController, type PointerInputState } from '../../core/pack/PackMotionController';
import { HOST_PACK_BRAND, PACK_BRAND, PACK_THEMES } from '../../core/pack/PackThemeData';
import { type TearContour97, generateTearLine, tearYAt } from '../../core/pack/TearGeometry';
import { TearInteractionController, isLocalPackPointHit } from '../../core/pack/TearInteractionController';
import { ORIG_PACK_HEIGHT_PX, TearSequenceController } from '../../core/pack/TearSequenceController';
import {
    type AudioMuteStorageAdapter,
    ProceduralAudioManager,
} from '../audio/ProceduralAudioManager';
import { CardPrintBuilder } from '../card/CardPrintBuilder';
import { extractCanvasDrawable } from '../pack/PackPrintBuilder';
import { OpeningParticleView, PARTICLE_RENDER_LAYER } from '../effects/OpeningParticleView';
import { RibbonJetView, type RibbonLayerDebugMode } from '../effects/RibbonJetView';
import { StageFeedbackView } from '../effects/StageFeedbackView';
import { PackView } from '../pack/PackView';
import { CardSpreadView, type ProjectedCardScreenRect, type SpreadResourceSummary } from './CardSpreadView';
import {
    CORE_MASCOT_TEXTURE_PATH,
    CORE_OPENING_EFFECT_PATHS,
    type OpeningAssetProvider,
    ResourcesOpeningAssetProvider,
    collectRequiredCardTexturePaths,
} from './OpeningAssetProvider';
import { OpeningInputAdapter } from './OpeningInputAdapter';
import { setLayerRecursive } from './OpeningLayerUtils';
import { PullBannerView, type PullBannerScreenRect } from './PullBannerView';

const { ccclass } = _decorator;

export interface OpeningRenderConfig {
    readonly stage3DLayer?: number;
    readonly particleLayer?: number;
    readonly uiLayer?: number;
    readonly cameraPriorityBase?: number;
    readonly validateHostCameraConflicts?: boolean;
}

export interface OpeningHostInputAdapter {
    suspend(token: string): void;
    resume(token: string): void;
}

export interface OpeningTestFaultHooks {
    failAfterCoreLoad?: boolean;
    failInBuildSceneTree?: boolean;
    failAfterLeaseBeforeActivate?: boolean;
}

export interface OpeningOptions {
    readonly catalog?: CardDefinitionProvider;
    readonly assets?: OpeningAssetProvider;
    readonly presentation?: OpeningPresentationConfig;
    readonly audioSink?: ProceduralAudioInterface;
    readonly audioSinkFactory?: () => ProceduralAudioInterface;
    readonly hostInput?: OpeningHostInputAdapter | null;
    readonly audioEnabled?: boolean;
    readonly initialMuted?: boolean;
    readonly masterVolume?: number;
    readonly reducedMotion?: boolean;
    readonly showDefaultHud?: boolean;
    /** S4.1/S4.2 supports full-screen exclusive `'modal'` mode. */
    readonly inputMode?: 'modal';
    readonly renderConfig?: OpeningRenderConfig;
    /** `'host'` uses neutral pack branding without pull guarantees; `'demo'` retains legacy archive copy. */
    readonly brandCopyMode?: 'host' | 'demo';
    /** Optional opt-in audio mute storage adapter; defaults to `null` (zero localStorage access). */
    readonly audioStorage?: AudioMuteStorageAdapter | null;
    /** `'error'` (production default) fails `play()` on missing card texture; `'placeholder'` binds missing tex. */
    readonly missingTexturePolicy?: 'error' | 'placeholder';
}

export interface OpeningUiTargetRef {
    readonly node: Node;
    readonly ui: UITransform;
}

export interface OpeningDiagnosticSnapshot {
    readonly componentId: string;
    readonly state: OpeningState;
    readonly paused: boolean;
    readonly sessionId: string | null;
    readonly packId: string | null;
    readonly openingGeneration: number;
    readonly stageState: string;
    readonly packStageState: string;
    readonly spreadReady: boolean;
    readonly revealedCount: number;
    readonly settledCount: number;
    readonly unrevealedCount: number;
    readonly zoomedInstanceId: string | null;
    readonly overlayActive: boolean;
    readonly inputBound: boolean;
    readonly ownedPointerCaptures: number;
    readonly renderConfig: {
        readonly stage3DLayer: number;
        readonly particleLayer: number;
        readonly uiLayer: number;
        readonly cameraPriorityBase: number;
    };
    readonly presentation: {
        readonly packMode: 'procedural' | 'artwork';
        readonly cardBackMode: 'procedural' | 'artwork';
        readonly mascotMode: 'default' | 'custom' | 'hidden';
        readonly themeCount: number;
        readonly defaultThemeId: string;
        readonly tearMode: 'drag' | 'tap-to-open';
        readonly autoReveal: 'common-none' | 'none' | 'all';
        readonly ribbonEnabled: boolean;
        readonly particlesEnabled: boolean;
        readonly feedbackEnabled: boolean;
        readonly audioEnabled: boolean;
        readonly audioRouterErrors: number;
        readonly audioFaultDisabled: boolean;
        readonly hudButtons: {
            readonly shake: boolean;
            readonly revealAll: boolean;
            readonly nextPack: boolean;
            readonly close: boolean;
            readonly mute: boolean;
            readonly hint: boolean;
            readonly themeBadge: boolean;
        };
    };
    readonly resources: SpreadResourceSummary | null;
    readonly audio: AudioTelemetry;
    readonly cards: readonly OpeningCardSnapshot[];
    readonly projectedCards: readonly ProjectedCardScreenRect[];
    readonly viewport: {
        readonly rectLeft: number;
        readonly rectTop: number;
        readonly rectWidth: number;
        readonly rectHeight: number;
        readonly packWidthCss: number;
        readonly packHeightCss: number;
    };
}

interface ResolvedRenderConfig {
    readonly stage3DLayer: number;
    readonly particleLayer: number;
    readonly uiLayer: number;
    readonly cameraPriorityBase: number;
    readonly validateHostCameraConflicts: boolean;
}

interface CoreAssetsBundle {
    readonly foilEff: EffectAsset;
    readonly mascotEff: EffectAsset;
    readonly lipEff: EffectAsset;
    readonly mascotTex: Texture2D;
    readonly cardBaseEff: EffectAsset;
    readonly cardHoloEff: EffectAsset;
    readonly cardCharEff: EffectAsset;
    readonly cardBackEff: EffectAsset;
    readonly cardAuraEff: EffectAsset;
    readonly ribbonEff: EffectAsset;
    readonly particleEff: EffectAsset;
    readonly stageFeedbackEff: EffectAsset;
    readonly customTextures: ReadonlyMap<string, Texture2D>;
}

function parseCssColorToCocos(colorStr: string | undefined, fallback: Color): Color {
    if (!colorStr) return fallback.clone();
    const s = colorStr.trim();
    if (s.startsWith('#')) {
        const hex = s.slice(1);
        if (hex.length === 6) {
            return new Color(
                parseInt(hex.slice(0, 2), 16),
                parseInt(hex.slice(2, 4), 16),
                parseInt(hex.slice(4, 6), 16),
                255,
            );
        }
        if (hex.length === 3) {
            return new Color(
                parseInt(hex[0] + hex[0], 16),
                parseInt(hex[1] + hex[1], 16),
                parseInt(hex[2] + hex[2], 16),
                255,
            );
        }
    }
    const m = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/i.exec(s);
    if (m) {
        return new Color(
            Math.max(0, Math.min(255, Math.round(Number(m[1])))),
            Math.max(0, Math.min(255, Math.round(Number(m[2])))),
            Math.max(0, Math.min(255, Math.round(Number(m[3])))),
            m[4] !== undefined ? Math.max(0, Math.min(255, Math.round(Number(m[4]) * 255))) : 255,
        );
    }
    return fallback.clone();
}

function isValidAudioSink(sink: unknown): sink is ProceduralAudioInterface {
    if (!sink || typeof sink !== 'object') return false;
    const rec = sink as Record<string, unknown>;
    const requiredFns = [
        'unlock',
        'setMuted',
        'toggleMute',
        'isMuted',
        'setMasterVolume',
        'getMasterVolume',
        'packArrive',
        'grab',
        'ouch',
        'setRip',
        'relief',
        'boing',
        'burst',
        'shake',
        'swirl',
        'cardLand',
        'cardTease',
        'cardFlip',
        'cardHover',
        'click',
        'getTelemetry',
        'destroy',
    ];
    for (let i = 0; i < requiredFns.length; i++) {
        if (typeof rec[requiredFns[i]] !== 'function') return false;
    }
    return true;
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

function createPlaceholderDeck(): PackOpeningData {
    const emptyGrad = { angleDeg: 180, stops: [{ offset: 0, color: '#111111' }, { offset: 1, color: '#222222' }] };
    const baseCard = {
        id: '__init__',
        name: 'Init',
        tag: 'INIT',
        trait: 'Init',
        serial: '000/000',
        rarity: 'common' as const,
        rarityMark: '◆',
        rarityLabel: 'COMMON',
        frameBg: '#111111',
        plaqueBg: '#111111',
        edgeColor: '#111111',
        textColor: '#ffffff',
        windowBg: '#111111',
        frameGradient: emptyGrad,
        plaqueGradient: emptyGrad,
        windowLinearGradient: emptyGrad,
        windowRadialLayers: [],
        character: { resourcePath: '', image: '', rigged: false },
    };
    return {
        id: '__init__',
        label: '__init__',
        isGodPack: false,
        themeId: 'VLT-03',
        themeIndex: 2,
        entries: [0, 1, 2, 3, 4].map((i) => ({
            instanceId: `__init_${i}`,
            cardDefinition: baseCard,
            foilVariant: 'none',
        })),
    };
}

let nextComponentInstanceSeq = 1;

/**
 * Reusable full-screen modal pack-opening presentation component for Cocos Creator 3.8.8.
 * Owns its own isolated node subtree, cameras, layers, modal input lease, views, and audio session.
 * Never alters host cameras, host scene nodes, global Director pause/timeScale, or `localStorage` by default.
 */
@ccclass('PrismPackOpeningComponent')
export class PrismPackOpeningComponent extends Component {
    private readonly componentId = `prism_comp_${nextComponentInstanceSeq++}`;

    private readonly session = new PackOpeningSession({
        onTerminate: (reason, sessionId, detail) => {
            this.onSessionTerminated(reason, sessionId, detail);
        },
        onSubscriberError: (err, event) => {
            console.error(`[PrismPackOpeningComponent:${this.componentId}] Subscriber error on "${event.type}":`, err);
        },
    });

    private readonly inputAdapter = new OpeningInputAdapter();

    private catalog: CardDefinitionProvider = DEFAULT_CARD_CATALOG_PROVIDER;
    private assetProvider: OpeningAssetProvider | null = null;
    private ownsAssetProvider = false;
    private brandCopyMode: 'host' | 'demo' = 'host';
    private missingTexturePolicy: 'error' | 'placeholder' = 'error';
    private showDefaultHud = true;
    private presentation: ResolvedOpeningPresentationConfig = createDefaultOpeningPresentationConfig('host');
    private hostInputAdapter: OpeningHostInputAdapter | null = null;
    private suspendedHostToken: string | null = null;
    private ownsAudioSink = true;
    private testFaultHooks: OpeningTestFaultHooks | null = null;
    private renderConfig: ResolvedRenderConfig = {
        stage3DLayer: Layers.Enum.EDITOR,
        particleLayer: PARTICLE_RENDER_LAYER,
        uiLayer: Layers.Enum.SCENE_GIZMO,
        cameraPriorityBase: 1073742000,
        validateHostCameraConflicts: true,
    };

    private initToken = 0;
    private prepareToken = 0;
    private scopeAcquired = false;
    private isDestroyed = false;
    private activeCardsSnapshot: readonly OpeningCardSnapshot[] = [];

    // Owned hierarchy
    private overlayRoot: Node | null = null;
    private stageCamera: Camera | null = null;
    private stageNode: Node | null = null;
    private packRootAnchor: Node | null = null;
    private cardsRootAnchor: Node | null = null;
    private ribbonParentNode: Node | null = null;
    private particleHostNode: Node | null = null;
    private uiCanvasNode: Node | null = null;
    private uiCanvasTransform: UITransform | null = null;
    private uiCanvasComp: Canvas | null = null;
    private uiCamera: Camera | null = null;
    private defaultHudRoot: Node | null = null;
    private externalUiOverlaySlot: Node | null = null;

    // 3D backdrop & shadow
    private backdropMesh: Mesh | null = null;
    private backdropMat: Material | null = null;
    private backdropTex: Texture2D | null = null;
    private shadowNode: Node | null = null;
    private shadowMesh: Mesh | null = null;
    private shadowMat: Material | null = null;
    private shadowTex: Texture2D | null = null;

    // Views
    private packView: PackView | null = null;
    private spreadView: CardSpreadView | null = null;
    private ribbonView: RibbonJetView | null = null;
    private particleView: OpeningParticleView | null = null;
    private stageFeedbackView: StageFeedbackView | null = null;
    private pullBannerView: PullBannerView | null = null;

    // Core controllers
    private readonly packMotion = new PackMotionController();
    private tearContour: TearContour97 = generateTearLine();
    private readonly tearSequence = new TearSequenceController();
    private readonly tearInteraction = new TearInteractionController(this.tearSequence);
    private readonly spread = new CardSpreadController(createPlaceholderDeck());
    private readonly spreadInteraction = new CardSpreadInteractionController();
    private readonly ribbonJet = new RibbonJetController();
    private readonly particles = new OpeningParticleController();
    private readonly stageImpact = new StageImpactController();
    private readonly pullBanner = new PullBannerController();
    private readonly packFeedback = new PackFeedbackController();
    // Audio
    private audio: ProceduralAudioInterface = new ProceduralAudioManager({ storage: null });
    private audioRouter: AudioEventRouter = new AudioEventRouter(this.audio);

    // Effect & timing state
    private ribbonEnabled = true;
    private ribbonPointerMode: 'auto' | 'fine' | 'coarse' = 'auto';
    private ribbonBoundsVisible = false;
    private ribbonDebugGfx: Graphics | null = null;
    private particlesEnabled = true;
    private feedbackEnabled = true;
    private particleOriginsVisible = false;
    private particleDebugGfx: Graphics | null = null;

    private reducedMotion = false;
    private reducedMotionOverridden = false;
    private timeScale = 1;
    private uiFocused = false;
    private pendingJustBurst = false;
    private pendingOpenBurst = false;
    private tearDirty = false;
    private activePackPointerId: number | null = null;
    private currentSessionPaused = false;

    private lastPackPos: [number, number, number] = [0, 0, 0];
    private lastPackEulerDeg: [number, number, number] = [0, 0, 0];
    private lastPackFallOffsetY = 0;
    private lastPackVisible = true;
    private lastAppliedShakeXCss = 0;
    private lastAppliedShakeYCss = 0;
    private lastViewportW = 0;
    private lastViewportH = 0;
    private lastUiW = 0;
    private lastUiH = 0;

    // HUD colors & radius cached from presentation config
    private hudColorTextPrimary = new Color(228, 234, 248, 255);
    private hudColorTextSecondary = new Color(154, 168, 204, 255);
    private hudColorBtnFill = new Color(22, 28, 52, 224);
    private hudColorBtnBorder = new Color(138, 158, 224, 108);
    private hudColorBtnText = new Color(240, 244, 255, 255);
    private hudBtnRadius = 8;
    private hudFontScale = 1;
    private isDefaultHudColors = true;
    private ownsBackdropTex = true;

    // Default HUD refs
    private titleLabel: Label | null = null;
    private stageSubLabel: Label | null = null;
    private hintLabel: Label | null = null;
    private bottomHudNode: Node | null = null;
    private bottomHudWidget: Widget | null = null;
    private bottomActionsNode: Node | null = null;
    private shakePeekBtnNode: Node | null = null;
    private flipAllBtnNode: Node | null = null;
    private flipAllBtnLabel: Label | null = null;
    private nextPackBtnNode: Node | null = null;
    private closeBtnNode: Node | null = null;
    private muteToggleBtnNode: Node | null = null;
    private muteToggleBg: Graphics | null = null;
    private muteToggleLabel: Label | null = null;
    private readonly defaultUiTargets: OpeningUiTargetRef[] = [];
    private readonly extraUiTargets: OpeningUiTargetRef[] = [];

    // Telemetry
    private fpsFrames = 0;
    private fpsAccumSec = 0;
    private measuredFps = 60;
    private measuredFrameMs = 16.7;
    private cpuUpdateMs = 0;
    private maxCpuUpdateMs = 0;
    private burstCpuMs = 0;
    private readonly frameSamplesMs: number[] = [];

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

    /* ======================== Public Component API ======================== */

    /** @internal Test-only fault injection hook for CFG-10 transactional rollback verification. */
    public setTestFaultInjector(hooks: OpeningTestFaultHooks | null): void {
        this.testFaultHooks = hooks;
    }

    public async initialize(options: OpeningOptions = {}): Promise<void> {
        if (this.isDestroyed || this.session.state === 'disposed') {
            throw new OpeningErrorException({
                code: 'DISPOSED',
                phase: 'initialize',
                message: 'Component has been disposed',
            });
        }

        const begin = this.session.beginInitialize();
        if (!begin.ok) {
            throw new OpeningErrorException(begin.error);
        }
        if (begin.alreadyReady) {
            return;
        }

        const token = ++this.initToken;

        // 1. Validate presentation & option overrides BEFORE creating AudioContext, acquiring scope, or loading assets
        if (options.audioSink && options.audioSinkFactory) {
            const err: OpeningError = {
                code: 'INVALID_CONFIG',
                phase: 'initialize',
                field: 'audioSinkFactory',
                message: 'Provide either audioSink or audioSinkFactory, not both',
            };
            this.session.failInitialize(err);
            throw new OpeningErrorException(err);
        }
        if (options.audioSink !== undefined && !isValidAudioSink(options.audioSink)) {
            const err: OpeningError = {
                code: 'INVALID_CONFIG',
                phase: 'initialize',
                field: 'audioSink',
                message: 'audioSink must implement ProceduralAudioInterface',
            };
            this.session.failInitialize(err);
            throw new OpeningErrorException(err);
        }
        if (options.audioSinkFactory !== undefined && typeof options.audioSinkFactory !== 'function') {
            const err: OpeningError = {
                code: 'INVALID_CONFIG',
                phase: 'initialize',
                field: 'audioSinkFactory',
                message: 'audioSinkFactory must be a function',
            };
            this.session.failInitialize(err);
            throw new OpeningErrorException(err);
        }
        if (
            options.hostInput !== undefined &&
            options.hostInput !== null &&
            (typeof options.hostInput.suspend !== 'function' || typeof options.hostInput.resume !== 'function')
        ) {
            const err: OpeningError = {
                code: 'INVALID_CONFIG',
                phase: 'initialize',
                field: 'hostInput',
                message: 'hostInput must implement suspend(token) and resume(token)',
            };
            this.session.failInitialize(err);
            throw new OpeningErrorException(err);
        }

        const systemReducedMotion =
            typeof window !== 'undefined' && typeof window.matchMedia === 'function'
                ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
                : false;

        const presRes = validateAndResolvePresentationConfig(options.presentation, {
            audioEnabled: options.audioEnabled,
            initialMuted: options.initialMuted,
            masterVolume: options.masterVolume,
            reducedMotion: options.reducedMotion,
            showDefaultHud: options.showDefaultHud,
            brandCopyMode: options.brandCopyMode,
            systemReducedMotion,
        });
        if (!presRes.ok) {
            this.session.failInitialize(presRes.error);
            throw new OpeningErrorException(presRes.error);
        }

        const rc: ResolvedRenderConfig = {
            stage3DLayer: options.renderConfig?.stage3DLayer ?? Layers.Enum.EDITOR,
            particleLayer: options.renderConfig?.particleLayer ?? PARTICLE_RENDER_LAYER,
            uiLayer: options.renderConfig?.uiLayer ?? Layers.Enum.SCENE_GIZMO,
            cameraPriorityBase: options.renderConfig?.cameraPriorityBase ?? 1073742000,
            validateHostCameraConflicts: options.renderConfig?.validateHostCameraConflicts ?? true,
        };

        const layerCheck = this.validateRenderConfig(rc);
        if (!layerCheck.ok) {
            this.session.failInitialize(layerCheck.error);
            throw new OpeningErrorException(layerCheck.error);
        }

        const cfg = presRes.config;
        this.presentation = cfg;
        this.renderConfig = rc;
        this.catalog = options.catalog ?? DEFAULT_CARD_CATALOG_PROVIDER;
        this.brandCopyMode = options.brandCopyMode ?? 'host';
        this.missingTexturePolicy = options.missingTexturePolicy ?? 'error';
        this.showDefaultHud = cfg.hud.showDefaultHud;
        this.hostInputAdapter = options.hostInput ?? null;
        this.timeScale = cfg.motion.timeScale;
        this.reducedMotion = cfg.motion.reducedMotion;
        this.reducedMotionOverridden = cfg.motion.reducedMotionExplicit;

        this.isDefaultHudColors =
            cfg.hud.colors.textPrimary === '#e4eaf8' &&
            cfg.hud.colors.textSecondary === '#9aa8cc' &&
            cfg.hud.colors.buttonFill === 'rgba(22, 28, 52, 0.88)' &&
            cfg.hud.colors.buttonBorder === 'rgba(138, 158, 224, 0.42)' &&
            cfg.hud.colors.buttonText === '#f0f4ff';
        if (this.isDefaultHudColors) {
            this.hudColorTextPrimary = new Color(236, 244, 240, 245);
            this.hudColorTextSecondary = new Color(200, 214, 206, 225);
            this.hudColorBtnFill = new Color(20, 26, 23, 215);
            this.hudColorBtnBorder = new Color(255, 255, 255, 72);
            this.hudColorBtnText = Color.WHITE.clone();
        } else {
            this.hudColorTextPrimary = parseCssColorToCocos(cfg.hud.colors.textPrimary, new Color(236, 244, 240, 245));
            this.hudColorTextSecondary = parseCssColorToCocos(cfg.hud.colors.textSecondary, new Color(200, 214, 206, 225));
            this.hudColorBtnFill = parseCssColorToCocos(cfg.hud.colors.buttonFill, new Color(20, 26, 23, 215));
            this.hudColorBtnBorder = parseCssColorToCocos(cfg.hud.colors.buttonBorder, new Color(255, 255, 255, 72));
            this.hudColorBtnText = parseCssColorToCocos(cfg.hud.colors.buttonText, Color.WHITE);
        }
        this.hudBtnRadius = cfg.hud.buttonRadius;
        this.hudFontScale = cfg.hud.fontSizeScale;

        try {
            if (this.ownsAudioSink) {
                this.audio.destroy();
            }
            if (options.audioSink) {
                this.audio = options.audioSink;
                this.ownsAudioSink = false;
            } else if (options.audioSinkFactory) {
                const created = options.audioSinkFactory();
                if (!isValidAudioSink(created)) {
                    throw new OpeningErrorException({
                        code: 'INVALID_CONFIG',
                        phase: 'initialize',
                        field: 'audioSinkFactory',
                        message: 'audioSinkFactory returned an invalid ProceduralAudioInterface',
                    });
                }
                this.audio = created;
                this.ownsAudioSink = true;
            } else {
                this.audio = new ProceduralAudioManager({
                    enabled: cfg.audio.enabled,
                    initialMuted: cfg.audio.initialMuted,
                    masterVolume: cfg.audio.masterVolume,
                    storage: options.audioStorage ?? null,
                });
                this.ownsAudioSink = true;
            }

            let errorLoggedOnce = false;
            this.audioRouter = new AudioEventRouter(this.audio, {
                enabled: cfg.audio.enabled,
                eventFilters: cfg.audio.events,
                onSinkError: (err, method, disabledSessionAudio) => {
                    if (!errorLoggedOnce || disabledSessionAudio) {
                        errorLoggedOnce = true;
                        console.warn(
                            `[PrismPackOpeningComponent:${this.componentId}] Audio sink error in ${method}${
                                disabledSessionAudio ? ' (session audio disabled after repeated errors)' : ''
                            }:`,
                            err,
                        );
                    }
                },
            });
            if (options.audioSink || options.audioSinkFactory) {
                if (options.initialMuted !== undefined || options.presentation?.audio?.initialMuted !== undefined) {
                    this.audioRouter.setMuted(cfg.audio.initialMuted);
                }
                if (options.masterVolume !== undefined || options.presentation?.audio?.masterVolume !== undefined) {
                    this.audioRouter.setMasterVolume(cfg.audio.masterVolume);
                }
            }

            this.applyPresentationToSubsystems(cfg);

            if (this.ownsAssetProvider && this.assetProvider) {
                this.assetProvider.release?.();
            }
            if (options.assets) {
                this.assetProvider = options.assets;
                this.ownsAssetProvider = false;
            } else {
                this.assetProvider = new ResourcesOpeningAssetProvider();
                this.ownsAssetProvider = true;
            }

            this.wireCoreControllerCallbacks();

            if (!this.scopeAcquired) {
                CardPrintBuilder.acquireSharedScope();
                this.scopeAcquired = true;
            }

            const coreAssets = await this.loadCoreAssets(this.assetProvider, cfg);
            if (this.testFaultHooks?.failAfterCoreLoad) {
                throw new Error('Injected fault after core asset load');
            }
            if (this.isDestroyed || token !== this.initToken || this.session.state !== 'initializing') {
                throw new OpeningErrorException({
                    code: 'CANCELLED',
                    phase: 'initialize',
                    message: 'Initialization cancelled or component destroyed',
                });
            }
            this.buildOwnedSceneTree(coreAssets);
            this.setOverlayVisible(false);
            this.session.finishInitialize();
        } catch (err) {
            this.rollbackFailedInitialize();
            if (this.isDestroyed) {
                throw err;
            }
            const openingErr: OpeningError =
                err instanceof OpeningErrorException
                    ? err.openingError
                    : {
                          code: err instanceof Error && /asset|texture|effect/i.test(err.message)
                              ? 'ASSET_LOAD_FAILED'
                              : 'INTERNAL_ERROR',
                          phase: 'initialize',
                          message: err instanceof Error ? err.message : String(err),
                      };
            this.session.failInitialize(openingErr);
            throw new OpeningErrorException(openingErr);
        }
    }

    public async play(request: PackOpeningRequest): Promise<OpeningSessionHandle> {
        const can = this.session.canStartPlay();
        if (!can.ok) {
            throw new OpeningErrorException(can.error);
        }

        const sessionId = this.session.allocateSessionId();
        const validated = validateAndBuildPackOpeningData(request, {
            catalog: this.catalog,
            sessionId,
            themes: this.presentation.pack.themes,
            defaultThemeId: this.presentation.pack.defaultThemeId,
        });
        if (!validated.ok) {
            this.session.emitNonSessionError(validated.error);
            throw new OpeningErrorException(validated.error);
        }

        const occupiedOwner = this.inputAdapter.isCanvasOccupiedByOther(game.canvas, this.componentId);
        if (occupiedOwner) {
            const err: OpeningError = {
                code: 'CANVAS_OCCUPIED',
                phase: 'play',
                message: `GameCanvas is currently occupied by another active pack opening instance (${occupiedOwner})`,
                sessionId,
                packId: validated.data.id,
            };
            this.session.emitNonSessionError(err);
            throw new OpeningErrorException(err);
        }

        const handle = this.session.beginSession(sessionId, {
            packId: validated.data.id,
            themeCode: validated.themeCode,
            isGodPack: validated.data.isGodPack,
            cards: validated.cards,
        });

        const token = ++this.prepareToken;
        const { charPaths, fullArtPaths } = collectRequiredCardTexturePaths(validated.data);
        const charMap = new Map<string, Texture2D>();
        const fullArtMap = new Map<string, Texture2D>();
        const failedPaths: string[] = [];

        const provider = this.assetProvider;
        if (!provider) {
            const err: OpeningError = {
                code: 'NOT_INITIALIZED',
                phase: 'prepare',
                message: 'Asset provider is unavailable',
                sessionId,
                packId: validated.data.id,
            };
            this.session.failSession(err, false);
            throw new OpeningErrorException(err);
        }

        const loadJobs: Array<Promise<void>> = [];

        for (let i = 0; i < charPaths.length; i++) {
            const p = charPaths[i];
            loadJobs.push(
                provider
                    .loadTexture(p)
                    .then((tex) => {
                        if (tex && tex.isValid) {
                            charMap.set(p, tex);
                        } else {
                            failedPaths.push(p);
                        }
                    })
                    .catch(() => {
                        failedPaths.push(p);
                    }),
            );
        }
        for (let i = 0; i < fullArtPaths.length; i++) {
            const p = fullArtPaths[i];
            loadJobs.push(
                provider
                    .loadTexture(p)
                    .then((tex) => {
                        if (tex && tex.isValid) {
                            fullArtMap.set(p, tex);
                        } else {
                            failedPaths.push(p);
                        }
                    })
                    .catch(() => {
                        failedPaths.push(p);
                    }),
            );
        }

        await Promise.all(loadJobs);

        if (
            this.isDestroyed ||
            token !== this.prepareToken ||
            this.session.getActiveSessionId() !== sessionId ||
            this.session.state !== 'preparing'
        ) {
            throw new OpeningErrorException({
                code: 'CANCELLED',
                phase: 'prepare',
                message: 'Session was cancelled during asset preparation',
                sessionId,
                packId: validated.data.id,
            });
        }

        if (failedPaths.length > 0 && this.missingTexturePolicy === 'error') {
            const err: OpeningError = {
                code: 'ASSET_LOAD_FAILED',
                phase: 'prepare',
                message: `Failed to load ${failedPaths.length} required card texture(s): ${failedPaths.join(', ')}`,
                sessionId,
                packId: validated.data.id,
                failedResources: failedPaths,
            };
            this.session.failSession(err, false);
            throw new OpeningErrorException(err);
        }

        // Transactional lease acquisition, host input coordination, and view activation
        try {
            const leaseAcquire = this.inputAdapter.acquire(game.canvas, this.componentId, {
                onPointerDown: this.onCanvasPointerDown,
                onPointerMove: this.onWindowPointerMove,
                onPointerUp: this.onWindowPointerUp,
                onPointerCancel: this.onWindowPointerCancel,
                onLostPointerCapture: this.onLostPointerCapture,
                onWindowBlur: this.onWindowBlur,
                onWindowResize: this.onWindowResize,
                onWindowKeyDown: this.onWindowKeyDown,
                onDocumentLeave: this.onDocumentLeave,
                onVisibilityChange: this.onVisibilityChange,
            });
            if (!leaseAcquire.ok) {
                throw new OpeningErrorException({
                    code: 'CANVAS_OCCUPIED',
                    phase: 'prepare',
                    message: `GameCanvas input lease acquired by another instance (${leaseAcquire.activeOwnerId})`,
                    sessionId,
                    packId: validated.data.id,
                });
            }

            this.suspendHostInput(sessionId);

            if (this.testFaultHooks?.failAfterLeaseBeforeActivate) {
                throw new Error('Injected fault after acquiring canvas lease before activating views');
            }

            this.activeCardsSnapshot = validated.cards;
            this.activateSessionOnViews(
                validated.data,
                validated.themeIndex,
                handle.openingGeneration,
                charMap,
                fullArtMap,
            );

            this.session.markPlaying(validated.themeCode, validated.data.isGodPack);
            return handle;
        } catch (err) {
            const openingErr: OpeningError =
                err instanceof OpeningErrorException
                    ? err.openingError
                    : {
                          code: 'INTERNAL_ERROR',
                          phase: 'play',
                          message: err instanceof Error ? err.message : String(err),
                          sessionId,
                          packId: validated.data.id,
                      };
            try {
                if (this.session.getActiveSessionId() === sessionId) {
                    this.session.failSession(openingErr, false);
                } else {
                    this.session.emitNonSessionError(openingErr);
                }
            } finally {
                // Belt-and-suspenders guarantee even if a subscriber/hook threw
                this.resetSessionRuntimeState();
                this.setOverlayVisible(false);
                this.inputAdapter.release();
                this.resumeHostInput(sessionId);
                this.activeCardsSnapshot = [];
            }
            throw new OpeningErrorException(openingErr);
        }
    }

    public revealAll(): boolean {
        if (this.isDestroyed || this.session.state !== 'playing') return false;
        if (!this.presentation.interaction.allowRevealAll) return false;
        const count = this.spread.triggerFlipAll();
        this.refreshUi();
        return count > 0;
    }

    public shake(): boolean {
        if (this.isDestroyed || (this.session.state !== 'playing' && this.session.state !== 'completed')) {
            return false;
        }
        if (!this.presentation.interaction.allowShake) return false;
        return this.triggerShakePackPeek('button');
    }

    public setPaused(paused: boolean): void {
        this.currentSessionPaused = Boolean(paused);
        this.session.paused = this.currentSessionPaused;
        if (this.currentSessionPaused) {
            this.audioRouter.onStopRip();
        }
        this.tearSequence.setPaused(this.currentSessionPaused);
        this.spread.setPaused(this.currentSessionPaused);
        this.refreshUi();
    }

    public isPaused(): boolean {
        return this.currentSessionPaused;
    }

    public setMuted(muted: boolean): void {
        this.audioRouter.setMuted(muted);
        this.refreshUi();
    }

    public isMuted(): boolean {
        return this.audioRouter.isMuted();
    }

    public setMasterVolume(volume: number): void {
        this.audioRouter.setMasterVolume(volume);
        this.refreshUi();
    }

    public getMasterVolume(): number {
        return this.audioRouter.getMasterVolume();
    }

    public setReducedMotion(enabled: boolean): void {
        this.reducedMotion = Boolean(enabled);
        this.reducedMotionOverridden = true;
        this.syncReducedMotionToSubsystems();
        this.refreshUi();
    }

    public setShowDefaultHud(visible: boolean): void {
        this.showDefaultHud = Boolean(visible);
        if (this.defaultHudRoot && this.defaultHudRoot.isValid) {
            this.defaultHudRoot.active = this.showDefaultHud;
        }
        this.refreshUi();
    }

    public cancel(reason = 'cancelled'): void {
        if (this.isDestroyed) return;
        this.prepareToken++;
        this.session.cancel(reason);
    }

    public close(): void {
        if (this.isDestroyed) return;
        this.prepareToken++;
        this.session.close();
    }

    public dispose(): void {
        if (this.isDestroyed && this.session.state === 'disposed') return;
        this.initToken++;
        this.prepareToken++;
        this.isDestroyed = true;

        try {
            this.session.dispose();
        } finally {
            this.inputAdapter.release();
            this.resumeHostInput();
        }
        this.tearInteraction.reset();
        this.spreadInteraction.reset(this.spread);

        this.cleanupOwnedSceneAndResources();
        this.defaultUiTargets.length = 0;
        this.extraUiTargets.length = 0;
    }

    public subscribe(listener: OpeningEventListener): () => void {
        return this.session.subscribe(listener);
    }

    public getState(): OpeningState {
        return this.session.state;
    }

    public getDiagnosticSnapshot(): OpeningDiagnosticSnapshot {
        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        const proj =
            this.spreadView && this.overlayRoot?.activeInHierarchy
                ? this.spreadView.getProjectedCardMetrics(
                      this.stageCamera,
                      { left: m.rectLeft, top: m.rectTop, width: m.rectWidth, height: m.rectHeight },
                      this.spread.items,
                  )
                : { cards: [], unionBounds: null };
        return {
            componentId: this.componentId,
            state: this.session.state,
            paused: this.currentSessionPaused,
            sessionId: this.session.getActiveSessionId(),
            packId: this.session.getActivePackId(),
            openingGeneration: this.session.getActiveGeneration(),
            stageState: this.spread.stageState,
            packStageState: this.packMotion.getStageState(),
            spreadReady: this.spread.spreadReady,
            revealedCount: this.session.getRevealedCount(),
            settledCount: this.session.getSettledCount(),
            unrevealedCount: this.spread.getUnrevealedCount(),
            zoomedInstanceId: this.spread.zoomedInstanceId,
            overlayActive: Boolean(this.overlayRoot?.activeInHierarchy),
            inputBound: this.inputAdapter.isBound(),
            ownedPointerCaptures: this.inputAdapter.getOwnedPointerCaptureCount(),
            renderConfig: {
                stage3DLayer: this.renderConfig.stage3DLayer,
                particleLayer: this.renderConfig.particleLayer,
                uiLayer: this.renderConfig.uiLayer,
                cameraPriorityBase: this.renderConfig.cameraPriorityBase,
            },
            presentation: {
                mode: this.presentation.pack.mode,
                packMode: this.presentation.pack.mode,
                cardBackMode: this.presentation.card.back.mode,
                mascotMode: this.presentation.pack.mascot.mode,
                themeCount: this.presentation.pack.themes.length,
                defaultThemeId: this.presentation.pack.defaultThemeId,
                tearMode: this.presentation.interaction.tearMode,
                autoReveal: this.presentation.interaction.autoReveal,
                ribbonEnabled: this.ribbonEnabled,
                particlesEnabled: this.particlesEnabled,
                feedbackEnabled: this.feedbackEnabled,
                audioEnabled: this.audioRouter.isEnabled(),
                audioRouterErrors: this.audioRouter.getErrorCount(),
                audioFaultDisabled: this.audioRouter.isFaultDisabled(),
                hudButtons: { ...this.presentation.hud.buttons },
            } as OpeningDiagnosticSnapshot['presentation'],
            resources: this.spreadView?.getResourceSummary() ?? null,
            audio: this.audioRouter.getTelemetry(),
            cards: this.activeCardsSnapshot,
            projectedCards: proj.cards,
            viewport: {
                rectLeft: m.rectLeft,
                rectTop: m.rectTop,
                rectWidth: m.rectWidth,
                rectHeight: m.rectHeight,
                packWidthCss: Number(m.packWidthCss.toFixed(2)),
                packHeightCss: Number(m.packHeightCss.toFixed(2)),
            },
        };
    }

    /* ======================== Cocos Lifecycle ======================== */

    onDisable(): void {
        if (this.isDestroyed) return;
        this.audioRouter.onStopRip();
        this.tearInteraction.reset();
        this.spreadInteraction.reset(this.spread);
        this.activePackPointerId = null;
        this.tearDirty = false;
        if (this.session.isBusy()) {
            this.cancel('component-disabled');
        } else {
            this.inputAdapter.release();
        }
    }

    onDestroy(): void {
        this.dispose();
    }

    update(dt: number): void {
        if (
            this.isDestroyed ||
            !this.packView ||
            !this.spreadView ||
            !this.overlayRoot ||
            !this.overlayRoot.activeInHierarchy ||
            (this.session.state !== 'playing' && this.session.state !== 'completed')
        ) {
            return;
        }

        const t0 = performance.now();
        this.syncOverlayWorldAlignment();

        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        const visSize = view.getVisibleSize();
        const liveUiW = visSize.width || this.uiCanvasTransform?.width || 1280;
        const liveUiH = visSize.height || this.uiCanvasTransform?.height || 720;

        if (
            Math.abs(m.rectWidth - this.lastViewportW) > 0.5 ||
            Math.abs(m.rectHeight - this.lastViewportH) > 0.5 ||
            Math.abs(liveUiW - this.lastUiW) > 0.5 ||
            Math.abs(liveUiH - this.lastUiH) > 0.5
        ) {
            this.lastViewportW = m.rectWidth;
            this.lastViewportH = m.rectHeight;
            this.lastUiW = liveUiW;
            this.lastUiH = liveUiH;
            this.spread.updateViewportLayout(m.rectWidth, m.rectHeight, m.baseCardWidthCss);
            this.ribbonJet.fitBounds(m.rectWidth, m.rectHeight, m.packWidthCss, m.packHeightCss, this.reducedMotion);
            this.rescaleUiForViewport();
        }

        const effectiveDt = this.currentSessionPaused ? 0 : Math.max(0, dt) * this.timeScale;
        const dims = this.packView.dims ?? DEFAULT_PACK_DIMENSIONS;
        const pxToWorldOrig = dims.height / ORIG_PACK_HEIGHT_PX;
        const activeGen = this.session.getActiveGeneration();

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

        if (
            !this.currentSessionPaused &&
            this.tearInteraction.checkAutoBurst(this.packMotion, this.reducedMotion, m.rectHeight)
        ) {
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

        const tearFeedback = this.tearInteraction.getFeedback();
        const isActivelyTearing = this.tearInteraction.isDragging() || tearFeedback.autoCompleting;
        this.audioRouter.onTearProgressFrame(
            stageBeforeTear,
            firstTearDelta,
            dt,
            this.currentSessionPaused,
            isActivelyTearing,
            activeGen,
        );

        const ribbonBurstTick = Boolean(seqState.justBurst || this.pendingOpenBurst);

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
            this.spread.startPackOpening(snap, this.tmpViewport, { generation: activeGen });
            this.burstCpuMs = performance.now() - burstStartMs;
            if (!this.isLiveSessionGeneration(activeGen)) {
                return;
            }
            this.refreshUi();
        }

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

        const packFallYCss = -seqState.packFallOffsetY / m.pxToWorld;
        this.spread.step(
            effectiveDt,
            packFallYCss,
            -packMotionState.eulerDeg[0],
            packMotionState.eulerDeg[1],
            this.tmpViewport,
        );
        if (!this.isLiveSessionGeneration(activeGen)) {
            return;
        }
        this.session.reconcileFromSpreadItems(this.spread.items, activeGen);
        if (!this.isLiveSessionGeneration(activeGen)) {
            return;
        }
        this.spreadView.applyItems(this.spread.items);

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
                activeGen,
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

        const baseOriginOffsetX =
            this.tmpProj.stageOriginClientX - m.rectLeft - m.rectWidth * 0.5 - this.lastAppliedShakeXCss;
        const baseOriginOffsetY =
            this.tmpProj.stageOriginClientY - m.rectTop - m.rectHeight * 0.5 - this.lastAppliedShakeYCss;

        if (this.stageCamera) {
            this.tmpPos.set(
                this.baseCameraPos.x - shakeX * m.pxToWorld,
                this.baseCameraPos.y + shakeY * m.pxToWorld,
                this.baseCameraPos.z,
            );
            this.stageCamera.node.setPosition(this.tmpPos);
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

    /* ======================== @internal Demo Bridge ======================== */
    /* Used exclusively by the local PackOpening.scene Demo adapter; not part of host contract. */

    /** Returns the optional container node above the modal blocker for host-provided custom HUD controls. */
    public getHostHudContainer(): Node | null {
        return this.externalUiOverlaySlot;
    }

    /** Returns the UI layer bitmask used by `getHostHudContainer()`. */
    public getUiLayer(): number {
        return this.renderConfig.uiLayer;
    }

    /** Registers a host-mounted HUD button/control so pointer events over it do not hit 3D pack/cards. */
    public registerHostHudTarget(node: Node, ui: UITransform): void {
        this.extraUiTargets.push({ node, ui });
    }

    /** Clears previously registered host HUD hit targets. */
    public clearHostHudTargets(): void {
        this.extraUiTargets.length = 0;
    }

    /** @internal */
    public getUiOverlayParent(): Node | null {
        return this.externalUiOverlaySlot;
    }

    /** @internal */
    public registerExtraUiTarget(node: Node, ui: UITransform): void {
        this.extraUiTargets.push({ node, ui });
    }

    /** @internal */
    public clearExtraUiTargets(): void {
        this.extraUiTargets.length = 0;
    }

    /** @internal */
    public getViewportLayoutMetrics(): {
        vw: number;
        vh: number;
        uiW: number;
        uiH: number;
        cssToUi: number;
    } {
        const rect = game.canvas?.getBoundingClientRect();
        const vw = rect?.width ?? 1280;
        const vh = rect?.height ?? 720;
        const vis = view.getVisibleSize();
        const uiW = vis.width || this.uiCanvasTransform?.width || 1280;
        const uiH = vis.height || this.uiCanvasTransform?.height || 720;
        return { vw, vh, uiW, uiH, cssToUi: uiH / Math.max(1, vh) };
    }

    /** @internal */
    public setTimeScale(scale: number): void {
        if (typeof scale !== 'number' || !Number.isFinite(scale)) return;
        this.timeScale = Math.max(0.05, Math.min(4, scale));
    }

    /** @internal */
    public setDemoEffectToggles(opts: {
        ribbonEnabled?: boolean;
        ribbonPointerMode?: 'auto' | 'fine' | 'coarse';
        ribbonLayerMode?: RibbonLayerDebugMode;
        ribbonBoundsVisible?: boolean;
        particlesEnabled?: boolean;
        particleLayers?: { rings?: boolean; sparks?: boolean; confetti?: boolean };
        particleOriginsVisible?: boolean;
        feedbackEnabled?: boolean;
    }): void {
        if (opts.ribbonEnabled !== undefined) {
            this.ribbonEnabled = opts.ribbonEnabled;
            this.ribbonView?.setEnabled(opts.ribbonEnabled);
        }
        if (opts.ribbonPointerMode !== undefined) {
            this.ribbonPointerMode = opts.ribbonPointerMode;
        }
        if (opts.ribbonLayerMode !== undefined) {
            this.ribbonView?.setLayerMode(opts.ribbonLayerMode);
        }
        if (opts.ribbonBoundsVisible !== undefined) {
            this.ribbonBoundsVisible = opts.ribbonBoundsVisible;
            if (this.ribbonDebugGfx) {
                this.ribbonDebugGfx.node.active = opts.ribbonBoundsVisible;
                if (!opts.ribbonBoundsVisible) this.ribbonDebugGfx.clear();
            }
        }
        if (opts.particlesEnabled !== undefined) {
            this.particlesEnabled = opts.particlesEnabled;
            this.particleView?.setEnabled(opts.particlesEnabled);
        }
        if (opts.particleLayers !== undefined) {
            this.particleView?.setLayerVisibility(opts.particleLayers);
        }
        if (opts.particleOriginsVisible !== undefined) {
            this.particleOriginsVisible = opts.particleOriginsVisible;
            if (this.particleDebugGfx) {
                this.particleDebugGfx.node.active = opts.particleOriginsVisible;
                if (!opts.particleOriginsVisible) this.particleDebugGfx.clear();
            }
        }
        if (opts.feedbackEnabled !== undefined) {
            this.feedbackEnabled = opts.feedbackEnabled;
            this.stageFeedbackView?.setEnabled(opts.feedbackEnabled);
            if (!opts.feedbackEnabled) {
                this.stageImpact.reset();
                this.pullBanner.hide();
            }
        }
    }

    /** @internal Demo-only sealed pack swap (Luck Armed); throws in host mode. */
    public demoSwapSealedPack(deck: PackOpeningData, playAwakening: boolean): boolean {
        if (this.brandCopyMode !== 'demo') {
            throw new Error('demoSwapSealedPack is only allowed in Demo mode');
        }
        if (!this.packView || !this.spreadView) return false;
        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        if (!this.spread.swapSealedDeck(deck, this.tmpViewport)) {
            return false;
        }
        this.spreadView.applyDeck(deck);
        const themeIdx = this.resolveThemeIndex(deck.themeId);
        this.applyPackTheme(deck.isGodPack, themeIdx);
        this.particles.prepareForNewPack(
            this.spread.openingGeneration,
            deck.isGodPack,
            this.getEffectiveCoarsePointer(),
            this.reducedMotion,
            false,
        );
        if (playAwakening && this.presentation.interaction.allowAwakeningEffect && this.feedbackEnabled) {
            this.triggerSealedAwakeningVisuals(m);
            this.triggerShakePackPeek('awaken');
        }
        this.refreshUi();
        return true;
    }

    /** @internal */
    public demoSetPackThemeAndGod(themeIndex?: number, isGodPack?: boolean): void {
        if (this.brandCopyMode !== 'demo' || !this.packView) return;
        if (isGodPack !== undefined) this.packView.setGodPack(isGodPack);
        if (themeIndex !== undefined) this.packView.setTheme(themeIndex);
        this.refreshUi();
    }

    /** @internal */
    public demoFinishTear(): boolean {
        if (this.brandCopyMode !== 'demo') return false;
        return this.triggerFinishOpening();
    }

    /** @internal */
    public demoSkipToSpread(): void {
        if (this.brandCopyMode !== 'demo') return;
        this.computeMetrics(this.tmpViewport, this.tmpProj);
        this.spread.skipToSpread(this.tmpViewport);
        this.particles.bindGeneration(this.spread.openingGeneration);
        this.spreadView?.applyItems(this.spread.items);
        this.session.reconcileFromSpreadItems(this.spread.items, this.session.getActiveGeneration());
        this.refreshUi();
    }

    /** @internal */
    public demoFlipAll(): number {
        return this.spread.triggerFlipAll();
    }

    /** @internal */
    public demoEmitTestBurst(): void {
        if (this.brandCopyMode !== 'demo') return;
        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        const [mx, my] = this.projectPackLocalToCanvasCss(50, 16, 20, m);
        this.particles.emitDebugTestBurst(
            mx,
            my,
            m.packWidthCss,
            this.packView?.getGodPack() ?? false,
            this.getEffectiveCoarsePointer(),
        );
    }

    /** @internal */
    public demoPreviewRevealParticles(rarity: CardRarity, foilVariant: CardFoilVariant = 'none'): boolean {
        if (this.brandCopyMode !== 'demo') return false;
        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        return this.particles.emitDebugRevealPreview(
            rarity,
            foilVariant,
            m.rectWidth * 0.5,
            m.rectHeight * 0.5,
            m.packWidthCss * 0.34,
            this.getEffectiveCoarsePointer(),
        );
    }

    /** @internal */
    public demoTriggerImpact(rarity: 'ultra' | 'secret'): boolean {
        if (this.brandCopyMode !== 'demo' || !this.feedbackEnabled) return false;
        const ok = this.stageImpact.trigger(rarity, this.reducedMotion);
        if (rarity === 'secret') {
            this.pullBanner.show('SECRET RARE DISCOVERED', '秘藏幻彩出货 · Astral (棱镜星尘)');
        } else {
            this.pullBanner.show('ULTRA RARE HIT', '超稀有金卡 · Helios (逆闪异画)');
        }
        return ok;
    }

    /** @internal */
    public demoShowGodBanner(): void {
        if (this.brandCopyMode !== 'demo' || !this.feedbackEnabled) return;
        this.pullBanner.showGodPackBanner(true);
    }

    /** @internal */
    public demoPlayRawSfx(event: SfxEventName, arg1?: unknown, arg2?: unknown): void {
        if (this.brandCopyMode !== 'demo') return;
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
    }

    /** @internal */
    public demoUnlockAudio(): void {
        this.audio.unlock();
    }

    /** @internal */
    public demoToggleMute(): boolean {
        return this.audio.toggleMute();
    }

    /** @internal */
    public demoTriggerUiClick(): void {
        this.audioRouter.onUiClick();
    }

    /** @internal */
    public demoHitTestCard(clientX: number, clientY: number): string | null {
        return this.hitTestCardsStrict3D(clientX, clientY);
    }

    /** @internal */
    public demoHitTestPack(clientX: number, clientY: number): boolean {
        return this.hitTestPackStrict3D(clientX, clientY);
    }

    /** @internal */
    public demoShakePackPeek(source: ShakePeekSource = 'debug'): boolean {
        return this.triggerShakePackPeek(source);
    }

    /** @internal */
    public demoGetRawState() {
        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        const proj = this.spreadView
            ? this.spreadView.getProjectedCardMetrics(
                  this.stageCamera,
                  { left: m.rectLeft, top: m.rectTop, width: m.rectWidth, height: m.rectHeight },
                  this.spread.items,
              )
            : { cards: [], unionBounds: null };
        const sorted = this.frameSamplesMs.slice().sort((a, b) => a - b);
        const p50 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.5)] : this.measuredFrameMs;
        const p95 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.95)] : this.measuredFrameMs;
        const maxMs = sorted.length ? sorted[sorted.length - 1] : this.measuredFrameMs;

        return {
            ready: Boolean(this.packView && this.spreadView),
            stageState: this.spread.stageState,
            packStageState: this.packMotion.getStageState(),
            openingGeneration: this.spread.openingGeneration,
            isGodPack: this.packView?.getGodPack() ?? false,
            themeIndex: this.packView?.getThemeIndex() ?? 2,
            reducedMotion: this.reducedMotion,
            paused: this.currentSessionPaused,
            timeScale: this.timeScale,
            packVisible: this.lastPackVisible,
            packFallOffsetY: this.lastPackFallOffsetY,
            packPosition: this.lastPackPos,
            tearProgress: this.tearSequence.p.x,
            tearTargetProgress: this.tearSequence.p.to,
            clockSec: this.spread.clockSec,
            openedAtSec: this.spread.openedAtSec,
            orbitStartedAtSec: this.spread.orbitStartedAtSec,
            spreadReady: this.spread.spreadReady,
            unrevealedCount: this.spread.getUnrevealedCount(),
            zoomedInstanceId: this.spread.zoomedInstanceId,
            focusedSlot: this.spread.focusedSlot,
            projectedCards: proj.cards,
            spreadItems: this.spread.items,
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
                    peekCount: this.packFeedback.getPeekCount(),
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
        };
    }

    /* ======================== Internal Lifecycle & Setup ======================== */

    private isLiveSessionGeneration(generation: number): boolean {
        return (
            !this.isDestroyed &&
            this.session.getActiveGeneration() === generation &&
            (this.session.state === 'playing' || this.session.state === 'completed')
        );
    }

    private suspendHostInput(sessionId: string): void {
        if (!this.hostInputAdapter) return;
        this.suspendedHostToken = sessionId;
        try {
            this.hostInputAdapter.suspend(sessionId);
        } catch (err) {
            console.error(`[PrismPackOpeningComponent:${this.componentId}] hostInput.suspend threw:`, err);
        }
    }

    private resumeHostInput(expectedToken?: string): void {
        const token = this.suspendedHostToken;
        if (!token) return;
        if (expectedToken && token !== expectedToken) return;
        this.suspendedHostToken = null;
        if (!this.hostInputAdapter) return;
        try {
            this.hostInputAdapter.resume(token);
        } catch (err) {
            console.error(`[PrismPackOpeningComponent:${this.componentId}] hostInput.resume threw:`, err);
        }
    }

    private applyPresentationToSubsystems(cfg: ResolvedOpeningPresentationConfig): void {
        this.ribbonEnabled = cfg.effects.ribbon.enabled;
        this.ribbonJet.setPalette(cfg.effects.ribbon.palette);
        this.particles.setCustomization({
            confettiEnabled: cfg.effects.confetti.enabled,
            confettiNormalPalette: cfg.effects.confetti.normalPalette,
            confettiGodPalette: cfg.effects.confetti.godPalette,
            confettiCountScale: cfg.effects.confetti.countScale,
            sparksEnabled: cfg.effects.sparks.enabled,
            sparksPalette: cfg.effects.sparks.palette,
            sparksCountScale: cfg.effects.sparks.countScale,
            shockwaveEnabled: cfg.effects.shockwave.enabled,
            shockwaveColorOverride: cfg.effects.shockwave.colorOverride,
            shockwaveIntensity: cfg.effects.shockwave.intensity,
        });
        this.particlesEnabled =
            (cfg.effects.confetti.enabled && cfg.effects.confetti.countScale > 0) ||
            (cfg.effects.sparks.enabled && cfg.effects.sparks.countScale > 0) ||
            (cfg.effects.shockwave.enabled && cfg.effects.shockwave.intensity > 0);

        this.stageImpact.setConfig({
            shakeEnabled: cfg.effects.stageShake.enabled,
            shakeAmplitudeScale: cfg.effects.stageShake.amplitudeScale,
            flashEnabled: cfg.effects.stageFlash.enabled,
            flashIntensity: cfg.effects.stageFlash.intensity,
        });

        this.packFeedback.setConfig({
            enabled: cfg.effects.packAura.enabled,
            peekColors: cfg.effects.packAura.peekColors,
            godColor: cfg.effects.packAura.godColor,
            peekRarityLabels: cfg.hud.copy.peekRarityLabels,
        });

        this.pullBanner.setConfig({
            enabled: cfg.effects.rarityBanner.enabled,
            ultraKicker: cfg.hud.banner.ultraKicker,
            ultraTitleTemplate: cfg.hud.banner.ultraTitleTemplate,
            secretKicker: cfg.hud.banner.secretKicker,
            secretTitleTemplate: cfg.hud.banner.secretTitleTemplate,
            godKicker: cfg.hud.banner.godKicker,
            godAllHighTitle: cfg.hud.banner.godAllHighTitle,
            godMixedTitle: cfg.hud.banner.godMixedTitle,
            variantLabels: cfg.hud.banner.variantLabels,
            durationMs: cfg.hud.banner.durationMs,
            godDurationMs: cfg.hud.banner.godDurationMs,
        });

        this.feedbackEnabled =
            cfg.effects.stageShake.enabled ||
            cfg.effects.stageFlash.enabled ||
            cfg.effects.packAura.enabled ||
            cfg.effects.rarityBanner.enabled;

        this.spread.setAutoRevealMode(cfg.interaction.autoReveal);
        this.spread.setAllowZoom(cfg.interaction.allowZoom);
        this.spreadInteraction.setAllowSwipeReveal(cfg.interaction.allowSwipeReveal);
        this.spreadInteraction.setAllowZoom(cfg.interaction.allowZoom);
        this.tearInteraction.setTearMode(cfg.interaction.tearMode);
        this.syncReducedMotionToSubsystems();
    }

    private rollbackFailedInitialize(): void {
        this.cleanupOwnedSceneAndResources();
        this.defaultUiTargets.length = 0;
        this.extraUiTargets.length = 0;
        this.titleLabel = null;
        this.stageSubLabel = null;
        this.hintLabel = null;
        this.bottomHudNode = null;
        this.bottomHudWidget = null;
        this.bottomActionsNode = null;
        this.shakePeekBtnNode = null;
        this.flipAllBtnNode = null;
        this.flipAllBtnLabel = null;
        this.nextPackBtnNode = null;
        this.closeBtnNode = null;
        this.muteToggleBtnNode = null;
        this.muteToggleBg = null;
        this.muteToggleLabel = null;
        this.ribbonDebugGfx = null;
        this.particleDebugGfx = null;
        this.stageCamera = null;
        this.stageNode = null;
        this.packRootAnchor = null;
        this.cardsRootAnchor = null;
        this.ribbonParentNode = null;
        this.particleHostNode = null;
        this.uiCanvasNode = null;
        this.uiCanvasTransform = null;
        this.uiCanvasComp = null;
        this.uiCamera = null;
        this.defaultHudRoot = null;
        this.externalUiOverlaySlot = null;
    }

    private cleanupOwnedSceneAndResources(): void {
        this.spreadView?.destroy();
        this.spreadView = null;
        this.packView?.destroy();
        this.packView = null;
        this.ribbonView?.destroy();
        this.ribbonView = null;
        this.particleView?.destroy();
        this.particleView = null;
        this.stageFeedbackView?.destroy();
        this.stageFeedbackView = null;
        this.pullBannerView?.destroy();
        this.pullBannerView = null;

        this.particles.resetAll();
        this.audioRouter.unbindSession();
        if (this.ownsAudioSink) {
            try {
                this.audio.destroy();
            } catch {
                // ignore sink destroy errors
            }
        }

        this.shadowMesh?.destroy();
        this.shadowMesh = null;
        this.shadowMat?.destroy();
        this.shadowMat = null;
        this.shadowTex?.destroy();
        this.shadowTex = null;

        this.backdropMesh?.destroy();
        this.backdropMesh = null;
        this.backdropMat?.destroy();
        this.backdropMat = null;
        if (this.ownsBackdropTex) {
            this.backdropTex?.destroy();
        }
        this.backdropTex = null;
        this.ownsBackdropTex = true;

        if (this.scopeAcquired) {
            CardPrintBuilder.releaseSharedScope();
            this.scopeAcquired = false;
        }

        if (this.ownsAssetProvider && this.assetProvider) {
            this.assetProvider.release?.();
        }
        this.assetProvider = null;

        if (this.overlayRoot && this.overlayRoot.isValid) {
            this.overlayRoot.destroy();
        }
        this.overlayRoot = null;
    }

    private onSessionTerminated(
        _reason: 'cancelled' | 'closed' | 'error' | 'disposed',
        sessionId: string,
        _detail?: string,
    ): void {
        try {
            this.resetSessionRuntimeState();
        } finally {
            try {
                this.setOverlayVisible(false);
            } finally {
                try {
                    this.inputAdapter.release();
                } finally {
                    this.resumeHostInput(sessionId);
                    this.activeCardsSnapshot = [];
                }
            }
        }
    }

    private resetSessionRuntimeState(): void {
        this.pendingJustBurst = false;
        this.pendingOpenBurst = false;
        this.tearDirty = false;
        this.activePackPointerId = null;
        this.uiFocused = false;
        this.pointer.inside = false;

        this.tearSequence.setOnTearComplete(null);
        this.tearInteraction.reset();
        this.spreadInteraction.reset(this.spread);
        this.stageImpact.reset();
        this.pullBanner.hide();
        this.packFeedback.resetForNewPack(true);
        this.audioRouter.unbindSession();

        this.lastAppliedShakeXCss = 0;
        this.lastAppliedShakeYCss = 0;
        if (this.stageCamera) {
            this.stageCamera.node.setPosition(this.baseCameraPos);
        }
        this.particleView?.setCameraShakeOffset(0, 0);
        this.ribbonView?.hideAllMeshes();
        this.particleView?.hideAllMeshes();
        this.particles.resetAll();

        // Advance internal spread generation so any late callbacks from old pack are ignored
        this.spread.resetForNewPack(undefined, undefined, {
            generation: this.session.getCurrentGeneration() + 1,
        });
        this.spreadView?.applyItems(this.spread.items);
        this.tearSequence.setOnTearComplete(() => {
            this.pendingOpenBurst = true;
        });
    }

    private setOverlayVisible(visible: boolean): void {
        if (this.overlayRoot && this.overlayRoot.isValid) {
            this.overlayRoot.active = visible;
            if (visible) {
                this.syncOverlayWorldAlignment();
            }
        }
        if (this.stageCamera) {
            this.stageCamera.enabled = visible;
        }
        if (this.uiCamera) {
            this.uiCamera.enabled = visible;
        }
        if (this.particleView?.camera) {
            this.particleView.camera.enabled = visible;
        }
    }

    private syncOverlayWorldAlignment(): void {
        if (this.overlayRoot && this.overlayRoot.isValid) {
            this.overlayRoot.setWorldPosition(0, 0, 0);
            this.overlayRoot.setWorldRotationFromEuler(0, 0, 0);
            this.overlayRoot.setWorldScale(1, 1, 1);
        }
        if (this.uiCanvasNode && this.uiCanvasNode.isValid && this.uiCanvasTransform) {
            const vis = view.getVisibleSize();
            const w = vis.width || 1280;
            const h = vis.height || 720;
            if (
                Math.abs(this.uiCanvasTransform.width - w) > 0.5 ||
                Math.abs(this.uiCanvasTransform.height - h) > 0.5
            ) {
                this.uiCanvasTransform.setContentSize(w, h);
            }
            this.uiCanvasNode.setWorldPosition(w * 0.5, h * 0.5, 0);
            if (this.uiCamera) {
                this.uiCamera.orthoHeight = h * 0.5;
                this.uiCamera.node.setWorldPosition(w * 0.5, h * 0.5, 1000);
            }
        }
    }

    private validateRenderConfig(
        rc: ResolvedRenderConfig,
    ): { ok: true } | { ok: false; error: OpeningError } {
        const { stage3DLayer, particleLayer, uiLayer, cameraPriorityBase } = rc;
        if (!stage3DLayer || !particleLayer || !uiLayer) {
            return {
                ok: false,
                error: {
                    code: 'LAYER_CONFLICT',
                    phase: 'initialize',
                    message: 'stage3DLayer, particleLayer, and uiLayer must be non-zero bitmasks',
                },
            };
        }
        if (
            (stage3DLayer & particleLayer) !== 0 ||
            (stage3DLayer & uiLayer) !== 0 ||
            (particleLayer & uiLayer) !== 0
        ) {
            return {
                ok: false,
                error: {
                    code: 'LAYER_CONFLICT',
                    phase: 'initialize',
                    message: 'stage3DLayer, particleLayer, and uiLayer must not share layer bits',
                },
            };
        }

        if (rc.validateHostCameraConflicts && this.node.scene) {
            const sceneCameras = this.node.scene.getComponentsInChildren(Camera);
            const combinedLayerMask = stage3DLayer | particleLayer | uiLayer;
            for (let i = 0; i < sceneCameras.length; i++) {
                const cam = sceneCameras[i];
                if (!cam.enabledInHierarchy) continue;
                if (this.overlayRoot && cam.node.isChildOf(this.overlayRoot)) continue;
                if (this.isPrismComponentCamera(cam.node)) continue;
                if ((cam.visibility & combinedLayerMask) !== 0) {
                    return {
                        ok: false,
                        error: {
                            code: 'LAYER_CONFLICT',
                            phase: 'initialize',
                            message: `Host camera "${cam.node.name}" visibility (${cam.visibility}) overlaps component reserved layers (${combinedLayerMask})`,
                        },
                    };
                }
                if (cam.priority >= cameraPriorityBase) {
                    return {
                        ok: false,
                        error: {
                            code: 'LAYER_CONFLICT',
                            phase: 'initialize',
                            message: `Host camera "${cam.node.name}" priority (${cam.priority}) >= component cameraPriorityBase (${cameraPriorityBase})`,
                        },
                    };
                }
            }
        }

        return { ok: true };
    }

    private isPrismComponentCamera(camNode: Node): boolean {
        let cur: Node | null = camNode.parent;
        while (cur) {
            if (cur.getComponent(PrismPackOpeningComponent)) {
                return true;
            }
            cur = cur.parent;
        }
        return false;
    }

    private async loadCoreAssets(
        provider: OpeningAssetProvider,
        cfg: ResolvedOpeningPresentationConfig,
    ): Promise<CoreAssetsBundle> {
        const paths = CORE_OPENING_EFFECT_PATHS;
        const loadedEffects = new Map<string, EffectAsset>();
        let mascotTex: Texture2D | null = null;
        const customTextures = new Map<string, Texture2D>();
        const failedResources: string[] = [];

        const jobs: Array<Promise<void>> = paths.map((p) =>
            provider
                .loadEffect(p)
                .then((eff) => {
                    loadedEffects.set(p, eff);
                })
                .catch(() => {
                    failedResources.push(p);
                }),
        );

        const mascotPath =
            cfg.pack.mascot.mode === 'custom' && cfg.pack.mascot.imagePath
                ? cfg.pack.mascot.imagePath
                : CORE_MASCOT_TEXTURE_PATH;

        jobs.push(
            provider
                .loadTexture(mascotPath)
                .then((tex) => {
                    if (tex && tex.isValid) {
                        mascotTex = tex;
                    } else {
                        failedResources.push(mascotPath);
                    }
                })
                .catch(() => {
                    failedResources.push(mascotPath);
                }),
        );

        const optionalPaths = new Set<string>();
        if (cfg.pack.logoResourcePath) optionalPaths.add(cfg.pack.logoResourcePath);
        if (cfg.pack.mode === 'artwork') {
            if (cfg.pack.frontArtworkPath) optionalPaths.add(cfg.pack.frontArtworkPath);
            if (cfg.pack.backArtworkPath) optionalPaths.add(cfg.pack.backArtworkPath);
            if (cfg.pack.topSealArtworkPath) optionalPaths.add(cfg.pack.topSealArtworkPath);
            if (cfg.pack.bottomSealArtworkPath) optionalPaths.add(cfg.pack.bottomSealArtworkPath);
        }
        if (cfg.pack.mascot.ouchImagePath) optionalPaths.add(cfg.pack.mascot.ouchImagePath);
        if (cfg.card.back.mode === 'artwork' && cfg.card.back.artworkPath) {
            optionalPaths.add(cfg.card.back.artworkPath);
        }
        if (cfg.card.back.crestPath) optionalPaths.add(cfg.card.back.crestPath);
        if (cfg.card.frame.overlayPath) optionalPaths.add(cfg.card.frame.overlayPath);
        if (cfg.hud.stage.backgroundImagePath) optionalPaths.add(cfg.hud.stage.backgroundImagePath);

        optionalPaths.forEach((p) => {
            jobs.push(
                provider
                    .loadTexture(p)
                    .then((tex) => {
                        if (tex && tex.isValid) {
                            customTextures.set(p, tex);
                        } else {
                            failedResources.push(p);
                        }
                    })
                    .catch(() => {
                        failedResources.push(p);
                    }),
            );
        });

        await Promise.all(jobs);

        if (failedResources.length > 0 || !mascotTex) {
            throw new OpeningErrorException({
                code: 'ASSET_LOAD_FAILED',
                phase: 'initialize',
                message: `Failed to load required assets: ${failedResources.join(', ')}`,
                failedResources,
            });
        }

        return {
            foilEff: loadedEffects.get('effects/pouch-foil')!,
            mascotEff: loadedEffects.get('effects/pouch-mascot')!,
            lipEff: loadedEffects.get('effects/pouch-tear-lip')!,
            mascotTex,
            cardBaseEff: loadedEffects.get('effects/card-base')!,
            cardHoloEff: loadedEffects.get('effects/card-holo')!,
            cardCharEff: loadedEffects.get('effects/card-character')!,
            cardBackEff: loadedEffects.get('effects/card-back')!,
            cardAuraEff: loadedEffects.get('effects/card-aura')!,
            ribbonEff: loadedEffects.get('effects/ribbon-jet')!,
            particleEff: loadedEffects.get('effects/opening-particles')!,
            stageFeedbackEff: loadedEffects.get('effects/stage-feedback')!,
            customTextures,
        };
    }

    private buildOwnedSceneTree(assets: CoreAssetsBundle): void {
        if (this.overlayRoot && this.overlayRoot.isValid) {
            return;
        }

        const cfg = this.presentation;
        const root = new Node('PrismOverlayRoot');
        root.parent = this.node;
        root.setWorldPosition(0, 0, 0);
        this.overlayRoot = root;

        if (this.testFaultHooks?.failInBuildSceneTree) {
            throw new Error('Injected fault inside buildOwnedSceneTree');
        }

        // 1. Owned 3D Perspective Camera
        const camNode = new Node('OpeningStageCamera');
        camNode.parent = root;
        camNode.layer = this.renderConfig.stage3DLayer;
        this.baseCameraPos.set(0, -0.06, 4.9);
        camNode.setPosition(this.baseCameraPos);
        camNode.setRotationFromEuler(0, 0, 0);

        const stageCam = camNode.addComponent(Camera);
        stageCam.projection = Camera.ProjectionType.PERSPECTIVE;
        stageCam.fov = 45;
        stageCam.near = 0.2;
        stageCam.far = 100;
        stageCam.clearFlags = Camera.ClearFlag.SOLID_COLOR | Camera.ClearFlag.DEPTH | Camera.ClearFlag.STENCIL;
        stageCam.clearColor = new Color(7, 11, 9, 255);
        stageCam.priority = this.renderConfig.cameraPriorityBase;
        stageCam.visibility = this.renderConfig.stage3DLayer;
        this.stageCamera = stageCam;

        // 2. Owned 3D Stage, Pack, Ribbon, and Cards anchors
        const stageNode = new Node('OpeningStage');
        stageNode.parent = root;
        stageNode.layer = this.renderConfig.stage3DLayer;
        this.stageNode = stageNode;

        const packAnchor = new Node('OpeningPackAnchor');
        packAnchor.parent = root;
        packAnchor.layer = this.renderConfig.stage3DLayer;
        this.packRootAnchor = packAnchor;

        const ribbonParent = new Node('OpeningRibbonHost');
        ribbonParent.parent = root;
        ribbonParent.layer = this.renderConfig.stage3DLayer;
        this.ribbonParentNode = ribbonParent;

        const cardsAnchor = new Node('OpeningCardsRoot');
        cardsAnchor.parent = root;
        cardsAnchor.layer = this.renderConfig.stage3DLayer;
        this.cardsRootAnchor = cardsAnchor;

        const particleHost = new Node('OpeningParticleHost');
        particleHost.parent = root;
        particleHost.layer = this.renderConfig.particleLayer;
        this.particleHostNode = particleHost;

        const stageBgTex = cfg.hud.stage.backgroundImagePath
            ? assets.customTextures.get(cfg.hud.stage.backgroundImagePath) ?? null
            : null;
        this.buildStageBackdrop(stageNode, stageBgTex);

        this.packView = new PackView(packAnchor, {
            foilEffect: assets.foilEff,
            mascotEffect: assets.mascotEff,
            lipEffect: assets.lipEff,
            mascotTexture: assets.mascotTex,
            brand: cfg.pack.brand,
            themes: cfg.pack.themes,
            godPackTheme: cfg.pack.godPackTheme,
            printStyle: {
                mode: cfg.pack.mode,
                logoTexture: cfg.pack.logoResourcePath ? assets.customTextures.get(cfg.pack.logoResourcePath) ?? null : null,
                frontArtworkTexture: cfg.pack.frontArtworkPath
                    ? assets.customTextures.get(cfg.pack.frontArtworkPath) ?? null
                    : null,
                backArtworkTexture: cfg.pack.backArtworkPath
                    ? assets.customTextures.get(cfg.pack.backArtworkPath) ?? null
                    : null,
                topSealArtworkTexture: cfg.pack.topSealArtworkPath
                    ? assets.customTextures.get(cfg.pack.topSealArtworkPath) ?? null
                    : null,
                bottomSealArtworkTexture: cfg.pack.bottomSealArtworkPath
                    ? assets.customTextures.get(cfg.pack.bottomSealArtworkPath) ?? null
                    : null,
                artworkFit: cfg.pack.artworkFit,
            },
            foilIntensity: cfg.pack.foilIntensity,
            mascot: {
                mode: cfg.pack.mascot.mode,
                rigged: cfg.pack.mascot.rigged,
                rig: cfg.pack.mascot.rig,
                scale: cfg.pack.mascot.scale,
                offsetX: cfg.pack.mascot.offsetX,
                offsetY: cfg.pack.mascot.offsetY,
                ouchTexture: cfg.pack.mascot.ouchImagePath
                    ? assets.customTextures.get(cfg.pack.mascot.ouchImagePath) ?? null
                    : null,
            },
            renderLayer: this.renderConfig.stage3DLayer,
        });

        this.ribbonView = new RibbonJetView(ribbonParent, assets.ribbonEff, this.renderConfig.stage3DLayer);
        this.ribbonView.setEnabled(this.ribbonEnabled);

        this.particleView = new OpeningParticleView(particleHost, assets.particleEff, {
            layer: this.renderConfig.particleLayer,
            cameraPriority: this.renderConfig.cameraPriorityBase + 500,
        });
        this.particleView.setEnabled(this.particlesEnabled);

        this.stageFeedbackView = new StageFeedbackView(
            stageNode,
            this.particleView.rootNode,
            assets.stageFeedbackEff,
            {
                stageLayer: this.renderConfig.stage3DLayer,
                particleLayer: this.renderConfig.particleLayer,
            },
        );
        this.stageFeedbackView.setFlashColors(
            cfg.effects.stageFlash.ultraColor,
            cfg.effects.stageFlash.secretColor,
        );
        this.stageFeedbackView.setEnabled(this.feedbackEnabled);

        const fallbackTex = CardPrintBuilder.getSharedMissingPlaceholderTexture();
        this.spreadView = new CardSpreadView(cardsAnchor, createPlaceholderDeck(), {
            baseEffect: assets.cardBaseEff,
            holoEffect: assets.cardHoloEff,
            charEffect: assets.cardCharEff,
            backEffect: assets.cardBackEff,
            auraEffect: assets.cardAuraEff,
            fallbackCharTexture: fallbackTex,
            frameStyle: {
                colorOverride: cfg.card.frame.colorOverride,
                plaqueColorOverride: cfg.card.frame.plaqueColorOverride,
                edgeColorOverride: cfg.card.frame.edgeColorOverride,
                overlayTexture: cfg.card.frame.overlayPath
                    ? assets.customTextures.get(cfg.card.frame.overlayPath) ?? null
                    : null,
                applyOverlayToFullArt: cfg.card.frame.applyOverlayToFullArt,
            },
            backStyle: {
                mode: cfg.card.back.mode,
                artworkTexture: cfg.card.back.artworkPath
                    ? assets.customTextures.get(cfg.card.back.artworkPath) ?? null
                    : null,
                crestTexture: cfg.card.back.crestPath
                    ? assets.customTextures.get(cfg.card.back.crestPath) ?? null
                    : null,
                showCrest: cfg.card.back.showCrest,
                showRarityRim: cfg.card.back.showRarityRim,
            },
            holoCustomization: cfg.holo,
            cardAuraStyle: {
                enabled: cfg.effects.cardAura.enabled,
                intensity: cfg.effects.cardAura.intensity,
            },
            renderLayer: this.renderConfig.stage3DLayer,
            deferInitialLoad: true,
        });

        // 3. Owned UI Canvas + UI Camera (`priority = base + 1000`, `uiLayer`)
        const vis = view.getVisibleSize();
        const uiW = vis.width || 1280;
        const uiH = vis.height || 720;

        const uiCanvasNode = new Node('OpeningUiCanvas');
        uiCanvasNode.parent = root;
        uiCanvasNode.layer = this.renderConfig.uiLayer;
        uiCanvasNode.setWorldPosition(uiW * 0.5, uiH * 0.5, 0);
        const uiTransform = uiCanvasNode.addComponent(UITransform);
        uiTransform.setContentSize(uiW, uiH);
        this.uiCanvasNode = uiCanvasNode;
        this.uiCanvasTransform = uiTransform;

        const uiCamNode = new Node('OpeningUiCamera');
        uiCamNode.parent = uiCanvasNode;
        uiCamNode.layer = this.renderConfig.uiLayer;
        uiCamNode.setPosition(0, 0, 1000);
        const uiCam = uiCamNode.addComponent(Camera);
        uiCam.projection = Camera.ProjectionType.ORTHO;
        uiCam.orthoHeight = uiH * 0.5;
        uiCam.near = 1;
        uiCam.far = 2000;
        uiCam.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
        uiCam.priority = this.renderConfig.cameraPriorityBase + 1000;
        uiCam.visibility = this.renderConfig.uiLayer;
        this.uiCamera = uiCam;

        const canvasComp = uiCanvasNode.addComponent(Canvas);
        canvasComp.cameraComponent = uiCam;
        canvasComp.alignCanvasWithScreen = true;
        // Re-assert priority after Canvas attaches cameraComponent
        uiCam.priority = this.renderConfig.cameraPriorityBase + 1000;
        this.uiCanvasComp = canvasComp;

        // Full-screen Cocos UI event blocker so host UI Buttons underneath never receive clicks
        const blocker = new Node('ModalInputBlocker');
        blocker.parent = uiCanvasNode;
        blocker.layer = this.renderConfig.uiLayer;
        blocker.addComponent(UITransform).setContentSize(uiW, uiH);
        const blockerW = blocker.addComponent(Widget);
        blockerW.isAlignTop = blockerW.isAlignBottom = blockerW.isAlignLeft = blockerW.isAlignRight = true;
        blockerW.top = blockerW.bottom = blockerW.left = blockerW.right = 0;
        blocker.addComponent(BlockInputEvents);

        // Pull Banner stays visible even if default HUD is hidden
        this.pullBannerView = new PullBannerView(uiCanvasNode, this.renderConfig.uiLayer);
        this.pullBannerView.setStyle({
            backgroundColor: cfg.hud.banner.backgroundColor,
            textColor: cfg.hud.banner.textColor,
            kickerColor: cfg.hud.banner.kickerColor,
        });

        // Debug Graphics overlays (used only by Demo when explicitly enabled)
        const ribbonDbgNode = new Node('RibbonDebugOverlay');
        ribbonDbgNode.layer = this.renderConfig.uiLayer;
        ribbonDbgNode.parent = uiCanvasNode;
        ribbonDbgNode.addComponent(UITransform).setContentSize(uiW, uiH);
        this.ribbonDebugGfx = ribbonDbgNode.addComponent(Graphics);
        ribbonDbgNode.active = false;

        const particleDbgNode = new Node('ParticleDebugOverlay');
        particleDbgNode.layer = this.renderConfig.uiLayer;
        particleDbgNode.parent = uiCanvasNode;
        particleDbgNode.addComponent(UITransform).setContentSize(uiW, uiH);
        this.particleDebugGfx = particleDbgNode.addComponent(Graphics);
        particleDbgNode.active = false;

        // Default production HUD
        this.buildDefaultHud(uiCanvasNode);

        // External UI overlay slot (used by PackOpening.scene Demo adapter)
        const extSlot = new Node('ExternalUiOverlaySlot');
        extSlot.parent = uiCanvasNode;
        extSlot.layer = this.renderConfig.uiLayer;
        extSlot.addComponent(UITransform).setContentSize(uiW, uiH);
        const extW = extSlot.addComponent(Widget);
        extW.isAlignTop = extW.isAlignBottom = extW.isAlignLeft = extW.isAlignRight = true;
        extW.top = extW.bottom = extW.left = extW.right = 0;
        this.externalUiOverlaySlot = extSlot;
    }

    private activateSessionOnViews(
        deck: PackOpeningData,
        themeIndex: number,
        generation: number,
        charTextures: ReadonlyMap<string, Texture2D>,
        fullArtTextures: ReadonlyMap<string, Texture2D>,
    ): void {
        if (!this.packView || !this.spreadView) {
            throw new OpeningErrorException({
                code: 'INTERNAL_ERROR',
                phase: 'play',
                message: 'Component views are not initialized',
            });
        }

        this.currentSessionPaused = false;
        this.session.paused = false;
        this.tearSequence.setPaused(false);
        this.spread.setPaused(false);
        this.pendingJustBurst = false;
        this.pendingOpenBurst = false;
        this.activePackPointerId = null;
        this.uiFocused = false;
        this.pointer.inside = false;

        this.stageImpact.reset();
        this.pullBanner.hide();
        this.packFeedback.resetForNewPack(true);
        this.tearInteraction.reset();
        this.spreadInteraction.reset(this.spread);

        this.tearContour = generateTearLine();
        this.tearSequence.reset();
        this.packView.resetStripAttachment();
        this.packView.invalidateTearCache();
        this.packView.regenerateCreases();
        this.packView.resetMascotFeedback();
        this.packView.setPackVisible(true);
        this.packView.setBrandConfig(this.presentation.pack.brand);
        this.applyPackTheme(deck.isGodPack, themeIndex);

        this.setOverlayVisible(true);
        this.audioRouter.bindGeneration(generation);

        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        this.spreadView.applyDeckPrepared(deck, charTextures, fullArtTextures);
        this.spread.resetForNewPack(deck, this.tmpViewport, { generation });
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
            generation,
            deck.isGodPack,
            this.getEffectiveCoarsePointer(),
            this.reducedMotion,
            true,
        );

        this.packMotion.triggerIntro(this.reducedMotion);
        this.audioRouter.onPackArrive(generation);

        if (deck.playAwakening && this.presentation.interaction.allowAwakeningEffect && this.feedbackEnabled) {
            this.triggerSealedAwakeningVisuals(m);
        }

        this.tearDirty = true;
        this.syncTearImmediate();
        this.rescaleUiForViewport();
        this.refreshUi();
    }

    private triggerSealedAwakeningVisuals(m: {
        rectWidth: number;
        rectHeight: number;
        pxToWorld: number;
        packWidthCss: number;
    }): void {
        this.packMotion.triggerLuckAwakening(m.pxToWorld, this.reducedMotion);
        if (!this.reducedMotion) {
            const [sx, sy] = this.projectPackLocalToCanvasCss(50, 50, 18, m);
            this.particles.emitLuckAwakenBurst(
                this.session.getActiveGeneration(),
                sx,
                sy,
                m.packWidthCss,
                this.getEffectiveCoarsePointer(),
                this.reducedMotion,
            );
        }
    }

    private wireCoreControllerCallbacks(): void {
        this.tearSequence.setOnTearComplete(() => {
            this.pendingOpenBurst = true;
        });

        this.spread.setEvents({
            onPackOpened: (snap) => {
                this.session.handlePackOpened(snap.openingGeneration, snap.deck.isGodPack);
                this.audioRouter.onPackOpened(snap.openingGeneration, snap.deck.isGodPack);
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
                if (snap.deck.isGodPack && this.presentation.effects.rarityBanner.enabled) {
                    const allHigh =
                        this.brandCopyMode === 'demo' || areAllEntriesHighRarity(snap.deck.entries);
                    this.pullBanner.showGodPackBanner(allHigh);
                }
                if (this.presentation.effects.stageShake.enabled || this.presentation.effects.stageFlash.enabled) {
                    this.stageImpact.trigger(snap.deck.isGodPack ? 'secret' : 'ultra', this.reducedMotion);
                }
            },
            onCardEjected: (ctx) => {
                this.session.handleCardEjected(ctx);
            },
            onOrbitStarted: (gen) => {
                this.session.handleOrbitStarted(gen);
                this.audioRouter.onOrbitStarted(gen, ORBIT_DURATION_SEC);
            },
            onCardLanded: (ctx) => {
                this.session.handleCardLanded(ctx);
                this.audioRouter.onCardLanded(ctx.slot, ctx.openingGeneration);
            },
            onSpreadReady: (gen) => {
                this.session.handleSpreadReady(gen);
                this.refreshUi();
            },
            onCardHoverChanged: (ctx, hovered, revealed) => {
                this.audioRouter.onCardHoverChanged(
                    ctx.slot,
                    ctx.cardDefinition.rarity,
                    hovered,
                    revealed,
                    ctx.openingGeneration,
                );
            },
            onCardRevealed: (ctx) => {
                this.audioRouter.onCardRevealed(ctx.cardDefinition.rarity, ctx.slot, ctx.openingGeneration);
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
                if (ctx.cardDefinition.rarity === 'ultra' || ctx.cardDefinition.rarity === 'secret') {
                    if (this.presentation.effects.stageShake.enabled || this.presentation.effects.stageFlash.enabled) {
                        this.stageImpact.trigger(ctx.cardDefinition.rarity, this.reducedMotion);
                    }
                    if (this.presentation.effects.rarityBanner.enabled) {
                        this.pullBanner.showCardPullBanner(ctx.cardDefinition, ctx.foilVariant);
                    }
                }
                this.session.handleCardRevealed(ctx);
                this.refreshUi();
            },
            onRevealAnimationSettled: (ctx) => {
                this.session.handleCardRevealSettled(ctx);
                this.refreshUi();
            },
            onAllCardsRevealed: () => {
                this.refreshUi();
            },
            onPackReset: () => {
                this.refreshUi();
            },
        });
    }

    private syncReducedMotionToSubsystems(): void {
        this.spread.setReducedMotion(this.reducedMotion);
        this.stageImpact.setReducedMotion(this.reducedMotion);
        this.pullBanner.setReducedMotion(this.reducedMotion);
        this.particles.setReducedMotion(this.reducedMotion);
        this.audioRouter.setReducedMotion(this.reducedMotion);
    }

    private resolveThemeIndex(themeId: string | undefined): number {
        const res = resolvePackTheme(
            themeId,
            this.presentation.pack.themes,
            this.presentation.pack.defaultThemeId,
        );
        return res.ok ? res.themeIndex : Math.min(2, Math.max(0, this.presentation.pack.themes.length - 1));
    }

    private applyPackTheme(isGodPack: boolean, themeIndex: number): void {
        if (!this.packView) return;
        this.packView.setGodPack(isGodPack);
        this.packView.setTheme(themeIndex);
    }

    /* ======================== Stage Backdrop & Shadow ======================== */

    private buildStageBackdrop(stageNode: Node, stageBgTex: Texture2D | null = null): void {
        const layer = this.renderConfig.stage3DLayer;
        this.backdropTex = this.createBackdropTexture(stageBgTex);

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
        bgNode.layer = layer;
        bgNode.parent = stageNode;
        bgNode.setPosition(0, 0, -5);
        const bgMr = bgNode.addComponent(MeshRenderer);
        bgMr.mesh = this.backdropMesh;
        bgMr.setSharedMaterial(this.backdropMat, 0);
        bgMr.shadowCastingMode = 0;
        bgMr.receiveShadow = 0;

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
        this.shadowNode.layer = layer;
        this.shadowNode.parent = stageNode;
        this.shadowNode.setPosition(0, -1.14, -0.02);
        const shMr = this.shadowNode.addComponent(MeshRenderer);
        shMr.mesh = this.shadowMesh;
        shMr.setSharedMaterial(this.shadowMat, 0);
        shMr.shadowCastingMode = 0;
        shMr.receiveShadow = 0;
    }

    private createBackdropTexture(stageBgTex: Texture2D | null): Texture2D {
        const stageCfg = this.presentation.hud.stage;
        if (stageBgTex && stageBgTex.isValid) {
            try {
                const src = extractCanvasDrawable(stageBgTex, 'hud.stage.backgroundImagePath');
                const w = 512;
                const h = 512;
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d')!;
                const sw =
                    (src as HTMLImageElement).naturalWidth ||
                    (src as HTMLCanvasElement).width ||
                    stageBgTex.width ||
                    w;
                const sh =
                    (src as HTMLImageElement).naturalHeight ||
                    (src as HTMLCanvasElement).height ||
                    stageBgTex.height ||
                    h;
                if (stageCfg.backgroundFit === 'stretch' || sw <= 0 || sh <= 0) {
                    ctx.drawImage(src, 0, 0, w, h);
                } else {
                    const scale = Math.max(w / sw, h / sh);
                    const dw = sw * scale;
                    const dh = sh * scale;
                    ctx.drawImage(src, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
                }
                const tex = new Texture2D();
                tex.image = new ImageAsset(canvas);
                tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
                tex.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
                this.ownsBackdropTex = true;
                return tex;
            } catch {
                // Fall back to direct host texture reference without taking ownership
                this.ownsBackdropTex = false;
                return stageBgTex;
            }
        }

        this.ownsBackdropTex = true;
        const w = 512;
        const h = 512;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d')!;
        const isDefaultColors =
            stageCfg.backgroundTopColor === '#11162b' &&
            stageCfg.backgroundBottomColor === '#050710';

        if (isDefaultColors) {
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
        } else {
            const grad = ctx.createLinearGradient(0, 0, 0, h);
            grad.addColorStop(0, stageCfg.backgroundTopColor);
            grad.addColorStop(1, stageCfg.backgroundBottomColor);
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, w, h);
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

    /* ======================== Default Production HUD ======================== */

    private buildDefaultHud(uiCanvasNode: Node): void {
        const uiLayer = this.renderConfig.uiLayer;
        const copy = this.presentation.hud.copy;
        const hud = new Node('DefaultHudRoot');
        hud.layer = uiLayer;
        hud.parent = uiCanvasNode;
        hud.addComponent(UITransform).setContentSize(1280, 720);
        const hudW = hud.addComponent(Widget);
        hudW.isAlignTop = hudW.isAlignBottom = hudW.isAlignLeft = hudW.isAlignRight = true;
        hudW.top = hudW.bottom = hudW.left = hudW.right = 0;
        this.defaultHudRoot = hud;

        // Top-left Formal Header
        const topPanel = new Node('TopStatus');
        topPanel.layer = uiLayer;
        topPanel.parent = hud;
        topPanel.addComponent(UITransform).setContentSize(460, 52);
        const topW = topPanel.addComponent(Widget);
        topW.isAlignTop = true;
        topW.isAlignLeft = true;
        topW.top = 14;
        topW.left = 18;
        this.titleLabel = this.makeText(topPanel, 'Title', copy.title, 0, 10, 19, 'left', uiLayer, this.hudColorTextPrimary);
        this.stageSubLabel = this.makeText(
            topPanel,
            'Subtitle',
            copy.subtitle,
            0,
            -14,
            13,
            'left',
            uiLayer,
            this.hudColorTextSecondary,
        );

        // Top-right Mute & Close buttons (NO Debug / NO Luck / NO Test Decks in production HUD!)
        const topActions = new Node('TopActions');
        topActions.layer = uiLayer;
        topActions.parent = hud;
        topActions.addComponent(UITransform).setContentSize(180, 40);
        const actW = topActions.addComponent(Widget);
        actW.isAlignTop = true;
        actW.isAlignRight = true;
        actW.top = 14;
        actW.right = 18;
        const muteBtn = this.makeButton(topActions, 'MuteToggleBtn', -46, 0, 84, 32, copy.unmuteLabel, uiLayer, () => {
            this.audioRouter.toggleMute();
            this.audioRouter.onUiClick();
            this.refreshUi();
        });
        this.muteToggleBtnNode = muteBtn.node;
        this.muteToggleBg = muteBtn.bg;
        this.muteToggleLabel = muteBtn.label;
        const closeBtn = this.makeButton(topActions, 'CloseBtn', 46, 0, 76, 32, copy.closeLabel, uiLayer, () => {
            this.audioRouter.onUiClick();
            this.close();
        });
        this.closeBtnNode = closeBtn.node;

        // Bottom Formal Action Dock
        const bottomHud = new Node('BottomFormalHud');
        this.bottomHudNode = bottomHud;
        bottomHud.layer = uiLayer;
        bottomHud.parent = hud;
        bottomHud.addComponent(UITransform).setContentSize(460, 86);
        const bottomW = bottomHud.addComponent(Widget);
        this.bottomHudWidget = bottomW;
        bottomW.isAlignBottom = true;
        bottomW.isAlignHorizontalCenter = true;
        bottomW.bottom = 12;

        this.hintLabel = this.makeText(
            bottomHud,
            'HintLabel',
            copy.tearHintIdle,
            0,
            28,
            14,
            'center',
            uiLayer,
            this.hudColorTextPrimary,
        );

        const actionDock = new Node('BottomActionDock');
        this.bottomActionsNode = actionDock;
        actionDock.layer = uiLayer;
        actionDock.parent = bottomHud;
        actionDock.addComponent(UITransform).setContentSize(420, 42);
        actionDock.setPosition(0, -12, 0);

        const shakePeekBtn = this.makeButton(actionDock, 'ShakePeekBtn', 0, 0, 132, 36, copy.shakeLabel, uiLayer, () => {
            this.triggerShakePackPeek('button');
        });
        this.shakePeekBtnNode = shakePeekBtn.node;

        const flipAllBtn = this.makeButton(
            actionDock,
            'FlipAllBtn',
            -78,
            0,
            140,
            36,
            `${copy.revealAllLabel} (5)`,
            uiLayer,
            () => {
                this.audioRouter.onUiClick();
                this.revealAll();
            },
        );
        this.flipAllBtnNode = flipAllBtn.node;
        this.flipAllBtnLabel = flipAllBtn.label;
        this.paintButtonBg(flipAllBtn.bg, 140, 36, true);

        const nextPackBtn = this.makeButton(actionDock, 'RequestNextBtn', 78, 0, 128, 36, copy.nextPackLabel, uiLayer, () => {
            this.audioRouter.onUiClick();
            this.session.emitRequestNext();
        });
        this.nextPackBtnNode = nextPackBtn.node;

        hud.active = this.showDefaultHud;
    }

    private makeText(
        parent: Node,
        name: string,
        text: string,
        x: number,
        y: number,
        fontSize: number,
        align: 'left' | 'center',
        uiLayer: number,
        color?: Color,
    ): Label {
        const scaledSize = Math.max(10, Math.round(fontSize * this.hudFontScale));
        const node = new Node(name);
        node.layer = uiLayer;
        node.parent = parent;
        node.setPosition(x, y, 0);
        node.addComponent(UITransform).setContentSize(align === 'left' ? 460 : 520, scaledSize + 10);
        const label = node.addComponent(Label);
        label.string = text;
        label.fontSize = scaledSize;
        label.lineHeight = scaledSize + 4;
        label.horizontalAlign = align === 'left' ? Label.HorizontalAlign.LEFT : Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.color = (color ?? this.hudColorTextPrimary).clone();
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
        uiLayer: number,
        onClick: () => void,
    ): { node: Node; bg: Graphics; label: Label } {
        const node = new Node(name);
        node.layer = uiLayer;
        node.parent = parent;
        node.setPosition(x, y, 0);
        const ui = node.addComponent(UITransform);
        ui.setContentSize(w, h);
        this.defaultUiTargets.push({ node, ui });

        const bg = node.addComponent(Graphics);
        this.paintButtonBg(bg, w, h, false);

        const button = node.addComponent(Button);
        button.transition = Button.Transition.SCALE;
        button.zoomScale = 0.96;
        node.on(Button.EventType.CLICK, onClick);

        const scaledBtnSize = Math.max(10, Math.round(13 * this.hudFontScale));
        const lblNode = new Node('Label');
        lblNode.layer = uiLayer;
        lblNode.parent = node;
        lblNode.addComponent(UITransform).setContentSize(w - 8, h);
        const label = lblNode.addComponent(Label);
        label.string = text;
        label.fontSize = scaledBtnSize;
        label.lineHeight = scaledBtnSize + 3;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.color = this.hudColorBtnText.clone();

        return { node, bg, label };
    }

    private paintButtonBg(g: Graphics, w: number, h: number, active: boolean): void {
        g.clear();
        g.fillColor = active ? new Color(36, 132, 78, 235) : this.hudColorBtnFill;
        g.strokeColor = active ? new Color(116, 236, 168, 255) : this.hudColorBtnBorder;
        g.lineWidth = 1.5;
        g.roundRect(-w * 0.5, -h * 0.5, w, h, this.hudBtnRadius);
        g.fill();
        g.stroke();
    }

    private rescaleUiForViewport(): void {
        const rect = game.canvas?.getBoundingClientRect();
        const vw = rect?.width ?? 1280;
        const vh = rect?.height ?? 720;
        const uiH = view.getVisibleSize().height || this.uiCanvasTransform?.height || 720;
        const cssToUi = uiH / Math.max(1, vh);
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
        if (!this.defaultHudRoot || !this.defaultHudRoot.isValid) return;
        this.defaultHudRoot.active = this.showDefaultHud;
        if (!this.showDefaultHud) return;

        const cfg = this.presentation;
        const buttons = cfg.hud.buttons;
        const copy = cfg.hud.copy;
        const stage = this.spread.stageState;
        const unrevealed = this.spread.getUnrevealedCount();
        const isSealed = stage === 'enter' || stage === 'idle';
        const isSpread = stage === 'spread';
        const isGod = this.packView?.getGodPack() ?? false;
        const themes = cfg.pack.themes;
        const themeIdx = this.packView?.getThemeIndex() ?? 2;
        const theme = themes[themeIdx] ?? themes[0] ?? PACK_THEMES[2];

        if (this.titleLabel) {
            this.titleLabel.string = copy.title;
        }
        if (this.stageSubLabel) {
            const packLabel = this.session.getActivePackId() ?? 'READY';
            const themePart = buttons.themeBadge
                ? ` · ${isGod ? cfg.pack.godPackTheme.name : theme.code}`
                : '';
            this.stageSubLabel.string = `${packLabel}${themePart} · ${stage.toUpperCase()} (${this.measuredFps} FPS)`;
        }

        if (this.hintLabel) {
            this.hintLabel.node.active = buttons.hint;
            if (buttons.hint) {
                if (isSealed) {
                    const peekHint = this.packFeedback.getLastHintText();
                    if (this.tearSequence.p.to > 0) {
                        this.hintLabel.string = copy.tearHintDragging;
                    } else if (peekHint) {
                        this.hintLabel.string = peekHint;
                    } else if (cfg.interaction.tearMode === 'tap-to-open') {
                        this.hintLabel.string = copy.tearHintTap;
                    } else {
                        this.hintLabel.string = copy.tearHintIdle;
                    }
                } else if (stage === 'open') {
                    this.hintLabel.string = '';
                } else {
                    this.hintLabel.string = this.spread.zoomedInstanceId
                        ? '点击或按 Esc 退出检视'
                        : unrevealed > 0
                          ? copy.spreadHint
                          : '点击任意卡牌放大检视 · 可退出或继续请求下一包';
                }
            }
        }

        if (this.shakePeekBtnNode) {
            this.shakePeekBtnNode.active =
                buttons.shake && cfg.interaction.allowShake && isSealed && this.tearSequence.p.to <= 0.05;
            this.shakePeekBtnNode.setPosition(0, 0, 0);
        }
        if (this.flipAllBtnNode && this.flipAllBtnLabel) {
            this.flipAllBtnNode.active =
                buttons.revealAll && cfg.interaction.allowRevealAll && isSpread && unrevealed > 0;
            this.flipAllBtnLabel.string = `${copy.revealAllLabel} (${unrevealed})`;
            this.flipAllBtnNode.setPosition(-74, 0, 0);
        }
        if (this.nextPackBtnNode) {
            this.nextPackBtnNode.active = buttons.nextPack && isSpread;
            const hasFlipAll =
                buttons.revealAll && cfg.interaction.allowRevealAll && unrevealed > 0;
            this.nextPackBtnNode.setPosition(hasFlipAll ? 78 : 0, 0, 0);
        }
        if (this.closeBtnNode) {
            this.closeBtnNode.active = buttons.close && this.session.isBusy();
        }
        if (this.muteToggleBtnNode) {
            this.muteToggleBtnNode.active = buttons.mute;
        }

        const audioMuted = this.audio.isMuted();
        if (this.muteToggleLabel) {
            this.muteToggleLabel.string = audioMuted ? copy.muteLabel : copy.unmuteLabel;
        }
        if (this.muteToggleBg) {
            this.paintButtonBg(this.muteToggleBg, 84, 32, !audioMuted);
        }
    }

    /* ======================== Coordinates, Metrics & Hit Testing ======================== */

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

        const camZ = this.stageCamera?.node.position.z ?? 4.9;
        const fovRad = ((this.stageCamera?.fov ?? 45) * Math.PI) / 180;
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
        const zoomSafeMul = Math.min(
            1,
            (rectWidth * 0.88) / Math.max(1, rawProjW),
            (rectHeight * 0.74) / Math.max(1, rawProjH),
        );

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

        if (this.stageCamera) {
            const camW = this.stageCamera.camera?.width || rectWidth;
            const camH = this.stageCamera.camera?.height || rectHeight;
            this.tmpOriginWorld.set(0, 0, 0);
            this.stageCamera.worldToScreen(this.tmpOriginWorld, this.tmpOriginScreen);
            stageOriginX = rectLeft + (this.tmpOriginScreen.x / camW) * rectWidth;
            stageOriginY = rectTop + (1 - this.tmpOriginScreen.y / camH) * rectHeight;

            const zoomYWorld = rectHeight * 0.04 * pxToWorld;
            const zoomZWorld = camZ * (260 / 1400);
            this.tmpOriginWorld.set(0, zoomYWorld, zoomZWorld);
            this.stageCamera.worldToScreen(this.tmpOriginWorld, this.tmpOriginScreen);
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
        if (!this.stageCamera) {
            return [
                m.rectWidth * 0.5 + this.tmpOriginWorld.x / m.pxToWorld,
                m.rectHeight * 0.5 - this.tmpOriginWorld.y / m.pxToWorld,
            ];
        }
        const camW = this.stageCamera.camera?.width || m.rectWidth;
        const camH = this.stageCamera.camera?.height || m.rectHeight;
        this.stageCamera.worldToScreen(this.tmpOriginWorld, this.tmpOriginScreen);
        return [
            (this.tmpOriginScreen.x / camW) * m.rectWidth - this.lastAppliedShakeXCss,
            (1 - this.tmpOriginScreen.y / camH) * m.rectHeight - this.lastAppliedShakeYCss,
        ];
    }

    private projectCardRevealToCanvasCss(
        instanceId: string,
        m: { rectWidth: number; rectHeight: number; pxToWorld: number; packWidthCss: number },
    ): { sx: number; sy: number; baseRadius: number } {
        const item = this.spread.items.find((it) => it.instanceId === instanceId);
        const f = item?.lastFrame;
        const cssZ = f ? f.cssZ : 0;
        const persp = STAGE_PERSP_FOCAL / Math.max(200, STAGE_PERSP_FOCAL - (cssZ + 24));
        const baseRadius = m.packWidthCss * 0.34 * persp;

        if (!this.stageCamera) {
            const x = m.rectWidth * 0.5 + (f ? f.cssX : 0) * persp;
            const y = m.rectHeight * 0.4 + (m.rectHeight * 0.1 + (f ? f.cssY : 0)) * persp;
            return { sx: x, sy: y, baseRadius };
        }

        const wp = f ? f.worldPosition : [0, 0, 0];
        this.tmpOriginWorld.set(wp[0], wp[1], wp[2] + 24 * m.pxToWorld);
        const camW = this.stageCamera.camera?.width || m.rectWidth;
        const camH = this.stageCamera.camera?.height || m.rectHeight;
        this.stageCamera.worldToScreen(this.tmpOriginWorld, this.tmpOriginScreen);
        return {
            sx: (this.tmpOriginScreen.x / camW) * m.rectWidth - this.lastAppliedShakeXCss,
            sy: (1 - this.tmpOriginScreen.y / camH) * m.rectHeight - this.lastAppliedShakeYCss,
            baseRadius,
        };
    }

    private hitTestPackStrict3D(clientX: number, clientY: number): boolean {
        if (!this.packView || !this.stageCamera || !this.lastPackVisible || this.packMotion.getStageState() === 'open') {
            return false;
        }
        const rect = game.canvas?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return false;
        const u = (clientX - rect.left) / rect.width;
        const vTopDown = (clientY - rect.top) / rect.height;
        if (u < 0 || u > 1 || vTopDown < 0 || vTopDown > 1) return false;

        const camW = this.stageCamera.camera?.width || rect.width;
        const camH = this.stageCamera.camera?.height || rect.height;
        this.stageCamera.screenPointToRay(u * camW, (1 - vTopDown) * camH, this.tmpRay);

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
        if (!this.spreadView || !this.stageCamera) return null;
        const rect = game.canvas?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return null;
        const u = (clientX - rect.left) / rect.width;
        const vTopDown = (clientY - rect.top) / rect.height;
        if (u < 0 || u > 1 || vTopDown < 0 || vTopDown > 1) return null;

        const camW = this.stageCamera.camera?.width || rect.width;
        const camH = this.stageCamera.camera?.height || rect.height;
        this.stageCamera.screenPointToRay(u * camW, (1 - vTopDown) * camH, this.tmpRay);
        const hitItem = this.spreadView.hitTestStrict3D(this.tmpRay, this.spread.items);
        return hitItem?.instanceId ?? null;
    }

    private isClientPointOverUi(clientX: number, clientY: number): boolean {
        const rect = game.canvas?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return false;
        const uiW = this.uiCanvasTransform?.width || 1280;
        const uiH = this.uiCanvasTransform?.height || 720;
        const uiX = ((clientX - rect.left) / rect.width) * uiW;
        const uiY = (1 - (clientY - rect.top) / rect.height) * uiH;
        this.tmpVec2.set(uiX, uiY);

        if (this.showDefaultHud) {
            for (let i = 0; i < this.defaultUiTargets.length; i++) {
                const t = this.defaultUiTargets[i];
                if (!t.node.isValid || !t.node.activeInHierarchy) continue;
                if (t.ui.getBoundingBoxToWorld().contains(this.tmpVec2)) {
                    return true;
                }
            }
        }
        for (let i = 0; i < this.extraUiTargets.length; i++) {
            const t = this.extraUiTargets[i];
            if (!t.node.isValid || !t.node.activeInHierarchy) continue;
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

        const uiW = this.uiCanvasTransform?.width || 1280;
        const uiH = this.uiCanvasTransform?.height || 720;
        const camY = this.stageCamera?.node.position.y ?? -0.06;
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

    /* ======================== Modal Input Event Handlers ======================== */

    private hasActiveModalSession(): boolean {
        return (
            !this.isDestroyed &&
            Boolean(this.packView && this.spreadView && this.overlayRoot?.activeInHierarchy) &&
            (this.session.state === 'playing' || this.session.state === 'completed')
        );
    }

    private readonly onWindowResize = (): void => {
        if (!this.hasActiveModalSession()) return;
        this.syncOverlayWorldAlignment();
        const m = this.computeMetrics(this.tmpViewport, this.tmpProj);
        this.lastViewportW = m.rectWidth;
        this.lastViewportH = m.rectHeight;
        this.spread.updateViewportLayout(m.rectWidth, m.rectHeight, m.baseCardWidthCss);
        this.ribbonJet.fitBounds(m.rectWidth, m.rectHeight, m.packWidthCss, m.packHeightCss, this.reducedMotion);
        this.rescaleUiForViewport();
    };

    private readonly onCanvasPointerDown = (e: PointerEvent): void => {
        if (!this.hasActiveModalSession()) return;
        this.audioRouter.unlock();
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

        const gen = this.session.getActiveGeneration();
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
                this.audioRouter.onPackGrabbed(gen);
                this.tearSequence.cancelAutoDemo();
                if (this.activePackPointerId === null) {
                    this.activePackPointerId = e.pointerId;
                    this.inputAdapter.capturePointer(e.pointerId);
                }
            }
            return;
        }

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
            this.inputAdapter.capturePointer(e.pointerId);
        }
    };

    private readonly onWindowPointerMove = (e: PointerEvent): void => {
        if (!this.hasActiveModalSession()) return;
        const overUi = this.isClientPointOverUi(e.clientX, e.clientY);
        const stage = this.spread.stageState;
        const gen = this.session.getActiveGeneration();

        if (stage === 'enter' || stage === 'idle') {
            if (!overUi) {
                this.updatePackPointerFromClient(e.clientX, e.clientY);
            } else {
                this.pointer.inside = false;
            }
            if (this.tearInteraction.isDragging() || this.tearInteraction.hasTrackedPointer(e.pointerId)) {
                this.packFeedback.clearPointerTracking();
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
                    this.audioRouter.onTearWinceStart(gen);
                }
                if (updated) {
                    this.tearDirty = true;
                    this.refreshUi();
                }
            } else if (
                this.presentation.interaction.allowShake &&
                this.presentation.interaction.allowPointerShake
            ) {
                const blockedNonPrimary =
                    this.activePackPointerId !== null && this.activePackPointerId !== e.pointerId;
                const peekRes = this.packFeedback.samplePointerMove(
                    e.clientX,
                    stage,
                    this.tearSequence.p.to,
                    this.tearInteraction.isDragging(),
                    this.spread.getDeck(),
                    this.reducedMotion,
                    false,
                    overUi || blockedNonPrimary,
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
        if (!this.hasActiveModalSession()) return;
        const overUi = this.isClientPointOverUi(e.clientX, e.clientY);
        const stage = this.spread.stageState;
        const gen = this.session.getActiveGeneration();

        if (stage === 'enter' || stage === 'idle') {
            if (this.activePackPointerId === e.pointerId) {
                this.activePackPointerId = null;
            }
            const hitEnd = !overUi && this.hitTestPackStrict3D(e.clientX, e.clientY);
            const hadMovedDrag = this.tearInteraction.hasMovedDrag();
            const wasWincing = this.tearInteraction.getFeedback().wincing;
            const pToBefore = this.tearSequence.p.to;
            const ended = this.tearInteraction.endDrag(e.pointerId, 'up', this.packMotion, hitEnd);
            this.inputAdapter.releaseCapturedPointer(e.pointerId);

            if (!wasWincing && this.tearInteraction.getFeedback().wincing) {
                this.audioRouter.onTearWinceStart(gen);
            }
            if (ended && hadMovedDrag && pToBefore <= 0.54) {
                this.audioRouter.onTearRelease(wasWincing, true, gen);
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
        this.inputAdapter.releaseCapturedPointer(e.pointerId);
        if (upRes.outcome === 'zoomed' || upRes.outcome === 'unzoomed' || upRes.outcome === 'zoom-outside-exit') {
            this.audioRouter.onUiClick();
        }
        this.refreshUi();
    };

    private readonly onWindowPointerCancel = (e: PointerEvent): void => {
        if (!this.hasActiveModalSession()) return;
        const gen = this.session.getActiveGeneration();
        if (this.activePackPointerId === e.pointerId) {
            this.activePackPointerId = null;
        }
        const hadMovedDrag = this.tearInteraction.hasMovedDrag();
        const wasWincing = this.tearInteraction.getFeedback().wincing;
        const pToBefore = this.tearSequence.p.to;
        const ended = this.tearInteraction.endDrag(e.pointerId, 'cancel', this.packMotion, false);
        this.inputAdapter.releaseCapturedPointer(e.pointerId);
        if (ended && hadMovedDrag && pToBefore <= 0.54) {
            this.audioRouter.onTearRelease(wasWincing, true, gen);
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
        if (!this.hasActiveModalSession()) return;
        const gen = this.session.getActiveGeneration();
        if (this.activePackPointerId === e.pointerId) {
            this.activePackPointerId = null;
        }
        const hadMovedDrag = this.tearInteraction.hasMovedDrag();
        const wasWincing = this.tearInteraction.getFeedback().wincing;
        const pToBefore = this.tearSequence.p.to;
        const ended = this.tearInteraction.endDrag(e.pointerId, 'lostcapture', this.packMotion, false);
        this.inputAdapter.releaseCapturedPointer(e.pointerId);
        if (ended && hadMovedDrag && pToBefore <= 0.54) {
            this.audioRouter.onTearRelease(wasWincing, true, gen);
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
        if (!this.hasActiveModalSession()) return;
        const gen = this.session.getActiveGeneration();
        this.activePackPointerId = null;
        this.inputAdapter.releaseAllOwnedPointers();
        const hadMovedDrag = this.tearInteraction.hasMovedDrag();
        const wasWincing = this.tearInteraction.getFeedback().wincing;
        const pToBefore = this.tearSequence.p.to;
        const ended = this.tearInteraction.endDrag(undefined, 'blur', this.packMotion, false);
        if (ended && hadMovedDrag && pToBefore <= 0.54) {
            this.audioRouter.onTearRelease(wasWincing, true, gen);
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
            this.packFeedback.clearPointerTracking();
            this.inputAdapter.releaseAllOwnedPointers();
        }
    };

    private readonly onDocumentLeave = (e: PointerEvent): void => {
        if (!this.hasActiveModalSession()) return;
        if (e.target === document.documentElement) {
            this.pointer.inside = false;
            this.packFeedback.clearPointerTracking();
            this.spreadInteraction.onPointerLeave(e.pointerId, this.spread);
        }
    };

    private readonly onWindowKeyDown = (e: KeyboardEvent): void => {
        if (!this.hasActiveModalSession()) return;
        this.audioRouter.unlock();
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

    /* ======================== Actions & Helpers ======================== */

    private triggerFinishOpening(): boolean {
        if (!this.packView || !this.spreadView) return false;
        if (this.spread.stageState === 'open' || this.spread.stageState === 'spread') return false;

        const gen = this.session.getActiveGeneration();
        this.activePackPointerId = null;
        this.inputAdapter.releaseAllOwnedPointers();
        const wasWincing = this.tearInteraction.getFeedback().wincing;
        this.tearInteraction.endDrag(undefined, 'reset', this.packMotion);
        this.packMotion.setStageOpen();
        const canvasH = game.canvas?.getBoundingClientRect().height || 720;
        const fired = this.tearSequence.triggerFinish(this.reducedMotion, canvasH);
        if (fired) {
            if (!wasWincing) {
                this.audioRouter.onTearWinceStart(gen);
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
        if (!this.presentation.interaction.allowShake || !this.packView) return false;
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
        const gen = this.session.getActiveGeneration();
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
                gen,
                res.topRarity,
                res.isGodPack,
                screenPts,
                this.reducedMotion,
            );
        }

        this.audioRouter.onShakePeek(res.maxRank, gen);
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

    private getEffectiveCoarsePointer(): boolean {
        if (this.ribbonPointerMode === 'coarse') return true;
        if (this.ribbonPointerMode === 'fine') return false;
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            ? window.matchMedia('(pointer: coarse)').matches
            : false;
    }

    private renderParticleDebugOverlay(m: { rectWidth: number; rectHeight: number }): void {
        const gfx = this.particleDebugGfx;
        if (!gfx || !this.particleOriginsVisible) return;
        gfx.clear();

        const uiW = this.uiCanvasTransform?.width || 1280;
        const uiH = this.uiCanvasTransform?.height || 720;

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

    private renderRibbonDebugOverlay(m: {
        rectWidth: number;
        rectHeight: number;
        pxToWorld: number;
        packWidthCss: number;
        packHeightCss: number;
    }): void {
        const gfx = this.ribbonDebugGfx;
        if (!gfx || !this.ribbonBoundsVisible || !this.stageCamera) return;
        gfx.clear();

        const uiW = this.uiCanvasTransform?.width || 1280;
        const uiH = this.uiCanvasTransform?.height || 720;
        const camW = this.stageCamera.camera?.width || m.rectWidth;
        const camH = this.stageCamera.camera?.height || m.rectHeight;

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
            this.stageCamera!.worldToScreen(this.tmpOriginWorld, this.tmpOriginScreen);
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

        const [ax, ay] = svgToUi(50, this.ribbonJet.jetStartY);
        gfx.strokeColor = new Color(255, 212, 84, 240);
        gfx.lineWidth = 2.0;
        gfx.moveTo(ax - 10, ay);
        gfx.lineTo(ax + 10, ay);
        gfx.moveTo(ax, ay - 10);
        gfx.lineTo(ax, ay + 10);
        gfx.stroke();
    }
}
