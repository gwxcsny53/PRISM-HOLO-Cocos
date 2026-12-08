/**
 * Pure TypeScript core state machine for the 32 rainbow ribbons & 10 internal motes
 * emitted from the torn pouch mouth (`PRISM-S2.4.1`).
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\main.js:539, 559, 658-853, 1660-1754, 1969-1979, 2065-2201`.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import { SpringValue, stepSprings } from '../pack/SpringValue';
import { TEAR_BASE_Y, TEAR_MAX_Y, type TearDirection } from '../pack/TearGeometry';

export const RAINBOW_PALETTE: readonly string[] = [
    '#ff3d6e',
    '#ff8a3d',
    '#ffd34d',
    '#4fd9a0',
    '#4fb2ff',
    '#8b6cff',
    '#ff5cc8',
];

export const RIBBON_COUNT = 32;
export const EDGE_COUNT = RIBBON_COUNT + 1; // 33
export const JET_ORIGIN_Y = 107.5;
export const JET_SPAN = 1500;
export const JET_TIP = 36;
export const JET_STEP_FINE = 2.5;
export const JET_STEP_COARSE = 3.5;
export const MOTE_COUNT = 10;

export type RibbonStageState = 'enter' | 'idle' | 'open' | 'spread';

export interface RibbonEdgeSpec {
    readonly index: number;
    ox: number;
    x: number;
    ux: number;
    uy: number;
    phase: number;
    r: number;
}

export interface RibbonBandState {
    readonly index: number;
    midX: number;
    gradX: number;
    r: number;
    ux: number;
    uy: number;
    maxLen: number;
    colorHex: string;
    hotColorHex: string;
    tipRgb: [number, number, number];
    hotRgb: [number, number, number];
    active: boolean;
    len: number;
    readonly growth: SpringValue;
}

export interface RibbonMoteState {
    readonly index: number;
    bandIdx: number;
    u: number;
    v: number;
    speed: number;
    radius: number;
    x: number;
    y: number;
    renderRadius: number;
    opacity: number;
    visible: boolean;
}

export interface RibbonFrozenAnchor {
    xCss: number;
    yCss: number;
    rxDeg: number;
    ryDeg: number;
    rzDeg: number;
    sq: number;
    scaleX: number;
    scaleY: number;
    frozen: boolean;
}

export interface RibbonBoundsBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface RibbonJetStepInput {
    dt: number;
    stageState: RibbonStageState;
    progress: number;
    deltaProgress: number;
    direction: TearDirection;
    justBurst: boolean;
    packFalling: boolean;
    packPoseXCss: number;
    packPoseYCss: number;
    packPoseRxDeg: number;
    packPoseRyDeg: number;
    packPoseRzDeg: number;
    packSqueeze: number;
    viewportWidthCss: number;
    viewportHeightCss: number;
    packWidthCss: number;
    packHeightCss: number;
    reducedMotion: boolean;
    coarsePointer: boolean;
}

export interface RibbonJetMetrics {
    viewportWidthCss: number;
    viewportHeightCss: number;
    packWidthCss: number;
    packHeightCss: number;
}

export interface RibbonPoint2D {
    x: number;
    y: number;
}

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

function clamp01(v: number): number {
    return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Exact `lightenHex` (`src/main.js:677-681`):
 * rounds each RGB channel independently toward 255 by `ratio`.
 */
export function lightenHex(hex: string, ratio: number): string {
    const clean = hex.startsWith('#') ? hex.slice(1) : hex;
    let out = '#';
    for (let i = 0; i < 6; i += 2) {
        const ch = parseInt(clean.slice(i, i + 2), 16);
        const lit = Math.round(ch * (1 - ratio) + 255 * ratio);
        out += clamp(lit, 0, 255).toString(16).padStart(2, '0');
    }
    return out;
}

export function hexToRgb01(hex: string): [number, number, number] {
    const clean = hex.startsWith('#') ? hex.slice(1) : hex;
    return [
        parseInt(clean.slice(0, 2), 16) / 255,
        parseInt(clean.slice(2, 4), 16) / 255,
        parseInt(clean.slice(4, 6), 16) / 255,
    ];
}

export function snapSvgCoord(n: number): number {
    return Math.round(n * 20) / 20;
}

export class RibbonJetController {
    public readonly edges: RibbonEdgeSpec[] = [];
    public readonly bands: RibbonBandState[] = [];
    public readonly motes: RibbonMoteState[] = [];
    public readonly jetGlowSpring = new SpringValue(0, 0.5, 0);

    public colorOffset = 0;
    public jetStartY = 62.5;
    public jetRadius0 = 45;
    public jetReach = 0;
    public farDist = 0;
    public tailDist = 40;
    public waveCarry = 0;
    public screenRoof = -40;
    public sway = 0;
    public animT = 0;
    public jetDrained = false;
    public clockSec = 0;
    public openedAtSec = 0;
    public burstClockRecorded = false;
    public reducedMotion = false;
    public coarsePointer = false;
    public activeBandCount = 0;
    public shouldRender = false;
    public glowAlpha = 0;
    public readonly fadeStops: [number, number, number, number] = [0, 0, 0, 0];
    public readonly clipBbox: RibbonBoundsBox = { x: -120, y: -50, width: 340, height: 140 };
    public readonly frozenAnchor: RibbonFrozenAnchor = {
        xCss: 0,
        yCss: 0,
        rxDeg: 0,
        ryDeg: 0,
        rzDeg: 0,
        sq: 0,
        scaleX: 1,
        scaleY: 1,
        frozen: false,
    };

    private readonly rng: () => number;
    private palette: readonly string[] = RAINBOW_PALETTE;
    private readonly springPool: SpringValue[] = [];
    private readonly activeIndicesScratch: number[] = [];
    private readonly tmpPtA: RibbonPoint2D = { x: 0, y: 0 };
    private readonly tmpPtB: RibbonPoint2D = { x: 0, y: 0 };

    constructor(rng: () => number = Math.random) {
        this.rng = rng;

        for (let j = 0; j < EDGE_COUNT; j++) {
            this.edges.push({
                index: j,
                ox: 3 + (94 * j) / RIBBON_COUNT,
                x: 50,
                ux: 0,
                uy: -1,
                phase: 0,
                r: 45,
            });
        }

        this.springPool.push(this.jetGlowSpring);
        for (let j = 0; j < RIBBON_COUNT; j++) {
            const growth = new SpringValue(0, 0.4, 0.3);
            this.springPool.push(growth);
            this.bands.push({
                index: j,
                midX: 0,
                gradX: 0,
                r: 45,
                ux: 0,
                uy: -1,
                maxLen: 0,
                colorHex: RAINBOW_PALETTE[j % 7],
                hotColorHex: lightenHex(RAINBOW_PALETTE[j % 7], 0.7),
                tipRgb: hexToRgb01(RAINBOW_PALETTE[j % 7]),
                hotRgb: hexToRgb01(lightenHex(RAINBOW_PALETTE[j % 7], 0.7)),
                active: false,
                len: 0,
                growth,
            });
        }

        for (let i = 0; i < MOTE_COUNT; i++) {
            this.motes.push({
                index: i,
                bandIdx: -1,
                u: 0,
                v: 0.5,
                speed: 0.4,
                radius: 2.2,
                x: 0,
                y: 0,
                renderRadius: 0,
                opacity: 0,
                visible: false,
            });
        }
    }

    private randRange(min: number, max: number): number {
        return min + (max - min) * this.rng();
    }

    public setPalette(palette?: readonly string[]): void {
        this.palette = palette && palette.length > 0 ? [...palette] : RAINBOW_PALETTE;
        const palLen = this.palette.length;
        for (let j = 0; j < this.bands.length; j++) {
            const b = this.bands[j];
            const colorHex = this.palette[(j + this.colorOffset) % palLen];
            const hotColorHex = lightenHex(colorHex, 0.7);
            b.colorHex = colorHex;
            b.hotColorHex = hotColorHex;
            b.tipRgb = hexToRgb01(colorHex);
            b.hotRgb = hexToRgb01(hotColorHex);
        }
    }

    public getPalette(): readonly string[] {
        return this.palette;
    }

    /**
     * Full per-pack reset (`initLightJet` + `newPack` reset, `main.js:683-747, 1660-1684`).
     * Re-randomizes colorOffset, edge angle jitter, edge phases, and mote seeds.
     */
    public resetForNewPack(metrics: RibbonJetMetrics, reducedMotion = false, coarsePointer = false): void {
        this.reducedMotion = reducedMotion;
        this.coarsePointer = coarsePointer;

        const safePackW = Math.max(24, Number.isFinite(metrics.packWidthCss) ? metrics.packWidthCss : 280);
        const safePackH = Math.max(32, Number.isFinite(metrics.packHeightCss) ? metrics.packHeightCss : 406);
        const unit = safePackW / 100;
        const palLen = Math.max(1, this.palette.length);

        this.colorOffset = Math.floor(clamp(this.rng(), 0, 0.999999999) * palLen);
        this.jetStartY = 62.5 + (((TEAR_MAX_Y - TEAR_BASE_Y) / 100) * safePackH) / unit;
        this.jetRadius0 = Math.max(1, JET_ORIGIN_Y - this.jetStartY);

        for (let j = 0; j < EDGE_COUNT; j++) {
            const e = this.edges[j];
            const ox = 3 + (94 * j) / RIBBON_COUNT;
            const x = 50 + ((ox - 50) * this.jetRadius0) / 45;
            const angle = Math.atan2(x - 50, this.jetRadius0) + this.randRange(-0.012, 0.012);
            e.ox = ox;
            e.x = x;
            e.ux = Math.sin(angle);
            e.uy = -Math.cos(angle);
            e.phase = j * 0.35 + this.randRange(-0.1, 0.1);
            e.r = Math.hypot(x - 50, this.jetRadius0);
        }

        const bounce = reducedMotion ? 0 : 0.3;
        for (let j = 0; j < RIBBON_COUNT; j++) {
            const b = this.bands[j];
            const left = this.edges[j];
            const right = this.edges[j + 1];
            const colorHex = this.palette[(j + this.colorOffset) % palLen];
            const hotColorHex = lightenHex(colorHex, 0.7);
            b.midX = (left.ox + right.ox) * 0.5;
            b.gradX = (left.x + right.x) * 0.5;
            b.r = (left.r + right.r) * 0.5;
            b.ux = (left.ux + right.ux) * 0.5;
            b.uy = (left.uy + right.uy) * 0.5;
            b.colorHex = colorHex;
            b.hotColorHex = hotColorHex;
            b.tipRgb = hexToRgb01(colorHex);
            b.hotRgb = hexToRgb01(hotColorHex);
            b.active = false;
            b.len = 0;
            b.maxLen = 0;
            b.growth.reset(0);
            b.growth.configure(0.4, bounce);
        }

        this.jetGlowSpring.reset(0);
        this.jetGlowSpring.configure(0.5, 0);

        for (let i = 0; i < MOTE_COUNT; i++) {
            const m = this.motes[i];
            m.bandIdx = -1;
            m.u = this.rng();
            m.v = this.randRange(0.2, 0.8);
            m.speed = this.randRange(0.3, 0.5);
            m.radius = this.randRange(1.6, 3.0);
            m.x = 0;
            m.y = 0;
            m.renderRadius = 0;
            m.opacity = 0;
            m.visible = false;
        }

        this.clockSec = 0;
        this.openedAtSec = 0;
        this.burstClockRecorded = false;
        this.jetDrained = false;
        this.activeBandCount = 0;
        this.farDist = 0;
        this.tailDist = this.jetRadius0 - 5;
        this.waveCarry = 0;
        this.sway = 0;
        this.animT = 0;
        this.glowAlpha = 0;
        this.shouldRender = false;
        this.fadeStops[0] = 0;
        this.fadeStops[1] = 0;
        this.fadeStops[2] = 0;
        this.fadeStops[3] = 0;

        this.frozenAnchor.xCss = 0;
        this.frozenAnchor.yCss = 0;
        this.frozenAnchor.rxDeg = 0;
        this.frozenAnchor.ryDeg = 0;
        this.frozenAnchor.rzDeg = 0;
        this.frozenAnchor.sq = 0;
        this.frozenAnchor.scaleX = 1;
        this.frozenAnchor.scaleY = 1;
        this.frozenAnchor.frozen = false;

        this.fitBounds(metrics.viewportWidthCss, metrics.viewportHeightCss, safePackW, safePackH, reducedMotion);
    }

    /**
     * Exact port of `fitLightJetBounds` (`main.js:749-759`).
     * Safe to invoke repeatedly on Resize: preserves active bands, colors, and phases.
     */
    public fitBounds(
        viewportWidthCss: number,
        viewportHeightCss: number,
        packWidthCss: number,
        packHeightCss: number,
        reducedMotion = this.reducedMotion,
    ): void {
        this.reducedMotion = reducedMotion;
        const safeW = Math.max(120, Number.isFinite(viewportWidthCss) ? viewportWidthCss : 1280);
        const safeH = Math.max(120, Number.isFinite(viewportHeightCss) ? viewportHeightCss : 720);
        const safePackW = Math.max(24, Number.isFinite(packWidthCss) ? packWidthCss : 280);
        const safePackH = Math.max(32, Number.isFinite(packHeightCss) ? packHeightCss : 406);
        const unit = safePackW / 100;

        const topRoom = 2.5 + (safeH * 0.5 - safePackH * (0.5 - TEAR_BASE_Y / 100)) / unit;
        const halfSpanW = Math.min((safeW * 0.5) / unit, topRoom * 1.2 + 60) + 20;
        this.jetReach = reducedMotion
            ? 45 + topRoom * 0.6
            : (45 + topRoom) * Math.hypot(47 / 45, 1) + JET_TIP + 20;

        const bounce = reducedMotion ? 0 : 0.3;
        for (let j = 0; j < RIBBON_COUNT; j++) {
            const b = this.bands[j];
            b.maxLen = this.jetReach - b.r;
            b.growth.configure(0.4, bounce);
        }

        this.clipBbox.x = 50 - halfSpanW;
        this.clipBbox.y = 32.5 - topRoom;
        this.clipBbox.width = Math.max(1, 2 * halfSpanW);
        this.clipBbox.height = Math.max(1, topRoom + 60);
    }

    /**
     * Advances springs, anchor tracking/freeze decay, tear activation/impulses,
     * burst launch & dissipation, radial mask stops, and internal motes in exact original order.
     */
    public step(input: RibbonJetStepInput): void {
        this.reducedMotion = input.reducedMotion;
        this.coarsePointer = input.coarsePointer;

        const clampedDt = Number.isFinite(input.dt) && input.dt > 0 ? Math.min(0.05, input.dt) : 0;
        this.clockSec += clampedDt;

        // 1. Step 240Hz springs FIRST (`main.js:2078-2082`)
        stepSprings(this.springPool, clampedDt, 0.05, 240);

        // 2. Track or freeze+decay anchor (`main.js:2188-2201`)
        if (!input.packFalling) {
            this.frozenAnchor.yCss = input.packPoseYCss;
            this.frozenAnchor.rxDeg = input.packPoseRxDeg;
            this.frozenAnchor.ryDeg = input.packPoseRyDeg;
            this.frozenAnchor.rzDeg = input.packPoseRzDeg;
            this.frozenAnchor.sq = input.packSqueeze;
            this.frozenAnchor.frozen = false;
        } else {
            this.frozenAnchor.frozen = true;
            if (
                clampedDt > 0 &&
                Math.abs(this.frozenAnchor.rzDeg) +
                    Math.abs(this.frozenAnchor.rxDeg) +
                    Math.abs(this.frozenAnchor.sq) >
                    0.01
            ) {
                const decay = Math.exp(-clampedDt / 0.05);
                this.frozenAnchor.rzDeg *= decay;
                this.frozenAnchor.rxDeg *= decay;
                this.frozenAnchor.ryDeg *= decay;
                this.frozenAnchor.sq *= decay;
            }
        }
        this.frozenAnchor.xCss = input.packPoseXCss;
        this.frozenAnchor.scaleX = 1 + 0.03 * this.frozenAnchor.sq;
        this.frozenAnchor.scaleY = 1 - 0.06 * this.frozenAnchor.sq;

        // 3. Apply tear impulse to already-active bands BEFORE new activation (`main.js:2097`)
        if (input.stageState === 'idle' && input.progress > 0 && input.deltaProgress > 0 && !input.reducedMotion) {
            const dv = input.deltaProgress * 6;
            for (let j = 0; j < RIBBON_COUNT; j++) {
                const b = this.bands[j];
                if (b.active) {
                    b.growth.v += dv;
                }
            }
        }

        // 4. Unified burst timestamp recording (`main.js:1720`)
        if ((input.justBurst || input.stageState === 'open' || input.stageState === 'spread') && !this.burstClockRecorded) {
            this.openedAtSec = this.clockSec;
            this.burstClockRecorded = true;
        }

        const released = !input.reducedMotion && (input.stageState === 'open' || input.stageState === 'spread');
        const elapsed = this.burstClockRecorded ? Math.max(0, this.clockSec - this.openedAtSec) : 0;

        // 5. Reduced Motion immediate hide upon burst (`main.js:1750-1753`)
        if (input.reducedMotion && (input.stageState === 'open' || input.stageState === 'spread')) {
            this.jetGlowSpring.reset(0);
            this.glowAlpha = 0;
            this.shouldRender = false;
            this.jetDrained = true;
            return;
        }

        this.jetDrained = released && elapsed > 0.92;
        this.jetGlowSpring.to =
            (input.stageState === 'idle' && input.progress > 0) ||
            ((input.stageState === 'open' || input.stageState === 'spread') && !input.reducedMotion && !this.jetDrained)
                ? 1
                : 0;

        // Early out when completely faded out (stops CPU wave evaluation & GPU upload cleanly)
        if (this.jetGlowSpring.x <= 0.003 && this.jetGlowSpring.to === 0) {
            this.glowAlpha = 0;
            this.shouldRender = false;
            this.activeBandCount = 0;
            for (let j = 0; j < RIBBON_COUNT; j++) {
                this.bands[j].len = 0;
            }
            for (let i = 0; i < MOTE_COUNT; i++) {
                this.motes[i].visible = false;
                this.motes[i].opacity = 0;
            }
            return;
        }

        this.glowAlpha = clamp01(this.jetGlowSpring.x);
        this.shouldRender = true;

        // 6. Step light-jet kinematics (`main.js:762-853`)
        const safeW = Math.max(120, Number.isFinite(input.viewportWidthCss) ? input.viewportWidthCss : 1280);
        const safeH = Math.max(120, Number.isFinite(input.viewportHeightCss) ? input.viewportHeightCss : 720);
        const safePackW = Math.max(24, Number.isFinite(input.packWidthCss) ? input.packWidthCss : 280);
        const safePackH = Math.max(32, Number.isFinite(input.packHeightCss) ? input.packHeightCss : 406);
        const unit = safePackW / 100;

        this.fitBounds(safeW, safeH, safePackW, safePackH, input.reducedMotion);

        this.animT = input.reducedMotion ? 0 : this.clockSec;
        this.sway = Math.sin(this.animT * 0.9) * 1.5;

        const rzRad = (this.frozenAnchor.rzDeg * Math.PI) / 180;
        const rawCos = Math.cos(rzRad);
        const safeCos = Math.abs(rawCos) < 1e-3 ? (rawCos >= 0 ? 1e-3 : -1e-3) : rawCos;
        this.screenRoof =
            60 +
            ((-safeH * 0.5 - this.frozenAnchor.yCss) / safeCos + safePackH * (0.5 - TEAR_BASE_Y / 100)) / unit;

        const fullThrow =
            ((this.jetStartY + this.jetRadius0 - this.screenRoof) * this.bands[0].r) / Math.max(1e-3, this.jetRadius0) +
            JET_TIP +
            20;
        const farDist = released
            ? this.jetReach + (fullThrow - this.jetReach) * (1 - Math.pow(1 - Math.min(1, elapsed / 0.5), 2))
            : this.jetReach;
        const tailDist =
            this.jetRadius0 -
            5 +
            (released ? (fullThrow + 21 - this.jetRadius0) * Math.pow(clamp01((elapsed - 0.35) / 0.55), 2) : 0);
        const waveCarry = released ? (45 * elapsed * elapsed) / (elapsed + 0.25) : 0;

        this.farDist = farDist;
        this.tailDist = tailDist;
        this.waveCarry = waveCarry;

        const tipX = input.direction > 0 ? input.progress * 100 : 100 - input.progress * 100;
        let activeCount = 0;
        this.activeIndicesScratch.length = 0;

        for (let j = 0; j < RIBBON_COUNT; j++) {
            const b = this.bands[j];
            if (
                input.stageState === 'idle' &&
                input.progress > 0 &&
                (input.direction > 0 ? b.midX < tipX : b.midX > tipX)
            ) {
                b.active = true;
            }
            b.growth.to = b.active ? 1 : 0;
            // Preserve spring overshoot (`growth.x` NOT clamped above 1; only floored at 0)
            b.len = b.maxLen * Math.max(0, b.growth.x) + farDist - this.jetReach;
            if (b.active) {
                activeCount++;
                this.activeIndicesScratch.push(j);
            }
        }
        this.activeBandCount = activeCount;

        // 7. Radial fade stops (`main.js:785-789`)
        this.fadeStops[0] = clamp01(Math.min(tailDist - 16, farDist) / JET_SPAN);
        this.fadeStops[1] = clamp01(Math.min(tailDist, farDist) / JET_SPAN);
        this.fadeStops[2] = clamp01(Math.min(farDist - JET_TIP, farDist) / JET_SPAN);
        this.fadeStops[3] = clamp01(farDist / JET_SPAN);

        // 8. Step 10 internal floating motes (`main.js:832-852`)
        for (let i = 0; i < MOTE_COUNT; i++) {
            const m = this.motes[i];
            if (!input.reducedMotion) {
                m.u += clampedDt * m.speed;
            }
            const curBand = m.bandIdx >= 0 && m.bandIdx < RIBBON_COUNT ? this.bands[m.bandIdx] : null;
            if (m.u > 1 || !curBand?.active) {
                if (m.u > 1) m.u -= Math.floor(m.u);
                if (this.activeIndicesScratch.length === 0) {
                    m.bandIdx = -1;
                    m.opacity = 0;
                    m.visible = false;
                    continue;
                }
                const pick = Math.floor(clamp(this.rng(), 0, 0.999999999) * this.activeIndicesScratch.length);
                m.bandIdx = this.activeIndicesScratch[pick];
            }

            const band = this.bands[m.bandIdx];
            const len = band.len;
            const d0 = Math.max(0, tailDist - this.edges[m.bandIdx].r);
            if (len <= d0 || len <= 1e-4) {
                m.opacity = 0;
                m.visible = false;
                continue;
            }

            const dist = d0 + m.u * (len - d0);
            this.pointAlongEdge(m.bandIdx, dist, this.tmpPtA);
            this.pointAlongEdge(m.bandIdx + 1, dist, this.tmpPtB);
            m.x = this.tmpPtA.x + (this.tmpPtB.x - this.tmpPtA.x) * m.v;
            m.y = this.tmpPtA.y + (this.tmpPtB.y - this.tmpPtA.y) * m.v;
            m.renderRadius = m.radius * (0.6 + m.u * 0.7);
            m.opacity = Math.sin(Math.PI * m.u) * Math.min(1, len / 20);
            m.visible = m.opacity > 0.005;
        }
    }

    /** Exact SVG wavy boundary coordinate formula (`main.js:791-796`). */
    public pointAlongEdge(edgeIdx: number, dist: number, out: RibbonPoint2D = { x: 0, y: 0 }): RibbonPoint2D {
        const e = this.edges[edgeIdx];
        const k = Math.min(1, dist / 90);
        const wave =
            (0.4 + 2 * k) * Math.sin(((dist - this.waveCarry) / 22 - this.animT * 1.4) * Math.PI * 2 + e.phase) +
            this.sway * k;
        out.x = e.x + e.ux * dist - e.uy * wave;
        out.y = this.jetStartY + e.uy * dist + e.ux * wave;
        return out;
    }

    /** Evaluates the 4-stop SVG radial opacity mask `[0..1]` at SVG coordinates `(sx, sy)` (`main.js:720-722, 785-788`). */
    public evaluateRadialFadeMask(sx: number, sy: number): number {
        if (this.coarsePointer) return 1;
        const cy = this.jetStartY + this.jetRadius0;
        const dNorm = Math.hypot(sx - 50, sy - cy) / JET_SPAN;
        const s0 = this.fadeStops[0];
        const s1 = this.fadeStops[1];
        const s2 = this.fadeStops[2];
        const s3 = this.fadeStops[3];
        if (dNorm < s0) return 0;
        let aIn = 1;
        if (s1 > s0 + 1e-6) {
            aIn = clamp01((dNorm - s0) / (s1 - s0));
        } else {
            aIn = dNorm >= s1 ? 1 : 0;
        }
        let aOut = 1;
        if (s3 > s2 + 1e-6) {
            aOut = 1 - clamp01((dNorm - s2) / (s3 - s2));
        } else {
            aOut = dNorm <= s2 ? 1 : 0;
        }
        return clamp01(aIn * aOut);
    }

    public getStepSize(): number {
        return this.coarsePointer ? JET_STEP_COARSE : JET_STEP_FINE;
    }

    public getActiveIndicesSnapshot(): number[] {
        const res: number[] = [];
        for (let j = 0; j < RIBBON_COUNT; j++) {
            if (this.bands[j].active) res.push(j);
        }
        return res;
    }
}
