/**
 * Pure coordinate transforms & perspective projection math for PRISM-S2.4.2 particles.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\main.js:862-894, 2458-2464`.
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

const DEG_TO_RAD = Math.PI / 180;
export const STAGE_PERSP_FOCAL = 1400;

export interface PackStagePose {
    xCss: number;
    yCss: number;
    fallYCss: number;
    rxDeg: number;
    ryDeg: number;
    rzDeg: number;
    packWidthCss: number;
    packHeightCss: number;
}

export interface ScreenProjectionPoint {
    x: number;
    y: number;
    persp: number;
}

export interface ConfettiScreenMatrix {
    screenX: number;
    screenY: number;
    persp: number;
    k: number;
    cr: number;
    sr: number;
    foreshorten: number;
}

export function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

/**
 * Exact port of `stageToScreen(x, y, z = 0)` (`main.js:862-869`).
 * Origin `(0, 0, 0)` projects to `(vw * 0.5, vh * 0.5)`. Optional `originOffsetX/Y`
 * aligns CSS stage origin with Cocos `MainCamera` screen projection without altering physics.
 */
export function projectStageToScreen(
    x: number,
    y: number,
    z: number,
    viewportWidthCss: number,
    viewportHeightCss: number,
    out: ScreenProjectionPoint = { x: 0, y: 0, persp: 1 },
    originOffsetX = 0,
    originOffsetY = 0,
): ScreenProjectionPoint {
    const safeZ = Number.isFinite(z) ? z : 0;
    const persp = STAGE_PERSP_FOCAL / Math.max(200, STAGE_PERSP_FOCAL - safeZ);
    out.persp = persp;
    out.x = viewportWidthCss * 0.5 + originOffsetX + x * persp;
    out.y = viewportHeightCss * 0.4 + originOffsetY + (viewportHeightCss * 0.1 + y) * persp;
    return out;
}

/**
 * Exact port of confetti perspective factor (`main.js:2458`: `1400 / (1400 - b.z)`),
 * guarded only against extreme division near/beyond `z >= 1380` (`main.js` normal `z ∈ [0, 350]`).
 */
export function computeConfettiPersp(z: number): number {
    const safeZ = Number.isFinite(z) ? z : 0;
    return STAGE_PERSP_FOCAL / Math.max(20, STAGE_PERSP_FOCAL - safeZ);
}

/**
 * Exact port of `packLocalToStage(lx, ly, lz)` (`main.js:882-894`).
 * Preserves CSS rotation order (`rotateZ` -> `rotateY` -> `rotateX`) and excludes squeeze.
 */
export function packLocalToStageCoords(
    lx: number,
    ly: number,
    lz: number,
    pose: PackStagePose,
    out: [number, number, number] = [0, 0, 0],
): [number, number, number] {
    const cx = Math.cos(pose.rxDeg * DEG_TO_RAD);
    const sx = Math.sin(pose.rxDeg * DEG_TO_RAD);
    const cy = Math.cos(pose.ryDeg * DEG_TO_RAD);
    const sy = Math.sin(pose.ryDeg * DEG_TO_RAD);
    const cz = Math.cos(pose.rzDeg * DEG_TO_RAD);
    const sz = Math.sin(pose.rzDeg * DEG_TO_RAD);

    const x0 = ((lx - 50) / 100) * pose.packWidthCss;
    const y0 = ((ly - 50) / 100) * pose.packHeightCss;

    const x1 = x0 * cz - y0 * sz;
    const y1 = x0 * sz + y0 * cz;

    const x2 = x1 * cy + lz * sy;
    const z2 = -x1 * sy + lz * cy;

    out[0] = x2 + pose.xCss;
    out[1] = y1 * cx - z2 * sx + pose.yCss + pose.fallYCss;
    out[2] = y1 * sx + z2 * cx;
    return out;
}

/**
 * Evaluates 2D tumble projection transform (`main.js:2458-2464`).
 * Preserves signed `foreshorten = cos((rot - rot0) * 0.7 * PI / 180)`.
 */
export function computeConfettiTumbleTransform(
    x: number,
    y: number,
    z: number,
    scale: number,
    rotDeg: number,
    rot0Deg: number,
    viewportWidthCss: number,
    viewportHeightCss: number,
    out: ConfettiScreenMatrix,
    originOffsetX = 0,
    originOffsetY = 0,
): ConfettiScreenMatrix {
    const persp = computeConfettiPersp(z);
    const k = persp * scale;
    const rad = rotDeg * DEG_TO_RAD;
    const cr = Math.cos(rad);
    const sr = Math.sin(rad);
    const foreshorten = Math.cos((rotDeg - rot0Deg) * 0.7 * DEG_TO_RAD);

    out.persp = persp;
    out.k = k;
    out.cr = cr;
    out.sr = sr;
    out.foreshorten = foreshorten;
    out.screenX = viewportWidthCss * 0.5 + originOffsetX + x * persp;
    out.screenY = viewportHeightCss * 0.4 + originOffsetY + (viewportHeightCss * 0.1 + y) * persp;
    return out;
}
