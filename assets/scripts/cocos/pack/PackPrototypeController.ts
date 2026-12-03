import {
    _decorator,
    Button,
    Camera,
    Color,
    Component,
    EffectAsset,
    EventMouse,
    EventTouch,
    Graphics,
    ImageAsset,
    Input,
    Label,
    Layers,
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
    input,
    resources,
    utils,
} from 'cc';
import {
    DEFAULT_PACK_DIMENSIONS,
} from '../../core/pack/PackGeometry';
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
} from '../../core/pack/TearGeometry';
import {
    ORIG_PACK_HEIGHT_PX,
    TearSequenceController,
} from '../../core/pack/TearSequenceController';
import { PackView, type StripInspectMode, type TearCurlMode } from './PackView';

function createMulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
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
    };
}

/**
 * Scene entry controller for `PackPrototype.scene`.
 * Manages procedural stage backdrop, ground shadow, mouse/touch tracking,
 * motion controller stepping, and compact prototype verification controls.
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

    private tearContour: TearContour97 = generateTearLine();
    private tearSequence = new TearSequenceController();
    private sliceCount: TearSliceCount = 12;
    private curlMode: TearCurlMode = 'curl';
    private stripInspectMode: StripInspectMode = 'in-place';
    private pendingJustBurst = false;
    private lastStripPos: [number, number, number] = [0, 0, 0];
    private lastPackFallOffsetY = 0;
    private lastPackVisible = true;
    private readonly tmpShadowColor = new Color(255, 255, 255, 255);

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

    private statsLabel: Label | null = null;
    private statusLabel: Label | null = null;
    private godBtnLabel: Label | null = null;
    private lightBtnLabel: Label | null = null;
    private motionBtnLabel: Label | null = null;
    private dirBtnLabel: Label | null = null;
    private sliceBtnLabel: Label | null = null;
    private curlModeBtnLabel: Label | null = null;
    private pauseBtnLabel: Label | null = null;
    private pullBtnLabel: Label | null = null;
    private stripBtnLabel: Label | null = null;
    private themeButtons: Array<{ bg: Graphics; label: Label }> = [];
    private viewButtons: Map<PackViewMode, Graphics> = new Map();

    private fpsFrames = 0;
    private fpsAccumSec = 0;
    private measuredFps = 60;
    private measuredFrameMs = 16.7;
    private lastPoseEuler: [number, number, number] = [0, 0, 0];
    private lastPackPos: [number, number, number] = [0, 0, 0];
    private lastPupilOffset: [number, number] = [0, 0];
    private lastEyeScaleY = 1;

    start(): void {
        const isCoarsePointer =
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(pointer: coarse)').matches;
        this.sliceCount = isCoarsePointer ? 8 : 12;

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
        this.buildDebugUi();
        this.bindInputs();
        this.loadAssetsAndBuildPack(scene ?? this.node);
        this.registerDebugHook();
    }

    onDestroy(): void {
        input.off(Input.EventType.MOUSE_MOVE, this.onMouseMove, this);
        input.off(Input.EventType.TOUCH_START, this.onTouchActive, this);
        input.off(Input.EventType.TOUCH_MOVE, this.onTouchActive, this);
        input.off(Input.EventType.TOUCH_END, this.onTouchEnd, this);
        input.off(Input.EventType.TOUCH_CANCEL, this.onTouchEnd, this);
        game.canvas?.removeEventListener('mouseleave', this.onCanvasLeave);

        this.packView?.destroy();
        this.shadowMesh?.destroy();
        this.shadowMat?.destroy();
        this.shadowTex?.destroy();
        this.backdropMesh?.destroy();
        this.backdropMat?.destroy();
        this.darkBackdropTex?.destroy();
        this.lightBackdropTex?.destroy();
    }

    update(dt: number): void {
        if (!this.packView) return;

        const dims = this.packView.dims ?? DEFAULT_PACK_DIMENSIONS;
        const seqState = this.tearSequence.step(
            dt,
            this.tearContour,
            dims,
            this.reducedMotion,
            this.pendingJustBurst,
        );
        this.pendingJustBurst = false;

        if (seqState.justBurst && !this.reducedMotion) {
            this.motion.enterBurstRecoil(seqState.direction, dims.height / ORIG_PACK_HEIGHT_PX);
        } else if (seqState.packKickDyWorld !== 0 || seqState.packKickDrzCocosDeg !== 0) {
            this.motion.applyTearKick(seqState.packKickDyWorld, seqState.packKickDrzCocosDeg);
        }
        if (seqState.packFalling) {
            this.motion.setBurstFallRotation(seqState.direction);
        }

        const state = this.motion.update(
            dt,
            this.pointer,
            this.viewMode,
            this.reducedMotion,
            seqState.isBurstActive,
        );

        this.packView.setPackVisible(seqState.packVisible);
        this.packView.applyMotionState(state, seqState.packFallOffsetY);
        this.packView.updateTearFrame(
            this.tearContour,
            seqState,
            this.sliceCount,
            this.curlMode,
            this.stripInspectMode,
            this.reducedMotion ? 0 : 1,
        );

        this.lastPoseEuler = state.eulerDeg;
        this.lastPackPos = state.position;
        this.lastPupilOffset = state.pupilOffset;
        this.lastEyeScaleY = state.eyeScaleY;
        this.lastStripPos = seqState.stripPosition;
        this.lastPackFallOffsetY = seqState.packFallOffsetY;
        this.lastPackVisible = seqState.packVisible;

        // Ground shadow follows pack horizontal drift, hover scale & post-burst fade (`main.js:2203-2209`)
        if (this.shadowNode) {
            this.shadowNode.active = seqState.groundShadowAlpha > 0.01 && seqState.packVisible;
            this.tmpPos.set(state.position[0], -1.14, -0.02);
            this.shadowNode.setPosition(this.tmpPos);
            const s = 1 - state.position[1] * 0.35;
            this.tmpScale.set(s, s, 1);
            this.shadowNode.setScale(this.tmpScale);
            if (this.shadowMat) {
                this.tmpShadowColor.a = Math.round(255 * seqState.groundShadowAlpha);
                this.shadowMat.setProperty('mainColor', this.tmpShadowColor);
            }
        }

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
        // Simple self-made dark & light backdrop textures rendered behind the 3D pack (`z = -5`)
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

        // 3D MainCamera renders first (clearing color & depth), UI Canvas Camera renders on top (depth only)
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

        // Ground shadow mesh in 3D Stage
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
            technique: 1, // transparent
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

            // Soft radial studio glow
            const glow = ctx.createRadialGradient(w * 0.5, h * 0.44, 10, w * 0.5, h * 0.44, w * 0.52);
            glow.addColorStop(0, 'rgba(130, 185, 160, 0.22)');
            glow.addColorStop(0.5, 'rgba(30, 62, 48, 0.14)');
            glow.addColorStop(1, 'rgba(7, 11, 9, 0)');
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, w, h);

            // Overhead spotlight cone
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

        // Subtle architectural vertical ribs (simple procedural placeholder)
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

    private bindInputs(): void {
        input.on(Input.EventType.MOUSE_MOVE, this.onMouseMove, this);
        input.on(Input.EventType.TOUCH_START, this.onTouchActive, this);
        input.on(Input.EventType.TOUCH_MOVE, this.onTouchActive, this);
        input.on(Input.EventType.TOUCH_END, this.onTouchEnd, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.onTouchEnd, this);
        game.canvas?.addEventListener('mouseleave', this.onCanvasLeave);
    }

    private readonly onCanvasLeave = (): void => {
        this.pointer.inside = false;
    };

    private onMouseMove(event: EventMouse): void {
        event.getUILocation(this.tmpVec2);
        this.updatePointerFromUiLocation(this.tmpVec2.x, this.tmpVec2.y);
    }

    private onTouchActive(event: EventTouch): void {
        event.getUILocation(this.tmpVec2);
        this.updatePointerFromUiLocation(this.tmpVec2.x, this.tmpVec2.y);
    }

    private onTouchEnd(): void {
        this.pointer.inside = false;
    }

    private updatePointerFromUiLocation(uiX: number, uiY: number): void {
        const uiTrans = this.node.getComponent(UITransform);
        const w = uiTrans?.width || 1280;
        const h = uiTrans?.height || 720;
        const nx = (uiX / w) * 2 - 1;
        // Cocos UI Y is bottom-up; CSS ny is top-down (-1 at top, +1 at bottom)
        const ny = 1 - (uiY / h) * 2;

        // Compute offset relative to actual screen-projected pack center in pack-height units (`main.js:2057-2058`)
        const camZ = this.mainCamera?.node.position.z ?? 4.9;
        const camY = this.mainCamera?.node.position.y ?? -0.06;
        const fovRad = ((this.mainCamera?.fov ?? 45) * Math.PI) / 180;
        const visibleWorldH = 2 * camZ * Math.tan(fovRad * 0.5);
        const packH = this.packView?.dims.height ?? 2.0;
        const packScreenH = h * (packH / visibleWorldH);
        const pixelsPerUnit = h / visibleWorldH;
        const packCenterUiX = w * 0.5 + this.lastPackPos[0] * pixelsPerUnit;
        const packCenterUiY = h * 0.5 + (this.lastPackPos[1] - camY) * pixelsPerUnit + packScreenH * 0.02;

        this.pointer.nx = nx;
        this.pointer.ny = ny;
        this.pointer.relX = (uiX - packCenterUiX) / packScreenH;
        // Cocos UI Y is bottom-up; relY uses CSS +down convention
        this.pointer.relY = (packCenterUiY - uiY) / packScreenH;
        this.pointer.inside = true;
    }

    private buildDebugUi(): void {
        const controls = new Node('PrototypeControls');
        controls.layer = Layers.Enum.UI_2D;
        controls.parent = this.node;
        const ctrlTrans = controls.addComponent(UITransform);
        ctrlTrans.setContentSize(1280, 720);
        const ctrlWidget = controls.addComponent(Widget);
        ctrlWidget.isAlignTop = ctrlWidget.isAlignBottom = ctrlWidget.isAlignLeft = ctrlWidget.isAlignRight = true;
        ctrlWidget.top = ctrlWidget.bottom = ctrlWidget.left = ctrlWidget.right = 0;

        // Top-left header + live baseline metrics
        const topPanel = new Node('TopStatus');
        topPanel.layer = Layers.Enum.UI_2D;
        topPanel.parent = controls;
        topPanel.addComponent(UITransform).setContentSize(520, 64);
        const topW = topPanel.addComponent(Widget);
        topW.isAlignTop = true;
        topW.isAlignLeft = true;
        topW.top = 14;
        topW.left = 18;

        this.statusLabel = this.makeText(topPanel, 'Status', 'PRISM · S2.1 Pack Prototype', 0, 14, 22, 'left');
        this.statsLabel = this.makeText(topPanel, 'Stats', 'FPS: -- | DC: --', 0, -16, 16, 'left');

        // Bottom dock (compact 4-row controls aligned safely for desktop & mobile viewports)
        const dock = new Node('ControlsDock');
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
            this.viewMode = 'interactive';
            this.packView?.regenerateCreases();
            this.motion.triggerIntro(this.reducedMotion);
            this.refreshUiLabels();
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

        // Row 3: S2.2.2 Tear Geometry & Slice Controls
        const row3Y = -16;
        this.makeButton(dock, 'TearMinusBtn', -336, row3Y, 64, 32, 'Tear -', () => {
            this.stepTearProgress(-0.1);
        });
        this.makeButton(dock, 'TearPlusBtn', -266, row3Y, 64, 32, 'Tear +', () => {
            this.stepTearProgress(0.1);
        });

        const dirBtn = this.makeButton(dock, 'TearDirBtn', -182, row3Y, 92, 32, 'Dir: LTR', () => {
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

        // Row 4: S2.2.2 Curl Demo, Pause, Pull/Breeze, Strip Offset, Finish & Reset
        const row4Y = -56;
        this.makeButton(dock, 'SlowDemoBtn', -306, row4Y, 84, 32, 'Slow', () => {
            this.packView?.setPackVisible(true);
            this.packView?.resetStripAttachment();
            this.tearSequence.startAutoDemo('slow');
            this.refreshUiLabels();
        });
        this.makeButton(dock, 'FastDemoBtn', -216, row4Y, 84, 32, 'Fast', () => {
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

        for (let i = 0; i < this.themeButtons.length; i++) {
            const active = i === themeIdx && !isGod;
            this.paintButtonBg(this.themeButtons[i].bg, 90, 32, active);
        }
        for (const [mode, bg] of this.viewButtons.entries()) {
            this.paintButtonBg(bg, 64, 32, mode === this.viewMode);
        }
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
        this.statsLabel.string = `FPS: ${this.measuredFps} (${this.measuredFrameMs.toFixed(1)}ms) | DC: ${drawCalls} | M: ${meshCount} | ${pct}% ${dirTag} S${this.sliceCount} L${locked} (${meshMs}ms)`;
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
        this.lastStripPos = seqState.stripPosition;
        this.lastPackFallOffsetY = seqState.packFallOffsetY;
        this.lastPackVisible = seqState.packVisible;
        this.refreshUiLabels();
        this.refreshStatsLabel();
    }

    private stepTearProgress(delta: number): void {
        if (this.tearSequence.isBurstActive()) return;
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
        const canvasH = this.node.getComponent(UITransform)?.height || 720;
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
        this.tearSequence.reset();
        this.motion.triggerIntro(true);
        this.stripInspectMode = 'in-place';
        this.tearContour = generateTearLine();
        if (this.packView) {
            this.packView.setPackVisible(true);
            this.packView.resetStripAttachment();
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
        ui.setContentSize(500, size + 12);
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
            replayIntro: () => {
                this.viewMode = 'interactive';
                this.packView?.regenerateCreases();
                this.motion.triggerIntro(this.reducedMotion);
                this.refreshUiLabels();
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
                };
            },
        };
        (globalThis as unknown as { __PRISM_PACK_DEBUG__?: DebugHook }).__PRISM_PACK_DEBUG__ = hook;
    }
}
