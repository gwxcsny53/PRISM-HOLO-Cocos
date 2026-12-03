import { Color, EffectAsset, Material, Mesh, MeshRenderer, Node, Texture2D, Vec3, Vec4, utils } from 'cc';
import type { CardDefinition, CardFoilVariant } from '../../core/card/CardData';
import {
    type CardCharQuadLayout,
    type CardDimensions,
    DEFAULT_CARD_DIMENSIONS,
    buildCardBackMesh,
    buildCardCharacterQuadMesh,
    buildCardFrontMesh,
    buildCardSideMesh,
    computeCardCharQuadLayout,
} from '../../core/card/CardGeometry';
import {
    type CardHoloConfig,
    type HoloDebugLayerMode,
    type OpticalHoloParams,
    computeOpticalHoloParams,
    packHoloUniforms,
    resolveCardHoloConfig,
} from '../../core/card/CardHoloData';
import type { RawMeshData } from '../../core/pack/PackGeometry';
import { CardPrintBuilder } from './CardPrintBuilder';

function createCocosMeshFromRaw(raw: RawMeshData): Mesh {
    return utils.MeshUtils.createMesh({
        positions: raw.positions,
        normals: raw.normals,
        uvs: raw.uvs,
        indices: raw.indices,
        minPos: new Vec3(raw.minPos[0], raw.minPos[1], raw.minPos[2]),
        maxPos: new Vec3(raw.maxPos[0], raw.maxPos[1], raw.maxPos[2]),
    });
}

export interface CardViewAssets {
    baseEffect: EffectAsset;
    holoEffect?: EffectAsset | null;
    characterBodyTexture: Texture2D;
}

export interface CardResourceStats {
    meshCount: number;
    materialCount: number;
    ownedTextureCount: number;
    sharedTextureCount: number;
    estimatedTotalBytes: number;
}

/**
 * Cocos 3D view for a single collectible card:
 * Front (`card-holo.effect` single-pass layered composite), Back/Side/Character (`card-base.effect`),
 * shared back & glitter textures, and zero-allocation per-frame Uniform updates.
 */
export class CardView {
    public readonly root: Node;
    public readonly dims: CardDimensions = DEFAULT_CARD_DIMENSIONS;
    public readonly charLayout: CardCharQuadLayout;
    public card: CardDefinition;

    private readonly frontMesh: Mesh;
    private readonly backMesh: Mesh;
    private readonly sideMesh: Mesh;
    private readonly charMesh: Mesh;

    private readonly frontMat: Material;
    private readonly backMat: Material;
    private readonly sideMat: Material;
    private readonly charMat: Material;

    private readonly frontBaseTex: Texture2D;
    private readonly frontPlaqueTex: Texture2D;
    private readonly sideTex: Texture2D;
    private readonly charTex: Texture2D;

    // Shared across CardView instances; NEVER destroyed in instance `destroy()`.
    private readonly sharedBackTex: Texture2D;
    private readonly sharedGlitterTex: Texture2D;

    private readonly frontNode: Node;
    private readonly backNode: Node;
    private readonly sideNode: Node;
    private readonly charNode: Node;

    private readonly tmpOptics = new Vec4();
    private readonly tmpStyleA = new Vec4();
    private readonly tmpStyleB = new Vec4();
    private readonly tmpStyleC = new Vec4();
    private readonly tmpDebug = new Vec4();

    private variant: CardFoilVariant = 'none';
    private holoEnabled = true;
    private debugLayer: HoloDebugLayerMode = 'composite';
    private optics: OpticalHoloParams = computeOpticalHoloParams(0, 0);
    private holoConfig: CardHoloConfig;
    private readonly usingHoloShader: boolean;

    constructor(parent: Node, card: CardDefinition, assets: CardViewAssets) {
        this.card = card;
        this.charLayout = computeCardCharQuadLayout(this.dims);
        this.holoConfig = resolveCardHoloConfig(card.rarity, this.variant);
        this.usingHoloShader = Boolean(assets.holoEffect);

        this.root = new Node(`CardRoot_${card.id}`);
        this.root.parent = parent;

        // Build meshes (4 primary meshes preserved)
        this.frontMesh = createCocosMeshFromRaw(buildCardFrontMesh(this.dims));
        this.backMesh = createCocosMeshFromRaw(buildCardBackMesh(this.dims));
        this.sideMesh = createCocosMeshFromRaw(buildCardSideMesh(this.dims));
        this.charMesh = createCocosMeshFromRaw(buildCardCharacterQuadMesh(this.charLayout));

        // Build per-card Canvas textures + fetch shared back/glitter textures
        this.frontBaseTex = CardPrintBuilder.buildFrontBaseTexture(card);
        this.frontPlaqueTex = CardPrintBuilder.buildFrontPlaqueTexture(card, this.variant);
        this.sideTex = CardPrintBuilder.buildSideEdgeTexture(card.edgeColor);
        this.charTex = CardPrintBuilder.buildCharacterTexture(card, assets.characterBodyTexture);
        this.sharedBackTex = CardPrintBuilder.getSharedBackTexture();
        this.sharedGlitterTex = CardPrintBuilder.getSharedGlitterTexture();

        // Materials
        this.frontMat = new Material();
        if (assets.holoEffect) {
            this.frontMat.initialize({ effectAsset: assets.holoEffect, technique: 0 });
            this.frontMat.setProperty('basePrintTex', this.frontBaseTex);
            this.frontMat.setProperty('plaqueTex', this.frontPlaqueTex);
            this.frontMat.setProperty('glitterTex', this.sharedGlitterTex);
        } else {
            this.frontMat.initialize({ effectAsset: assets.baseEffect, technique: 0 });
            this.frontMat.setProperty('mainTexture', this.frontBaseTex);
            this.frontMat.setProperty('mainColor', Color.WHITE);
        }

        this.backMat = new Material();
        this.backMat.initialize({ effectAsset: assets.baseEffect, technique: 0 });
        this.backMat.setProperty('mainTexture', this.sharedBackTex);
        this.backMat.setProperty('mainColor', Color.WHITE);

        this.sideMat = new Material();
        this.sideMat.initialize({ effectAsset: assets.baseEffect, technique: 0 });
        this.sideMat.setProperty('mainTexture', this.sideTex);
        this.sideMat.setProperty('mainColor', Color.WHITE);

        this.charMat = new Material();
        this.charMat.initialize({ effectAsset: assets.baseEffect, technique: 1 });
        this.charMat.setProperty('mainTexture', this.charTex);
        this.charMat.setProperty('mainColor', Color.WHITE);

        // Assemble nodes
        this.frontNode = this.createPartNode('CardFront', this.frontMesh, this.frontMat);
        this.backNode = this.createPartNode('CardBack', this.backMesh, this.backMat);
        this.sideNode = this.createPartNode('CardSide', this.sideMesh, this.sideMat);
        this.charNode = this.createPartNode('CardCharacter', this.charMesh, this.charMat);

        this.charNode.setPosition(
            this.charLayout.centerX,
            this.charLayout.centerY,
            this.charLayout.frontZ + this.charLayout.popZ,
        );

        this.syncHoloUniforms();
    }

    /** Switches displayed card definition in-place without allocating new meshes/materials/textures. */
    public setCard(card: CardDefinition, characterBodyTexture: Texture2D): void {
        this.card = card;
        this.holoConfig = resolveCardHoloConfig(card.rarity, this.variant);
        CardPrintBuilder.buildFrontBaseTexture(card, this.frontBaseTex);
        CardPrintBuilder.buildFrontPlaqueTexture(card, this.variant, this.frontPlaqueTex);
        CardPrintBuilder.buildSideEdgeTexture(card.edgeColor, this.sideTex);
        CardPrintBuilder.buildCharacterTexture(card, characterBodyTexture, this.charTex);
        if (this.usingHoloShader) {
            this.frontMat.setProperty('basePrintTex', this.frontBaseTex);
            this.frontMat.setProperty('plaqueTex', this.frontPlaqueTex);
        } else {
            this.frontMat.setProperty('mainTexture', this.frontBaseTex);
        }
        this.sideMat.setProperty('mainTexture', this.sideTex);
        this.charMat.setProperty('mainTexture', this.charTex);
        this.syncHoloUniforms();
    }

    public setFoilVariant(variant: CardFoilVariant): void {
        if (this.variant === variant) return;
        this.variant = variant;
        this.holoConfig = resolveCardHoloConfig(this.card.rarity, this.variant);
        CardPrintBuilder.buildFrontPlaqueTexture(this.card, this.variant, this.frontPlaqueTex);
        if (this.usingHoloShader) {
            this.frontMat.setProperty('plaqueTex', this.frontPlaqueTex);
        }
        this.syncHoloUniforms();
    }

    public setHoloEnabled(enabled: boolean): void {
        if (this.holoEnabled === enabled) return;
        this.holoEnabled = enabled;
        this.syncHoloUniforms();
    }

    public setDebugLayerMode(mode: HoloDebugLayerMode): void {
        if (this.debugLayer === mode) return;
        this.debugLayer = mode;
        this.syncHoloUniforms();
    }

    /** Updates shader uniforms from CSS-convention optical tilt degrees (`[-24, +24]`). */
    public setOpticalTilt(rxDeg: number, tiltRyDeg: number): void {
        this.optics = computeOpticalHoloParams(rxDeg, tiltRyDeg);
        this.syncHoloUniforms();
    }

    public setHoloParams(params: OpticalHoloParams): void {
        this.optics = params;
        this.syncHoloUniforms();
    }

    public setEulerAngles(rx: number, ry: number, rz: number): void {
        this.root.setRotationFromEuler(rx, ry, rz);
    }

    public getOptics(): OpticalHoloParams {
        return { ...this.optics };
    }

    public getFoilVariant(): CardFoilVariant {
        return this.variant;
    }

    public getHoloEnabled(): boolean {
        return this.holoEnabled;
    }

    public getDebugLayerMode(): HoloDebugLayerMode {
        return this.debugLayer;
    }

    public getMeshCount(): number {
        return 4;
    }

    public getCharPopWorldZ(): number {
        return this.charLayout.frontZ + this.charLayout.popZ;
    }

    public getResourceStats(): CardResourceStats {
        // Owned: frontBase (1024x1434), frontPlaque (1024x1434), char (512x512), side (16x64)
        const ownedBytes = 1024 * 1434 * 4 * 2 + 512 * 512 * 4 + 16 * 64 * 4;
        return {
            meshCount: 4,
            materialCount: 4,
            ownedTextureCount: 4,
            sharedTextureCount: 2,
            estimatedTotalBytes: ownedBytes,
        };
    }

    public destroy(): void {
        this.frontMesh.destroy();
        this.backMesh.destroy();
        this.sideMesh.destroy();
        this.charMesh.destroy();

        this.frontMat.destroy();
        this.backMat.destroy();
        this.sideMat.destroy();
        this.charMat.destroy();

        this.frontBaseTex.destroy();
        this.frontPlaqueTex.destroy();
        this.sideTex.destroy();
        this.charTex.destroy();

        if (this.root.isValid) {
            this.root.destroy();
        }
    }

    private syncHoloUniforms(): void {
        if (!this.usingHoloShader) return;
        const packed = packHoloUniforms(this.holoConfig, this.optics, this.holoEnabled, this.debugLayer);
        this.tmpOptics.set(packed.opticsParams[0], packed.opticsParams[1], packed.opticsParams[2], packed.opticsParams[3]);
        this.tmpStyleA.set(packed.holoStyleA[0], packed.holoStyleA[1], packed.holoStyleA[2], packed.holoStyleA[3]);
        this.tmpStyleB.set(packed.holoStyleB[0], packed.holoStyleB[1], packed.holoStyleB[2], packed.holoStyleB[3]);
        this.tmpStyleC.set(packed.holoStyleC[0], packed.holoStyleC[1], packed.holoStyleC[2], packed.holoStyleC[3]);
        this.tmpDebug.set(packed.debugParams[0], packed.debugParams[1], packed.debugParams[2], packed.debugParams[3]);

        this.frontMat.setProperty('opticsParams', this.tmpOptics);
        this.frontMat.setProperty('holoStyleA', this.tmpStyleA);
        this.frontMat.setProperty('holoStyleB', this.tmpStyleB);
        this.frontMat.setProperty('holoStyleC', this.tmpStyleC);
        this.frontMat.setProperty('debugParams', this.tmpDebug);
    }

    private createPartNode(name: string, mesh: Mesh, mat: Material): Node {
        const node = new Node(name);
        node.parent = this.root;
        const mr = node.addComponent(MeshRenderer);
        mr.mesh = mesh;
        mr.setSharedMaterial(mat, 0);
        return node;
    }
}
