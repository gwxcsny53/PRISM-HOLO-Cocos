import { Color, EffectAsset, Material, Mesh, MeshRenderer, Node, Texture2D, Vec3, Vec4, utils } from 'cc';
import {
    DEFAULT_PACK_DIMENSIONS,
    type PackDimensions,
    getPillowSurfaceZ,
} from '../../core/pack/PackGeometry';
import type { PackMotionFrameState } from '../../core/pack/PackMotionController';
import {
    GOD_PACK_THEME,
    MASCOT_RIG_CONFIG,
    PACK_BRAND,
    PACK_THEMES,
    type PackBrandConfig,
    type PackTheme,
    hexToRgb01,
} from '../../core/pack/PackThemeData';
import {
    type TearCurlFrameState,
    type TearSliceCount,
    computeTearCurlState,
} from '../../core/pack/TearCurlController';
import {
    type TearContour97,
    type TearDirection,
    generateTearLine,
} from '../../core/pack/TearGeometry';
import type { MascotFeedbackFlags } from '../../core/pack/TearInteractionController';
import { buildTearBodyMeshes } from '../../core/pack/TearMeshBuilder';
import type { TearSequenceFrameState } from '../../core/pack/TearSequenceController';
import { setLayerRecursive } from '../opening/OpeningLayerUtils';
import { DynamicPackMesh } from './DynamicPackMesh';
import { PackPrintBuilder, type PackPrintStyleOptions } from './PackPrintBuilder';
import { TearStripView } from './TearStripView';

/**
 * Builds a single quad facing `+Z` using our unified UV convention:
 * U: 0 (left) -> 1 (right), V: 0 (top) -> 1 (bottom).
 */
function createUiUvQuadMesh(width: number, height: number): Mesh {
    const hw = width * 0.5;
    const hh = height * 0.5;
    return utils.MeshUtils.createMesh({
        positions: [
            -hw, +hh, 0, // top-left
            -hw, -hh, 0, // bottom-left
            +hw, -hh, 0, // bottom-right
            +hw, +hh, 0, // top-right
        ],
        normals: [
            0, 0, 1,
            0, 0, 1,
            0, 0, 1,
            0, 0, 1,
        ],
        uvs: [
            0, 0,
            0, 1,
            1, 1,
            1, 0,
        ],
        indices: [0, 1, 2, 0, 2, 3],
        minPos: new Vec3(-hw, -hh, -0.001),
        maxPos: new Vec3(hw, hh, 0.001),
    });
}

export type StripInspectMode = 'in-place' | 'separate';
export type TearCurlMode = 'curl' | 'flat';

export interface PackDynamicMeshStats {
    meshUpdateMs: number;
    cpuGeomMs: number;
    gpuUploadMs: number;
    curlMatrixMs: number;
    uploadedMeshCount: number;
    lockedSliceCount: number;
    visibleSliceCount: number;
    totalVertices: number;
    totalIndices: number;
    tearProgress: number;
    tearDirection: TearDirection;
    sliceCount: TearSliceCount;
    curlMode: TearCurlMode;
    stripInspectMode: StripInspectMode;
}

export interface PackMascotViewConfig {
    readonly mode: 'default' | 'custom' | 'hidden';
    readonly rigged: boolean;
    readonly rig: {
        readonly eyeLeft: { readonly x: number; readonly y: number; readonly size: number };
        readonly eyeRight: { readonly x: number; readonly y: number; readonly size: number };
        readonly mouth: { readonly x: number; readonly y: number; readonly width: number };
        readonly sweat: { readonly x: number; readonly y: number; readonly width: number };
    };
    readonly scale: number;
    readonly offsetX: number;
    readonly offsetY: number;
    readonly ouchTexture?: Texture2D | null;
}

export interface PackViewAssets {
    foilEffect: EffectAsset;
    mascotEffect: EffectAsset;
    lipEffect: EffectAsset;
    mascotTexture: Texture2D;
    brand?: PackBrandConfig;
    themes?: readonly PackTheme[];
    godPackTheme?: PackTheme;
    printStyle?: PackPrintStyleOptions;
    foilIntensity?: number;
    mascot?: PackMascotViewConfig;
    renderLayer?: number;
}

/**
 * Cocos 3D view for the booster pack: optimized lower-cached dynamic Body meshes,
 * 8/12-slice curled TearStripView with lock caching and fly-off detachment,
 * and single-quad shader-composited Mascot rig.
 */
export class PackView {
    public readonly root: Node;
    public readonly bodyRoot: Node;
    public readonly dims: PackDimensions = DEFAULT_PACK_DIMENSIONS;

    private frontMat: Material;
    private backMat: Material;
    private sideMat: Material;
    private mascotMat: Material;
    private lipMat: Material;

    private frontPrintTex: Texture2D;
    private backPrintTex: Texture2D;
    private creaseTex: Texture2D;
    private eyeTex: Texture2D;
    private mouthTex: Texture2D;
    private ouchTex: Texture2D;
    private ownsOuchTex = true;
    private sweatTex: Texture2D;

    private readonly mascotNode: Node;
    private readonly mascotBasePos = new Vec3();
    private readonly mascotBaseScale = 1;
    private readonly mascotMode: 'default' | 'custom' | 'hidden';
    private readonly mascotRigged: boolean;
    private mascotClockSec = 0;
    private ouchBlend = 0;
    private sweatBlend = 0;
    private mascotScaleX = 1;
    private mascotScaleY = 1;

    private readonly bodyFrontMesh: DynamicPackMesh;
    private readonly bodyBackMesh: DynamicPackMesh;
    private readonly bodySidesMesh: DynamicPackMesh;
    private readonly bodyLipFrontMesh: DynamicPackMesh;
    private readonly bodyLipBackMesh: DynamicPackMesh;
    private readonly bodyMeshes: DynamicPackMesh[] = [];

    private readonly tearStripView: TearStripView;
    private readonly createdMeshes: Mesh[] = [];

    // Scratch vectors to avoid per-frame object allocations
    private readonly tmpPos = new Vec3();
    private readonly tmpEuler = new Vec3();
    private readonly tmpScale = new Vec3(1, 1, 1);
    private readonly tmpFoilParams = new Vec4();
    private readonly tmpHueParams = new Vec4(0, 0.42, 0.04, 0);
    private readonly tmpExprParams = new Vec4(0, 0, 1, 0);
    private readonly tmpWinceParams = new Vec4(0, 0, 0, 0);
    private readonly tmpBaseColor = new Vec4();
    private readonly tmpHighlightColor = new Vec4();
    private readonly tmpShadowColor = new Vec4();
    private readonly tmpModeParams = new Vec4();
    private readonly tmpShadeParams = new Vec4(0, 0, 1, 0);
    private readonly tmpLipModeParams = new Vec4(0, 0, 0, 0);

    private readonly themeCatalog: readonly PackTheme[];
    private readonly godPackTheme: PackTheme;
    private readonly printStyle?: PackPrintStyleOptions;
    private readonly foilIntensity: number;
    private themeIndex = 2; // VIOLET default
    private isGodPack = false;
    private brandConfig: PackBrandConfig = PACK_BRAND;

    private tearContour: TearContour97 = generateTearLine();
    private lastContourRevision = -1;
    private tearProgress = 0;
    private tearDirection: TearDirection = 1;
    private sliceCount: TearSliceCount = 12;
    private curlMode: TearCurlMode = 'curl';
    private stripInspectMode: StripInspectMode = 'in-place';
    private glintX = 0;

    private lastBodyCpuMs = 0;
    private lastBodyGpuMs = 0;
    private lastBodyUploadedCount = 0;
    private lastCurlMatrixMs = 0;
    private totalBodyVertices = 0;
    private totalBodyIndices = 0;

    constructor(parent: Node, assets: PackViewAssets) {
        this.root = new Node('PackRoot');
        this.root.parent = parent;
        this.bodyRoot = new Node('PackBodyRoot');
        this.bodyRoot.parent = this.root;
        if (assets.brand) {
            this.brandConfig = assets.brand;
        }
        this.themeCatalog = assets.themes && assets.themes.length > 0 ? assets.themes : PACK_THEMES;
        this.godPackTheme = assets.godPackTheme ?? GOD_PACK_THEME;
        this.printStyle = assets.printStyle
            ? {
                  ...assets.printStyle,
                  crimpRatio: assets.printStyle.crimpRatio ?? this.dims.crimpRatio,
                  godPackTheme: assets.godPackTheme ?? GOD_PACK_THEME,
              }
            : assets.godPackTheme
              ? { godPackTheme: assets.godPackTheme }
              : undefined;
        this.foilIntensity = assets.foilIntensity ?? 1;
        this.mascotMode = assets.mascot?.mode ?? 'default';
        this.mascotRigged = this.mascotMode === 'hidden' ? false : (assets.mascot?.rigged ?? true);
        this.mascotBaseScale = assets.mascot?.scale ?? 1;

        const defaultIdx = this.themeCatalog.findIndex((t) => t.code.toUpperCase() === 'VLT-03');
        this.themeIndex = defaultIdx >= 0 ? defaultIdx : Math.min(2, this.themeCatalog.length - 1);

        const rigCfg = assets.mascot?.rig ?? MASCOT_RIG_CONFIG;

        // Pre-bake per-pack textures once (never per frame)
        this.creaseTex = PackPrintBuilder.buildCreaseMap();
        this.eyeTex = PackPrintBuilder.buildEyeTexture();
        this.mouthTex = PackPrintBuilder.buildMouthTexture();
        if (assets.mascot?.ouchTexture && assets.mascot.ouchTexture.isValid) {
            this.ouchTex = assets.mascot.ouchTexture;
            this.ownsOuchTex = false;
        } else {
            this.ouchTex = PackPrintBuilder.buildOuchTexture(rigCfg);
            this.ownsOuchTex = true;
        }
        this.sweatTex = PackPrintBuilder.buildSweatTexture();
        const initTheme = this.themeCatalog[this.themeIndex];
        this.frontPrintTex = PackPrintBuilder.buildFrontPrint(
            initTheme,
            this.isGodPack,
            undefined,
            this.brandConfig,
            this.printStyle,
        );
        this.backPrintTex = PackPrintBuilder.buildBackPrint(
            this.isGodPack,
            undefined,
            this.brandConfig,
            this.printStyle,
        );

        // Initialize materials
        this.frontMat = this.createFoilMaterial(assets.foilEffect, false, false, this.frontPrintTex);
        this.backMat = this.createFoilMaterial(assets.foilEffect, true, false, this.backPrintTex);
        this.sideMat = this.createFoilMaterial(assets.foilEffect, false, true, this.frontPrintTex);
        this.mascotMat = this.createCompositeMascotMaterial(assets.mascotEffect, assets.mascotTexture, rigCfg);
        this.lipMat = this.createLipMaterial(assets.lipEffect);

        // Build pre-allocated dynamic meshes for Pouch Body (vertex reuse cuts peak verts to ~2.5k)
        this.bodyFrontMesh = new DynamicPackMesh(this.bodyRoot, 'BodyFront', this.frontMat, 8192, 24000);
        this.bodyBackMesh = new DynamicPackMesh(this.bodyRoot, 'BodyBack', this.backMat, 8192, 24000);
        this.bodySidesMesh = new DynamicPackMesh(this.bodyRoot, 'BodySides', this.sideMat, 2048, 8192);
        this.bodyLipFrontMesh = new DynamicPackMesh(this.bodyRoot, 'BodyLipFront', this.lipMat, 1200, 3000);
        this.bodyLipBackMesh = new DynamicPackMesh(this.bodyRoot, 'BodyLipBack', this.lipMat, 1200, 3000);

        this.bodyMeshes.push(
            this.bodyFrontMesh,
            this.bodyBackMesh,
            this.bodySidesMesh,
            this.bodyLipFrontMesh,
            this.bodyLipBackMesh,
        );

        // Build 12-slice pooled tear strip view (kept under PackRoot to preserve original fly-off screen trajectory)
        this.tearStripView = new TearStripView(this.root, parent, {
            foilEffect: assets.foilEffect,
            lipEffect: assets.lipEffect,
            creaseTex: this.creaseTex,
            frontPrintTex: this.frontPrintTex,
            crimpRatio: this.dims.crimpRatio,
            renderLayer: assets.renderLayer,
        });

        // Build single composite mascot quad on the front face (`styles.css:839-883`)
        const mascotSize = this.dims.width * 0.78;
        const offsetXWorld = (assets.mascot?.offsetX ?? 0) * this.dims.width;
        const offsetYWorld = (assets.mascot?.offsetY ?? 0) * this.dims.height;
        const mascotCenterY = (0.5 - (0.295 + (0.78 * 0.69) * 0.5)) * this.dims.height + offsetYWorld;
        const surfaceZ = getPillowSurfaceZ(0.5, 0.564, this.dims);
        this.mascotNode = new Node('MascotQuad');
        this.mascotNode.parent = this.bodyRoot;
        this.mascotBasePos.set(offsetXWorld, mascotCenterY, surfaceZ + 0.012);
        this.mascotNode.setPosition(this.mascotBasePos);
        this.mascotNode.setScale(this.mascotBaseScale, this.mascotBaseScale, 1);
        this.mascotNode.active = this.mascotMode !== 'hidden';

        const mascotQuad = createUiUvQuadMesh(mascotSize, mascotSize);
        this.createdMeshes.push(mascotQuad);
        this.addQuadRenderer(this.mascotNode, mascotQuad, this.mascotMat);

        this.syncThemeAndPrint(false);
        if (assets.renderLayer !== undefined) {
            setLayerRecursive(this.root, assets.renderLayer);
        }
    }

    public setBrandConfig(brand: PackBrandConfig): void {
        if (this.brandConfig === brand) return;
        this.brandConfig = brand;
        this.syncThemeAndPrint(true);
    }

    public setTheme(index: number): void {
        const clamped = ((index % this.themeCatalog.length) + this.themeCatalog.length) % this.themeCatalog.length;
        if (clamped === this.themeIndex) return;
        this.themeIndex = clamped;
        this.syncThemeAndPrint(true);
    }

    public getTheme(): PackTheme {
        return this.isGodPack ? this.godPackTheme : this.themeCatalog[this.themeIndex];
    }

    public getThemeIndex(): number {
        return this.themeIndex;
    }

    public setGodPack(enabled: boolean): void {
        if (this.isGodPack === enabled) return;
        this.isGodPack = enabled;
        this.syncThemeAndPrint(true);
    }

    public getGodPack(): boolean {
        return this.isGodPack;
    }

    public regenerateCreases(): void {
        PackPrintBuilder.buildCreaseMap(this.creaseTex);
        this.frontMat.setProperty('creaseMap', this.creaseTex);
        this.backMat.setProperty('creaseMap', this.creaseTex);
    }

    public setPackVisible(visible: boolean): void {
        this.bodyRoot.active = visible;
    }

    public detachStripForFlight(): void {
        this.tearStripView.detachForFlight();
    }

    public resetStripAttachment(): void {
        this.tearStripView.resetAttachment();
        this.lastContourRevision = -1;
        this.tearProgress = -1;
    }

    public invalidateTearCache(): void {
        this.tearStripView.invalidateCache();
        this.lastContourRevision = -1;
        this.tearProgress = -1;
    }

    /**
     * Updates dynamic body meshes (only when `contour`/`revision`/`progress`/`direction` changes),
     * computes continuous cumulative 8/12-slice hinge curl matrices, and drives `TearStripView`.
     */
    public updateTearFrame(
        contour: TearContour97,
        seqState: TearSequenceFrameState,
        sliceCount: TearSliceCount,
        curlMode: TearCurlMode,
        inspectMode: StripInspectMode,
        motionScale = 1,
        forceRebuild = false,
    ): TearCurlFrameState {
        const p = seqState.progress;
        const dir = seqState.direction;

        this.sliceCount = sliceCount;
        this.curlMode = curlMode;
        this.stripInspectMode = inspectMode;

        const bodyChanged =
            forceRebuild ||
            contour !== this.tearContour ||
            contour.revision !== this.lastContourRevision ||
            Math.abs(p - this.tearProgress) > 1e-7 ||
            dir !== this.tearDirection;

        if (bodyChanged) {
            this.rebuildBodyMeshes(contour, p, dir);
        } else {
            this.lastBodyCpuMs = 0;
            this.lastBodyGpuMs = 0;
            this.lastBodyUploadedCount = 0;
        }

        const tCurl0 = performance.now();
        const curlState = computeTearCurlState({
            contour,
            progress: p,
            progressVelocity: seqState.progressVelocity,
            direction: dir,
            clockSec: seqState.clockSec,
            sliceCount,
            dims: this.dims,
            motionScale,
            flatMode: curlMode === 'flat',
        });
        const tCurl1 = performance.now();
        this.lastCurlMatrixMs = Number((tCurl1 - tCurl0).toFixed(3));

        const inspectOffset =
            inspectMode === 'separate' && p > 1e-5
                ? { y: 0.24, z: 0.10, rotXDeg: 0 }
                : null;

        this.tearStripView.update(
            contour,
            curlState,
            seqState,
            this.dims,
            this.glintX,
            inspectOffset,
        );

        return curlState;
    }

    public getDynamicStats(): PackDynamicMeshStats {
        const stripTel = this.tearStripView.getTelemetry();
        const cpuGeomMs = Number((this.lastBodyCpuMs + stripTel.cpuGeomMs).toFixed(3));
        const gpuUploadMs = Number((this.lastBodyGpuMs + stripTel.gpuUploadMs).toFixed(3));
        const meshUpdateMs = Number((cpuGeomMs + gpuUploadMs + this.lastCurlMatrixMs).toFixed(3));
        return {
            meshUpdateMs,
            cpuGeomMs,
            gpuUploadMs,
            curlMatrixMs: this.lastCurlMatrixMs,
            uploadedMeshCount: this.lastBodyUploadedCount + stripTel.uploadedMeshCount,
            lockedSliceCount: stripTel.lockedSliceCount,
            visibleSliceCount: stripTel.visibleSliceCount,
            totalVertices: this.totalBodyVertices + stripTel.totalVertices,
            totalIndices: this.totalBodyIndices + stripTel.totalIndices,
            tearProgress: this.tearProgress < 0 ? 0 : this.tearProgress,
            tearDirection: this.tearDirection,
            sliceCount: this.sliceCount,
            curlMode: this.curlMode,
            stripInspectMode: this.stripInspectMode,
        };
    }

    public applyMotionState(state: PackMotionFrameState, fallOffsetY = 0): void {
        this.tmpPos.set(state.position[0], state.position[1] + fallOffsetY, state.position[2]);
        this.root.setPosition(this.tmpPos);

        this.tmpEuler.set(state.eulerDeg[0], state.eulerDeg[1], state.eulerDeg[2]);
        this.root.setRotationFromEuler(this.tmpEuler);

        this.tmpScale.set(state.scale[0], state.scale[1], state.scale[2]);
        this.root.setScale(this.tmpScale);

        this.glintX = state.shader.glintX;
        this.tmpFoilParams.set(
            state.shader.glintX,
            state.shader.glintOpacity,
            state.shader.shinePosition,
            state.shader.shineOpacity,
        );
        this.frontMat.setProperty('foilParams', this.tmpFoilParams);
        this.backMat.setProperty('foilParams', this.tmpFoilParams);

        this.tmpLipModeParams.set(0, state.shader.glintX, 0, 0);
        this.lipMat.setProperty('modeParams', this.tmpLipModeParams);

        this.tearStripView.syncFoilUniforms(this.tmpFoilParams, this.glintX);

        this.tmpHueParams.set(state.shader.hueShift, 0.42, 0.04, 0);
        this.mascotMat.setProperty('hueParams', this.tmpHueParams);

        this.tmpExprParams.set(
            state.pupilOffset[0],
            state.pupilOffset[1],
            state.eyeScaleY,
            this.mascotRigged ? 0 : 1,
        );
        this.mascotMat.setProperty('exprParams', this.tmpExprParams);
    }

    /**
     * Drives single-quad mascot wince / sweat / tug scaling and 90ms steps(2) shake
     * matching `styles.css:905-953`. Zero per-frame allocations or texture rebuilds.
     */
    public applyMascotFeedback(dt: number, feedback: MascotFeedbackFlags, reducedMotion: boolean): void {
        if (this.mascotMode === 'hidden') return;
        const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
        this.mascotClockSec += safeDt;

        const targetScaleX = feedback.tearing ? 1.06 : feedback.tugging ? 0.95 : 1.0;
        const targetScaleY = feedback.tearing ? 0.92 : feedback.tugging ? 1.07 : 1.0;
        const targetOuch = this.mascotRigged && feedback.tearing ? 1.0 : 0.0;
        const targetSweat = this.mascotRigged && feedback.wincing ? 1.0 : 0.0;

        if (safeDt <= 0 || reducedMotion) {
            this.mascotScaleX = targetScaleX;
            this.mascotScaleY = targetScaleY;
            this.ouchBlend = targetOuch;
            this.sweatBlend = targetSweat;
        } else {
            const kScale = Math.min(1, safeDt / 0.075);
            const kOuch = Math.min(1, safeDt / 0.08);
            const kSweat = Math.min(1, safeDt / 0.18);
            this.mascotScaleX += (targetScaleX - this.mascotScaleX) * kScale;
            this.mascotScaleY += (targetScaleY - this.mascotScaleY) * kScale;
            this.ouchBlend += (targetOuch - this.ouchBlend) * kOuch;
            this.sweatBlend += (targetSweat - this.sweatBlend) * kSweat;
        }

        this.tmpScale.set(
            this.mascotScaleX * this.mascotBaseScale,
            this.mascotScaleY * this.mascotBaseScale,
            1,
        );
        this.mascotNode.setScale(this.tmpScale);

        if (feedback.tearing && !reducedMotion) {
            const phase = Math.floor(this.mascotClockSec / 0.045) % 2;
            const pxToWorld = this.dims.height / 406;
            const sx = phase === 1 ? 1.2 * pxToWorld : 0;
            const sy = phase === 1 ? 0.8 * pxToWorld : 0;
            this.tmpPos.set(this.mascotBasePos.x + sx, this.mascotBasePos.y + sy, this.mascotBasePos.z);
            this.mascotNode.setPosition(this.tmpPos);
        } else {
            this.mascotNode.setPosition(this.mascotBasePos);
        }

        const sweatOffsetY = (1 - this.sweatBlend) * -0.036;
        this.tmpWinceParams.set(this.ouchBlend, this.sweatBlend, sweatOffsetY, this.ouchBlend);
        this.mascotMat.setProperty('winceParams', this.tmpWinceParams);
    }

    public resetMascotFeedback(): void {
        this.mascotScaleX = 1;
        this.mascotScaleY = 1;
        this.ouchBlend = 0;
        this.sweatBlend = 0;
        this.tmpScale.set(this.mascotBaseScale, this.mascotBaseScale, 1);
        this.mascotNode.setScale(this.tmpScale);
        this.mascotNode.setPosition(this.mascotBasePos);
        this.tmpWinceParams.set(0, 0, 0, 0);
        this.mascotMat.setProperty('winceParams', this.tmpWinceParams);
    }

    public getMeshCount(): number {
        let activeDynamic = 0;
        for (let i = 0; i < this.bodyMeshes.length; i++) {
            if (this.bodyMeshes[i].getIndexCount() > 0) activeDynamic++;
        }
        return activeDynamic + this.tearStripView.getActiveMeshCount() + this.createdMeshes.length;
    }

    public destroy(): void {
        this.frontMat.destroy();
        this.backMat.destroy();
        this.sideMat.destroy();
        this.mascotMat.destroy();
        this.lipMat.destroy();
        this.frontPrintTex.destroy();
        this.backPrintTex.destroy();
        this.creaseTex.destroy();
        this.eyeTex.destroy();
        this.mouthTex.destroy();
        if (this.ownsOuchTex) {
            this.ouchTex.destroy();
        }
        this.sweatTex.destroy();
        for (const dm of this.bodyMeshes) {
            dm.destroy();
        }
        this.tearStripView.destroy();
        for (const m of this.createdMeshes) {
            m.destroy();
        }
        this.root.destroy();
    }

    private rebuildBodyMeshes(contour: TearContour97, progress: number, direction: TearDirection): void {
        this.tearContour = contour;
        this.lastContourRevision = contour.revision;
        this.tearProgress = progress;
        this.tearDirection = direction;

        const tCpu0 = performance.now();
        const body = buildTearBodyMeshes(contour, progress, direction, this.dims);
        const tCpu1 = performance.now();
        this.lastBodyCpuMs = Number((tCpu1 - tCpu0).toFixed(3));

        const tGpu0 = performance.now();
        this.bodyFrontMesh.update(body.bodyFront);
        this.bodyBackMesh.update(body.bodyBack);
        this.bodySidesMesh.update(body.bodySides);
        this.bodyLipFrontMesh.update(body.bodyLipFront);
        this.bodyLipBackMesh.update(body.bodyLipBack);
        const tGpu1 = performance.now();
        this.lastBodyGpuMs = Number((tGpu1 - tGpu0).toFixed(3));

        let verts = 0;
        let idxs = 0;
        let uploaded = 0;
        const allBody = [body.bodyFront, body.bodyBack, body.bodySides, body.bodyLipFront, body.bodyLipBack];
        for (let i = 0; i < this.bodyMeshes.length; i++) {
            verts += this.bodyMeshes[i].getVertexCount();
            idxs += this.bodyMeshes[i].getIndexCount();
            if (allBody[i].indices.length > 0) uploaded++;
        }
        this.totalBodyVertices = verts;
        this.totalBodyIndices = idxs;
        this.lastBodyUploadedCount = uploaded;
    }

    private addQuadRenderer(node: Node, mesh: Mesh, mat: Material): void {
        const mr = node.addComponent(MeshRenderer);
        mr.mesh = mesh;
        mr.setSharedMaterial(mat, 0);
        mr.shadowCastingMode = 0;
        mr.receiveShadow = 0;
    }

    private createFoilMaterial(
        effectAsset: EffectAsset,
        isBack: boolean,
        isSide: boolean,
        printTex: Texture2D,
    ): Material {
        const mat = new Material();
        mat.initialize({ effectAsset });
        mat.setProperty('creaseMap', this.creaseTex);
        mat.setProperty('printMap', printTex);
        this.tmpModeParams.set(this.isGodPack ? 1 : 0, isBack ? 1 : 0, isSide ? 1 : 0, this.dims.crimpRatio);
        mat.setProperty('modeParams', this.tmpModeParams);
        return mat;
    }

    private createLipMaterial(effectAsset: EffectAsset): Material {
        const mat = new Material();
        mat.initialize({ effectAsset });
        mat.setProperty('modeParams', new Vec4(0, 0, 0, 0));
        return mat;
    }

    private createCompositeMascotMaterial(
        effectAsset: EffectAsset,
        bodyTexture: Texture2D,
        rigCfg: {
            eyeLeft: { x: number; y: number; size: number };
            eyeRight: { x: number; y: number; size: number };
            mouth: { x: number; y: number; width: number };
            sweat: { x: number; y: number; width: number };
        },
    ): Material {
        const mat = new Material();
        mat.initialize({ effectAsset });
        mat.setProperty('mainTexture', bodyTexture);
        mat.setProperty('eyeTexture', this.eyeTex);
        mat.setProperty('mouthTexture', this.mouthTex);
        mat.setProperty('ouchTexture', this.ouchTex);
        mat.setProperty('sweatTexture', this.sweatTex);
        mat.setProperty('tintColor', new Color(255, 255, 255, 255));
        mat.setProperty('hueParams', new Vec4(0, 0.42, 0.04, 0));
        mat.setProperty(
            'eyeLeftRect',
            new Vec4(
                rigCfg.eyeLeft.x / 100,
                rigCfg.eyeLeft.y / 100,
                rigCfg.eyeLeft.size / 100,
                (rigCfg.eyeLeft.size * 1.18) / 100,
            ),
        );
        mat.setProperty(
            'eyeRightRect',
            new Vec4(
                rigCfg.eyeRight.x / 100,
                rigCfg.eyeRight.y / 100,
                rigCfg.eyeRight.size / 100,
                (rigCfg.eyeRight.size * 1.18) / 100,
            ),
        );
        mat.setProperty(
            'mouthRect',
            new Vec4(
                rigCfg.mouth.x / 100,
                rigCfg.mouth.y / 100,
                rigCfg.mouth.width / 100,
                (rigCfg.mouth.width * 0.5) / 100,
            ),
        );
        mat.setProperty(
            'sweatRect',
            new Vec4(
                rigCfg.sweat.x / 100,
                rigCfg.sweat.y / 100,
                rigCfg.sweat.width / 100,
                (rigCfg.sweat.width * (28 / 20)) / 100,
            ),
        );
        mat.setProperty('exprParams', new Vec4(0, 0, 1, this.mascotRigged ? 0 : 1));
        mat.setProperty('winceParams', new Vec4(0, 0, 0, 0));
        return mat;
    }

    private syncThemeAndPrint(rebuildTextures: boolean): void {
        const theme = this.themeCatalog[this.themeIndex];
        const artworkMode = Boolean(this.printStyle?.mode === 'artwork' && this.printStyle.frontArtworkTexture);
        if (rebuildTextures) {
            PackPrintBuilder.buildFrontPrint(
                theme,
                this.isGodPack,
                this.frontPrintTex,
                this.brandConfig,
                this.printStyle,
            );
            PackPrintBuilder.buildBackPrint(
                this.isGodPack,
                this.backPrintTex,
                this.brandConfig,
                this.printStyle,
            );
        }

        const [br, bg, bb] = hexToRgb01(theme.color);
        const [hr, hg, hb] = hexToRgb01(theme.highlight);
        const [sr, sg, sb] = hexToRgb01(theme.shadow);

        this.tmpBaseColor.set(br, bg, bb, 1);
        this.tmpHighlightColor.set(hr, hg, hb, 1);
        this.tmpShadowColor.set(sr, sg, sb, 1);

        this.tmpShadeParams.set(0, artworkMode ? 1 : 0, this.foilIntensity, 0);

        const mats = [this.frontMat, this.backMat, this.sideMat];
        for (let i = 0; i < mats.length; i++) {
            const mat = mats[i];
            mat.setProperty('baseColor', this.tmpBaseColor);
            mat.setProperty('highlightColor', this.tmpHighlightColor);
            mat.setProperty('shadowColor', this.tmpShadowColor);
            this.tmpModeParams.set(this.isGodPack ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0, this.dims.crimpRatio);
            mat.setProperty('modeParams', this.tmpModeParams);
            mat.setProperty('shadeParams', this.tmpShadeParams);
        }

        this.tmpModeParams.set(this.isGodPack ? 1 : 0, 0, 0, this.dims.crimpRatio);
        this.tearStripView.syncThemeMaterials(
            this.tmpBaseColor,
            this.tmpHighlightColor,
            this.tmpShadowColor,
            this.tmpModeParams,
            this.frontPrintTex,
            this.creaseTex,
            artworkMode,
            this.foilIntensity,
        );

        this.frontMat.setProperty('printMap', this.frontPrintTex);
        this.backMat.setProperty('printMap', this.backPrintTex);
    }
}
