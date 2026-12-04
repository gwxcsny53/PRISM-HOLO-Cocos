/**
 * Pure TypeScript pre-allocated batch geometry builder for PRISM-S2.4.2:
 * triangulates 3 distinct screen-space ortho batches:
 *   1. Shock Rings (smooth 64-segment circular strips with 1.25px AA feather)
 *   2. 4-Point Star Sparks (per-spark scaled & rotated quads with analytic SDF UVs)
 *   3. 3D Tumbling Confetti (3 shapes encoded in `z`, signed foreshortening 2x2 matrix)
 *
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

import { UINT16_MAX_INDEX } from '../pack/PackGeometry';
import { type OpeningParticleController } from './OpeningParticleController';
import {
    type ConfettiScreenMatrix,
    clamp,
    computeConfettiTumbleTransform,
} from './ParticleProjection';

export const RING_SEGMENTS = 64;
export const RING_AA_PAD_CSS = 1.25;
export const SPARK_QUAD_EXTENT_CSS = 8.4;
export const CONFETTI_QUAD_EXTENT_CSS = 7.4;
export const MIN_CONFETTI_FORESHORTEN = 0.025;

export interface ParticleMeshBuffer {
    readonly positions: Float32Array;
    readonly uvs: Float32Array;
    readonly colors: Float32Array;
    readonly indices: Uint16Array;
    readonly maxVertices: number;
    readonly maxIndices: number;
    vertexCount: number;
    indexCount: number;
    readonly minPos: [number, number, number];
    readonly maxPos: [number, number, number];
}

export interface ParticleBatchConfig {
    viewportWidthCss: number;
    viewportHeightCss: number;
    originOffsetX?: number;
    originOffsetY?: number;
    ringsEnabled?: boolean;
    sparksEnabled?: boolean;
    confettiEnabled?: boolean;
}

export interface ParticleGeometryTelemetry {
    geometryCpuMs: number;
    ringVertices: number;
    ringIndices: number;
    sparkVertices: number;
    sparkIndices: number;
    confettiVertices: number;
    confettiIndices: number;
    totalVertices: number;
    totalIndices: number;
}

function createParticleMeshBuffer(maxVertices: number, maxIndices: number): ParticleMeshBuffer {
    const safeVerts = Math.min(UINT16_MAX_INDEX + 1, Math.max(16, maxVertices));
    return {
        positions: new Float32Array(safeVerts * 3),
        uvs: new Float32Array(safeVerts * 2),
        colors: new Float32Array(safeVerts * 4),
        indices: new Uint16Array(Math.max(24, maxIndices)),
        maxVertices: safeVerts,
        maxIndices: Math.max(24, maxIndices),
        vertexCount: 0,
        indexCount: 0,
        minPos: [0, 0, 0],
        maxPos: [0, 0, 0],
    };
}

function resetMeshBuffer(buf: ParticleMeshBuffer): void {
    buf.vertexCount = 0;
    buf.indexCount = 0;
    buf.minPos[0] = Number.POSITIVE_INFINITY;
    buf.minPos[1] = Number.POSITIVE_INFINITY;
    buf.minPos[2] = Number.POSITIVE_INFINITY;
    buf.maxPos[0] = Number.NEGATIVE_INFINITY;
    buf.maxPos[1] = Number.NEGATIVE_INFINITY;
    buf.maxPos[2] = Number.NEGATIVE_INFINITY;
}

function finalizeBounds(buf: ParticleMeshBuffer): void {
    if (buf.vertexCount === 0 || buf.indexCount === 0) {
        buf.minPos[0] = 0;
        buf.minPos[1] = 0;
        buf.minPos[2] = 0;
        buf.maxPos[0] = 0;
        buf.maxPos[1] = 0;
        buf.maxPos[2] = 0;
    }
}

export class ParticleBatchGeometryBuilder {
    public readonly ringsMesh: ParticleMeshBuffer;
    public readonly sparksMesh: ParticleMeshBuffer;
    public readonly confettiMesh: ParticleMeshBuffer;

    public readonly telemetry: ParticleGeometryTelemetry = {
        geometryCpuMs: 0,
        ringVertices: 0,
        ringIndices: 0,
        sparkVertices: 0,
        sparkIndices: 0,
        confettiVertices: 0,
        confettiIndices: 0,
        totalVertices: 0,
        totalIndices: 0,
    };

    private readonly ringCos = new Float32Array(RING_SEGMENTS);
    private readonly ringSin = new Float32Array(RING_SEGMENTS);
    private readonly tumbleScratch: ConfettiScreenMatrix = {
        screenX: 0,
        screenY: 0,
        persp: 1,
        k: 1,
        cr: 1,
        sr: 0,
        foreshorten: 1,
    };

    constructor(maxRings = 64, maxSparks = 1024, maxConfetti = 520) {
        // 64 segments = 128 verts, 384 indices per ring
        this.ringsMesh = createParticleMeshBuffer(maxRings * RING_SEGMENTS * 2, maxRings * RING_SEGMENTS * 6);
        this.sparksMesh = createParticleMeshBuffer(maxSparks * 4, maxSparks * 6);
        this.confettiMesh = createParticleMeshBuffer(maxConfetti * 4, maxConfetti * 6);

        for (let i = 0; i < RING_SEGMENTS; i++) {
            const a = (i / RING_SEGMENTS) * Math.PI * 2;
            this.ringCos[i] = Math.cos(a);
            this.ringSin[i] = Math.sin(a);
        }
    }

    public build(ctrl: OpeningParticleController, cfg: ParticleBatchConfig): ParticleGeometryTelemetry {
        const t0 = typeof performance !== 'undefined' ? performance.now() : 0;

        resetMeshBuffer(this.ringsMesh);
        resetMeshBuffer(this.sparksMesh);
        resetMeshBuffer(this.confettiMesh);

        const vw = Math.max(120, cfg.viewportWidthCss);
        const vh = Math.max(120, cfg.viewportHeightCss);
        const ox = cfg.originOffsetX ?? 0;
        const oy = cfg.originOffsetY ?? 0;
        const halfVw = vw * 0.5;
        const halfVh = vh * 0.5;

        if (cfg.ringsEnabled !== false) {
            this.buildRings(ctrl, halfVw, halfVh);
        }
        if (cfg.sparksEnabled !== false) {
            this.buildSparks(ctrl, halfVw, halfVh);
        }
        if (cfg.confettiEnabled !== false) {
            this.buildConfetti(ctrl, vw, vh, halfVw, halfVh, ox, oy);
        }

        finalizeBounds(this.ringsMesh);
        finalizeBounds(this.sparksMesh);
        finalizeBounds(this.confettiMesh);

        const t1 = typeof performance !== 'undefined' ? performance.now() : 0;
        this.telemetry.geometryCpuMs = Number((t1 - t0).toFixed(4));
        this.telemetry.ringVertices = this.ringsMesh.vertexCount;
        this.telemetry.ringIndices = this.ringsMesh.indexCount;
        this.telemetry.sparkVertices = this.sparksMesh.vertexCount;
        this.telemetry.sparkIndices = this.sparksMesh.indexCount;
        this.telemetry.confettiVertices = this.confettiMesh.vertexCount;
        this.telemetry.confettiIndices = this.confettiMesh.indexCount;
        this.telemetry.totalVertices =
            this.ringsMesh.vertexCount + this.sparksMesh.vertexCount + this.confettiMesh.vertexCount;
        this.telemetry.totalIndices =
            this.ringsMesh.indexCount + this.sparksMesh.indexCount + this.confettiMesh.indexCount;

        return this.telemetry;
    }

    private buildRings(ctrl: OpeningParticleController, halfVw: number, halfVh: number): void {
        const buf = this.ringsMesh;
        for (let i = 0; i < ctrl.rings.length; i++) {
            const ring = ctrl.rings[i];
            if (!ring.active || ring.age < 0) continue;
            const u = clamp(ring.age / ring.life, 0, 1);
            if (u >= 1) continue;

            if (
                buf.vertexCount + RING_SEGMENTS * 2 > buf.maxVertices ||
                buf.indexCount + RING_SEGMENTS * 6 > buf.maxIndices
            ) {
                break;
            }

            const ease = 1 - Math.pow(1 - u, 3);
            const r = ring.r0 + (ring.r1 - ring.r0) * ease;
            const lineWidth = Math.max(0.5, ring.width * (1 - u * 0.7));
            const alpha = Math.pow(1 - u, 1.6) * 0.9;
            if (alpha < 0.004 || !Number.isFinite(r)) continue;

            const halfStroke = lineWidth * 0.5;
            const halfOuter = halfStroke + RING_AA_PAD_CSS;
            const innerR = Math.max(0.25, r - halfOuter);
            const outerR = r + halfOuter;
            const coreRatio = halfStroke / halfOuter;

            const cx = ring.x - halfVw;
            const cy = halfVh - ring.y;
            const baseVert = buf.vertexCount;

            for (let s = 0; s < RING_SEGMENTS; s++) {
                const c = this.ringCos[s];
                const sn = this.ringSin[s];
                this.pushVertex(buf, cx + c * innerR, cy - sn * innerR, -20, coreRatio, -1, ring.rgb[0], ring.rgb[1], ring.rgb[2], alpha);
                this.pushVertex(buf, cx + c * outerR, cy - sn * outerR, -20, coreRatio, 1, ring.rgb[0], ring.rgb[1], ring.rgb[2], alpha);
            }

            for (let s = 0; s < RING_SEGMENTS; s++) {
                const nextS = (s + 1) % RING_SEGMENTS;
                const i0 = baseVert + s * 2;
                const o0 = i0 + 1;
                const i1 = baseVert + nextS * 2;
                const o1 = i1 + 1;
                this.pushTri(buf, i0, o0, o1);
                this.pushTri(buf, i0, o1, i1);
            }
        }
    }

    private buildSparks(ctrl: OpeningParticleController, halfVw: number, halfVh: number): void {
        const buf = this.sparksMesh;
        const ext = SPARK_QUAD_EXTENT_CSS;

        for (let i = 0; i < ctrl.sparks.length; i++) {
            const sp = ctrl.sparks[i];
            if (!sp.active) continue;
            const u = clamp(sp.age / sp.life, 0, 1);
            if (u >= 1) continue;

            if (buf.vertexCount + 4 > buf.maxVertices || buf.indexCount + 6 > buf.maxIndices) {
                break;
            }

            const k = sp.scale * (1 - u * 0.65);
            const alpha = Math.pow(1 - u, 1.25);
            if (k < 0.03 || alpha < 0.004) continue;

            const cr = Math.cos(sp.rot);
            const sr = Math.sin(sp.rot);
            const cx = sp.x - halfVw;
            const cy = halfVh - sp.y;
            const aaLocal = clamp(0.85 / Math.max(0.15, k), 0.25, 3.0);
            // Encode screen-pixel AA width cleanly inside particle Z layer (`-10`) without needing `fwidth`
            const zMeta = -10.0 + aaLocal * 0.1;

            const baseV = buf.vertexCount;
            this.emitSparkCorner(buf, cx, cy, zMeta, k, cr, sr, -ext, -ext, sp.rgb, alpha);
            this.emitSparkCorner(buf, cx, cy, zMeta, k, cr, sr, ext, -ext, sp.rgb, alpha);
            this.emitSparkCorner(buf, cx, cy, zMeta, k, cr, sr, ext, ext, sp.rgb, alpha);
            this.emitSparkCorner(buf, cx, cy, zMeta, k, cr, sr, -ext, ext, sp.rgb, alpha);

            this.pushTri(buf, baseV, baseV + 1, baseV + 2);
            this.pushTri(buf, baseV, baseV + 2, baseV + 3);
        }
    }

    private buildConfetti(
        ctrl: OpeningParticleController,
        vw: number,
        vh: number,
        halfVw: number,
        halfVh: number,
        ox: number,
        oy: number,
    ): void {
        const buf = this.confettiMesh;
        const ext = CONFETTI_QUAD_EXTENT_CSS;

        for (let i = 0; i < ctrl.confetti.length; i++) {
            const b = ctrl.confetti[i];
            if (!b.active || !b.launched || b.insidePouch || b.age < 0) continue;

            if (buf.vertexCount + 4 > buf.maxVertices || buf.indexCount + 6 > buf.maxIndices) {
                break;
            }

            const mat = computeConfettiTumbleTransform(
                b.x,
                b.y,
                b.z,
                b.scale,
                b.rot,
                b.rot0,
                vw,
                vh,
                this.tumbleScratch,
                ox,
                oy,
            );
            // Guard singular edge-on tumble (`foreshorten ≈ 0`) while keeping signed back-face flip!
            if (Math.abs(mat.foreshorten) < MIN_CONFETTI_FORESHORTEN || Math.abs(mat.k) < 0.04) {
                continue;
            }

            const cx = mat.screenX - halfVw;
            const cy = halfVh - mat.screenY;
            const aaLocal = clamp(0.85 / Math.max(0.2, Math.abs(mat.k)), 0.2, 2.5);
            // Encode `shapeIdx * 10 + aaLocal` inside z ∈ [0.2, 22.5] (camera near=1..far=2000 @ z=1000)
            const zMeta = b.shapeIdx * 10.0 + aaLocal;

            const baseV = buf.vertexCount;
            this.emitConfettiCorner(buf, cx, cy, zMeta, mat, -ext, -ext, b.rgb);
            this.emitConfettiCorner(buf, cx, cy, zMeta, mat, ext, -ext, b.rgb);
            this.emitConfettiCorner(buf, cx, cy, zMeta, mat, ext, ext, b.rgb);
            this.emitConfettiCorner(buf, cx, cy, zMeta, mat, -ext, ext, b.rgb);

            // Preserve consistent front winding even when foreshorten flips negative (`FX-09.1`)
            if (mat.foreshorten > 0) {
                this.pushTri(buf, baseV, baseV + 1, baseV + 2);
                this.pushTri(buf, baseV, baseV + 2, baseV + 3);
            } else {
                this.pushTri(buf, baseV, baseV + 2, baseV + 1);
                this.pushTri(buf, baseV, baseV + 3, baseV + 2);
            }
        }
    }

    private emitSparkCorner(
        buf: ParticleMeshBuffer,
        cx: number,
        cy: number,
        zMeta: number,
        k: number,
        cr: number,
        sr: number,
        lx: number,
        ly: number,
        rgb: readonly [number, number, number],
        alpha: number,
    ): void {
        const dxScreen = k * (cr * lx - sr * ly);
        const dyScreen = k * (sr * lx + cr * ly);
        this.pushVertex(buf, cx + dxScreen, cy - dyScreen, zMeta, lx, ly, rgb[0], rgb[1], rgb[2], alpha);
    }

    private emitConfettiCorner(
        buf: ParticleMeshBuffer,
        cx: number,
        cy: number,
        zMeta: number,
        mat: ConfettiScreenMatrix,
        lx: number,
        ly: number,
        rgb: readonly [number, number, number],
    ): void {
        const dxScreen = mat.k * (mat.cr * lx - mat.sr * mat.foreshorten * ly);
        const dyScreen = mat.k * (mat.sr * lx + mat.cr * mat.foreshorten * ly);
        this.pushVertex(buf, cx + dxScreen, cy - dyScreen, zMeta, lx, ly, rgb[0], rgb[1], rgb[2], 1.0);
    }

    private pushVertex(
        buf: ParticleMeshBuffer,
        px: number,
        py: number,
        pz: number,
        u: number,
        v: number,
        r: number,
        g: number,
        b: number,
        a: number,
    ): void {
        const idx = buf.vertexCount++;
        const pOff = idx * 3;
        buf.positions[pOff] = px;
        buf.positions[pOff + 1] = py;
        buf.positions[pOff + 2] = pz;

        const uOff = idx * 2;
        buf.uvs[uOff] = u;
        buf.uvs[uOff + 1] = v;

        const cOff = idx * 4;
        buf.colors[cOff] = r;
        buf.colors[cOff + 1] = g;
        buf.colors[cOff + 2] = b;
        buf.colors[cOff + 3] = a;

        if (px < buf.minPos[0]) buf.minPos[0] = px;
        if (py < buf.minPos[1]) buf.minPos[1] = py;
        if (pz < buf.minPos[2]) buf.minPos[2] = pz;
        if (px > buf.maxPos[0]) buf.maxPos[0] = px;
        if (py > buf.maxPos[1]) buf.maxPos[1] = py;
        if (pz > buf.maxPos[2]) buf.maxPos[2] = pz;
    }

    private pushTri(buf: ParticleMeshBuffer, i0: number, i1: number, i2: number): void {
        const o = buf.indexCount;
        buf.indices[o] = i0;
        buf.indices[o + 1] = i1;
        buf.indices[o + 2] = i2;
        buf.indexCount = o + 3;
    }
}
