/**
 * Collectible card data contract, rarity metadata, foil variant enum, and 6 representative cards
 * covering all 5 rarities (`common`, `rare`, `holo`, `ultra`, `secret`).
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\cards-config.js:30-346` & `src\main.js:98-101, 1075-1134`.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

export type CardRarity = 'common' | 'rare' | 'holo' | 'ultra' | 'secret';
export type CardFoilVariant = 'none' | 'reverse' | 'prism';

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
 * e.g. Orbit's twin starfields (`32px`, `23px`) and Astral's gold starfield (`24px`).
 */
export interface StarfieldPatternSpec {
    tileSizeRefPx: number;
    offsetXRefPx: number;
    offsetYRefPx: number;
    dotRadiusRefPx: number;
    fadeRadiusRefPx: number;
    color: string;
}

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
    /** Secret rare inset gold border (`styles.css:1537-1538`). */
    hasGoldInnerFrame?: boolean;
    character: CardCharacterRig;
    fullArtImage?: string;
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

export const REPRESENTATIVE_CARDS: readonly CardDefinition[] = [
    MOCHI_CARD,
    EMBER_CARD,
    ORBIT_CARD,
    HELIOS_CARD,
    PRISMIX_CARD,
    ASTRAL_CARD,
];

export const CARD_POOL_PROTOTYPE: readonly CardDefinition[] = REPRESENTATIVE_CARDS;

export function getCardById(id: string): CardDefinition {
    return REPRESENTATIVE_CARDS.find((c) => c.id === id) ?? MOCHI_CARD;
}

export function hexToRgb01(hex: string): [number, number, number] {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    if (!Number.isFinite(n)) return [1, 1, 1];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
