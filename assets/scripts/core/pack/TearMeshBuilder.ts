/**
 * Procedural dynamic mesh builder for booster pack tearing (TGE-02, TGE-03, TGE-04, TGE-05).
 *
 * Generates complementary Body, TearStrip, BackCenterFin, SideGusset, and FoilLip
 * meshes sharing one exact monotonic cut polyline so there are zero T-junctions,
 * zero gaps, zero overlapping faces, and exact original UVs (`uFront + uBack = 1`).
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

export interface TearStripSliceBundle {
    front: RawMeshData;
    lining: RawMeshData;
    back: RawMeshData;
    sides: RawMeshData;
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
}

function createAcc(): MeshAccumulator {
    return { positions: [], uvs: [], indices: [] };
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

function pushUniqueSorted(arr: number[], value: number, tol = 1e-6): void {
    arr.push(value);
    arr.sort((a, b) => a - b);
    let write = 0;
    for (let i = 0; i < arr.length; i++) {
        if (write === 0 || Math.abs(arr[i] - arr[write - 1]) > tol) {
            arr[write++] = arr[i];
        }
    }
    arr.length = write;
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
    const base = acc.positions.length / 3;
    for (let i = 0; i < poly.length; i++) {
        const pt = evalPouchSurface(poly[i].u, poly[i].v, isBack, dims, zOffset);
        acc.positions.push(pt.x, pt.y, pt.z);
        acc.uvs.push(pt.uvU, pt.uvV);
    }
    const flip = isBack !== reverseWinding;
    for (let k = 1; k < poly.length - 1; k++) {
        if (!flip) {
            pushNonDegenerateTriangle(acc.positions, acc.indices, base, base + k, base + k + 1);
        } else {
            pushNonDegenerateTriangle(acc.positions, acc.indices, base, base + k + 1, base + k);
        }
    }
}

function isColTorn(uMid: number, tipU: number, direction: TearDirection, progress: number): boolean {
    if (progress <= 0) return false;
    if (progress >= 1 - 1e-6) return true;
    return direction > 0 ? uMid < tipU : uMid > tipU;
}

/**
 * Generates complementary Front, Back (+ BackCenterFin), Sides (+ Sawtooth Caps),
 * TearStrip (Front + Lining + Back + Sides), and FoilLip meshes for a tear contour.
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

    // 1. Unified column stops: 57 sawtooth stops + cut polyline U stops + tipU
    const sawCols = dims.toothCount * 2;
    const uRaw: number[] = [];
    for (let c = 0; c <= sawCols; c++) {
        uRaw.push(c / sawCols);
    }
    for (let i = 0; i < samples.length; i++) {
        uRaw.push(samples[i].uFrac);
    }
    uRaw.push(tipU);
    const uCols = buildSortedUnique(uRaw, 1e-6);

    // Unified row stops including tipV so untorn edge adjacent to tipU has zero T-junction
    const rows = buildRowStops(dims, 0, 1, [tipV]);

    const bodyFrontAcc = createAcc();
    const bodyBackAcc = createAcc();
    const stripFrontAcc = createAcc();
    const stripLiningAcc = createAcc();
    const stripBackAcc = createAcc();
    const bodyLipFrontAcc = createAcc();
    const bodyLipBackAcc = createAcc();
    const stripLipFrontAcc = createAcc();
    const lipZOffset = 0.0022;

    // 2. Build & clip Front/Back/Strip/Lip surface grids column-by-column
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

        for (let r = 0; r < rows.length - 1; r++) {
            const vA0 = r === 0 ? getSawtoothEdgeV(u0, false, dims) : rows[r];
            const vA1 = r === 0 ? getSawtoothEdgeV(u1, false, dims) : rows[r];
            const vB0 = r === rows.length - 2 ? getSawtoothEdgeV(u0, true, dims) : rows[r + 1];
            const vB1 = r === rows.length - 2 ? getSawtoothEdgeV(u1, true, dims) : rows[r + 1];

            // Polygon ordered CCW in (u, -v) i.e. (x, y)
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
                    // Foil lining sits on the interior (-Z side) of the front strip sheet (`styles.css:978-989`)
                    emitSurfacePoly(stripLiningAcc, stripPart, false, true, dims, -0.0025);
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

    // 3. Clip Back Center Fin (`uPos in [0.445, 0.555]`) against the exact same cut line
    appendClippedBackCenterFin(dims, samples, tipU, direction, p, bodyBackAcc, stripBackAcc);

    // 4. Build Side Gussets & Top/Bottom Sawtooth Seal Caps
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
 * S2.2.2 hook: builds a single horizontal strip slice `[uLo, uHi]` (`0..1`) of the
 * torn strip so S2.2.2 can drive 8 or 12 independently hinged curl slices without
 * duplicating clipping logic. Uses `endpointLipWidth = 0.8` at slice boundaries (`main.js:626-628`).
 */
export function buildTearStripSlice(
    contour: TearContour97,
    progress: number,
    direction: TearDirection,
    uLo: number,
    uHi: number,
    dims: PackDimensions = DEFAULT_PACK_DIMENSIONS,
    endpointLipWidth = 0.8,
): TearStripSliceBundle {
    const p = clamp01(progress);
    if (p <= 1e-6 || uHi <= uLo + 1e-6) {
        return {
            front: emptyMesh(),
            lining: emptyMesh(),
            back: emptyMesh(),
            sides: emptyMesh(),
            lip: emptyMesh(),
        };
    }

    const toothV = getToothV(dims);
    const { tipU, samples } = buildCutPolyline(contour, p, direction, toothV + 1e-4, 1 - toothV - 1e-4);
    const tornMin = direction > 0 ? 0 : tipU;
    const tornMax = direction > 0 ? tipU : 1;
    const spanLo = Math.max(clamp01(uLo), tornMin);
    const spanHi = Math.min(clamp01(uHi), tornMax);
    if (spanHi <= spanLo + 1e-6) {
        return {
            front: emptyMesh(),
            lining: emptyMesh(),
            back: emptyMesh(),
            sides: emptyMesh(),
            lip: emptyMesh(),
        };
    }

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
        const isEnd = Math.abs(u - spanLo) < 1e-5 || Math.abs(u - spanHi) < 1e-5;
        const isActualTip = (direction > 0 && Math.abs(u - tipU) < 1e-5 && p < 1 - 1e-6)
            || (direction < 0 && Math.abs(u - tipU) < 1e-5 && p < 1 - 1e-6);
        return {
            uFrac: u,
            vCut: ev.vCut,
            lipWidth: isActualTip ? 0 : isEnd ? endpointLipWidth : ev.lipWidth,
        };
    });

    const rows = buildRowStops(dims, 0, Math.min(1, Math.max(...sliceSamples.map((s) => s.vCut)) + 0.01));
    const frontAcc = createAcc();
    const liningAcc = createAcc();
    const backAcc = createAcc();
    const sidesAcc = createAcc();
    const lipAcc = createAcc();

    const lipZOffset = 0.0022;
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
                emitSurfacePoly(liningAcc, stripPart, false, true, dims, -0.0025);
                emitSurfacePoly(backAcc, stripPart, true, false, dims);
                if (hasLip) {
                    const lipPart = clipPolyByCutLine(stripPart, u0, u1, vLip0, vLip1, true);
                    if (lipPart.length >= 3) {
                        emitSurfacePoly(lipAcc, lipPart, false, false, dims, lipZOffset);
                    }
                }
            }
        }
    }

    appendSawtoothCapSegment(dims, false, uCols, 0, 1, false, sidesAcc);

    return {
        front: finalizeMeshBoundsAndNormals(frontAcc.positions, frontAcc.uvs, frontAcc.indices, 1),
        lining: finalizeMeshBoundsAndNormals(liningAcc.positions, liningAcc.uvs, liningAcc.indices, -1),
        back: finalizeMeshBoundsAndNormals(backAcc.positions, backAcc.uvs, backAcc.indices, -1),
        sides: finalizeMeshBoundsAndNormals(sidesAcc.positions, sidesAcc.uvs, sidesAcc.indices),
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
    stripBackAcc: MeshAccumulator,
): void {
    const finHalfW = dims.width * 0.055;
    const finClearance = dims.depth * 0.08;
    const finStartV = 0.02;
    const finEndV = 0.98;
    const finRows = buildRowStops(dims, finStartV, finEndV);
    if (finRows.length < 2) return;

    // Physical x positions and UV.u (in back viewer space: +X is u=0.445, -X is u=0.555)
    // Corresponding front uPos (`0.5 + x / width`) spans [0.555, 0.5292, 0.4708, 0.445].
    const baseStations = [
        { x: +finHalfW, uvU: 0.445, crestFrac: 0, uPos: 0.555 },
        { x: +finHalfW * 0.72, uvU: 0.460, crestFrac: 1, uPos: 0.5396 },
        { x: -finHalfW * 0.72, uvU: 0.540, crestFrac: 1, uPos: 0.4604 },
        { x: -finHalfW, uvU: 0.555, crestFrac: 0, uPos: 0.445 },
    ];

    // Map front uPos -> uFrac across body width at the tear zone (`v ~ 0.114`) so fin cut aligns with bodyBack
    const [uLBody, uRBody] = getPouchHorizontalBounds(0.114, dims);
    const uPosToFrac = (uPos: number): number => clamp01((uPos - uLBody) / Math.max(1e-6, uRBody - uLBody));
    const tipUPos = lerpNum(uLBody, uRBody, tipU);

    // Split fin stations if tipUPos falls strictly inside one of the 3 segments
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
            const b = baseStations[i + 1]; // note: uPos decreases from a to b (+X -> -X)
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

    // Emit clipped fin surface quads & track cut heights for tiny ridge end-caps
    for (let s = 0; s < stations.length - 1; s++) {
        const st0 = stations[s]; // larger uPos (viewer left, +X)
        const st1 = stations[s + 1]; // smaller uPos (viewer right, -X)
        const uFrac0 = uPosToFrac(st0.uPos);
        const uFrac1 = uPosToFrac(st1.uPos);
        const torn = isColTorn(0.5 * (uFrac0 + uFrac1), tipU, direction, progress);
        const vCut0 = torn ? clamp01(evalCutPolyline(samples, uFrac0).vCut) : 0;
        const vCut1 = torn ? clamp01(evalCutPolyline(samples, uFrac1).vCut) : 0;

        for (let r = 0; r < finRows.length - 1; r++) {
            const vA = finRows[r];
            const vB = finRows[r + 1];
            // Parameterize in (uParam in [0, 1], v) so clipPolyByCutLine works cleanly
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
                const stripPoly = clipPolyByCutLine(cell, 0, 1, vCut0, vCut1, false);
                if (bodyPoly.length >= 3) emitFinPoly(bodyBackAcc, toFin(bodyPoly));
                if (stripPoly.length >= 3) emitFinPoly(stripBackAcc, toFin(stripPoly));
            }
        }
    }

    // End caps at v = 0.02 (+Y) and v = 0.98 (-Y), assigned to strip/body based on torn state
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

    // Bottom end-cap (v = 0.98) is always on Body
    emitCap(bodyBackAcc, baseStations[0], baseStations[1], baseStations[2], finEndV, false);
    emitCap(bodyBackAcc, baseStations[0], baseStations[2], baseStations[3], finEndV, false);

    // Top end-cap (v = 0.02): goes to Strip if torn across fin center, else Body
    const centerTorn = isColTorn(0.5, tipU, direction, progress);
    const topAcc = centerTorn ? stripBackAcc : bodyBackAcc;
    emitCap(topAcc, baseStations[0], baseStations[1], baseStations[2], finStartV, true);
    emitCap(topAcc, baseStations[0], baseStations[2], baseStations[3], finStartV, true);
}

function appendClippedSidesAndCaps(
    dims: PackDimensions,
    samples: readonly CutPolylineSample[],
    uCols: readonly number[],
    tipU: number,
    direction: TearDirection,
    progress: number,
    bodySidesAcc: MeshAccumulator,
    stripSidesAcc: MeshAccumulator,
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

    // Left edge (uFrac = 0)
    const leftTorn = progress > 0 && (direction > 0 || progress >= 1 - eps);
    if (leftTorn) {
        const vCutL = Math.max(toothV, evalCutPolyline(samples, 0).vCut);
        emitSideWall(stripSidesAcc, -1, toothV, vCutL, 1.0, false);
        // Original rule (`main.js:606`): shift gusset top to max(defaultTop, tearYAt(edgeX) + 1.4%)
        emitSideWall(bodySidesAcc, -1, vCutL, 1 - toothV, Math.max(0.116, vCutL + 0.014), true);
    } else {
        emitSideWall(bodySidesAcc, -1, toothV, 1 - toothV, 0.116, true);
    }

    // Right edge (uFrac = 1)
    const rightTorn = progress > 0 && (direction < 0 || progress >= 1 - eps);
    if (rightTorn) {
        const vCutR = Math.max(toothV, evalCutPolyline(samples, 1).vCut);
        emitSideWall(stripSidesAcc, 1, toothV, vCutR, 1.0, false);
        emitSideWall(bodySidesAcc, 1, vCutR, 1 - toothV, Math.max(0.116, vCutR + 0.014), true);
    } else {
        emitSideWall(bodySidesAcc, 1, toothV, 1 - toothV, 0.116, true);
    }

    // Top sawtooth seal cap split between stripSides (torn cols) and bodySides (untorn cols)
    appendSawtoothCapSegment(dims, false, uCols, tipU, direction, true, bodySidesAcc, stripSidesAcc, progress);

    // Bottom sawtooth seal cap always belongs to bodySides
    const sawCols: number[] = [];
    for (let c = 0; c <= dims.toothCount * 2; c++) {
        sawCols.push(c / (dims.toothCount * 2));
    }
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

