import { Color, EffectAsset, Material, Mesh, MeshRenderer, Node, Texture2D, Vec3, Vec4, primitives, utils } from 'cc';
import {
    DEFAULT_PACK_DIMENSIONS,
    type PackDimensions,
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
import {
    type TearContour97,
    type TearDirection,
    generateTearLine,
} from '../../core/pack/TearGeometry';
import { buildTearMeshBundle } from '../../core/pack/TearMeshBuilder';
import { DynamicPackMesh } from './DynamicPackMesh';
import { PackPrintBuilder } from './PackPrintBuilder';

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

export interface PackDynamicMeshStats {
    meshUpdateMs: number;
    totalVertices: number;
    totalIndices: number;
    tearProgress: number;
    tearDirection: TearDirection;
    stripInspectMode: StripInspectMode;
}

export interface PackViewAssets {
    foilEffect: EffectAsset;
    mascotEffect: EffectAsset;
    lipEffect: EffectAsset;
    mascotTexture: Texture2D;
}

/**
 * Cocos 3D view for the booster pack: dynamic tearable Front / Back (with center fin) /
 * continuous Side Gussets, complementary TearStrip + Silver Lining + Foil Lips,
 * and a single-quad shader-composited Mascot rig (body + drop shadow + eyes + mouth).
 */
export class PackView {
    public readonly root: Node;
    public readonly stripRoot: Node;
    public readonly dims: PackDimensions = DEFAULT_PACK_DIMENSIONS;

    private frontMat: Material;
    private backMat: Material;
    private sideMat: Material;
    private mascotMat: Material;
    private lipMat: Material;
    private liningMat: Material;

    private frontPrintTex: Texture2D;
    private backPrintTex: Texture2D;
    private creaseTex: Texture2D;
    private eyeTex: Texture2D;
    private mouthTex: Texture2D;

    private readonly bodyFrontMesh: DynamicPackMesh;
    private readonly bodyBackMesh: DynamicPackMesh;
    private readonly bodySidesMesh: DynamicPackMesh;
    private readonly bodyLipFrontMesh: DynamicPackMesh;
    private readonly bodyLipBackMesh: DynamicPackMesh;

    private readonly stripFrontMesh: DynamicPackMesh;
    private readonly stripLiningMesh: DynamicPackMesh;
    private readonly stripBackMesh: DynamicPackMesh;
    private readonly stripSidesMesh: DynamicPackMesh;
    private readonly stripLipFrontMesh: DynamicPackMesh;

    private readonly dynamicMeshes: DynamicPackMesh[] = [];
    private readonly createdMeshes: Mesh[] = [];

    // Scratch vectors to avoid per-frame object allocations
    private readonly tmpPos = new Vec3();
    private readonly tmpEuler = new Vec3();
    private readonly tmpFoilParams = new Vec4();
    private readonly tmpHueParams = new Vec4(0, 0.42, 0.04, 0);
    private readonly tmpExprParams = new Vec4(0, 0, 1, 0);
    private readonly tmpBaseColor = new Vec4();
    private readonly tmpHighlightColor = new Vec4();
    private readonly tmpShadowColor = new Vec4();
    private readonly tmpModeParams = new Vec4();
    private readonly tmpLipModeParams = new Vec4(0, 0, 0, 0);
    private readonly tmpLiningModeParams = new Vec4(1, 0, 0, 0);

    private themeIndex = 2; // VIOLET default
    private isGodPack = false;

    private tearContour: TearContour97 = generateTearLine();
    private tearProgress = 0;
    private tearDirection: TearDirection = 1;
    private stripInspectMode: StripInspectMode = 'in-place';
    private lastMeshUpdateMs = 0;
    private totalDynamicVertices = 0;
    private totalDynamicIndices = 0;

    constructor(parent: Node, assets: PackViewAssets) {
        this.root = new Node('PackRoot');
        this.root.parent = parent;

        this.stripRoot = new Node('TearStripRoot');
        this.stripRoot.parent = this.root;

        // Pre-bake per-pack textures once (never per frame)
        this.creaseTex = PackPrintBuilder.buildCreaseMap();
        this.eyeTex = PackPrintBuilder.buildEyeTexture();
        this.mouthTex = PackPrintBuilder.buildMouthTexture();
        const initTheme = PACK_THEMES[this.themeIndex];
        this.frontPrintTex = PackPrintBuilder.buildFrontPrint(initTheme, this.isGodPack);
        this.backPrintTex = PackPrintBuilder.buildBackPrint(this.isGodPack);

        // Initialize foil, lip/lining & single-quad composite mascot materials
        this.frontMat = this.createFoilMaterial(assets.foilEffect, false, false, this.frontPrintTex);
        this.backMat = this.createFoilMaterial(assets.foilEffect, true, false, this.backPrintTex);
        this.sideMat = this.createFoilMaterial(assets.foilEffect, false, true, this.frontPrintTex);
        this.mascotMat = this.createCompositeMascotMaterial(assets.mascotEffect, assets.mascotTexture);
        this.lipMat = this.createLipMaterial(assets.lipEffect, false);
        this.liningMat = this.createLipMaterial(assets.lipEffect, true);

        // Build pre-allocated dynamic meshes for Body & TearStrip
        this.bodyFrontMesh = new DynamicPackMesh(this.root, 'BodyFront', this.frontMat, 28000, 42000);
        this.bodyBackMesh = new DynamicPackMesh(this.root, 'BodyBack', this.backMat, 28000, 42000);
        this.bodySidesMesh = new DynamicPackMesh(this.root, 'BodySides', this.sideMat, 2048, 8192);
        this.bodyLipFrontMesh = new DynamicPackMesh(this.root, 'BodyLipFront', this.lipMat, 2500, 4500);
        this.bodyLipBackMesh = new DynamicPackMesh(this.root, 'BodyLipBack', this.lipMat, 2500, 4500);

        this.stripFrontMesh = new DynamicPackMesh(this.stripRoot, 'StripFront', this.frontMat, 7000, 12000);
        this.stripLiningMesh = new DynamicPackMesh(this.stripRoot, 'StripLining', this.liningMat, 7000, 12000);
        this.stripBackMesh = new DynamicPackMesh(this.stripRoot, 'StripBack', this.backMat, 7000, 12000);
        this.stripSidesMesh = new DynamicPackMesh(this.stripRoot, 'StripSides', this.sideMat, 1500, 4096);
        this.stripLipFrontMesh = new DynamicPackMesh(this.stripRoot, 'StripLipFront', this.lipMat, 2500, 4500);

        this.dynamicMeshes.push(
            this.bodyFrontMesh,
            this.bodyBackMesh,
            this.bodySidesMesh,
            this.bodyLipFrontMesh,
            this.bodyLipBackMesh,
            this.stripFrontMesh,
            this.stripLiningMesh,
            this.stripBackMesh,
            this.stripSidesMesh,
            this.stripLipFrontMesh,
        );

        // Build single composite mascot quad on the front face (`styles.css:839-883`)
        const mascotSize = this.dims.width * 0.78;
        const mascotCenterY = (0.5 - (0.295 + (0.78 * 0.69) * 0.5)) * this.dims.height;
        const surfaceZ = getPillowSurfaceZ(0.5, 0.564, this.dims);
        const mascotNode = new Node('MascotQuad');
        mascotNode.parent = this.root;
        mascotNode.setPosition(0, mascotCenterY, surfaceZ + 0.012);

        const mascotQuad = createUiUvQuadMesh(mascotSize, mascotSize);
        this.createdMeshes.push(mascotQuad);
        this.addQuadRenderer(mascotNode, mascotQuad, this.mascotMat);

        this.syncThemeAndPrint(false);
        this.rebuildTearMeshes(this.tearContour, 0, 1);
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

    /**
     * Updates dynamic tear geometry only when contour/progress/direction actually changed.
     * Changing `inspectMode` alone repositions `TearStripRoot` without regenerating meshes.
     */
    public setTearState(
        contour: TearContour97,
        progress: number,
        direction: TearDirection,
        inspectMode: StripInspectMode = this.stripInspectMode,
        forceRebuild = false,
    ): void {
        const clampedP = Math.max(0, Math.min(1, progress));
        const geomChanged =
            forceRebuild ||
            contour !== this.tearContour ||
            Math.abs(clampedP - this.tearProgress) > 1e-6 ||
            direction !== this.tearDirection;

        this.stripInspectMode = inspectMode;

        if (geomChanged) {
            this.rebuildTearMeshes(contour, clampedP, direction);
        }
        this.applyStripInspectTransform();
    }

    public setStripInspectMode(mode: StripInspectMode): void {
        if (this.stripInspectMode === mode) return;
        this.stripInspectMode = mode;
        this.applyStripInspectTransform();
    }

    public getDynamicStats(): PackDynamicMeshStats {
        return {
            meshUpdateMs: this.lastMeshUpdateMs,
            totalVertices: this.totalDynamicVertices,
            totalIndices: this.totalDynamicIndices,
            tearProgress: this.tearProgress,
            tearDirection: this.tearDirection,
            stripInspectMode: this.stripInspectMode,
        };
    }

    public applyMotionState(state: PackMotionFrameState): void {
        this.tmpPos.set(state.position[0], state.position[1], state.position[2]);
        this.root.setPosition(this.tmpPos);

        this.tmpEuler.set(state.eulerDeg[0], state.eulerDeg[1], state.eulerDeg[2]);
        this.root.setRotationFromEuler(this.tmpEuler);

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

        this.tmpLiningModeParams.set(1, state.shader.glintX, 0, 0);
        this.liningMat.setProperty('modeParams', this.tmpLiningModeParams);

        this.tmpHueParams.set(state.shader.hueShift, 0.42, 0.04, 0);
        this.mascotMat.setProperty('hueParams', this.tmpHueParams);

        this.tmpExprParams.set(state.pupilOffset[0], state.pupilOffset[1], state.eyeScaleY, 0);
        this.mascotMat.setProperty('exprParams', this.tmpExprParams);
    }

    public getMeshCount(): number {
        let activeDynamic = 0;
        for (let i = 0; i < this.dynamicMeshes.length; i++) {
            if (this.dynamicMeshes[i].getIndexCount() > 0) activeDynamic++;
        }
        return activeDynamic + this.createdMeshes.length;
    }

    public destroy(): void {
        this.frontMat.destroy();
        this.backMat.destroy();
        this.sideMat.destroy();
        this.mascotMat.destroy();
        this.lipMat.destroy();
        this.liningMat.destroy();
        this.frontPrintTex.destroy();
        this.backPrintTex.destroy();
        this.creaseTex.destroy();
        this.eyeTex.destroy();
        this.mouthTex.destroy();
        for (const dm of this.dynamicMeshes) {
            dm.destroy();
        }
        for (const m of this.createdMeshes) {
            m.destroy();
        }
        this.root.destroy();
    }

    private rebuildTearMeshes(contour: TearContour97, progress: number, direction: TearDirection): void {
        const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.tearContour = contour;
        this.tearProgress = progress;
        this.tearDirection = direction;

        const bundle = buildTearMeshBundle(contour, progress, direction, this.dims);
        this.bodyFrontMesh.update(bundle.bodyFront);
        this.bodyBackMesh.update(bundle.bodyBack);
        this.bodySidesMesh.update(bundle.bodySides);
        this.bodyLipFrontMesh.update(bundle.bodyLipFront);
        this.bodyLipBackMesh.update(bundle.bodyLipBack);

        this.stripFrontMesh.update(bundle.stripFront);
        this.stripLiningMesh.update(bundle.stripLining);
        this.stripBackMesh.update(bundle.stripBack);
        this.stripSidesMesh.update(bundle.stripSides);
        this.stripLipFrontMesh.update(bundle.stripLipFront);

        let verts = 0;
        let idxs = 0;
        for (let i = 0; i < this.dynamicMeshes.length; i++) {
            verts += this.dynamicMeshes[i].getVertexCount();
            idxs += this.dynamicMeshes[i].getIndexCount();
        }
        this.totalDynamicVertices = verts;
        this.totalDynamicIndices = idxs;
        const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.lastMeshUpdateMs = Number((t1 - t0).toFixed(2));
    }

    private applyStripInspectTransform(): void {
        if (this.stripInspectMode === 'separate' && this.tearProgress > 1e-5) {
            this.stripRoot.setPosition(0, 0.28, 0.14);
            this.stripRoot.setRotationFromEuler(-14, 0, 0);
        } else {
            this.stripRoot.setPosition(0, 0, 0);
            this.stripRoot.setRotationFromEuler(0, 0, 0);
        }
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

    private createLipMaterial(effectAsset: EffectAsset, isLining: boolean): Material {
        const mat = new Material();
        mat.initialize({ effectAsset });
        mat.setProperty('modeParams', new Vec4(isLining ? 1 : 0, 0, 0, 0));
        return mat;
    }

    private createCompositeMascotMaterial(effectAsset: EffectAsset, bodyTexture: Texture2D): Material {
        const mat = new Material();
        mat.initialize({ effectAsset });
        mat.setProperty('mainTexture', bodyTexture);
        mat.setProperty('eyeTexture', this.eyeTex);
        mat.setProperty('mouthTexture', this.mouthTex);
        mat.setProperty('tintColor', new Color(255, 255, 255, 255));
        mat.setProperty('hueParams', new Vec4(0, 0.42, 0.04, 0));
        mat.setProperty(
            'eyeLeftRect',
            new Vec4(
                MASCOT_RIG_CONFIG.eyeLeft.x / 100,
                MASCOT_RIG_CONFIG.eyeLeft.y / 100,
                MASCOT_RIG_CONFIG.eyeLeft.size / 100,
                (MASCOT_RIG_CONFIG.eyeLeft.size * 1.18) / 100,
            ),
        );
        mat.setProperty(
            'eyeRightRect',
            new Vec4(
                MASCOT_RIG_CONFIG.eyeRight.x / 100,
                MASCOT_RIG_CONFIG.eyeRight.y / 100,
                MASCOT_RIG_CONFIG.eyeRight.size / 100,
                (MASCOT_RIG_CONFIG.eyeRight.size * 1.18) / 100,
            ),
        );
        mat.setProperty(
            'mouthRect',
            new Vec4(
                MASCOT_RIG_CONFIG.mouth.x / 100,
                MASCOT_RIG_CONFIG.mouth.y / 100,
                MASCOT_RIG_CONFIG.mouth.width / 100,
                (MASCOT_RIG_CONFIG.mouth.width * 0.5) / 100,
            ),
        );
        mat.setProperty('exprParams', new Vec4(0, 0, 1, 0));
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
