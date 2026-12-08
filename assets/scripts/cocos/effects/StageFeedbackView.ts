import { EffectAsset, Material, Mesh, MeshRenderer, Node, Vec3, Vec4, utils } from 'cc';
import type { PackAuraFrame } from '../../core/effects/PackFeedbackController';
import type { StageImpactFrame } from '../../core/effects/StageImpactController';
import { PARTICLE_RENDER_LAYER } from './OpeningParticleView';

function createUnitQuadMesh(): Mesh {
    return utils.MeshUtils.createMesh({
        positions: [
            -0.5, +0.5, 0,
            -0.5, -0.5, 0,
            +0.5, -0.5, 0,
            +0.5, +0.5, 0,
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
        minPos: new Vec3(-0.5, -0.5, -0.001),
        maxPos: new Vec3(0.5, 0.5, 0.001),
    });
}

export interface StageFeedbackViewTelemetry {
    enabled: boolean;
    auraVisible: boolean;
    flareVisible: boolean;
    activeDrawCalls: number;
}

/**
 * Renders the 3D-backdrop Pack Peek / God Pack Breathing Aura behind the pack (`MainCamera`)
 * and the Screen-blended high-rarity Radial Stage Flare (`ParticleCamera`, `z = 50`).
 */
export class StageFeedbackView {
    public readonly auraNode: Node;
    public readonly flareNode: Node;

    private readonly quadMesh: Mesh;
    private readonly auraMat: Material;
    private readonly flareMat: Material;

    private enabled = true;
    private destroyed = false;

    private readonly tmpFlareParams = new Vec4(0, 0, 0, 0);
    private readonly tmpFlareColor = new Vec4(1, 1, 1, 0);
    private readonly tmpAuraColor = new Vec4(1, 0.77, 0.22, 0.58);
    private readonly tmpAuraParams = new Vec4(0, 0, 0, 0);

    private ultraFlashRgb: [number, number, number] | null = null;
    private secretFlashRgb: [number, number, number] | null = null;

    private readonly telemetry: StageFeedbackViewTelemetry = {
        enabled: true,
        auraVisible: false,
        flareVisible: false,
        activeDrawCalls: 0,
    };

    constructor(
        stageNode: Node,
        particleParentNode: Node,
        effect: EffectAsset,
        opts?: { stageLayer?: number; particleLayer?: number },
    ) {
        this.quadMesh = createUnitQuadMesh();

        this.flareMat = new Material();
        this.flareMat.initialize({ effectAsset: effect, technique: 0 });
        this.flareMat.setProperty('flareParams', this.tmpFlareParams);
        this.flareMat.setProperty('flareColor', this.tmpFlareColor);

        this.auraMat = new Material();
        this.auraMat.initialize({ effectAsset: effect, technique: 1 });
        this.auraMat.setProperty('auraColor', this.tmpAuraColor);
        this.auraMat.setProperty('auraParams', this.tmpAuraParams);

        // Aura behind pack (styles.css:445-458: `top: 47%`, behind pack, tracks stage shake with MainCamera)
        this.auraNode = new Node('PackPeekAuraQuad');
        if (opts?.stageLayer !== undefined) {
            this.auraNode.layer = opts.stageLayer;
        }
        this.auraNode.parent = stageNode;
        this.auraNode.setPosition(0, 0.06, -0.55);
        this.auraNode.active = false;
        const auraMr = this.auraNode.addComponent(MeshRenderer);
        auraMr.mesh = this.quadMesh;
        auraMr.setSharedMaterial(this.auraMat, 0);
        auraMr.shadowCastingMode = 0;
        auraMr.receiveShadow = 0;

        // Radial stage flare on ParticleCamera (`PARTICLE_RENDER_LAYER`, `z = 50` above particles, below HUD)
        this.flareNode = new Node('StageImpactFlareQuad');
        this.flareNode.layer = opts?.particleLayer ?? PARTICLE_RENDER_LAYER;
        this.flareNode.parent = particleParentNode;
        this.flareNode.setPosition(0, 0, 50);
        this.flareNode.active = false;
        const flareMr = this.flareNode.addComponent(MeshRenderer);
        flareMr.mesh = this.quadMesh;
        flareMr.setSharedMaterial(this.flareMat, 0);
        flareMr.shadowCastingMode = 0;
        flareMr.receiveShadow = 0;
    }

    public setFlashColors(ultraColor?: string | null, secretColor?: string | null): void {
        const parseHex = (hex: string | null | undefined): [number, number, number] | null => {
            if (!hex) return null;
            const clean = hex.startsWith('#') ? hex.slice(1) : hex;
            if (clean.length !== 6) return null;
            const n = parseInt(clean, 16);
            if (!Number.isFinite(n)) return null;
            return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
        };
        this.ultraFlashRgb = parseHex(ultraColor);
        this.secretFlashRgb = parseHex(secretColor);
    }

    public setEnabled(enabled: boolean): void {
        this.enabled = enabled;
        this.telemetry.enabled = enabled;
        if (!enabled) {
            this.auraNode.active = false;
            this.flareNode.active = false;
            this.telemetry.auraVisible = false;
            this.telemetry.flareVisible = false;
            this.telemetry.activeDrawCalls = 0;
        }
    }

    public getEnabled(): boolean {
        return this.enabled;
    }

    public applyFrame(
        impact: StageImpactFrame,
        aura: PackAuraFrame,
        packWorldW: number,
        packWorldH: number,
        viewportWidthCss: number,
        viewportHeightCss: number,
    ): StageFeedbackViewTelemetry {
        if (this.destroyed || !this.enabled) {
            this.auraNode.active = false;
            this.flareNode.active = false;
            this.telemetry.enabled = this.enabled;
            this.telemetry.auraVisible = false;
            this.telemetry.flareVisible = false;
            this.telemetry.activeDrawCalls = 0;
            return this.telemetry;
        }

        const auraVisible = aura.visible && aura.opacity > 0.005 && aura.rgba[3] > 0.005;
        this.auraNode.active = auraVisible;
        if (auraVisible) {
            // `styles.css:448-450`: width = 1.56 * packW, height = 1.28 * packH, top = 47% (vs 50% -> +0.03 * visH)
            const auraScaleW = packWorldW * 1.56 * aura.scale;
            const auraScaleH = packWorldH * 1.28 * aura.scale;
            this.auraNode.setPosition(0, 0.06, -0.55);
            this.auraNode.setScale(auraScaleW, auraScaleH, 1);
            this.tmpAuraColor.set(aura.rgba[0], aura.rgba[1], aura.rgba[2], aura.rgba[3]);
            this.tmpAuraParams.set(aura.opacity, 0, 0, 0);
            this.auraMat.setProperty('auraColor', this.tmpAuraColor);
            this.auraMat.setProperty('auraParams', this.tmpAuraParams);
        }

        const flareVisible = impact.flareActive && impact.flareOpacity > 0.002;
        this.flareNode.active = flareVisible;
        if (flareVisible) {
            // Slight overscan (+48px) guarantees flare quad never shows edges during stage shake
            this.flareNode.setScale(Math.max(120, viewportWidthCss + 48), Math.max(120, viewportHeightCss + 48), 1);
            const isSec = impact.flareKind === 'secret';
            this.tmpFlareParams.set(isSec ? 1 : 0, impact.flareOpacity, 0, 0);
            this.flareMat.setProperty('flareParams', this.tmpFlareParams);
            const customRgb = isSec ? this.secretFlashRgb : this.ultraFlashRgb;
            if (customRgb) {
                this.tmpFlareColor.set(customRgb[0], customRgb[1], customRgb[2], 1);
            } else {
                this.tmpFlareColor.set(1, 1, 1, 0);
            }
            this.flareMat.setProperty('flareColor', this.tmpFlareColor);
        }

        this.telemetry.enabled = this.enabled;
        this.telemetry.auraVisible = auraVisible;
        this.telemetry.flareVisible = flareVisible;
        this.telemetry.activeDrawCalls = (auraVisible ? 1 : 0) + (flareVisible ? 1 : 0);
        return this.telemetry;
    }

    public getTelemetry(): StageFeedbackViewTelemetry {
        return this.telemetry;
    }

    public destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.auraMat.destroy();
        this.flareMat.destroy();
        this.quadMesh.destroy();
        this.auraNode.destroy();
        this.flareNode.destroy();
    }
}
