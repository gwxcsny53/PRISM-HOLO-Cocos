/**
 * Pure TypeScript 8/12-slice tear strip curl & cumulative hinge matrix controller.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\main.js:453, 610-655` and
 * `src/styles.css:967-1003`.
 *
 * CSS3D -> Cocos Creator 3D coordinate mapping (column-major 4x4 matrices):
 * - Position: `x_c = x_css`, `y_c = -y_css`, `z_c = z_css`.
 * - Top-left (`0, 0` in CSS pack coords) maps to `(-dims.width * 0.5, +dims.height * 0.5, 0)`.
 * - CSS `translateX(hingePx) rotateY(degY) rotateZ(degZ) translateX(-hingePx)` around
 *   `transform-origin: 0 0` equals in Cocos local pack space:
 *   `T(hingeX, +dims.height * 0.5, 0) * Ry(+degY) * Rz(-degZ) * T(-hingeX, -dims.height * 0.5, 0)`.
 *
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

import { DEFAULT_PACK_DIMENSIONS, type PackDimensions } from './PackGeometry';
import { type TearContour97, type TearDirection, tearYAt } from './TearGeometry';

/** Column-major 4x4 matrix tuple (matches WebGL / Cocos Mat4 layout). */
export type Mat4Tuple = [
    number, number, number, number,
    number, number, number, number,
    number, number, number, number,
    number, number, number, number,
];

export type Vec3Tuple = [number, number, number];
export type QuatTuple = [number, number, number, number]; // [x, y, z, w]

export type TearSliceCount = 8 | 12;

export interface TearCurlInput {
    contour: TearContour97;
    progress: number;
    progressVelocity: number;
    direction: TearDirection;
    clockSec: number;
    sliceCount: TearSliceCount;
    dims?: PackDimensions;
    motionScale?: number;
    flatMode?: boolean;
}

export interface TearSlicePose {
    index: number;
    visible: boolean;
    locked: boolean;
    loU: number;
    hiU: number;
    hingeU: number;
    hingeX: number;
    degY: number;
    degZ: number;
    cumulativeAngleDeg: number;
    frontShade: number;
    backShade: number;
    matrix: Mat4Tuple;
    position: Vec3Tuple;
    rotation: QuatTuple;
}

export interface TearCurlFrameState {
    progress: number;
    direction: TearDirection;
    sliceCount: TearSliceCount;
    tipXPercent: number;
    tipYPercent: number;
    tipU: number;
    tipV: number;
    tipLocalPos: Vec3Tuple;
    activeSlice: number;
    curlBaseDeg: number;
    flutterDeg: number;
    slices: TearSlicePose[];
}

const DEG_TO_RAD = Math.PI / 180;

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

export function mat4Identity(): Mat4Tuple {
    return [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ];
}

export function mat4Multiply(a: readonly number[], b: readonly number[]): Mat4Tuple {
    const out = new Array<number>(16) as Mat4Tuple;
    for (let c = 0; c < 4; c++) {
        const b0 = b[c * 4 + 0];
        const b1 = b[c * 4 + 1];
        const b2 = b[c * 4 + 2];
        const b3 = b[c * 4 + 3];
        out[c * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
        out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
        out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
        out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
}

export function mat4Translate(tx: number, ty: number, tz: number): Mat4Tuple {
    return [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        tx, ty, tz, 1,
    ];
}

export function mat4RotateX(rad: number): Mat4Tuple {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [
        1, 0, 0, 0,
        0, c, s, 0,
        0, -s, c, 0,
        0, 0, 0, 1,
    ];
}

export function mat4RotateY(rad: number): Mat4Tuple {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [
        c, 0, -s, 0,
        0, 1, 0, 0,
        s, 0, c, 0,
        0, 0, 0, 1,
    ];
}

export function mat4RotateZ(rad: number): Mat4Tuple {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [
        c, s, 0, 0,
        -s, c, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ];
}

export function mat4TransformPoint(m: readonly number[], p: Vec3Tuple): Vec3Tuple {
    const x = p[0];
    const y = p[1];
    const z = p[2];
    return [
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
    ];
}

/**
 * Extracts `[x, y, z]` translation and `[qx, qy, qz, qw]` unit quaternion from a rigid TRS
 * column-major matrix (`Mat4Tuple`). Uses Shepperd's method matching Cocos `Quat.fromMat3`.
 */
export function mat4ToPosQuat(m: readonly number[]): { position: Vec3Tuple; rotation: QuatTuple } {
    const position: Vec3Tuple = [m[12], m[13], m[14]];
    const m00 = m[0], m01 = m[4], m02 = m[8];
    const m10 = m[1], m11 = m[5], m12 = m[9];
    const m20 = m[2], m21 = m[6], m22 = m[10];

    const trace = m00 + m11 + m22;
    let qx = 0, qy = 0, qz = 0, qw = 1;
    if (trace > 0) {
        const s = 0.5 / Math.sqrt(trace + 1);
        qw = 0.25 / s;
        qx = (m21 - m12) * s;
        qy = (m02 - m20) * s;
        qz = (m10 - m01) * s;
    } else if (m00 > m11 && m00 > m22) {
        const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
        qw = (m21 - m12) / s;
        qx = 0.25 * s;
        qy = (m01 + m10) / s;
        qz = (m02 + m20) / s;
    } else if (m11 > m22) {
        const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
        qw = (m02 - m20) / s;
        qx = (m01 + m10) / s;
        qy = 0.25 * s;
        qz = (m12 + m21) / s;
    } else {
        const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
        qw = (m10 - m01) / s;
        qx = (m02 + m20) / s;
        qy = (m12 + m21) / s;
        qz = 0.25 * s;
    }

    const invLen = 1 / (Math.hypot(qx, qy, qz, qw) || 1);
    return {
        position,
        rotation: [qx * invLen, qy * invLen, qz * invLen, qw * invLen],
    };
}

/**
 * Computes the complete per-slice curl state, cumulative Cocos matrices, shade opacities,
 * and `locked` boundary states matching `main.js:611-655`.
 */
export function computeTearCurlState(input: TearCurlInput): TearCurlFrameState {
    const dims = input.dims ?? DEFAULT_PACK_DIMENSIONS;
    const p = clamp(input.progress, 0, 1);
    const dir = input.direction;
    const sliceCount = input.sliceCount;
    const motionScale = input.motionScale ?? 1;
    const flatMode = Boolean(input.flatMode);

    const tipX = dir > 0 ? p * 100 : 100 - p * 100;
    const tipY = tearYAt(input.contour, tipX);
    const tipU = tipX / 100;
    const tipV = clamp(tipY / 100, 0.015, 0.985);
    const tipLocalPos: Vec3Tuple = [
        (tipU - 0.5) * dims.width,
        (0.5 - tipV) * dims.height,
        0,
    ];

    const sliceW = 100 / sliceCount;
    const activeSlice = clamp(
        Math.floor((dir > 0 ? tipX - 1e-6 : tipX) / sliceW),
        0,
        sliceCount - 1,
    );
    const curlBaseDeg = (2.6 + 2.6 * p) * input.contour.curlTightness;
    const flutterDeg = Math.min(1, Math.abs(input.progressVelocity) * 0.4) * 1.6 * motionScale;

    const slices: TearSlicePose[] = new Array<TearSlicePose>(sliceCount);
    for (let i = 0; i < sliceCount; i++) {
        const sliceLo = i / sliceCount;
        const sliceHi = (i + 1) / sliceCount;
        const loU = Math.max(sliceLo, dir > 0 ? 0 : tipU);
        const hiU = Math.min(sliceHi, dir > 0 ? tipU : 1);
        const visible = p > 1e-6 && hiU > loU + 1e-6;
        const locked = visible && (
            dir > 0
                ? (hiU < tipU - 1e-6 || tipU >= 1 - 1e-6)
                : (loU > tipU + 1e-6 || tipU <= 1e-6)
        );

        slices[i] = {
            index: i,
            visible,
            locked,
            loU,
            hiU,
            hingeU: 0,
            hingeX: 0,
            degY: 0,
            degZ: 0,
            cumulativeAngleDeg: 0,
            frontShade: 0,
            backShade: 0,
            matrix: mat4Identity(),
            position: [0, 0, 0],
            rotation: [0, 0, 0, 1],
        };
    }

    if (p > 1e-6) {
        const hingeY = dims.height * 0.5; // CSS transform-origin: 0 0 -> top edge (+H/2)
        let matrixChain = mat4Identity();
        let totalAngle = 0;

        for (let n = 0, k = activeSlice; k >= 0 && k < sliceCount; n++, k -= dir) {
            const seg = slices[k];
            if (!seg.visible) continue;

            const hingePercent = n ? (dir > 0 ? k + 1 : k) * sliceW : tipX;
            const hingeU = hingePercent / 100;
            const hingeX = (hingeU - 0.5) * dims.width;

            const degY = flatMode
                ? 0
                : dir * (curlBaseDeg * (0.4 + 0.3 * n) + Math.sin(input.clockSec * 16 + n * 0.9) * flutterDeg);
            const degZ = flatMode ? 0 : (dir * 0.9 * n) / 4;
            totalAngle += degY;

            // CSS: T(hingeX, 0) * Ry(degY) * Rz(degZ) * T(-hingeX, 0)
            // Cocos (+Y up): T(hingeX, +H/2, 0) * Ry(+degY) * Rz(-degZ) * T(-hingeX, -H/2, 0)
            const tPivot = mat4Translate(hingeX, hingeY, 0);
            const rY = mat4RotateY(degY * DEG_TO_RAD);
            const rZ = mat4RotateZ(-degZ * DEG_TO_RAD);
            const tInvPivot = mat4Translate(-hingeX, -hingeY, 0);
            const stepMat = mat4Multiply(tPivot, mat4Multiply(rY, mat4Multiply(rZ, tInvPivot)));

            matrixChain = mat4Multiply(matrixChain, stepMat);
            const { position, rotation } = mat4ToPosQuat(matrixChain);

            seg.hingeU = hingeU;
            seg.hingeX = hingeX;
            seg.degY = degY;
            seg.degZ = degZ;
            seg.cumulativeAngleDeg = totalAngle;
            seg.frontShade = flatMode ? 0 : Math.min(0.5, Math.abs(totalAngle) / 200);
            seg.backShade = flatMode ? 0 : Math.max(0, 0.34 - Math.abs(totalAngle) / 420);
            seg.matrix = matrixChain;
            seg.position = position;
            seg.rotation = rotation;
        }
    }

    return {
        progress: p,
        direction: dir,
        sliceCount,
        tipXPercent: tipX,
        tipYPercent: tipY,
        tipU,
        tipV,
        tipLocalPos,
        activeSlice,
        curlBaseDeg,
        flutterDeg,
        slices,
    };
}

/**
 * Reference evaluator using raw W3C CSS3D right-handed-screen (`+X` right, `+Y` down, `+Z` viewer)
 * matrix chain, returning the transformed point converted to Cocos local coordinates `(x, -y, z)`
 * for unit-test equivalence verification against `computeTearCurlState`.
 */
export function evalCssHingeChainPoint(
    localCocosPt: Vec3Tuple,
    sliceIndex: number,
    input: TearCurlInput,
): Vec3Tuple {
    const dims = input.dims ?? DEFAULT_PACK_DIMENSIONS;
    const p = clamp(input.progress, 0, 1);
    const dir = input.direction;
    const sliceCount = input.sliceCount;
    const motionScale = input.motionScale ?? 1;
    const tipX = dir > 0 ? p * 100 : 100 - p * 100;
    const sliceW = 100 / sliceCount;
    const activeSlice = clamp(
        Math.floor((dir > 0 ? tipX - 1e-6 : tipX) / sliceW),
        0,
        sliceCount - 1,
    );
    const curlBaseDeg = (2.6 + 2.6 * p) * input.contour.curlTightness;
    const flutterDeg = Math.min(1, Math.abs(input.progressVelocity) * 0.4) * 1.6 * motionScale;

    // Convert point from Cocos pack-center coords to CSS top-left px coords (w=280, h=406 or scaled dims)
    const cssPtX = localCocosPt[0] + dims.width * 0.5;
    const cssPtY = dims.height * 0.5 - localCocosPt[1];
    const cssPtZ = localCocosPt[2];

    let x = cssPtX;
    let y = cssPtY;
    let z = cssPtZ;

    // CSS `transform: step_0 step_1 ... step_m` applies right-to-left: step_m first, step_0 last.
    // Collect steps along chain `n = 0..m` stopping at `sliceIndex`, then apply from innermost `m` out to `0`.
    const steps: Array<{ hingeXCss: number; degY: number; degZ: number }> = [];
    for (let n = 0, k = activeSlice; k >= 0 && k < sliceCount; n++, k -= dir) {
        const hingePercent = n ? (dir > 0 ? k + 1 : k) * sliceW : tipX;
        const hingeXCss = (hingePercent / 100) * dims.width;
        const degY = input.flatMode
            ? 0
            : dir * (curlBaseDeg * (0.4 + 0.3 * n) + Math.sin(input.clockSec * 16 + n * 0.9) * flutterDeg);
        const degZ = input.flatMode ? 0 : (dir * 0.9 * n) / 4;
        steps.push({ hingeXCss, degY, degZ });
        if (k === sliceIndex) break;
    }

    for (let i = steps.length - 1; i >= 0; i--) {
        const st = steps[i];
        // T_css(-hingeX, 0)
        x -= st.hingeXCss;
        // rotateZ_css(+degZ): clockwise in (+X right, +Y down)
        const rz = st.degZ * DEG_TO_RAD;
        const cz = Math.cos(rz);
        const sz = Math.sin(rz);
        const xz = x * cz - y * sz;
        const yz = x * sz + y * cz;
        x = xz;
        y = yz;
        // rotateY_css(+degY): W3C CSS rotateY rotates +X toward -Z
        const ry = st.degY * DEG_TO_RAD;
        const cy = Math.cos(ry);
        const sy = Math.sin(ry);
        const xy = x * cy + z * sy;
        const zy = -x * sy + z * cy;
        x = xy;
        z = zy;
        // T_css(+hingeX, 0)
        x += st.hingeXCss;
    }

    return [x - dims.width * 0.5, dims.height * 0.5 - y, z];
}
