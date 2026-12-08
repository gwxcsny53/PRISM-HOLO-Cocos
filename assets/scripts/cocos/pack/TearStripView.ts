import { EffectAsset, Material, Node, Quat, Texture2D, Vec3, Vec4 } from 'cc';
import type { PackDimensions } from '../../core/pack/PackGeometry';
import type { TearCurlFrameState, TearSliceCount } from '../../core/pack/TearCurlController';
import type { TearContour97, TearDirection } from '../../core/pack/TearGeometry';
import { shouldRebuildTearSlice } from '../../core/pack/TearGeometry';
import { buildTearStripSlice } from '../../core/pack/TearMeshBuilder';
import type { TearSequenceFrameState } from '../../core/pack/TearSequenceController';
import { setLayerRecursive } from '../opening/OpeningLayerUtils';
import { DynamicPackMesh } from './DynamicPackMesh';

export const MAX_TEAR_SLICES = 12;

interface SliceSlot {
    root: Node;
    frontMesh: DynamicPackMesh;
    liningMesh: DynamicPackMesh;
    lipMesh: DynamicPackMesh;
    frontMat: Material;
    liningMat: Material;
    lipMat: Material;
    locked: boolean;
    valid: boolean;
    loU: number;
    hiU: number;
    localVertRevision: number;
    globalRevision: number;
    direction: TearDirection;
    sliceCount: TearSliceCount;
    visible: boolean;
    frontShade: number;
    backShade: number;
}

export interface TearStripTelemetry {
    cpuGeomMs: number;
    gpuUploadMs: number;
    uploadedMeshCount: number;
    lockedSliceCount: number;
    visibleSliceCount: number;
    totalVertices: number;
    totalIndices: number;
}

export interface TearStripAssets {
    foilEffect: EffectAsset;
    lipEffect: EffectAsset;
    creaseTex: Texture2D;
    frontPrintTex: Texture2D;
    crimpRatio: number;
    renderLayer?: number;
}

/**
 * Manages up to 12 pooled tear-strip segments (`front`, metallic `foil-lining`, `foil-lip`),
 * cumulative hinge transforms, per-slice lock caching, pre-allocated per-slice curl shading
 * materials, and seamless stage-level detachment during fly-off.
 */
export class TearStripView {
    public readonly stripRoot: Node;
    public readonly flyAnchor: Node;

    private readonly packRoot: Node;
    private readonly slots: SliceSlot[] = [];
    private detachedForFlight = false;

    private lastContour: TearContour97 | null = null;
    private lastGlobalRevision = -1;
    private lastProgress = -1;
    private lastDirection: TearDirection = 1;
    private lastSliceCount: TearSliceCount = 12;
    private artworkModeFlag = 0;
    private foilIntensity = 1;

    private totalVertices = 0;
    private totalIndices = 0;
    private lockedSliceCount = 0;
    private visibleSliceCount = 0;
    private lastCpuGeomMs = 0;
    private lastGpuUploadMs = 0;
    private lastUploadedMeshCount = 0;

    // Scratch math objects to guarantee zero per-frame allocations
    private readonly tmpPos = new Vec3();
    private readonly tmpQuat = new Quat();
    private readonly tmpShadeParams = new Vec4(0, 0, 0, 0);
    private readonly tmpLipMode = new Vec4(0, 0, 0, 0);
    private readonly tmpLiningMode = new Vec4(1, 0, 0, 0);
    private readonly tmpWorldPos = new Vec3();
    private readonly tmpWorldQuat = new Quat();

    constructor(packRoot: Node, stageRoot: Node, assets: TearStripAssets) {
        this.packRoot = packRoot;

        this.flyAnchor = new Node('TearFlyAnchor');
        this.flyAnchor.parent = stageRoot;

        this.stripRoot = new Node('TearStripRoot');
        this.stripRoot.parent = this.packRoot;

        for (let i = 0; i < MAX_TEAR_SLICES; i++) {
            const sliceRoot = new Node(`StripSlice_${i}`);
            sliceRoot.parent = this.stripRoot;
            sliceRoot.active = false;

            const frontMat = new Material();
            frontMat.initialize({ effectAsset: assets.foilEffect });
            frontMat.setProperty('creaseMap', assets.creaseTex);
            frontMat.setProperty('printMap', assets.frontPrintTex);
            frontMat.setProperty('modeParams', new Vec4(0, 0, 0, assets.crimpRatio));
            frontMat.setProperty('shadeParams', new Vec4(0, 0, 0, 0));

            const liningMat = new Material();
            liningMat.initialize({ effectAsset: assets.lipEffect });
            liningMat.setProperty('modeParams', new Vec4(1, 0, 0, 0));

            const lipMat = new Material();
            lipMat.initialize({ effectAsset: assets.lipEffect });
            lipMat.setProperty('modeParams', new Vec4(0, 0, 0, 0));

            const frontMesh = new DynamicPackMesh(sliceRoot, `SliceFront_${i}`, frontMat, 1200, 3000);
            const liningMesh = new DynamicPackMesh(sliceRoot, `SliceLining_${i}`, liningMat, 1200, 3000);
            const lipMesh = new DynamicPackMesh(sliceRoot, `SliceLip_${i}`, lipMat, 600, 1400);

            this.slots.push({
                root: sliceRoot,
                frontMesh,
                liningMesh,
                lipMesh,
                frontMat,
                liningMat,
                lipMat,
                locked: false,
                valid: false,
                loU: 0,
                hiU: 0,
                localVertRevision: -1,
                globalRevision: -1,
                direction: 1,
                sliceCount: 12,
                visible: false,
                frontShade: 0,
                backShade: 0,
            });
        }
        if (assets.renderLayer !== undefined) {
            setLayerRecursive(this.flyAnchor, assets.renderLayer);
            setLayerRecursive(this.stripRoot, assets.renderLayer);
        }
    }

    public syncThemeMaterials(
        baseColor: Vec4,
        highlightColor: Vec4,
        shadowColor: Vec4,
        modeParams: Vec4,
        frontPrintTex: Texture2D,
        creaseTex?: Texture2D,
        artworkMode = false,
        foilIntensity = 1,
    ): void {
        this.artworkModeFlag = artworkMode ? 1 : 0;
        this.foilIntensity = foilIntensity;
        for (let i = 0; i < this.slots.length; i++) {
            const fm = this.slots[i].frontMat;
            fm.setProperty('baseColor', baseColor);
            fm.setProperty('highlightColor', highlightColor);
            fm.setProperty('shadowColor', shadowColor);
            fm.setProperty('modeParams', modeParams);
            fm.setProperty('printMap', frontPrintTex);
            this.tmpShadeParams.set(this.slots[i].frontShade, this.artworkModeFlag, this.foilIntensity, 0);
            fm.setProperty('shadeParams', this.tmpShadeParams);
            if (creaseTex) {
                fm.setProperty('creaseMap', creaseTex);
            }
        }
    }

    public syncFoilUniforms(foilParams: Vec4, glintX: number): void {
        for (let i = 0; i < this.slots.length; i++) {
            const slot = this.slots[i];
            if (!slot.visible) continue;
            slot.frontMat.setProperty('foilParams', foilParams);
            this.tmpLiningMode.set(1, glintX, slot.backShade, 0);
            slot.liningMat.setProperty('modeParams', this.tmpLiningMode);
            this.tmpLipMode.set(0, glintX, slot.frontShade, 0);
            slot.lipMat.setProperty('modeParams', this.tmpLipMode);
        }
    }

    public invalidateCache(): void {
        for (let i = 0; i < this.slots.length; i++) {
            this.slots[i].locked = false;
            this.slots[i].valid = false;
            this.slots[i].localVertRevision = -1;
            this.slots[i].globalRevision = -1;
        }
        this.lastGlobalRevision = -1;
        this.lastProgress = -1;
    }

    public detachForFlight(): void {
        if (this.detachedForFlight) return;
        this.packRoot.getWorldPosition(this.tmpWorldPos);
        this.packRoot.getWorldRotation(this.tmpWorldQuat);
        this.flyAnchor.setWorldPosition(this.tmpWorldPos);
        this.flyAnchor.setWorldRotation(this.tmpWorldQuat);
        this.stripRoot.parent = this.flyAnchor;
        this.detachedForFlight = true;
    }

    public resetAttachment(): void {
        if (this.detachedForFlight) {
            this.stripRoot.parent = this.packRoot;
            this.detachedForFlight = false;
        }
        this.stripRoot.setPosition(0, 0, 0);
        this.stripRoot.setRotation(0, 0, 0, 1);
        this.stripRoot.active = true;
        this.invalidateCache();
    }

    public update(
        contour: TearContour97,
        curlState: TearCurlFrameState,
        seqState: TearSequenceFrameState,
        dims: PackDimensions,
        glintX: number,
        inspectOffset?: { y: number; z: number; rotXDeg: number } | null,
    ): void {
        this.stripRoot.active = seqState.stripVisible && curlState.progress > 1e-6;

        // Overall strip spring / flight attitude around tear tip (CURL-06 / CURL-07)
        if (inspectOffset && curlState.progress > 1e-6 && !seqState.isBurstActive) {
            this.stripRoot.setPosition(
                seqState.stripPosition[0],
                seqState.stripPosition[1] + inspectOffset.y,
                seqState.stripPosition[2] + inspectOffset.z,
            );
            this.tmpQuat.set(
                seqState.stripRotation[0],
                seqState.stripRotation[1],
                seqState.stripRotation[2],
                seqState.stripRotation[3],
            );
            this.stripRoot.setRotation(this.tmpQuat);
        } else {
            this.tmpPos.set(seqState.stripPosition[0], seqState.stripPosition[1], seqState.stripPosition[2]);
            this.stripRoot.setPosition(this.tmpPos);
            this.tmpQuat.set(
                seqState.stripRotation[0],
                seqState.stripRotation[1],
                seqState.stripRotation[2],
                seqState.stripRotation[3],
            );
            this.stripRoot.setRotation(this.tmpQuat);
        }

        const globalChanged =
            contour !== this.lastContour ||
            contour.globalRevision !== this.lastGlobalRevision ||
            curlState.direction !== this.lastDirection ||
            curlState.sliceCount !== this.lastSliceCount;

        if (globalChanged) {
            for (let i = 0; i < this.slots.length; i++) {
                this.slots[i].valid = false;
                this.slots[i].locked = false;
            }
        }

        let cpuGeomMs = 0;
        let gpuUploadMs = 0;
        let uploadedCount = 0;
        let lockedCount = 0;
        let visibleCount = 0;
        let totalVerts = 0;
        let totalIdx = 0;

        for (let i = 0; i < MAX_TEAR_SLICES; i++) {
            const slot = this.slots[i];
            if (i >= curlState.sliceCount) {
                slot.visible = false;
                slot.locked = false;
                slot.valid = false;
                slot.root.active = false;
                continue;
            }

            const pose = curlState.slices[i];
            if (!pose.visible || !seqState.stripVisible) {
                slot.visible = false;
                slot.locked = false;
                slot.valid = false;
                slot.root.active = false;
                continue;
            }

            visibleCount++;
            slot.visible = true;
            slot.root.active = true;

            // Update per-slice hinge matrix and shading uniforms even when geometry is locked
            this.tmpPos.set(pose.position[0], pose.position[1], pose.position[2]);
            slot.root.setPosition(this.tmpPos);
            this.tmpQuat.set(pose.rotation[0], pose.rotation[1], pose.rotation[2], pose.rotation[3]);
            slot.root.setRotation(this.tmpQuat);

            slot.frontShade = pose.frontShade;
            slot.backShade = pose.backShade;
            this.tmpShadeParams.set(pose.frontShade, this.artworkModeFlag, this.foilIntensity, 0);
            slot.frontMat.setProperty('shadeParams', this.tmpShadeParams);
            this.tmpLipMode.set(0, glintX, pose.frontShade, 0);
            slot.lipMat.setProperty('modeParams', this.tmpLipMode);
            this.tmpLiningMode.set(1, glintX, pose.backShade, 0);
            slot.liningMat.setProperty('modeParams', this.tmpLiningMode);

            const decision = shouldRebuildTearSlice(
                slot,
                contour,
                pose.loU,
                pose.hiU,
                curlState.tipU,
                curlState.direction,
                curlState.sliceCount,
                0.0025,
            );

            if (decision.rebuild) {
                const tCpu0 = performance.now();
                const sliceBundle = buildTearStripSlice(
                    contour,
                    curlState.progress,
                    curlState.direction,
                    i / curlState.sliceCount,
                    (i + 1) / curlState.sliceCount,
                    dims,
                    { seamOverlap: 0.0025, endpointLipWidth: 0.8 },
                );
                const tCpu1 = performance.now();
                cpuGeomMs += tCpu1 - tCpu0;

                const tGpu0 = performance.now();
                slot.frontMesh.update(sliceBundle.front);
                slot.liningMesh.update(sliceBundle.lining);
                slot.lipMesh.update(sliceBundle.lip);
                const tGpu1 = performance.now();
                gpuUploadMs += tGpu1 - tGpu0;

                uploadedCount +=
                    (sliceBundle.front.indices.length > 0 ? 1 : 0) +
                    (sliceBundle.lining.indices.length > 0 ? 1 : 0) +
                    (sliceBundle.lip.indices.length > 0 ? 1 : 0);

                slot.loU = pose.loU;
                slot.hiU = pose.hiU;
                slot.localVertRevision = decision.localRev;
                slot.globalRevision = contour.globalRevision;
                slot.direction = curlState.direction;
                slot.sliceCount = curlState.sliceCount;
                slot.valid = true;
                slot.locked = pose.locked;
            } else if (pose.locked) {
                slot.locked = true;
            }

            if (slot.locked) {
                lockedCount++;
            }

            totalVerts +=
                slot.frontMesh.getVertexCount() +
                slot.liningMesh.getVertexCount() +
                slot.lipMesh.getVertexCount();
            totalIdx +=
                slot.frontMesh.getIndexCount() +
                slot.liningMesh.getIndexCount() +
                slot.lipMesh.getIndexCount();
        }

        this.lastContour = contour;
        this.lastGlobalRevision = contour.globalRevision;
        this.lastProgress = curlState.progress;
        this.lastDirection = curlState.direction;
        this.lastSliceCount = curlState.sliceCount;

        this.totalVertices = totalVerts;
        this.totalIndices = totalIdx;
        this.lockedSliceCount = lockedCount;
        this.visibleSliceCount = visibleCount;
        this.lastCpuGeomMs = Number(cpuGeomMs.toFixed(3));
        this.lastGpuUploadMs = Number(gpuUploadMs.toFixed(3));
        this.lastUploadedMeshCount = uploadedCount;
    }

    public getTelemetry(): TearStripTelemetry {
        return {
            cpuGeomMs: this.lastCpuGeomMs,
            gpuUploadMs: this.lastGpuUploadMs,
            uploadedMeshCount: this.lastUploadedMeshCount,
            lockedSliceCount: this.lockedSliceCount,
            visibleSliceCount: this.visibleSliceCount,
            totalVertices: this.totalVertices,
            totalIndices: this.totalIndices,
        };
    }

    public getActiveMeshCount(): number {
        let count = 0;
        for (let i = 0; i < this.slots.length; i++) {
            const slot = this.slots[i];
            if (!slot.visible) continue;
            if (slot.frontMesh.getIndexCount() > 0) count++;
            if (slot.liningMesh.getIndexCount() > 0) count++;
            if (slot.lipMesh.getIndexCount() > 0) count++;
        }
        return count;
    }

    public destroy(): void {
        for (let i = 0; i < this.slots.length; i++) {
            const slot = this.slots[i];
            slot.frontMesh.destroy();
            slot.liningMesh.destroy();
            slot.lipMesh.destroy();
            slot.frontMat.destroy();
            slot.liningMat.destroy();
            slot.lipMat.destroy();
        }
        this.stripRoot.destroy();
        this.flyAnchor.destroy();
    }
}
