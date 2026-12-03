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
): PackedCardHoloUniforms {
    const cardRefW = HOLO_REFERENCE_CARD_WIDTH_PX;
    const cardRefH = cardRefW * 1.4;
    const repeatX = cardRefW / Math.max(1, config.glitterTilePx);
    const repeatY = cardRefH / Math.max(1, config.glitterTilePx);

    out.opticsParams[0] = optics.pxNorm;
    out.opticsParams[1] = optics.pyNorm;
    out.opticsParams[2] = optics.hyp;
    out.opticsParams[3] = holoEnabled ? 1 : 0;

    out.holoStyleA[0] = computeHoloOpacity(config, optics.hyp);
    out.holoStyleA[1] = computeGlareOpacity(config, optics.hyp);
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
