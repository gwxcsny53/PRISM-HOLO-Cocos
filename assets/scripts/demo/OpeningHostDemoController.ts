import {
    _decorator,
    Button,
    Camera,
    Color,
    Component,
    Graphics,
    ImageAsset,
    Label,
    Layers,
    Material,
    Mesh,
    MeshRenderer,
    Node,
    Prefab,
    Texture2D,
    UITransform,
    Vec3,
    Widget,
    instantiate,
    primitives,
    utils,
} from 'cc';
import { DEFAULT_CARD_CATALOG_PROVIDER } from '../core/opening/PackOpeningRequest';
import {
    type CardDefinitionProvider,
    type OpeningError,
    OpeningErrorException,
    type OpeningEvent,
    type OpeningSessionHandle,
    type PackOpeningRequest,
} from '../core/opening/PackOpeningTypes';
import type { CardDefinition } from '../core/card/CardData';
import {
    CompositeOpeningAssetProvider,
    type OpeningAssetCustomLoader,
} from '../cocos/opening/OpeningAssetProvider';
import type { OpeningPresentationConfig } from '../core/opening/OpeningPresentationConfig';
import {
    type OpeningHostInputAdapter,
    type OpeningTestFaultHooks,
    PrismPackOpeningComponent,
} from '../cocos/opening/PrismPackOpeningComponent';
import {
    DemoCustomAudioSink,
    MINIMAL_OPENING_PRESENTATION,
    VERDANT_RELIC_CATALOG,
    type VerdantPresentationVariant,
    type VerdantRelicAssetBundle,
    createVerdantAssetBundle,
    createVerdantPackRequest,
    createVerdantPresentationConfig,
} from './VerdantRelicTheme';

const { ccclass, property } = _decorator;

interface HostCameraSnapshot {
    name: string;
    enabled: boolean;
    priority: number;
    visibility: number;
    clearFlags: number;
    clearColor: [number, number, number, number];
    position: [number, number, number];
    fov: number;
}

interface HostSnapshot {
    hostCounter: number;
    hostKeyPressCount: number;
    hostTick: number;
    hostInputEnabled: boolean;
    spinnerEulerY: number;
    stageNodeActive: boolean;
    stageChildCount: number;
    sceneChildCount: number;
    mainCamera: HostCameraSnapshot | null;
    uiCamera: HostCameraSnapshot | null;
    localStorageLength: number;
    localStorageKeys: string[];
}

export interface HostDemoDebugBridge {
    getHostSnapshot: () => HostSnapshot;
    getOpeningSnapshot: () => ReturnType<PrismPackOpeningComponent['getDiagnosticSnapshot']> | null;
    getEventLog: () => OpeningEvent[];
    getLastError: () => OpeningError | null;
    playPreset: (
        preset:
            | 'mixed'
            | 'duplicates'
            | 'god-mixed'
            | 'custom-card'
            | 'custom-mochi-override'
            | 'no-hud'
            | 'reduced-motion',
    ) => Promise<{ ok: boolean; error?: OpeningError }>;
    playCustomRequest: (req: PackOpeningRequest, opts?: { showDefaultHud?: boolean }) => Promise<{ ok: boolean; error?: OpeningError }>;
    triggerInvalidRequest: () => Promise<{ ok: boolean; error?: OpeningError }>;
    triggerAssetFailureAndRetry: (failOnly: boolean) => Promise<{ failedError?: OpeningError; retryOk?: boolean }>;
    testTwoInstanceContention: () => Promise<{
        secondRejectedCode: string | null;
        secondAfterCloseOk: boolean;
    }>;
    testDisableEnableLifecycle: () => {
        cancelledOnDisable: boolean;
        stateAfterDisable: string;
        stateAfterEnable: string;
    };
    testReentrantCloseOnReveal: () => Promise<{ closedInsideCallback: boolean; finalState: string }>;
    reinstantiateOpening: () => Promise<boolean>;
    reinstantiateWithOptions: (opts?: {
        variant?: 'default' | VerdantPresentationVariant | 'external-audio' | 'host-input-preserved-pause' | 'god-verdant';
        presentation?: OpeningPresentationConfig;
        useExternalAudio?: boolean;
        useHostInput?: boolean;
        faultHooks?: OpeningTestFaultHooks | null;
    }) => Promise<{ ok: boolean; error?: OpeningError }>;
    playVerdantPreset: (
        variant?: VerdantPresentationVariant | 'god-verdant',
    ) => Promise<{ ok: boolean; error?: OpeningError }>;
    getExternalAudioTelemetry: () => (ReturnType<DemoCustomAudioSink['getTelemetry']> & {
        callsCount: number;
        recentMethods: string[];
    }) | null;
    getHostInputCounters: () => {
        suspendCount: number;
        resumeCount: number;
        tokens: string[];
        hostInputEnabled: boolean;
    };
    setOpeningTestFaultHooks: (hooks: OpeningTestFaultHooks | null) => void;
    testInvalidPresentation: (
        badConfig: unknown,
    ) => Promise<{ ok: boolean; error?: OpeningError; destroyedAfterFail: boolean }>;
    closeOpening: () => boolean;
    cancelOpening: (reason?: string) => boolean;
    revealAllOpening: () => boolean;
    shakeOpening: () => boolean;
    setOpeningPaused: (paused: boolean) => void;
    setOpeningMuted: (muted: boolean) => void;
    clearLog: () => void;
}

function createProgrammaticEmblemTexture(bgHex: string, accentHex: string, badge: string): Texture2D {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    ctx.fillStyle = bgHex;
    ctx.beginPath();
    ctx.arc(128, 128, 92, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 10;
    ctx.strokeStyle = accentHex;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge, 128, 130);

    const tex = new Texture2D();
    tex.image = new ImageAsset(canvas);
    tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
    return tex;
}

function buildCustomCardDef(
    id: string,
    name: string,
    resourcePath: string,
    frameTop: string,
    frameBottom: string,
    edgeColor: string,
): CardDefinition {
    return {
        id,
        name,
        tag: 'HOST',
        trait: '宿主自定义测试卡 · Host Custom',
        serial: '999/999',
        rarity: 'ultra',
        rarityMark: '★★★',
        rarityLabel: 'ULTRA RARE',
        frameBg: `linear-gradient(155deg, ${frameTop}, ${frameBottom})`,
        plaqueBg: `linear-gradient(180deg, ${frameTop}, ${frameBottom})`,
        edgeColor,
        textColor: '#fff6dc',
        windowBg: `linear-gradient(175deg, ${frameTop}, ${frameBottom})`,
        frameGradient: {
            angleDeg: 155,
            stops: [
                { offset: 0, color: frameTop },
                { offset: 1, color: frameBottom },
            ],
        },
        plaqueGradient: {
            angleDeg: 180,
            stops: [
                { offset: 0, color: frameTop },
                { offset: 1, color: frameBottom },
            ],
        },
        windowLinearGradient: {
            angleDeg: 175,
            stops: [
                { offset: 0, color: frameTop },
                { offset: 1, color: frameBottom },
            ],
        },
        windowRadialLayers: [
            {
                centerXRatio: 0.5,
                centerYRatio: 0.42,
                radiusXRatio: 0.72,
                radiusYRatio: 0.58,
                stops: [
                    { offset: 0, color: 'rgba(255, 240, 175, 0.5)' },
                    { offset: 1, color: 'rgba(255, 240, 175, 0)' },
                ],
            },
        ],
        character: {
            resourcePath,
            image: resourcePath,
            rigged: false,
        },
    };
}

/**
 * Host game integration demo for `OpeningHostDemo.scene`.
 * Demonstrates instantiating `PrismPackOpening.prefab`, preserving host cameras/nodes/animation,
 * gating host input during modal pack opening, passing deterministic 5-card payloads,
 * injecting custom cards/assets, handling errors/cancellations, and clean disposal.
 */
@ccclass('OpeningHostDemoController')
export class OpeningHostDemoController extends Component {
    @property(Prefab)
    public openingPrefab: Prefab | null = null;

    private hostMainCamera: Camera | null = null;
    private hostUiCamera: Camera | null = null;
    private hostStageNode: Node | null = null;
    private spinnerNode: Node | null = null;
    private spinnerMesh: Mesh | null = null;
    private spinnerMat: Material | null = null;

    private openingNode: Node | null = null;
    private opening: PrismPackOpeningComponent | null = null;
    private unsubscribeOpening: (() => void) | null = null;
    private activeSessionHandle: OpeningSessionHandle | null = null;

    private customEmblemTex: Texture2D | null = null;
    private customMochiOverrideTex: Texture2D | null = null;
    private verdantBundle: VerdantRelicAssetBundle | null = null;
    private failingPathForTest: string | null = null;
    private useMochiOverride = false;
    private customAssetProvider: CompositeOpeningAssetProvider | null = null;
    private externalAudioSink: DemoCustomAudioSink | null = null;
    private hostInputSuspendCount = 0;
    private hostInputResumeCount = 0;
    private readonly hostInputTokens: string[] = [];

    private hostCounter = 0;
    private hostKeyPressCount = 0;
    private hostTick = 0;
    private spinnerAngleDeg = 0;
    private hostInputEnabled = true;
    private requestSeq = 1;
    private lastError: OpeningError | null = null;
    private readonly eventLog: OpeningEvent[] = [];
    private isDestroyed = false;

    // Host HUD refs
    private statusLabel: Label | null = null;
    private counterLabel: Label | null = null;
    private logLabel: Label | null = null;
    private hostHudButtonsRoot: Node | null = null;
    private hostCustomExitRoot: Node | null = null;
    private debugBridge: HostDemoDebugBridge | null = null;

    start(): void {
        const scene = this.node.scene;
        this.hostMainCamera = scene?.getChildByName('MainCamera')?.getComponent(Camera) ?? null;
        this.hostUiCamera = this.node.getComponentInChildren(Camera) ?? null;
        this.hostStageNode = scene?.getChildByName('Stage') ?? null;

        this.buildHostSpinner();
        this.buildHostUi();
        this.prepareCustomProviders();

        window.addEventListener('keydown', this.onHostKeyDown);
        this.registerBridge();

        void this.instantiateAndInitOpening();
    }

    update(dt: number): void {
        if (this.isDestroyed) return;
        const safeDt = Math.max(0, Math.min(0.1, dt));
        this.hostTick += 1;
        this.spinnerAngleDeg = (this.spinnerAngleDeg + safeDt * 72) % 360;
        if (this.spinnerNode && this.spinnerNode.isValid) {
            this.spinnerNode.setRotationFromEuler(22, this.spinnerAngleDeg, 10);
            this.spinnerNode.setPosition(0, Math.sin(this.spinnerAngleDeg * (Math.PI / 180)) * 0.22, 0);
        }
        this.refreshHostUi();
    }

    onDestroy(): void {
        if (this.isDestroyed) return;
        this.isDestroyed = true;
        window.removeEventListener('keydown', this.onHostKeyDown);

        this.disposeCurrentOpening();
        this.externalAudioSink?.destroy();
        this.externalAudioSink = null;
        this.customAssetProvider?.release?.();
        this.customAssetProvider = null;
        this.verdantBundle?.dispose();
        this.verdantBundle = null;
        this.customEmblemTex?.destroy();
        this.customEmblemTex = null;
        this.customMochiOverrideTex?.destroy();
        this.customMochiOverrideTex = null;

        this.spinnerMesh?.destroy();
        this.spinnerMesh = null;
        this.spinnerMat?.destroy();
        this.spinnerMat = null;

        const g = globalThis as unknown as { __PRISM_HOST_DEMO__?: HostDemoDebugBridge };
        if (g.__PRISM_HOST_DEMO__ === this.debugBridge) {
            delete g.__PRISM_HOST_DEMO__;
        }
        this.debugBridge = null;
    }

    private readonly onHostKeyDown = (e: KeyboardEvent): void => {
        if (this.isDestroyed || !this.hostInputEnabled) return;
        if (e.code === 'KeyH' && !e.repeat) {
            this.hostKeyPressCount += 1;
            this.hostCounter += 1;
            this.refreshHostUi();
        }
    };

    private prepareCustomProviders(): void {
        this.customEmblemTex = createProgrammaticEmblemTexture('#1d6d4e', '#ffd466', '★');
        this.customMochiOverrideTex = createProgrammaticEmblemTexture('#62298a', '#82e8ff', 'M2');
        this.verdantBundle = createVerdantAssetBundle();

        const self = this;
        const customLoader: OpeningAssetCustomLoader = {
            async loadTexture(path: string): Promise<Texture2D | null> {
                if (self.failingPathForTest && path === self.failingPathForTest) {
                    throw new Error(`Simulated asset load failure for "${path}"`);
                }
                return null;
            },
        };

        this.customAssetProvider = new CompositeOpeningAssetProvider({
            textures: {
                'textures/custom/host-emblem/texture': this.customEmblemTex,
                'textures/custom/mochi-override/texture': this.customMochiOverrideTex,
                ...this.verdantBundle.textures,
            },
            customLoader,
        });
    }

    private readonly customCatalog: CardDefinitionProvider = {
        findCardById: (id: string): CardDefinition | undefined => {
            if (id === 'host-custom-001') {
                return buildCustomCardDef(
                    'host-custom-001',
                    'Solaris',
                    'textures/custom/host-emblem/texture',
                    '#174f3b',
                    '#0a241b',
                    '#3eb98a',
                );
            }
            if (this.useMochiOverride && id === 'mochi') {
                return buildCustomCardDef(
                    'mochi',
                    'Mochi · Host Edition',
                    'textures/custom/mochi-override/texture',
                    '#53237d',
                    '#220c38',
                    '#b085ff',
                );
            }
            return VERDANT_RELIC_CATALOG.findCardById(id) ?? DEFAULT_CARD_CATALOG_PROVIDER.findCardById(id);
        },
    };

    private async instantiateAndInitOpening(opts?: {
        presentation?: OpeningPresentationConfig;
        useExternalAudio?: boolean;
        useHostInput?: boolean;
        faultHooks?: OpeningTestFaultHooks | null;
    }): Promise<boolean> {
        this.disposeCurrentOpening();
        this.externalAudioSink?.destroy();
        this.externalAudioSink = null;
        if (!this.openingPrefab) {
            throw new Error('OpeningHostDemoController requires openingPrefab reference');
        }

        const node = instantiate(this.openingPrefab);
        node.name = 'PrismPackOpeningInstance';
        node.parent = this.node;
        const comp = node.getComponent(PrismPackOpeningComponent);
        if (!comp) {
            node.destroy();
            throw new Error('PrismPackOpening.prefab missing PrismPackOpeningComponent');
        }

        if (opts?.faultHooks) {
            comp.setTestFaultInjector(opts.faultHooks);
        }

        this.openingNode = node;
        this.opening = comp;

        this.unsubscribeOpening = comp.subscribe((ev) => {
            this.eventLog.push(ev);
            if (this.eventLog.length > 48) this.eventLog.shift();

            if (ev.type === 'started') {
                this.hostInputEnabled = false;
            } else if (ev.type === 'closed' || ev.type === 'cancelled') {
                this.hostInputEnabled = true;
                this.clearHostMountedOverlayHud();
            } else if (ev.type === 'error') {
                this.lastError = ev.error;
                if (comp.getState() === 'ready' || comp.getState() === 'error') {
                    this.hostInputEnabled = true;
                    this.clearHostMountedOverlayHud();
                }
            } else if (ev.type === 'requestNext') {
                // Host decides deterministically what to play next (never auto-generated by component)
                void this.playPreset('duplicates');
            }
            this.refreshHostUi();
        });

        let audioSink: DemoCustomAudioSink | undefined;
        if (opts?.useExternalAudio) {
            audioSink = new DemoCustomAudioSink(false);
            this.externalAudioSink = audioSink;
        }

        let hostInput: OpeningHostInputAdapter | undefined;
        if (opts?.useHostInput) {
            const self = this;
            hostInput = {
                suspend(token: string): void {
                    self.hostInputSuspendCount += 1;
                    self.hostInputTokens.push(`suspend:${token}`);
                    self.hostInputEnabled = false;
                },
                resume(token: string): void {
                    self.hostInputResumeCount += 1;
                    self.hostInputTokens.push(`resume:${token}`);
                    self.hostInputEnabled = true;
                },
            };
        }

        await comp.initialize({
            catalog: this.customCatalog,
            assets: this.customAssetProvider ?? undefined,
            audioEnabled: opts?.presentation?.audio?.enabled ?? true,
            showDefaultHud: true,
            brandCopyMode: 'host',
            presentation: opts?.presentation,
            audioSink,
            hostInput,
        });
        this.refreshHostUi();
        return true;
    }

    private disposeCurrentOpening(): void {
        this.clearHostMountedOverlayHud();
        this.unsubscribeOpening?.();
        this.unsubscribeOpening = null;
        this.activeSessionHandle = null;
        if (this.opening) {
            this.opening.dispose();
            this.opening = null;
        }
        if (this.openingNode && this.openingNode.isValid) {
            this.openingNode.destroy();
        }
        this.openingNode = null;
        this.hostInputEnabled = true;
    }

    private clearHostMountedOverlayHud(): void {
        if (this.hostCustomExitRoot && this.hostCustomExitRoot.isValid) {
            this.hostCustomExitRoot.destroy();
        }
        this.hostCustomExitRoot = null;
        this.opening?.clearHostHudTargets();
    }

    private mountHostExternalControlsForNoHud(): void {
        if (!this.opening) return;
        this.clearHostMountedOverlayHud();
        const container = this.opening.getHostHudContainer();
        if (!container) return;
        const uiLayer = this.opening.getUiLayer();

        const bar = new Node('HostExternalControlBar');
        bar.layer = uiLayer;
        bar.parent = container;
        bar.addComponent(UITransform).setContentSize(340, 44);
        const w = bar.addComponent(Widget);
        w.isAlignTop = true;
        w.isAlignRight = true;
        w.top = 14;
        w.right = 18;
        this.hostCustomExitRoot = bar;

        const flipBtn = this.makeButton(bar, 'HostExtFlipBtn', -96, 0, 118, 34, '宿主翻开', uiLayer, () => {
            this.opening?.revealAll();
        });
        this.opening.registerHostHudTarget(flipBtn.node, flipBtn.ui);

        const exitBtn = this.makeButton(bar, 'HostExtExitBtn', 52, 0, 136, 34, '宿主退出开包', uiLayer, () => {
            this.opening?.close();
        });
        this.opening.registerHostHudTarget(exitBtn.node, exitBtn.ui);
    }

    private buildPresetRequest(
        preset:
            | 'mixed'
            | 'duplicates'
            | 'god-mixed'
            | 'custom-card'
            | 'custom-mochi-override'
            | 'no-hud'
            | 'reduced-motion',
    ): PackOpeningRequest {
        const seq = this.requestSeq++;
        switch (preset) {
            case 'mixed':
                return {
                    packId: `host-mixed-${seq}`,
                    themeId: 'CBL-01',
                    isGodPack: false,
                    cards: [
                        { cardId: 'mochi' },
                        { cardId: 'voxel', variant: 'reverse' },
                        { cardId: 'saturn' },
                        { cardId: 'helios', variant: 'prism' },
                        { cardId: 'astral' },
                    ],
                };
            case 'duplicates':
                return {
                    packId: `host-dupes-${seq}`,
                    themeId: 'CRM-02',
                    isGodPack: false,
                    cards: [
                        { cardId: 'mochi' },
                        { cardId: 'mochi' },
                        { cardId: 'voxel', variant: 'reverse' },
                        { cardId: 'helios', variant: 'prism' },
                        { cardId: 'astral' },
                    ],
                };
            case 'god-mixed':
                return {
                    packId: `host-god-mixed-${seq}`,
                    themeId: 'EMR-04',
                    isGodPack: true,
                    playAwakening: true,
                    cards: [
                        { cardId: 'mochi' },
                        { cardId: 'sprout', variant: 'reverse' },
                        { cardId: 'blaze' },
                        { cardId: 'saturn', variant: 'prism' },
                        { cardId: 'astral' },
                    ],
                };
            case 'custom-card':
                return {
                    packId: `host-custom-${seq}`,
                    themeId: 'OBS-05',
                    isGodPack: false,
                    cards: [
                        { cardId: 'host-custom-001', variant: 'prism' },
                        { cardId: 'mochi' },
                        { cardId: 'ripple', variant: 'reverse' },
                        { cardId: 'nebula' },
                        { cardId: 'prismix' },
                    ],
                };
            case 'custom-mochi-override':
                return {
                    packId: `host-mochi-override-${seq}`,
                    themeId: 'RSE-06',
                    isGodPack: false,
                    cards: [
                        { cardId: 'mochi', variant: 'none' },
                        { cardId: 'voxel' },
                        { cardId: 'blaze' },
                        { cardId: 'helios' },
                        { cardId: 'astral' },
                    ],
                };
            case 'no-hud':
                return {
                    packId: `host-nohud-${seq}`,
                    themeId: 'VLT-03',
                    isGodPack: false,
                    cards: [
                        { cardId: 'cloudy' },
                        { cardId: 'amethyst', variant: 'reverse' },
                        { cardId: 'saturn' },
                        { cardId: 'helios' },
                        { cardId: 'astral', variant: 'prism' },
                    ],
                };
            case 'reduced-motion':
                return {
                    packId: `host-reduced-${seq}`,
                    themeId: 'CBL-01',
                    isGodPack: false,
                    cards: [
                        { cardId: 'mochi' },
                        { cardId: 'voxel' },
                        { cardId: 'blaze' },
                        { cardId: 'helios' },
                        { cardId: 'astral' },
                    ],
                };
        }
    }

    private async playPreset(
        preset:
            | 'mixed'
            | 'duplicates'
            | 'god-mixed'
            | 'custom-card'
            | 'custom-mochi-override'
            | 'no-hud'
            | 'reduced-motion',
    ): Promise<{ ok: boolean; error?: OpeningError }> {
        if (!this.opening) {
            return {
                ok: false,
                error: { code: 'NOT_INITIALIZED', phase: 'play', message: 'Opening instance not ready' },
            };
        }

        this.useMochiOverride = preset === 'custom-mochi-override';
        this.failingPathForTest = null;

        if (this.opening.getState() === 'completed') {
            this.opening.close();
        } else if (this.opening.getState() === 'playing' || this.opening.getState() === 'preparing') {
            this.opening.cancel('host-switched-preset');
        }

        const showHud = preset !== 'no-hud';
        this.opening.setShowDefaultHud(showHud);
        this.opening.setReducedMotion(preset === 'reduced-motion');
        if (!showHud) {
            this.mountHostExternalControlsForNoHud();
        } else {
            this.clearHostMountedOverlayHud();
        }

        const req = this.buildPresetRequest(preset);
        return this.playRequestInternal(req);
    }

    private async playVerdantPreset(
        variant: VerdantPresentationVariant | 'god-verdant' = 'verdant-artwork',
    ): Promise<{ ok: boolean; error?: OpeningError }> {
        const configVariant: VerdantPresentationVariant =
            variant === 'god-verdant' ? 'verdant-artwork' : variant;
        const presentation = createVerdantPresentationConfig(configVariant);
        const initOk = await this.instantiateAndInitOpening({ presentation });
        if (!initOk || !this.opening) {
            return {
                ok: false,
                error: { code: 'NOT_INITIALIZED', phase: 'initialize', message: 'Failed to initialize Verdant preset' },
            };
        }
        this.clearHostMountedOverlayHud();
        const seq = this.requestSeq++;
        if (configVariant === 'minimal') {
            return this.playRequestInternal({
                packId: `minimal-${seq}`,
                themeId: 'CBL-01',
                isGodPack: false,
                cards: [
                    { cardId: 'mochi' },
                    { cardId: 'voxel' },
                    { cardId: 'blaze' },
                    { cardId: 'helios' },
                    { cardId: 'astral' },
                ],
            });
        }
        const req = createVerdantPackRequest(`verdant-${variant}-${seq}`);
        if (variant === 'god-verdant') {
            return this.playRequestInternal({
                ...req,
                isGodPack: true,
                playAwakening: true,
            });
        }
        return this.playRequestInternal(req);
    }

    private async playRequestInternal(
        req: PackOpeningRequest,
    ): Promise<{ ok: boolean; error?: OpeningError }> {
        if (!this.opening) {
            return {
                ok: false,
                error: { code: 'NOT_INITIALIZED', phase: 'play', message: 'Opening instance not ready' },
            };
        }
        try {
            this.activeSessionHandle = await this.opening.play(req);
            return { ok: true };
        } catch (err) {
            const openingErr: OpeningError =
                err instanceof OpeningErrorException
                    ? err.openingError
                    : {
                          code: 'INTERNAL_ERROR',
                          phase: 'play',
                          message: err instanceof Error ? err.message : String(err),
                      };
            this.lastError = openingErr;
            this.hostInputEnabled = true;
            this.clearHostMountedOverlayHud();
            this.refreshHostUi();
            return { ok: false, error: openingErr };
        }
    }

    private buildHostSpinner(): void {
        if (!this.hostStageNode) return;
        const box = primitives.box({ width: 0.72, height: 0.72, length: 0.72 });
        this.spinnerMesh = utils.MeshUtils.createMesh(box);
        this.spinnerMat = new Material();
        this.spinnerMat.initialize({ effectName: 'builtin-unlit' });
        this.spinnerMat.setProperty('mainColor', new Color(78, 178, 255, 255));

        const node = new Node('HostSpinner3D');
        node.layer = Layers.Enum.DEFAULT;
        node.parent = this.hostStageNode;
        node.setPosition(0, 0, 0);
        const mr = node.addComponent(MeshRenderer);
        mr.mesh = this.spinnerMesh;
        mr.setSharedMaterial(this.spinnerMat, 0);
        mr.shadowCastingMode = 0;
        mr.receiveShadow = 0;
        this.spinnerNode = node;
    }

    private buildHostUi(): void {
        const uiLayer = Layers.Enum.UI_2D;

        const root = new Node('HostHudRoot');
        root.layer = uiLayer;
        root.parent = this.node;
        root.addComponent(UITransform).setContentSize(1280, 720);
        const w = root.addComponent(Widget);
        w.isAlignTop = w.isAlignBottom = w.isAlignLeft = w.isAlignRight = true;
        w.top = w.bottom = w.left = w.right = 0;

        this.makeText(root, 'HostTitle', 'HOST GAME DEMO · 宿主集成验证台', -360, 326, 20, 'left', uiLayer);
        this.statusLabel = this.makeText(root, 'HostStatus', 'Host Idle · Spinner Active', -360, 298, 13, 'left', uiLayer);
        this.counterLabel = this.makeText(root, 'HostCounter', 'Counter: 0 | KeyH: 0 | Tick: 0', -360, 274, 13, 'left', uiLayer);

        const btnBar = new Node('HostActionButtons');
        btnBar.layer = uiLayer;
        btnBar.parent = root;
        btnBar.setPosition(0, -250, 0);
        btnBar.addComponent(UITransform).setContentSize(960, 140);
        this.hostHudButtonsRoot = btnBar;

        const buttons: Array<[string, number, number, number, string, () => void]> = [
            ['HostCounterBtn', -380, 34, 150, 'Host +1 (H)', () => {
                if (!this.hostInputEnabled) return;
                this.hostCounter += 1;
                this.refreshHostUi();
            }],
            ['MixPresetBtn', -210, 34, 160, '1. Mix 5-Card', () => void this.playPreset('mixed')],
            ['DupePresetBtn', -40, 34, 160, '2. Duplicate Cards', () => void this.playPreset('duplicates')],
            ['GodPresetBtn', 130, 34, 160, '3. God+Awaken', () => void this.playPreset('god-mixed')],
            ['CustomPresetBtn', 300, 34, 160, '4. Custom Card', () => void this.playPreset('custom-card')],
            ['NoHudBtn', -300, -14, 150, '5. No Default HUD', () => void this.playPreset('no-hud')],
            ['InvalidBtn', -135, -14, 150, '6. Invalid Request', () => void this.triggerInvalidScenario()],
            ['AssetFailBtn', 30, -14, 150, '7. Asset Fail', () => void this.triggerAssetFailureScenario()],
            ['ReinstantiateBtn', 200, -14, 170, '8. Re-Instantiate', () => void this.instantiateAndInitOpening()],
            ['VerdantPresetBtn', -210, -56, 175, '9. Verdant Theme', () => void this.playVerdantPreset('verdant-artwork')],
            ['MinimalPresetBtn', -20, -56, 175, '0. Minimal Mode', () => void this.playVerdantPreset('minimal')],
        ];
        for (const [name, x, y, width, label, cb] of buttons) {
            this.makeButton(btnBar, name, x, y, width, 34, label, uiLayer, cb);
        }

        this.logLabel = this.makeText(root, 'HostEventLog', 'Events: (none)', 320, 210, 12, 'left', uiLayer);
        this.refreshHostUi();
    }

    private async triggerInvalidScenario(): Promise<{ ok: boolean; error?: OpeningError }> {
        return this.playRequestInternal({
            packId: `host-invalid-${this.requestSeq++}`,
            cards: [
                { cardId: 'unknown-card-xyz' },
                { cardId: 'mochi' },
                { cardId: 'voxel' },
                { cardId: 'helios' },
                { cardId: 'astral' },
            ],
        });
    }

    private async triggerAssetFailureScenario(): Promise<{ failedError?: OpeningError; retryOk?: boolean }> {
        this.failingPathForTest = 'textures/cards/astral/texture';
        try {
            const failRes = await this.playRequestInternal({
                packId: `host-fail-${this.requestSeq++}`,
                themeId: 'CBL-01',
                cards: [
                    { cardId: 'mochi' },
                    { cardId: 'voxel' },
                    { cardId: 'blaze' },
                    { cardId: 'helios' },
                    { cardId: 'astral' },
                ],
            });
            return { failedError: failRes.error };
        } finally {
            this.failingPathForTest = null;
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
        layer: number,
    ): Label {
        const node = new Node(name);
        node.layer = layer;
        node.parent = parent;
        node.setPosition(x, y, 0);
        node.addComponent(UITransform).setContentSize(520, fontSize + 12);
        const label = node.addComponent(Label);
        label.string = text;
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 4;
        label.horizontalAlign = align === 'left' ? Label.HorizontalAlign.LEFT : Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.color = new Color(224, 238, 255, 245);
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
        layer: number,
        onClick: () => void,
    ): { node: Node; ui: UITransform; label: Label } {
        const node = new Node(name);
        node.layer = layer;
        node.parent = parent;
        node.setPosition(x, y, 0);
        const ui = node.addComponent(UITransform);
        ui.setContentSize(w, h);

        const g = node.addComponent(Graphics);
        g.fillColor = new Color(24, 42, 68, 232);
        g.strokeColor = new Color(116, 186, 255, 220);
        g.lineWidth = 1.5;
        g.roundRect(-w * 0.5, -h * 0.5, w, h, 8);
        g.fill();
        g.stroke();

        const btn = node.addComponent(Button);
        btn.transition = Button.Transition.SCALE;
        btn.zoomScale = 0.96;
        node.on(Button.EventType.CLICK, onClick);

        const lblNode = new Node('Label');
        lblNode.layer = layer;
        lblNode.parent = node;
        lblNode.addComponent(UITransform).setContentSize(w - 8, h);
        const label = lblNode.addComponent(Label);
        label.string = text;
        label.fontSize = 13;
        label.lineHeight = 16;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.color = Color.WHITE;

        return { node, ui, label };
    }

    private refreshHostUi(): void {
        if (this.statusLabel) {
            const st = this.opening?.getState() ?? 'disposed';
            this.statusLabel.string = `Host Input: ${this.hostInputEnabled ? 'OPEN' : 'GATED'} | Opening State: ${st} | Spinner: ${Math.round(this.spinnerAngleDeg)}°`;
        }
        if (this.counterLabel) {
            this.counterLabel.string = `Counter: ${this.hostCounter} | KeyH: ${this.hostKeyPressCount} | Tick: ${this.hostTick}`;
        }
        if (this.logLabel) {
            const tail = this.eventLog.slice(-6).map((e) => e.type).join(' -> ');
            this.logLabel.string = `Recent Events: ${tail || '(none)'}${this.lastError ? ` | LastErr: ${this.lastError.code}` : ''}`;
        }
        void this.hostHudButtonsRoot;
    }

    private snapshotCamera(cam: Camera | null): HostCameraSnapshot | null {
        if (!cam || !cam.node.isValid) return null;
        const p = cam.node.position;
        const c = cam.clearColor;
        return {
            name: cam.node.name,
            enabled: cam.enabled,
            priority: cam.priority,
            visibility: cam.visibility,
            clearFlags: cam.clearFlags,
            clearColor: [c.r, c.g, c.b, c.a],
            position: [Number(p.x.toFixed(4)), Number(p.y.toFixed(4)), Number(p.z.toFixed(4))],
            fov: cam.fov,
        };
    }

    private registerBridge(): void {
        const self = this;
        const bridge: HostDemoDebugBridge = {
            getHostSnapshot: () => {
                const keys: string[] = [];
                try {
                    for (let i = 0; i < window.localStorage.length; i++) {
                        const k = window.localStorage.key(i);
                        if (k !== null) keys.push(k);
                    }
                } catch {
                    // ignore
                }
                return {
                    hostCounter: self.hostCounter,
                    hostKeyPressCount: self.hostKeyPressCount,
                    hostTick: self.hostTick,
                    hostInputEnabled: self.hostInputEnabled,
                    spinnerEulerY: Number(self.spinnerAngleDeg.toFixed(2)),
                    stageNodeActive: Boolean(self.hostStageNode?.activeInHierarchy),
                    stageChildCount: self.hostStageNode?.children.length ?? 0,
                    sceneChildCount: self.node.scene?.children.length ?? 0,
                    mainCamera: self.snapshotCamera(self.hostMainCamera),
                    uiCamera: self.snapshotCamera(self.hostUiCamera),
                    localStorageLength: keys.length,
                    localStorageKeys: keys,
                };
            },
            getOpeningSnapshot: () => self.opening?.getDiagnosticSnapshot() ?? null,
            getEventLog: () => self.eventLog.slice(),
            getLastError: () => self.lastError,
            playPreset: (preset) => self.playPreset(preset),
            playCustomRequest: async (req, opts) => {
                if (self.opening && opts?.showDefaultHud !== undefined) {
                    self.opening.setShowDefaultHud(opts.showDefaultHud);
                }
                return self.playRequestInternal(req);
            },
            triggerInvalidRequest: () => self.triggerInvalidScenario(),
            triggerAssetFailureAndRetry: async (failOnly) => {
                const first = await self.triggerAssetFailureScenario();
                if (failOnly) return first;
                const retry = await self.playPreset('mixed');
                return { failedError: first.failedError, retryOk: retry.ok };
            },
            testTwoInstanceContention: async () => {
                if (!self.openingPrefab || !self.opening) {
                    return { secondRejectedCode: null, secondAfterCloseOk: false };
                }
                if (self.opening.getState() === 'ready') {
                    await self.playPreset('mixed');
                }
                const secondNode = instantiate(self.openingPrefab);
                secondNode.name = 'PrismSecondInstance';
                secondNode.parent = self.node;
                const secondComp = secondNode.getComponent(PrismPackOpeningComponent)!;
                await secondComp.initialize({ showDefaultHud: false, audioEnabled: false });

                let rejectedCode: string | null = null;
                try {
                    await secondComp.play(self.buildPresetRequest('mixed'));
                } catch (err) {
                    rejectedCode = err instanceof OpeningErrorException ? err.openingError.code : 'UNKNOWN';
                }

                self.opening.close();
                let secondOk = false;
                try {
                    await secondComp.play(self.buildPresetRequest('mixed'));
                    secondOk = secondComp.getState() === 'playing';
                } finally {
                    secondComp.close();
                    secondComp.dispose();
                    secondNode.destroy();
                }
                return { secondRejectedCode: rejectedCode, secondAfterCloseOk: secondOk };
            },
            testDisableEnableLifecycle: () => {
                if (!self.opening || !self.openingNode) {
                    return { cancelledOnDisable: false, stateAfterDisable: 'none', stateAfterEnable: 'none' };
                }
                self.opening.enabled = false;
                const afterDis = self.opening.getState();
                self.opening.enabled = true;
                const afterEn = self.opening.getState();
                return {
                    cancelledOnDisable: afterDis === 'ready',
                    stateAfterDisable: afterDis,
                    stateAfterEnable: afterEn,
                };
            },
            testReentrantCloseOnReveal: async () => {
                if (!self.opening) {
                    return { closedInsideCallback: false, finalState: 'none' };
                }
                let closedInside = false;
                const unsub = self.opening.subscribe((ev) => {
                    if (ev.type === 'cardRevealed' && self.opening) {
                        unsub();
                        self.opening.close();
                        closedInside = true;
                    }
                });
                await self.playPreset('reduced-motion');
                return {
                    closedInsideCallback: closedInside,
                    finalState: self.opening.getState(),
                };
            },
            reinstantiateOpening: () => self.instantiateAndInitOpening(),
            reinstantiateWithOptions: async (opts) => {
                try {
                    let presentation = opts?.presentation;
                    let useExternalAudio = opts?.useExternalAudio ?? false;
                    let useHostInput = opts?.useHostInput ?? false;
                    if (!presentation && opts?.variant && opts.variant !== 'default') {
                        if (opts.variant === 'external-audio') {
                            useExternalAudio = true;
                            presentation = createVerdantPresentationConfig('verdant-artwork');
                        } else if (opts.variant === 'host-input-preserved-pause') {
                            useHostInput = true;
                        } else if (opts.variant === 'god-verdant') {
                            presentation = createVerdantPresentationConfig('verdant-artwork');
                        } else {
                            presentation = createVerdantPresentationConfig(opts.variant);
                        }
                    }
                    await self.instantiateAndInitOpening({
                        presentation,
                        useExternalAudio,
                        useHostInput,
                        faultHooks: opts?.faultHooks,
                    });
                    return { ok: true };
                } catch (err) {
                    const openingErr: OpeningError =
                        err instanceof OpeningErrorException
                            ? err.openingError
                            : {
                                  code: 'INTERNAL_ERROR',
                                  phase: 'initialize',
                                  message: err instanceof Error ? err.message : String(err),
                              };
                    self.lastError = openingErr;
                    return { ok: false, error: openingErr };
                }
            },
            playVerdantPreset: async (variant = 'verdant-artwork') => self.playVerdantPreset(variant),
            getExternalAudioTelemetry: () => {
                if (!self.externalAudioSink) return null;
                return {
                    ...self.externalAudioSink.getTelemetry(),
                    callsCount: self.externalAudioSink.calls.length,
                    recentMethods: self.externalAudioSink.calls.slice(-20).map((c) => c.method),
                };
            },
            getHostInputCounters: () => ({
                suspendCount: self.hostInputSuspendCount,
                resumeCount: self.hostInputResumeCount,
                tokens: self.hostInputTokens.slice(-20),
                hostInputEnabled: self.hostInputEnabled,
            }),
            setOpeningTestFaultHooks: (hooks) => {
                self.opening?.setTestFaultInjector(hooks);
            },
            testInvalidPresentation: async (badConfig) => {
                try {
                    await self.instantiateAndInitOpening({
                        presentation: badConfig as OpeningPresentationConfig,
                    });
                    return { ok: true, destroyedAfterFail: false };
                } catch (err) {
                    const openingErr: OpeningError =
                        err instanceof OpeningErrorException
                            ? err.openingError
                            : {
                                  code: 'INTERNAL_ERROR',
                                  phase: 'initialize',
                                  message: err instanceof Error ? err.message : String(err),
                              };
                    return {
                        ok: false,
                        error: openingErr,
                        destroyedAfterFail: !self.opening || self.opening.getState() === 'uninitialized',
                    };
                }
            },
            closeOpening: () => {
                if (!self.opening) return false;
                self.opening.close();
                return true;
            },
            cancelOpening: (reason) => {
                if (!self.opening) return false;
                self.opening.cancel(reason);
                return true;
            },
            revealAllOpening: () => self.opening?.revealAll() ?? false,
            shakeOpening: () => self.opening?.shake() ?? false,
            setOpeningPaused: (paused) => self.opening?.setPaused(paused),
            setOpeningMuted: (muted) => self.opening?.setMuted(muted),
            clearLog: () => {
                self.eventLog.length = 0;
                self.lastError = null;
            },
        };
        this.debugBridge = bridge;
        (globalThis as unknown as { __PRISM_HOST_DEMO__?: HostDemoDebugBridge }).__PRISM_HOST_DEMO__ = bridge;
    }
}
