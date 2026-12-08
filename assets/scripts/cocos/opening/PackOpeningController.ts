import {
    _decorator,
    Button,
    Color,
    Component,
    Graphics,
    Label,
    Node,
    Texture2D,
    UITransform,
    Widget,
    resources,
} from 'cc';
import type { SfxEventName } from '../../core/audio/AudioEventTypes';
import type { AudioTelemetry } from '../../core/audio/AudioEventTypes';
import { CARD_POOL, type CardFoilVariant, type CardRarity } from '../../core/card/CardData';
import type { PackAuraFrame } from '../../core/effects/PackFeedbackController';
import type { PullBannerFrame } from '../../core/effects/PullBannerController';
import type { StageImpactFrame } from '../../core/effects/StageImpactController';
import type { PackOpeningRequest } from '../../core/opening/PackOpeningTypes';
import { PACK_THEMES } from '../../core/pack/PackThemeData';
import {
    type DemoPackOpeningData,
    FIXED_TEST_DECKS,
    type TestDeckId,
    getFixedTestDeck,
} from '../../demo/DemoFixedDecks';
import { DemoLuckStrategy } from '../../demo/DemoLuckStrategy';
import { createCocosMuteStorageAdapter } from '../audio/ProceduralAudioManager';
import { CardPrintBuilder } from '../card/CardPrintBuilder';
import type { RibbonLayerDebugMode } from '../effects/RibbonJetView';
import type { ProjectedCardScreenRect, SpreadResourceSummary } from './CardSpreadView';
import { PrismPackOpeningComponent } from './PrismPackOpeningComponent';
import type { PullBannerScreenRect } from './PullBannerView';

const { ccclass } = _decorator;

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

/**
 * Thin Demo adapter for `PackOpening.scene`.
 * Delegates all core opening, tearing, 3D spread, shader, particle, feedback, input, and audio
 * orchestration to `PrismPackOpeningComponent`, while retaining the 5 fixed Demo decks,
 * Luck-Armed swap rule, Demo HUD, localStorage mute opt-in, and `window.__PRISM_OPENING_DEBUG__`.
 */
@ccclass('PackOpeningController')
export class PackOpeningController extends Component {
    private opening: PrismPackOpeningComponent | null = null;
    private runtimeNode: Node | null = null;
    private unsubscribeOpening: (() => void) | null = null;
    private debugHook: OpeningDebugHook | null = null;

    private activeDeckId: TestDeckId = 'mixed';
    private readonly luckStrategy = new DemoLuckStrategy();
    private readonly eventLog: OpeningEventLogItem[] = [];
    private readonly prewarmedTextures: Texture2D[] = [];

    private debugPanelVisible = false;
    private ribbonEnabled = true;
    private ribbonPointerMode: 'auto' | 'fine' | 'coarse' = 'auto';
    private ribbonBoundsVisible = false;
    private particlesEnabled = true;
    private feedbackEnabled = true;
    private particleOriginsVisible = false;
    private particlePreviewIdx = 0;
    private isDestroyed = false;
    private playSeq = 0;
    private lastLayoutKey = '';

    // Demo UI references (mounted inside opening.getUiOverlayParent())
    private uiRoot: Node | null = null;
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

    start(): void {
        const runtimeNode = new Node('PrismPackOpeningRuntime');
        runtimeNode.parent = this.node;
        this.runtimeNode = runtimeNode;
        const opening = runtimeNode.addComponent(PrismPackOpeningComponent);
        this.opening = opening;

        this.registerDebugHook();

        this.unsubscribeOpening = opening.subscribe((ev) => {
            if (this.isDestroyed) return;
            switch (ev.type) {
                case 'packOpened':
                    this.luckStrategy.consumeLuckOnBurst();
                    this.pushEvent('onPackOpened', ev.openingGeneration);
                    break;
                case 'cardEjected':
                    this.pushCardEvent('onCardEjected', ev);
                    break;
                case 'orbitStarted':
                    this.pushEvent('onOrbitStarted', ev.openingGeneration);
                    break;
                case 'cardLanded':
                    this.pushCardEvent('onCardLanded', ev);
                    break;
                case 'spreadReady':
                    this.pushEvent('onSpreadReady', ev.openingGeneration);
                    break;
                case 'cardRevealed':
                    this.pushCardEvent('onCardRevealed', ev);
                    break;
                case 'cardRevealSettled':
                    this.pushCardEvent('onRevealAnimationSettled', ev);
                    break;
                case 'allCardsRevealed':
                    this.pushEvent('onAllCardsRevealed', ev.openingGeneration);
                    break;
                case 'cancelled':
                    this.pushEvent('onPackReset', ev.openingGeneration);
                    break;
                case 'closed':
                    this.pushEvent('onPackReset', ev.openingGeneration);
                    break;
            }
            this.refreshUi();
        });

        void this.bootDemoOpening();
    }

    update(): void {
        if (this.isDestroyed || !this.opening || !this.uiRoot) return;
        const m = this.opening.getViewportLayoutMetrics();
        const key = `${Math.round(m.vw)}_${Math.round(m.vh)}_${Math.round(m.uiH)}`;
        if (key !== this.lastLayoutKey) {
            this.lastLayoutKey = key;
            this.rescaleUiForViewport();
        }
        this.refreshUi();
    }

    onDestroy(): void {
        if (this.isDestroyed) return;
        this.isDestroyed = true;

        this.unsubscribeOpening?.();
        this.unsubscribeOpening = null;

        if (this.opening) {
            this.opening.clearExtraUiTargets();
            this.opening.dispose();
            this.opening = null;
        }
        if (this.runtimeNode && this.runtimeNode.isValid) {
            this.runtimeNode.destroy();
        }
        this.runtimeNode = null;

        for (const tex of this.prewarmedTextures) {
            if (tex && tex.isValid) {
                tex.decRef(true);
            }
        }
        this.prewarmedTextures.length = 0;

        const g = globalThis as unknown as { __PRISM_OPENING_DEBUG__?: OpeningDebugHook };
        if (g.__PRISM_OPENING_DEBUG__ && g.__PRISM_OPENING_DEBUG__ === this.debugHook) {
            delete g.__PRISM_OPENING_DEBUG__;
        }
        this.debugHook = null;
    }

    private async bootDemoOpening(): Promise<void> {
        if (!this.opening || this.isDestroyed) return;
        try {
            await this.opening.initialize({
                brandCopyMode: 'demo',
                showDefaultHud: false,
                audioEnabled: true,
                audioStorage: createCocosMuteStorageAdapter(),
                missingTexturePolicy: 'placeholder',
            });
            if (this.isDestroyed || !this.opening) return;

            this.buildDemoUi();
            this.prewarmCatalogTextures();
            await this.playDeck(this.activeDeckId);
        } catch (err) {
            console.error('[PackOpeningController] Demo initialization failed:', err);
        }
    }

    private prewarmCatalogTextures(): void {
        const paths = new Set<string>();
        for (const card of CARD_POOL) {
            if (card.character.resourcePath) paths.add(card.character.resourcePath);
        }
        for (const k of Object.keys(FIXED_TEST_DECKS) as TestDeckId[]) {
            for (const entry of FIXED_TEST_DECKS[k].entries) {
                if (entry.cardDefinition.character.resourcePath) {
                    paths.add(entry.cardDefinition.character.resourcePath);
                }
            }
        }
        paths.forEach((p) => {
            resources.load(p, Texture2D, (_err, asset) => {
                if (this.isDestroyed) return;
                if (asset && asset.isValid) {
                    asset.addRef();
                    this.prewarmedTextures.push(asset);
                }
            });
        });
    }

    private toOpeningRequest(deck: DemoPackOpeningData, playAwakening = false): PackOpeningRequest {
        this.playSeq += 1;
        return {
            packId: `${deck.id}#${this.playSeq}`,
            label: deck.label,
            themeId: deck.themeId,
            isGodPack: deck.isGodPack,
            playAwakening,
            cards: deck.entries.map((e) => ({
                cardId: e.cardDefinition.id,
                variant: e.foilVariant,
                instanceId: `${e.instanceId}_${this.playSeq}`,
            })),
        };
    }

    private async playDeck(deckId: TestDeckId): Promise<void> {
        if (this.isDestroyed || !this.opening) return;
        const state = this.opening.getState();
        if (state === 'completed') {
            this.opening.close();
        } else if (state === 'preparing' || state === 'playing') {
            this.opening.cancel('demo-reset');
        }
        const deck = getFixedTestDeck(deckId);
        this.activeDeckId = deckId;
        await this.opening.play(this.toOpeningRequest(deck));
        this.refreshUi();
    }

    private resetForPlayAgain(nextDeckId?: TestDeckId): void {
        if (!this.opening || this.isDestroyed) return;
        if (nextDeckId) {
            this.luckStrategy.setSelectedBaseDeckId(nextDeckId);
            if (this.luckStrategy.isLuckArmed()) {
                this.luckStrategy.consumeLuckOnBurst();
            }
            this.activeDeckId = nextDeckId;
        } else {
            this.activeDeckId = this.luckStrategy.getDeckIdForFreshPack();
        }
        void this.playDeck(this.activeDeckId);
    }

    private handleToggleLuckArmed(): boolean {
        if (!this.opening) return false;
        const raw = this.opening.demoGetRawState();
        const decision = this.luckStrategy.toggleLuckArmed(
            raw.stageState as 'enter' | 'idle' | 'open' | 'spread',
            raw.tearTargetProgress,
        );
        this.pushEvent(decision.luckArmed ? 'luckArmed' : 'luckUnarmed', raw.openingGeneration);

        if (decision.action === 'awaken-sealed' || decision.action === 'restore-sealed') {
            const nextDeck = getFixedTestDeck(decision.nextDeckId);
            this.activeDeckId = nextDeck.id;
            const swapped = this.opening.demoSwapSealedPack(nextDeck, decision.shouldAwakenAnimation);
            if (swapped && decision.shouldAwakenAnimation) {
                this.pushEvent('luckAwakened', raw.openingGeneration);
            }
        }
        this.refreshUi();
        return decision.luckArmed;
    }

    private buildDemoUi(): void {
        if (!this.opening) return;
        const parent = this.opening.getUiOverlayParent();
        if (!parent) return;
        const uiLayer = this.opening.getUiLayer();

        const controls = new Node('DemoOpeningControls');
        controls.layer = uiLayer;
        controls.parent = parent;
        controls.addComponent(UITransform).setContentSize(1280, 720);
        const ctrlW = controls.addComponent(Widget);
        ctrlW.isAlignTop = ctrlW.isAlignBottom = ctrlW.isAlignLeft = ctrlW.isAlignRight = true;
        ctrlW.top = ctrlW.bottom = ctrlW.left = ctrlW.right = 0;
        this.uiRoot = controls;

        // Top-left Formal Header
        const topPanel = new Node('TopStatus');
        topPanel.layer = uiLayer;
        topPanel.parent = controls;
        topPanel.addComponent(UITransform).setContentSize(460, 52);
        const topW = topPanel.addComponent(Widget);
        topW.isAlignTop = true;
        topW.isAlignLeft = true;
        topW.top = 14;
        topW.left = 18;
        this.titleLabel = this.makeText(topPanel, 'Title', 'PRISM · 启封台', 0, 10, 19, 'left', uiLayer);
        this.stageSubLabel = this.makeText(topPanel, 'Subtitle', 'MIXED · READY', 0, -14, 13, 'left', uiLayer);

        // Top-right Mute & Debug Toggle
        const topActions = new Node('TopActions');
        topActions.layer = uiLayer;
        topActions.parent = controls;
        topActions.addComponent(UITransform).setContentSize(204, 40);
        const actW = topActions.addComponent(Widget);
        actW.isAlignTop = true;
        actW.isAlignRight = true;
        actW.top = 14;
        actW.right = 18;
        const muteBtn = this.makeButton(topActions, 'MuteToggleBtn', -56, 0, 84, 32, '声音: 开', uiLayer, () => {
            this.opening?.demoToggleMute();
            this.refreshUi();
        });
        this.muteToggleBg = muteBtn.bg;
        this.muteToggleLabel = muteBtn.label;
        const dbgBtn = this.makeButton(topActions, 'DebugToggleBtn', 46, 0, 106, 32, 'Debug: OFF', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.debugPanelVisible = !this.debugPanelVisible;
            this.refreshUi();
        });
        this.debugToggleLabel = dbgBtn.label;

        // Bottom Formal Action Dock
        const bottomHud = new Node('BottomFormalHud');
        this.bottomHudNode = bottomHud;
        bottomHud.layer = uiLayer;
        bottomHud.parent = controls;
        bottomHud.addComponent(UITransform).setContentSize(520, 86);
        const bottomW = bottomHud.addComponent(Widget);
        this.bottomHudWidget = bottomW;
        bottomW.isAlignBottom = true;
        bottomW.isAlignHorizontalCenter = true;
        bottomW.bottom = 12;

        this.hintLabel = this.makeText(bottomHud, 'HintLabel', '按住卡包拖动撕开 · 点击直接拆封', 0, 28, 14, 'center', uiLayer);

        const actionDock = new Node('BottomActionDock');
        this.bottomActionsNode = actionDock;
        actionDock.layer = uiLayer;
        actionDock.parent = bottomHud;
        actionDock.addComponent(UITransform).setContentSize(480, 42);
        actionDock.setPosition(0, -12, 0);

        const shakePeekBtn = this.makeButton(actionDock, 'ShakePeekBtn', -84, 0, 132, 36, '摇包验包', uiLayer, () => {
            this.opening?.demoShakePackPeek('button');
        });
        this.shakePeekBtnNode = shakePeekBtn.node;

        const flipAllBtn = this.makeButton(actionDock, 'FlipAllBtn', -154, 0, 140, 36, '一键翻开 (5)', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.opening?.revealAll();
            this.refreshUi();
        });
        this.flipAllBtnNode = flipAllBtn.node;
        this.flipAllBtnLabel = flipAllBtn.label;
        this.paintButtonBg(flipAllBtn.bg, 140, 36, true);

        const playAgainBtn = this.makeButton(actionDock, 'PlayAgainBtn', 0, 0, 128, 36, '再开一包', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.resetForPlayAgain();
        });
        this.playAgainBtnNode = playAgainBtn.node;

        const luckBtn = this.makeButton(actionDock, 'LuckSwitchBtn', 84, 0, 144, 36, '欧皇待命', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.handleToggleLuckArmed();
        });
        this.luckBtnNode = luckBtn.node;
        this.luckBtnBg = luckBtn.bg;
        this.luckBtnLabel = luckBtn.label;

        // Collapsible Debug Dock
        const debugDock = new Node('DebugDock');
        this.debugDockNode = debugDock;
        debugDock.layer = uiLayer;
        debugDock.parent = controls;
        debugDock.addComponent(UITransform).setContentSize(720, 300);
        const dbgW = debugDock.addComponent(Widget);
        dbgW.isAlignBottom = true;
        dbgW.isAlignHorizontalCenter = true;
        dbgW.bottom = 86;

        const r1Y = 120;
        const deckConfigs: Array<{ id: TestDeckId; label: string; x: number }> = [
            { id: 'mixed', label: 'Deck: Mixed', x: -290 },
            { id: 'foil-variant', label: 'Deck: Foil', x: -180 },
            { id: 'all-high-rarity', label: 'Deck: GodPack', x: -70 },
            { id: 'catalog-a', label: 'Deck: Cat A', x: 40 },
            { id: 'catalog-b', label: 'Deck: Cat B', x: 150 },
        ];
        for (const cfg of deckConfigs) {
            const btn = this.makeButton(debugDock, `Deck_${cfg.id}`, cfg.x, r1Y, 104, 30, cfg.label, uiLayer, () => {
                this.opening?.demoTriggerUiClick();
                this.resetForPlayAgain(cfg.id);
            });
            this.deckButtons.set(cfg.id, btn.bg);
        }
        const godBtn = this.makeButton(debugDock, 'GodPackToggleBtn', 266, r1Y, 112, 30, 'God: OFF', uiLayer, () => {
            if (!this.opening) return;
            this.opening.demoTriggerUiClick();
            const raw = this.opening.demoGetRawState();
            this.opening.demoSetPackThemeAndGod(undefined, !raw.isGodPack);
            this.refreshUi();
        });
        this.godBtnLabel = godBtn.label;

        const r2Y = 84;
        this.makeButton(debugDock, 'FinishBtn', -235, r2Y, 102, 30, 'Finish Tear', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.opening?.demoFinishTear();
        });
        this.makeButton(debugDock, 'SkipBtn', -124, r2Y, 102, 30, 'Skip Spread', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.opening?.demoSkipToSpread();
            this.refreshUi();
        });
        const pauseBtn = this.makeButton(debugDock, 'PauseBtn', -18, r2Y, 94, 30, 'Pause: OFF', uiLayer, () => {
            if (!this.opening) return;
            this.opening.demoTriggerUiClick();
            this.opening.setPaused(!this.opening.isPaused());
            this.refreshUi();
        });
        this.pauseBtnLabel = pauseBtn.label;

        const slowBtn = this.makeButton(debugDock, 'SlowMoBtn', 90, r2Y, 106, 30, 'Speed: 1.0x', uiLayer, () => {
            if (!this.opening) return;
            this.opening.demoTriggerUiClick();
            const cur = this.opening.demoGetRawState().timeScale;
            this.opening.setTimeScale(cur < 0.9 ? 1 : 0.25);
            this.refreshUi();
        });
        this.slowMoBtnLabel = slowBtn.label;

        const redBtn = this.makeButton(debugDock, 'ReducedBtn', 214, r2Y, 122, 30, 'Reduced: OFF', uiLayer, () => {
            if (!this.opening) return;
            this.opening.demoTriggerUiClick();
            const cur = this.opening.demoGetRawState().reducedMotion;
            this.opening.setReducedMotion(!cur);
            this.refreshUi();
        });
        this.reducedBtnLabel = redBtn.label;

        const r3Y = 48;
        const ribbonBtn = this.makeButton(debugDock, 'RibbonToggleBtn', -215, r3Y, 124, 30, 'Ribbon: ON', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.ribbonEnabled = !this.ribbonEnabled;
            this.opening?.setDemoEffectToggles({ ribbonEnabled: this.ribbonEnabled });
            this.refreshUi();
        });
        this.ribbonBtnLabel = ribbonBtn.label;

        const ptrModeBtn = this.makeButton(debugDock, 'PointerModeBtn', -78, r3Y, 130, 30, 'Mode: Auto', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            const order: Array<'auto' | 'fine' | 'coarse'> = ['auto', 'fine', 'coarse'];
            this.ribbonPointerMode = order[(order.indexOf(this.ribbonPointerMode) + 1) % order.length];
            this.opening?.setDemoEffectToggles({ ribbonPointerMode: this.ribbonPointerMode });
            this.refreshUi();
        });
        this.pointerModeBtnLabel = ptrModeBtn.label;

        const layerBtn = this.makeButton(debugDock, 'RibbonLayerBtn', 72, r3Y, 146, 30, 'Layer: All', uiLayer, () => {
            if (!this.opening) return;
            this.opening.demoTriggerUiClick();
            const modes: RibbonLayerDebugMode[] = ['all', 'band-only', 'seam-only', 'glow-only', 'mote-only'];
            const cur = this.opening.demoGetRawState().ribbon.layerMode;
            const next = modes[(modes.indexOf(cur) + 1) % modes.length];
            this.opening.setDemoEffectToggles({ ribbonLayerMode: next });
            this.refreshUi();
        });
        this.ribbonLayerBtnLabel = layerBtn.label;

        const boundsBtn = this.makeButton(debugDock, 'RibbonBoundsBtn', 218, r3Y, 124, 30, 'Bounds: OFF', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.ribbonBoundsVisible = !this.ribbonBoundsVisible;
            this.opening?.setDemoEffectToggles({ ribbonBoundsVisible: this.ribbonBoundsVisible });
            this.refreshUi();
        });
        this.ribbonBoundsBtnLabel = boundsBtn.label;

        const r4Y = 12;
        const fxBtn = this.makeButton(debugDock, 'ParticlesToggleBtn', -235, r4Y, 102, 30, 'FX: ON', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.particlesEnabled = !this.particlesEnabled;
            this.opening?.setDemoEffectToggles({ particlesEnabled: this.particlesEnabled });
            this.refreshUi();
        });
        this.particlesBtnLabel = fxBtn.label;

        const pLayerBtn = this.makeButton(debugDock, 'ParticleLayerBtn', -114, r4Y, 122, 30, 'FX-L: ALL', uiLayer, () => {
            if (!this.opening) return;
            this.opening.demoTriggerUiClick();
            const cur = this.opening.demoGetRawState().particles.layers;
            if (cur.rings && cur.sparks && cur.confetti) {
                this.opening.setDemoEffectToggles({ particleLayers: { rings: true, sparks: false, confetti: false } });
            } else if (cur.rings && !cur.sparks) {
                this.opening.setDemoEffectToggles({ particleLayers: { rings: false, sparks: true, confetti: false } });
            } else if (cur.sparks && !cur.confetti) {
                this.opening.setDemoEffectToggles({ particleLayers: { rings: false, sparks: false, confetti: true } });
            } else {
                this.opening.setDemoEffectToggles({ particleLayers: { rings: true, sparks: true, confetti: true } });
            }
            this.refreshUi();
        });
        this.particleLayerBtnLabel = pLayerBtn.label;

        this.makeButton(debugDock, 'TestBurstBtn', 0, r4Y, 92, 30, 'Test Burst', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.opening?.demoEmitTestBurst();
            this.refreshUi();
        });

        const previewBtn = this.makeButton(debugDock, 'PreviewRarityBtn', 118, r4Y, 128, 30, 'Preview: Foil', uiLayer, () => {
            if (!this.opening) return;
            this.opening.demoTriggerUiClick();
            const presets: Array<{ rarity: CardRarity; foil: CardFoilVariant; label: string }> = [
                { rarity: 'common', foil: 'reverse', label: 'Preview: Foil' },
                { rarity: 'rare', foil: 'none', label: 'Preview: Rare' },
                { rarity: 'holo', foil: 'none', label: 'Preview: Holo' },
                { rarity: 'ultra', foil: 'none', label: 'Preview: Ultra' },
                { rarity: 'secret', foil: 'none', label: 'Preview: Secret' },
            ];
            const spec = presets[this.particlePreviewIdx % presets.length];
            this.particlePreviewIdx = (this.particlePreviewIdx + 1) % presets.length;
            this.opening.demoPreviewRevealParticles(spec.rarity, spec.foil);
            if (this.particlePreviewBtnLabel) {
                this.particlePreviewBtnLabel.string = spec.label;
            }
            this.refreshUi();
        });
        this.particlePreviewBtnLabel = previewBtn.label;

        const origBtn = this.makeButton(debugDock, 'OriginsBtn', 238, r4Y, 96, 30, 'Origins: OFF', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.particleOriginsVisible = !this.particleOriginsVisible;
            this.opening?.setDemoEffectToggles({ particleOriginsVisible: this.particleOriginsVisible });
            this.refreshUi();
        });
        this.particleOriginsBtnLabel = origBtn.label;

        const r5Y = -24;
        const fbToggleBtn = this.makeButton(debugDock, 'FeedbackToggleBtn', -235, r5Y, 118, 30, 'Feedback: ON', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.feedbackEnabled = !this.feedbackEnabled;
            this.opening?.setDemoEffectToggles({ feedbackEnabled: this.feedbackEnabled });
            this.refreshUi();
        });
        this.feedbackBtnLabel = fbToggleBtn.label;

        this.makeButton(debugDock, 'ImpactUltraBtn', -112, r5Y, 112, 30, 'Impact: Ultra', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.opening?.demoTriggerImpact('ultra');
            this.refreshUi();
        });

        this.makeButton(debugDock, 'ImpactSecretBtn', 8, r5Y, 116, 30, 'Impact: Secret', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.opening?.demoTriggerImpact('secret');
            this.refreshUi();
        });

        this.makeButton(debugDock, 'TestGodBannerBtn', 128, r5Y, 112, 30, 'God Banner', uiLayer, () => {
            this.opening?.demoTriggerUiClick();
            this.opening?.demoShowGodBanner();
            this.refreshUi();
        });

        this.makeButton(debugDock, 'DebugPeekBtn', 238, r5Y, 96, 30, 'Debug Peek', uiLayer, () => {
            this.opening?.demoShakePackPeek('debug');
            this.refreshUi();
        });

        const r6Y = -60;
        const audioMuteBtn = this.makeButton(debugDock, 'AudioMuteBtn', -235, r6Y, 104, 30, 'SFX: ON', uiLayer, () => {
            this.opening?.demoToggleMute();
            this.refreshUi();
        });
        this.debugAudioMuteLabel = audioMuteBtn.label;

        this.makeButton(debugDock, 'AudioVolDownBtn', -126, r6Y, 96, 30, 'Vol -10%', uiLayer, () => {
            if (!this.opening) return;
            this.opening.demoUnlockAudio();
            this.opening.setMasterVolume(this.opening.getMasterVolume() - 0.1);
            this.opening.demoTriggerUiClick();
            this.refreshUi();
        });

        const volUpBtn = this.makeButton(debugDock, 'AudioVolUpBtn', -18, r6Y, 104, 30, 'Vol+: 78%', uiLayer, () => {
            if (!this.opening) return;
            this.opening.demoUnlockAudio();
            this.opening.setMasterVolume(this.opening.getMasterVolume() + 0.1);
            this.opening.demoTriggerUiClick();
            this.refreshUi();
        });
        this.debugAudioVolLabel = volUpBtn.label;

        this.makeButton(debugDock, 'TestGodBurstSfxBtn', 100, r6Y, 114, 30, 'SFX: GodBurst', uiLayer, () => {
            this.opening?.demoPlayRawSfx('burst', true);
            this.refreshUi();
        });

        this.makeButton(debugDock, 'TestSecretFlipSfxBtn', 228, r6Y, 122, 30, 'SFX: SecretFlip', uiLayer, () => {
            this.opening?.demoPlayRawSfx('cardFlip', 'secret', 2);
            this.refreshUi();
        });

        this.debugInfoLabel = this.makeText(debugDock, 'DebugInfo', 'Stage: -- | Gen: 0', 0, -102, 13, 'center', uiLayer);

        this.rescaleUiForViewport();
        this.refreshUi();
    }

    private rescaleUiForViewport(): void {
        if (!this.opening) return;
        const { vw, cssToUi } = this.opening.getViewportLayoutMetrics();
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
        if (!this.opening || !this.uiRoot || !this.uiRoot.isValid) return;
        const raw = this.opening.demoGetRawState();
        const stage = raw.stageState;
        const unrevealed = raw.unrevealedCount;
        const isSealed = stage === 'enter' || stage === 'idle';
        const isSpread = stage === 'spread';
        const isGod = raw.isGodPack;
        const luckArmed = this.luckStrategy.isLuckArmed();
        const theme = PACK_THEMES[raw.themeIndex] ?? PACK_THEMES[2];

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
            this.stageSubLabel.string = `${modeTag} · ${isGod ? 'GOD PACK' : theme.code} · ${stage.toUpperCase()} (${raw.stats.fps} FPS)`;
        }

        if (this.hintLabel) {
            this.hintLabel.node.active = !this.debugPanelVisible;
            if (isSealed) {
                const peekHint = raw.feedback.lastHintText;
                if (raw.tearTargetProgress > 0) {
                    this.hintLabel.string = '继续拖动或点击封口拆封';
                } else if (peekHint) {
                    this.hintLabel.string = peekHint;
                } else {
                    this.hintLabel.string = '按住封口横向拖动撕开 · 可先摇包透视稀有度';
                }
            } else if (stage === 'open') {
                this.hintLabel.string = '';
            } else {
                this.hintLabel.string = raw.zoomedInstanceId
                    ? '点击或按 Esc 退出检视'
                    : unrevealed > 0
                      ? '点击/滑动翻开卡牌 · 已翻开卡牌点击放大'
                      : '点击任意卡牌放大检视 · 再开一包重置';
            }
        }

        if (this.shakePeekBtnNode) {
            this.shakePeekBtnNode.active = isSealed && raw.tearTargetProgress <= 0.05;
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
            this.luckBtnLabel.string = this.luckStrategy.getLuckLabel();
            this.paintButtonBg(this.luckBtnBg, 144, 36, false, luckArmed);
            const luckX = isSealed
                ? (raw.tearTargetProgress <= 0.05 ? 84 : 0)
                : isSpread
                  ? (unrevealed > 0 ? 154 : 84)
                  : 0;
            this.luckBtnNode.setPosition(luckX, 0, 0);
        }

        const audioMuted = raw.audio.muted;
        const audioVolPct = Math.round(raw.audio.masterVolume * 100);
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
            this.pauseBtnLabel.string = raw.paused ? 'Pause: ON' : 'Pause: OFF';
        }
        if (this.slowMoBtnLabel) {
            this.slowMoBtnLabel.string = raw.timeScale < 0.9 ? 'Speed: 0.25x' : 'Speed: 1.0x';
        }
        if (this.reducedBtnLabel) {
            this.reducedBtnLabel.string = raw.reducedMotion ? 'Reduced: ON' : 'Reduced: OFF';
        }
        if (this.godBtnLabel) {
            this.godBtnLabel.string = isGod ? 'God: ON' : 'God: OFF';
        }
        if (this.ribbonBtnLabel) {
            this.ribbonBtnLabel.string = raw.ribbon.enabled ? 'Ribbon: ON' : 'Ribbon: OFF';
        }
        if (this.pointerModeBtnLabel) {
            this.pointerModeBtnLabel.string =
                this.ribbonPointerMode === 'auto'
                    ? `Mode: Auto(${raw.ribbon.coarsePointer ? 'C' : 'F'})`
                    : this.ribbonPointerMode === 'coarse'
                      ? 'Mode: Coarse'
                      : 'Mode: Fine';
        }
        if (this.ribbonLayerBtnLabel) {
            this.ribbonLayerBtnLabel.string = `Layer: ${raw.ribbon.layerMode}`;
        }
        if (this.ribbonBoundsBtnLabel) {
            this.ribbonBoundsBtnLabel.string = raw.ribbon.boundsVisible ? 'Bounds: ON' : 'Bounds: OFF';
        }
        if (this.particlesBtnLabel) {
            this.particlesBtnLabel.string = raw.particles.enabled ? 'FX: ON' : 'FX: OFF';
        }
        if (this.particleLayerBtnLabel) {
            const l = raw.particles.layers;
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
            this.particleOriginsBtnLabel.string = raw.particles.originsVisible ? 'Origins: ON' : 'Origins: OFF';
        }
        if (this.feedbackBtnLabel) {
            this.feedbackBtnLabel.string = raw.feedback.enabled ? 'Feedback: ON' : 'Feedback: OFF';
        }
        this.deckButtons.forEach((gfx, id) => {
            this.paintButtonBg(gfx, 104, 30, this.activeDeckId === id);
        });
        if (this.debugInfoLabel && this.debugPanelVisible) {
            const orbitS = raw.orbitStartedAtSec !== null ? raw.orbitStartedAtSec.toFixed(2) : '--';
            const ribV = raw.ribbon.vertexCount;
            const pTel = raw.particles;
            const aTel = raw.audio;
            this.debugInfoLabel.string = `Gen ${raw.openingGeneration} | Orbit@${orbitS}s | Rib ${raw.ribbon.activeBandCount}/32 V:${ribV} | FX C:${pTel.visibleConfettiCount}/${pTel.activeConfettiCount} S:${pTel.activeSparkCount} R:${pTel.activeRingCount} | SFX V:${aTel.activeVoiceCount}/D:${aTel.droppedVoiceCount} | DC:${raw.stats.drawCalls} (${raw.stats.cpuUpdateMs.toFixed(2)}ms)`;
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
        uiLayer: number,
    ): Label {
        const node = new Node(name);
        node.layer = uiLayer;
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
        uiLayer: number,
        onClick: () => void,
    ): { node: Node; bg: Graphics; label: Label } {
        const node = new Node(name);
        node.layer = uiLayer;
        node.parent = parent;
        node.setPosition(x, y, 0);
        const ui = node.addComponent(UITransform);
        ui.setContentSize(w, h);
        this.opening?.registerExtraUiTarget(node, ui);

        const bg = node.addComponent(Graphics);
        this.paintButtonBg(bg, w, h, false);

        const button = node.addComponent(Button);
        button.transition = Button.Transition.SCALE;
        button.zoomScale = 0.96;
        node.on(Button.EventType.CLICK, onClick);

        const lblNode = new Node('Label');
        lblNode.layer = uiLayer;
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

    private pushEvent(event: string, generation: number): void {
        const clockSec = this.opening?.demoGetRawState().clockSec ?? 0;
        this.eventLog.push({ event, generation, timeSec: Number(clockSec.toFixed(4)) });
        if (this.eventLog.length > 64) this.eventLog.shift();
    }

    private pushCardEvent(
        event: string,
        ev: {
            openingGeneration: number;
            instanceId: string;
            inputIndex: number;
            slot: number;
            cardId: string;
        },
    ): void {
        const clockSec = this.opening?.demoGetRawState().clockSec ?? 0;
        this.eventLog.push({
            event,
            generation: ev.openingGeneration,
            instanceId: ev.instanceId,
            idx: ev.inputIndex,
            slot: ev.slot,
            cardId: ev.cardId,
            timeSec: Number(clockSec.toFixed(4)),
        });
        if (this.eventLog.length > 64) this.eventLog.shift();
    }

    private registerDebugHook(): void {
        const hook: OpeningDebugHook = {
            isReady: () => Boolean(this.opening && this.opening.demoGetRawState().ready && this.opening.getState() === 'playing'),
            getState: () => {
                const raw = this.opening!.demoGetRawState();
                return {
                    ...raw,
                    deckId: this.activeDeckId,
                    debugPanelVisible: this.debugPanelVisible,
                    cards: raw.projectedCards.map((pc, i) => {
                        const it = raw.spreadItems[i];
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
                    ui: {
                        flipAllVisible: Boolean(this.flipAllBtnNode?.activeInHierarchy),
                        flipAllLabel: this.flipAllBtnLabel?.string ?? '',
                        playAgainVisible: Boolean(this.playAgainBtnNode?.activeInHierarchy),
                        hintText: this.hintLabel?.node.activeInHierarchy ? this.hintLabel.string : '',
                    },
                    feedback: {
                        ...raw.feedback,
                        luckArmed: this.luckStrategy.isLuckArmed(),
                        luckLabel: this.luckStrategy.getLuckLabel(),
                        selectedBaseDeckId: this.luckStrategy.getSelectedBaseDeckId(),
                        effectiveSealedDeckId: this.luckStrategy.getEffectiveSealedDeckId(),
                        awakenCount: this.luckStrategy.getAwakenCount(),
                    },
                    eventLog: this.eventLog.slice(),
                };
            },
            selectDeck: (id: TestDeckId) => {
                this.resetForPlayAgain(id);
            },
            setTheme: (index: number) => {
                this.opening?.demoSetPackThemeAndGod(index, undefined);
                this.refreshUi();
            },
            setGodPack: (enabled: boolean) => {
                this.opening?.demoSetPackThemeAndGod(undefined, enabled);
                this.refreshUi();
            },
            setReducedMotion: (enabled: boolean) => {
                this.opening?.setReducedMotion(enabled);
                this.refreshUi();
            },
            setPaused: (paused: boolean) => {
                this.opening?.setPaused(paused);
                this.refreshUi();
            },
            setTimeScale: (scale: number) => {
                this.opening?.setTimeScale(scale);
                this.refreshUi();
            },
            setDebugPanelVisible: (visible: boolean) => {
                this.debugPanelVisible = visible;
                this.refreshUi();
            },
            setRibbonEnabled: (enabled: boolean) => {
                this.ribbonEnabled = enabled;
                this.opening?.setDemoEffectToggles({ ribbonEnabled: enabled });
                this.refreshUi();
            },
            setRibbonPointerMode: (mode: 'auto' | 'fine' | 'coarse') => {
                this.ribbonPointerMode = mode;
                this.opening?.setDemoEffectToggles({ ribbonPointerMode: mode });
                this.refreshUi();
            },
            setRibbonLayerMode: (mode: RibbonLayerDebugMode) => {
                this.opening?.setDemoEffectToggles({ ribbonLayerMode: mode });
                this.refreshUi();
            },
            setRibbonBoundsVisible: (visible: boolean) => {
                this.ribbonBoundsVisible = visible;
                this.opening?.setDemoEffectToggles({ ribbonBoundsVisible: visible });
                this.refreshUi();
            },
            setParticlesEnabled: (enabled: boolean) => {
                this.particlesEnabled = enabled;
                this.opening?.setDemoEffectToggles({ particlesEnabled: enabled });
                this.refreshUi();
            },
            setParticleLayers: (layers: { rings?: boolean; sparks?: boolean; confetti?: boolean }) => {
                this.opening?.setDemoEffectToggles({ particleLayers: layers });
                this.refreshUi();
            },
            setParticleOriginsVisible: (visible: boolean) => {
                this.particleOriginsVisible = visible;
                this.opening?.setDemoEffectToggles({ particleOriginsVisible: visible });
                this.refreshUi();
            },
            setFeedbackEnabled: (enabled: boolean) => {
                this.feedbackEnabled = enabled;
                this.opening?.setDemoEffectToggles({ feedbackEnabled: enabled });
                this.refreshUi();
            },
            shakePackPeek: () => this.opening?.demoShakePackPeek('debug') ?? false,
            toggleLuckArmed: () => this.handleToggleLuckArmed(),
            triggerDebugImpact: (rarity: 'ultra' | 'secret') => {
                const ok = this.opening?.demoTriggerImpact(rarity) ?? false;
                this.refreshUi();
                return ok;
            },
            showDebugGodBanner: () => {
                this.opening?.demoShowGodBanner();
                this.refreshUi();
            },
            emitTestBurst: () => {
                this.opening?.demoEmitTestBurst();
                this.refreshUi();
            },
            previewRevealParticles: (rarity: CardRarity, foilVariant: CardFoilVariant = 'none') => {
                const ok = this.opening?.demoPreviewRevealParticles(rarity, foilVariant) ?? false;
                this.refreshUi();
                return ok;
            },
            unlockAudio: () => {
                this.opening?.demoUnlockAudio();
                this.refreshUi();
            },
            setMuted: (muted: boolean) => {
                this.opening?.setMuted(muted);
                this.refreshUi();
            },
            toggleMute: () => {
                const res = this.opening?.demoToggleMute() ?? false;
                this.refreshUi();
                return res;
            },
            setMasterVolume: (volume: number) => {
                this.opening?.setMasterVolume(volume);
                this.refreshUi();
            },
            setRipIntensity: (intensity: number) => {
                this.opening?.demoPlayRawSfx('setRip', intensity);
            },
            playDebugSfx: (event: SfxEventName, arg1?: unknown, arg2?: unknown) => {
                this.opening?.demoPlayRawSfx(event, arg1, arg2);
            },
            finishTear: () => this.opening?.demoFinishTear() ?? false,
            skipToSpread: () => {
                this.opening?.demoSkipToSpread();
                this.refreshUi();
            },
            flipAll: () => {
                const n = this.opening?.demoFlipAll() ?? 0;
                this.refreshUi();
                return n;
            },
            playAgain: () => {
                this.resetForPlayAgain();
            },
            hitTestCardClientPoint: (clientX: number, clientY: number) =>
                this.opening?.demoHitTestCard(clientX, clientY) ?? null,
            hitTestPackClientPoint: (clientX: number, clientY: number) =>
                this.opening?.demoHitTestPack(clientX, clientY) ?? false,
            clearEventLog: () => {
                this.eventLog.length = 0;
            },
            getCacheStats: () => CardPrintBuilder.getDetailedCacheStats(),
            setCacheSoftLimit: (maxEntries: number) => CardPrintBuilder.setPrintCacheSoftLimit(maxEntries),
        };
        this.debugHook = hook;
        (globalThis as unknown as { __PRISM_OPENING_DEBUG__?: OpeningDebugHook }).__PRISM_OPENING_DEBUG__ = hook;
    }
}
