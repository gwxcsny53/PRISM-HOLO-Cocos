/**
 * Collectible card data contract, rarity metadata, foil variant enum, and the complete
 * 12-card catalog covering all 5 rarities (`common`: 4, `rare`: 3, `holo`: 2, `ultra`: 2, `secret`: 1).
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\cards-config.js:30-346` & `src\main.js:98-101, 1075-1134`.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

export type CardRarity = 'common' | 'rare' | 'holo' | 'ultra' | 'secret';
export type CardFoilVariant = 'none' | 'reverse' | 'prism';

export const CARD_RARITIES: readonly CardRarity[] = ['common', 'rare', 'holo', 'ultra', 'secret'];
export const CARD_FOIL_VARIANTS: readonly CardFoilVariant[] = ['none', 'reverse', 'prism'];

export const FOIL_VARIANT_LABELS: Record<CardFoilVariant, string> = {
    none: '',
    reverse: '逆闪异画',
    prism: '棱镜星尘',
};

export interface RarityMeta {
    rank: number;
    aura: string;
    shockColor: string;
    autoFlip: boolean;
}

export const RARITY_META: Record<CardRarity, RarityMeta> = {
    common: { rank: 1, aura: 'rgba(180, 195, 220, 0.0)', shockColor: '#ffffff', autoFlip: true },
    rare: { rank: 2, aura: '#7c6bff', shockColor: '#9b8cff', autoFlip: false },
    holo: { rank: 3, aura: '#3ad8ff', shockColor: '#5ce6ff', autoFlip: false },
    ultra: { rank: 4, aura: '#ffbe2e', shockColor: '#ffd454', autoFlip: false },
    secret: { rank: 5, aura: '#ff5cd6', shockColor: '#ff7ae6', autoFlip: false },
};

export interface GradientStop {
    offset: number;
    color: string;
}

export interface LinearGradientSpec {
    angleDeg: number;
    stops: readonly GradientStop[];
}

export interface RadialGradientSpec {
    centerXRatio: number;
    centerYRatio: number;
    radiusXRatio: number;
    radiusYRatio: number;
    stops: readonly GradientStop[];
}

/**
 * Repeating radial star-dot pattern in CSS reference card pixels (`--card-w ≈ 280px`),
 * e.g. Orbit's twin starfields (`32px`, `23px`), Vortex's nebula starfield (`28px`), and Astral's gold starfield (`24px`).
 */
export interface StarfieldPatternSpec {
    tileSizeRefPx: number;
    offsetXRefPx: number;
    offsetYRefPx: number;
    dotRadiusRefPx: number;
    fadeRadiusRefPx: number;
    color: string;
}

/**
 * Repeating tiled linear-gradient pattern in CSS reference card pixels (`--card-w ≈ 280px`),
 * e.g. Voxel's 135deg 28×28 jade matrix lattice.
 */
export interface TiledLinearGradientSpec {
    tileWidthRefPx: number;
    tileHeightRefPx: number;
    offsetXRefPx: number;
    offsetYRefPx: number;
    gradient: LinearGradientSpec;
}

/**
 * Explicit bottom-to-top art-window layer specification.
 * Note: CSS `background` lists layers top-to-bottom (first layer is topmost),
 * whereas `WindowLayerSpec[]` is strictly ordered bottom-to-top for Canvas painting.
 */
export type WindowLayerSpec =
    | { kind: 'linear'; gradient: LinearGradientSpec }
    | { kind: 'radial'; gradient: RadialGradientSpec }
    | { kind: 'starfield'; pattern: StarfieldPatternSpec }
    | { kind: 'tiled-linear'; tile: TiledLinearGradientSpec };

export interface CardEyeSpec {
    x: number;
    y: number;
    size: number;
}

export interface CardMouthSpec {
    x: number;
    y: number;
    width: number;
}

export interface CardCharacterRig {
    resourcePath: string;
    image: string;
    rigged: boolean;
    eyeLeft?: CardEyeSpec;
    eyeRight?: CardEyeSpec;
    mouth?: CardMouthSpec;
}

export interface CardDefinition {
    id: string;
    name: string;
    tag: string;
    trait: string;
    serial: string;
    rarity: CardRarity;
    rarityMark: string;
    rarityLabel: string;
    frameBg: string;
    plaqueBg: string;
    edgeColor: string;
    textColor: string;
    windowBg: string;
    frameGradient: LinearGradientSpec;
    plaqueGradient: LinearGradientSpec;
    windowLinearGradient: LinearGradientSpec;
    windowRadialLayers: readonly RadialGradientSpec[];
    windowStarPatterns?: readonly StarfieldPatternSpec[];
    /** Optional explicit bottom-to-top window layer stack for cards with tiled or overlay linear layers. */
    windowLayers?: readonly WindowLayerSpec[];
    /** Secret rare inset gold border (`styles.css:1537-1538`). */
    hasGoldInnerFrame?: boolean;
    character: CardCharacterRig;
    /** Original relative asset path metadata (e.g. `assets/your-card.png` from `cards-config.js`). */
    fullArtImage?: string;
    /** Cocos `resources` Texture2D load path (e.g. `textures/custom/demo-fullart/texture`). */
    fullArtResourcePath?: string;
}

/** Returns bottom-to-top art-window layers, preserving existing 6-card rendering when `windowLayers` is omitted. */
export function resolveWindowLayers(card: CardDefinition): readonly WindowLayerSpec[] {
    if (card.windowLayers && card.windowLayers.length > 0) {
        return card.windowLayers;
    }
    const layers: WindowLayerSpec[] = [{ kind: 'linear', gradient: card.windowLinearGradient }];
    for (const rad of card.windowRadialLayers) {
        layers.push({ kind: 'radial', gradient: rad });
    }
    if (card.windowStarPatterns) {
        for (const pat of card.windowStarPatterns) {
            layers.push({ kind: 'starfield', pattern: pat });
        }
    }
    return layers;
}

/** Returns true when a card uses full-art cover mode instead of procedural art-window + plaque + character. */
export function isFullArtCard(card: CardDefinition): boolean {
    return Boolean(
        (card.fullArtResourcePath && card.fullArtResourcePath.trim().length > 0) ||
            (card.fullArtImage && card.fullArtImage.trim().length > 0),
    );
}

/**
 * Resolves the Cocos `resources` Texture2D path for full-art cards.
 * Keeps original `fullArtImage` metadata distinct from Cocos `fullArtResourcePath`
 * while providing a deterministic fallback derivation only when `fullArtResourcePath` is omitted.
 */
export function resolveFullArtResourcePath(card: CardDefinition): string | null {
    if (card.fullArtResourcePath && card.fullArtResourcePath.trim().length > 0) {
        return card.fullArtResourcePath.trim();
    }
    if (card.fullArtImage && card.fullArtImage.trim().length > 0) {
        const clean = card.fullArtImage
            .trim()
            .replace(/^assets\//, '')
            .replace(/\.(png|webp|jpe?g)$/i, '');
        return clean.endsWith('/texture') ? clean : `textures/${clean}/texture`;
    }
    return null;
}

/** Returns true only when the character has dynamic eye/mouth rigging enabled with valid geometry. */
export function isCharacterRigActive(card: CardDefinition): boolean {
    const rig = card.character;
    return Boolean(rig.rigged !== false && rig.eyeLeft && rig.eyeRight && rig.mouth);
}

export const CARD_BACK_COPY = {
    topLabel: 'ARCHIVE · S01',
    bottomLabel: 'PRISM COLLECTIBLE',
    gemMark: '◆',
} as const;

export const CARD_BACK_GRADIENT: LinearGradientSpec = {
    angleDeg: 155,
    stops: [
        { offset: 0.0, color: '#171c34' },
        { offset: 0.52, color: '#0b0e1d' },
        { offset: 1.0, color: '#14172b' },
    ],
};

/** 001/012 Mochi (Common) — `cards-config.js:48-72` */
export const MOCHI_CARD: CardDefinition = {
    id: 'mochi',
    name: 'Mochi',
    tag: 'SPARK',
    trait: '初生暖焰 · Ember Puff',
    serial: '001/012',
    rarity: 'common',
    rarityMark: '◆',
    rarityLabel: 'COMMON',
    frameBg: 'linear-gradient(155deg, #e8d8ce 0%, #cfb4a4 48%, #9e7e6e 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(252, 246, 242, 0.94), rgba(238, 225, 216, 0.96))',
    edgeColor: '#8c6d5e',
    textColor: '#231712',
    windowBg:
        'radial-gradient(85% 65% at 50% 26%, rgba(255, 244, 224, 0.9) 0%, rgba(255, 179, 138, 0.55) 44%, transparent 76%), ' +
        'radial-gradient(90% 70% at 50% 88%, #6e2b23 0%, transparent 72%), ' +
        'linear-gradient(170deg, #ff9d76 0%, #d95b49 56%, #4a1c1d 100%)',
    frameGradient: {
        angleDeg: 155,
        stops: [
            { offset: 0.0, color: '#e8d8ce' },
            { offset: 0.48, color: '#cfb4a4' },
            { offset: 1.0, color: '#9e7e6e' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(252, 246, 242, 0.94)' },
            { offset: 1.0, color: 'rgba(238, 225, 216, 0.96)' },
        ],
    },
    windowLinearGradient: {
        angleDeg: 170,
        stops: [
            { offset: 0.0, color: '#ff9d76' },
            { offset: 0.56, color: '#d95b49' },
            { offset: 1.0, color: '#4a1c1d' },
        ],
    },
    windowRadialLayers: [
        {
            centerXRatio: 0.5,
            centerYRatio: 0.88,
            radiusXRatio: 0.9,
            radiusYRatio: 0.7,
            stops: [
                { offset: 0.0, color: 'rgba(110, 43, 35, 1.0)' },
                { offset: 0.72, color: 'rgba(110, 43, 35, 0.0)' },
            ],
        },
        {
            centerXRatio: 0.5,
            centerYRatio: 0.26,
            radiusXRatio: 0.85,
            radiusYRatio: 0.65,
            stops: [
                { offset: 0.0, color: 'rgba(255, 244, 224, 0.9)' },
                { offset: 0.44, color: 'rgba(255, 179, 138, 0.55)' },
                { offset: 0.76, color: 'rgba(255, 179, 138, 0.0)' },
            ],
        },
    ],
    character: {
        resourcePath: 'textures/cards/mochi/texture',
        image: 'assets/characters/mochi.png',
        rigged: true,
        eyeLeft: { x: 35.5, y: 49.0, size: 8.6 },
        eyeRight: { x: 55.5, y: 49.0, size: 8.6 },
        mouth: { x: 46.2, y: 58.0, width: 8.2 },
    },
};

/** 002/012 Voxel (Common, jade matrix lattice) — `cards-config.js:73-97` */
const VOXEL_WINDOW_LINEAR: LinearGradientSpec = {
    angleDeg: 175,
    stops: [
        { offset: 0.0, color: '#1b7a64' },
        { offset: 0.62, color: '#0d473b' },
        { offset: 1.0, color: '#06211c' },
    ],
};
const VOXEL_WINDOW_RADIAL: RadialGradientSpec = {
    centerXRatio: 0.5,
    centerYRatio: 0.3,
    radiusXRatio: 0.75,
    radiusYRatio: 0.6,
    stops: [
        { offset: 0.0, color: 'rgba(150, 255, 214, 0.45)' },
        { offset: 0.68, color: 'rgba(150, 255, 214, 0.0)' },
    ],
};
export const VOXEL_CARD: CardDefinition = {
    id: 'voxel',
    name: 'Voxel',
    tag: 'MATRIX',
    trait: '晶格构筑 · Jade Tessera',
    serial: '002/012',
    rarity: 'common',
    rarityMark: '◆',
    rarityLabel: 'COMMON',
    frameBg: 'linear-gradient(155deg, #d7e4dc 0%, #a9c2b5 48%, #6f8c7e 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(244, 250, 246, 0.94), rgba(223, 236, 228, 0.96))',
    edgeColor: '#5c786a',
    textColor: '#13221b',
    windowBg:
        'radial-gradient(75% 60% at 50% 30%, rgba(150, 255, 214, 0.45) 0%, transparent 68%), ' +
        'linear-gradient(135deg, rgba(255, 255, 255, 0.08) 25%, transparent 25%, transparent 50%, rgba(255, 255, 255, 0.08) 50%, rgba(255, 255, 255, 0.08) 75%, transparent 75%) 0 0 / 28px 28px, ' +
        'linear-gradient(175deg, #1b7a64 0%, #0d473b 62%, #06211c 100%)',
    frameGradient: {
        angleDeg: 155,
        stops: [
            { offset: 0.0, color: '#d7e4dc' },
            { offset: 0.48, color: '#a9c2b5' },
            { offset: 1.0, color: '#6f8c7e' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(244, 250, 246, 0.94)' },
            { offset: 1.0, color: 'rgba(223, 236, 228, 0.96)' },
        ],
    },
    windowLinearGradient: VOXEL_WINDOW_LINEAR,
    windowRadialLayers: [VOXEL_WINDOW_RADIAL],
    windowLayers: [
        { kind: 'linear', gradient: VOXEL_WINDOW_LINEAR },
        {
            kind: 'tiled-linear',
            tile: {
                tileWidthRefPx: 28,
                tileHeightRefPx: 28,
                offsetXRefPx: 0,
                offsetYRefPx: 0,
                gradient: {
                    angleDeg: 135,
                    stops: [
                        { offset: 0.0, color: 'rgba(255, 255, 255, 0.08)' },
                        { offset: 0.25, color: 'rgba(255, 255, 255, 0.08)' },
                        { offset: 0.25, color: 'rgba(255, 255, 255, 0.0)' },
                        { offset: 0.5, color: 'rgba(255, 255, 255, 0.0)' },
                        { offset: 0.5, color: 'rgba(255, 255, 255, 0.08)' },
                        { offset: 0.75, color: 'rgba(255, 255, 255, 0.08)' },
                        { offset: 0.75, color: 'rgba(255, 255, 255, 0.0)' },
                        { offset: 1.0, color: 'rgba(255, 255, 255, 0.0)' },
                    ],
                },
            },
        },
        { kind: 'radial', gradient: VOXEL_WINDOW_RADIAL },
    ],
    character: {
        resourcePath: 'textures/cards/voxel/texture',
        image: 'assets/characters/voxel.png',
        rigged: true,
        eyeLeft: { x: 40.5, y: 46.5, size: 8.2 },
        eyeRight: { x: 58.5, y: 45.0, size: 8.2 },
        mouth: { x: 50.0, y: 54.8, width: 7.6 },
    },
};

/** 003/012 Sprout (Common) — `cards-config.js:98-122` */
export const SPROUT_CARD: CardDefinition = {
    id: 'sprout',
    name: 'Sprout',
    tag: 'FLORA',
    trait: '晨露新芽 · Canopy Dew',
    serial: '003/012',
    rarity: 'common',
    rarityMark: '◆',
    rarityLabel: 'COMMON',
    frameBg: 'linear-gradient(155deg, #dcebd9 0%, #b1cfa9 48%, #76996f 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(245, 251, 243, 0.94), rgba(226, 239, 222, 0.96))',
    edgeColor: '#63855d',
    textColor: '#142416',
    windowBg:
        'radial-gradient(80% 55% at 50% 22%, rgba(226, 255, 189, 0.78) 0%, rgba(114, 214, 134, 0.32) 52%, transparent 78%), ' +
        'radial-gradient(100% 60% at 50% 100%, #0c331e 0%, transparent 70%), ' +
        'linear-gradient(175deg, #5ec279 0%, #267847 58%, #0f3b22 100%)',
    frameGradient: {
        angleDeg: 155,
        stops: [
            { offset: 0.0, color: '#dcebd9' },
            { offset: 0.48, color: '#b1cfa9' },
            { offset: 1.0, color: '#76996f' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(245, 251, 243, 0.94)' },
            { offset: 1.0, color: 'rgba(226, 239, 222, 0.96)' },
        ],
    },
    windowLinearGradient: {
        angleDeg: 175,
        stops: [
            { offset: 0.0, color: '#5ec279' },
            { offset: 0.58, color: '#267847' },
            { offset: 1.0, color: '#0f3b22' },
        ],
    },
    windowRadialLayers: [
        {
            centerXRatio: 0.5,
            centerYRatio: 1.0,
            radiusXRatio: 1.0,
            radiusYRatio: 0.6,
            stops: [
                { offset: 0.0, color: 'rgba(12, 51, 30, 1.0)' },
                { offset: 0.7, color: 'rgba(12, 51, 30, 0.0)' },
            ],
        },
        {
            centerXRatio: 0.5,
            centerYRatio: 0.22,
            radiusXRatio: 0.8,
            radiusYRatio: 0.55,
            stops: [
                { offset: 0.0, color: 'rgba(226, 255, 189, 0.78)' },
                { offset: 0.52, color: 'rgba(114, 214, 134, 0.32)' },
                { offset: 0.78, color: 'rgba(114, 214, 134, 0.0)' },
            ],
        },
    ],
    character: {
        resourcePath: 'textures/cards/sprout/texture',
        image: 'assets/characters/sprout.png',
        rigged: true,
        eyeLeft: { x: 38.0, y: 52.0, size: 8.0 },
        eyeRight: { x: 55.0, y: 52.0, size: 8.0 },
        mouth: { x: 47.0, y: 60.5, width: 7.4 },
    },
};

/** 004/012 Nimbus (id: cloudy, Common) — `cards-config.js:123-146` */
export const NIMBUS_CARD: CardDefinition = {
    id: 'cloudy',
    name: 'Nimbus',
    tag: 'ZEPHYR',
    trait: '高空流云 · Stratosphere',
    serial: '004/012',
    rarity: 'common',
    rarityMark: '◆',
    rarityLabel: 'COMMON',
    frameBg: 'linear-gradient(155deg, #dde7f2 0%, #b3c7de 48%, #7891ad 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(245, 249, 254, 0.94), rgba(225, 234, 245, 0.96))',
    edgeColor: '#647d99',
    textColor: '#14202e',
    windowBg:
        'radial-gradient(90% 60% at 50% 20%, rgba(255, 255, 255, 0.88) 0%, rgba(173, 219, 255, 0.42) 48%, transparent 78%), ' +
        'linear-gradient(175deg, #6bb5ff 0%, #3778c2 58%, #18365e 100%)',
    frameGradient: {
        angleDeg: 155,
        stops: [
            { offset: 0.0, color: '#dde7f2' },
            { offset: 0.48, color: '#b3c7de' },
            { offset: 1.0, color: '#7891ad' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(245, 249, 254, 0.94)' },
            { offset: 1.0, color: 'rgba(225, 234, 245, 0.96)' },
        ],
    },
    windowLinearGradient: {
        angleDeg: 175,
        stops: [
            { offset: 0.0, color: '#6bb5ff' },
            { offset: 0.58, color: '#3778c2' },
            { offset: 1.0, color: '#18365e' },
        ],
    },
    windowRadialLayers: [
        {
            centerXRatio: 0.5,
            centerYRatio: 0.2,
            radiusXRatio: 0.9,
            radiusYRatio: 0.6,
            stops: [
                { offset: 0.0, color: 'rgba(255, 255, 255, 0.88)' },
                { offset: 0.48, color: 'rgba(173, 219, 255, 0.42)' },
                { offset: 0.78, color: 'rgba(173, 219, 255, 0.0)' },
            ],
        },
    ],
    character: {
        resourcePath: 'textures/cards/cloudy/texture',
        image: 'assets/characters/cloudy.png',
        rigged: true,
        eyeLeft: { x: 37.5, y: 50.5, size: 7.8 },
        eyeRight: { x: 54.5, y: 50.5, size: 7.8 },
        mouth: { x: 46.5, y: 58.5, width: 7.2 },
    },
};

/** 005/012 Ember (id: blaze, Rare) — `cards-config.js:147-171` */
export const EMBER_CARD: CardDefinition = {
    id: 'blaze',
    name: 'Ember',
    tag: 'IGNIS',
    trait: '熔核炽羽 · Magma Core',
    serial: '005/012',
    rarity: 'rare',
    rarityMark: '◆◆',
    rarityLabel: 'RARE',
    frameBg: 'linear-gradient(155deg, #59202b 0%, #2e0f17 50%, #17070c 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(40, 14, 21, 0.93), rgba(24, 8, 13, 0.96))',
    edgeColor: '#1f080e',
    textColor: '#fff0f2',
    windowBg:
        'radial-gradient(70% 58% at 50% 54%, rgba(255, 198, 92, 0.88) 0%, rgba(235, 68, 62, 0.62) 45%, transparent 76%), ' +
        'radial-gradient(90% 50% at 50% 10%, rgba(255, 110, 74, 0.35), transparent 70%), ' +
        'linear-gradient(175deg, #5c1020 0%, #2e0712 62%, #120308 100%)',
    frameGradient: {
        angleDeg: 155,
        stops: [
            { offset: 0.0, color: '#59202b' },
            { offset: 0.5, color: '#2e0f17' },
            { offset: 1.0, color: '#17070c' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(40, 14, 21, 0.93)' },
            { offset: 1.0, color: 'rgba(24, 8, 13, 0.96)' },
        ],
    },
    windowLinearGradient: {
        angleDeg: 175,
        stops: [
            { offset: 0.0, color: '#5c1020' },
            { offset: 0.62, color: '#2e0712' },
            { offset: 1.0, color: '#120308' },
        ],
    },
    windowRadialLayers: [
        {
            centerXRatio: 0.5,
            centerYRatio: 0.1,
            radiusXRatio: 0.9,
            radiusYRatio: 0.5,
            stops: [
                { offset: 0.0, color: 'rgba(255, 110, 74, 0.35)' },
                { offset: 0.7, color: 'rgba(255, 110, 74, 0.0)' },
            ],
        },
        {
            centerXRatio: 0.5,
            centerYRatio: 0.54,
            radiusXRatio: 0.7,
            radiusYRatio: 0.58,
            stops: [
                { offset: 0.0, color: 'rgba(255, 198, 92, 0.88)' },
                { offset: 0.45, color: 'rgba(235, 68, 62, 0.62)' },
                { offset: 0.76, color: 'rgba(235, 68, 62, 0.0)' },
            ],
        },
    ],
    character: {
        resourcePath: 'textures/cards/blaze/texture',
        image: 'assets/characters/blaze.png',
        rigged: true,
        eyeLeft: { x: 38.5, y: 53.5, size: 7.8 },
        eyeRight: { x: 54.5, y: 53.5, size: 7.8 },
        mouth: { x: 47.0, y: 61.5, width: 7.0 },
    },
};

/** 006/012 Tide (id: ripple, Rare) — `cards-config.js:172-196` */
export const TIDE_CARD: CardDefinition = {
    id: 'ripple',
    name: 'Tide',
    tag: 'ABYSS',
    trait: '深海潮汐 · Pelagic Pulse',
    serial: '006/012',
    rarity: 'rare',
    rarityMark: '◆◆',
    rarityLabel: 'RARE',
    frameBg: 'linear-gradient(155deg, #184459 0%, #0c2533 50%, #06131c 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(13, 35, 48, 0.93), rgba(7, 20, 29, 0.96))',
    edgeColor: '#071722',
    textColor: '#e8faff',
    windowBg:
        'radial-gradient(80% 50% at 50% 18%, rgba(120, 242, 255, 0.68) 0%, rgba(26, 150, 196, 0.36) 48%, transparent 78%), ' +
        'radial-gradient(65% 55% at 50% 68%, rgba(56, 214, 235, 0.28), transparent 72%), ' +
        'linear-gradient(175deg, #0d5d7a 0%, #072f45 58%, #03131f 100%)',
    frameGradient: {
        angleDeg: 155,
        stops: [
            { offset: 0.0, color: '#184459' },
            { offset: 0.5, color: '#0c2533' },
            { offset: 1.0, color: '#06131c' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(13, 35, 48, 0.93)' },
            { offset: 1.0, color: 'rgba(7, 20, 29, 0.96)' },
        ],
    },
    windowLinearGradient: {
        angleDeg: 175,
        stops: [
            { offset: 0.0, color: '#0d5d7a' },
            { offset: 0.58, color: '#072f45' },
            { offset: 1.0, color: '#03131f' },
        ],
    },
    windowRadialLayers: [
        {
            centerXRatio: 0.5,
            centerYRatio: 0.68,
            radiusXRatio: 0.65,
            radiusYRatio: 0.55,
            stops: [
                { offset: 0.0, color: 'rgba(56, 214, 235, 0.28)' },
                { offset: 0.72, color: 'rgba(56, 214, 235, 0.0)' },
            ],
        },
        {
            centerXRatio: 0.5,
            centerYRatio: 0.18,
            radiusXRatio: 0.8,
            radiusYRatio: 0.5,
            stops: [
                { offset: 0.0, color: 'rgba(120, 242, 255, 0.68)' },
                { offset: 0.48, color: 'rgba(26, 150, 196, 0.36)' },
                { offset: 0.78, color: 'rgba(26, 150, 196, 0.0)' },
            ],
        },
    ],
    character: {
        resourcePath: 'textures/cards/ripple/texture',
        image: 'assets/characters/ripple.png',
        rigged: true,
        eyeLeft: { x: 39.5, y: 47.5, size: 7.4 },
        eyeRight: { x: 53.5, y: 47.5, size: 7.4 },
        mouth: { x: 46.8, y: 55.2, width: 6.8 },
    },
};

/** 007/012 Facet (id: amethyst, Rare, oblique crystal highlight) — `cards-config.js:197-221` */
const FACET_WINDOW_LINEAR: LinearGradientSpec = {
    angleDeg: 175,
    stops: [
        { offset: 0.0, color: '#2d1b70' },
        { offset: 0.62, color: '#170d42' },
        { offset: 1.0, color: '#09051f' },
    ],
};
const FACET_WINDOW_RADIAL: RadialGradientSpec = {
    centerXRatio: 0.5,
    centerYRatio: 0.42,
    radiusXRatio: 0.7,
    radiusYRatio: 0.6,
    stops: [
        { offset: 0.0, color: 'rgba(168, 130, 255, 0.78)' },
        { offset: 0.52, color: 'rgba(76, 42, 176, 0.48)' },
        { offset: 0.8, color: 'rgba(76, 42, 176, 0.0)' },
    ],
};
export const FACET_CARD: CardDefinition = {
    id: 'amethyst',
    name: 'Facet',
    tag: 'CRYSTAL',
    trait: '紫晶折射 · Geode Prism',
    serial: '007/012',
    rarity: 'rare',
    rarityMark: '◆◆',
    rarityLabel: 'RARE',
    frameBg: 'linear-gradient(155deg, #372975 0%, #1b1440 50%, #0e0a24 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(27, 20, 58, 0.93), rgba(15, 11, 34, 0.96))',
    edgeColor: '#110c2b',
    textColor: '#f2efff',
    windowBg:
        'linear-gradient(125deg, rgba(255, 255, 255, 0.14) 0%, transparent 32%, rgba(176, 138, 255, 0.18) 54%, transparent 78%), ' +
        'radial-gradient(70% 60% at 50% 42%, rgba(168, 130, 255, 0.78) 0%, rgba(76, 42, 176, 0.48) 52%, transparent 80%), ' +
        'linear-gradient(175deg, #2d1b70 0%, #170d42 62%, #09051f 100%)',
    frameGradient: {
        angleDeg: 155,
        stops: [
            { offset: 0.0, color: '#372975' },
            { offset: 0.5, color: '#1b1440' },
            { offset: 1.0, color: '#0e0a24' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(27, 20, 58, 0.93)' },
            { offset: 1.0, color: 'rgba(15, 11, 34, 0.96)' },
        ],
    },
    windowLinearGradient: FACET_WINDOW_LINEAR,
    windowRadialLayers: [FACET_WINDOW_RADIAL],
    windowLayers: [
        { kind: 'linear', gradient: FACET_WINDOW_LINEAR },
        { kind: 'radial', gradient: FACET_WINDOW_RADIAL },
        {
            kind: 'linear',
            gradient: {
                angleDeg: 125,
                stops: [
                    { offset: 0.0, color: 'rgba(255, 255, 255, 0.14)' },
                    { offset: 0.32, color: 'rgba(255, 255, 255, 0.0)' },
                    { offset: 0.32, color: 'rgba(176, 138, 255, 0.0)' },
                    { offset: 0.54, color: 'rgba(176, 138, 255, 0.18)' },
                    { offset: 0.78, color: 'rgba(176, 138, 255, 0.0)' },
                ],
            },
        },
    ],
    character: {
        resourcePath: 'textures/cards/amethyst/texture',
        image: 'assets/characters/amethyst.png',
        rigged: true,
        eyeLeft: { x: 38.5, y: 47.0, size: 8.2 },
        eyeRight: { x: 56.5, y: 46.0, size: 8.2 },
        mouth: { x: 48.0, y: 55.5, width: 7.4 },
    },
};

/** 008/012 Orbit (id: saturn, Holo Rare) — `cards-config.js:222-247` */
export const ORBIT_CARD: CardDefinition = {
    id: 'saturn',
    name: 'Orbit',
    tag: 'COSMOS',
    trait: '星环巡游 · Celestial Ring',
    serial: '008/012',
    rarity: 'holo',
    rarityMark: '◆◆◆',
    rarityLabel: 'HOLO RARE',
    frameBg: 'linear-gradient(155deg, #2b3f8c 0%, #152052 48%, #0b102e 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(18, 28, 68, 0.93), rgba(10, 16, 42, 0.96))',
    edgeColor: '#0c1336',
    textColor: '#edf3ff',
    windowBg:
        'radial-gradient(circle, rgba(255, 255, 255, 0.9) 0 1px, transparent 1.6px) 0 0 / 32px 32px, ' +
        'radial-gradient(circle, rgba(168, 212, 255, 0.65) 0 0.9px, transparent 1.5px) 15px 11px / 23px 23px, ' +
        'radial-gradient(75% 58% at 50% 46%, rgba(88, 148, 255, 0.62) 0%, rgba(38, 68, 184, 0.35) 54%, transparent 82%), ' +
        'linear-gradient(170deg, #0b133b 0%, #162b78 55%, #070b24 100%)',
    frameGradient: {
        angleDeg: 155,
        stops: [
            { offset: 0.0, color: '#2b3f8c' },
            { offset: 0.48, color: '#152052' },
            { offset: 1.0, color: '#0b102e' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(18, 28, 68, 0.93)' },
            { offset: 1.0, color: 'rgba(10, 16, 42, 0.96)' },
        ],
    },
    windowLinearGradient: {
        angleDeg: 170,
        stops: [
            { offset: 0.0, color: '#0b133b' },
            { offset: 0.55, color: '#162b78' },
            { offset: 1.0, color: '#070b24' },
        ],
    },
    windowRadialLayers: [
        {
            centerXRatio: 0.5,
            centerYRatio: 0.46,
            radiusXRatio: 0.75,
            radiusYRatio: 0.58,
            stops: [
                { offset: 0.0, color: 'rgba(88, 148, 255, 0.62)' },
                { offset: 0.54, color: 'rgba(38, 68, 184, 0.35)' },
                { offset: 0.82, color: 'rgba(38, 68, 184, 0.0)' },
            ],
        },
    ],
    windowStarPatterns: [
        {
            tileSizeRefPx: 32,
            offsetXRefPx: 0,
            offsetYRefPx: 0,
            dotRadiusRefPx: 1.0,
            fadeRadiusRefPx: 1.6,
            color: 'rgba(255, 255, 255, 0.9)',
        },
        {
            tileSizeRefPx: 23,
            offsetXRefPx: 15,
            offsetYRefPx: 11,
            dotRadiusRefPx: 0.9,
            fadeRadiusRefPx: 1.5,
            color: 'rgba(168, 212, 255, 0.65)',
        },
    ],
    character: {
        resourcePath: 'textures/cards/saturn/texture',
        image: 'assets/characters/saturn.png',
        rigged: true,
        eyeLeft: { x: 39.0, y: 49.5, size: 7.4 },
        eyeRight: { x: 54.0, y: 48.5, size: 7.4 },
        mouth: { x: 46.8, y: 56.8, width: 6.8 },
    },
};

/** 009/012 Vortex (id: nebula, Holo Rare, nebula starfield) — `cards-config.js:248-272` */
export const VORTEX_CARD: CardDefinition = {
    id: 'nebula',
    name: 'Vortex',
    tag: 'NEBULA',
    trait: '星云坍缩 · Event Horizon',
    serial: '009/012',
    rarity: 'holo',
    rarityMark: '◆◆◆',
    rarityLabel: 'HOLO RARE',
    frameBg: 'linear-gradient(155deg, #54206e 0%, #260d38 50%, #12051c 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(36, 13, 52, 0.93), rgba(19, 6, 29, 0.96))',
    edgeColor: '#160624',
    textColor: '#fcedff',
    windowBg:
        'radial-gradient(circle, rgba(255, 230, 255, 0.78) 0 1px, transparent 1.6px) 6px 8px / 28px 28px, ' +
        'radial-gradient(70% 58% at 50% 46%, rgba(255, 102, 224, 0.75) 0%, rgba(118, 34, 196, 0.5) 48%, transparent 82%), ' +
        'linear-gradient(170deg, #24083d 0%, #4d136e 52%, #11041f 100%)',
    frameGradient: {
        angleDeg: 155,
        stops: [
            { offset: 0.0, color: '#54206e' },
            { offset: 0.5, color: '#260d38' },
            { offset: 1.0, color: '#12051c' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(36, 13, 52, 0.93)' },
            { offset: 1.0, color: 'rgba(19, 6, 29, 0.96)' },
        ],
    },
    windowLinearGradient: {
        angleDeg: 170,
        stops: [
            { offset: 0.0, color: '#24083d' },
            { offset: 0.52, color: '#4d136e' },
            { offset: 1.0, color: '#11041f' },
        ],
    },
    windowRadialLayers: [
        {
            centerXRatio: 0.5,
            centerYRatio: 0.46,
            radiusXRatio: 0.7,
            radiusYRatio: 0.58,
            stops: [
                { offset: 0.0, color: 'rgba(255, 102, 224, 0.75)' },
                { offset: 0.48, color: 'rgba(118, 34, 196, 0.5)' },
                { offset: 0.82, color: 'rgba(118, 34, 196, 0.0)' },
            ],
        },
    ],
    windowStarPatterns: [
        {
            tileSizeRefPx: 28,
            offsetXRefPx: 6,
            offsetYRefPx: 8,
            dotRadiusRefPx: 1.0,
            fadeRadiusRefPx: 1.6,
            color: 'rgba(255, 230, 255, 0.78)',
        },
    ],
    character: {
        resourcePath: 'textures/cards/nebula/texture',
        image: 'assets/characters/nebula.png',
        rigged: true,
        eyeLeft: { x: 41.5, y: 46.5, size: 6.8 },
        eyeRight: { x: 53.0, y: 46.5, size: 6.8 },
        mouth: { x: 47.5, y: 53.8, width: 6.2 },
    },
};

/** 010/012 Prismix (Ultra Rare, silver-white prism frame; reuses existing mascot.png) — `cards-config.js:273-296` */
export const PRISMIX_CARD: CardDefinition = {
    id: 'prismix',
    name: 'Prismix',
    tag: 'ORIGIN',
    trait: '原初棱镜 · Genesis Spectrum',
    serial: '010/012',
    rarity: 'ultra',
    rarityMark: '★★★',
    rarityLabel: 'ULTRA RARE',
    frameBg: 'linear-gradient(135deg, #f4f7ff 0%, #c5d6ff 26%, #ffffff 50%, #d8c7ff 74%, #dce8ff 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(248, 250, 255, 0.94), rgba(232, 238, 252, 0.97))',
    edgeColor: '#7b8ec4',
    textColor: '#161d36',
    windowBg:
        'radial-gradient(68% 58% at 50% 45%, rgba(255, 255, 255, 0.92) 0%, rgba(132, 224, 255, 0.62) 38%, rgba(162, 132, 255, 0.48) 68%, transparent 92%), ' +
        'linear-gradient(125deg, #3264d6 0%, #5b3fd6 36%, #249ec9 72%, #1d2659 100%)',
    frameGradient: {
        angleDeg: 135,
        stops: [
            { offset: 0.0, color: '#f4f7ff' },
            { offset: 0.26, color: '#c5d6ff' },
            { offset: 0.5, color: '#ffffff' },
            { offset: 0.74, color: '#d8c7ff' },
            { offset: 1.0, color: '#dce8ff' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(248, 250, 255, 0.94)' },
            { offset: 1.0, color: 'rgba(232, 238, 252, 0.97)' },
        ],
    },
    windowLinearGradient: {
        angleDeg: 125,
        stops: [
            { offset: 0.0, color: '#3264d6' },
            { offset: 0.36, color: '#5b3fd6' },
            { offset: 0.72, color: '#249ec9' },
            { offset: 1.0, color: '#1d2659' },
        ],
    },
    windowRadialLayers: [
        {
            centerXRatio: 0.5,
            centerYRatio: 0.45,
            radiusXRatio: 0.68,
            radiusYRatio: 0.58,
            stops: [
                { offset: 0.0, color: 'rgba(255, 255, 255, 0.92)' },
                { offset: 0.38, color: 'rgba(132, 224, 255, 0.62)' },
                { offset: 0.68, color: 'rgba(162, 132, 255, 0.48)' },
                { offset: 0.92, color: 'rgba(162, 132, 255, 0.0)' },
            ],
        },
    ],
    character: {
        resourcePath: 'textures/mascot/texture',
        image: 'assets/characters/mascot.png',
        rigged: true,
        eyeLeft: { x: 37.5, y: 45.5, size: 7.4 },
        eyeRight: { x: 54.5, y: 44.5, size: 7.4 },
        mouth: { x: 46.2, y: 52.5, width: 7.2 },
    },
};

/** 011/012 Helios (Ultra Rare, gold frame) — `cards-config.js:297-320` */
export const HELIOS_CARD: CardDefinition = {
    id: 'helios',
    name: 'Helios',
    tag: 'SOLAR',
    trait: '曜金日冕 · Sovereign Corona',
    serial: '011/012',
    rarity: 'ultra',
    rarityMark: '★★★',
    rarityLabel: 'ULTRA RARE',
    frameBg: 'linear-gradient(135deg, #fff0ba 0%, #d9a136 28%, #fff7d6 50%, #bd821c 74%, #f5d67f 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(255, 249, 232, 0.94), rgba(244, 228, 188, 0.97))',
    edgeColor: '#8c5e14',
    textColor: '#2e1c00',
    windowBg:
        'radial-gradient(66% 56% at 50% 46%, rgba(255, 248, 196, 0.96) 0%, rgba(255, 166, 58, 0.72) 42%, rgba(194, 58, 48, 0.48) 74%, transparent 95%), ' +
        'linear-gradient(165deg, #6e2219 0%, #b8531e 48%, #36100d 100%)',
    frameGradient: {
        angleDeg: 135,
        stops: [
            { offset: 0.0, color: '#fff0ba' },
            { offset: 0.28, color: '#d9a136' },
            { offset: 0.5, color: '#fff7d6' },
            { offset: 0.74, color: '#bd821c' },
            { offset: 1.0, color: '#f5d67f' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(255, 249, 232, 0.94)' },
            { offset: 1.0, color: 'rgba(244, 228, 188, 0.97)' },
        ],
    },
    windowLinearGradient: {
        angleDeg: 165,
        stops: [
            { offset: 0.0, color: '#6e2219' },
            { offset: 0.48, color: '#b8531e' },
            { offset: 1.0, color: '#36100d' },
        ],
    },
    windowRadialLayers: [
        {
            centerXRatio: 0.5,
            centerYRatio: 0.46,
            radiusXRatio: 0.66,
            radiusYRatio: 0.56,
            stops: [
                { offset: 0.0, color: 'rgba(255, 248, 196, 0.96)' },
                { offset: 0.42, color: 'rgba(255, 166, 58, 0.72)' },
                { offset: 0.74, color: 'rgba(194, 58, 48, 0.48)' },
                { offset: 0.95, color: 'rgba(194, 58, 48, 0.0)' },
            ],
        },
    ],
    character: {
        resourcePath: 'textures/cards/helios/texture',
        image: 'assets/characters/helios.png',
        rigged: true,
        eyeLeft: { x: 38.5, y: 47.5, size: 7.6 },
        eyeRight: { x: 55.0, y: 47.0, size: 7.6 },
        mouth: { x: 47.0, y: 55.5, width: 7.2 },
    },
};

/** 012/012 Astral (Secret Rare, obsidian-gold frame + gold starfield) — `cards-config.js:321-345` */
export const ASTRAL_CARD: CardDefinition = {
    id: 'astral',
    name: 'Astral',
    tag: 'RELIC',
    trait: '秘藏星骸 · Eternal Relic',
    serial: '012/012',
    rarity: 'secret',
    rarityMark: '✦✦✦',
    rarityLabel: 'SECRET RARE',
    frameBg: 'linear-gradient(135deg, #242033 0%, #40325e 28%, #14121f 52%, #2d3c59 76%, #181526 100%)',
    plaqueBg: 'linear-gradient(180deg, rgba(24, 21, 36, 0.94), rgba(14, 12, 23, 0.97))',
    edgeColor: '#d4af5a',
    textColor: '#fff5d6',
    windowBg:
        'radial-gradient(circle, rgba(255, 232, 166, 0.85) 0 1px, transparent 1.7px) 4px 6px / 24px 24px, ' +
        'radial-gradient(68% 56% at 50% 46%, rgba(255, 214, 118, 0.56) 0%, rgba(168, 78, 235, 0.45) 46%, rgba(42, 168, 224, 0.26) 74%, transparent 92%), ' +
        'linear-gradient(165deg, #0d0b18 0%, #22163d 52%, #090812 100%)',
    frameGradient: {
        angleDeg: 135,
        stops: [
            { offset: 0.0, color: '#242033' },
            { offset: 0.28, color: '#40325e' },
            { offset: 0.52, color: '#14121f' },
            { offset: 0.76, color: '#2d3c59' },
            { offset: 1.0, color: '#181526' },
        ],
    },
    plaqueGradient: {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(24, 21, 36, 0.94)' },
            { offset: 1.0, color: 'rgba(14, 12, 23, 0.97)' },
        ],
    },
    windowLinearGradient: {
        angleDeg: 165,
        stops: [
            { offset: 0.0, color: '#0d0b18' },
            { offset: 0.52, color: '#22163d' },
            { offset: 1.0, color: '#090812' },
        ],
    },
    windowRadialLayers: [
        {
            centerXRatio: 0.5,
            centerYRatio: 0.46,
            radiusXRatio: 0.68,
            radiusYRatio: 0.56,
            stops: [
                { offset: 0.0, color: 'rgba(255, 214, 118, 0.56)' },
                { offset: 0.46, color: 'rgba(168, 78, 235, 0.45)' },
                { offset: 0.74, color: 'rgba(42, 168, 224, 0.26)' },
                { offset: 0.92, color: 'rgba(42, 168, 224, 0.0)' },
            ],
        },
    ],
    windowStarPatterns: [
        {
            tileSizeRefPx: 24,
            offsetXRefPx: 4,
            offsetYRefPx: 6,
            dotRadiusRefPx: 1.0,
            fadeRadiusRefPx: 1.7,
            color: 'rgba(255, 232, 166, 0.85)',
        },
    ],
    hasGoldInnerFrame: true,
    character: {
        resourcePath: 'textures/cards/astral/texture',
        image: 'assets/characters/astral.png',
        rigged: true,
        eyeLeft: { x: 42.0, y: 47.5, size: 6.4 },
        eyeRight: { x: 53.0, y: 47.5, size: 6.4 },
        mouth: { x: 47.6, y: 54.5, width: 5.8 },
    },
};

/** Authoritative 12-card catalog strictly ordered `001/012`..`012/012` (`cards-config.js:47-346`). */
export const CARD_POOL: readonly CardDefinition[] = Object.freeze([
    MOCHI_CARD,
    VOXEL_CARD,
    SPROUT_CARD,
    NIMBUS_CARD,
    EMBER_CARD,
    TIDE_CARD,
    FACET_CARD,
    ORBIT_CARD,
    VORTEX_CARD,
    PRISMIX_CARD,
    HELIOS_CARD,
    ASTRAL_CARD,
]);

/** 6-card benchmark subset retained for S2 regression comparisons. */
export const REPRESENTATIVE_CARDS: readonly CardDefinition[] = Object.freeze([
    MOCHI_CARD,
    EMBER_CARD,
    ORBIT_CARD,
    HELIOS_CARD,
    PRISMIX_CARD,
    ASTRAL_CARD,
]);

/** @deprecated Compatibility alias for the 6-card S2 prototype subset; formal logic must use `CARD_POOL`. */
export const CARD_POOL_PROTOTYPE: readonly CardDefinition[] = REPRESENTATIVE_CARDS;

/** Strict catalog lookup by canonical card ID; throws on unknown ID rather than silently substituting Mochi. */
export function getCardById(id: string): CardDefinition {
    const found = CARD_POOL.find((c) => c.id === id);
    if (!found) {
        throw new Error(`Unknown card id: "${id}"`);
    }
    return found;
}

/** Explicit demo-only fallback lookup when a caller intentionally tolerates an unmapped preview ID. */
export function getCardByIdOrDemoFallback(id: string): CardDefinition {
    return CARD_POOL.find((c) => c.id === id) ?? MOCHI_CARD;
}

export function hexToRgb01(hex: string): [number, number, number] {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    if (!Number.isFinite(n)) return [1, 1, 1];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
