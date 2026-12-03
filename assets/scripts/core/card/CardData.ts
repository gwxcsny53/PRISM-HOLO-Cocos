/**
 * Collectible card data contract, rarity metadata, and verified Mochi (001/012) definition.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\cards-config.js:30-72` & `src\main.js:1075-1134`.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

export type CardRarity = 'common' | 'rare' | 'holo' | 'ultra' | 'secret';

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

export interface CardEyeSpec {
    /** Left offset in character box percentage `[0, 100]`. */
    x: number;
    /** Top offset in character box percentage `[0, 100]`. */
    y: number;
    /** Width in character box percentage `[0, 100]` (`aspect-ratio: 1 / 1.18`). */
    size: number;
}

export interface CardMouthSpec {
    /** Left offset in character box percentage `[0, 100]`. */
    x: number;
    /** Top offset in character box percentage `[0, 100]`. */
    y: number;
    /** Width in character box percentage `[0, 100]` (`viewBox 0 0 28 14`, 2:1). */
    width: number;
}

export interface CardCharacterRig {
    /** Cocos `resources` texture path without extension (with `/texture` sub-asset). */
    resourcePath: string;
    /** Original reference path in `cards-config.js`. */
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
    /** Original CSS `linear-gradient(...)` reference string. */
    frameBg: string;
    /** Original CSS `linear-gradient(...)` reference string. */
    plaqueBg: string;
    edgeColor: string;
    textColor: string;
    /** Original CSS multi-layer `radial-gradient/linear-gradient` reference string. */
    windowBg: string;
    /** Parsed gradient definitions for Canvas 2D rendering. */
    frameGradient: LinearGradientSpec;
    plaqueGradient: LinearGradientSpec;
    windowLinearGradient: LinearGradientSpec;
    windowRadialLayers: readonly RadialGradientSpec[];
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

/**
 * Mochi (001/012, Common) test card matching `F:\proj\prism-holo-pack\src\cards-config.js:48-72`.
 */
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

/** Future-ready pool entry list; S2.3.1 renders Mochi only. */
export const CARD_POOL_PROTOTYPE: readonly CardDefinition[] = [MOCHI_CARD];

export function hexToRgb01(hex: string): [number, number, number] {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    if (!Number.isFinite(n)) return [1, 1, 1];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
