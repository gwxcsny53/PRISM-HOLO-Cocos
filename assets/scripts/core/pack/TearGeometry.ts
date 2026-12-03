/**
 * Pure TypeScript 97-point tear contour generator, uniform-index height evaluator,
 * remaining-contour steering solver, and shared cut-polyline contract.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\main.js:451-526`.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

export const TEAR_SEGMENTS = 96;
export const TEAR_VERTEX_COUNT = TEAR_SEGMENTS + 1; // 97
export const TEAR_BASE_Y = 10.6;
export const TEAR_MIN_Y = 8.0;
export const TEAR_MAX_Y = 19.5;

export type TearDirection = 1 | -1;

export interface TearVertex {
    xPercent: number;
    yPercent: number;
    baseY: number;
    microTooth: number;
    lipWidth: number;
    bendOffset: number;
}

export interface TearContour97 {
    vertices: TearVertex[];
    curlTightness: number;
    revision: number;
    globalRevision: number;
    vertexRevisions: number[];
}

export interface CutPolylineSample {
    uFrac: number;
    vCut: number;
    lipWidth: number;
}

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

/**
 * Updates `bendOffset` and recomputes `yPercent` using the exact original formula:
 * `yPercent = clamp(baseY + bendOffset, 8.0, 19.5) + microTooth` (`main.js:480-483`).
 * Note: final `yPercent` is NOT re-clamped after adding `microTooth`.
 */
export function applyVertexBend(vert: TearVertex, bendOffset: number): void {
    vert.bendOffset = bendOffset;
    vert.yPercent = clamp(vert.baseY + bendOffset, TEAR_MIN_Y, TEAR_MAX_Y) + vert.microTooth;
}

/**
 * Generates a 97-point (96-segment) tear contour preserving the exact original
 * parameter ranges and RNG call order (`main.js:485-507`).
 */
export function generateTearLine(rng: () => number = Math.random): TearContour97 {
    const rand = (min: number, max: number): number => min + rng() * (max - min);

    const curlTightness = rand(0.7, 1.38);
    const slope = rand(-7.0, 7.0);
    const arch = rand(-2.8, 2.8);
    const waveFreq = rand(1.6, 3.4);
    const wavePhase = rand(0, Math.PI * 2);
    const waveAmp = rand(0.3, 1.05);
    const startY = rand(10.6, 13.8);
    let drift = 0;

    const vertices: TearVertex[] = new Array<TearVertex>(TEAR_VERTEX_COUNT);
    for (let i = 0; i <= TEAR_SEGMENTS; i++) {
        const x = (i / TEAR_SEGMENTS) * 100;
        const normX = x / 50 - 1;
        const driftStep = rand(-0.24, 0.24);
        const driftSpike = rng() < 0.05 ? rand(-1.4, 1.4) : 0;
        drift = clamp(drift + driftStep + driftSpike, -2.1, 2.1);

        const px = i > 0 && i < TEAR_SEGMENTS ? x + rand(-0.28, 0.28) : x;
        const baseY =
            startY +
            slope * normX +
            arch * (1 - normX * normX) +
            waveAmp * Math.sin(normX * waveFreq * Math.PI + wavePhase) +
            drift;
        const microTooth = rand(-0.4, 0.4) + (rng() < 0.14 ? rand(-1.15, 1.15) : 0);
        const lipWidth = rng() < 0.12 ? rand(1.2, 2.05) : rand(0.36, 1.08);

        const vert: TearVertex = {
            xPercent: px,
            yPercent: 0,
            baseY,
            microTooth,
            lipWidth,
            bendOffset: 0,
        };
        applyVertexBend(vert, 0);
        vertices[i] = vert;
    }

    const vertexRevisions = new Array<number>(TEAR_VERTEX_COUNT).fill(1);
    return { vertices, curlTightness, revision: 1, globalRevision: 1, vertexRevisions };
}

/**
 * Evaluates tear line Y percent at `xPercent in [0, 100]` using the exact
 * uniform-index interpolation from `main.js:509-513`.
 */
export function tearYAt(contour: TearContour97, xPercent: number): number {
    const f = (clamp(xPercent, 0, 100) / 100) * TEAR_SEGMENTS;
    const idx = Math.min(TEAR_SEGMENTS - 1, Math.floor(f));
    const v0 = contour.vertices[idx];
    const v1 = contour.vertices[idx + 1];
    return v0.yPercent + (v1.yPercent - v0.yPercent) * (f - idx);
}

/**
 * Bends only the un-torn vertices ahead of `pivotIdx`, leaving `pivotIdx` and all
 * passed vertices untouched (`main.js:515-521`). Increments `contour.revision` and updates
 * `vertexRevisions[i]` ONLY for mutated vertices so already-locked slices stay cached.
 */
export function steerRemainingTear(
    contour: TearContour97,
    steerSlope: number,
    progress: number,
    dir: TearDirection,
): void {
    const p = clamp(progress, 0, 1);
    const pivotIdx = clamp(Math.round((dir > 0 ? p : 1 - p) * TEAR_SEGMENTS), 0, TEAR_SEGMENTS);
    const pivotBend = contour.vertices[pivotIdx].bendOffset;
    contour.revision += 1;
    for (let i = pivotIdx + dir; i >= 0 && i <= TEAR_SEGMENTS; i += dir) {
        const dist = (Math.abs(i - pivotIdx) * 100) / TEAR_SEGMENTS;
        applyVertexBend(contour.vertices[i], pivotBend + steerSlope * dist);
        contour.vertexRevisions[i] = contour.revision;
    }
}

/**
 * Returns the maximum vertex revision within `[uMin, uMax]` (expanded by 1 index on each end
 * to cover `xPercent` jitter `±0.28%` and linear interpolation across adjacent vertices).
 */
export function getMaxVertexRevisionInRange(
    contour: TearContour97,
    uMin: number,
    uMax: number,
): number {
    const lo = clamp(Math.min(uMin, uMax), 0, 1);
    const hi = clamp(Math.max(uMin, uMax), 0, 1);
    const iLo = Math.max(0, Math.floor(lo * TEAR_SEGMENTS) - 1);
    const iHi = Math.min(TEAR_SEGMENTS, Math.ceil(hi * TEAR_SEGMENTS) + 1);
    let maxRev = contour.globalRevision;
    for (let i = iLo; i <= iHi; i++) {
        const r = contour.vertexRevisions[i];
        if (r > maxRev) maxRev = r;
    }
    return maxRev;
}

export interface TearSliceCacheState {
    valid: boolean;
    locked: boolean;
    loU: number;
    hiU: number;
    localVertRevision: number;
    globalRevision: number;
    direction: TearDirection;
    sliceCount: number;
}

/**
 * Pure cache-hit predicate for segmented tear strips (INT-08).
 * Distinguishes global invalidations (new contour, direction, sliceCount, rewind)
 * from local `steerRemainingTear` updates so locked slices outside the modified
 * range do not rebuild on every pointer move.
 */
export function shouldRebuildTearSlice(
    cache: TearSliceCacheState,
    contour: TearContour97,
    poseLoU: number,
    poseHiU: number,
    tipU: number,
    direction: TearDirection,
    sliceCount: number,
    seamOverlap = 0.0025,
): { rebuild: boolean; localRev: number } {
    const atTipLeft = direction < 0 && Math.abs(poseLoU - tipU) < 1e-6;
    const atTipRight = direction > 0 && Math.abs(poseHiU - tipU) < 1e-6;
    const spanLo = atTipLeft ? poseLoU : Math.max(0, poseLoU - seamOverlap);
    const spanHi = atTipRight ? poseHiU : Math.min(1, poseHiU + seamOverlap);
    const localRev = getMaxVertexRevisionInRange(contour, spanLo, spanHi);

    if (
        !cache.valid ||
        cache.globalRevision !== contour.globalRevision ||
        cache.direction !== direction ||
        cache.sliceCount !== sliceCount ||
        cache.localVertRevision !== localRev ||
        Math.abs(cache.loU - poseLoU) >= 1e-6 ||
        Math.abs(cache.hiU - poseHiU) >= 1e-6
    ) {
        return { rebuild: true, localRev };
    }

    return { rebuild: false, localRev };
}

/**
 * Clones a contour so debugging/testing snapshots never mutate active state.
 */
export function cloneTearContour(contour: TearContour97): TearContour97 {
    return {
        curlTightness: contour.curlTightness,
        revision: contour.revision,
        globalRevision: contour.globalRevision,
        vertexRevisions: contour.vertexRevisions.slice(),
        vertices: contour.vertices.map((v) => ({ ...v })),
    };
}

/**
 * Builds the canonical monotonic piecewise-linear cut polyline in normalized `[uFrac, vCut]`
 * coordinates over the torn region (`[0, tipU]` for LTR, `[tipU, 1]` for RTL).
 *
 * Notice how this preserves the distinction between the original uniform-index `tearYAt(tipX)`
 * used for the advancing tear tip and the perturbed vertex coordinates `v.xPercent`, while
 * ensuring Body, TearStrip, Lips, Sides, and BackFin share one exact geometric cut curve.
 */
export function buildCutPolyline(
    contour: TearContour97,
    progress: number,
    direction: TearDirection,
    vClampMin = 0.015,
    vClampMax = 0.985,
): { tipU: number; tipV: number; samples: CutPolylineSample[] } {
    const p = clamp(progress, 0, 1);
    if (p <= 0) {
        const tipU = direction > 0 ? 0 : 1;
        const tipV = clamp(tearYAt(contour, tipU * 100) / 100, vClampMin, vClampMax);
        return { tipU, tipV, samples: [] };
    }

    const tipX = direction > 0 ? p * 100 : 100 - p * 100;
    const tipU = tipX / 100;
    const tipV = clamp(tearYAt(contour, tipX) / 100, vClampMin, vClampMax);
    const eps = 1e-6;

    const samples: CutPolylineSample[] = [];
    if (direction > 0) {
        for (let i = 0; i < contour.vertices.length; i++) {
            const v = contour.vertices[i];
            const u = clamp(v.xPercent / 100, 0, 1);
            if (u < tipU - eps) {
                samples.push({
                    uFrac: u,
                    vCut: clamp(v.yPercent / 100, vClampMin, vClampMax),
                    lipWidth: v.lipWidth,
                });
            }
        }
        // Tip endpoint has lipWidth = 0 (`main.js:591, 601`: tipVert = [tipX, tipY, 0, 0, 0])
        // At full completion (p >= 1), preserve the final vertex lipWidth so the right edge stays sharp.
        const endLip = p >= 1 - eps ? contour.vertices[TEAR_SEGMENTS].lipWidth : 0;
        samples.push({ uFrac: tipU, vCut: tipV, lipWidth: endLip });
    } else {
        const startLip = p >= 1 - eps ? contour.vertices[0].lipWidth : 0;
        samples.push({ uFrac: tipU, vCut: tipV, lipWidth: startLip });
        for (let i = 0; i < contour.vertices.length; i++) {
            const v = contour.vertices[i];
            const u = clamp(v.xPercent / 100, 0, 1);
            if (u > tipU + eps) {
                samples.push({
                    uFrac: u,
                    vCut: clamp(v.yPercent / 100, vClampMin, vClampMax),
                    lipWidth: v.lipWidth,
                });
            }
        }
    }

    return { tipU, tipV, samples };
}

/**
 * Evaluates `(vCut, lipWidth)` along a canonical `CutPolylineSample[]` at `uFrac`.
 */
export function evalCutPolyline(
    samples: readonly CutPolylineSample[],
    uFrac: number,
): { vCut: number; lipWidth: number } {
    if (samples.length === 0) {
        return { vCut: 0, lipWidth: 0 };
    }
    if (uFrac <= samples[0].uFrac) {
        return { vCut: samples[0].vCut, lipWidth: samples[0].lipWidth };
    }
    const last = samples[samples.length - 1];
    if (uFrac >= last.uFrac) {
        return { vCut: last.vCut, lipWidth: last.lipWidth };
    }
    for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        if (uFrac <= b.uFrac) {
            const span = b.uFrac - a.uFrac;
            const t = span > 1e-9 ? (uFrac - a.uFrac) / span : 0;
            return {
                vCut: a.vCut + (b.vCut - a.vCut) * t,
                lipWidth: a.lipWidth + (b.lipWidth - a.lipWidth) * t,
            };
        }
    }
    return { vCut: last.vCut, lipWidth: last.lipWidth };
}
