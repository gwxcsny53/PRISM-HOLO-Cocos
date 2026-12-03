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
import { DEFAULT_PACK_DIMENSIONS } from '../../core/pack/PackGeometry';
import {
    PackMotionController,
    type PackViewMode,
    type PointerInputState,
} from '../../core/pack/PackMotionController';
import { PACK_THEMES } from '../../core/pack/PackThemeData';
import type { TearSliceCount } from '../../core/pack/TearCurlController';
import {
    type TearContour97,
    type TearDirection,
    generateTearLine,
    steerRemainingTear,
    tearYAt,
} from '../../core/pack/TearGeometry';
import {
    type MascotFeedbackFlags,
    type PointerGestureRecord,
    TearInteractionController,
    isLocalPackPointHit,
} from '../../core/pack/TearInteractionController';
import {
    ORIG_PACK_HEIGHT_PX,
    TearSequenceController,
} from '../../core/pack/TearSequenceController';
import { PackView, type StripInspectMode, type TearCurlMode } from './PackView';

function createMulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const { ccclass } = _decorator;

type StageLightMode = 'dark' | 'day';

interface DebugHook {
    setTheme: (index: number) => void;
    setGodPack: (enabled: boolean) => void;
    setLightMode: (mode: StageLightMode) => void;
    setViewMode: (mode: PackViewMode) => void;
    setReducedMotion: (enabled: boolean) => void;
    setDebugPanelVisible: (visible: boolean) => void;
    setHitAreaDebugVisible: (visible: boolean) => void;
    setOnPackOpened: (cb: (() => void) | null) => void;
    getLastGestureRecord: () => PointerGestureRecord | null;
    hitTestClientPoint: (clientX: number, clientY: number) => boolean;
    getPackGrabClientBounds: () => {
        left: number;
        right: number;
        top: number;
        bottom: number;
        width: number;
        height: number;
        centerX: number;
        centerY: number;
    } | null;
    replayIntro: () => void;
    setPointerNormalized: (nx: number, ny: number, inside: boolean) => void;
    setTearState: (progress: number, direction?: TearDirection, inspectMode?: StripInspectMode, instant?: boolean) => void;
    setSliceCount: (count: TearSliceCount) => void;
    setCurlMode: (mode: TearCurlMode) => void;
    setPullState: (pulling: boolean, zDeg?: number, xDeg?: number) => void;
    startAutoDemo: (mode: 'slow' | 'fast') => void;
    setPaused: (paused: boolean) => void;
    triggerFinish: () => boolean;
    steerTear: (slope: number) => void;
    regenerateTearLine: (seed?: number) => void;
    resetTear: () => void;
    getInteractionState: () => {
        stageState: string;
        isDragging: boolean;
        dragMoved: boolean;
        pointerId: number | null;
        pTo: number;
        pX: number;
        direction: TearDirection;
        feedback: MascotFeedbackFlags;
        squeezeX: number;
        verticalTugCss: number;
        packScale: [number, number, number];
        debugPanelVisible: boolean;
        completeCount: number;
    };
    getStats: () => {
        fps: number;
        avgFrameMs: number;
        drawCalls: number;
        meshCount: number;
        theme: string;
        godPack: boolean;
        lightMode: StageLightMode;
        viewMode: PackViewMode;
        reducedMotion: boolean;
        stageState: string;
        eulerDeg: [number, number, number];
        pupilOffset: [number, number];
        eyeScaleY: number;
        packScale: [number, number, number];
        tearProgress: number;
        tearDirection: TearDirection;
        sliceCount: TearSliceCount;
        curlMode: TearCurlMode;
        stripInspectMode: StripInspectMode;
        meshUpdateMs: number;
        cpuGeomMs: number;
        gpuUploadMs: number;
        curlMatrixMs: number;
        uploadedMeshCount: number;
        lockedSliceCount: number;
        visibleSliceCount: number;
        dynamicVertices: number;
        dynamicIndices: number;
        isFlying: boolean;
        packVisible: boolean;
        completeCount: number;
        packFallOffsetY: number;
        stripPosition: [number, number, number];
        dragMoved: boolean;
        feedback: MascotFeedbackFlags;
        debugPanelVisible: boolean;
    };
}

/**
 * Scene entry controller for `PackPrototype.scene`.
 * Manages procedural stage backdrop, ground shadow, unified Web Pointer capture + 3D ray hit testing,
 * formal pack-opening interaction, mascot wincing/squeeze feedback, and collapsible debug controls.
 */
@ccclass('PackPrototypeController')
export class PackPrototypeController extends Component {
    private motion = new PackMotionController();
    private packView: PackView | null = null;
    private mainCamera: Camera | null = null;
    private backdropMat: Material | null = null;
    private backdropMesh: Mesh | null = null;
    private darkBackdropTex: Texture2D | null = null;
    private lightBackdropTex: Texture2D | null = null;
    private shadowNode: Node | null = null;
    private shadowMesh: Mesh | null = null;
    private shadowMat: Material | null = null;
    private shadowTex: Texture2D | null = null;

    private lightMode: StageLightMode = 'dark';
    private viewMode: PackViewMode = 'interactive';
    private reducedMotion = false;
    private debugPanelVisible = false;
    private hitAreaDebugVisible = false;

    private tearContour: TearContour97 = generateTearLine();
    private tearSequence = new TearSequenceController();
    private tearInteraction = new TearInteractionController(this.tearSequence);
    private externalOnPackOpened: (() => void) | null = null;

    private sliceCount: TearSliceCount = 12;
    private curlMode: TearCurlMode = 'curl';
    private stripInspectMode: StripInspectMode = 'in-place';
    private pendingJustBurst = false;
    private tearDirty = false;

    private lastStripPos: [number, number, number] = [0, 0, 0];
    private lastPackFallOffsetY = 0;
    private lastPackVisible = true;
    private lastVerticalTugCss = 0;
    private lastPackScale: [number, number, number] = [1, 1, 1];

    private readonly tmpShadowColor = new Color(255, 255, 255, 255);
    private readonly tmpRay = new geometry.Ray();
    private readonly tmpInvWorld = new Mat4();
    private readonly tmpLocalO = new Vec3();
    private readonly tmpLocalD = new Vec3();
    private readonly tmpWorldCenter = new Vec3();
    private readonly tmpLocalCorner = new Vec3();
    private readonly tmpWorldCorner = new Vec3();
    private readonly tmpScreenPt = new Vec3();

    private readonly pointer: PointerInputState = {
        nx: 0,
        ny: 0,
        relX: 0,
        relY: 0,
        inside: false,
    };
    private readonly tmpVec2 = new Vec2();
    private readonly tmpScale = new Vec3(1, 1, 1);
    private readonly tmpPos = new Vec3();

    private dockNode: Node | null = null;
    private statusLabel: Label | null = null;
    private statsLabel: Label | null = null;
    private hintLabel: Label | null = null;
    private debugToggleLabel: Label | null = null;
    private godBtnLabel: Label | null = null;
    private lightBtnLabel: Label | null = null;
    private motionBtnLabel: Label | null = null;
    private dirBtnLabel: Label | null = null;
    private sliceBtnLabel: Label | null = null;
    private curlModeBtnLabel: Label | null = null;
    private pauseBtnLabel: Label | null = null;
    private pullBtnLabel: Label | null = null;
    private stripBtnLabel: Label | null = null;
    private hitBoxBtnLabel: Label | null = null;
    private hitAreaOverlayGfx: Graphics | null = null;
    private themeButtons: Array<{ bg: Graphics; label: Label }> = [];
    private viewButtons: Map<PackViewMode, Graphics> = new Map();
    private interactiveUiTargets: Array<{ node: Node; ui: UITransform }> = [];

    private fpsFrames = 0;
    private fpsAccumSec = 0;
    private measuredFps = 60;
    private measuredFrameMs = 16.7;
    private lastPoseEuler: [number, number, number] = [0, 0, 0];
    private lastPackPos: [number, number, number] = [0, 0, 0];
    private lastPupilOffset: [number, number] = [0, 0];
    private lastEyeScaleY = 1;

    private canvasListenersBound = false;

    start(): void {
        const isCoarsePointer =
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(pointer: coarse)').matches;
        this.sliceCount = isCoarsePointer ? 8 : 12;

        this.tearSequence.setOnTearComplete(() => {
            if (this.externalOnPackOpened) {
                this.externalOnPackOpened();
            }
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
        }

        const stageNode = scene?.getChildByName('Stage') ?? this.createChildNode(scene ?? this.node, 'Stage');
        this.buildStageBackdrop(stageNode);
        this.buildUi();
        this.bindWebInputs();
        this.loadAssetsAndBuildPack(scene ?? this.node);
        this.registerDebugHook();
    }

    onDestroy(): void {
        this.unbindWebInputs();
        this.packView?.destroy();
        this.shadowMesh?.destroy();
        this.shadowMat?.destroy();
        this.shadowTex?.destroy();
        this.backdropMesh?.destroy();
        this.backdropMat?.destroy();
        this.darkBackdropTex?.destroy();
        this.lightBackdropTex?.destroy();
    }

    onDisable(): void {
        this.tearInteraction.reset();
        this.tearDirty = false;
    }

    update(dt: number): void {
        if (!this.packView) return;

        const dims = this.packView.dims ?? DEFAULT_PACK_DIMENSIONS;
        const pxToWorld = dims.height / ORIG_PACK_HEIGHT_PX;

        const motionInput = this.tearInteraction.getMotionInput(pxToWorld);
        const motionState = this.motion.update(
            dt,
            this.pointer,
            this.viewMode,
            this.reducedMotion,
            motionInput,
        );

        if (motionState.idleNudgeZAngleKick !== 0) {
            this.tearSequence.applyIdleNudgeKick(motionState.idleNudgeZAngleKick);
        }

        const seqState = this.tearSequence.step(
            dt,
            this.tearContour,
            dims,
            this.reducedMotion,
            this.pendingJustBurst,
        );
        this.pendingJustBurst = false;

        if (seqState.justBurst && !this.reducedMotion) {
            this.motion.enterBurstRecoil(seqState.direction, pxToWorld);
        } else if (seqState.packKickDyWorld !== 0 || seqState.packKickDrzCocosDeg !== 0) {
            this.motion.applyTearKick(
                seqState.packKickDyWorld,
                seqState.packKickDrzCocosDeg,
                seqState.deltaProgress,
            );
        }
        if (seqState.packFalling) {
            this.motion.setBurstFallRotation(seqState.direction);
        }

        // INT-07 formal auto-burst (`p > 0.985 && p.to >= 1`)
        const canvas = game.canvas;
        const viewportH = canvas?.getBoundingClientRect().height || 720;
        if (this.tearInteraction.checkAutoBurst(this.motion, this.reducedMotion, viewportH)) {
            this.pendingJustBurst = !this.reducedMotion;
            if (this.reducedMotion) {
                this.packView.setPackVisible(false);
            }
            const burstStep = this.tearSequence.step(
                0,
                this.tearContour,
                dims,
                this.reducedMotion,
                this.pendingJustBurst,
            );
            if (!this.reducedMotion) {
                this.motion.enterBurstRecoil(burstStep.direction, pxToWorld);
            }
            this.pendingJustBurst = false;
            this.applyFrameToView(motionState, burstStep, dt);
            this.refreshUiLabels();
            return;
        }

        this.applyFrameToView(motionState, seqState, dt);

        // Periodic stats update (every ~0.4s)
        this.fpsFrames++;
        this.fpsAccumSec += dt;
        if (this.fpsAccumSec >= 0.4) {
            this.measuredFps = Math.round(this.fpsFrames / this.fpsAccumSec);
            this.measuredFrameMs = (this.fpsAccumSec / this.fpsFrames) * 1000;
            this.fpsFrames = 0;
            this.fpsAccumSec = 0;
            this.refreshStatsLabel();
        }
    }

    private applyFrameToView(
        motionState: ReturnType<PackMotionController['update']>,
        seqState: ReturnType<TearSequenceController['step']>,
        dt: number,
    ): void {
        if (!this.packView) return;

        this.packView.setPackVisible(seqState.packVisible);
        this.packView.applyMotionState(motionState, seqState.packFallOffsetY);
        this.packView.applyMascotFeedback(dt, this.tearInteraction.getFeedback(), this.reducedMotion);

        this.packView.updateTearFrame(
            this.tearContour,
            seqState,
            this.sliceCount,
            this.curlMode,
            this.stripInspectMode,
            this.reducedMotion ? 0 : 1,
            this.tearDirty,
        );
        this.tearDirty = false;

        this.lastPoseEuler = motionState.eulerDeg;
        this.lastPackPos = motionState.position;
        this.lastPupilOffset = motionState.pupilOffset;
        this.lastEyeScaleY = motionState.eyeScaleY;
        this.lastVerticalTugCss = motionState.verticalTugCss;
        this.lastPackScale = motionState.scale;
        this.lastStripPos = seqState.stripPosition;
        this.lastPackFallOffsetY = seqState.packFallOffsetY;
        this.lastPackVisible = seqState.packVisible;

        if (this.shadowNode) {
            this.shadowNode.active = seqState.groundShadowAlpha > 0.01 && seqState.packVisible;
            this.tmpPos.set(motionState.position[0], -1.14, -0.02);
            this.shadowNode.setPosition(this.tmpPos);
            const s = 1 - motionState.position[1] * 0.35;
            this.tmpScale.set(s, s, 1);
            this.shadowNode.setScale(this.tmpScale);
            if (this.shadowMat) {
                this.tmpShadowColor.a = Math.round(255 * seqState.groundShadowAlpha);
                this.shadowMat.setProperty('mainColor', this.tmpShadowColor);
            }
        }

        if (this.hitAreaDebugVisible) {
            this.renderHitAreaDebugOverlay();
        }
    }

    private loadAssetsAndBuildPack(sceneRoot: Node): void {
        let foilEffect: EffectAsset | null = null;
        let mascotEffect: EffectAsset | null = null;
        let lipEffect: EffectAsset | null = null;
        let mascotTexture: Texture2D | null = null;

        const tryAssemble = () => {
            if (!foilEffect || !mascotEffect || !lipEffect || !mascotTexture || this.packView) return;
            const packParent = sceneRoot.getChildByName('PackRootAnchor') ?? sceneRoot;
            this.packView = new PackView(packParent, {
                foilEffect,
                mascotEffect,
                lipEffect,
                mascotTexture,
            });
            this.motion.triggerIntro(this.reducedMotion);
            this.syncTearImmediate(true);
            this.refreshUiLabels();
            this.refreshStatsLabel();
        };

        resources.load('effects/pouch-foil', EffectAsset, (err, asset) => {
            if (err) {
                console.error('Failed to load effects/pouch-foil:', err);
                return;
            }
            foilEffect = asset;
            tryAssemble();
        });

        resources.load('effects/pouch-mascot', EffectAsset, (err, asset) => {
            if (err) {
                console.error('Failed to load effects/pouch-mascot:', err);
                return;
            }
            mascotEffect = asset;
            tryAssemble();
        });

        resources.load('effects/pouch-tear-lip', EffectAsset, (err, asset) => {
            if (err) {
                console.error('Failed to load effects/pouch-tear-lip:', err);
                return;
            }
            lipEffect = asset;
            tryAssemble();
        });

        resources.load('textures/mascot/texture', Texture2D, (err, asset) => {
            if (err) {
                console.error('Failed to load textures/mascot/texture:', err);
                return;
            }
            mascotTexture = asset;
            tryAssemble();
        });
    }

    private buildStageBackdrop(stageNode: Node): void {
        this.darkBackdropTex = this.createBackdropTexture('dark');
        this.lightBackdropTex = this.createBackdropTexture('day');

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
        this.backdropMat.initialize({
            effectName: 'builtin-unlit',
            defines: { USE_TEXTURE: true },
        });
        this.backdropMat.setProperty('mainTexture', this.darkBackdropTex);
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
                -0.8, 0, -0.22,
                -0.8, 0, +0.22,
                +0.8, 0, +0.22,
                +0.8, 0, -0.22,
            ],
            normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
            uvs: [0, 0, 0, 1, 1, 1, 1, 0],
            indices: [0, 1, 2, 0, 2, 3],
            minPos: new Vec3(-0.8, -0.01, -0.22),
            maxPos: new Vec3(0.8, 0.01, 0.22),
        });
        this.shadowMat = new Material();
        this.shadowMat.initialize({
            effectName: 'builtin-unlit',
            technique: 1,
            defines: { USE_TEXTURE: true },
        });
        this.shadowMat.setProperty('mainTexture', this.shadowTex);
        this.shadowMat.setProperty('mainColor', Color.WHITE);

        this.shadowNode = new Node('GroundShadow');
        this.shadowNode.parent = stageNode;
        this.shadowNode.setPosition(0, -1.14, -0.02);
        const mr = this.shadowNode.addComponent(MeshRenderer);
        mr.mesh = this.shadowMesh;
        mr.setSharedMaterial(this.shadowMat, 0);
        mr.shadowCastingMode = 0;
        mr.receiveShadow = 0;
    }

    private createBackdropTexture(mode: StageLightMode): Texture2D {
        const w = 512;
        const h = 512;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d')!;

        if (mode === 'dark') {
            ctx.fillStyle = '#070b09';
            ctx.fillRect(0, 0, w, h);

            const glow = ctx.createRadialGradient(w * 0.5, h * 0.44, 10, w * 0.5, h * 0.44, w * 0.52);
            glow.addColorStop(0, 'rgba(130, 185, 160, 0.22)');
            glow.addColorStop(0.5, 'rgba(30, 62, 48, 0.14)');
            glow.addColorStop(1, 'rgba(7, 11, 9, 0)');
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, w, h);

            const spot = ctx.createLinearGradient(0, 0, 0, h * 0.72);
            spot.addColorStop(0, 'rgba(220, 245, 232, 0.18)');
            spot.addColorStop(1, 'rgba(220, 245, 232, 0)');
            ctx.fillStyle = spot;
            ctx.beginPath();
            ctx.moveTo(w * 0.46, 0);
            ctx.lineTo(w * 0.54, 0);
            ctx.lineTo(w * 0.76, h * 0.72);
            ctx.lineTo(w * 0.24, h * 0.72);
            ctx.closePath();
            ctx.fill();
        } else {
            ctx.fillStyle = '#edf0ee';
            ctx.fillRect(0, 0, w, h);

            const glow = ctx.createRadialGradient(w * 0.5, h * 0.36, 12, w * 0.5, h * 0.36, w * 0.62);
            glow.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
            glow.addColorStop(0.65, 'rgba(235, 239, 236, 0.45)');
            glow.addColorStop(1, 'rgba(210, 216, 212, 0.85)');
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, w, h);
        }

        ctx.fillStyle = mode === 'dark' ? 'rgba(255, 255, 255, 0.024)' : 'rgba(20, 32, 26, 0.03)';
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

    private bindWebInputs(): void {
        const canvas = game.canvas;
        if (!canvas || this.canvasListenersBound) return;
        this.canvasListenersBound = true;
        canvas.style.touchAction = 'none';
        if (canvas.tabIndex < 0) canvas.tabIndex = 0;

        canvas.addEventListener('pointerdown', this.onCanvasPointerDown);
        canvas.addEventListener('lostpointercapture', this.onLostPointerCapture);
        canvas.addEventListener('keydown', this.onCanvasKeyDown);
        window.addEventListener('pointermove', this.onWindowPointerMove);
        window.addEventListener('pointerup', this.onWindowPointerUp);
        window.addEventListener('pointercancel', this.onWindowPointerCancel);
        window.addEventListener('blur', this.onWindowBlur);
        document.documentElement?.addEventListener('pointerleave', this.onDocumentLeave);
    }

    private unbindWebInputs(): void {
        const canvas = game.canvas;
        if (canvas && this.canvasListenersBound) {
            canvas.removeEventListener('pointerdown', this.onCanvasPointerDown);
            canvas.removeEventListener('lostpointercapture', this.onLostPointerCapture);
            canvas.removeEventListener('keydown', this.onCanvasKeyDown);
        }
        if (this.canvasListenersBound) {
            window.removeEventListener('pointermove', this.onWindowPointerMove);
            window.removeEventListener('pointerup', this.onWindowPointerUp);
            window.removeEventListener('pointercancel', this.onWindowPointerCancel);
            window.removeEventListener('blur', this.onWindowBlur);
            document.documentElement?.removeEventListener('pointerleave', this.onDocumentLeave);
            this.canvasListenersBound = false;
        }
    }

    private readonly onCanvasPointerDown = (e: PointerEvent): void => {
        this.updatePointerFromClient(e.clientX, e.clientY);
        if (e.button !== 0) return;
        if (this.isClientPointOverUi(e.clientX, e.clientY)) return;

        const hit = this.hitTestPack(e.clientX, e.clientY);
        const accepted = this.tearInteraction.onPointerDown(
            {
                pointerId: e.pointerId,
                clientX: e.clientX,
                clientY: e.clientY,
                button: e.button,
                pointerType: e.pointerType,
            },
            this.motion,
            hit,
        );
        if (accepted) {
            this.tearSequence.cancelAutoDemo();
            try {
                game.canvas?.setPointerCapture(e.pointerId);
            } catch {}
        }
    };

    private readonly onWindowPointerMove = (e: PointerEvent): void => {
        this.updatePointerFromClient(e.clientX, e.clientY);
        if (!this.tearInteraction.isDragging() && !this.tearInteraction.hasTrackedPointer(e.pointerId)) {
            return;
        }
        const { packWidthCss, packHeightCss } = this.getPackLayoutCssMetrics();
        const updated = this.tearInteraction.onPointerMove(
            {
                pointerId: e.pointerId,
                clientX: e.clientX,
                clientY: e.clientY,
                buttons: e.buttons,
                pointerType: e.pointerType,
            },
            this.motion,
            this.tearContour,
            packWidthCss,
            packHeightCss,
        );
        if (updated) {
            this.tearDirty = true;
            this.refreshHintLabel();
        }
    };

    private readonly onWindowPointerUp = (e: PointerEvent): void => {
        const endHit = !this.isClientPointOverUi(e.clientX, e.clientY) && this.hitTestPack(e.clientX, e.clientY);
        const ended = this.tearInteraction.endDrag(e.pointerId, 'up', this.motion, endHit);
        try {
            if (game.canvas?.hasPointerCapture?.(e.pointerId)) {
                game.canvas.releasePointerCapture(e.pointerId);
            }
        } catch {}
        if (ended) {
            this.tearDirty = true;
            this.refreshHintLabel();
        }
    };

    private readonly onWindowPointerCancel = (e: PointerEvent): void => {
        if (this.tearInteraction.endDrag(e.pointerId, 'cancel', this.motion, false)) {
            this.tearDirty = true;
            this.refreshHintLabel();
        }
    };

    private readonly onLostPointerCapture = (e: PointerEvent): void => {
        if (this.tearInteraction.endDrag(e.pointerId, 'lostcapture', this.motion, false)) {
            this.tearDirty = true;
            this.refreshHintLabel();
        }
    };

    private readonly onWindowBlur = (): void => {
        this.pointer.inside = false;
        if (this.tearInteraction.endDrag(undefined, 'blur', this.motion, false)) {
            this.tearDirty = true;
            this.refreshHintLabel();
        }
    };

    private readonly onDocumentLeave = (): void => {
        this.pointer.inside = false;
    };

    private readonly onCanvasKeyDown = (e: KeyboardEvent): void => {
        if (e.repeat) return;
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (this.motion.getStageState() !== 'idle') return;
        e.preventDefault();
        if (this.tearInteraction.onKeyboardActivate(this.motion)) {
            this.refreshHintLabel();
        }
    };

    private getPackLayoutCssMetrics(): {
        rectLeft: number;
        rectTop: number;
        rectWidth: number;
        rectHeight: number;
        visibleWorldH: number;
        pxToWorld: number;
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
        const dims = this.packView?.dims ?? DEFAULT_PACK_DIMENSIONS;
        const packHeightCss = dims.height / pxToWorld;
        const packWidthCss = packHeightCss * (dims.width / dims.height);
        return {
            rectLeft,
            rectTop,
            rectWidth,
            rectHeight,
            visibleWorldH,
            pxToWorld,
            packWidthCss,
            packHeightCss,
        };
    }

    private updatePointerFromClient(clientX: number, clientY: number): void {
        const m = this.getPackLayoutCssMetrics();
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

    /**
     * Strict 3D ray-plane hit test conforming to `FIX-02`:
     * zero extra padding (`padX = padTop = padBot = 0`), follows live 3D tilt/squeeze/position
     * via `packView.root.worldMatrix`, and excludes torn-away empty space above the cut curve.
     */
    private hitTestPack(clientX: number, clientY: number): boolean {
        if (!this.packView || !this.mainCamera || !this.lastPackVisible || this.motion.getStageState() === 'open') {
            return false;
        }
        const m = this.getPackLayoutCssMetrics();
        const u = (clientX - m.rectLeft) / m.rectWidth;
        const vTopDown = (clientY - m.rectTop) / m.rectHeight;
        if (u < 0 || u > 1 || vTopDown < 0 || vTopDown > 1) return false;

        const camW = this.mainCamera.camera?.width || m.rectWidth;
        const camH = this.mainCamera.camera?.height || m.rectHeight;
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

    private getPackGrabClientBounds(): {
        left: number;
        right: number;
        top: number;
        bottom: number;
        width: number;
        height: number;
        centerX: number;
        centerY: number;
    } | null {
        if (!this.packView || !this.mainCamera) return null;
        const m = this.getPackLayoutCssMetrics();
        const camW = this.mainCamera.camera?.width || m.rectWidth;
        const camH = this.mainCamera.camera?.height || m.rectHeight;
        const halfW = this.packView.dims.width * 0.5;
        const halfH = this.packView.dims.height * 0.5;
        const wm = this.packView.root.worldMatrix;

        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;

        const corners: ReadonlyArray<[number, number]> = [
            [-halfW, -halfH],
            [halfW, -halfH],
            [halfW, halfH],
            [-halfW, halfH],
        ];
        for (let i = 0; i < corners.length; i++) {
            this.tmpLocalCorner.set(corners[i][0], corners[i][1], 0);
            Vec3.transformMat4(this.tmpWorldCorner, this.tmpLocalCorner, wm);
            this.mainCamera.worldToScreen(this.tmpWorldCorner, this.tmpScreenPt);
            const cx = m.rectLeft + (this.tmpScreenPt.x / camW) * m.rectWidth;
            const cy = m.rectTop + (1 - this.tmpScreenPt.y / camH) * m.rectHeight;
            if (cx < minX) minX = cx;
            if (cx > maxX) maxX = cx;
            if (cy < minY) minY = cy;
            if (cy > maxY) maxY = cy;
        }

        this.packView.root.getWorldPosition(this.tmpWorldCenter);
        this.mainCamera.worldToScreen(this.tmpWorldCenter, this.tmpScreenPt);
        const centerX = m.rectLeft + (this.tmpScreenPt.x / camW) * m.rectWidth;
        const centerY = m.rectTop + (1 - this.tmpScreenPt.y / camH) * m.rectHeight;
        return {
            left: minX,
            right: maxX,
            top: minY,
            bottom: maxY,
            width: maxX - minX,
            height: maxY - minY,
            centerX,
            centerY,
        };
    }

    private buildUi(): void {
        const controls = new Node('PrototypeControls');
        controls.layer = Layers.Enum.UI_2D;
        controls.parent = this.node;
        controls.addComponent(UITransform).setContentSize(1280, 720);
        const ctrlWidget = controls.addComponent(Widget);
        ctrlWidget.isAlignTop = ctrlWidget.isAlignBottom = ctrlWidget.isAlignLeft = ctrlWidget.isAlignRight = true;
        ctrlWidget.top = ctrlWidget.bottom = ctrlWidget.left = ctrlWidget.right = 0;

        // Optional Debug hit-area polygon overlay (`FIX-02`, hidden by default)
        const hitOverlayNode = new Node('HitAreaDebugOverlay');
        hitOverlayNode.layer = Layers.Enum.UI_2D;
        hitOverlayNode.parent = controls;
        hitOverlayNode.addComponent(UITransform).setContentSize(1280, 720);
        this.hitAreaOverlayGfx = hitOverlayNode.addComponent(Graphics);
        hitOverlayNode.active = false;

        // Top-left header + live telemetry
        const topPanel = new Node('TopStatus');
        topPanel.layer = Layers.Enum.UI_2D;
        topPanel.parent = controls;
        topPanel.addComponent(UITransform).setContentSize(520, 64);
        const topW = topPanel.addComponent(Widget);
        topW.isAlignTop = true;
        topW.isAlignLeft = true;
        topW.top = 14;
        topW.left = 18;

        this.statusLabel = this.makeText(topPanel, 'Status', 'PRISM · Pack Prototype', 0, 14, 20, 'left');
        this.statsLabel = this.makeText(topPanel, 'Stats', 'FPS: --', 0, -16, 14, 'left');

        // Top-right compact actions for Formal Mode (New Pack & Debug panel toggle)
        const topActions = new Node('TopActions');
        topActions.layer = Layers.Enum.UI_2D;
        topActions.parent = controls;
        topActions.addComponent(UITransform).setContentSize(220, 42);
        const actionsW = topActions.addComponent(Widget);
        actionsW.isAlignTop = true;
        actionsW.isAlignRight = true;
        actionsW.top = 14;
        actionsW.right = 18;

        this.makeButton(topActions, 'NewPackTopBtn', -54, 0, 96, 32, 'New Pack', () => {
            this.resetTear();
        });
        const dbgBtn = this.makeButton(topActions, 'DebugToggleBtn', 54, 0, 96, 32, 'Debug: OFF', () => {
            this.setDebugPanelVisible(!this.debugPanelVisible);
        });
        this.debugToggleLabel = dbgBtn.label;

        // Concise Formal Mode operation hint at bottom
        const hintPanel = new Node('HintPanel');
        hintPanel.layer = Layers.Enum.UI_2D;
        hintPanel.parent = controls;
        hintPanel.addComponent(UITransform).setContentSize(540, 36);
        const hintW = hintPanel.addComponent(Widget);
        hintW.isAlignBottom = true;
        hintW.isAlignHorizontalCenter = true;
        hintW.bottom = 18;
        this.hintLabel = this.makeText(hintPanel, 'HintLabel', '按住卡包拖动撕开 · 点击直接拆封', 0, 0, 15, 'center');

        // Collapsible 4-row Debug Dock (hidden by default in Formal Mode per INT-10)
        const dock = new Node('ControlsDock');
        this.dockNode = dock;
        dock.layer = Layers.Enum.UI_2D;
        dock.parent = controls;
        dock.addComponent(UITransform).setContentSize(760, 176);
        const dockW = dock.addComponent(Widget);
        dockW.isAlignBottom = true;
        dockW.isAlignHorizontalCenter = true;
        dockW.bottom = 10;
        const canvasW = this.node.getComponent(UITransform)?.width || 1280;
        if (canvasW < 780) {
            const s = Math.max(0.46, (canvasW - 16) / 760);
            dock.setScale(s, s, 1);
        }

        // Row 1: 6 Themes
        const row1Y = 64;
        const themeSpacing = 98;
        const themeStartX = -((PACK_THEMES.length - 1) * themeSpacing) * 0.5;
        this.themeButtons = PACK_THEMES.map((t, idx) => {
            const btn = this.makeButton(dock, `Theme_${t.name}`, themeStartX + idx * themeSpacing, row1Y, 90, 32, t.name, () => {
                this.packView?.setTheme(idx);
                this.refreshUiLabels();
            });
            return { bg: btn.bg, label: btn.label };
        });
        const hitBoxBtn = this.makeButton(dock, 'HitBoxBtn', 338, row1Y, 74, 32, 'Hit: OFF', () => {
            this.setHitAreaDebugVisible(!this.hitAreaDebugVisible);
        });
        this.hitBoxBtnLabel = hitBoxBtn.label;

        // Row 2: God Pack, Stage Light, Replay Intro, Views, Reduced Motion
        const row2Y = 24;
        const godBtn = this.makeButton(dock, 'GodPackBtn', -265, row2Y, 96, 32, 'God: OFF', () => {
            if (!this.packView) return;
            this.packView.setGodPack(!this.packView.getGodPack());
            this.refreshUiLabels();
        });
        this.godBtnLabel = godBtn.label;

        const lightBtn = this.makeButton(dock, 'LightBtn', -162, row2Y, 96, 32, 'Stage: Dark', () => {
            this.setLightMode(this.lightMode === 'dark' ? 'day' : 'dark');
        });
        this.lightBtnLabel = lightBtn.label;

        this.makeButton(dock, 'IntroBtn', -62, row2Y, 90, 32, 'Intro', () => {
            this.resetTear();
        });

        const views: Array<{ mode: PackViewMode; label: string; x: number }> = [
            { mode: 'interactive', label: 'Free', x: 26 },
            { mode: 'front', label: 'Front', x: 96 },
            { mode: 'side', label: 'Side', x: 166 },
            { mode: 'back', label: 'Back', x: 236 },
        ];
        for (const v of views) {
            const b = this.makeButton(dock, `View_${v.mode}`, v.x, row2Y, 64, 32, v.label, () => {
                this.viewMode = v.mode;
                this.refreshUiLabels();
            });
            this.viewButtons.set(v.mode, b.bg);
        }

        const motionBtn = this.makeButton(dock, 'MotionBtn', 318, row2Y, 86, 32, 'Motion: Full', () => {
            this.reducedMotion = !this.reducedMotion;
            this.refreshUiLabels();
        });
        this.motionBtnLabel = motionBtn.label;

        // Row 3: Tear Geometry & Slice Controls
        const row3Y = -16;
        this.makeButton(dock, 'TearMinusBtn', -336, row3Y, 64, 32, 'Tear -', () => {
            this.stepTearProgress(-0.1);
        });
        this.makeButton(dock, 'TearPlusBtn', -266, row3Y, 64, 32, 'Tear +', () => {
            this.stepTearProgress(0.1);
        });

        const dirBtn = this.makeButton(dock, 'TearDirBtn', -182, row3Y, 92, 32, 'Dir: LTR', () => {
            this.tearInteraction.endDrag(undefined, 'reset', this.motion);
            this.tearSequence.setDirection(this.tearSequence.getDirection() === 1 ? -1 : 1);
            this.syncTearImmediate(true);
        });
        this.dirBtnLabel = dirBtn.label;

        const sliceBtn = this.makeButton(dock, 'SliceCountBtn', -84, row3Y, 92, 32, 'Slices: 12', () => {
            this.sliceCount = this.sliceCount === 12 ? 8 : 12;
            this.packView?.invalidateTearCache();
            this.syncTearImmediate(false);
        });
        this.sliceBtnLabel = sliceBtn.label;

        const curlModeBtn = this.makeButton(dock, 'CurlModeBtn', 14, row3Y, 92, 32, 'Mode: Curl', () => {
            this.curlMode = this.curlMode === 'curl' ? 'flat' : 'curl';
            this.syncTearImmediate(false);
        });
        this.curlModeBtnLabel = curlModeBtn.label;

        this.makeButton(dock, 'SteerMinusBtn', 104, row3Y, 76, 32, 'Steer -', () => {
            this.steerTear(-0.05);
        });
        this.makeButton(dock, 'SteerPlusBtn', 186, row3Y, 76, 32, 'Steer +', () => {
            this.steerTear(0.05);
        });
        this.makeButton(dock, 'NewLineBtn', 284, row3Y, 108, 32, 'NewLine', () => {
            this.regenerateTearLine();
        });

        // Row 4: Curl Demo, Pause, Pull/Breeze, Strip Offset, Finish & Reset
        const row4Y = -56;
        this.makeButton(dock, 'SlowDemoBtn', -306, row4Y, 84, 32, 'Slow', () => {
            this.tearInteraction.endDrag(undefined, 'reset', this.motion);
            this.packView?.setPackVisible(true);
            this.packView?.resetStripAttachment();
            this.tearSequence.startAutoDemo('slow');
            this.refreshUiLabels();
        });
        this.makeButton(dock, 'FastDemoBtn', -216, row4Y, 84, 32, 'Fast', () => {
            this.tearInteraction.endDrag(undefined, 'reset', this.motion);
            this.packView?.setPackVisible(true);
            this.packView?.resetStripAttachment();
            this.tearSequence.startAutoDemo('fast');
            this.refreshUiLabels();
        });

        const pauseBtn = this.makeButton(dock, 'PauseBtn', -122, row4Y, 92, 32, 'Pause', () => {
            this.tearSequence.setPaused(!this.tearSequence.isPaused());
            this.refreshUiLabels();
        });
        this.pauseBtnLabel = pauseBtn.label;

        const pullBtn = this.makeButton(dock, 'PullBtn', -22, row4Y, 96, 32, 'Pull: Off', () => {
            const nextPull = !this.tearSequence.getIsPulling();
            this.tearSequence.setPullState(nextPull);
            this.refreshUiLabels();
        });
        this.pullBtnLabel = pullBtn.label;

        const stripBtn = this.makeButton(dock, 'StripModeBtn', 82, row4Y, 96, 32, 'Strip: In', () => {
            this.stripInspectMode = this.stripInspectMode === 'in-place' ? 'separate' : 'in-place';
            this.syncTearImmediate(false);
        });
        this.stripBtnLabel = stripBtn.label;

        this.makeButton(dock, 'FinishBtn', 184, row4Y, 92, 32, 'Finish', () => {
            this.triggerFinishDemo();
        });

        this.makeButton(dock, 'ResetTearBtn', 288, row4Y, 96, 32, 'Reset', () => {
            this.resetTear();
        });

        this.setDebugPanelVisible(false);
    }

    private setDebugPanelVisible(visible: boolean): void {
        this.debugPanelVisible = visible;
        if (this.dockNode) {
            this.dockNode.active = visible;
        }
        this.refreshUiLabels();
    }

    private setHitAreaDebugVisible(visible: boolean): void {
        this.hitAreaDebugVisible = visible;
        if (this.hitAreaOverlayGfx) {
            this.hitAreaOverlayGfx.node.active = visible;
            if (!visible) {
                this.hitAreaOverlayGfx.clear();
            } else {
                this.renderHitAreaDebugOverlay();
            }
        }
        this.refreshUiLabels();
    }

    private projectLocalToUiXY(lx: number, ly: number, uiW: number, uiH: number, camW: number, camH: number): [number, number] {
        this.tmpLocalCorner.set(lx, ly, 0);
        Vec3.transformMat4(this.tmpWorldCorner, this.tmpLocalCorner, this.packView!.root.worldMatrix);
        this.mainCamera!.worldToScreen(this.tmpWorldCorner, this.tmpScreenPt);
        const u = this.tmpScreenPt.x / camW;
        const vBottomUp = this.tmpScreenPt.y / camH;
        return [(u - 0.5) * uiW, (vBottomUp - 0.5) * uiH];
    }

    private renderHitAreaDebugOverlay(): void {
        const gfx = this.hitAreaOverlayGfx;
        if (!gfx || !this.hitAreaDebugVisible) return;
        gfx.clear();
        if (!this.packView || !this.mainCamera || !this.lastPackVisible || this.motion.getStageState() === 'open') {
            return;
        }
        const uiTrans = this.node.getComponent(UITransform);
        const uiW = uiTrans?.width || 1280;
        const uiH = uiTrans?.height || 720;
        const rect = game.canvas?.getBoundingClientRect();
        const camW = this.mainCamera.camera?.width || rect?.width || 1280;
        const camH = this.mainCamera.camera?.height || rect?.height || 720;

        const w = this.packView.dims.width;
        const h = this.packView.dims.height;
        const halfW = w * 0.5;
        const halfH = h * 0.5;
        const p = Math.max(0, Math.min(1, this.tearSequence.p.x));
        const dir = this.tearSequence.getDirection();

        gfx.strokeColor = new Color(56, 255, 168, 230);
        gfx.fillColor = new Color(56, 255, 168, 36);
        gfx.lineWidth = 2.0;

        const [blX, blY] = this.projectLocalToUiXY(-halfW, -halfH, uiW, uiH, camW, camH);
        const [brX, brY] = this.projectLocalToUiXY(halfW, -halfH, uiW, uiH, camW, camH);
        gfx.moveTo(blX, blY);
        gfx.lineTo(brX, brY);

        if (p <= 1e-3) {
            const [trX, trY] = this.projectLocalToUiXY(halfW, halfH, uiW, uiH, camW, camH);
            const [tlX, tlY] = this.projectLocalToUiXY(-halfW, halfH, uiW, uiH, camW, camH);
            gfx.lineTo(trX, trY);
            gfx.lineTo(tlX, tlY);
        } else if (dir > 0) {
            const [trX, trY] = this.projectLocalToUiXY(halfW, halfH, uiW, uiH, camW, camH);
            const tipLocalX = -halfW + p * w;
            const [tipTopX, tipTopY] = this.projectLocalToUiXY(tipLocalX, halfH, uiW, uiH, camW, camH);
            gfx.lineTo(trX, trY);
            gfx.lineTo(tipTopX, tipTopY);
            const steps = 24;
            for (let i = 0; i <= steps; i++) {
                const u = p * (1 - i / steps);
                const vCut = Math.max(0.015, Math.min(0.985, tearYAt(this.tearContour, u * 100) / 100));
                const [cx, cy] = this.projectLocalToUiXY(-halfW + u * w, halfH - vCut * h, uiW, uiH, camW, camH);
                gfx.lineTo(cx, cy);
            }
        } else {
            const tipU = 1 - p;
            const steps = 24;
            for (let i = 0; i <= steps; i++) {
                const u = 1 - (i / steps) * p;
                const vCut = Math.max(0.015, Math.min(0.985, tearYAt(this.tearContour, u * 100) / 100));
                const [cx, cy] = this.projectLocalToUiXY(-halfW + u * w, halfH - vCut * h, uiW, uiH, camW, camH);
                gfx.lineTo(cx, cy);
            }
            const [tipTopX, tipTopY] = this.projectLocalToUiXY(-halfW + tipU * w, halfH, uiW, uiH, camW, camH);
            const [tlX, tlY] = this.projectLocalToUiXY(-halfW, halfH, uiW, uiH, camW, camH);
            gfx.lineTo(tipTopX, tipTopY);
            gfx.lineTo(tlX, tlY);
        }

        gfx.close();
        gfx.fill();
        gfx.stroke();
    }

    private setLightMode(mode: StageLightMode): void {
        this.lightMode = mode;
        if (this.backdropMat) {
            this.backdropMat.setProperty('mainTexture', mode === 'dark' ? this.darkBackdropTex : this.lightBackdropTex);
        }
        if (this.mainCamera) {
            this.mainCamera.clearColor = mode === 'dark' ? new Color(7, 11, 9, 255) : new Color(237, 240, 238, 255);
        }
        this.refreshUiLabels();
    }

    private refreshHintLabel(): void {
        if (!this.hintLabel) return;
        this.hintLabel.node.active = !this.debugPanelVisible;
        if (this.debugPanelVisible) return;

        const stage = this.motion.getStageState();
        const fb = this.tearInteraction.getFeedback();
        if (stage === 'open') {
            this.hintLabel.string = '卡包已拆封 · 点击右上角 New Pack 再开一包';
        } else if (fb.tearing || fb.autoCompleting) {
            this.hintLabel.string = '';
        } else if (this.tearSequence.p.to > 0) {
            this.hintLabel.string = '继续拖动或点击封口完成拆封';
        } else {
            this.hintLabel.string = '按住卡包拖动撕开 · 点击直接拆封';
        }
        this.hintLabel.color = this.lightMode === 'dark' ? new Color(210, 224, 216, 235) : new Color(36, 44, 40, 235);
    }

    private refreshUiLabels(): void {
        const isGod = this.packView?.getGodPack() ?? false;
        const theme = this.packView?.getTheme();
        const themeIdx = this.packView?.getThemeIndex() ?? 0;

        if (this.statusLabel && theme) {
            this.statusLabel.string = `PRISM · ${theme.name} (${theme.code})${isGod ? ' · GOD PACK' : ''}`;
            this.statusLabel.color = this.lightMode === 'dark' ? Color.WHITE : new Color(20, 24, 22, 255);
        }
        if (this.statsLabel) {
            this.statsLabel.color = this.lightMode === 'dark' ? new Color(200, 215, 206, 255) : new Color(64, 72, 68, 255);
        }
        if (this.debugToggleLabel) {
            this.debugToggleLabel.string = this.debugPanelVisible ? 'Debug: ON' : 'Debug: OFF';
        }
        if (this.godBtnLabel) {
            this.godBtnLabel.string = isGod ? 'God: ON' : 'God: OFF';
        }
        if (this.lightBtnLabel) {
            this.lightBtnLabel.string = this.lightMode === 'dark' ? 'Stage: Dark' : 'Stage: Light';
        }
        if (this.motionBtnLabel) {
            this.motionBtnLabel.string = this.reducedMotion ? 'Motion: Min' : 'Motion: Full';
        }
        if (this.dirBtnLabel) {
            this.dirBtnLabel.string = this.tearSequence.getDirection() === 1 ? 'Dir: LTR' : 'Dir: RTL';
        }
        if (this.sliceBtnLabel) {
            this.sliceBtnLabel.string = `Slices: ${this.sliceCount}`;
        }
        if (this.curlModeBtnLabel) {
            this.curlModeBtnLabel.string = this.curlMode === 'curl' ? 'Mode: Curl' : 'Mode: Flat';
        }
        if (this.pauseBtnLabel) {
            this.pauseBtnLabel.string = this.tearSequence.isPaused() ? 'Resume' : 'Pause';
        }
        if (this.pullBtnLabel) {
            this.pullBtnLabel.string = this.tearSequence.getIsPulling() ? 'Pull: ON' : 'Pull: Off';
        }
        if (this.stripBtnLabel) {
            this.stripBtnLabel.string = this.stripInspectMode === 'in-place' ? 'Strip: In' : 'Strip: Sep';
        }
        if (this.hitBoxBtnLabel) {
            this.hitBoxBtnLabel.string = this.hitAreaDebugVisible ? 'Hit: ON' : 'Hit: OFF';
        }

        for (let i = 0; i < this.themeButtons.length; i++) {
            const active = i === themeIdx && !isGod;
            this.paintButtonBg(this.themeButtons[i].bg, 90, 32, active);
        }
        for (const [mode, bg] of this.viewButtons.entries()) {
            this.paintButtonBg(bg, 64, 32, mode === this.viewMode);
        }
        this.refreshHintLabel();
    }

    private refreshStatsLabel(): void {
        if (!this.statsLabel) return;
        const drawCalls = director.root?.device?.numDrawCalls ?? 0;
        const meshCount = this.packView?.getMeshCount() ?? 0;
        const dyn = this.packView?.getDynamicStats();
        const pct = Math.round(this.tearSequence.p.x * 100);
        const dirTag = this.tearSequence.getDirection() === 1 ? 'LTR' : 'RTL';
        const meshMs = dyn ? dyn.meshUpdateMs.toFixed(1) : '0.0';
        const locked = dyn ? dyn.lockedSliceCount : 0;
        const stage = this.motion.getStageState().toUpperCase();
        this.statsLabel.string = `FPS: ${this.measuredFps} (${this.measuredFrameMs.toFixed(1)}ms) | DC: ${drawCalls} | M: ${meshCount} | ${stage} ${pct}% ${dirTag} S${this.sliceCount} L${locked} (${meshMs}ms)`;
    }

    private syncTearImmediate(forceRebuild = false): void {
        if (!this.packView) {
            this.refreshUiLabels();
            this.refreshStatsLabel();
            return;
        }
        const dims = this.packView.dims ?? DEFAULT_PACK_DIMENSIONS;
        const seqState = this.tearSequence.step(0, this.tearContour, dims, this.reducedMotion, false);
        this.packView.setPackVisible(seqState.packVisible);
        this.packView.updateTearFrame(
            this.tearContour,
            seqState,
            this.sliceCount,
            this.curlMode,
            this.stripInspectMode,
            this.reducedMotion ? 0 : 1,
            forceRebuild,
        );
        this.tearDirty = false;
        this.lastStripPos = seqState.stripPosition;
        this.lastPackFallOffsetY = seqState.packFallOffsetY;
        this.lastPackVisible = seqState.packVisible;
        this.refreshUiLabels();
        this.refreshStatsLabel();
    }

    private stepTearProgress(delta: number): void {
        if (this.tearSequence.isBurstActive()) return;
        this.tearInteraction.endDrag(undefined, 'reset', this.motion);
        const next = Math.max(0, Math.min(1, Number((this.tearSequence.p.to + delta).toFixed(2))));
        this.tearSequence.setProgress(next, false);
        this.syncTearImmediate(false);
    }

    private steerTear(slope: number): void {
        const p = Math.max(0.05, this.tearSequence.p.x);
        steerRemainingTear(this.tearContour, slope, p, this.tearSequence.getDirection());
        this.syncTearImmediate(true);
    }

    private regenerateTearLine(seed?: number): void {
        const rng = typeof seed === 'number' ? createMulberry32(seed) : undefined;
        this.tearContour = generateTearLine(rng);
        this.packView?.invalidateTearCache();
        this.syncTearImmediate(true);
    }

    private triggerFinishDemo(): boolean {
        if (!this.packView) return false;
        this.tearInteraction.endDrag(undefined, 'reset', this.motion);
        this.motion.setStageOpen();
        const canvasH = game.canvas?.getBoundingClientRect().height || 720;
        const fired = this.tearSequence.triggerFinish(this.reducedMotion, canvasH);
        if (fired) {
            this.pendingJustBurst = !this.reducedMotion;
            if (this.reducedMotion) {
                this.packView.setPackVisible(false);
            }
            this.syncTearImmediate(false);
        }
        return fired;
    }

    private resetTear(): void {
        this.pendingJustBurst = false;
        this.tearDirty = false;
        this.tearInteraction.reset();
        this.tearSequence.reset();
        this.motion.triggerIntro(this.reducedMotion);
        this.stripInspectMode = 'in-place';
        this.tearContour = generateTearLine();
        if (this.packView) {
            this.packView.setPackVisible(true);
            this.packView.resetStripAttachment();
            this.packView.resetMascotFeedback();
        }
        if (this.shadowNode) {
            this.shadowNode.active = true;
            if (this.shadowMat) {
                this.tmpShadowColor.a = 255;
                this.shadowMat.setProperty('mainColor', this.tmpShadowColor);
            }
        }
        this.syncTearImmediate(true);
    }

    private makeText(
        parent: Node,
        name: string,
        text: string,
        x: number,
        y: number,
        size: number,
        align: 'left' | 'center',
    ): Label {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.parent = parent;
        node.setPosition(x, y, 0);
        const ui = node.addComponent(UITransform);
        ui.setContentSize(520, size + 12);
        if (align === 'left') {
            ui.setAnchorPoint(0, 0.5);
            node.setPosition(-250, y, 0);
        }
        const label = node.addComponent(Label);
        label.string = text;
        label.fontSize = size;
        label.lineHeight = size + 6;
        label.horizontalAlign = align === 'left' ? Label.HorizontalAlign.LEFT : Label.HorizontalAlign.CENTER;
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
        const hook: DebugHook = {
            setTheme: (idx: number) => {
                this.packView?.setTheme(idx);
                this.refreshUiLabels();
            },
            setGodPack: (enabled: boolean) => {
                this.packView?.setGodPack(enabled);
                this.refreshUiLabels();
            },
            setLightMode: (mode: StageLightMode) => this.setLightMode(mode),
            setViewMode: (mode: PackViewMode) => {
                this.viewMode = mode;
                this.refreshUiLabels();
            },
            setReducedMotion: (enabled: boolean) => {
                this.reducedMotion = enabled;
                this.refreshUiLabels();
            },
            setDebugPanelVisible: (visible: boolean) => {
                this.setDebugPanelVisible(visible);
            },
            setHitAreaDebugVisible: (visible: boolean) => {
                this.setHitAreaDebugVisible(visible);
            },
            setOnPackOpened: (cb: (() => void) | null) => {
                this.externalOnPackOpened = cb;
            },
            getLastGestureRecord: () => this.tearInteraction.getLastGesture(),
            hitTestClientPoint: (clientX: number, clientY: number) => this.hitTestPack(clientX, clientY),
            getPackGrabClientBounds: () => this.getPackGrabClientBounds(),
            replayIntro: () => {
                this.viewMode = 'interactive';
                this.packView?.regenerateCreases();
                this.resetTear();
            },
            setPointerNormalized: (nx: number, ny: number, inside: boolean) => {
                this.pointer.nx = nx;
                this.pointer.ny = ny;
                const uiTrans = this.node.getComponent(UITransform);
                const w = uiTrans?.width || 1280;
                const h = uiTrans?.height || 720;
                const camZ = this.mainCamera?.node.position.z ?? 4.9;
                const fovRad = ((this.mainCamera?.fov ?? 45) * Math.PI) / 180;
                const visibleWorldH = 2 * camZ * Math.tan(fovRad * 0.5);
                const packH = this.packView?.dims.height ?? 2.0;
                const packScreenH = h * (packH / visibleWorldH);
                this.pointer.relX = (nx * w * 0.5) / packScreenH;
                this.pointer.relY = (ny * h * 0.5) / packScreenH;
                this.pointer.inside = inside;
            },
            setTearState: (progress: number, direction?: TearDirection, inspectMode?: StripInspectMode, instant = true) => {
                this.tearInteraction.endDrag(undefined, 'reset', this.motion);
                if (this.tearSequence.isBurstActive()) {
                    this.resetTear();
                }
                if (direction === 1 || direction === -1) {
                    this.tearSequence.setDirection(direction);
                }
                if (inspectMode === 'in-place' || inspectMode === 'separate') {
                    this.stripInspectMode = inspectMode;
                }
                this.tearSequence.setProgress(progress, instant);
                this.syncTearImmediate(false);
            },
            setSliceCount: (count: TearSliceCount) => {
                this.sliceCount = count === 8 ? 8 : 12;
                this.packView?.invalidateTearCache();
                this.syncTearImmediate(false);
            },
            setCurlMode: (mode: TearCurlMode) => {
                this.curlMode = mode === 'flat' ? 'flat' : 'curl';
                this.syncTearImmediate(false);
            },
            setPullState: (pulling: boolean, zDeg?: number, xDeg?: number) => {
                this.tearSequence.setPullState(pulling, zDeg, xDeg);
                this.refreshUiLabels();
            },
            startAutoDemo: (mode: 'slow' | 'fast') => {
                this.tearInteraction.endDrag(undefined, 'reset', this.motion);
                this.packView?.setPackVisible(true);
                this.packView?.resetStripAttachment();
                this.tearSequence.startAutoDemo(mode);
                this.refreshUiLabels();
            },
            setPaused: (paused: boolean) => {
                this.tearSequence.setPaused(paused);
                this.refreshUiLabels();
            },
            triggerFinish: () => this.triggerFinishDemo(),
            steerTear: (slope: number) => {
                this.steerTear(slope);
            },
            regenerateTearLine: (seed?: number) => {
                this.regenerateTearLine(seed);
            },
            resetTear: () => {
                this.resetTear();
            },
            getInteractionState: () => {
                const session = this.tearInteraction.getDragSession();
                return {
                    stageState: this.motion.getStageState(),
                    isDragging: this.tearInteraction.isDragging(),
                    dragMoved: this.tearInteraction.hasMovedDrag(),
                    pointerId: session ? session.pointerId : null,
                    pTo: Number(this.tearSequence.p.to.toFixed(5)),
                    pX: Number(this.tearSequence.p.x.toFixed(5)),
                    direction: this.tearSequence.getDirection(),
                    feedback: this.tearInteraction.getFeedback(),
                    squeezeX: Number(this.motion.squeezeSpring.x.toFixed(4)),
                    verticalTugCss: Number(this.lastVerticalTugCss.toFixed(2)),
                    packScale: this.lastPackScale,
                    debugPanelVisible: this.debugPanelVisible,
                    completeCount: this.tearSequence.getCompleteCount(),
                };
            },
            getStats: () => {
                const dyn = this.packView?.getDynamicStats();
                return {
                    fps: this.measuredFps,
                    avgFrameMs: Number(this.measuredFrameMs.toFixed(2)),
                    drawCalls: director.root?.device?.numDrawCalls ?? 0,
                    meshCount: this.packView?.getMeshCount() ?? 0,
                    theme: this.packView?.getTheme().name ?? 'NONE',
                    godPack: this.packView?.getGodPack() ?? false,
                    lightMode: this.lightMode,
                    viewMode: this.viewMode,
                    reducedMotion: this.reducedMotion,
                    stageState: this.motion.getStageState(),
                    eulerDeg: this.lastPoseEuler,
                    pupilOffset: this.lastPupilOffset,
                    eyeScaleY: this.lastEyeScaleY,
                    packScale: this.lastPackScale,
                    tearProgress: dyn?.tearProgress ?? this.tearSequence.p.x,
                    tearDirection: dyn?.tearDirection ?? this.tearSequence.getDirection(),
                    sliceCount: dyn?.sliceCount ?? this.sliceCount,
                    curlMode: dyn?.curlMode ?? this.curlMode,
                    stripInspectMode: dyn?.stripInspectMode ?? this.stripInspectMode,
                    meshUpdateMs: dyn?.meshUpdateMs ?? 0,
                    cpuGeomMs: dyn?.cpuGeomMs ?? 0,
                    gpuUploadMs: dyn?.gpuUploadMs ?? 0,
                    curlMatrixMs: dyn?.curlMatrixMs ?? 0,
                    uploadedMeshCount: dyn?.uploadedMeshCount ?? 0,
                    lockedSliceCount: dyn?.lockedSliceCount ?? 0,
                    visibleSliceCount: dyn?.visibleSliceCount ?? 0,
                    dynamicVertices: dyn?.totalVertices ?? 0,
                    dynamicIndices: dyn?.totalIndices ?? 0,
                    isFlying: this.tearSequence.isFlying(),
                    packVisible: this.lastPackVisible,
                    completeCount: this.tearSequence.getCompleteCount(),
                    packFallOffsetY: Number(this.lastPackFallOffsetY.toFixed(4)),
                    stripPosition: this.lastStripPos,
                    dragMoved: this.tearInteraction.hasMovedDrag(),
                    feedback: this.tearInteraction.getFeedback(),
                    debugPanelVisible: this.debugPanelVisible,
                };
            },
        };
        (globalThis as unknown as { __PRISM_PACK_DEBUG__?: DebugHook }).__PRISM_PACK_DEBUG__ = hook;
    }
}
