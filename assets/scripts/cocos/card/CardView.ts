import { Color, EffectAsset, Material, Mesh, MeshRenderer, Node, Texture2D, Vec3, utils } from 'cc';
import type { CardDefinition } from '../../core/card/CardData';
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
    characterBodyTexture: Texture2D;
}

/**
 * Cocos 3D view for a single collectible card:
 * solid rounded-corner Front / Back / Side body meshes plus an independent Z-offset Character Quad.
 */
export class CardView {
    public readonly root: Node;
    public readonly dims: CardDimensions = DEFAULT_CARD_DIMENSIONS;
    public readonly charLayout: CardCharQuadLayout;
    public readonly card: CardDefinition;

    private readonly frontMesh: Mesh;
    private readonly backMesh: Mesh;
    private readonly sideMesh: Mesh;
    private readonly charMesh: Mesh;

    private readonly frontMat: Material;
    private readonly backMat: Material;
    private readonly sideMat: Material;
    private readonly charMat: Material;

    private readonly frontTex: Texture2D;
    private readonly backTex: Texture2D;
    private readonly sideTex: Texture2D;
    private readonly charTex: Texture2D;

    private readonly frontNode: Node;
    private readonly backNode: Node;
    private readonly sideNode: Node;
    private readonly charNode: Node;

    constructor(parent: Node, card: CardDefinition, assets: CardViewAssets) {
        this.card = card;
        this.charLayout = computeCardCharQuadLayout(this.dims);

        this.root = new Node(`CardRoot_${card.id}`);
        this.root.parent = parent;

        // Build meshes
        this.frontMesh = createCocosMeshFromRaw(buildCardFrontMesh(this.dims));
        this.backMesh = createCocosMeshFromRaw(buildCardBackMesh(this.dims));
        this.sideMesh = createCocosMeshFromRaw(buildCardSideMesh(this.dims));
        this.charMesh = createCocosMeshFromRaw(buildCardCharacterQuadMesh(this.charLayout));

        // Build Canvas textures
        this.frontTex = CardPrintBuilder.buildFrontTexture(card);
        this.backTex = CardPrintBuilder.buildBackTexture();
        this.sideTex = CardPrintBuilder.buildSideEdgeTexture(card.edgeColor);
        this.charTex = CardPrintBuilder.buildCharacterTexture(card, assets.characterBodyTexture);

        // Build base Unlit materials (front/back/side opaque, character cutout transparent)
        this.frontMat = new Material();
        this.frontMat.initialize({ effectAsset: assets.baseEffect, technique: 0 });
        this.frontMat.setProperty('mainTexture', this.frontTex);
        this.frontMat.setProperty('mainColor', Color.WHITE);

        this.backMat = new Material();
        this.backMat.initialize({ effectAsset: assets.baseEffect, technique: 0 });
        this.backMat.setProperty('mainTexture', this.backTex);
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
    }

    public setEulerAngles(rx: number, ry: number, rz: number): void {
        this.root.setRotationFromEuler(rx, ry, rz);
    }

    public getMeshCount(): number {
        return 4;
    }

    public getCharPopWorldZ(): number {
        return this.charLayout.frontZ + this.charLayout.popZ;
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

        this.frontTex.destroy();
        this.backTex.destroy();
        this.sideTex.destroy();
        this.charTex.destroy();

        if (this.root.isValid) {
            this.root.destroy();
        }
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
