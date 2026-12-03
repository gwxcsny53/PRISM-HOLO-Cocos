/**
 * Procedural dynamic mesh builder for booster pack tearing (TGE-02..05, CURL-03, CURL-08).
 *
 * - Vertex deduplication (`dedupMap`) reuses shared `(x, y, z, uvU, uvV)` vertices across
 *   adjacent smooth cells while keeping hard creases (BackCenterFin, SideGusset, caps) crisp.
 * - Caches the untorn lower body zone (`v in [0.260, 1.0]`) once per `PackDimensions` and
 *   bridges `[0.245, 0.260]` cleanly to `sawCols` with zero T-junctions.
 * - Separates `buildTearBodyMeshes` (for active curled slices) from `buildTearMeshBundle`
 *   and refines `buildTearStripSlice` (`front`, `lining`, `lip` with optional `0.25%` seam overlap).
 *
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

import {
    DEFAULT_PACK_DIMENSIONS,
    type PackDimensions,
    type RawMeshData,
    buildBackMesh,
    buildFrontMesh,
    buildRowStops,
    buildSideGussetMesh,
    clamp01,
    finalizeMeshBoundsAndNormals,
    getEdgeHalfThickness,
    getPillowSurfaceZ,
    getPouchHorizontalBounds,
    getSawtoothEdgeV,
    getToothV,
    lerpNum,
    pushNonDegenerateTriangle,
} from './PackGeometry';
import {
    type CutPolylineSample,
    type TearContour97,
    type TearDirection,
    buildCutPolyline,
    evalCutPolyline,
} from './TearGeometry';

const UPPER_MAX_V = 0.245;
const LOWER_MIN_V = 0.260;

export interface TearMeshBundle {
    bodyFront: RawMeshData;
    bodyBack: RawMeshData;
    bodySides: RawMeshData;
    stripFront: RawMeshData;
    stripLining: RawMeshData;
    stripBack: RawMeshData;
    stripSides: RawMeshData;
    bodyLipFront: RawMeshData;
    bodyLipBack: RawMeshData;
    stripLipFront: RawMeshData;
}

export interface TearBodyMeshBundle {
    bodyFront: RawMeshData;
    bodyBack: RawMeshData;
    bodySides: RawMeshData;
    bodyLipFront: RawMeshData;
    bodyLipBack: RawMeshData;
}

export interface TearStripSliceOptions {
    seamOverlap?: number;
    endpointLipWidth?: number;
}

export interface TearStripSliceBundle {
    front: RawMeshData;
    lining: RawMeshData;
    lip: RawMeshData;
}

interface PolyPointUV {
    u: number;
    v: number;
}

interface MeshAccumulator {
    positions: number[];
    uvs: number[];
    indices: number[];
    dedupMap: Map<string, number>;
}

interface CachedLowerBody {
    sawCols: number[];
    front: MeshAccumulator;
    back: MeshAccumulator;
}

const lowerBodyCache = new WeakMap<PackDimensions, CachedLowerBody>();

function createAcc(): MeshAccumulator {
    return { positions: [], uvs: [], indices: [], dedupMap: new Map<string, number>() };
}

function emptyMesh(): RawMeshData {
    return {
        positions: [],
        normals: [],
        uvs: [],
        indices: [],
        minPos: [0, 0, 0],
        maxPos: [0, 0, 0],
    };
}

function buildSortedUnique(values: number[], tol = 1e-6): number[] {
    const out = values.slice().sort((a, b) => a - b);
    let write = 0;
    for (let i = 0; i < out.length; i++) {
        if (write === 0 || Math.abs(out[i] - out[write - 1]) > tol) {
            out[write++] = out[i];
        }
    }
    out.length = write;
    return out;
}

function evalPouchSurface(
    uFrac: number,
    v: number,
    isBack: boolean,
    dims: PackDimensions,
    zOffset = 0,
): { x: number; y: number; z: number; uvU: number; uvV: number } {
    const [uLeft, uRight] = getPouchHorizontalBounds(v, dims);
    const uPos = lerpNum(uLeft, uRight, uFrac);
    const x = (uPos - 0.5) * dims.width;
    const y = (0.5 - v) * dims.height;
    const zMag = getPillowSurfaceZ(uFrac, v, dims) + zOffset;
    const z = isBack ? -zMag : zMag;
    const uvU = isBack ? 1 - uPos : uPos;
    return { x, y, z, uvU, uvV: v };
}

function pushDedupSurfaceVertex(
    acc: MeshAccumulator,
    x: number,
    y: number,
    z: number,
    uvU: number,
    uvV: number,
): number {
    const key = `${Math.round(x * 1e5)}_${Math.round(y * 1e5)}_${Math.round(z * 1e5)}_${Math.round(uvU * 1e5)}_${Math.round(uvV * 1e5)}`;
    const existing = acc.dedupMap.get(key);
    if (existing !== undefined) {
        return existing;
    }
    const idx = acc.positions.length / 3;
    acc.positions.push(x, y, z);
    acc.uvs.push(uvU, uvV);
    acc.dedupMap.set(key, idx);
    return idx;
}

function dedupePoly(poly: PolyPointUV[], tol = 1e-7): PolyPointUV[] {
    const out: PolyPointUV[] = [];
    for (let i = 0; i < poly.length; i++) {
        const cur = poly[i];
        const prev = out[out.length - 1];
        if (!prev || Math.abs(cur.u - prev.u) > tol || Math.abs(cur.v - prev.v) > tol) {
            out.push(cur);
        }
    }
    if (out.length > 1) {
        const first = out[0];
        const last = out[out.length - 1];
        if (Math.abs(first.u - last.u) <= tol && Math.abs(first.v - last.v) <= tol) {
            out.pop();
        }
    }
    return out;
}

/**
 * Clips a convex polygon in `(u, v)` space against the linear cut line `vCut(u)` across `[u0, u1]`.
 * `keepBody = true` keeps `v >= vCut(u)` (lower pouch body);
 * `keepBody = false` keeps `v <= vCut(u)` (upper tear strip).
 */
function clipPolyByCutLine(
    poly: readonly PolyPointUV[],
    u0: number,
    u1: number,
    vCut0: number,
    vCut1: number,
    keepBody: boolean,
): PolyPointUV[] {
    if (poly.length < 3) return [];
    const span = Math.max(1e-9, u1 - u0);
    const signedDist = (p: PolyPointUV): number => {
        const t = (p.u - u0) / span;
        const vc = vCut0 + (vCut1 - vCut0) * t;
        return keepBody ? p.v - vc : vc - p.v;
    };

    const eps = 1e-8;
    const out: PolyPointUV[] = [];
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const da = signedDist(a);
        const db = signedDist(b);
        const inA = da >= -eps;
        const inB = db >= -eps;

        if (inA && inB) {
            out.push(b);
        } else if (inA && !inB) {
            const denom = da - db;
            const t = Math.abs(denom) > 1e-12 ? clamp01(da / denom) : 0;
            out.push({ u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });
        } else if (!inA && inB) {
            const denom = da - db;
            const t = Math.abs(denom) > 1e-12 ? clamp01(da / denom) : 0;
            out.push({ u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });
            out.push(b);
        }
    }
    return dedupePoly(out);
}

function emitSurfacePoly(
    acc: MeshAccumulator,
    poly: readonly PolyPointUV[],
    isBack: boolean,
    reverseWinding: boolean,
    dims: PackDimensions,
    zOffset = 0,
): void {
    if (poly.length < 3) return;
    const vertIds = new Array<number>(poly.length);
    for (let i = 0; i < poly.length; i++) {
        const pt = evalPouchSurface(poly[i].u, poly[i].v, isBack, dims, zOffset);
        vertIds[i] = pushDedupSurfaceVertex(acc, pt.x, pt.y, pt.z, pt.uvU, pt.uvV);
    }
    const flip = isBack !== reverseWinding;
    const v0 = vertIds[0];
    for (let k = 1; k < vertIds.length - 1; k++) {
        if (!flip) {
            pushNonDegenerateTriangle(acc.positions, acc.indices, v0, vertIds[k], vertIds[k + 1]);
        } else {
            pushNonDegenerateTriangle(acc.positions, acc.indices, v0, vertIds[k + 1], vertIds[k]);
        }
    }
}

function isColTorn(uMid: number, tipU: number, direction: TearDirection, progress: number): boolean {
    if (progress <= 0) return false;
    if (progress >= 1 - 1e-6) return true;
    return direction > 0 ? uMid < tipU : uMid > tipU;
}

function buildSawCols(dims: PackDimensions): number[] {
    const sawColsCount = dims.toothCount * 2;
    const sawCols: number[] = new Array<number>(sawColsCount + 1);
    for (let c = 0; c <= sawColsCount; c++) {
        sawCols[c] = c / sawColsCount;
    }
    return sawCols;
}

/**
 * Precomputes and caches the untorn lower body surface (`v in [LOWER_MIN_V, 1.0]`)
 * once per `PackDimensions`, avoiding re-evaluating ~75% of pouch surface rows on every tear update.
 */
export function buildStaticLowerBody(dims: PackDimensions = DEFAULT_PACK_DIMENSIONS): CachedLowerBody {
    const cached = lowerBodyCache.get(dims);
    if (cached) return cached;

    const sawCols = buildSawCols(dims);
    const lowerRows = buildRowStops(dims, LOWER_MIN_V, 1);
    const front = createAcc();
    const back = createAcc();

    for (let c = 0; c < sawCols.length - 1; c++) {
        const u0 = sawCols[c];
        const u1 = sawCols[c + 1];
        for (let r = 0; r < lowerRows.length - 1; r++) {
            const vA = lowerRows[r];
            const vB0 = r === lowerRows.length - 2 ? getSawtoothEdgeV(u0, true, dims) : lowerRows[r + 1];
            const vB1 = r === lowerRows.length - 2 ? getSawtoothEdgeV(u1, true, dims) : lowerRows[r + 1];
            const cell = dedupePoly([
                { u: u0, v: vA },
                { u: u0, v: vB0 },
                { u: u1, v: vB1 },
                { u: u1, v: vA },
            ]);
            if (cell.length < 3) continue;
            emitSurfacePoly(front, cell, false, false, dims);
            emitSurfacePoly(back, cell, true, false, dims);
        }
    }

    const entry: CachedLowerBody = { sawCols, front, back };
    lowerBodyCache.set(dims, entry);
    return entry;
}

function appendCachedSurface(dst: MeshAccumulator, src: MeshAccumulator): void {
    const vertexOffset = dst.positions.length / 3;
    const posLen = src.positions.length;
    for (let i = 0; i < posLen; i++) {
        dst.positions.push(src.positions[i]);
    }
    const uvLen = src.uvs.length;
    for (let i = 0; i < uvLen; i++) {
        dst.uvs.push(src.uvs[i]);
    }
    const idxLen = src.indices.length;
    for (let i = 0; i < idxLen; i++) {
        dst.indices.push(src.indices[i] + vertexOffset);
    }
    // Register boundary row vertices in dst.dedupMap so transition triangles share indices cleanly
    for (const [k, vIdx] of src.dedupMap.entries()) {
        dst.dedupMap.set(k, vIdx + vertexOffset);
    }
}

/**
 * Transitions cleanly from refined upper `uCols` at `UPPER_MAX_V` down to `sawCols` at `LOWER_MIN_V`
 * inside each `[uSaw0, uSaw1]` column so there are zero T-junctions across the static/dynamic split.
 */
function appendBodyTransitionRow(
    acc: MeshAccumulator,
    uCols: readonly number[],
    sawCols: readonly number[],
    isBack: boolean,
    dims: PackDimensions,
): void {
    let uIdx = 0;
    for (let s = 0; s < sawCols.length - 1; s++) {
        const uSaw0 = sawCols[s];
        const uSaw1 = sawCols[s + 1];
        while (uIdx < uCols.length && uCols[uIdx] < uSaw0 - 1e-6) {
            uIdx++;
        }
        const topStops: number[] = [uSaw0];
        let k = uIdx;
        while (k < uCols.length && uCols[k] < uSaw1 - 1e-6) {
            if (uCols[k] > uSaw0 + 1e-6) {
                topStops.push(uCols[k]);
            }
            k++;
        }
        topStops.push(uSaw1);
        uIdx = k;

        if (topStops.length === 2) {
            emitSurfacePoly(
                acc,
                [
                    { u: uSaw0, v: UPPER_MAX_V },
                    { u: uSaw0, v: LOWER_MIN_V },
                    { u: uSaw1, v: LOWER_MIN_V },
                    { u: uSaw1, v: UPPER_MAX_V },
                ],
                isBack,
                false,
                dims,
            );
        } else {
            // Left corner triangle: (uSaw0, UPPER) -> (uSaw0, LOWER) -> (uSaw1, LOWER)
            emitSurfacePoly(
                acc,
                [
                    { u: uSaw0, v: UPPER_MAX_V },
                    { u: uSaw0, v: LOWER_MIN_V },
                    { u: uSaw1, v: LOWER_MIN_V },
                ],
                isBack,
                false,
                dims,
            );
            // Fan triangles connecting upper split edges to (uSaw1, LOWER_MIN_V)
            for (let t = 0; t < topStops.length - 1; t++) {
                emitSurfacePoly(
                    acc,
                    [
                        { u: topStops[t], v: UPPER_MAX_V },
                        { u: uSaw1, v: LOWER_MIN_V },
                        { u: topStops[t + 1], v: UPPER_MAX_V },
                    ],
                    isBack,
                    false,
                    dims,
                );
            }
        }
    }
}

/**
 * Builds only the lower pouch body meshes (`bodyFront`, `bodyBack`, `bodySides`,
 * `bodyLipFront`, `bodyLipBack`) for torn or intact states. Used by `PackView` when
 * segmented `TearStripView` drives the curled top strip independently.
 */
export function buildTearBodyMeshes(
    contour: TearContour97,
    progress: number,
    direction: TearDirection,
    dims: PackDimensions = DEFAULT_PACK_DIMENSIONS,
): TearBodyMeshBundle {
    const p = clamp01(progress);
    if (p <= 1e-6) {
        return {
            bodyFront: buildFrontMesh(dims),
            bodyBack: buildBackMesh(dims),
            bodySides: buildSideGussetMesh(dims),
            bodyLipFront: emptyMesh(),
            bodyLipBack: emptyMesh(),
        };
    }

    const toothV = getToothV(dims);
    const { tipU, tipV, samples } = buildCutPolyline(contour, p, direction, toothV + 1e-4, 1 - toothV - 1e-4);

    const cachedLower = buildStaticLowerBody(dims);
    const uRaw: number[] = cachedLower.sawCols.slice();
    for (let i = 0; i < samples.length; i++) {
        uRaw.push(samples[i].uFrac);
    }
    uRaw.push(tipU);
    const uCols = buildSortedUnique(uRaw, 1e-6);
    const upperRows = buildRowStops(dims, 0, UPPER_MAX_V, tipV <= UPPER_MAX_V ? [tipV] : undefined);

    const bodyFrontAcc = createAcc();
    const bodyBackAcc = createAcc();
    const bodyLipFrontAcc = createAcc();
    const bodyLipBackAcc = createAcc();
    const lipZOffset = 0.0022;

    appendCachedSurface(bodyFrontAcc, cachedLower.front);
    appendCachedSurface(bodyBackAcc, cachedLower.back);
    appendBodyTransitionRow(bodyFrontAcc, uCols, cachedLower.sawCols, false, dims);
    appendBodyTransitionRow(bodyBackAcc, uCols, cachedLower.sawCols, true, dims);

    for (let c = 0; c < uCols.length - 1; c++) {
        const u0 = uCols[c];
        const u1 = uCols[c + 1];
        const uMid = 0.5 * (u0 + u1);
        const torn = isColTorn(uMid, tipU, direction, p);
        const cut0 = torn ? evalCutPolyline(samples, u0) : null;
        const cut1 = torn ? evalCutPolyline(samples, u1) : null;
        const vCut0 = cut0 ? cut0.vCut : 0;
        const vCut1 = cut1 ? cut1.vCut : 0;
        const vBodyLip0 = cut0 ? vCut0 + Math.max(0, cut0.lipWidth) / 100 : 0;
        const vBodyLip1 = cut1 ? vCut1 + Math.max(0, cut1.lipWidth) / 100 : 0;
        const hasLip = cut0 !== null && cut1 !== null && (cut0.lipWidth > 1e-4 || cut1.lipWidth > 1e-4);

        for (let r = 0; r < upperRows.length - 1; r++) {
            const vA0 = r === 0 ? getSawtoothEdgeV(u0, false, dims) : upperRows[r];
            const vA1 = r === 0 ? getSawtoothEdgeV(u1, false, dims) : upperRows[r];
            const vB0 = upperRows[r + 1];
            const vB1 = upperRows[r + 1];
            const cell = dedupePoly([
                { u: u0, v: vA0 },
                { u: u0, v: vB0 },
                { u: u1, v: vB1 },
                { u: u1, v: vA1 },
            ]);
            if (cell.length < 3) continue;

            if (!torn) {
                emitSurfacePoly(bodyFrontAcc, cell, false, false, dims);
                emitSurfacePoly(bodyBackAcc, cell, true, false, dims);
            } else {
                const bodyPart = clipPolyByCutLine(cell, u0, u1, vCut0, vCut1, true);
                if (bodyPart.length >= 3) {
                    emitSurfacePoly(bodyFrontAcc, bodyPart, false, false, dims);
                    emitSurfacePoly(bodyBackAcc, bodyPart, true, false, dims);
                    if (hasLip) {
                        const bodyLipPart = clipPolyByCutLine(bodyPart, u0, u1, vBodyLip0, vBodyLip1, false);
                        if (bodyLipPart.length >= 3) {
                            emitSurfacePoly(bodyLipFrontAcc, bodyLipPart, false, false, dims, lipZOffset);
                            emitSurfacePoly(bodyLipBackAcc, bodyLipPart, true, false, dims, lipZOffset);
                        }
                    }
                }
            }
        }
    }

    appendClippedBackCenterFin(dims, samples, tipU, direction, p, bodyBackAcc, undefined);

    const bodySidesAcc = createAcc();
    appendClippedSidesAndCaps(dims, samples, uCols, tipU, direction, p, bodySidesAcc, undefined);

    return {
        bodyFront: finalizeMeshBoundsAndNormals(bodyFrontAcc.positions, bodyFrontAcc.uvs, bodyFrontAcc.indices, 1),
        bodyBack: finalizeMeshBoundsAndNormals(bodyBackAcc.positions, bodyBackAcc.uvs, bodyBackAcc.indices, -1),
        bodySides: finalizeMeshBoundsAndNormals(bodySidesAcc.positions, bodySidesAcc.uvs, bodySidesAcc.indices),
        bodyLipFront: finalizeMeshBoundsAndNormals(bodyLipFrontAcc.positions, bodyLipFrontAcc.uvs, bodyLipFrontAcc.indices, 1),
        bodyLipBack: finalizeMeshBoundsAndNormals(bodyLipBackAcc.positions, bodyLipBackAcc.uvs, bodyLipBackAcc.indices, -1),
    };
}

/**
 * Generates full complementary Body + monolithic TearStrip meshes (kept for S2.2.1 parity
 * and tests).
 */
export function buildTearMeshBundle(
    contour: TearContour97,
    progress: number,
    direction: TearDirection,
    dims: PackDimensions = DEFAULT_PACK_DIMENSIONS,
): TearMeshBundle {
    const p = clamp01(progress);
    if (p <= 1e-6) {
        return {
            bodyFront: buildFrontMesh(dims),
            bodyBack: buildBackMesh(dims),
            bodySides: buildSideGussetMesh(dims),
            stripFront: emptyMesh(),
            stripLining: emptyMesh(),
            stripBack: emptyMesh(),
            stripSides: emptyMesh(),
            bodyLipFront: emptyMesh(),
            bodyLipBack: emptyMesh(),
            stripLipFront: emptyMesh(),
        };
    }

    const toothV = getToothV(dims);
    const { tipU, tipV, samples } = buildCutPolyline(contour, p, direction, toothV + 1e-4, 1 - toothV - 1e-4);

    const cachedLower = buildStaticLowerBody(dims);
    const uRaw: number[] = cachedLower.sawCols.slice();
    for (let i = 0; i < samples.length; i++) {
        uRaw.push(samples[i].uFrac);
    }
    uRaw.push(tipU);
    const uCols = buildSortedUnique(uRaw, 1e-6);
    const upperRows = buildRowStops(dims, 0, UPPER_MAX_V, tipV <= UPPER_MAX_V ? [tipV] : undefined);

    const bodyFrontAcc = createAcc();
    const bodyBackAcc = createAcc();
    const stripFrontAcc = createAcc();
    const stripLiningAcc = createAcc();
    const stripBackAcc = createAcc();
    const bodyLipFrontAcc = createAcc();
    const bodyLipBackAcc = createAcc();
    const stripLipFrontAcc = createAcc();
    const lipZOffset = 0.0022;

    appendCachedSurface(bodyFrontAcc, cachedLower.front);
    appendCachedSurface(bodyBackAcc, cachedLower.back);
    appendBodyTransitionRow(bodyFrontAcc, uCols, cachedLower.sawCols, false, dims);
    appendBodyTransitionRow(bodyBackAcc, uCols, cachedLower.sawCols, true, dims);

    for (let c = 0; c < uCols.length - 1; c++) {
        const u0 = uCols[c];
        const u1 = uCols[c + 1];
        const uMid = 0.5 * (u0 + u1);
        const torn = isColTorn(uMid, tipU, direction, p);
        const cut0 = torn ? evalCutPolyline(samples, u0) : null;
        const cut1 = torn ? evalCutPolyline(samples, u1) : null;
        const vCut0 = cut0 ? cut0.vCut : 0;
        const vCut1 = cut1 ? cut1.vCut : 0;
        const vBodyLip0 = cut0 ? vCut0 + Math.max(0, cut0.lipWidth) / 100 : 0;
        const vBodyLip1 = cut1 ? vCut1 + Math.max(0, cut1.lipWidth) / 100 : 0;
        const vStripLip0 = cut0 ? vCut0 - Math.max(0, cut0.lipWidth) / 100 : 0;
        const vStripLip1 = cut1 ? vCut1 - Math.max(0, cut1.lipWidth) / 100 : 0;
        const hasLip = cut0 !== null && cut1 !== null && (cut0.lipWidth > 1e-4 || cut1.lipWidth > 1e-4);

        for (let r = 0; r < upperRows.length - 1; r++) {
            const vA0 = r === 0 ? getSawtoothEdgeV(u0, false, dims) : upperRows[r];
            const vA1 = r === 0 ? getSawtoothEdgeV(u1, false, dims) : upperRows[r];
            const vB0 = upperRows[r + 1];
            const vB1 = upperRows[r + 1];
            const cell = dedupePoly([
                { u: u0, v: vA0 },
                { u: u0, v: vB0 },
                { u: u1, v: vB1 },
                { u: u1, v: vA1 },
            ]);
            if (cell.length < 3) continue;

            if (!torn) {
                emitSurfacePoly(bodyFrontAcc, cell, false, false, dims);
                emitSurfacePoly(bodyBackAcc, cell, true, false, dims);
            } else {
                const bodyPart = clipPolyByCutLine(cell, u0, u1, vCut0, vCut1, true);
                const stripPart = clipPolyByCutLine(cell, u0, u1, vCut0, vCut1, false);

                if (bodyPart.length >= 3) {
                    emitSurfacePoly(bodyFrontAcc, bodyPart, false, false, dims);
                    emitSurfacePoly(bodyBackAcc, bodyPart, true, false, dims);
                    if (hasLip) {
                        const bodyLipPart = clipPolyByCutLine(bodyPart, u0, u1, vBodyLip0, vBodyLip1, false);
                        if (bodyLipPart.length >= 3) {
                            emitSurfacePoly(bodyLipFrontAcc, bodyLipPart, false, false, dims, lipZOffset);
                            emitSurfacePoly(bodyLipBackAcc, bodyLipPart, true, false, dims, lipZOffset);
                        }
                    }
                }
                if (stripPart.length >= 3) {
                    emitSurfacePoly(stripFrontAcc, stripPart, false, false, dims);
                    emitSurfacePoly(stripLiningAcc, stripPart, false, true, dims, -0.004);
                    emitSurfacePoly(stripBackAcc, stripPart, true, false, dims);
                    if (hasLip) {
                        const stripLipPart = clipPolyByCutLine(stripPart, u0, u1, vStripLip0, vStripLip1, true);
                        if (stripLipPart.length >= 3) {
                            emitSurfacePoly(stripLipFrontAcc, stripLipPart, false, false, dims, lipZOffset);
                        }
                    }
                }
            }
        }
    }

    appendClippedBackCenterFin(dims, samples, tipU, direction, p, bodyBackAcc, stripBackAcc);

    const bodySidesAcc = createAcc();
    const stripSidesAcc = createAcc();
    appendClippedSidesAndCaps(dims, samples, uCols, tipU, direction, p, bodySidesAcc, stripSidesAcc);

    return {
        bodyFront: finalizeMeshBoundsAndNormals(bodyFrontAcc.positions, bodyFrontAcc.uvs, bodyFrontAcc.indices, 1),
        bodyBack: finalizeMeshBoundsAndNormals(bodyBackAcc.positions, bodyBackAcc.uvs, bodyBackAcc.indices, -1),
        bodySides: finalizeMeshBoundsAndNormals(bodySidesAcc.positions, bodySidesAcc.uvs, bodySidesAcc.indices),
        stripFront: finalizeMeshBoundsAndNormals(stripFrontAcc.positions, stripFrontAcc.uvs, stripFrontAcc.indices, 1),
        stripLining: finalizeMeshBoundsAndNormals(stripLiningAcc.positions, stripLiningAcc.uvs, stripLiningAcc.indices, -1),
        stripBack: finalizeMeshBoundsAndNormals(stripBackAcc.positions, stripBackAcc.uvs, stripBackAcc.indices, -1),
        stripSides: finalizeMeshBoundsAndNormals(stripSidesAcc.positions, stripSidesAcc.uvs, stripSidesAcc.indices),
        bodyLipFront: finalizeMeshBoundsAndNormals(bodyLipFrontAcc.positions, bodyLipFrontAcc.uvs, bodyLipFrontAcc.indices, 1),
        bodyLipBack: finalizeMeshBoundsAndNormals(bodyLipBackAcc.positions, bodyLipBackAcc.uvs, bodyLipBackAcc.indices, -1),
        stripLipFront: finalizeMeshBoundsAndNormals(stripLipFrontAcc.positions, stripLipFrontAcc.uvs, stripLipFrontAcc.indices, 1),
    };
}

/**
 * Builds one horizontal tear-strip slice `[uLo, uHi]` (`0..1`) containing ONLY the two-sided
 * curl faces (`front`, silver `lining`, and `lip`) matching `main.js:462-463, 623-633`.
 *
 * When `options.seamOverlap > 0` (e.g. `0.0025` for 0.25%), non-tip slice boundaries overlap
 * neighboring slices cleanly to prevent sub-pixel seam cracks under continuous hinge curling.
 */
export function buildTearStripSlice(
    contour: TearContour97,
    progress: number,
    direction: TearDirection,
    uLo: number,
    uHi: number,
    dims: PackDimensions = DEFAULT_PACK_DIMENSIONS,
    options?: TearStripSliceOptions,
): TearStripSliceBundle {
    const p = clamp01(progress);
    const seamOverlap = options?.seamOverlap ?? 0;
    const endpointLipWidth = options?.endpointLipWidth ?? 0.8;

    if (p <= 1e-6 || uHi <= uLo + 1e-6) {
        return { front: emptyMesh(), lining: emptyMesh(), lip: emptyMesh() };
    }

    const toothV = getToothV(dims);
    const { tipU, samples } = buildCutPolyline(contour, p, direction, toothV + 1e-4, 1 - toothV - 1e-4);
    const tornMin = direction > 0 ? 0 : tipU;
    const tornMax = direction > 0 ? tipU : 1;
    const lo = Math.max(clamp01(uLo), tornMin);
    const hi = Math.min(clamp01(uHi), tornMax);
    if (hi <= lo + 1e-6) {
        return { front: emptyMesh(), lining: emptyMesh(), lip: emptyMesh() };
    }

    // Apply `main.js:623-624` seamOverlap: skip overlap at active tear tip edge!
    const atTipLeft = direction < 0 && Math.abs(lo - tipU) < 1e-6;
    const atTipRight = direction > 0 && Math.abs(hi - tipU) < 1e-6;
    const spanLo = atTipLeft ? lo : Math.max(0, lo - seamOverlap);
    const spanHi = atTipRight ? hi : Math.min(1, hi + seamOverlap);

    const sawCols = dims.toothCount * 2;
    const uRaw: number[] = [spanLo, spanHi];
    for (let c = 0; c <= sawCols; c++) {
        const u = c / sawCols;
        if (u > spanLo && u < spanHi) uRaw.push(u);
    }
    for (let i = 0; i < samples.length; i++) {
        const u = samples[i].uFrac;
        if (u > spanLo && u < spanHi) uRaw.push(u);
    }
    const uCols = buildSortedUnique(uRaw, 1e-6);

    const sliceSamples: CutPolylineSample[] = uCols.map((u) => {
        const ev = evalCutPolyline(samples, u);
        const isSpanEnd = Math.abs(u - spanLo) < 1e-5 || Math.abs(u - spanHi) < 1e-5;
        const isActualTip = p < 1 - 1e-6 && Math.abs(u - tipU) < 1e-5;
        return {
            uFrac: u,
            vCut: ev.vCut,
            lipWidth: isActualTip ? 0 : isSpanEnd ? endpointLipWidth : ev.lipWidth,
        };
    });

    const maxVCut = sliceSamples.reduce((m, s) => (s.vCut > m ? s.vCut : m), toothV);
    const rows = buildRowStops(dims, 0, Math.min(1, maxVCut + 0.01));
    const frontAcc = createAcc();
    const liningAcc = createAcc();
    const lipAcc = createAcc();
    const lipZOffset = 0.0022;
    const liningZOffset = -0.004;

    for (let c = 0; c < uCols.length - 1; c++) {
        const u0 = uCols[c];
        const u1 = uCols[c + 1];
        const vCut0 = sliceSamples[c].vCut;
        const vCut1 = sliceSamples[c + 1].vCut;
        const vLip0 = vCut0 - Math.max(0, sliceSamples[c].lipWidth) / 100;
        const vLip1 = vCut1 - Math.max(0, sliceSamples[c + 1].lipWidth) / 100;
        const hasLip = sliceSamples[c].lipWidth > 1e-4 || sliceSamples[c + 1].lipWidth > 1e-4;

        for (let r = 0; r < rows.length - 1; r++) {
            const vA0 = r === 0 ? getSawtoothEdgeV(u0, false, dims) : rows[r];
            const vA1 = r === 0 ? getSawtoothEdgeV(u1, false, dims) : rows[r];
            const vB0 = rows[r + 1];
            const vB1 = rows[r + 1];
            const cell = dedupePoly([
                { u: u0, v: vA0 },
                { u: u0, v: vB0 },
                { u: u1, v: vB1 },
                { u: u1, v: vA1 },
            ]);
            const stripPart = clipPolyByCutLine(cell, u0, u1, vCut0, vCut1, false);
            if (stripPart.length >= 3) {
                emitSurfacePoly(frontAcc, stripPart, false, false, dims);
                emitSurfacePoly(liningAcc, stripPart, false, true, dims, liningZOffset);
                if (hasLip) {
                    const lipPart = clipPolyByCutLine(stripPart, u0, u1, vLip0, vLip1, true);
                    if (lipPart.length >= 3) {
                        emitSurfacePoly(lipAcc, lipPart, false, false, dims, lipZOffset);
                    }
                }
            }
        }
    }

    return {
        front: finalizeMeshBoundsAndNormals(frontAcc.positions, frontAcc.uvs, frontAcc.indices, 1),
        lining: finalizeMeshBoundsAndNormals(liningAcc.positions, liningAcc.uvs, liningAcc.indices, -1),
        lip: finalizeMeshBoundsAndNormals(lipAcc.positions, lipAcc.uvs, lipAcc.indices, 1),
    };
}

function appendClippedBackCenterFin(
    dims: PackDimensions,
    samples: readonly CutPolylineSample[],
    tipU: number,
    direction: TearDirection,
    progress: number,
    bodyBackAcc: MeshAccumulator,
    stripBackAcc?: MeshAccumulator,
): void {
    const finHalfW = dims.width * 0.055;
    const finClearance = dims.depth * 0.08;
    const finStartV = 0.02;
    const finEndV = 0.98;
    const finRows = buildRowStops(dims, finStartV, finEndV);
    if (finRows.length < 2) return;

    const baseStations = [
        { x: +finHalfW, uvU: 0.445, crestFrac: 0, uPos: 0.555 },
        { x: +finHalfW * 0.72, uvU: 0.460, crestFrac: 1, uPos: 0.5396 },
        { x: -finHalfW * 0.72, uvU: 0.540, crestFrac: 1, uPos: 0.4604 },
        { x: -finHalfW, uvU: 0.555, crestFrac: 0, uPos: 0.445 },
    ];

    const [uLBody, uRBody] = getPouchHorizontalBounds(0.114, dims);
    const uPosToFrac = (uPos: number): number => clamp01((uPos - uLBody) / Math.max(1e-6, uRBody - uLBody));
    const tipUPos = lerpNum(uLBody, uRBody, tipU);

    interface FinStation {
        x: number;
        uvU: number;
        crestFrac: number;
        uPos: number;
    }
    const stations: FinStation[] = [];
    for (let i = 0; i < baseStations.length; i++) {
        const a = baseStations[i];
        stations.push(a);
        if (i < baseStations.length - 1) {
            const b = baseStations[i + 1];
            if (tipUPos < a.uPos - 1e-6 && tipUPos > b.uPos + 1e-6) {
                const t = (a.uPos - tipUPos) / (a.uPos - b.uPos);
                stations.push({
                    x: lerpNum(a.x, b.x, t),
                    uvU: lerpNum(a.uvU, b.uvU, t),
                    crestFrac: lerpNum(a.crestFrac, b.crestFrac, t),
                    uPos: tipUPos,
                });
            }
        }
    }

    const evalFinPoint = (st: FinStation, v: number): { x: number; y: number; z: number; uvU: number; uvV: number } => {
        const y = (0.5 - v) * dims.height;
        const surfZ = -getPillowSurfaceZ(0.5, v, dims);
        const crestZ = surfZ - finClearance;
        const z = st.crestFrac > 0 ? lerpNum(surfZ - 0.001, crestZ, st.crestFrac) : surfZ - 0.001;
        return { x: st.x, y, z, uvU: st.uvU, uvV: v };
    };

    const emitFinPoly = (acc: MeshAccumulator, pts: Array<{ st: FinStation; v: number }>): void => {
        if (pts.length < 3) return;
        const base = acc.positions.length / 3;
        for (let i = 0; i < pts.length; i++) {
            const p3 = evalFinPoint(pts[i].st, pts[i].v);
            acc.positions.push(p3.x, p3.y, p3.z);
            acc.uvs.push(p3.uvU, p3.uvV);
        }
        for (let k = 1; k < pts.length - 1; k++) {
            pushNonDegenerateTriangle(acc.positions, acc.indices, base, base + k, base + k + 1);
        }
    };

    for (let s = 0; s < stations.length - 1; s++) {
        const st0 = stations[s];
        const st1 = stations[s + 1];
        const uFrac0 = uPosToFrac(st0.uPos);
        const uFrac1 = uPosToFrac(st1.uPos);
        const torn = isColTorn(0.5 * (uFrac0 + uFrac1), tipU, direction, progress);
        const vCut0 = torn ? clamp01(evalCutPolyline(samples, uFrac0).vCut) : 0;
        const vCut1 = torn ? clamp01(evalCutPolyline(samples, uFrac1).vCut) : 0;

        for (let r = 0; r < finRows.length - 1; r++) {
            const vA = finRows[r];
            const vB = finRows[r + 1];
            const cell: PolyPointUV[] = [
                { u: 0, v: vA },
                { u: 0, v: vB },
                { u: 1, v: vB },
                { u: 1, v: vA },
            ];
            const toFin = (poly: readonly PolyPointUV[]) =>
                poly.map((pt) => ({
                    st: {
                        x: lerpNum(st0.x, st1.x, pt.u),
                        uvU: lerpNum(st0.uvU, st1.uvU, pt.u),
                        crestFrac: lerpNum(st0.crestFrac, st1.crestFrac, pt.u),
                        uPos: lerpNum(st0.uPos, st1.uPos, pt.u),
                    },
                    v: pt.v,
                }));

            if (!torn) {
                emitFinPoly(bodyBackAcc, toFin(cell));
            } else {
                const bodyPoly = clipPolyByCutLine(cell, 0, 1, vCut0, vCut1, true);
                if (bodyPoly.length >= 3) emitFinPoly(bodyBackAcc, toFin(bodyPoly));
                if (stripBackAcc) {
                    const stripPoly = clipPolyByCutLine(cell, 0, 1, vCut0, vCut1, false);
                    if (stripPoly.length >= 3) emitFinPoly(stripBackAcc, toFin(stripPoly));
                }
            }
        }
    }

    const emitCap = (acc: MeshAccumulator, stA: FinStation, stB: FinStation, stC: FinStation, v: number, outwardUp: boolean): void => {
        const base = acc.positions.length / 3;
        for (const st of [stA, stB, stC]) {
            const p3 = evalFinPoint(st, v);
            acc.positions.push(p3.x, p3.y, p3.z);
            acc.uvs.push(p3.uvU, p3.uvV);
        }
        if (outwardUp) {
            pushNonDegenerateTriangle(acc.positions, acc.indices, base, base + 1, base + 2);
        } else {
            pushNonDegenerateTriangle(acc.positions, acc.indices, base, base + 2, base + 1);
        }
    };

    emitCap(bodyBackAcc, baseStations[0], baseStations[1], baseStations[2], finEndV, false);
    emitCap(bodyBackAcc, baseStations[0], baseStations[2], baseStations[3], finEndV, false);

    const centerTorn = isColTorn(0.5, tipU, direction, progress);
    const topAcc = centerTorn ? stripBackAcc : bodyBackAcc;
    if (topAcc) {
        emitCap(topAcc, baseStations[0], baseStations[1], baseStations[2], finStartV, true);
        emitCap(topAcc, baseStations[0], baseStations[2], baseStations[3], finStartV, true);
    }
}

function appendClippedSidesAndCaps(
    dims: PackDimensions,
    samples: readonly CutPolylineSample[],
    uCols: readonly number[],
    tipU: number,
    direction: TearDirection,
    progress: number,
    bodySidesAcc: MeshAccumulator,
    stripSidesAcc?: MeshAccumulator,
): void {
    const toothV = getToothV(dims);
    const eps = 1e-5;
    const anglesDeg = [90, 80, 60, 40, 20, 0, -20, -40, -60, -80, -90];
    const bulgeMaxOut = dims.width * 0.015;
    const gussetBodyEnd = 0.916;

    const emitSideWall = (
        acc: MeshAccumulator,
        sideSign: -1 | 1,
        vStart: number,
        vEnd: number,
        gussetStart: number,
        allowBulge: boolean,
    ): void => {
        if (vEnd <= vStart + 1e-5) return;
        const sideRows = buildRowStops(dims, vStart, vEnd);
        if (sideRows.length < 2) return;
        const cols = anglesDeg.length;
        const baseVertex = acc.positions.length / 3;

        for (let r = 0; r < sideRows.length; r++) {
            const v = sideRows[r];
            const y = (0.5 - v) * dims.height;
            const [uLeft, uRight] = getPouchHorizontalBounds(v, dims);
            const edgeU = sideSign < 0 ? uLeft : uRight;
            const edgeX = (edgeU - 0.5) * dims.width;
            const edgeHalfZ = getEdgeHalfThickness(v, dims);

            let longBulge = 0;
            if (allowBulge && v > gussetStart && v < gussetBodyEnd) {
                const t = (v - gussetStart) / (gussetBodyEnd - gussetStart);
                longBulge = Math.pow(Math.sin(Math.PI * t), 0.8);
            }

            for (let aIdx = 0; aIdx < cols; aIdx++) {
                const rad = (anglesDeg[aIdx] * Math.PI) / 180;
                const bulgeOut = bulgeMaxOut * Math.cos(rad) * longBulge;
                const x = edgeX + sideSign * bulgeOut;
                const z = edgeHalfZ * Math.sin(rad);
                acc.positions.push(x, y, z);
                acc.uvs.push(aIdx / (cols - 1), v);
            }
        }

        for (let r = 0; r < sideRows.length - 1; r++) {
            for (let aIdx = 0; aIdx < cols - 1; aIdx++) {
                const tl = baseVertex + r * cols + aIdx;
                const tr = tl + 1;
                const bl = tl + cols;
                const br = bl + 1;
                if (sideSign > 0) {
                    pushNonDegenerateTriangle(acc.positions, acc.indices, tl, bl, br);
                    pushNonDegenerateTriangle(acc.positions, acc.indices, tl, br, tr);
                } else {
                    pushNonDegenerateTriangle(acc.positions, acc.indices, tl, br, bl);
                    pushNonDegenerateTriangle(acc.positions, acc.indices, tl, tr, br);
                }
            }
        }
    };

    const leftTorn = progress > 0 && (direction > 0 || progress >= 1 - eps);
    if (leftTorn) {
        const vCutL = Math.max(toothV, evalCutPolyline(samples, 0).vCut);
        if (stripSidesAcc) {
            emitSideWall(stripSidesAcc, -1, toothV, vCutL, 1.0, false);
        }
        emitSideWall(bodySidesAcc, -1, vCutL, 1 - toothV, Math.max(0.116, vCutL + 0.014), true);
    } else {
        emitSideWall(bodySidesAcc, -1, toothV, 1 - toothV, 0.116, true);
    }

    const rightTorn = progress > 0 && (direction < 0 || progress >= 1 - eps);
    if (rightTorn) {
        const vCutR = Math.max(toothV, evalCutPolyline(samples, 1).vCut);
        if (stripSidesAcc) {
            emitSideWall(stripSidesAcc, 1, toothV, vCutR, 1.0, false);
        }
        emitSideWall(bodySidesAcc, 1, vCutR, 1 - toothV, Math.max(0.116, vCutR + 0.014), true);
    } else {
        emitSideWall(bodySidesAcc, 1, toothV, 1 - toothV, 0.116, true);
    }

    appendSawtoothCapSegment(dims, false, uCols, tipU, direction, true, bodySidesAcc, stripSidesAcc, progress);

    const sawCols = buildSawCols(dims);
    appendSawtoothCapSegment(dims, true, sawCols, tipU, direction, false, bodySidesAcc);
}

function appendSawtoothCapSegment(
    dims: PackDimensions,
    isBottom: boolean,
    uCols: readonly number[],
    tipU: number,
    direction: TearDirection,
    splitByTear: boolean,
    bodyAcc: MeshAccumulator,
    stripAcc?: MeshAccumulator,
    progress = 1,
): void {
    for (let c = 0; c < uCols.length - 1; c++) {
        const u0 = uCols[c];
        const u1 = uCols[c + 1];
        const torn = splitByTear && isColTorn(0.5 * (u0 + u1), tipU, direction, progress);
        if (torn && !stripAcc) continue;
        const acc = torn && stripAcc ? stripAcc : bodyAcc;
        const base = acc.positions.length / 3;

        for (const uFrac of [u0, u1]) {
            const vSample = getSawtoothEdgeV(uFrac, isBottom, dims);
            const [uLeft, uRight] = getPouchHorizontalBounds(vSample, dims);
            const uPos = lerpNum(uLeft, uRight, uFrac);
            const x = (uPos - 0.5) * dims.width;
            const y = (0.5 - vSample) * dims.height;
            const zMag = getPillowSurfaceZ(uFrac, vSample, dims);
            acc.positions.push(x, y, +zMag);
            acc.uvs.push(0, vSample);
            acc.positions.push(x, y, -zMag);
            acc.uvs.push(1, vSample);
        }

        if (!isBottom) {
            pushNonDegenerateTriangle(acc.positions, acc.indices, base, base + 2, base + 3);
            pushNonDegenerateTriangle(acc.positions, acc.indices, base, base + 3, base + 1);
        } else {
            pushNonDegenerateTriangle(acc.positions, acc.indices, base, base + 3, base + 2);
            pushNonDegenerateTriangle(acc.positions, acc.indices, base, base + 1, base + 3);
        }
    }
}
