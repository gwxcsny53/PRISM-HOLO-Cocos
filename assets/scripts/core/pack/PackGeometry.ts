/**
 * Procedural 3D booster pack geometry builder.
 *
 * Local coordinate system:
 * - X: left (-width/2) to right (+width/2)
 * - Y: bottom (-height/2) to top (+height/2)
 * - Z: back (-depth/2) to front (+depth/2)
 *
 * UV convention (matches Cocos Creator WebGL `UNPACK_FLIP_Y_WEBGL = false`):
 * - U: 0 (left of viewed face) to 1 (right of viewed face)
 * - V: 0 (top of pouch) to 1 (bottom of pouch)
 *
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

export interface PackDimensions {
    width: number;
    height: number;
    depth: number;
    crimpRatio: number;
    notchV: number;
    toothCount: number;
}

export const DEFAULT_PACK_DIMENSIONS: PackDimensions = {
    width: 2.0 * 0.69, // 1.38 (exact 0.69:1 aspect ratio)
    height: 2.0,
    depth: 0.092, // Based on 16px / 410px nominal ratio, slightly tuned for 3D legibility
    crimpRatio: 0.068,
    notchV: 0.114,
    toothCount: 28,
};

export interface RawMeshData {
    positions: number[];
    normals: number[];
    uvs: number[];
    indices: number[];
    minPos: [number, number, number];
    maxPos: [number, number, number];
}

/**
 * S2.2-ready tear vertex and 97-point contour contract (`src/main.js:451-526`).
 * S2.1 keeps `tearContour` unset (sealed pack), while preserving the exact
 * coordinate and UV layout so S2.2 can split/clip body, flap, and gussets.
 */
export interface TearVertex {
    xPercent: number;
    yPercent: number;
    lipWidth: number;
}

export interface TearContour97 {
    vertices: readonly TearVertex[];
    progress: number;
    direction: 1 | -1;
}

export interface PackFaceOptions {
    tearContour?: TearContour97 | null;
    vRange?: [number, number];
}

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

/**
 * Horizontal outer silhouette bounds `[uLeft, uRight]` in `[0, 1]` at normalized
 * vertical coordinate `v` (`0` = top, `1` = bottom), matching `styles.css:575`.
 */
export function getPouchHorizontalBounds(v: number, dims: PackDimensions = DEFAULT_PACK_DIMENSIONS): [number, number] {
    const vn = clamp(v, 0, 1);

    let indent = 0;
    if (vn <= 0.056) {
        indent = 0;
    } else if (vn < 0.100) {
        indent = lerp(0, 0.024, (vn - 0.056) / (0.100 - 0.056));
    } else if (vn <= 0.106) {
        indent = 0.024;
    } else if (vn < dims.notchV) {
        indent = lerp(0.024, 0.047, (vn - 0.106) / (dims.notchV - 0.106));
    } else if (vn < 0.122) {
        indent = lerp(0.047, 0.024, (vn - dims.notchV) / (0.122 - dims.notchV));
    } else if (vn <= 0.900) {
        indent = 0.024;
    } else if (vn < 0.944) {
        indent = lerp(0.024, 0, (vn - 0.900) / (0.944 - 0.900));
    } else {
        indent = 0;
    }

    return [indent, 1 - indent];
}

/**
 * Computes half-thickness at the left/right edges (`uNorm = 0 or 1`) so that
 * crimped top/bottom seals pinch flat while the pouch body accommodates gusset depth.
 */
function getEdgeHalfThickness(v: number, dims: PackDimensions): number {
    const sealHalf = dims.depth * 0.045;
    const edgeMaxHalf = dims.depth * 0.34;
    const startV = 0.116;
    const endV = 0.916;
    if (v <= startV || v >= endV) {
        return sealHalf;
    }
    const t = (v - startV) / (endV - startV);
    const ramp = Math.pow(Math.sin(Math.PI * t), 0.32);
    return lerp(sealHalf, edgeMaxHalf, ramp);
}

/**
 * Evaluates pillow surface Z magnitude (>= 0) at normalized `(uAcross, v)`.
 * `uAcross` spans `[0, 1]` between `uLeft(v)` and `uRight(v)`.
 */
export function getPillowSurfaceZ(uAcross: number, v: number, dims: PackDimensions = DEFAULT_PACK_DIMENSIONS): number {
    const edgeZ = getEdgeHalfThickness(v, dims);
    const bodySpan = 1 - 2 * dims.crimpRatio;
    if (v <= dims.crimpRatio || v >= 1 - dims.crimpRatio || bodySpan <= 0) {
        return edgeZ;
    }
    const tv = clamp((v - dims.crimpRatio) / bodySpan, 0, 1);
    const bulgeV = Math.pow(Math.sin(Math.PI * tv), 0.72);
    const bulgeU = Math.pow(Math.sin(Math.PI * clamp(uAcross, 0, 1)), 0.65);
    return lerp(edgeZ, dims.depth * 0.5, bulgeV * bulgeU);
}

/**
 * Top or bottom sawtooth `v` coordinate for horizontal fraction `u` (`0..1`).
 */
export function getSawtoothEdgeV(u: number, isBottom: boolean, dims: PackDimensions = DEFAULT_PACK_DIMENSIONS): number {
    const toothV = (dims.width / dims.toothCount) * 0.5 / dims.height;
    const phase = (clamp(u, 0, 1) * dims.toothCount) % 1;
    // Tip at half-tooth (0.5), valley at integer tooth boundary (0 or 1)
    const toothWave = 1 - Math.abs(phase * 2 - 1); // 0 at valley, 1 at tip
    return isBottom ? 1 - toothV * (1 - toothWave) : toothV * (1 - toothWave);
}

function buildRowStops(dims: PackDimensions, vMin: number, vMax: number): number[] {
    const toothV = (dims.width / dims.toothCount) * 0.5 / dims.height;
    const anchors = [
        0,
        toothV,
        0.040,
        0.056,
        dims.crimpRatio,
        0.084,
        0.100,
        0.106,
        dims.notchV,
        0.122,
        0.145,
        0.900,
        1 - dims.crimpRatio,
        0.944,
        1 - toothV,
        1,
    ];
    const denseCount = 26;
    const raw: number[] = [];
    for (let i = 0; i <= denseCount; i++) {
        raw.push(lerp(0.145, 0.900, i / denseCount));
    }
    for (const a of anchors) {
        raw.push(a);
    }
    const filtered = raw
        .filter((v) => v >= vMin - 1e-6 && v <= vMax + 1e-6)
        .map((v) => clamp(v, vMin, vMax));
    filtered.push(vMin, vMax);
    filtered.sort((a, b) => a - b);

    const unique: number[] = [];
    for (const v of filtered) {
        if (unique.length === 0 || Math.abs(v - unique[unique.length - 1]) > 1e-5) {
            unique.push(v);
        }
    }
    return unique;
}

function finalizeMeshBoundsAndNormals(
    positions: number[],
    uvs: number[],
    indices: number[],
    overrideNormalZSign?: 1 | -1,
): RawMeshData {
    const vertCount = positions.length / 3;
    const normals = new Array<number>(positions.length).fill(0);

    for (let i = 0; i < indices.length; i += 3) {
        const i0 = indices[i] * 3;
        const i1 = indices[i + 1] * 3;
        const i2 = indices[i + 2] * 3;

        const ax = positions[i0];
        const ay = positions[i0 + 1];
        const az = positions[i0 + 2];
        const bx = positions[i1] - ax;
        const by = positions[i1 + 1] - ay;
        const bz = positions[i1 + 2] - az;
        const cx = positions[i2] - ax;
        const cy = positions[i2 + 1] - ay;
        const cz = positions[i2 + 2] - az;

        const nx = by * cz - bz * cy;
        const ny = bz * cx - bx * cz;
        const nz = bx * cy - by * cx;

        normals[i0] += nx;
        normals[i0 + 1] += ny;
        normals[i0 + 2] += nz;
        normals[i1] += nx;
        normals[i1 + 1] += ny;
        normals[i1 + 2] += nz;
        normals[i2] += nx;
        normals[i2 + 1] += ny;
        normals[i2 + 2] += nz;
    }

    const minPos: [number, number, number] = [Infinity, Infinity, Infinity];
    const maxPos: [number, number, number] = [-Infinity, -Infinity, -Infinity];

    for (let v = 0; v < vertCount; v++) {
        const idx = v * 3;
        const px = positions[idx];
        const py = positions[idx + 1];
        const pz = positions[idx + 2];
        if (px < minPos[0]) minPos[0] = px;
        if (py < minPos[1]) minPos[1] = py;
        if (pz < minPos[2]) minPos[2] = pz;
        if (px > maxPos[0]) maxPos[0] = px;
        if (py > maxPos[1]) maxPos[1] = py;
        if (pz > maxPos[2]) maxPos[2] = pz;

        let nx = normals[idx];
        let ny = normals[idx + 1];
        let nz = normals[idx + 2];
        const len = Math.hypot(nx, ny, nz);
        if (len > 1e-6) {
            nx /= len;
            ny /= len;
            nz /= len;
        } else {
            nx = 0;
            ny = 0;
            nz = overrideNormalZSign ?? 1;
        }
        normals[idx] = nx;
        normals[idx + 1] = ny;
        normals[idx + 2] = nz;
    }

    return { positions, normals, uvs, indices, minPos, maxPos };
}

/**
 * Builds either Front (`+Z`) or Back (`-Z`) surface grid with exact sawtooth teeth
 * (`2 * toothCount + 1` columns) and silhouette rows (`crimp`, `notch`, pillow).
 */
function buildFaceGrid(
    dims: PackDimensions,
    isBack: boolean,
    options?: PackFaceOptions,
): { positions: number[]; uvs: number[]; indices: number[] } {
    const vMin = options?.vRange?.[0] ?? 0;
    const vMax = options?.vRange?.[1] ?? 1;
    const rows = buildRowStops(dims, vMin, vMax);
    const cols = dims.toothCount * 2; // 56 segments -> 57 vertices per row (exact sawtooth tips & valleys)
    const rowStride = cols + 1;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let r = 0; r < rows.length; r++) {
        const vBase = rows[r];
        for (let c = 0; c <= cols; c++) {
            const uFrac = c / cols;
            let vSample = vBase;
            if (r === 0 && vMin <= 1e-6) {
                vSample = getSawtoothEdgeV(uFrac, false, dims);
            } else if (r === rows.length - 1 && vMax >= 1 - 1e-6) {
                vSample = getSawtoothEdgeV(uFrac, true, dims);
            }

            const [uLeft, uRight] = getPouchHorizontalBounds(vSample, dims);
            const uPos = lerp(uLeft, uRight, uFrac);
            const x = (uPos - 0.5) * dims.width;
            const y = (0.5 - vSample) * dims.height;
            const zMag = getPillowSurfaceZ(uFrac, vSample, dims);
            const z = isBack ? -zMag : zMag;

            positions.push(x, y, z);
            // Viewed from +Z (front): left->right is uPos; viewed from -Z (back): left->right is 1 - uPos.
            const uvU = isBack ? 1 - uPos : uPos;
            uvs.push(uvU, vSample);
        }
    }

    for (let r = 0; r < rows.length - 1; r++) {
        for (let c = 0; c < cols; c++) {
            const tl = r * rowStride + c;
            const tr = tl + 1;
            const bl = (r + 1) * rowStride + c;
            const br = bl + 1;

            if (!isBack) {
                // CCW facing +Z
                indices.push(tl, bl, br);
                indices.push(tl, br, tr);
            } else {
                // CCW facing -Z
                indices.push(tl, br, bl);
                indices.push(tl, tr, br);
            }
        }
    }

    return { positions, uvs, indices };
}

/**
 * Builds the Front Pouch Mesh (`+Z`), with U left->right `[0, 1]` and V top->bottom `[0, 1]`.
 */
export function buildFrontMesh(
    dims: PackDimensions = DEFAULT_PACK_DIMENSIONS,
    options?: PackFaceOptions,
): RawMeshData {
    const grid = buildFaceGrid(dims, false, options);
    return finalizeMeshBoundsAndNormals(grid.positions, grid.uvs, grid.indices, 1);
}

/**
 * Builds the Back Pouch Mesh (`-Z`) plus the physical Back Center Fin (`u in [0.445, 0.555]`).
 * The fin is offset cleanly along `-Z` with beveled side walls so there is zero Z-fighting.
 */
export function buildBackMesh(
    dims: PackDimensions = DEFAULT_PACK_DIMENSIONS,
    options?: PackFaceOptions,
): RawMeshData {
    const grid = buildFaceGrid(dims, true, options);
    const { positions, uvs, indices } = grid;

    // Back Center Fin (`styles.css:776-786`: left 44.5%, width 11%, top 0..100%)
    const finHalfW = dims.width * 0.055;
    const finClearance = dims.depth * 0.08;
    const finStepV = buildRowStops(dims, 0.02, 0.98);
    const baseVertex = positions.length / 3;

    // 4 vertices per row: leftBase, leftTip, rightTip, rightBase (viewed from -Z: left is +X, right is -X)
    for (let r = 0; r < finStepV.length; r++) {
        const v = finStepV[r];
        const y = (0.5 - v) * dims.height;
        const surfZ = -getPillowSurfaceZ(0.5, v, dims);
        const crestZ = surfZ - finClearance;

        // Viewer left (+X) -> viewer right (-X)
        positions.push(+finHalfW, y, surfZ - 0.001);
        uvs.push(0.445, v);

        positions.push(+finHalfW * 0.72, y, crestZ);
        uvs.push(0.460, v);

        positions.push(-finHalfW * 0.72, y, crestZ);
        uvs.push(0.540, v);

        positions.push(-finHalfW, y, surfZ - 0.001);
        uvs.push(0.555, v);
    }

    for (let r = 0; r < finStepV.length - 1; r++) {
        const row0 = baseVertex + r * 4;
        const row1 = row0 + 4;
        for (let seg = 0; seg < 3; seg++) {
            const tl = row0 + seg;
            const tr = tl + 1;
            const bl = row1 + seg;
            const br = bl + 1;
            // CCW facing -Z
            indices.push(tl, br, bl);
            indices.push(tl, tr, br);
        }
    }

    return finalizeMeshBoundsAndNormals(positions, uvs, indices, -1);
}

/**
 * Builds the continuous left & right rounded Side / Gusset Mesh derived from the
 * original 9-angle (`80..-80 deg`) x 13-point `sin(pi*i/12)^0.8` bulge profile
 * (`src/main.js:388-414`), bridging cleanly between the Front and Back edges.
 */
export function buildSideGussetMesh(
    dims: PackDimensions = DEFAULT_PACK_DIMENSIONS,
    options?: PackFaceOptions,
): RawMeshData {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const vStart = Math.max(options?.vRange?.[0] ?? 0, 0.115);
    const vEnd = Math.min(options?.vRange?.[1] ?? 1, 0.918);
    if (vEnd <= vStart) {
        return finalizeMeshBoundsAndNormals([0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 1, 2], 1);
    }

    // 13 longitudinal samples (i = 0..12) matching `main.js:395`
    const vSteps = 12;
    // 11 profile angles from +90 deg (front edge) through 80,60,40,20,0,-20,-40,-60,-80 to -90 deg (back edge)
    const anglesDeg = [90, 80, 60, 40, 20, 0, -20, -40, -60, -80, -90];
    const bulgeMaxOut = dims.width * 0.015; // Proportional gusset outward curvature

    for (const sideSign of [-1, 1] as const) {
        const baseVertex = positions.length / 3;
        const cols = anglesDeg.length;

        for (let r = 0; r <= vSteps; r++) {
            const t = r / vSteps;
            const v = lerp(vStart, vEnd, t);
            const y = (0.5 - v) * dims.height;
            const [uLeft, uRight] = getPouchHorizontalBounds(v, dims);
            const edgeU = sideSign < 0 ? uLeft : uRight;
            const edgeX = (edgeU - 0.5) * dims.width;
            const edgeHalfZ = getEdgeHalfThickness(v, dims);
            const longBulge = Math.pow(Math.sin(Math.PI * t), 0.8);

            for (let aIdx = 0; aIdx < cols; aIdx++) {
                const rad = (anglesDeg[aIdx] * Math.PI) / 180;
                const bulgeOut = bulgeMaxOut * Math.cos(rad) * longBulge;
                const x = edgeX + sideSign * bulgeOut;
                const z = edgeHalfZ * Math.sin(rad);

                positions.push(x, y, z);
                // UV.u encodes front-to-back depth ratio (0 = front, 1 = back) for shading parity
                uvs.push(aIdx / (cols - 1), v);
            }
        }

        for (let r = 0; r < vSteps; r++) {
            for (let aIdx = 0; aIdx < cols - 1; aIdx++) {
                const tl = baseVertex + r * cols + aIdx;
                const tr = tl + 1;
                const bl = tl + cols;
                const br = bl + 1;

                if (sideSign > 0) {
                    // Right side (+X outward normal): tl=(y+,z+), tr=(y+,z-), bl=(y-,z+), br=(y-,z-)
                    indices.push(tl, bl, br);
                    indices.push(tl, br, tr);
                } else {
                    // Left side (-X outward normal)
                    indices.push(tl, br, bl);
                    indices.push(tl, tr, br);
                }
            }
        }
    }

    return finalizeMeshBoundsAndNormals(positions, uvs, indices);
}
