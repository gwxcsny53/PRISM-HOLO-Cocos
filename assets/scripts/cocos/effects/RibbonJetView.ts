import { EffectAsset, Material, Node, Vec3, Vec4 } from 'cc';
import type { RibbonJetController } from '../../core/effects/RibbonJetController';
import { type RibbonBuildConfig, RibbonJetGeometryBuilder } from '../../core/effects/RibbonJetGeometry';
import { setLayerRecursive } from '../opening/OpeningLayerUtils';
import { DynamicRibbonMesh } from './DynamicRibbonMesh';

export type RibbonLayerDebugMode = 'all' | 'band-only' | 'seam-only' | 'glow-only' | 'mote-only';

export interface RibbonViewTelemetry {
    curveSampleMs: number;
    triangulateMs: number;
    uploadMs: number;
    totalCpuMs: number;
    vertexCount: number;
    indexCount: number;
    meshUpdateCount: number;
    activeDrawCallsEstimate: number;
}

/**
 * Cocos 3D view for the independent Ribbon Anchor root & 4 batched dynamic meshes
 * (`Glow`, `Bands`, `Seams`, `Motes`) using a single `ribbon-jet.effect` shader pair.
 *
 * Lives as a sibling of `PackRootAnchor` so empty-pouch drop does NOT drag ribbons down.
 */
export class RibbonJetView {
    public readonly anchorNode: Node;
    private readonly geomBuilder = new RibbonJetGeometryBuilder(160);

    private readonly bandMat: Material;
    private readonly glowMat: Material;
    private readonly seamMat: Material;
    private readonly moteMat: Material;

    private readonly glowMesh: DynamicRibbonMesh;
    private readonly bandsMesh: DynamicRibbonMesh;
    private readonly seamsMesh: DynamicRibbonMesh;
    private readonly motesMesh: DynamicRibbonMesh;

    private enabled = true;
    private layerMode: RibbonLayerDebugMode = 'all';
    private destroyed = false;

    // Pre-allocated uniform & transform scratch buffers (zero per-frame allocations)
    private readonly tmpJetParams = new Vec4(0, 62.5, 45, 1);
    private readonly tmpFadeStops = new Vec4(0, 0, 0.1, 0.2);
    private readonly tmpPos = new Vec3();
    private readonly tmpEuler = new Vec3();
    private readonly tmpScale = new Vec3(1, 1, 1);

    private readonly telemetry: RibbonViewTelemetry = {
        curveSampleMs: 0,
        triangulateMs: 0,
        uploadMs: 0,
        totalCpuMs: 0,
        vertexCount: 0,
        indexCount: 0,
        meshUpdateCount: 0,
        activeDrawCallsEstimate: 0,
    };

    constructor(parent: Node, effect: EffectAsset, renderLayer?: number) {
        this.anchorNode = new Node('RibbonAnchorRoot');
        this.anchorNode.parent = parent;

        this.glowMat = new Material();
        this.glowMat.initialize({ effectAsset: effect, technique: 0 });
        this.bandMat = new Material();
        this.bandMat.initialize({ effectAsset: effect, technique: 0 });
        this.seamMat = new Material();
        this.seamMat.initialize({ effectAsset: effect, technique: 0 });
        this.moteMat = new Material();
        this.moteMat.initialize({ effectAsset: effect, technique: 1 });

        this.glowMesh = new DynamicRibbonMesh(this.anchorNode, 'RibbonGlowMesh', this.glowMat, 4096, 12288);
        this.bandsMesh = new DynamicRibbonMesh(this.anchorNode, 'RibbonBandsMesh', this.bandMat, 10240, 30720);
        this.seamsMesh = new DynamicRibbonMesh(this.anchorNode, 'RibbonSeamsMesh', this.seamMat, 10560, 31680);
        this.motesMesh = new DynamicRibbonMesh(this.anchorNode, 'RibbonMotesMesh', this.moteMat, 64, 96);

        if (renderLayer !== undefined) {
            setLayerRecursive(this.anchorNode, renderLayer);
        }
    }

    public setEnabled(enabled: boolean): void {
        this.enabled = enabled;
        if (!enabled) {
            this.hideAllMeshes();
        }
    }

    public getEnabled(): boolean {
        return this.enabled;
    }

    public setLayerMode(mode: RibbonLayerDebugMode): void {
        this.layerMode = mode;
    }

    public getLayerMode(): RibbonLayerDebugMode {
        return this.layerMode;
    }

    public applyFrame(ctrl: RibbonJetController, buildCfg: RibbonBuildConfig): RibbonViewTelemetry {
        if (this.destroyed || !this.enabled || !ctrl.shouldRender) {
            this.hideAllMeshes();
            this.telemetry.curveSampleMs = 0;
            this.telemetry.triangulateMs = 0;
            this.telemetry.uploadMs = 0;
            this.telemetry.totalCpuMs = 0;
            this.telemetry.vertexCount = 0;
            this.telemetry.indexCount = 0;
            this.telemetry.activeDrawCallsEstimate = 0;
            return this.telemetry;
        }

        // 1. Update independent anchor transform (`main.js:2188-2201`)
        const anchor = ctrl.frozenAnchor;
        this.tmpPos.set(
            anchor.xCss * buildCfg.pxToWorld,
            -anchor.yCss * buildCfg.pxToWorld,
            0,
        );
        this.anchorNode.setPosition(this.tmpPos);
        // Cocos Euler mapping: rxDeg = cocosRx, ryDeg = cocosRy, rzDeg = cocosRz
        this.tmpEuler.set(anchor.rxDeg, anchor.ryDeg, anchor.rzDeg);
        this.anchorNode.setRotationFromEuler(this.tmpEuler);
        this.tmpScale.set(anchor.scaleX, anchor.scaleY, 1);
        this.anchorNode.setScale(this.tmpScale);

        // 2. Build shared geometry buffers
        const geomTel = this.geomBuilder.build(ctrl, buildCfg);

        // 3. Push shader uniforms once per frame
        const maskFlag = ctrl.coarsePointer ? 0 : 1;
        this.tmpJetParams.set(ctrl.glowAlpha, ctrl.jetStartY, ctrl.jetRadius0, maskFlag);
        this.tmpFadeStops.set(ctrl.fadeStops[0], ctrl.fadeStops[1], ctrl.fadeStops[2], ctrl.fadeStops[3]);

        this.bandMat.setProperty('jetParams', this.tmpJetParams);
        this.bandMat.setProperty('fadeStops', this.tmpFadeStops);
        this.glowMat.setProperty('jetParams', this.tmpJetParams);
        this.glowMat.setProperty('fadeStops', this.tmpFadeStops);
        this.seamMat.setProperty('jetParams', this.tmpJetParams);
        this.seamMat.setProperty('fadeStops', this.tmpFadeStops);
        this.moteMat.setProperty('jetParams', this.tmpJetParams);
        this.moteMat.setProperty('fadeStops', this.tmpFadeStops);

        // 4. Upload visible layers (max 4 DrawCalls Fine, 2 Coarse)
        const tUp0 = typeof performance !== 'undefined' ? performance.now() : 0;
        const showGlow = !ctrl.coarsePointer && (this.layerMode === 'all' || this.layerMode === 'glow-only');
        const showBand = this.layerMode === 'all' || this.layerMode === 'band-only';
        const showSeam = !ctrl.coarsePointer && (this.layerMode === 'all' || this.layerMode === 'seam-only');
        const showMote = this.layerMode === 'all' || this.layerMode === 'mote-only';

        if (showGlow) this.glowMesh.updateFromBuffer(this.geomBuilder.glowMesh);
        else this.glowMesh.hide();

        if (showBand) this.bandsMesh.updateFromBuffer(this.geomBuilder.bandsMesh);
        else this.bandsMesh.hide();

        if (showSeam) this.seamsMesh.updateFromBuffer(this.geomBuilder.seamsMesh);
        else this.seamsMesh.hide();

        if (showMote) this.motesMesh.updateFromBuffer(this.geomBuilder.motesMesh);
        else this.motesMesh.hide();

        const tUp1 = typeof performance !== 'undefined' ? performance.now() : 0;
        const upMs = Number((tUp1 - tUp0).toFixed(4));

        this.telemetry.curveSampleMs = geomTel.curveSampleMs;
        this.telemetry.triangulateMs = geomTel.triangulateMs;
        this.telemetry.uploadMs = upMs;
        this.telemetry.totalCpuMs = Number((geomTel.curveSampleMs + geomTel.triangulateMs + upMs).toFixed(4));
        this.telemetry.vertexCount =
            this.glowMesh.getVertexCount() +
            this.bandsMesh.getVertexCount() +
            this.seamsMesh.getVertexCount() +
            this.motesMesh.getVertexCount();
        this.telemetry.indexCount =
            this.glowMesh.getIndexCount() +
            this.bandsMesh.getIndexCount() +
            this.seamsMesh.getIndexCount() +
            this.motesMesh.getIndexCount();
        this.telemetry.meshUpdateCount =
            this.glowMesh.getUploadCount() +
            this.bandsMesh.getUploadCount() +
            this.seamsMesh.getUploadCount() +
            this.motesMesh.getUploadCount();

        let dc = 0;
        if (this.glowMesh.getIndexCount() > 0) dc++;
        if (this.bandsMesh.getIndexCount() > 0) dc++;
        if (this.seamsMesh.getIndexCount() > 0) dc++;
        if (this.motesMesh.getIndexCount() > 0) dc++;
        this.telemetry.activeDrawCallsEstimate = dc;

        return this.telemetry;
    }

    public hideAllMeshes(): void {
        this.glowMesh.hide();
        this.bandsMesh.hide();
        this.seamsMesh.hide();
        this.motesMesh.hide();
    }

    public getTelemetry(): RibbonViewTelemetry {
        return this.telemetry;
    }

    public destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.glowMesh.destroy();
        this.bandsMesh.destroy();
        this.seamsMesh.destroy();
        this.motesMesh.destroy();
        this.glowMat.destroy();
        this.bandMat.destroy();
        this.seamMat.destroy();
        this.moteMat.destroy();
        if (this.anchorNode.isValid) {
            this.anchorNode.destroy();
        }
    }
}
