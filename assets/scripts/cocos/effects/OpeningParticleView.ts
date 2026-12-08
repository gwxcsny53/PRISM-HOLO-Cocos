import { Camera, EffectAsset, Material, Node } from 'cc';
import type { OpeningParticleController } from '../../core/effects/OpeningParticleController';
import { type ParticleBatchConfig, ParticleBatchGeometryBuilder } from '../../core/effects/ParticleBatchGeometry';
import { DynamicParticleMesh } from './DynamicParticleMesh';

/** Free user layer bit (outside MainCamera `1822425087` and UICamera `41943040` in `PackOpening.scene`). */
export const PARTICLE_RENDER_LAYER = 1 << 21;

export interface ParticleViewTelemetry {
    geometryCpuMs: number;
    uploadCpuMs: number;
    vertexCount: number;
    indexCount: number;
    meshUploadCount: number;
    activeDrawCalls: number;
}

/**
 * Renders screen-space Shock Rings, 4-Point Star Sparks, and 3D Tumbling Confetti
 * on a dedicated Orthographic Camera (`priority = 500`, `DONT_CLEAR`, `PARTICLE_RENDER_LAYER`)
 * strictly above the 3D scene (`MainCamera` `0`) and below HUD (`UICamera` `1073741824`).
 */
export class OpeningParticleView {
    public readonly rootNode: Node;
    public readonly cameraNode: Node;
    public readonly camera: Camera;

    private readonly builder = new ParticleBatchGeometryBuilder(64, 1024, 520);
    private readonly ringMat: Material;
    private readonly sparkMat: Material;
    private readonly confettiMat: Material;

    private readonly ringsBatch: DynamicParticleMesh;
    private readonly sparksBatch: DynamicParticleMesh;
    private readonly confettiBatch: DynamicParticleMesh;

    private enabled = true;
    private ringsEnabled = true;
    private sparksEnabled = true;
    private confettiEnabled = true;
    private destroyed = false;

    private readonly telemetry: ParticleViewTelemetry = {
        geometryCpuMs: 0,
        uploadCpuMs: 0,
        vertexCount: 0,
        indexCount: 0,
        meshUploadCount: 0,
        activeDrawCalls: 0,
    };

    public readonly renderLayer: number;

    constructor(parent: Node, effect: EffectAsset, opts?: { layer?: number; cameraPriority?: number }) {
        const layer = opts?.layer ?? PARTICLE_RENDER_LAYER;
        const priority = opts?.cameraPriority ?? 500;
        this.renderLayer = layer;

        this.cameraNode = new Node('ParticleCamera');
        this.cameraNode.parent = parent;
        this.cameraNode.setPosition(0, 0, 1000);
        this.cameraNode.setRotationFromEuler(0, 0, 0);

        this.camera = this.cameraNode.addComponent(Camera);
        this.camera.projection = Camera.ProjectionType.ORTHO;
        this.camera.priority = priority;
        this.camera.clearFlags = Camera.ClearFlag.DONT_CLEAR;
        this.camera.visibility = layer;
        this.camera.near = 1;
        this.camera.far = 2000;
        this.camera.orthoHeight = 360;

        this.rootNode = new Node('OpeningParticleRoot');
        this.rootNode.layer = layer;
        this.rootNode.parent = parent;

        this.ringMat = new Material();
        this.ringMat.initialize({ effectAsset: effect, technique: 0 });
        this.sparkMat = new Material();
        this.sparkMat.initialize({ effectAsset: effect, technique: 1 });
        this.confettiMat = new Material();
        this.confettiMat.initialize({ effectAsset: effect, technique: 2 });

        // Render order: 1. Shock Rings (`z=-20`) -> 2. Sparks (`z=-10`) -> 3. Confetti (`z=0..22.5`)
        this.ringsBatch = new DynamicParticleMesh(
            this.rootNode,
            'ShockRingsBatch',
            layer,
            this.ringMat,
            4096,
            12288,
        );
        this.sparksBatch = new DynamicParticleMesh(
            this.rootNode,
            'SparksBatch',
            layer,
            this.sparkMat,
            2048,
            3072,
        );
        this.confettiBatch = new DynamicParticleMesh(
            this.rootNode,
            'ConfettiBatch',
            layer,
            this.confettiMat,
            2080,
            3120,
        );
    }

    public setEnabled(enabled: boolean): void {
        this.enabled = enabled;
        if (!enabled) {
            this.hideAllMeshes();
        }
    }

    public setCameraShakeOffset(shakeXCss: number, shakeYCss: number): void {
        if (this.destroyed || !this.cameraNode.isValid) return;
        this.cameraNode.setPosition(-shakeXCss, shakeYCss, 1000);
    }

    public getEnabled(): boolean {
        return this.enabled;
    }

    public setLayerVisibility(layers: { rings?: boolean; sparks?: boolean; confetti?: boolean }): void {
        if (layers.rings !== undefined) this.ringsEnabled = layers.rings;
        if (layers.sparks !== undefined) this.sparksEnabled = layers.sparks;
        if (layers.confetti !== undefined) this.confettiEnabled = layers.confetti;
    }

    public getLayerVisibility(): { rings: boolean; sparks: boolean; confetti: boolean } {
        return {
            rings: this.ringsEnabled,
            sparks: this.sparksEnabled,
            confetti: this.confettiEnabled,
        };
    }

    public applyFrame(ctrl: OpeningParticleController, cfg: ParticleBatchConfig): ParticleViewTelemetry {
        const vh = Math.max(120, cfg.viewportHeightCss);
        this.camera.orthoHeight = vh * 0.5;

        if (this.destroyed || !this.enabled || !ctrl.hasRenderableParticles()) {
            this.hideAllMeshes();
            this.telemetry.geometryCpuMs = 0;
            this.telemetry.uploadCpuMs = 0;
            this.telemetry.vertexCount = 0;
            this.telemetry.indexCount = 0;
            this.telemetry.activeDrawCalls = 0;
            return this.telemetry;
        }

        const geomTel = this.builder.build(ctrl, {
            viewportWidthCss: cfg.viewportWidthCss,
            viewportHeightCss: cfg.viewportHeightCss,
            originOffsetX: cfg.originOffsetX ?? 0,
            originOffsetY: cfg.originOffsetY ?? 0,
            ringsEnabled: this.ringsEnabled,
            sparksEnabled: this.sparksEnabled,
            confettiEnabled: this.confettiEnabled,
        });

        const tUp0 = typeof performance !== 'undefined' ? performance.now() : 0;
        if (this.ringsEnabled) this.ringsBatch.updateFromBuffer(this.builder.ringsMesh);
        else this.ringsBatch.hide();

        if (this.sparksEnabled) this.sparksBatch.updateFromBuffer(this.builder.sparksMesh);
        else this.sparksBatch.hide();

        if (this.confettiEnabled) this.confettiBatch.updateFromBuffer(this.builder.confettiMesh);
        else this.confettiBatch.hide();
        const tUp1 = typeof performance !== 'undefined' ? performance.now() : 0;

        let activeDC = 0;
        if (this.ringsBatch.getIndexCount() > 0) activeDC++;
        if (this.sparksBatch.getIndexCount() > 0) activeDC++;
        if (this.confettiBatch.getIndexCount() > 0) activeDC++;

        this.telemetry.geometryCpuMs = geomTel.geometryCpuMs;
        this.telemetry.uploadCpuMs = Number((tUp1 - tUp0).toFixed(4));
        this.telemetry.vertexCount =
            this.ringsBatch.getVertexCount() +
            this.sparksBatch.getVertexCount() +
            this.confettiBatch.getVertexCount();
        this.telemetry.indexCount =
            this.ringsBatch.getIndexCount() +
            this.sparksBatch.getIndexCount() +
            this.confettiBatch.getIndexCount();
        this.telemetry.meshUploadCount =
            this.ringsBatch.getUploadCount() +
            this.sparksBatch.getUploadCount() +
            this.confettiBatch.getUploadCount();
        this.telemetry.activeDrawCalls = activeDC;
        return this.telemetry;
    }

    public hideAllMeshes(): void {
        this.ringsBatch.hide();
        this.sparksBatch.hide();
        this.confettiBatch.hide();
        this.telemetry.vertexCount = 0;
        this.telemetry.indexCount = 0;
        this.telemetry.activeDrawCalls = 0;
    }

    public getTelemetry(): ParticleViewTelemetry {
        return this.telemetry;
    }

    public destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.ringsBatch.destroy();
        this.sparksBatch.destroy();
        this.confettiBatch.destroy();
        this.ringMat.destroy();
        this.sparkMat.destroy();
        this.confettiMat.destroy();
        if (this.rootNode.isValid) {
            this.rootNode.destroy();
        }
        if (this.cameraNode.isValid) {
            this.cameraNode.destroy();
        }
    }
}
