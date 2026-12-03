/**
 * Pure TypeScript controller for overall tear-strip spring attitude (CURL-06),
 * debug auto-tear pacing, and complete tear burst fly-off / empty-bag recoil
 * and drop physics (CURL-07).
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\main.js:531-537, 1708-1767, 2085-2209`.
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

import { DEFAULT_PACK_DIMENSIONS, type PackDimensions } from './PackGeometry';
import { SpringValue, stepSprings } from './SpringValue';
import {
    type Mat4Tuple,
    type QuatTuple,
    type Vec3Tuple,
    mat4Identity,
    mat4Multiply,
    mat4RotateX,
    mat4RotateZ,
    mat4ToPosQuat,
    mat4Translate,
} from './TearCurlController';
import { type TearContour97, type TearDirection, tearYAt } from './TearGeometry';

const DEG_TO_RAD = Math.PI / 180;

export const ORIG_PACK_HEIGHT_PX = 406;
export const STRIP_FLIGHT_DURATION_SEC = 1.6;
export const PACK_FALL_DELAY_SEC = 0.02;

export type TearAutoDemoMode = 'none' | 'slow' | 'fast';

export interface StripFlightState {
    xCss: number;
    yCss: number;
    vxCss: number;
    vyCss: number;
    rzCss: number;
    vrzDeg: number;
    rxCss: number;
    vrxDeg: number;
    elapsedSec: number;
}

export interface PackFallState {
    yCss: number;
    vCss: number;
}

export interface TearSequenceFrameState {
    progress: number;
    progressVelocity: number;
    prevProgress: number;
    deltaProgress: number;
    direction: TearDirection;
    clockSec: number;
    zAngleDeg: number;
    xAngleDeg: number;
    breezeDeg: number;
    isBurstActive: boolean;
    isFlying: boolean;
    packVisible: boolean;
    stripVisible: boolean;
    /** World Y drop (negative in Cocos) for the empty pouch body during post-burst fall. */
    packFallOffsetY: number;
    /** Ground shadow opacity multiplier in [0, 1] matching `main.js:2204-2209`. */
    groundShadowAlpha: number;
    /** Strip root local offset & quaternion when attached (or world-delta from burst origin when flying). */
    stripPosition: Vec3Tuple;
    stripRotation: QuatTuple;
    stripMatrix: Mat4Tuple;
    /** Dynamic recoil impulse to apply to `PackMotionController` if deltaProgress > 0. */
    packKickDyWorld: number;
    packKickDrzCocosDeg: number;
    /** True on the exact tick when burst triggers (`enterBurstRecoil`), cleared on next frame. */
    justBurst: boolean;
    /** True while `packFall` is actively falling so caller sets `setBurstFallRotation(dir)`. */
    packFalling: boolean;
    /** Total times `triggerFinish` fired cleanly (one-shot per pack cycle). */
    completeCount: number;
}

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

export class TearSequenceController {
    // Exact original tearState springs (`main.js:531-537`)
    public readonly p = new SpringValue(0, 0.1, 0);
    public readonly zAngle = new SpringValue(0, 0.28, 0.35);
    public readonly xAngle = new SpringValue(0, 0.3, 0.2);

    private readonly springs: SpringValue[];
    private direction: TearDirection = 1;
    private prevP = 0;
    private clockSec = 0;

    private autoDemoMode: TearAutoDemoMode = 'none';
    private paused = false;
    private isPulling = false;

    private burstActive = false;
    private completeFired = false;
    private completeCount = 0;
    private burstElapsedSec = 0;
    private stripFlight: StripFlightState | null = null;
    private packFall: PackFallState | null = null;
    private packVisible = true;
    private stripVisible = true;
    private viewportHeightCss = 720;
    private onTearComplete?: () => void;

    private rng: () => number;

    constructor(rng: () => number = Math.random, onTearComplete?: () => void) {
        this.rng = rng;
        this.onTearComplete = onTearComplete;
        this.springs = [this.p, this.zAngle, this.xAngle];
    }

    public setOnTearComplete(cb?: () => void): void {
        this.onTearComplete = cb;
    }

    public getDirection(): TearDirection {
        return this.direction;
    }

    public setDirection(dir: TearDirection): void {
        this.direction = dir;
    }

    public getAutoDemoMode(): TearAutoDemoMode {
        return this.autoDemoMode;
    }

    public isPaused(): boolean {
        return this.paused;
    }

    public setPaused(paused: boolean): void {
        this.paused = paused;
    }

    public cancelAutoDemo(): void {
        this.autoDemoMode = 'none';
        this.paused = false;
    }

    /** Applies idle partial-tear strip nudge (`main.js:2045`: `tearState.zAngle.v += 115`). */
    public applyIdleNudgeKick(kickDeg: number): void {
        if (kickDeg !== 0) {
            this.zAngle.v += kickDeg;
        }
    }

    public getIsPulling(): boolean {
        return this.isPulling;
    }

    public isBurstActive(): boolean {
        return this.burstActive;
    }

    public isFlying(): boolean {
        return this.stripFlight !== null;
    }

    public getCompleteCount(): number {
        return this.completeCount;
    }

    public getFlightState(): StripFlightState | null {
        return this.stripFlight ? { ...this.stripFlight } : null;
    }

    public getPackFallState(): PackFallState | null {
        return this.packFall ? { ...this.packFall } : null;
    }

    /**
     * Sets target progress (`0..1`) via spring (`p.to`) or immediately snaps (`instant = true`)
     * for discrete inspection steps. Does NOT auto-fire burst in S2.2.2 debug mode so 100%
     * curled geometry remains inspectable until `triggerFinish` is called.
     */
    public setProgress(progress: number, instant = false): void {
        const clamped = clamp(progress, 0, 1);
        this.autoDemoMode = 'none';
        if (instant) {
            this.p.reset(clamped);
            this.prevP = clamped;
        } else {
            this.p.configure(0.1, 0);
            this.p.to = clamped;
        }
    }

    /**
     * Simulates pulling vs breeze rest state (CURL-06).
     * While pulling, `breeze` drops to 0 and target `zAngle` / `xAngle` respond with
     * original spring constants (`0.28 / 0.35` and `0.3 / 0.2`).
     */
    public setPullState(pulling: boolean, zTargetDeg?: number, xTargetDeg?: number): void {
        this.isPulling = pulling;
        if (pulling) {
            this.zAngle.to = zTargetDeg ?? 18;
            this.xAngle.to = xTargetDeg ?? -28;
        } else {
            this.zAngle.to = zTargetDeg ?? 0;
            this.xAngle.to = xTargetDeg ?? 0;
        }
    }

    /** Starts slow or fast smooth auto-tear demonstration (`CURL-09`). */
    public startAutoDemo(mode: 'slow' | 'fast'): void {
        if (this.burstActive) {
            this.reset();
        }
        this.paused = false;
        this.autoDemoMode = mode;
        this.isPulling = true;
        this.p.configure(mode === 'slow' ? 0.16 : 0.08, 0);
        if (mode === 'slow') {
            this.zAngle.to = 14;
            this.xAngle.to = -20;
        } else {
            this.zAngle.to = 26;
            this.xAngle.to = -38;
        }
        if (this.p.x >= 0.999) {
            this.p.reset(0);
            this.prevP = 0;
        }
    }

    /**
     * Triggers full tear completion burst (`main.js:1715-1767`):
     * - Snaps progress to `1`, fires one-shot `onTearComplete`.
     * - Under `reducedMotion`, immediately hides both pack and strip without flight physics.
     * - Otherwise launches parabolic strip fly-off + sets up empty-bag recoil & drop after 20ms.
     */
    public triggerFinish(reducedMotion: boolean, viewportHeightCss = 720): boolean {
        if (this.completeFired) {
            return false;
        }
        this.completeFired = true;
        this.completeCount += 1;
        this.autoDemoMode = 'none';
        this.paused = false;
        this.isPulling = false;
        this.viewportHeightCss = Math.max(240, viewportHeightCss);

        this.p.reset(1);
        this.prevP = 1;
        this.burstActive = true;
        this.burstElapsedSec = 0;

        if (this.onTearComplete) {
            this.onTearComplete();
        }

        if (reducedMotion) {
            this.stripFlight = null;
            this.packFall = null;
            this.packVisible = false;
            this.stripVisible = false;
            return true;
        }

        this.packVisible = true;
        this.stripVisible = true;
        this.packFall = null;
        this.stripFlight = {
            xCss: 0,
            yCss: 0,
            vxCss: this.direction * 245,
            vyCss: -1880,
            rzCss: this.zAngle.x,
            vrzDeg: 520,
            rxCss: this.xAngle.x,
            vrxDeg: -320,
            elapsedSec: 0,
        };
        return true;
    }

    /** Resets springs, flight/fall state, visibility, and completion guard cleanly. */
    public reset(): void {
        this.p.reset(0);
        this.zAngle.reset(0);
        this.xAngle.reset(0);
        this.p.configure(0.1, 0);
        this.zAngle.configure(0.28, 0.35);
        this.xAngle.configure(0.3, 0.2);

        this.prevP = 0;
        this.autoDemoMode = 'none';
        this.paused = false;
        this.isPulling = false;
        this.burstActive = false;
        this.completeFired = false;
        this.burstElapsedSec = 0;
        this.stripFlight = null;
        this.packFall = null;
        this.packVisible = true;
        this.stripVisible = true;
    }

    public step(
        dt: number,
        contour: TearContour97,
        dims: PackDimensions = DEFAULT_PACK_DIMENSIONS,
        reducedMotion = false,
        justBurstTriggered = false,
    ): TearSequenceFrameState {
        const safeDt = !this.paused && Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
        const motionScale = reducedMotion ? 0 : 1;
        const pxToWorld = dims.height / ORIG_PACK_HEIGHT_PX;
        this.clockSec += safeDt;

        if (!this.burstActive && !this.paused && this.autoDemoMode !== 'none') {
            const rate = this.autoDemoMode === 'slow' ? 0.26 : 1.05;
            this.p.to = clamp(this.p.to + rate * safeDt, 0, 1);
            if (this.p.to >= 1) {
                this.autoDemoMode = 'none';
                this.isPulling = false;
                this.zAngle.to = 0;
                this.xAngle.to = 0;
            }
        }

        if (safeDt > 0) {
            stepSprings(this.springs, safeDt);
        }

        const clampedP = clamp(this.p.x, 0, 1);
        const dp = clampedP - this.prevP;
        this.prevP = clampedP;

        let packKickDyWorld = 0;
        let packKickDrzCocosDeg = 0;
        if (!this.burstActive && dp > 0 && motionScale > 0) {
            // `main.js:2093-2095`
            packKickDrzCocosDeg = (this.rng() * 2 - 1) * Math.min(dp, 0.02) * 880;
            packKickDyWorld = -dp * 410 * pxToWorld;
            this.zAngle.v += dp * 290;
        }

        const tipX = this.direction > 0 ? clampedP * 100 : 100 - clampedP * 100;
        const tipU = tipX / 100;
        const tipV = clamp(tearYAt(contour, tipX) / 100, 0.015, 0.985);
        const pivotX = (tipU - 0.5) * dims.width;
        const pivotY = (0.5 - tipV) * dims.height;

        const breezeDeg = this.isPulling || this.burstActive
            ? 0
            : motionScale * (Math.sin(this.clockSec * 5.3) + Math.sin(this.clockSec * 8.7) * 0.5);

        let stripMatrix = mat4Identity();
        if (this.burstActive && !reducedMotion) {
            this.burstElapsedSec += safeDt;

            if (this.stripFlight && safeDt > 0) {
                this.stripFlight.vyCss += 2600 * safeDt;
                this.stripFlight.xCss += this.stripFlight.vxCss * safeDt;
                this.stripFlight.yCss += this.stripFlight.vyCss * safeDt;
                this.stripFlight.rzCss += this.stripFlight.vrzDeg * safeDt;
                this.stripFlight.rxCss += this.stripFlight.vrxDeg * safeDt;
                this.stripFlight.elapsedSec += safeDt;
            }

            if (this.stripFlight && this.burstElapsedSec > STRIP_FLIGHT_DURATION_SEC) {
                this.stripFlight = null;
                this.stripVisible = false;
            }

            // Empty bag drop (`main.js:2159-2166`)
            if (!this.packFall && this.burstElapsedSec > PACK_FALL_DELAY_SEC) {
                this.packFall = {
                    yCss: 0,
                    vCss: (1500 * ORIG_PACK_HEIGHT_PX) / 420,
                };
            }
            if (this.packFall && this.packFall.yCss < this.viewportHeightCss && safeDt > 0) {
                this.packFall.vCss += 2800 * safeDt;
                this.packFall.yCss += this.packFall.vCss * safeDt;
            }
            if (this.packFall && this.packFall.yCss > this.viewportHeightCss) {
                this.packVisible = false;
            }

            if (this.stripFlight) {
                const tx = this.stripFlight.xCss * pxToWorld;
                const ty = -this.stripFlight.yCss * pxToWorld;
                stripMatrix = buildStripTransformMatrix(
                    pivotX,
                    pivotY,
                    tx,
                    ty,
                    this.stripFlight.rzCss * this.direction,
                    this.stripFlight.rxCss,
                );
            }
        } else {
            stripMatrix = buildStripTransformMatrix(
                pivotX,
                pivotY,
                0,
                0,
                (this.zAngle.x + breezeDeg) * this.direction,
                this.xAngle.x + breezeDeg * 1.5,
            );
        }

        const { position: stripPosition, rotation: stripRotation } = mat4ToPosQuat(stripMatrix);
        const packFallOffsetY = this.packFall ? -this.packFall.yCss * pxToWorld : 0;
        const groundShadowAlpha = this.burstActive
            ? this.packFall
                ? clamp(1 - this.packFall.yCss / 160, 0, 1)
                : 1
            : 1;

        return {
            progress: clampedP,
            progressVelocity: this.p.v,
            prevProgress: this.prevP,
            deltaProgress: dp,
            direction: this.direction,
            clockSec: this.clockSec,
            zAngleDeg: this.zAngle.x,
            xAngleDeg: this.xAngle.x,
            breezeDeg,
            isBurstActive: this.burstActive,
            isFlying: this.stripFlight !== null,
            packVisible: this.packVisible,
            stripVisible: this.stripVisible,
            packFallOffsetY,
            groundShadowAlpha,
            stripPosition,
            stripRotation,
            stripMatrix,
            packKickDyWorld,
            packKickDrzCocosDeg,
            justBurst: justBurstTriggered,
            packFalling: this.packFall !== null && this.packFall.yCss < this.viewportHeightCss,
            completeCount: this.completeCount,
        };
    }
}

/**
 * Matches CSS `translate3d(tx, ty, 0) rotateZ(rzCssDeg) rotateX(rxCssDeg)` around
 * `transform-origin: (pivotX, pivotY, 0)` in Cocos local pack coordinates.
 */
export function buildStripTransformMatrix(
    pivotX: number,
    pivotY: number,
    txWorld: number,
    tyWorld: number,
    rzCssDeg: number,
    rxCssDeg: number,
): Mat4Tuple {
    const tWorld = mat4Translate(txWorld, tyWorld, 0);
    const tPivot = mat4Translate(pivotX, pivotY, 0);
    const rz = mat4RotateZ(-rzCssDeg * DEG_TO_RAD);
    const rx = mat4RotateX(-rxCssDeg * DEG_TO_RAD);
    const tInvPivot = mat4Translate(-pivotX, -pivotY, 0);
    return mat4Multiply(
        tWorld,
        mat4Multiply(tPivot, mat4Multiply(rz, mat4Multiply(rx, tInvPivot))),
    );
}
