/**
 * Particle & Shockwave presets ported strictly from `F:\proj\prism-holo-pack\src\main.js`
 * (`FX-04`, `FX-06`, `FX-12`, `FX-13`) plus reserved presets for S2.4.3/S3 (`shakePackPeek` / `luckArmed`).
 *
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

import { RARITY_META } from '../card/CardData';
import type { CardFoilVariant, CardRarity } from '../card/CardData';
import { RAINBOW_PALETTE } from './RibbonJetController';

export type Rgb01Tuple = readonly [number, number, number];

export interface SparkEmitPreset {
    count: number;
    colors: readonly string[];
    speedMin: number;
    speedMax: number;
    gravity: number;
    lifeMin: number;
    lifeMax: number;
    scaleMin: number;
    scaleMax: number;
}

export interface ShockRingEmitSpec {
    r0: number;
    r1: number;
    age: number;
    life: number;
    color: string;
    width: number;
}

export interface CardRevealParticlePreset {
    rings: readonly ShockRingEmitSpec[];
    sparks: SparkEmitPreset;
}

export const DEFAULT_SPARK_PRESET: SparkEmitPreset = {
    count: 12,
    colors: ['#ffffff'],
    speedMin: 120,
    speedMax: 420,
    gravity: 680,
    lifeMin: 0.28,
    lifeMax: 0.62,
    scaleMin: 0.55,
    scaleMax: 1.25,
};

export const TEAR_TIP_SPARK_PRESET: SparkEmitPreset = {
    count: 1,
    colors: ['#ffffff', '#dce8ff', '#ffd454', '#5ce6ff', '#ff66dc'],
    speedMin: 70,
    speedMax: 250,
    gravity: 640,
    lifeMin: 0.18,
    lifeMax: 0.42,
    scaleMin: 0.45,
    scaleMax: 0.95,
};

export const CONFETTI_COLORS_NORMAL: readonly string[] = [...RAINBOW_PALETTE, '#ffffff'];
export const CONFETTI_COLORS_GOD: readonly string[] = [
    '#ffd454',
    '#fff4b8',
    '#ff66dc',
    '#5ce6ff',
    '#a288ff',
    '#ffffff',
];

const PACK_BURST_SPARK_COLORS: readonly string[] = ['#ffd454', '#ffffff', '#5ce6ff', '#ff66dc', '#4fd9a0'];
const SECRET_RING_COLORS: readonly string[] = ['#ff5cd6', '#ffd454', '#5ce6ff'];
const SECRET_SPARK_COLORS: readonly string[] = ['#ffd454', '#ff66dc', '#5ce6ff', '#ffffff', '#a98cff'];
const ULTRA_RING_COLORS: readonly string[] = ['#ffd454', '#ffffff'];
const ULTRA_SPARK_COLORS: readonly string[] = ['#ffd454', '#fff3b0', '#ff9e44', '#ffffff'];

const RGB_CACHE = new Map<string, Rgb01Tuple>();

/** Converts `#rrggbb` into cached normalized `[0..1]` sRGB tuple without allocations after warmup. */
export function parseHexColor01(hex: string): Rgb01Tuple {
    const cached = RGB_CACHE.get(hex);
    if (cached) return cached;

    const clean = hex.startsWith('#') ? hex.slice(1) : hex;
    let tuple: Rgb01Tuple = [1, 1, 1];
    if (clean.length === 6) {
        const num = parseInt(clean, 16);
        if (Number.isFinite(num)) {
            tuple = [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
        }
    } else if (clean.length === 3) {
        const r = parseInt(clean[0] + clean[0], 16);
        const g = parseInt(clean[1] + clean[1], 16);
        const b = parseInt(clean[2] + clean[2], 16);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
            tuple = [r / 255, g / 255, b / 255];
        }
    }
    RGB_CACHE.set(hex, tuple);
    return tuple;
}

/** Exact port of `preloadConfettiPool` count (`main.js:873`). */
export function getConfettiPoolCount(coarsePointer: boolean, isGodPack: boolean): number {
    return coarsePointer ? 120 : isGodPack ? 260 : 210;
}

/** Exact port of `preloadConfettiPool` palette (`main.js:874-876`). */
export function getConfettiPalette(isGodPack: boolean): readonly string[] {
    return isGodPack ? CONFETTI_COLORS_GOD : CONFETTI_COLORS_NORMAL;
}

/** Exact port of `triggerPackBurst` double shock rings (`main.js:1770-1773`). */
export function getPackBurstRingSpecs(packWidthCss: number, isGodPack: boolean): [ShockRingEmitSpec, ShockRingEmitSpec] {
    return [
        {
            r0: packWidthCss * 0.22,
            r1: packWidthCss * 1.35,
            age: 0,
            life: 0.46,
            color: isGodPack ? '#ffd454' : '#5ce6ff',
            width: 4.2,
        },
        {
            r0: packWidthCss * 0.18,
            r1: packWidthCss * 1.65,
            age: -0.05,
            life: 0.52,
            color: '#ff66dc',
            width: 2.8,
        },
    ];
}

/** Exact port of `triggerPackBurst` burst sparks (`main.js:1774-1784`). */
export function getPackBurstSparkPreset(coarsePointer: boolean): SparkEmitPreset {
    return {
        count: coarsePointer ? 24 : 42,
        colors: PACK_BURST_SPARK_COLORS,
        speedMin: 180,
        speedMax: 620,
        gravity: 540,
        lifeMin: 0.36,
        lifeMax: 0.78,
        scaleMin: 0.75,
        scaleMax: 1.5,
    };
}

/**
 * Exact port of `spawnFlipBurst` (`main.js:945-999`).
 * Returns `null` for `common` with `foilVariant === 'none'`.
 * Notice `common` foil (`reverse` / `prism`), `rare`, and `holo` are NOT scaled by `coarsePointer`.
 */
export function getCardRevealPreset(
    rarity: CardRarity,
    foilVariant: CardFoilVariant,
    baseRadiusCss: number,
    coarsePointer: boolean,
): CardRevealParticlePreset | null {
    const meta = RARITY_META[rarity];
    if (meta.rank <= 1 && foilVariant === 'none') {
        return null;
    }

    if (rarity === 'secret') {
        const rings: ShockRingEmitSpec[] = SECRET_RING_COLORS.map((color, i) => ({
            r0: baseRadiusCss * 0.35,
            r1: baseRadiusCss * (2.5 + i * 0.45),
            age: -i * 0.055,
            life: 0.58,
            color,
            width: 4.5 - i * 0.8,
        }));
        return {
            rings,
            sparks: {
                count: coarsePointer ? 34 : 58,
                colors: SECRET_SPARK_COLORS,
                speedMin: 180,
                speedMax: 660,
                gravity: 520,
                lifeMin: 0.42,
                lifeMax: 0.88,
                scaleMin: 0.8,
                scaleMax: 1.65,
            },
        };
    }

    if (rarity === 'ultra') {
        const rings: ShockRingEmitSpec[] = ULTRA_RING_COLORS.map((color, i) => ({
            r0: baseRadiusCss * 0.35,
            r1: baseRadiusCss * (2.15 + i * 0.35),
            age: -i * 0.05,
            life: 0.5,
            color,
            width: 4 - i,
        }));
        return {
            rings,
            sparks: {
                count: coarsePointer ? 24 : 40,
                colors: ULTRA_SPARK_COLORS,
                speedMin: 160,
                speedMax: 540,
                gravity: 560,
                lifeMin: 0.36,
                lifeMax: 0.75,
                scaleMin: 0.7,
                scaleMax: 1.45,
            },
        };
    }

    const col = meta.shockColor || '#5ce6ff';
    return {
        rings: [
            {
                r0: baseRadiusCss * 0.35,
                r1: baseRadiusCss * 1.75,
                age: 0,
                life: 0.42,
                color: col,
                width: 3,
            },
        ],
        sparks: {
            count: rarity === 'holo' ? 24 : 15,
            colors: [col, '#ffffff'],
            speedMin: 120,
            speedMax: 400,
            gravity: 620,
            lifeMin: 0.3,
            lifeMax: 0.6,
            scaleMin: 0.6,
            scaleMax: 1.2,
        },
    };
}

/**
 * Reserved S2.4.3 / S3 presets for future Luck-armed awakening (`main.js:1594-1608`)
 * and Shake-Pack peek (`main.js:1989-2001`). Not wired into formal S2.4.2 UI.
 */
export function getReservedLuckArmPreset(packWidthCss: number, coarsePointer: boolean): CardRevealParticlePreset {
    return {
        rings: [
            { r0: packWidthCss * 0.25, r1: packWidthCss * 1.15, age: 0, life: 0.48, color: '#ffd454', width: 4 },
            { r0: packWidthCss * 0.2, r1: packWidthCss * 1.42, age: -0.06, life: 0.54, color: '#32ad62', width: 2.8 },
        ],
        sparks: {
            count: coarsePointer ? 18 : 30,
            colors: ['#ffd454', '#fff4b8', '#32ad62', '#5ce6ff', '#ff66dc'],
            speedMin: 140,
            speedMax: 480,
            gravity: 480,
            lifeMin: 0.34,
            lifeMax: 0.72,
            scaleMin: 0.65,
            scaleMax: 1.35,
        },
    };
}

export function getReservedShakePackSparkPreset(topRarity: CardRarity, isGodPack: boolean): SparkEmitPreset {
    const rank = RARITY_META[topRarity].rank;
    const sparkColor = isGodPack ? '#ffd454' : RARITY_META[topRarity].shockColor;
    return {
        count: 4 + rank,
        colors: isGodPack ? ['#ffd454', '#ff66dc', '#5ce6ff', '#ffffff'] : [sparkColor, '#ffffff'],
        speedMin: 80,
        speedMax: 280 + rank * 35,
        gravity: 420,
        lifeMin: 0.3,
        lifeMax: 0.68,
        scaleMin: DEFAULT_SPARK_PRESET.scaleMin,
        scaleMax: DEFAULT_SPARK_PRESET.scaleMax,
    };
}
