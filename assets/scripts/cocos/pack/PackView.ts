import { Color, EffectAsset, Material, Mesh, MeshRenderer, Node, Texture2D, Vec3, Vec4, primitives, utils } from 'cc';
import {
    DEFAULT_PACK_DIMENSIONS,
    type PackDimensions,
    type RawMeshData,
    buildBackMesh,
    buildFrontMesh,
    buildSideGussetMesh,
    getPillowSurfaceZ,
} from '../../core/pack/PackGeometry';
import type { PackMotionFrameState } from '../../core/pack/PackMotionController';
import {
    GOD_PACK_THEME,
    MASCOT_RIG_CONFIG,
    PACK_THEMES,
    type PackTheme,
    hexToRgb01,
} from '../../core/pack/PackThemeData';
import { PackPrintBuilder } from './PackPrintBuilder';

function rawMeshToCocosMesh(raw: RawMeshData): Mesh {
    const geom: primitives.IGeometry = {
        positions: raw.positions,
        normals: raw.normals,
        uvs: raw.uvs,
        indices: raw.indices,
        minPos: new Vec3(raw.minPos[0], raw.minPos[1], raw.minPos[2]),
        maxPos: new Vec3(raw.maxPos[0], raw.maxPos[1], raw.maxPos[2]),
    };
    return utils.MeshUtils.createMesh(geom);
}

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

export interface PackViewAssets {
    foilEffect: EffectAsset;
    mascotEffect: EffectAsset;
    mascotTexture: Texture2D;
}

/**
 * Cocos 3D view for the sealed booster pack: Front, Back (with center fin),
 * continuous rounded Side Gussets, and layered Mascot + Eyes + Mouth rig.
 */
export class PackView {
    public readonly root: Node;
    public readonly dims: PackDimensions = DEFAULT_PACK_DIMENSIONS;

    private frontMat: Material;
    private backMat: Material;
    private sideMat: Material;
    private mascotBodyMat: Material;
    private mascotShadowMat: Material;
    private eyeMat: Material;
    private mouthMat: Material;

    private frontPrintTex: Texture2D;
    private backPrintTex: Texture2D;
    private creaseTex: Texture2D;
    private eyeTex: Texture2D;
    private mouthTex: Texture2D;

    private eyeLeftNode: Node;
    private eyeRightNode: Node;
    private eyeLeftBasePos = new Vec3();
    private eyeRightBasePos = new Vec3();

    // Scratch vectors to avoid per-frame object allocations
    private readonly tmpPos = new Vec3();
    private readonly tmpEuler = new Vec3();
    private readonly tmpScale = new Vec3(1, 1, 1);
    private readonly tmpFoilParams = new Vec4();
    private readonly tmpHueParams = new Vec4();
    private readonly tmpBaseColor = new Vec4();
    private readonly tmpHighlightColor = new Vec4();
    private readonly tmpShadowColor = new Vec4();
    private readonly tmpModeParams = new Vec4();

    private themeIndex = 2; // VIOLET default
    private isGodPack = false;
    private readonly createdMeshes: Mesh[] = [];

    constructor(parent: Node, assets: PackViewAssets) {
        this.root = new Node('PackRoot');
        this.root.parent = parent;

        // Pre-bake per-pack textures once (never per frame)
        this.creaseTex = PackPrintBuilder.buildCreaseMap();
        this.eyeTex = PackPrintBuilder.buildEyeTexture();
        this.mouthTex = PackPrintBuilder.buildMouthTexture();
        const initTheme = PACK_THEMES[this.themeIndex];
        this.frontPrintTex = PackPrintBuilder.buildFrontPrint(initTheme, this.isGodPack);
        this.backPrintTex = PackPrintBuilder.buildBackPrint(this.isGodPack);

        // Initialize materials
        this.frontMat = this.createFoilMaterial(assets.foilEffect, false, false, this.frontPrintTex);
        this.backMat = this.createFoilMaterial(assets.foilEffect, true, false, this.backPrintTex);
        this.sideMat = this.createFoilMaterial(assets.foilEffect, false, true, this.frontPrintTex);

        this.mascotShadowMat = this.createMascotMaterial(assets.mascotEffect, assets.mascotTexture, 0.42, true);
        this.mascotBodyMat = this.createMascotMaterial(assets.mascotEffect, assets.mascotTexture, 1.0, false);
        this.eyeMat = this.createMascotMaterial(assets.mascotEffect, this.eyeTex, 1.0, false);
        this.mouthMat = this.createMascotMaterial(assets.mascotEffect, this.mouthTex, 1.0, false);

        // Build procedural pouch meshes
        this.attachMeshNode('Front', buildFrontMesh(this.dims), this.frontMat);
        this.attachMeshNode('Back', buildBackMesh(this.dims), this.backMat);
        this.attachMeshNode('Sides', buildSideGussetMesh(this.dims), this.sideMat);

        // Build mascot rig on the front face (`styles.css:839-883`)
        const mascotParent = new Node('MascotRig');
        mascotParent.parent = this.root;
        const mascotSize = this.dims.width * 0.78;
        const mascotCenterY = (0.5 - (0.295 + (0.78 * 0.69) * 0.5)) * this.dims.height;
        const surfaceZ = getPillowSurfaceZ(0.5, 0.564, this.dims);
        mascotParent.setPosition(0, mascotCenterY, surfaceZ + 0.014);

        const bodyQuad = createUiUvQuadMesh(mascotSize, mascotSize);
        this.createdMeshes.push(bodyQuad);

        const shadowNode = new Node('MascotShadow');
        shadowNode.parent = mascotParent;
        shadowNode.setPosition(0, -mascotSize * 0.04, -0.006);
        this.addQuadRenderer(shadowNode, bodyQuad, this.mascotShadowMat);

        const bodyNode = new Node('MascotBody');
        bodyNode.parent = mascotParent;
        bodyNode.setPosition(0, 0, 0);
        this.addQuadRenderer(bodyNode, bodyQuad, this.mascotBodyMat);

        const eyeW = (MASCOT_RIG_CONFIG.eyeLeft.size / 100) * mascotSize;
        const eyeH = eyeW * 1.18;
        const eyeQuad = createUiUvQuadMesh(eyeW, eyeH);
        this.createdMeshes.push(eyeQuad);

        this.eyeLeftBasePos.set(
            ((MASCOT_RIG_CONFIG.eyeLeft.x + MASCOT_RIG_CONFIG.eyeLeft.size * 0.5) / 100 - 0.5) * mascotSize,
            (0.5 - (MASCOT_RIG_CONFIG.eyeLeft.y + MASCOT_RIG_CONFIG.eyeLeft.size * 1.18 * 0.5) / 100) * mascotSize,
            0.004,
        );
        this.eyeLeftNode = new Node('EyeLeft');
        this.eyeLeftNode.parent = mascotParent;
        this.eyeLeftNode.setPosition(this.eyeLeftBasePos);
        this.addQuadRenderer(this.eyeLeftNode, eyeQuad, this.eyeMat);

        this.eyeRightBasePos.set(
            ((MASCOT_RIG_CONFIG.eyeRight.x + MASCOT_RIG_CONFIG.eyeRight.size * 0.5) / 100 - 0.5) * mascotSize,
            (0.5 - (MASCOT_RIG_CONFIG.eyeRight.y + MASCOT_RIG_CONFIG.eyeRight.size * 1.18 * 0.5) / 100) * mascotSize,
            0.004,
        );
        this.eyeRightNode = new Node('EyeRight');
        this.eyeRightNode.parent = mascotParent;
        this.eyeRightNode.setPosition(this.eyeRightBasePos);
        this.addQuadRenderer(this.eyeRightNode, eyeQuad, this.eyeMat);

        const mouthW = (MASCOT_RIG_CONFIG.mouth.width / 100) * mascotSize;
        const mouthH = mouthW * 0.5;
        const mouthQuad = createUiUvQuadMesh(mouthW, mouthH);
        this.createdMeshes.push(mouthQuad);

        const mouthNode = new Node('Mouth');
        mouthNode.parent = mascotParent;
        mouthNode.setPosition(
            ((MASCOT_RIG_CONFIG.mouth.x + MASCOT_RIG_CONFIG.mouth.width * 0.5) / 100 - 0.5) * mascotSize,
            (0.5 - (MASCOT_RIG_CONFIG.mouth.y + MASCOT_RIG_CONFIG.mouth.width * 0.5 * 0.5) / 100) * mascotSize,
            0.004,
        );
        this.addQuadRenderer(mouthNode, mouthQuad, this.mouthMat);

        this.syncThemeAndPrint(false);
    }

    public setTheme(index: number): void {
        const clamped = ((index % PACK_THEMES.length) + PACK_THEMES.length) % PACK_THEMES.length;
        if (clamped === this.themeIndex) return;
        this.themeIndex = clamped;
        this.syncThemeAndPrint(true);
    }

    public getTheme(): PackTheme {
        return this.isGodPack ? GOD_PACK_THEME : PACK_THEMES[this.themeIndex];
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

    public applyMotionState(state: PackMotionFrameState): void {
        this.tmpPos.set(state.position[0], state.position[1], state.position[2]);
        this.root.setPosition(this.tmpPos);

        this.tmpEuler.set(state.eulerDeg[0], state.eulerDeg[1], state.eulerDeg[2]);
        this.root.setRotationFromEuler(this.tmpEuler);

        const px = state.pupilOffset[0];
        const py = state.pupilOffset[1];
        this.tmpPos.set(this.eyeLeftBasePos.x + px, this.eyeLeftBasePos.y + py, this.eyeLeftBasePos.z);
        this.eyeLeftNode.setPosition(this.tmpPos);
        this.tmpPos.set(this.eyeRightBasePos.x + px, this.eyeRightBasePos.y + py, this.eyeRightBasePos.z);
        this.eyeRightNode.setPosition(this.tmpPos);

        this.tmpScale.set(1, state.eyeScaleY, 1);
        this.eyeLeftNode.setScale(this.tmpScale);
        this.eyeRightNode.setScale(this.tmpScale);

        this.tmpFoilParams.set(
            state.shader.glintX,
            state.shader.glintOpacity,
            state.shader.shinePosition,
            state.shader.shineOpacity,
        );
        this.frontMat.setProperty('foilParams', this.tmpFoilParams);
        this.backMat.setProperty('foilParams', this.tmpFoilParams);

        this.tmpHueParams.set(state.shader.hueShift, 0, 0, 0);
        this.mascotBodyMat.setProperty('hueParams', this.tmpHueParams);
    }

    public getMeshCount(): number {
        return this.createdMeshes.length;
    }

    public destroy(): void {
        this.frontMat.destroy();
        this.backMat.destroy();
        this.sideMat.destroy();
        this.mascotBodyMat.destroy();
        this.mascotShadowMat.destroy();
        this.eyeMat.destroy();
        this.mouthMat.destroy();
        this.frontPrintTex.destroy();
        this.backPrintTex.destroy();
        this.creaseTex.destroy();
        this.eyeTex.destroy();
        this.mouthTex.destroy();
        for (const m of this.createdMeshes) {
            m.destroy();
        }
        this.root.destroy();
    }

    private attachMeshNode(name: string, raw: RawMeshData, mat: Material): void {
        const node = new Node(name);
        node.parent = this.root;
        const mesh = rawMeshToCocosMesh(raw);
        this.createdMeshes.push(mesh);
        const mr = node.addComponent(MeshRenderer);
        mr.mesh = mesh;
        mr.setSharedMaterial(mat, 0);
        mr.shadowCastingMode = 0;
        mr.receiveShadow = 0;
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

    private createMascotMaterial(
        effectAsset: EffectAsset,
        texture: Texture2D,
        alpha: number,
        isShadow: boolean,
    ): Material {
        const mat = new Material();
        mat.initialize({ effectAsset });
        mat.setProperty('mainTexture', texture);
        mat.setProperty('tintColor', new Color(255, 255, 255, Math.round(alpha * 255)));
        mat.setProperty('hueParams', new Vec4(0, isShadow ? 1 : 0, 0, 0));
        return mat;
    }

    private syncThemeAndPrint(rebuildTextures: boolean): void {
        const theme = PACK_THEMES[this.themeIndex];
        if (rebuildTextures) {
            PackPrintBuilder.buildFrontPrint(theme, this.isGodPack, this.frontPrintTex);
            PackPrintBuilder.buildBackPrint(this.isGodPack, this.backPrintTex);
        }

        const [br, bg, bb] = hexToRgb01(theme.color);
        const [hr, hg, hb] = hexToRgb01(theme.highlight);
        const [sr, sg, sb] = hexToRgb01(theme.shadow);

        this.tmpBaseColor.set(br, bg, bb, 1);
        this.tmpHighlightColor.set(hr, hg, hb, 1);
        this.tmpShadowColor.set(sr, sg, sb, 1);

        const mats = [this.frontMat, this.backMat, this.sideMat];
        for (let i = 0; i < mats.length; i++) {
            const mat = mats[i];
            mat.setProperty('baseColor', this.tmpBaseColor);
            mat.setProperty('highlightColor', this.tmpHighlightColor);
            mat.setProperty('shadowColor', this.tmpShadowColor);
            this.tmpModeParams.set(this.isGodPack ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0, this.dims.crimpRatio);
            mat.setProperty('modeParams', this.tmpModeParams);
        }

        this.frontMat.setProperty('printMap', this.frontPrintTex);
        this.backMat.setProperty('printMap', this.backPrintTex);
    }
}
