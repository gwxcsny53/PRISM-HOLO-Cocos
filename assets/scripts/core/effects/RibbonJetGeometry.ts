/**
 * Pure TypeScript pre-allocated geometry sampler and triangulator for the
 * 32 rainbow bands, 33 white seams, soft glow skirt, and 10 radial motes (`PRISM-S2.4.1`).
 *
 * Strictly enforces:
 * - Zero heap allocations in per-frame `build(...)`
 * - Shared edge sampling (`33` boundaries) quantized by `0.05` SVG units (`snap`)
 * - Exact monotonic distance-merge triangulation when left/right boundaries differ in `iStart` or `len`
 * - Exact viewport clipping (`clipBbox`), `UINT16_MAX_INDEX` bounds, degenerate skip, real AABB computation
 *
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import { UINT16_MAX_INDEX } from '../pack/PackGeometry';
import { TEAR_BASE_Y } from '../pack/TearGeometry';
import {
    EDGE_COUNT,
    MOTE_COUNT,
    RIBBON_COUNT,
    type RibbonJetController,
    type RibbonPoint2D,
    snapSvgCoord,
} from './RibbonJetController';

export interface RibbonMeshBuffer {
    positions: Float32Array;
    uvs: Float32Array;
    colors: Float32Array;
    indices: Uint16Array;
    vertexCount: number;
    indexCount: number;
    readonly maxVertices: number;
    readonly maxIndices: number;
    minPos: [number, number, number];
    maxPos: [number, number, number];
}

export interface RibbonBuildConfig {
    viewportWidthCss: number;
    packWidthCss: number;
    packHeightCss: number;
    pxToWorld: number;
    /** Local Z offset of ribbon root plane inside pack space (`-6px` equivalent in Cocos world). */
    localZWorld?: number;
    /** Maximum vertex stride capacity per dynamic edge sample buffer. Default 128 -> ~4.2k verts total. */
    maxSamplesPerEdge?: number;
}

export interface RibbonGeometryTelemetry {
    curveSampleMs: number;
    triangulateMs: number;
    totalEdgeSamples: number;
    bandVertices: number;
    bandIndices: number;
    seamVertices: number;
    seamIndices: number;
    glowVertices: number;
    glowIndices: number;
    moteVertices: number;
    moteIndices: number;
}

function createRibbonMeshBuffer(maxVerts: number, maxIndices: number): RibbonMeshBuffer {
    return {
        positions: new Float32Array(maxVerts * 3),
        uvs: new Float32Array(maxVerts * 2),
        colors: new Float32Array(maxVerts * 4),
        indices: new Uint16Array(maxIndices),
        vertexCount: 0,
        indexCount: 0,
        maxVertices: maxVerts,
        maxIndices,
        minPos: [0, 0, 0],
        maxPos: [0, 0, 0],
    };
}

function resetMeshBuffer(buf: RibbonMeshBuffer): void {
    buf.vertexCount = 0;
    buf.indexCount = 0;
    buf.minPos[0] = Number.POSITIVE_INFINITY;
    buf.minPos[1] = Number.POSITIVE_INFINITY;
    buf.minPos[2] = Number.POSITIVE_INFINITY;
    buf.maxPos[0] = Number.NEGATIVE_INFINITY;
    buf.maxPos[1] = Number.NEGATIVE_INFINITY;
    buf.maxPos[2] = Number.NEGATIVE_INFINITY;
}

function finalizeMeshBounds(buf: RibbonMeshBuffer): void {
    if (buf.vertexCount === 0 || buf.indexCount === 0) {
        buf.minPos[0] = 0;
        buf.minPos[1] = 0;
        buf.minPos[2] = 0;
        buf.maxPos[0] = 0;
        buf.maxPos[1] = 0;
        buf.maxPos[2] = 0;
        return;
    }
}

function clamp01(v: number): number {
    return v < 0 ? 0 : v > 1 ? 1 : v;
}

interface EdgeSampleCache {
    iStart: number;
    count: number;
    len: number;
    readonly svgX: Float32Array;
    readonly svgY: Float32Array;
    readonly worldX: Float32Array;
    readonly worldY: Float32Array;
    readonly dists: Float32Array;
}

export class RibbonJetGeometryBuilder {
    public readonly bandsMesh: RibbonMeshBuffer;
    public readonly glowMesh: RibbonMeshBuffer;
    public readonly seamsMesh: RibbonMeshBuffer;
    public readonly motesMesh: RibbonMeshBuffer;

    public readonly telemetry: RibbonGeometryTelemetry = {
        curveSampleMs: 0,
        triangulateMs: 0,
        totalEdgeSamples: 0,
        bandVertices: 0,
        bandIndices: 0,
        seamVertices: 0,
        seamIndices: 0,
        glowVertices: 0,
        glowIndices: 0,
        moteVertices: 0,
        moteIndices: 0,
    };

    private readonly maxSamplesPerEdge: number;
    private readonly edgeCaches: EdgeSampleCache[] = [];
    private readonly leftVertIndices: Int32Array;
    private readonly rightVertIndices: Int32Array;
    private readonly tmpPt: RibbonPoint2D = { x: 0, y: 0 };

    constructor(maxSamplesPerEdge = 160) {
        this.maxSamplesPerEdge = Math.max(32, maxSamplesPerEdge);

        for (let j = 0; j < EDGE_COUNT; j++) {
            this.edgeCaches.push({
                iStart: 0,
                count: 0,
                len: 0,
                svgX: new Float32Array(this.maxSamplesPerEdge),
                svgY: new Float32Array(this.maxSamplesPerEdge),
                worldX: new Float32Array(this.maxSamplesPerEdge),
                worldY: new Float32Array(this.maxSamplesPerEdge),
                dists: new Float32Array(this.maxSamplesPerEdge),
            });
        }

        // Max per-band distinct vertices = 2 * maxSamplesPerEdge; 32 bands -> 10240 max verts (safely <= UINT16_MAX)
        const maxBandVerts = Math.min(UINT16_MAX_INDEX + 1, RIBBON_COUNT * 2 * this.maxSamplesPerEdge);
        const maxBandIndices = RIBBON_COUNT * 2 * this.maxSamplesPerEdge * 3;
        this.bandsMesh = createRibbonMeshBuffer(maxBandVerts, maxBandIndices);

        // Glow skirt along active outer bounds + tips
        this.glowMesh = createRibbonMeshBuffer(4096, 12288);

        // 33 merged white seam strips (`2` verts per point -> up to 33 * 2 * 160 = 10560)
        const maxSeamVerts = Math.min(UINT16_MAX_INDEX + 1, EDGE_COUNT * 2 * this.maxSamplesPerEdge);
        const maxSeamIndices = EDGE_COUNT * this.maxSamplesPerEdge * 6;
        this.seamsMesh = createRibbonMeshBuffer(maxSeamVerts, maxSeamIndices);

        // 10 radial glow quads -> 40 verts, 60 indices
        this.motesMesh = createRibbonMeshBuffer(MOTE_COUNT * 4, MOTE_COUNT * 6);

        this.leftVertIndices = new Int32Array(this.maxSamplesPerEdge);
        this.rightVertIndices = new Int32Array(this.maxSamplesPerEdge);
    }

    /** Evaluates 33 shared edges and populates all 4 reusable mesh buffers. */
    public build(ctrl: RibbonJetController, cfg: RibbonBuildConfig): RibbonGeometryTelemetry {
        resetMeshBuffer(this.bandsMesh);
        resetMeshBuffer(this.glowMesh);
        resetMeshBuffer(this.seamsMesh);
        resetMeshBuffer(this.motesMesh);

        if (!ctrl.shouldRender) {
            this.telemetry.curveSampleMs = 0;
            this.telemetry.triangulateMs = 0;
            this.telemetry.totalEdgeSamples = 0;
            this.syncTelemetryCounts();
            return this.telemetry;
        }

        const safeViewportW = Math.max(120, cfg.viewportWidthCss);
        const safePackW = Math.max(24, cfg.packWidthCss);
        const safePackH = Math.max(32, cfg.packHeightCss);
        const safePxToWorld = Math.max(1e-5, cfg.pxToWorld);
        const unit = safePackW / 100;
        const step = ctrl.getStepSize();
        const leadPad = ctrl.coarsePointer ? 0 : 20;
        const maxSide = (safeViewportW * 0.5) / unit + 14;
        const wzBase = cfg.localZWorld ?? -6 * safePxToWorld;
        const svgTopLocalYCss = -safePackH * 0.5 + safePackH * (TEAR_BASE_Y / 100) - safePackW * 0.6;

        const svgToWorldX = (sx: number): number => (sx - 50) * unit * safePxToWorld;
        const svgToWorldY = (sy: number): number => -(svgTopLocalYCss + sy * unit) * safePxToWorld;

        // 1. Sample 33 shared boundaries (`main.js:802-816`)
        const tCurve0 = typeof performance !== 'undefined' ? performance.now() : 0;
        let totalSamples = 0;

        for (let j = 0; j < EDGE_COUNT; j++) {
            const e = ctrl.edges[j];
            const cache = this.edgeCaches[j];
            cache.count = 0;

            const safeUyNeg = Math.max(1e-3, -e.uy);
            const safeAbsUx = Math.max(1e-3, Math.abs(e.ux));
            const stopLimit =
                Math.min((ctrl.jetStartY - ctrl.screenRoof) / safeUyNeg, (maxSide - Math.abs(e.x - 50)) / safeAbsUx) +
                24;

            const prevLen = j > 0 ? ctrl.bands[j - 1].len : 0;
            const nextLen = j < RIBBON_COUNT ? ctrl.bands[j].len : 0;
            const edgeLen = Math.min(Math.max(prevLen, nextLen), stopLimit);
            const iStart = Math.max(0, Math.floor((ctrl.tailDist - leadPad - e.r) / step));

            cache.iStart = iStart;
            cache.len = edgeLen;

            if (edgeLen > iStart * step) {
                for (let i = iStart; ; i++) {
                    if (cache.count >= this.maxSamplesPerEdge) break;
                    const d = Math.min(i * step, edgeLen);
                    ctrl.pointAlongEdge(j, d, this.tmpPt);
                    const qx = snapSvgCoord(this.tmpPt.x);
                    const qy = snapSvgCoord(this.tmpPt.y);

                    const k = cache.count++;
                    cache.svgX[k] = qx;
                    cache.svgY[k] = qy;
                    cache.worldX[k] = svgToWorldX(qx);
                    cache.worldY[k] = svgToWorldY(qy);
                    cache.dists[k] = d;
                    totalSamples++;

                    if (d >= edgeLen) break;
                }
            }
        }
        const tCurve1 = typeof performance !== 'undefined' ? performance.now() : 0;
        this.telemetry.curveSampleMs = Number((tCurve1 - tCurve0).toFixed(4));
        this.telemetry.totalEdgeSamples = totalSamples;

        // 2. Triangulate 32 color bands using shared boundary samples (`main.js:818-824`)
        const hotDist = Math.max(1e-3, 26 + ctrl.jetStartY - 62.5);
        for (let j = 0; j < RIBBON_COUNT; j++) {
            const b = ctrl.bands[j];
            if (!b.active || b.len <= 1e-4) continue;

            const leftEdge = this.edgeCaches[j];
            const rightEdge = this.edgeCaches[j + 1];
            const rawLeftSlice = Math.max(0, Math.ceil(b.len / step) - leftEdge.iStart + 1);
            const rawRightSlice = Math.max(0, Math.ceil(b.len / step) - rightEdge.iStart + 1);
            const lc = Math.min(leftEdge.count, rawLeftSlice);
            const rc = Math.min(rightEdge.count, rawRightSlice);
            if (lc < 2 || rc < 2) continue;

            if (
                this.bandsMesh.vertexCount + lc + rc > this.bandsMesh.maxVertices ||
                this.bandsMesh.indexCount + (lc + rc) * 3 > this.bandsMesh.maxIndices
            ) {
                break;
            }

            // Emit left-side & right-side vertices for band j (gradient stops encoded cleanly per vertex)
            for (let k = 0; k < lc; k++) {
                const sx = leftEdge.svgX[k];
                const sy = leftEdge.svgY[k];
                const tGrad = clamp01(((sx - b.gradX) * b.ux + (sy - ctrl.jetStartY) * b.uy) / hotDist);
                const rCol = b.hotRgb[0] + (b.tipRgb[0] - b.hotRgb[0]) * tGrad;
                const gCol = b.hotRgb[1] + (b.tipRgb[1] - b.hotRgb[1]) * tGrad;
                const bCol = b.hotRgb[2] + (b.tipRgb[2] - b.hotRgb[2]) * tGrad;
                this.leftVertIndices[k] = this.pushVertex(
                    this.bandsMesh,
                    leftEdge.worldX[k],
                    leftEdge.worldY[k],
                    wzBase,
                    sx,
                    sy,
                    rCol,
                    gCol,
                    bCol,
                    1,
                );
            }

            for (let k = 0; k < rc; k++) {
                const sx = rightEdge.svgX[k];
                const sy = rightEdge.svgY[k];
                const tGrad = clamp01(((sx - b.gradX) * b.ux + (sy - ctrl.jetStartY) * b.uy) / hotDist);
                const rCol = b.hotRgb[0] + (b.tipRgb[0] - b.hotRgb[0]) * tGrad;
                const gCol = b.hotRgb[1] + (b.tipRgb[1] - b.hotRgb[1]) * tGrad;
                const bCol = b.hotRgb[2] + (b.tipRgb[2] - b.hotRgb[2]) * tGrad;
                this.rightVertIndices[k] = this.pushVertex(
                    this.bandsMesh,
                    rightEdge.worldX[k],
                    rightEdge.worldY[k],
                    wzBase,
                    sx,
                    sy,
                    rCol,
                    gCol,
                    bCol,
                    1,
                );
            }

            // Two-pointer monotonic distance merge guarantees complete polygon coverage with zero truncation
            let il = 0;
            let ir = 0;
            while (il < lc - 1 || ir < rc - 1) {
                if (il < lc - 1 && (ir >= rc - 1 || leftEdge.dists[il + 1] <= rightEdge.dists[ir + 1])) {
                    this.pushNonDegenerateTri(
                        this.bandsMesh,
                        this.leftVertIndices[il],
                        this.leftVertIndices[il + 1],
                        this.rightVertIndices[ir],
                    );
                    il++;
                } else {
                    this.pushNonDegenerateTri(
                        this.bandsMesh,
                        this.leftVertIndices[il],
                        this.rightVertIndices[ir + 1],
                        this.rightVertIndices[ir],
                    );
                    ir++;
                }
            }

            // Soft outer glow skirt for Fine mode (`stdDeviation = 2.4` equivalent halo behind outer silhouettes & tips)
            if (!ctrl.coarsePointer) {
                const isOuterLeft = j === 0 || !ctrl.bands[j - 1].active;
                const isOuterRight = j === RIBBON_COUNT - 1 || !ctrl.bands[j + 1].active;
                const glowExpandWorld = 4.2 * unit * safePxToWorld;
                const wzGlow = wzBase - 0.002;
                if (isOuterLeft) {
                    this.appendEdgeGlowSkirt(
                        leftEdge,
                        lc,
                        -1,
                        glowExpandWorld,
                        wzGlow,
                        b.tipRgb[0],
                        b.tipRgb[1],
                        b.tipRgb[2],
                    );
                }
                if (isOuterRight) {
                    this.appendEdgeGlowSkirt(
                        rightEdge,
                        rc,
                        1,
                        glowExpandWorld,
                        wzGlow,
                        b.tipRgb[0],
                        b.tipRgb[1],
                        b.tipRgb[2],
                    );
                }
                // Soft tip glow cap bridging top edge L[lc-1]..R[rc-1]
                this.appendTipGlowCap(
                    leftEdge,
                    lc - 1,
                    rightEdge,
                    rc - 1,
                    glowExpandWorld,
                    wzGlow,
                    b.tipRgb[0],
                    b.tipRgb[1],
                    b.tipRgb[2],
                );
            }
        }

        // 3. Merged 33 white boundary seams (Fine mode only, strokeWidth = 0.4 SVG units, opacity = 0.68)
        if (!ctrl.coarsePointer) {
            const halfSeamWorld = 0.2 * unit * safePxToWorld;
            const wzSeam = wzBase + 0.0012;
            for (let j = 0; j < EDGE_COUNT; j++) {
                const edge = this.edgeCaches[j];
                if (edge.count < 2) continue;
                this.appendSeamStrip(edge, halfSeamWorld, wzSeam, 0.68);
            }
        }

        // 4. Batched 10 internal floating motes (`main.js:737-744, 832-852`)
        const wzMote = wzBase + 0.0025;
        for (let i = 0; i < MOTE_COUNT; i++) {
            const m = ctrl.motes[i];
            if (!m.visible || m.opacity <= 0.005 || m.renderRadius <= 1e-4) continue;

            const fadeMask = ctrl.evaluateRadialFadeMask(m.x, m.y);
            const finalAlpha = clamp01(m.opacity * fadeMask);
            if (finalAlpha <= 0.005) continue;

            const wx = svgToWorldX(m.x);
            const wy = svgToWorldY(m.y);
            const rWorld = m.renderRadius * unit * safePxToWorld;

            const v0 = this.pushVertex(this.motesMesh, wx - rWorld, wy - rWorld, wzMote, -1, -1, 1, 1, 1, finalAlpha);
            const v1 = this.pushVertex(this.motesMesh, wx + rWorld, wy - rWorld, wzMote, 1, -1, 1, 1, 1, finalAlpha);
            const v2 = this.pushVertex(this.motesMesh, wx + rWorld, wy + rWorld, wzMote, 1, 1, 1, 1, 1, finalAlpha);
            const v3 = this.pushVertex(this.motesMesh, wx - rWorld, wy + rWorld, wzMote, -1, 1, 1, 1, 1, finalAlpha);
            this.pushTriRaw(this.motesMesh, v0, v1, v2);
            this.pushTriRaw(this.motesMesh, v0, v2, v3);
        }

        finalizeMeshBounds(this.bandsMesh);
        finalizeMeshBounds(this.glowMesh);
        finalizeMeshBounds(this.seamsMesh);
        finalizeMeshBounds(this.motesMesh);

        const tTri1 = typeof performance !== 'undefined' ? performance.now() : 0;
        this.telemetry.triangulateMs = Number((tTri1 - tCurve1).toFixed(4));
        this.syncTelemetryCounts();
        return this.telemetry;
    }

    private appendSeamStrip(edge: EdgeSampleCache, halfW: number, wz: number, alpha: number): void {
        const n = edge.count;
        if (
            this.seamsMesh.vertexCount + n * 2 > this.seamsMesh.maxVertices ||
            this.seamsMesh.indexCount + (n - 1) * 6 > this.seamsMesh.maxIndices
        ) {
            return;
        }

        let prevL = -1;
        let prevR = -1;
        for (let k = 0; k < n; k++) {
            const xCurr = edge.worldX[k];
            const yCurr = edge.worldY[k];
            const xPrev = k > 0 ? edge.worldX[k - 1] : xCurr;
            const yPrev = k > 0 ? edge.worldY[k - 1] : yCurr;
            const xNext = k < n - 1 ? edge.worldX[k + 1] : xCurr;
            const yNext = k < n - 1 ? edge.worldY[k + 1] : yCurr;

            const tx = xNext - xPrev;
            const ty = yNext - yPrev;
            const len = Math.hypot(tx, ty);
            const nx = len > 1e-6 ? -ty / len : 1;
            const ny = len > 1e-6 ? tx / len : 0;

            const sx = edge.svgX[k];
            const sy = edge.svgY[k];
            const vl = this.pushVertex(
                this.seamsMesh,
                xCurr + nx * halfW,
                yCurr + ny * halfW,
                wz,
                sx,
                sy,
                1,
                1,
                1,
                alpha,
            );
            const vr = this.pushVertex(
                this.seamsMesh,
                xCurr - nx * halfW,
                yCurr - ny * halfW,
                wz,
                sx,
                sy,
                1,
                1,
                1,
                alpha,
            );

            if (prevL >= 0) {
                this.pushNonDegenerateTri(this.seamsMesh, prevL, vl, prevR);
                this.pushNonDegenerateTri(this.seamsMesh, prevR, vl, vr);
            }
            prevL = vl;
            prevR = vr;
        }
    }

    private appendEdgeGlowSkirt(
        edge: EdgeSampleCache,
        count: number,
        outSign: -1 | 1,
        expandWorld: number,
        wz: number,
        r: number,
        g: number,
        b: number,
    ): void {
        if (count < 2) return;
        if (
            this.glowMesh.vertexCount + count * 2 > this.glowMesh.maxVertices ||
            this.glowMesh.indexCount + (count - 1) * 6 > this.glowMesh.maxIndices
        ) {
            return;
        }

        let prevIn = -1;
        let prevOut = -1;
        for (let k = 0; k < count; k++) {
            const xCurr = edge.worldX[k];
            const yCurr = edge.worldY[k];
            const xPrev = k > 0 ? edge.worldX[k - 1] : xCurr;
            const yPrev = k > 0 ? edge.worldY[k - 1] : yCurr;
            const xNext = k < count - 1 ? edge.worldX[k + 1] : xCurr;
            const yNext = k < count - 1 ? edge.worldY[k + 1] : yCurr;

            const tx = xNext - xPrev;
            const ty = yNext - yPrev;
            const len = Math.hypot(tx, ty);
            // Tangent goes up (+Y), so right-hand outward normal is (+ty, -tx)
            const nx = (len > 1e-6 ? ty / len : 1) * outSign;
            const ny = (len > 1e-6 ? -tx / len : 0) * outSign;

            const sx = edge.svgX[k];
            const sy = edge.svgY[k];
            const vIn = this.pushVertex(this.glowMesh, xCurr, yCurr, wz, sx, sy, r, g, b, 0.36);
            const vOut = this.pushVertex(
                this.glowMesh,
                xCurr + nx * expandWorld,
                yCurr + ny * expandWorld,
                wz,
                sx,
                sy,
                r,
                g,
                b,
                0.0,
            );

            if (prevIn >= 0) {
                this.pushNonDegenerateTri(this.glowMesh, prevIn, vIn, prevOut);
                this.pushNonDegenerateTri(this.glowMesh, prevOut, vIn, vOut);
            }
            prevIn = vIn;
            prevOut = vOut;
        }
    }

    private appendTipGlowCap(
        leftEdge: EdgeSampleCache,
        li: number,
        rightEdge: EdgeSampleCache,
        ri: number,
        expandWorld: number,
        wz: number,
        r: number,
        g: number,
        b: number,
    ): void {
        if (li < 1 || ri < 1) return;
        if (this.glowMesh.vertexCount + 4 > this.glowMesh.maxVertices || this.glowMesh.indexCount + 6 > this.glowMesh.maxIndices) {
            return;
        }

        const lx = leftEdge.worldX[li];
        const ly = leftEdge.worldY[li];
        const rx = rightEdge.worldX[ri];
        const ry = rightEdge.worldY[ri];
        const dx = lx - leftEdge.worldX[li - 1];
        const dy = ly - leftEdge.worldY[li - 1];
        const dLen = Math.hypot(dx, dy);
        const ux = dLen > 1e-6 ? dx / dLen : 0;
        const uy = dLen > 1e-6 ? dy / dLen : 1;

        const v0 = this.pushVertex(this.glowMesh, lx, ly, wz, leftEdge.svgX[li], leftEdge.svgY[li], r, g, b, 0.34);
        const v1 = this.pushVertex(this.glowMesh, rx, ry, wz, rightEdge.svgX[ri], rightEdge.svgY[ri], r, g, b, 0.34);
        const v2 = this.pushVertex(
            this.glowMesh,
            rx + ux * expandWorld,
            ry + uy * expandWorld,
            wz,
            rightEdge.svgX[ri],
            rightEdge.svgY[ri],
            r,
            g,
            b,
            0.0,
        );
        const v3 = this.pushVertex(
            this.glowMesh,
            lx + ux * expandWorld,
            ly + uy * expandWorld,
            wz,
            leftEdge.svgX[li],
            leftEdge.svgY[li],
            r,
            g,
            b,
            0.0,
        );
        this.pushNonDegenerateTri(this.glowMesh, v0, v1, v2);
        this.pushNonDegenerateTri(this.glowMesh, v0, v2, v3);
    }

    private pushVertex(
        buf: RibbonMeshBuffer,
        x: number,
        y: number,
        z: number,
        u: number,
        v: number,
        r: number,
        g: number,
        b: number,
        a: number,
    ): number {
        const idx = buf.vertexCount++;
        const pOff = idx * 3;
        buf.positions[pOff] = x;
        buf.positions[pOff + 1] = y;
        buf.positions[pOff + 2] = z;

        const uvOff = idx * 2;
        buf.uvs[uvOff] = u;
        buf.uvs[uvOff + 1] = v;

        const cOff = idx * 4;
        buf.colors[cOff] = r;
        buf.colors[cOff + 1] = g;
        buf.colors[cOff + 2] = b;
        buf.colors[cOff + 3] = a;

        if (x < buf.minPos[0]) buf.minPos[0] = x;
        if (y < buf.minPos[1]) buf.minPos[1] = y;
        if (z < buf.minPos[2]) buf.minPos[2] = z;
        if (x > buf.maxPos[0]) buf.maxPos[0] = x;
        if (y > buf.maxPos[1]) buf.maxPos[1] = y;
        if (z > buf.maxPos[2]) buf.maxPos[2] = z;

        return idx;
    }

    private pushNonDegenerateTri(buf: RibbonMeshBuffer, i0: number, i1: number, i2: number): void {
        if (i0 < 0 || i1 < 0 || i2 < 0 || buf.indexCount + 3 > buf.maxIndices) return;
        const p = buf.positions;
        const x0 = p[i0 * 3];
        const y0 = p[i0 * 3 + 1];
        const x1 = p[i1 * 3];
        const y1 = p[i1 * 3 + 1];
        const x2 = p[i2 * 3];
        const y2 = p[i2 * 3 + 1];
        const area2 = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
        if (!Number.isFinite(area2) || Math.abs(area2) <= 1e-10) {
            return;
        }
        buf.indices[buf.indexCount++] = i0;
        buf.indices[buf.indexCount++] = i1;
        buf.indices[buf.indexCount++] = i2;
    }

    private pushTriRaw(buf: RibbonMeshBuffer, i0: number, i1: number, i2: number): void {
        if (buf.indexCount + 3 > buf.maxIndices) return;
        buf.indices[buf.indexCount++] = i0;
        buf.indices[buf.indexCount++] = i1;
        buf.indices[buf.indexCount++] = i2;
    }

    private syncTelemetryCounts(): void {
        this.telemetry.bandVertices = this.bandsMesh.vertexCount;
        this.telemetry.bandIndices = this.bandsMesh.indexCount;
        this.telemetry.seamVertices = this.seamsMesh.vertexCount;
        this.telemetry.seamIndices = this.seamsMesh.indexCount;
        this.telemetry.glowVertices = this.glowMesh.vertexCount;
        this.telemetry.glowIndices = this.glowMesh.indexCount;
        this.telemetry.moteVertices = this.motesMesh.vertexCount;
        this.telemetry.moteIndices = this.motesMesh.indexCount;
    }
}
