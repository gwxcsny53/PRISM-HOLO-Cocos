import { Color, EffectAsset, Material, Mesh, MeshRenderer, Node, Texture2D, Vec3, Vec4, utils } from 'cc';
import {
    type CardDefinition,
    type CardFoilVariant,
    isCharacterRigActive,
    isFullArtCard,
} from '../../core/card/CardData';
import {
    type CardCharQuadLayout,
    type CardDimensions,
    DEFAULT_CARD_DIMENSIONS,
    buildCardBackAuraQuadMesh,
    buildCardBackMesh,
    buildCardCharacterQuadMesh,
    buildCardFrontMesh,
    buildCardSideMesh,
    computeCardCharQuadLayout,
} from '../../core/card/CardGeometry';
import {
    type CardHoloConfig,
    type CardHoloCustomization,
    type HoloDebugLayerMode,
    type OpticalHoloParams,
    type PackedCardHoloUniforms,
    type ResolvedCardHoloRuntime,
    computeOpticalHoloParamsInto,
    createEmptyPackedHoloUniforms,
    packHoloUniformsInto,
    resolveCustomizedCardHolo,
} from '../../core/card/CardHoloData';
import type { CardMotionFrame } from '../../core/card/CardMotionController';
import type { RawMeshData } from '../../core/pack/PackGeometry';
import { setLayerRecursive } from '../opening/OpeningLayerUtils';
import {
    type CardFrameStyleOptions,
    CardPrintBuilder,
    type PrintTextureLease,
} from './CardPrintBuilder';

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

export interface CardBackStyleOptions {
    readonly mode: 'procedural' | 'artwork';
    readonly artworkTexture?: Texture2D | null;
    readonly crestTexture?: Texture2D | null;
    readonly showCrest: boolean;
    readonly showRarityRim: boolean;
}

export interface CardAuraStyleOptions {
    readonly enabled: boolean;
    readonly intensity: number;
}

export interface CardViewAssets {
    baseEffect: EffectAsset;
    holoEffect?: EffectAsset | null;
    charEffect?: EffectAsset | null;
    backEffect?: EffectAsset | null;
    auraEffect?: EffectAsset | null;
    characterBodyTexture: Texture2D;
    fullArtTexture?: Texture2D | null;
    /** When true, bind reference-counted cached textures from CardPrintBuilder. */
    useSharedPrintCache?: boolean;
    frameStyle?: CardFrameStyleOptions;
    backStyle?: CardBackStyleOptions;
    holoCustomization?: CardHoloCustomization;
    cardAuraStyle?: CardAuraStyleOptions;
    renderLayer?: number;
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
 * - Front (`card-holo.effect`, or full composite fallback if holoEffect missing)
 * - Back (`card-back.effect` with independent crest hover scale/glow)
 * - Side (`card-base.effect`)
 * - Character Quad (`card-character.effect` with Z-pop, blink, and Joy expression)
 * - Back Aura Quad (`card-aura.effect` for unrevealed non-Common suspense glow)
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
    private readonly auraMesh: Mesh | null;

    private readonly frontMat: Material;
    private readonly backMat: Material;
    private readonly sideMat: Material;
    private readonly charMat: Material;
    private readonly auraMat: Material | null;

    private frontBaseTex: Texture2D;
    private frontPlaqueTex: Texture2D | null;
    private sideTex: Texture2D;
    private charBodyTex: Texture2D;
    private charJoyTex: Texture2D | null;
    private readonly ownsPrintTextures: boolean;

    // Active reference-counted leases when `ownsPrintTextures === false`
    private frontBaseLease: PrintTextureLease | null = null;
    private frontPlaqueLease: PrintTextureLease | null = null;
    private sideLease: PrintTextureLease | null = null;
    private charBodyLease: PrintTextureLease | null = null;
    private charJoyLease: PrintTextureLease | null = null;

    // Shared across CardView instances; NEVER destroyed in instance `destroy()`.
    private readonly sharedBackBaseTex: Texture2D;
    private readonly sharedBackCrestTex: Texture2D;
    private readonly sharedGlitterTex: Texture2D;
    private readonly sharedEyeTex: Texture2D;
    private readonly sharedMouthTex: Texture2D;

    private readonly frontNode: Node;
    private readonly backNode: Node;
    private readonly sideNode: Node;
    private readonly charNode: Node;
    private readonly auraNode: Node | null;

    // Pre-allocated uniform scratch buffers (zero per-frame heap churn in CardView)
    private readonly optics: OpticalHoloParams = {
        rxDeg: 0,
        tiltRyDeg: 0,
        nx: 0,
        ny: 0,
        px: 50,
        py: 50,
        pxNorm: 0.5,
        pyNorm: 0.5,
        hyp: 0,
    };
    private readonly packedUniforms: PackedCardHoloUniforms = createEmptyPackedHoloUniforms();
    private readonly tmpOptics = new Vec4();
    private readonly tmpStyleA = new Vec4();
    private readonly tmpStyleB = new Vec4();
    private readonly tmpStyleC = new Vec4();
    private readonly tmpDebug = new Vec4();
    private readonly tmpFx = new Vec4(1, 1, 0, 0);
    private readonly tmpRainbow0 = new Vec4(1, 117 / 255, 168 / 255, 1);
    private readonly tmpRainbow1 = new Vec4(1, 209 / 255, 102 / 255, 1);
    private readonly tmpRainbow2 = new Vec4(158 / 255, 1, 135 / 255, 1);
    private readonly tmpRainbow3 = new Vec4(102 / 255, 227 / 255, 1, 1);
    private readonly tmpRainbow4 = new Vec4(156 / 255, 138 / 255, 1, 1);

    private readonly tmpEyeLeftRect = new Vec4();
    private readonly tmpEyeRightRect = new Vec4();
    private readonly tmpMouthRect = new Vec4();
    private readonly tmpExprA = new Vec4(1, 1, 1, 0);
    private readonly tmpExprB = new Vec4(0.86, 1, 1, 0);

    private readonly tmpAuraBorder = new Vec4(0.5, 0.5, 0.5, 0);
    private readonly tmpCrestParams = new Vec4(1, 0, 5 / 7, 0);
    private readonly tmpAuraColor = new Vec4(0.227, 0.847, 1, 0);
    private readonly tmpAuraSize = new Vec4(0.5 / 1.42, 0.5 / 1.3, 0.052 / 1.42, (1.4 * 1.3) / 1.42);

    private variant: CardFoilVariant = 'none';
    private holoEnabled = true;
    private debugLayer: HoloDebugLayerMode = 'composite';
    private readonly holoCustomization?: CardHoloCustomization;
    private readonly frameStyle?: CardFrameStyleOptions;
    private readonly hideCrestFlag: number;
    private readonly showRarityRim: boolean;
    private readonly cardAuraEnabled: boolean;
    private readonly cardAuraIntensity: number;
    private resolvedHolo: ResolvedCardHoloRuntime;
    private holoConfig: CardHoloConfig;
    private readonly usingHoloShader: boolean;
    private readonly usingCharShader: boolean;
    private readonly usingBackShader: boolean;
    private destroyed = false;

    // Dirty guards to skip redundant GPU property uploads when stationary
    private holoUniformsDirty = true;
    private lastCharShadowAlpha = -1;
    private lastClearcoatScale = -1;
    private lastEyeScaleY = -1;
    private lastNormalOpacity = -1;
    private lastNormalScale = -1;
    private lastJoyOpacity = -1;
    private lastJoyScale = -1;
    private lastCharOverallOpacity = -1;
    private lastRigActiveFlag = -1;
    private lastCrestScale = -1;
    private lastCrestGlow = -1;
    private lastAuraBorderMix = -1;
    private lastAuraAlpha = -1;

    constructor(parent: Node, card: CardDefinition, assets: CardViewAssets) {
        this.card = card;
        this.charLayout = computeCardCharQuadLayout(this.dims);
        this.holoCustomization = assets.holoCustomization;
        this.frameStyle = assets.frameStyle;
        this.hideCrestFlag = assets.backStyle ? (assets.backStyle.showCrest ? 0 : 1) : 0;
        this.showRarityRim = assets.backStyle?.showRarityRim ?? true;
        this.cardAuraEnabled = assets.cardAuraStyle?.enabled ?? true;
        this.cardAuraIntensity = assets.cardAuraStyle?.intensity ?? 1;
        this.resolvedHolo = resolveCustomizedCardHolo(card.rarity, this.variant, this.holoCustomization);
        this.holoConfig = this.resolvedHolo.config;
        this.usingHoloShader = Boolean(assets.holoEffect);
        this.usingCharShader = Boolean(assets.charEffect);
        this.usingBackShader = Boolean(assets.backEffect);
        this.ownsPrintTextures = !assets.useSharedPrintCache;

        if (!assets.holoEffect) {
            console.error('[CardView] card-holo.effect missing; falling back to full composite front texture (plaque included).');
        }

        this.root = new Node(`CardRoot_${card.id}`);
        this.root.parent = parent;

        // Meshes (`4` base + optional `-Z` back suspense aura quad = `5`)
        this.frontMesh = createCocosMeshFromRaw(buildCardFrontMesh(this.dims));
        this.backMesh = createCocosMeshFromRaw(buildCardBackMesh(this.dims));
        this.sideMesh = createCocosMeshFromRaw(buildCardSideMesh(this.dims));
        this.charMesh = createCocosMeshFromRaw(buildCardCharacterQuadMesh(this.charLayout));
        this.auraMesh = assets.auraEffect
            ? createCocosMeshFromRaw(buildCardBackAuraQuadMesh(this.dims, 1.42, 1.3))
            : null;

        this.sharedGlitterTex = CardPrintBuilder.getSharedGlitterTexture();
        const customBackBase =
            assets.backStyle?.mode === 'artwork' && assets.backStyle.artworkTexture?.isValid
                ? assets.backStyle.artworkTexture
                : null;
        const customBackCrest =
            assets.backStyle?.crestTexture?.isValid ? assets.backStyle.crestTexture : null;
        this.sharedBackBaseTex =
            customBackBase ??
            (this.usingBackShader
                ? CardPrintBuilder.getSharedBackBaseTexture()
                : CardPrintBuilder.getSharedBackTexture());
        this.sharedBackCrestTex = customBackCrest ?? CardPrintBuilder.getSharedBackCrestTexture();
        this.sharedEyeTex = CardPrintBuilder.getSharedEyeTexture();
        this.sharedMouthTex = CardPrintBuilder.getSharedMouthTexture();

        const edgeHex = this.frameStyle?.edgeColorOverride ?? card.edgeColor;
        if (this.ownsPrintTextures) {
            this.sideTex = CardPrintBuilder.buildSideEdgeTexture(edgeHex);
            if (this.usingHoloShader) {
                this.frontBaseTex = CardPrintBuilder.buildFrontBaseTexture(card, undefined, assets.fullArtTexture, this.frameStyle);
                this.frontPlaqueTex = CardPrintBuilder.buildFrontPlaqueTexture(card, this.variant, undefined, this.frameStyle);
            } else {
                this.frontBaseTex = CardPrintBuilder.buildCompositeFrontFallbackTexture(
                    card,
                    this.variant,
                    undefined,
                    assets.fullArtTexture,
                    this.frameStyle,
                );
                this.frontPlaqueTex = null;
            }
            if (this.usingCharShader) {
                this.charBodyTex = CardPrintBuilder.buildCharacterBodyTexture(assets.characterBodyTexture);
                this.charJoyTex = CardPrintBuilder.buildCharacterJoyTexture(card);
            } else {
                this.charBodyTex = CardPrintBuilder.buildCharacterTexture(card, assets.characterBodyTexture);
                this.charJoyTex = null;
            }
        } else {
            this.sideLease = CardPrintBuilder.acquireCachedSide(edgeHex);
            this.sideTex = this.sideLease.texture;
            if (this.usingHoloShader) {
                this.frontBaseLease = CardPrintBuilder.acquireCachedFrontBase(card, assets.fullArtTexture, this.frameStyle);
                this.frontPlaqueLease = CardPrintBuilder.acquireCachedPlaque(card, this.variant, this.frameStyle);
                this.frontBaseTex = this.frontBaseLease.texture;
                this.frontPlaqueTex = this.frontPlaqueLease.texture;
            } else {
                this.frontBaseLease = CardPrintBuilder.acquireCachedCompositeFrontFallback(
                    card,
                    this.variant,
                    assets.fullArtTexture,
                    this.frameStyle,
                );
                this.frontBaseTex = this.frontBaseLease.texture;
                this.frontPlaqueTex = null;
            }
            if (this.usingCharShader) {
                this.charBodyLease = CardPrintBuilder.acquireCachedCharBody(card, assets.characterBodyTexture);
                this.charJoyLease = CardPrintBuilder.acquireCachedCharJoy(card);
                this.charBodyTex = this.charBodyLease.texture;
                this.charJoyTex = this.charJoyLease.texture;
            } else {
                this.charBodyLease = CardPrintBuilder.acquireCachedCompositeCharacter(card, assets.characterBodyTexture);
                this.charBodyTex = this.charBodyLease.texture;
                this.charJoyTex = null;
            }
        }

        // Front Material
        const initShadowAlpha = isFullArtCard(card) ? 0 : 1;
        this.tmpFx.set(initShadowAlpha, this.resolvedHolo.clearcoatIntensity, 0, 0);
        this.lastCharShadowAlpha = initShadowAlpha;
        this.lastClearcoatScale = this.resolvedHolo.clearcoatIntensity;
        this.frontMat = new Material();
        if (assets.holoEffect) {
            this.frontMat.initialize({ effectAsset: assets.holoEffect, technique: 0 });
            this.frontMat.setProperty('basePrintTex', this.frontBaseTex);
            this.frontMat.setProperty('plaqueTex', this.frontPlaqueTex!);
            this.frontMat.setProperty('glitterTex', this.sharedGlitterTex);
            this.frontMat.setProperty('fxParams', this.tmpFx);
        } else {
            this.frontMat.initialize({ effectAsset: assets.baseEffect, technique: 0 });
            this.frontMat.setProperty('mainTexture', this.frontBaseTex);
            this.frontMat.setProperty('mainColor', Color.WHITE);
        }

        // Back Material
        this.backMat = new Material();
        if (assets.backEffect) {
            this.backMat.initialize({ effectAsset: assets.backEffect, technique: 0 });
            this.backMat.setProperty('backBaseTex', this.sharedBackBaseTex);
            this.backMat.setProperty('crestTex', this.sharedBackCrestTex);
            this.tmpCrestParams.set(1, 0, 5 / 7, this.hideCrestFlag);
            this.backMat.setProperty('auraBorderParams', this.tmpAuraBorder);
            this.backMat.setProperty('crestParams', this.tmpCrestParams);
        } else {
            this.backMat.initialize({ effectAsset: assets.baseEffect, technique: 0 });
            this.backMat.setProperty('mainTexture', this.sharedBackBaseTex);
            this.backMat.setProperty('mainColor', Color.WHITE);
        }

        // Side Material
        this.sideMat = new Material();
        this.sideMat.initialize({ effectAsset: assets.baseEffect, technique: 0 });
        this.sideMat.setProperty('mainTexture', this.sideTex);
        this.sideMat.setProperty('mainColor', Color.WHITE);

        // Character Material
        this.charMat = new Material();
        if (assets.charEffect) {
            this.charMat.initialize({ effectAsset: assets.charEffect, technique: 0 });
            this.charMat.setProperty('bodyTex', this.charBodyTex);
            this.charMat.setProperty('eyeTex', this.sharedEyeTex);
            this.charMat.setProperty('mouthTex', this.sharedMouthTex);
            this.charMat.setProperty('joyTex', this.charJoyTex!);
            this.syncCharacterRigUniforms();
        } else {
            this.charMat.initialize({ effectAsset: assets.baseEffect, technique: 1 });
            this.charMat.setProperty('mainTexture', this.charBodyTex);
            this.charMat.setProperty('mainColor', Color.WHITE);
        }

        // Back Aura Material
        if (assets.auraEffect && this.auraMesh) {
            this.auraMat = new Material();
            this.auraMat.initialize({ effectAsset: assets.auraEffect, technique: 0 });
            this.auraMat.setProperty('auraColorParams', this.tmpAuraColor);
            this.auraMat.setProperty('auraSizeParams', this.tmpAuraSize);
        } else {
            this.auraMat = null;
        }

        // Assemble nodes
        this.frontNode = this.createPartNode('CardFront', this.frontMesh, this.frontMat);
        this.backNode = this.createPartNode('CardBack', this.backMesh, this.backMat);
        this.sideNode = this.createPartNode('CardSide', this.sideMesh, this.sideMat);
        this.charNode = this.createPartNode('CardCharacter', this.charMesh, this.charMat);
        this.auraNode =
            this.auraMesh && this.auraMat ? this.createPartNode('CardBackAura', this.auraMesh, this.auraMat) : null;
        if (this.auraNode) {
            this.auraNode.active = false;
        }

        this.charNode.setPosition(
            this.charLayout.centerX,
            this.charLayout.centerY,
            this.charLayout.frontZ + this.charLayout.popZ,
        );
        this.charNode.active = !isFullArtCard(card);

        this.syncHoloUniforms(true);
        if (assets.renderLayer !== undefined) {
            setLayerRecursive(this.root, assets.renderLayer);
        }
    }

    /** Switches displayed card definition in-place without allocating new meshes or materials. */
    public setCard(
        card: CardDefinition,
        characterBodyTexture: Texture2D,
        nextVariant?: CardFoilVariant,
        fullArtTexture?: Texture2D | null,
    ): void {
        if (this.destroyed) return;
        this.card = card;
        if (nextVariant !== undefined) {
            this.variant = nextVariant;
        }
        this.resolvedHolo = resolveCustomizedCardHolo(card.rarity, this.variant, this.holoCustomization);
        this.holoConfig = this.resolvedHolo.config;

        const fullArt = isFullArtCard(card);
        const edgeHex = this.frameStyle?.edgeColorOverride ?? card.edgeColor;

        if (this.ownsPrintTextures) {
            if (this.usingHoloShader && this.frontPlaqueTex) {
                CardPrintBuilder.buildFrontBaseTexture(card, this.frontBaseTex, fullArtTexture, this.frameStyle);
                CardPrintBuilder.buildFrontPlaqueTexture(card, this.variant, this.frontPlaqueTex, this.frameStyle);
                this.frontMat.setProperty('basePrintTex', this.frontBaseTex);
                this.frontMat.setProperty('plaqueTex', this.frontPlaqueTex);
            } else {
                CardPrintBuilder.buildCompositeFrontFallbackTexture(
                    card,
                    this.variant,
                    this.frontBaseTex,
                    fullArtTexture,
                    this.frameStyle,
                );
                this.frontMat.setProperty('mainTexture', this.frontBaseTex);
            }

            CardPrintBuilder.buildSideEdgeTexture(edgeHex, this.sideTex);
            this.sideMat.setProperty('mainTexture', this.sideTex);

            if (this.usingCharShader && this.charJoyTex) {
                CardPrintBuilder.buildCharacterBodyTexture(characterBodyTexture, this.charBodyTex);
                CardPrintBuilder.buildCharacterJoyTexture(card, this.charJoyTex);
                this.charMat.setProperty('bodyTex', this.charBodyTex);
                this.charMat.setProperty('joyTex', this.charJoyTex);
                this.syncCharacterRigUniforms();
            } else {
                CardPrintBuilder.buildCharacterTexture(card, characterBodyTexture, this.charBodyTex);
                this.charMat.setProperty('mainTexture', this.charBodyTex);
            }
        } else {
            // Acquire and bind ALL replacement leases BEFORE releasing previous leases so live textures stay safe.
            if (this.usingHoloShader) {
                const nextBaseLease = CardPrintBuilder.acquireCachedFrontBase(card, fullArtTexture, this.frameStyle);
                const nextPlaqueLease = CardPrintBuilder.acquireCachedPlaque(card, this.variant, this.frameStyle);
                this.frontBaseTex = nextBaseLease.texture;
                this.frontPlaqueTex = nextPlaqueLease.texture;
                this.frontMat.setProperty('basePrintTex', this.frontBaseTex);
                this.frontMat.setProperty('plaqueTex', this.frontPlaqueTex);
                CardPrintBuilder.releasePrintLease(this.frontBaseLease);
                CardPrintBuilder.releasePrintLease(this.frontPlaqueLease);
                this.frontBaseLease = nextBaseLease;
                this.frontPlaqueLease = nextPlaqueLease;
            } else {
                const nextFallbackLease = CardPrintBuilder.acquireCachedCompositeFrontFallback(
                    card,
                    this.variant,
                    fullArtTexture,
                    this.frameStyle,
                );
                this.frontBaseTex = nextFallbackLease.texture;
                this.frontMat.setProperty('mainTexture', this.frontBaseTex);
                CardPrintBuilder.releasePrintLease(this.frontBaseLease);
                this.frontBaseLease = nextFallbackLease;
            }

            const nextSideLease = CardPrintBuilder.acquireCachedSide(edgeHex);
            this.sideTex = nextSideLease.texture;
            this.sideMat.setProperty('mainTexture', this.sideTex);
            CardPrintBuilder.releasePrintLease(this.sideLease);
            this.sideLease = nextSideLease;

            if (this.usingCharShader) {
                const nextBodyLease = CardPrintBuilder.acquireCachedCharBody(card, characterBodyTexture);
                const nextJoyLease = CardPrintBuilder.acquireCachedCharJoy(card);
                this.charBodyTex = nextBodyLease.texture;
                this.charJoyTex = nextJoyLease.texture;
                this.charMat.setProperty('bodyTex', this.charBodyTex);
                this.charMat.setProperty('joyTex', this.charJoyTex);
                CardPrintBuilder.releasePrintLease(this.charBodyLease);
                CardPrintBuilder.releasePrintLease(this.charJoyLease);
                this.charBodyLease = nextBodyLease;
                this.charJoyLease = nextJoyLease;
                this.syncCharacterRigUniforms();
            } else {
                const nextCharLease = CardPrintBuilder.acquireCachedCompositeCharacter(card, characterBodyTexture);
                this.charBodyTex = nextCharLease.texture;
                this.charMat.setProperty('mainTexture', this.charBodyTex);
                CardPrintBuilder.releasePrintLease(this.charBodyLease);
                this.charBodyLease = nextCharLease;
            }
        }

        this.charNode.active = !fullArt;
        if (this.usingHoloShader) {
            const targetShadow = fullArt ? 0 : 1;
            const targetClearcoat = !this.holoCustomization && !this.holoEnabled ? 0 : this.resolvedHolo.clearcoatIntensity;
            if (
                Math.abs(this.lastCharShadowAlpha - targetShadow) > 1e-3 ||
                Math.abs(this.lastClearcoatScale - targetClearcoat) > 1e-3
            ) {
                this.tmpFx.set(targetShadow, targetClearcoat, 0, 0);
                this.frontMat.setProperty('fxParams', this.tmpFx);
                this.lastCharShadowAlpha = targetShadow;
                this.lastClearcoatScale = targetClearcoat;
            }
        }

        this.holoUniformsDirty = true;
        this.syncHoloUniforms(true);
    }

    public setFoilVariant(variant: CardFoilVariant, fullArtTexture?: Texture2D | null): void {
        if (this.destroyed || this.variant === variant) return;
        this.variant = variant;
        this.resolvedHolo = resolveCustomizedCardHolo(this.card.rarity, this.variant, this.holoCustomization);
        this.holoConfig = this.resolvedHolo.config;
        if (this.ownsPrintTextures) {
            if (this.usingHoloShader && this.frontPlaqueTex) {
                CardPrintBuilder.buildFrontPlaqueTexture(this.card, this.variant, this.frontPlaqueTex, this.frameStyle);
                this.frontMat.setProperty('plaqueTex', this.frontPlaqueTex);
            } else {
                CardPrintBuilder.buildCompositeFrontFallbackTexture(
                    this.card,
                    this.variant,
                    this.frontBaseTex,
                    fullArtTexture,
                    this.frameStyle,
                );
                this.frontMat.setProperty('mainTexture', this.frontBaseTex);
            }
        } else {
            if (this.usingHoloShader) {
                const nextPlaqueLease = CardPrintBuilder.acquireCachedPlaque(this.card, this.variant, this.frameStyle);
                this.frontPlaqueTex = nextPlaqueLease.texture;
                this.frontMat.setProperty('plaqueTex', this.frontPlaqueTex);
                CardPrintBuilder.releasePrintLease(this.frontPlaqueLease);
                this.frontPlaqueLease = nextPlaqueLease;
            } else {
                const nextFallbackLease = CardPrintBuilder.acquireCachedCompositeFrontFallback(
                    this.card,
                    this.variant,
                    fullArtTexture,
                    this.frameStyle,
                );
                this.frontBaseTex = nextFallbackLease.texture;
                this.frontMat.setProperty('mainTexture', this.frontBaseTex);
                CardPrintBuilder.releasePrintLease(this.frontBaseLease);
                this.frontBaseLease = nextFallbackLease;
            }
        }
        this.holoUniformsDirty = true;
        this.syncHoloUniforms(true);
    }

    public setHoloEnabled(enabled: boolean): void {
        if (this.destroyed || this.holoEnabled === enabled) return;
        this.holoEnabled = enabled;
        this.holoUniformsDirty = true;
        this.syncHoloUniforms(true);
    }

    public setDebugLayerMode(mode: HoloDebugLayerMode): void {
        if (this.destroyed || this.debugLayer === mode) return;
        this.debugLayer = mode;
        this.holoUniformsDirty = true;
        this.syncHoloUniforms(true);
    }

    /** Updates shader uniforms from CSS-convention optical tilt degrees (`[-24, +24]`). */
    public setOpticalTilt(rxDeg: number, tiltRyDeg: number): void {
        if (this.destroyed) return;
        const prevPx = this.optics.pxNorm;
        const prevPy = this.optics.pyNorm;
        const prevHyp = this.optics.hyp;
        computeOpticalHoloParamsInto(rxDeg, tiltRyDeg, this.optics);
        if (
            Math.abs(prevPx - this.optics.pxNorm) > 1e-4 ||
            Math.abs(prevPy - this.optics.pyNorm) > 1e-4 ||
            Math.abs(prevHyp - this.optics.hyp) > 1e-4
        ) {
            this.holoUniformsDirty = true;
        }
        this.syncHoloUniforms(false);
    }

    public setHoloParams(params: OpticalHoloParams): void {
        if (this.destroyed) return;
        this.optics.rxDeg = params.rxDeg;
        this.optics.tiltRyDeg = params.tiltRyDeg;
        this.optics.nx = params.nx;
        this.optics.ny = params.ny;
        this.optics.px = params.px;
        this.optics.py = params.py;
        this.optics.pxNorm = params.pxNorm;
        this.optics.pyNorm = params.pyNorm;
        this.optics.hyp = params.hyp;
        this.holoUniformsDirty = true;
        this.syncHoloUniforms(false);
    }

    public setEulerAngles(rx: number, ry: number, rz: number): void {
        if (this.destroyed) return;
        this.root.setPosition(0, 0, 0);
        this.root.setScale(1, 1, 1);
        this.root.setRotationFromEuler(rx, ry, rz);
    }

    /** Restores default S2.3.2 material debug presentation (full character popped unless full-art, no back aura). */
    public setMaterialDebugPresentation(): void {
        if (this.destroyed) return;
        const fullArt = isFullArtCard(this.card);
        const rigFlag = isCharacterRigActive(this.card) ? 1 : 0;
        this.charNode.active = !fullArt;
        this.charNode.setPosition(
            this.charLayout.centerX,
            this.charLayout.centerY,
            this.charLayout.frontZ + this.charLayout.popZ,
        );
        if (this.usingCharShader) {
            this.tmpExprA.set(1, 1, 1, 0);
            this.tmpExprB.set(0.86, 1, rigFlag, 0);
            this.charMat.setProperty('exprParamsA', this.tmpExprA);
            this.charMat.setProperty('exprParamsB', this.tmpExprB);
            this.lastEyeScaleY = 1;
            this.lastNormalOpacity = 1;
            this.lastNormalScale = 1;
            this.lastJoyOpacity = 0;
            this.lastJoyScale = 0.86;
            this.lastCharOverallOpacity = 1;
            this.lastRigActiveFlag = rigFlag;
        }
        const shadowTarget = fullArt ? 0 : 1;
        const targetClearcoat = !this.holoCustomization && !this.holoEnabled ? 0 : this.resolvedHolo.clearcoatIntensity;
        if (
            this.usingHoloShader &&
            (Math.abs(this.lastCharShadowAlpha - shadowTarget) > 1e-3 ||
                Math.abs(this.lastClearcoatScale - targetClearcoat) > 1e-3)
        ) {
            this.tmpFx.set(shadowTarget, targetClearcoat, 0, 0);
            this.frontMat.setProperty('fxParams', this.tmpFx);
            this.lastCharShadowAlpha = shadowTarget;
            this.lastClearcoatScale = targetClearcoat;
        }
        if (this.auraNode) {
            this.auraNode.active = false;
            this.lastAuraAlpha = 0;
        }
        if (this.usingBackShader) {
            this.tmpAuraBorder.set(0.5, 0.5, 0.5, 0);
            this.tmpCrestParams.set(1, 0, 5 / 7, this.hideCrestFlag);
            this.backMat.setProperty('auraBorderParams', this.tmpAuraBorder);
            this.backMat.setProperty('crestParams', this.tmpCrestParams);
            this.lastAuraBorderMix = 0;
            this.lastCrestScale = 1;
            this.lastCrestGlow = 0;
        }
    }

    /** Applies one frame from `CardMotionController.step()` with zero heap allocations. */
    public applyMotionFrame(frame: CardMotionFrame): void {
        if (this.destroyed) return;

        this.root.setPosition(frame.worldPosition[0], frame.worldPosition[1], frame.worldPosition[2]);
        this.root.setRotation(
            frame.worldQuaternion[0],
            frame.worldQuaternion[1],
            frame.worldQuaternion[2],
            frame.worldQuaternion[3],
        );
        this.root.setScale(frame.worldScale, frame.worldScale, frame.worldScale);

        const fullArt = isFullArtCard(this.card);
        const rigFlag = isCharacterRigActive(this.card) ? 1 : 0;

        // Character 90° pop-out & visibility (suppressed on full-art cards)
        const charVisible = !fullArt && frame.charOpacity > 0.002;
        if (this.charNode.active !== charVisible) {
            this.charNode.active = charVisible;
        }
        if (charVisible) {
            this.charNode.setPosition(
                this.charLayout.centerX,
                this.charLayout.centerY,
                this.charLayout.frontZ + frame.charPopWorldZOffset,
            );
            if (this.usingCharShader) {
                const exp = frame.expression;
                if (
                    Math.abs(exp.eyeScaleY - this.lastEyeScaleY) > 1e-3 ||
                    Math.abs(exp.normalOpacity - this.lastNormalOpacity) > 1e-3 ||
                    Math.abs(exp.normalScale - this.lastNormalScale) > 1e-3 ||
                    Math.abs(exp.joyOpacity - this.lastJoyOpacity) > 1e-3 ||
                    Math.abs(exp.joyScale - this.lastJoyScale) > 1e-3 ||
                    Math.abs(frame.charOpacity - this.lastCharOverallOpacity) > 1e-3 ||
                    rigFlag !== this.lastRigActiveFlag
                ) {
                    this.tmpExprA.set(exp.eyeScaleY, exp.normalOpacity, exp.normalScale, exp.joyOpacity);
                    this.tmpExprB.set(exp.joyScale, frame.charOpacity, rigFlag, 0);
                    this.charMat.setProperty('exprParamsA', this.tmpExprA);
                    this.charMat.setProperty('exprParamsB', this.tmpExprB);
                    this.lastEyeScaleY = exp.eyeScaleY;
                    this.lastNormalOpacity = exp.normalOpacity;
                    this.lastNormalScale = exp.normalScale;
                    this.lastJoyOpacity = exp.joyOpacity;
                    this.lastJoyScale = exp.joyScale;
                    this.lastCharOverallOpacity = frame.charOpacity;
                    this.lastRigActiveFlag = rigFlag;
                }
            }
        }

        // Front holo & floor shadow only update once front crosses 90° threshold
        if (frame.frontShown) {
            const prevPx = this.optics.pxNorm;
            const prevPy = this.optics.pyNorm;
            const prevHyp = this.optics.hyp;
            this.optics.rxDeg = frame.optics.rxDeg;
            this.optics.tiltRyDeg = frame.optics.tiltRyDeg;
            this.optics.nx = frame.optics.nx;
            this.optics.ny = frame.optics.ny;
            this.optics.px = frame.optics.px;
            this.optics.py = frame.optics.py;
            this.optics.pxNorm = frame.optics.pxNorm;
            this.optics.pyNorm = frame.optics.pyNorm;
            this.optics.hyp = frame.optics.hyp;
            if (
                Math.abs(prevPx - this.optics.pxNorm) > 1e-4 ||
                Math.abs(prevPy - this.optics.pyNorm) > 1e-4 ||
                Math.abs(prevHyp - this.optics.hyp) > 1e-4
            ) {
                this.holoUniformsDirty = true;
            }
            this.syncHoloUniforms(false);

            const targetShadow = fullArt ? 0 : frame.charShadowAlpha;
            const targetClearcoat = !this.holoCustomization && !this.holoEnabled ? 0 : this.resolvedHolo.clearcoatIntensity;
            if (
                this.usingHoloShader &&
                (Math.abs(targetShadow - this.lastCharShadowAlpha) > 1e-3 ||
                    Math.abs(targetClearcoat - this.lastClearcoatScale) > 1e-3)
            ) {
                this.tmpFx.set(targetShadow, targetClearcoat, 0, 0);
                this.frontMat.setProperty('fxParams', this.tmpFx);
                this.lastCharShadowAlpha = targetShadow;
                this.lastClearcoatScale = targetClearcoat;
            }
        }

        // Back suspense outer aura + back crest independent scale/glow
        const ba = frame.backAura;
        if (this.auraNode && this.auraMat) {
            const scaledAuraAlpha = Math.min(1, ba.glowAlpha * this.cardAuraIntensity);
            const auraVisible =
                this.cardAuraEnabled &&
                this.cardAuraIntensity > 0.001 &&
                ba.active &&
                scaledAuraAlpha > 0.002;
            if (this.auraNode.active !== auraVisible) {
                this.auraNode.active = auraVisible;
            }
            if (
                auraVisible &&
                (Math.abs(scaledAuraAlpha - this.lastAuraAlpha) > 1e-3 ||
                    ba.pulsePhase > 0 ||
                    Math.abs(this.tmpAuraColor.x - ba.glowRgb[0]) > 1e-3 ||
                    Math.abs(this.tmpAuraColor.y - ba.glowRgb[1]) > 1e-3 ||
                    Math.abs(this.tmpAuraColor.z - ba.glowRgb[2]) > 1e-3)
            ) {
                this.tmpAuraColor.set(ba.glowRgb[0], ba.glowRgb[1], ba.glowRgb[2], scaledAuraAlpha);
                this.auraMat.setProperty('auraColorParams', this.tmpAuraColor);
                this.lastAuraAlpha = scaledAuraAlpha;
            }
        }

        if (this.usingBackShader) {
            const borderMix = this.showRarityRim && ba.active ? 1 : 0;
            if (
                Math.abs(borderMix - this.lastAuraBorderMix) > 1e-3 ||
                Math.abs(ba.crestScale - this.lastCrestScale) > 1e-3 ||
                Math.abs(ba.crestGlow - this.lastCrestGlow) > 1e-3 ||
                (borderMix > 0 &&
                    (Math.abs(this.tmpAuraBorder.x - ba.borderRgb[0]) > 1e-3 ||
                        Math.abs(this.tmpAuraBorder.y - ba.borderRgb[1]) > 1e-3 ||
                        Math.abs(this.tmpAuraBorder.z - ba.borderRgb[2]) > 1e-3))
            ) {
                this.tmpAuraBorder.set(ba.borderRgb[0], ba.borderRgb[1], ba.borderRgb[2], borderMix);
                this.tmpCrestParams.set(ba.crestScale, ba.crestGlow, 5 / 7, this.hideCrestFlag);
                this.backMat.setProperty('auraBorderParams', this.tmpAuraBorder);
                this.backMat.setProperty('crestParams', this.tmpCrestParams);
                this.lastAuraBorderMix = borderMix;
                this.lastCrestScale = ba.crestScale;
                this.lastCrestGlow = ba.crestGlow;
            }
        }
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
        return this.auraMesh ? 5 : 4;
    }

    public getCharPopWorldZ(): number {
        return this.charNode.position.z;
    }

    public getBoundTextureStatus(): {
        frontBaseValid: boolean;
        frontPlaqueValid: boolean;
        sideValid: boolean;
        charBodyValid: boolean;
        charJoyValid: boolean;
        charNodeActive: boolean;
        rigActive: boolean;
        fullArt: boolean;
    } {
        return {
            frontBaseValid: Boolean(this.frontBaseTex && this.frontBaseTex.isValid),
            frontPlaqueValid: this.frontPlaqueTex ? Boolean(this.frontPlaqueTex.isValid) : true,
            sideValid: Boolean(this.sideTex && this.sideTex.isValid),
            charBodyValid: Boolean(this.charBodyTex && this.charBodyTex.isValid),
            charJoyValid: this.charJoyTex ? Boolean(this.charJoyTex.isValid) : true,
            charNodeActive: this.charNode.active,
            rigActive: isCharacterRigActive(this.card),
            fullArt: isFullArtCard(this.card),
        };
    }

    public getResourceStats(): CardResourceStats {
        const texBytes =
            1024 * 1434 * 4 * (this.frontPlaqueTex ? 2 : 1) +
            512 * 512 * 4 * (this.charJoyTex ? 2 : 1) +
            16 * 64 * 4;
        const printCount = 2 + (this.frontPlaqueTex ? 1 : 0) + (this.charJoyTex ? 1 : 0) + 1;
        const sharedBaseCount = 1 + (this.usingBackShader ? 2 : 1) + (this.usingCharShader ? 2 : 0);
        return {
            meshCount: this.auraMesh ? 5 : 4,
            materialCount: this.auraMat ? 5 : 4,
            ownedTextureCount: this.ownsPrintTextures ? printCount : 0,
            sharedTextureCount: sharedBaseCount + (this.ownsPrintTextures ? 0 : printCount),
            estimatedTotalBytes: this.ownsPrintTextures ? texBytes : 0,
        };
    }

    public destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;

        this.frontMesh.destroy();
        this.backMesh.destroy();
        this.sideMesh.destroy();
        this.charMesh.destroy();
        this.auraMesh?.destroy();

        this.frontMat.destroy();
        this.backMat.destroy();
        this.sideMat.destroy();
        this.charMat.destroy();
        this.auraMat?.destroy();

        if (this.ownsPrintTextures) {
            if (this.frontBaseTex.isValid) this.frontBaseTex.destroy();
            if (this.frontPlaqueTex && this.frontPlaqueTex.isValid) this.frontPlaqueTex.destroy();
            if (this.sideTex.isValid) this.sideTex.destroy();
            if (this.charBodyTex.isValid) this.charBodyTex.destroy();
            if (this.charJoyTex && this.charJoyTex.isValid) this.charJoyTex.destroy();
        } else {
            CardPrintBuilder.releasePrintLease(this.frontBaseLease);
            CardPrintBuilder.releasePrintLease(this.frontPlaqueLease);
            CardPrintBuilder.releasePrintLease(this.sideLease);
            CardPrintBuilder.releasePrintLease(this.charBodyLease);
            CardPrintBuilder.releasePrintLease(this.charJoyLease);
            this.frontBaseLease = null;
            this.frontPlaqueLease = null;
            this.sideLease = null;
            this.charBodyLease = null;
            this.charJoyLease = null;
        }

        if (this.root.isValid) {
            this.root.destroy();
        }
    }

    private syncCharacterRigUniforms(): void {
        const rig = this.card.character;
        const rigActive = isCharacterRigActive(this.card);
        if (rigActive) {
            const eyeLeft = rig.eyeLeft!;
            const eyeRight = rig.eyeRight!;
            const mouth = rig.mouth!;
            const ewL = eyeLeft.size * 0.01;
            const ehL = ewL * 1.18;
            const ewR = eyeRight.size * 0.01;
            const ehR = ewR * 1.18;
            const mw = mouth.width * 0.01;
            const mh = mw * 0.5;
            this.tmpEyeLeftRect.set(eyeLeft.x * 0.01, eyeLeft.y * 0.01, ewL, ehL);
            this.tmpEyeRightRect.set(eyeRight.x * 0.01, eyeRight.y * 0.01, ewR, ehR);
            this.tmpMouthRect.set(mouth.x * 0.01, mouth.y * 0.01, mw, mh);
        } else {
            this.tmpEyeLeftRect.set(0, 0, 0, 0);
            this.tmpEyeRightRect.set(0, 0, 0, 0);
            this.tmpMouthRect.set(0, 0, 0, 0);
        }
        const rigFlag = rigActive ? 1 : 0;
        this.tmpExprA.set(1, 1, 1, 0);
        this.tmpExprB.set(0.86, 1, rigFlag, 0);

        this.charMat.setProperty('eyeLeftRect', this.tmpEyeLeftRect);
        this.charMat.setProperty('eyeRightRect', this.tmpEyeRightRect);
        this.charMat.setProperty('mouthRect', this.tmpMouthRect);
        this.charMat.setProperty('exprParamsA', this.tmpExprA);
        this.charMat.setProperty('exprParamsB', this.tmpExprB);

        this.lastEyeScaleY = 1;
        this.lastNormalOpacity = 1;
        this.lastNormalScale = 1;
        this.lastJoyOpacity = 0;
        this.lastJoyScale = 0.86;
        this.lastCharOverallOpacity = 1;
        this.lastRigActiveFlag = rigFlag;
    }

    private syncHoloUniforms(force: boolean): void {
        if (!this.usingHoloShader) return;
        if (!force && !this.holoUniformsDirty) return;
        this.holoUniformsDirty = false;

        const effectiveEnabled = this.holoEnabled && this.resolvedHolo.enabled;
        const legacyDisabled = !this.holoCustomization && !this.holoEnabled;
        const glareScale = legacyDisabled ? 0 : this.resolvedHolo.glareIntensity;
        const clearcoatScale = legacyDisabled ? 0 : this.resolvedHolo.clearcoatIntensity;

        packHoloUniformsInto(
            this.holoConfig,
            this.optics,
            effectiveEnabled,
            this.debugLayer,
            this.packedUniforms,
            this.resolvedHolo.intensity,
            glareScale,
        );
        this.tmpOptics.set(
            this.packedUniforms.opticsParams[0],
            this.packedUniforms.opticsParams[1],
            this.packedUniforms.opticsParams[2],
            this.packedUniforms.opticsParams[3],
        );
        this.tmpStyleA.set(
            this.packedUniforms.holoStyleA[0],
            this.packedUniforms.holoStyleA[1],
            this.packedUniforms.holoStyleA[2],
            this.packedUniforms.holoStyleA[3],
        );
        this.tmpStyleB.set(
            this.packedUniforms.holoStyleB[0],
            this.packedUniforms.holoStyleB[1],
            this.packedUniforms.holoStyleB[2],
            this.packedUniforms.holoStyleB[3],
        );
        this.tmpStyleC.set(
            this.packedUniforms.holoStyleC[0],
            this.packedUniforms.holoStyleC[1],
            this.packedUniforms.holoStyleC[2],
            this.packedUniforms.holoStyleC[3],
        );
        this.tmpDebug.set(
            this.packedUniforms.debugParams[0],
            this.packedUniforms.debugParams[1],
            this.packedUniforms.debugParams[2],
            this.packedUniforms.debugParams[3],
        );

        this.frontMat.setProperty('opticsParams', this.tmpOptics);
        this.frontMat.setProperty('holoStyleA', this.tmpStyleA);
        this.frontMat.setProperty('holoStyleB', this.tmpStyleB);
        this.frontMat.setProperty('holoStyleC', this.tmpStyleC);
        this.frontMat.setProperty('debugParams', this.tmpDebug);

        if (force || Math.abs(clearcoatScale - this.lastClearcoatScale) > 1e-3) {
            const shadowAlpha = this.lastCharShadowAlpha >= 0 ? this.lastCharShadowAlpha : isFullArtCard(this.card) ? 0 : 1;
            this.tmpFx.set(shadowAlpha, clearcoatScale, 0, 0);
            this.frontMat.setProperty('fxParams', this.tmpFx);
            this.lastClearcoatScale = clearcoatScale;
        }

        if (force) {
            const p = this.resolvedHolo.paletteRgb5;
            this.tmpRainbow0.set(p[0][0], p[0][1], p[0][2], 1);
            this.tmpRainbow1.set(p[1][0], p[1][1], p[1][2], 1);
            this.tmpRainbow2.set(p[2][0], p[2][1], p[2][2], 1);
            this.tmpRainbow3.set(p[3][0], p[3][1], p[3][2], 1);
            this.tmpRainbow4.set(p[4][0], p[4][1], p[4][2], 1);
            this.frontMat.setProperty('rainbowStop0', this.tmpRainbow0);
            this.frontMat.setProperty('rainbowStop1', this.tmpRainbow1);
            this.frontMat.setProperty('rainbowStop2', this.tmpRainbow2);
            this.frontMat.setProperty('rainbowStop3', this.tmpRainbow3);
            this.frontMat.setProperty('rainbowStop4', this.tmpRainbow4);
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
