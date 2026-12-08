/**
 * Pure TypeScript holographic optics, rainbow spectrum, blend modes, CSS filter chain,
 * and per-(rarity x variant) shader parameter contract.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\styles.css:67-76, 1428-1559`
 * and `F:\proj\prism-holo-pack\src\main.js:2335-2357`.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import type { CardFoilVariant, CardRarity } from './CardData';

export type HoloBlendMode = 'color-dodge' | 'overlay';
export type HoloBeamMode = 'none' | 'ultra' | 'secret';
export type HoloDebugLayerMode = 'composite' | 'base' | 'holo' | 'glitter' | 'glare' | 'clearcoat';

export const HOLO_DEBUG_LAYER_MODES: readonly HoloDebugLayerMode[] = [
    'composite',
    'base',
    'holo',
    'glitter',
    'glare',
    'clearcoat',
];

export const HOLO_MAX_TILT_DEG = 24;
export const HOLO_REFERENCE_CARD_WIDTH_PX = 280;

export interface SpectrumStop {
    /** Stop position within repeating `[0, 0.25]` period (`0% .. 25%`). */
    offset: number;
    rgb: readonly [number, number, number];
}

/** `styles.css:67-75`: `repeating-linear-gradient(112deg, ...)` with 25% period. */
export const HOLO_RAINBOW_STOPS: readonly SpectrumStop[] = [
    { offset: 0.0, rgb: [1.0, 117 / 255, 168 / 255] }, // #ff75a8
    { offset: 0.05, rgb: [1.0, 209 / 255, 102 / 255] }, // #ffd166
    { offset: 0.1, rgb: [158 / 255, 1.0, 135 / 255] }, // #9eff87
    { offset: 0.15, rgb: [102 / 255, 227 / 255, 1.0] }, // #66e3ff
    { offset: 0.2, rgb: [156 / 255, 138 / 255, 1.0] }, // #9c8aff
    { offset: 0.25, rgb: [1.0, 117 / 255, 168 / 255] }, // #ff75a8
];

export interface OpticalHoloParams {
    rxDeg: number;
    tiltRyDeg: number;
    nx: number;
    ny: number;
    /** CSS `--px` percentage `[0, 100]`. */
    px: number;
    /** CSS `--py` percentage `[0, 100]`. */
    py: number;
    /** Normalized `[0, 1]` UV coordinate for GPU shaders. */
    pxNorm: number;
    /** Normalized `[0, 1]` UV coordinate for GPU shaders. */
    pyNorm: number;
    /** Normalized radial tilt strength `[0, 1]`. */
    hyp: number;
}

export interface CardHoloConfig {
    rarity: CardRarity;
    variant: CardFoilVariant;
    blendMode: HoloBlendMode;
    opacityBase: number;
    opacityHyp: number;
    brightness: number;
    contrast: number;
    saturate: number;
    rainbowBgScale: number;
    windowMaskOnly: boolean;
    glitterOnMain: boolean;
    glitterAfterEnabled: boolean;
    glitterTilePx: number;
    glitterBrightness: number;
    beamMode: HoloBeamMode;
    glareOpacityBase: number;
    glareOpacityHyp: number;
    clearcoatSpotBase: number;
    clearcoatSpotHyp: number;
    hasGoldRim: boolean;
}

export interface PackedCardHoloUniforms {
    /** `[pxNorm, pyNorm, hyp, enabled (0|1)]` */
    opticsParams: [number, number, number, number];
    /** `[holoOpacity, glareOpacity, clearcoatSpotAlpha, blendOverlayFlag (0=dodge,1=overlay)]` */
    holoStyleA: [number, number, number, number];
    /** `[brightness, contrast, saturate, rainbowBgScale]` */
    holoStyleB: [number, number, number, number];
    /** `[windowMaskOnly (0|1), beamMode (0=none,1=ultra,2=secret), glitterMainMask (0|1), glitterAfter (0|1)]` */
    holoStyleC: [number, number, number, number];
    /** `[debugLayerIndex (0..5), glitterTileRepeatX, glitterTileRepeatY, goldRimFlag (0|1)]` */
    debugParams: [number, number, number, number];
}

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

function clamp01(v: number): number {
    return clamp(v, 0, 1);
}

/**
 * Computes optical holo parameters into a reusable output object (zero allocation).
 * Never feed 180-deg flip angle into `tiltRyDeg`.
 */
export function computeOpticalHoloParamsInto(
    rxDeg: number,
    tiltRyDeg: number,
    out: OpticalHoloParams,
): OpticalHoloParams {
    const nx = clamp(tiltRyDeg / HOLO_MAX_TILT_DEG, -1, 1);
    const ny = clamp(rxDeg / HOLO_MAX_TILT_DEG, -1, 1);
    const px = 50 + nx * 50;
    const py = 50 - ny * 50;
    const hyp = Math.min(1, Math.hypot(nx, ny));
    out.rxDeg = rxDeg;
    out.tiltRyDeg = tiltRyDeg;
    out.nx = nx;
    out.ny = ny;
    out.px = px;
    out.py = py;
    out.pxNorm = px * 0.01;
    out.pyNorm = py * 0.01;
    out.hyp = hyp;
    return out;
}

/**
 * Computes optical holo parameters from tilt-only Euler angles (`main.js:2336-2340`).
 * Never feed 180-deg flip angle into `tiltRyDeg`.
 */
export function computeOpticalHoloParams(rxDeg: number, tiltRyDeg: number): OpticalHoloParams {
    return computeOpticalHoloParamsInto(rxDeg, tiltRyDeg, {
        rxDeg: 0,
        tiltRyDeg: 0,
        nx: 0,
        ny: 0,
        px: 50,
        py: 50,
        pxNorm: 0.5,
        pyNorm: 0.5,
        hyp: 0,
    });
}

/**
 * Converts CSS right/top perspective Euler (`rotateX(rx) rotateY(flip + tiltRy)`) to Cocos
 * right-handed Euler `[rx, ry, rz]`, isolating card flip (`0` / `180`) from optical tilt.
 */
export function cssTiltToCocosEuler(
    cssRxDeg: number,
    cssTiltRyDeg: number,
    flipRyDeg = 0,
): [number, number, number] {
    return [-cssRxDeg, flipRyDeg + cssTiltRyDeg, 0];
}

const DEG_TO_RAD = Math.PI / 180;

/**
 * Converts full CSS transform rotation chain `rotateZ(rz) rotateX(rx) rotateY(totalRy)`
 * into an exact right-handed Cocos quaternion `[x, y, z, w]` matching:
 * `S * Rz_css(rz) * Rx_css(rx) * Ry_css(totalRy) * S = Rz(-rz) * Rx(-rx) * Ry(+totalRy)`.
 */
export function cssCardRotationToQuat(
    cssRzDeg: number,
    cssRxDeg: number,
    cssTotalRyDeg: number,
    out: [number, number, number, number] = [0, 0, 0, 1],
): [number, number, number, number] {
    const hz = (-cssRzDeg * DEG_TO_RAD) * 0.5;
    const hx = (-cssRxDeg * DEG_TO_RAD) * 0.5;
    const hy = (cssTotalRyDeg * DEG_TO_RAD) * 0.5;

    const sz = Math.sin(hz);
    const cz = Math.cos(hz);
    const sx = Math.sin(hx);
    const cx = Math.cos(hx);
    const sy = Math.sin(hy);
    const cy = Math.cos(hy);

    // qXY = qX(sx, 0, 0, cx) * qY(0, sy, 0, cy) -> i*j = +k
    const xyW = cx * cy;
    const xyX = sx * cy;
    const xyY = cx * sy;
    const xyZ = sx * sy;

    // q = qZ(cz, sz) * qXY
    out[0] = cz * xyX - sz * xyY;
    out[1] = cz * xyY + sz * xyX;
    out[2] = sz * xyW + cz * xyZ;
    out[3] = cz * xyW - sz * xyZ;
    return out;
}

export const CSS_PERSPECTIVE_PX = 1400;

/**
 * Maps CSS `translate3d(x, y, z)` (`perspective: 1400px`) into Cocos world space `[wx, wy, wz]`
 * preserving both linear screen translation (`Y` inverted) and exact `1400 / (1400 - z)` depth scaling.
 */
export function mapCssPoseToCocosWorld(
    cssX: number,
    cssY: number,
    cssZ: number,
    referenceCardWidthCss: number,
    cardWorldWidth: number,
    cameraDistanceZ: number,
    out: [number, number, number] = [0, 0, 0],
): [number, number, number] {
    const safeRefW = Math.max(1e-3, referenceCardWidthCss);
    const cssPxToWorld = cardWorldWidth / safeRefW;
    const clampedZ = Math.min(cssZ, CSS_PERSPECTIVE_PX - 120);
    out[0] = cssX * cssPxToWorld;
    out[1] = -cssY * cssPxToWorld;
    out[2] = cameraDistanceZ * (clampedZ / CSS_PERSPECTIVE_PX);
    return out;
}

/**
 * Resolves exact material & shader configuration following `src/styles.css:1438-1559`
 * CSS specificity & source-order cascade across all 15 `(5 rarities x 3 variants)` pairs.
 */
export function resolveCardHoloConfig(
    rarity: CardRarity,
    variant: CardFoilVariant,
): CardHoloConfig {
    const isCommonMasked = rarity === 'common' && variant !== 'reverse';
    const isPrism = variant === 'prism';

    let blendMode: HoloBlendMode = 'color-dodge';
    let opacityBase = isCommonMasked ? 0.46 : 0.28;
    let opacityHyp = isCommonMasked ? 0.44 : 0.62;
    let brightness = isPrism ? 0.88 : 0.74;
    let contrast = isPrism ? 1.65 : 1.48;
    let saturate = isPrism ? 1.65 : 1.42;
    let rainbowBgScale = 4.0;
    let beamMode: HoloBeamMode = 'none';
    let hasGoldRim = false;

    if (rarity === 'ultra') {
        blendMode = 'overlay';
        opacityBase = 0.56;
        opacityHyp = 0.44;
        beamMode = 'ultra';
    } else if (rarity === 'secret') {
        // `.card.rarity-secret .foil-holo` appears after `.card.variant-prism .foil-holo`
        // at equal specificity `(0, 2, 0)` in `styles.css:1541-1544`, so it overrides Prism filter.
        blendMode = 'color-dodge';
        opacityBase = 0.58;
        opacityHyp = 0.42;
        brightness = 0.88;
        contrast = 1.55;
        saturate = 1.7;
        rainbowBgScale = 3.2;
        beamMode = 'secret';
        hasGoldRim = true;
    }

    return {
        rarity,
        variant,
        blendMode,
        opacityBase,
        opacityHyp,
        brightness,
        contrast,
        saturate,
        rainbowBgScale,
        windowMaskOnly: isCommonMasked,
        glitterOnMain: isCommonMasked,
        glitterAfterEnabled: !isCommonMasked,
        glitterTilePx: isCommonMasked ? 112 : 140,
        glitterBrightness: 1.85,
        beamMode,
        glareOpacityBase: 0.22,
        glareOpacityHyp: 0.54,
        clearcoatSpotBase: 0.06,
        clearcoatSpotHyp: 0.34,
        hasGoldRim,
    };
}

export interface CardHoloCustomOverride {
    readonly enabled?: boolean;
    readonly intensity?: number;
    readonly glareIntensity?: number;
    readonly clearcoatIntensity?: number;
    readonly palette?: readonly [string, string, string, string, string];
    readonly rainbowScale?: number | null;
    readonly glitterEnabled?: boolean | null;
    readonly glitterTileScale?: number;
    readonly beamMode?: 'inherit' | HoloBeamMode;
    readonly mask?: 'inherit' | 'window' | 'full';
    readonly goldRim?: boolean | null;
}

export interface CardHoloCustomization extends CardHoloCustomOverride {
    readonly byRarity?: Partial<Record<CardRarity, CardHoloCustomOverride>>;
    readonly byRarityVariant?: Partial<Record<`${CardRarity}:${CardFoilVariant}`, CardHoloCustomOverride>>;
}

export type HoloPaletteRgb5 = readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
];

export interface ResolvedCardHoloRuntime {
    readonly config: CardHoloConfig;
    readonly enabled: boolean;
    readonly intensity: number;
    readonly glareIntensity: number;
    readonly clearcoatIntensity: number;
    readonly paletteRgb5: HoloPaletteRgb5;
}

export const DEFAULT_HOLO_PALETTE_RGB5: HoloPaletteRgb5 = [
    HOLO_RAINBOW_STOPS[0].rgb,
    HOLO_RAINBOW_STOPS[1].rgb,
    HOLO_RAINBOW_STOPS[2].rgb,
    HOLO_RAINBOW_STOPS[3].rgb,
    HOLO_RAINBOW_STOPS[4].rgb,
];

function parseHex6Tuple(hex: string): readonly [number, number, number] {
    const clean = hex.startsWith('#') ? hex.slice(1) : hex;
    if (clean.length !== 6) return [1, 1, 1];
    const n = parseInt(clean, 16);
    if (!Number.isFinite(n)) return [1, 1, 1];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Resolves customized holo parameters in exact cascade order:
 * base 15-(rarity x variant) defaults -> global override -> `byRarity` -> `byRarityVariant`.
 */
export function resolveCustomizedCardHolo(
    rarity: CardRarity,
    variant: CardFoilVariant,
    customization?: CardHoloCustomization,
): ResolvedCardHoloRuntime {
    const base = resolveCardHoloConfig(rarity, variant);
    if (!customization) {
        return {
            config: base,
            enabled: true,
            intensity: 1,
            glareIntensity: 1,
            clearcoatIntensity: 1,
            paletteRgb5: DEFAULT_HOLO_PALETTE_RGB5,
        };
    }

    const rOv = customization.byRarity?.[rarity];
    const rvKey = `${rarity}:${variant}` as `${CardRarity}:${CardFoilVariant}`;
    const rvOv = customization.byRarityVariant?.[rvKey];

    const merged: {
        enabled: boolean;
        intensity: number;
        glareIntensity: number;
        clearcoatIntensity: number;
        palette?: readonly [string, string, string, string, string];
        rainbowScale: number | null;
        glitterEnabled: boolean | null;
        glitterTileScale: number;
        beamMode: 'inherit' | HoloBeamMode;
        mask: 'inherit' | 'window' | 'full';
        goldRim: boolean | null;
    } = {
        enabled: true,
        intensity: 1,
        glareIntensity: 1,
        clearcoatIntensity: 1,
        rainbowScale: null,
        glitterEnabled: null,
        glitterTileScale: 1,
        beamMode: 'inherit',
        mask: 'inherit',
        goldRim: null,
    };

    for (const layer of [customization, rOv, rvOv]) {
        if (!layer) continue;
        if (layer.enabled !== undefined) merged.enabled = layer.enabled;
        if (layer.intensity !== undefined) merged.intensity = layer.intensity;
        if (layer.glareIntensity !== undefined) merged.glareIntensity = layer.glareIntensity;
        if (layer.clearcoatIntensity !== undefined) merged.clearcoatIntensity = layer.clearcoatIntensity;
        if (layer.palette !== undefined) merged.palette = layer.palette;
        if (layer.rainbowScale !== undefined) merged.rainbowScale = layer.rainbowScale;
        if (layer.glitterEnabled !== undefined) merged.glitterEnabled = layer.glitterEnabled;
        if (layer.glitterTileScale !== undefined) merged.glitterTileScale = layer.glitterTileScale;
        if (layer.beamMode !== undefined) merged.beamMode = layer.beamMode;
        if (layer.mask !== undefined) merged.mask = layer.mask;
        if (layer.goldRim !== undefined) merged.goldRim = layer.goldRim;
    }

    const config: CardHoloConfig = {
        ...base,
        rainbowBgScale:
            merged.rainbowScale !== null ? clamp(merged.rainbowScale, 0.5, 12) : base.rainbowBgScale,
        windowMaskOnly:
            merged.mask === 'window' ? true : merged.mask === 'full' ? false : base.windowMaskOnly,
        glitterOnMain: merged.glitterEnabled === false ? false : base.glitterOnMain,
        glitterAfterEnabled:
            merged.glitterEnabled === false
                ? false
                : merged.glitterEnabled === true && !base.glitterOnMain && !base.glitterAfterEnabled
                  ? true
                  : base.glitterAfterEnabled,
        glitterTilePx: clamp(base.glitterTilePx * clamp(merged.glitterTileScale, 0.25, 4), 16, 1024),
        beamMode: merged.beamMode === 'inherit' ? base.beamMode : merged.beamMode,
        hasGoldRim: merged.goldRim !== null ? merged.goldRim : base.hasGoldRim,
    };

    const paletteRgb5: HoloPaletteRgb5 = merged.palette
        ? [
              parseHex6Tuple(merged.palette[0]),
              parseHex6Tuple(merged.palette[1]),
              parseHex6Tuple(merged.palette[2]),
              parseHex6Tuple(merged.palette[3]),
              parseHex6Tuple(merged.palette[4]),
          ]
        : DEFAULT_HOLO_PALETTE_RGB5;

    return {
        config,
        enabled: merged.enabled,
        intensity: clamp(merged.intensity, 0, 2),
        glareIntensity: clamp(merged.glareIntensity, 0, 2),
        clearcoatIntensity: clamp(merged.clearcoatIntensity, 0, 2),
        paletteRgb5,
    };
}

/** Samples a 5-stop repeating rainbow spectrum (`[0, 1)`) using a custom 5-color RGB palette. */
export function sampleHoloRainbowWithPalette(
    gradCoord: number,
    paletteRgb5: HoloPaletteRgb5 = DEFAULT_HOLO_PALETTE_RGB5,
): [number, number, number] {
    const frac = gradCoord - Math.floor(gradCoord);
    const p = (frac * 4.0 - Math.floor(frac * 4.0)) * 0.25;
    const stops: readonly (readonly [number, number, number])[] = [
        paletteRgb5[0],
        paletteRgb5[1],
        paletteRgb5[2],
        paletteRgb5[3],
        paletteRgb5[4],
        paletteRgb5[0],
    ];
    for (let i = 0; i < 5; i++) {
        const endOffset = (i + 1) * 0.05;
        if (p <= endOffset || i === 4) {
            const startOffset = i * 0.05;
            const t = clamp01((p - startOffset) / 0.05);
            const a = stops[i];
            const b = stops[i + 1];
            return [
                a[0] + (b[0] - a[0]) * t,
                a[1] + (b[1] - a[1]) * t,
                a[2] + (b[2] - a[2]) * t,
            ];
        }
    }
    return [paletteRgb5[0][0], paletteRgb5[0][1], paletteRgb5[0][2]];
}
/** Samples the repeating 25%-period CSS rainbow gradient `[0, 1)`. */
export function sampleHoloRainbow(gradCoord: number): [number, number, number] {
    const frac = gradCoord - Math.floor(gradCoord);
    const p = (frac * 4.0 - Math.floor(frac * 4.0)) * 0.25;
    for (let i = 0; i < HOLO_RAINBOW_STOPS.length - 1; i++) {
        const a = HOLO_RAINBOW_STOPS[i];
        const b = HOLO_RAINBOW_STOPS[i + 1];
        if (p <= b.offset || i === HOLO_RAINBOW_STOPS.length - 2) {
            const span = Math.max(1e-6, b.offset - a.offset);
            const t = clamp01((p - a.offset) / span);
            return [
                a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t,
                a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t,
                a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t,
            ];
        }
    }
    return [1, 117 / 255, 168 / 255];
}

/** NaN/Inf-safe CSS Color Dodge per W3C Compositing Level 1. */
export function blendColorDodgeChannel(backdrop: number, source: number): number {
    const b = clamp01(backdrop);
    const s = clamp01(source);
    if (b <= 0) return 0;
    if (s >= 1) return 1;
    const denom = Math.max(1e-4, 1 - s);
    return Math.min(1, b / denom);
}

export function blendColorDodge(
    backdrop: readonly [number, number, number],
    source: readonly [number, number, number],
): [number, number, number] {
    return [
        blendColorDodgeChannel(backdrop[0], source[0]),
        blendColorDodgeChannel(backdrop[1], source[1]),
        blendColorDodgeChannel(backdrop[2], source[2]),
    ];
}

/** CSS Overlay per W3C Compositing Level 1. */
export function blendOverlayChannel(backdrop: number, source: number): number {
    const b = clamp01(backdrop);
    const s = clamp01(source);
    return b < 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
}

export function blendOverlay(
    backdrop: readonly [number, number, number],
    source: readonly [number, number, number],
): [number, number, number] {
    return [
        blendOverlayChannel(backdrop[0], source[0]),
        blendOverlayChannel(backdrop[1], source[1]),
        blendOverlayChannel(backdrop[2], source[2]),
    ];
}

/** Applies CSS Filter Effects chain in exact CSS order: `brightness -> contrast -> saturate`. */
export function applyCssColorFilters(
    rgb: readonly [number, number, number],
    brightness: number,
    contrast: number,
    saturate: number,
): [number, number, number] {
    // 1. brightness
    let r = rgb[0] * brightness;
    let g = rgb[1] * brightness;
    let b = rgb[2] * brightness;

    // 2. contrast
    r = (r - 0.5) * contrast + 0.5;
    g = (g - 0.5) * contrast + 0.5;
    b = (b - 0.5) * contrast + 0.5;

    // 3. saturate (Rec.709 sRGB luminance weights)
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = lum + (r - lum) * saturate;
    g = lum + (g - lum) * saturate;
    b = lum + (b - lum) * saturate;

    return [clamp01(r), clamp01(g), clamp01(b)];
}

export function computeHoloOpacity(config: CardHoloConfig, hyp: number): number {
    return clamp01(config.opacityBase + clamp01(hyp) * config.opacityHyp);
}

export function computeGlareOpacity(config: CardHoloConfig, hyp: number): number {
    return clamp01(config.glareOpacityBase + clamp01(hyp) * config.glareOpacityHyp);
}

export function computeClearcoatSpotAlpha(config: CardHoloConfig, hyp: number): number {
    return clamp01(config.clearcoatSpotBase + clamp01(hyp) * config.clearcoatSpotHyp);
}

/**
 * Evaluates clockwise degree angle `[0, 360)` from 12-o'clock UP (`-dy` in top-down UV)
 * in physical aspect-corrected card space (`5:7`).
 */
export function evalClockwiseConicDeg(
    u: number,
    v: number,
    centerU: number,
    centerV: number,
    startAngleDeg: number,
    aspectRatio = 5 / 7,
): number {
    const dx = (u - centerU) * aspectRatio;
    const dy = v - centerV;
    const rawRad = Math.atan2(dx, -dy);
    let deg = (rawRad * 180) / Math.PI - startAngleDeg;
    deg = deg - Math.floor(deg / 360) * 360;
    return deg;
}

/** Ultra `repeating-conic-gradient` 10-degree beam alpha (`styles.css:1527-1532`). */
export function evalUltraBeamAlpha(angleDeg: number): number {
    const a = angleDeg - Math.floor(angleDeg / 10) * 10;
    if (a < 3.0) return 0;
    if (a < 4.0) return 0.5 * (a - 3.0);
    if (a <= 5.0) return 0.5;
    if (a < 6.0) return 0.5 * (6.0 - a);
    return 0;
}

/** Secret dual `repeating-conic-gradient` RGBA (`24°` pink/cyan star + `15°` gold star, `styles.css:1546-1557`). */
export function evalSecretBeamsRgba(
    u: number,
    v: number,
    px: number,
    py: number,
): [number, number, number, number] {
    const ang1 = evalClockwiseConicDeg(u, v, 0.5, 0.35, px * 1.4);
    const m1 = ang1 - Math.floor(ang1 / 24) * 24;
    let s1: [number, number, number, number] = [0, 0, 0, 0];
    if (m1 <= 4.0) s1 = [1.0, 110 / 255, 218 / 255, 0.55];
    else if (m1 >= 12.0 && m1 <= 16.0) s1 = [92 / 255, 230 / 255, 1.0, 0.55];

    const ang2 = evalClockwiseConicDeg(u, v, 0.5, 0.58, (100 - py) * 1.4);
    const m2 = ang2 - Math.floor(ang2 / 15) * 15;
    const s2: [number, number, number, number] = m2 <= 3.0 ? [1.0, 216 / 255, 102 / 255, 0.45] : [0, 0, 0, 0];

    // Normal alpha-over: star1 over star2
    const outA = s1[3] + s2[3] * (1 - s1[3]);
    if (outA < 1e-6) return [0, 0, 0, 0];
    return [
        (s1[0] * s1[3] + s2[0] * s2[3] * (1 - s1[3])) / outA,
        (s1[1] * s1[3] + s2[1] * s2[3] * (1 - s1[3])) / outA,
        (s1[2] * s1[3] + s2[2] * s2[3] * (1 - s1[3])) / outA,
        outA,
    ];
}

export function debugLayerModeToIndex(mode: HoloDebugLayerMode): number {
    const idx = HOLO_DEBUG_LAYER_MODES.indexOf(mode);
    return idx >= 0 ? idx : 0;
}

export function createEmptyPackedHoloUniforms(): PackedCardHoloUniforms {
    return {
        opticsParams: [0.5, 0.5, 0, 1],
        holoStyleA: [0.28, 0.22, 0.06, 0],
        holoStyleB: [0.74, 1.48, 1.42, 4.0],
        holoStyleC: [0, 0, 0, 1],
        debugParams: [0, 2.0, 2.8, 0],
    };
}

export function packHoloUniformsInto(
    config: CardHoloConfig,
    optics: OpticalHoloParams,
    holoEnabled: boolean,
    debugLayer: HoloDebugLayerMode,
    out: PackedCardHoloUniforms,
    intensity = 1,
    glareIntensity = 1,
): PackedCardHoloUniforms {
    const cardRefW = HOLO_REFERENCE_CARD_WIDTH_PX;
    const cardRefH = cardRefW * 1.4;
    const repeatX = cardRefW / Math.max(1, config.glitterTilePx);
    const repeatY = cardRefH / Math.max(1, config.glitterTilePx);

    out.opticsParams[0] = optics.pxNorm;
    out.opticsParams[1] = optics.pyNorm;
    out.opticsParams[2] = optics.hyp;
    out.opticsParams[3] = holoEnabled ? 1 : 0;

    out.holoStyleA[0] = clamp01(computeHoloOpacity(config, optics.hyp) * clamp(intensity, 0, 2));
    out.holoStyleA[1] = clamp01(computeGlareOpacity(config, optics.hyp) * clamp(glareIntensity, 0, 2));
    out.holoStyleA[2] = computeClearcoatSpotAlpha(config, optics.hyp);
    out.holoStyleA[3] = config.blendMode === 'overlay' ? 1 : 0;

    out.holoStyleB[0] = config.brightness;
    out.holoStyleB[1] = config.contrast;
    out.holoStyleB[2] = config.saturate;
    out.holoStyleB[3] = config.rainbowBgScale;

    out.holoStyleC[0] = config.windowMaskOnly ? 1 : 0;
    out.holoStyleC[1] = config.beamMode === 'secret' ? 2 : config.beamMode === 'ultra' ? 1 : 0;
    out.holoStyleC[2] = config.glitterOnMain ? 1 : 0;
    out.holoStyleC[3] = config.glitterAfterEnabled ? 1 : 0;

    out.debugParams[0] = debugLayerModeToIndex(debugLayer);
    out.debugParams[1] = repeatX;
    out.debugParams[2] = repeatY;
    out.debugParams[3] = config.hasGoldRim ? 1 : 0;

    return out;
}

export function packHoloUniforms(
    config: CardHoloConfig,
    optics: OpticalHoloParams,
    holoEnabled: boolean,
    debugLayer: HoloDebugLayerMode = 'composite',
): PackedCardHoloUniforms {
    return packHoloUniformsInto(config, optics, holoEnabled, debugLayer, createEmptyPackedHoloUniforms());
}
