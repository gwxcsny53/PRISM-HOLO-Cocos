/**
 * Pure TypeScript motion, pointer follow, idle sway/blink, view inspection,
 * and shader-parameter controller for the sealed booster pack.
 *
 * Coordinate conversion from CSS3D (`src/main.js:1685-1695, 2032-2063, 2170-2183`)
 * to Cocos Creator right-handed 3D (`+X` right, `+Y` up, `+Z` toward camera):
 * - `x`: CSS +right -> Cocos +X (world units)
 * - `y`: CSS +down  -> Cocos -Y (inverted sign)
 * - `rx`: CSS `rotateX(+deg)` tilts top away -> Cocos `euler.x = -deg` (right-hand thumb +X)
 * - `ry`: CSS `rotateY(+deg)` tilts right edge away -> Cocos `euler.y = +deg` (right-hand thumb +Y)
 * - `rz`: CSS `rotateZ(+deg)` is clockwise -> Cocos `euler.z = -deg` (right-hand thumb +Z is CCW)
 *
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

import { createSpringGroup, SpringValue, stepSprings, type SpringGroup } from './SpringValue';

export type PackViewMode = 'interactive' | 'front' | 'side' | 'back';
export type PackStageState = 'enter' | 'idle' | 'open';

export interface PackTearMotionInput {
    burstActive?: boolean;
    isDragging?: boolean;
    dragMoved?: boolean;
    dragDyCss?: number;
    tearP?: number;
    tearPTo?: number;
    tearDir?: 1 | -1;
    isBeingTorn?: boolean;
    pxToWorld?: number;
}

export interface PointerInputState {
    /** Normalized viewport horizontal coordinate in [-1, 1], left = -1, right = +1. */
    nx: number;
    /** Normalized viewport vertical coordinate in [-1, 1], top = -1, bottom = +1 (matches CSS `ny`). */
    ny: number;
    /**
     * Pointer horizontal offset relative to actual displayed pack center in pack-height units
     * (`(pointer.x - packCenterX) / displayedPackHeight`), +right.
     */
    relX: number;
    /**
     * Pointer vertical offset relative to actual displayed pack eye-center (`packCenterY - 0.02 * packH`)
     * in pack-height units, +down (matches CSS `main.js:2058`).
     */
    relY: number;
    inside: boolean;
}

export interface PackShaderUniformState {
    glintX: number;
    glintOpacity: number;
    shinePosition: number;
    shineOpacity: number;
    hueShift: number;
}

export interface PackMotionFrameState {
    stageState: PackStageState;
    /** World position offset (x, y, z) in scene units. */
    position: [number, number, number];
    /** Cocos Euler angles (rx, ry, rz) in degrees. */
    eulerDeg: [number, number, number];
    /** Mascot pupil offset in mascot-slot UV units (`+x` right, `+y` down). */
    pupilOffset: [number, number];
    /** Eye vertical scale for natural blinking (`1` = open, `0.08` = closed). */
    eyeScaleY: number;
    /** Cocos scale (scaleX, scaleY, 1) driven by `squeezeSpring` (`main.js:2173`). */
    scale: [number, number, number];
    /** Vertical tug offset in CSS px (`main.js:2025-2028`). */
    verticalTugCss: number;
    /** Optional idle zAngle impulse (`+115 deg` when `tearPTo > 0`, `main.js:2045`). */
    idleNudgeZAngleKick: number;
    /** Dynamic foil shader uniforms matching `main.js:2176-2180`. */
    shader: PackShaderUniformState;
}

/** Original `main.js:2025-2028` nonlinear vertical tug offset in CSS px. */
export function computeVerticalTugCss(
    dyCss: number,
    motionScale: number,
    dragMoved: boolean,
    tearPTo: number,
): number {
    if (!motionScale || !dragMoved || tearPTo > 0 || dyCss === 0) {
        return 0;
    }
    return Math.sign(dyCss) * 170 * (1 - 1 / (1 + Math.abs(dyCss) / 170));
}

// Original constants from `src/main.js:2059-2060`:
// - reference packHeight = 410px, dist saturation = 260px -> 260 / 410 = 0.634146
// - maxShift = packWidth * 0.035; mascotSlot width = packWidth * 0.78 -> 0.035 / 0.78 = 0.044872 UV
const PUPIL_DIST_SCALE_H = 260 / 410;
const PUPIL_MAX_SHIFT_UV = 0.035 / 0.78;

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

export class PackMotionController {
    public readonly packPose: SpringGroup<{
        x: number;
        y: number;
        rx: number;
        ry: number;
        rz: number;
    }>;
    public readonly pupilOffset: SpringGroup<{ x: number; y: number }>;
    /** Original squeeze spring (`main.js:538`): `response = 0.3, bounce = 0.45`. */
    public readonly squeezeSpring = new SpringValue(0, 0.3, 0.45);

    private readonly allSprings: SpringValue[];
    private stageState: PackStageState = 'idle';
    private clockSec = 0;
    private enterElapsedSec = 0;
    private nextBlinkSec = 2.4;
    private blinkProgressSec = -1;
    private nextIdleNudgeSec = 5.0;
    private rng: () => number;

    constructor(rng: () => number = Math.random) {
        this.rng = rng;
        // Original packPose uses response = 0.7, bounce = 0.28 (`main.js:529`)
        this.packPose = createSpringGroup({ x: 0, y: 0, rx: 0, ry: 0, rz: 0 }, 0.7, 0.28);
        // Original pupilOffset uses response = 0.18, bounce = 0.3 (`main.js:530`)
        this.pupilOffset = createSpringGroup({ x: 0, y: 0 }, 0.18, 0.3);
        this.allSprings = [
            this.packPose.x,
            this.packPose.y,
            this.packPose.rx,
            this.packPose.ry,
            this.packPose.rz,
            this.pupilOffset.x,
            this.pupilOffset.y,
            this.squeezeSpring,
        ];
    }

    public getStageState(): PackStageState {
        return this.stageState;
    }

    public setStageOpen(): void {
        this.stageState = 'open';
    }

    /**
     * Interrupts `enter` intro immediately when grabbed (`main.js:1820-1825`).
     */
    public interruptIntroForGrab(): void {
        if (this.stageState !== 'enter') return;
        this.stageState = 'idle';
        this.squeezeSpring.v -= 6;
        this.packPose.x.configure(0.28, 0.25);
        this.packPose.y.configure(0.28, 0.25);
        this.packPose.rx.configure(0.28, 0.25);
        this.packPose.ry.configure(0.28, 0.25);
        this.packPose.rz.configure(0.28, 0.25);
    }

    /**
     * Interrupts `enter` intro cleanly for shake-pack peek without applying grab squeeze (`main.js:1024-1027`).
     */
    public interruptIntroForPeek(): boolean {
        if (this.stageState !== 'enter') return false;
        this.stageState = 'idle';
        return true;
    }

    /**
     * Applies Shake-Pack Peek physical impulses converted from CSS (`main.js:1033-1036`):
     * - `rzVelDeg`: Cocos Z angular impulse
     * - `xVelCssPx`: CSS +right -> Cocos +X
     * - `yUpVelCssPx`: Cocos +up velocity in CSS px/s (CSS `-y`)
     * - `squeezeVelImpulse`: `+11` on `squeezeSpring`
     */
    public applyPeekImpulse(
        rzVelDeg: number,
        xVelCssPx: number,
        yUpVelCssPx: number,
        squeezeVelImpulse: number,
        pxToWorld: number,
        reducedMotion = false,
    ): void {
        if (reducedMotion) return;
        this.packPose.rz.v += rzVelDeg;
        this.packPose.x.v += xVelCssPx * pxToWorld;
        this.packPose.y.v += yUpVelCssPx * pxToWorld;
        this.squeezeSpring.v += squeezeVelImpulse;
    }

    /**
     * Triggers the 360° Luck-Armed awakening spin (`main.js:1589-1592`):
     * - `ry.configure(0.62, 0.24)` and non-normalized `ry.x -= 360`
     * - Upward hop velocity (`CSS y.v -= 260` -> Cocos `+260 * pxToWorld`)
     */
    public triggerLuckAwakening(pxToWorld: number, reducedMotion = false): void {
        if (reducedMotion) return;
        this.packPose.ry.configure(0.62, 0.24);
        this.packPose.ry.x -= 360;
        this.packPose.y.v += 260 * pxToWorld;
    }

    /**
     * Triggers the pack entry animation matching `main.js:1680-1695`:
     * - `response = 0.7, bounce = 0.28`
     * - Initial offsets: right `+0.62 * viewport` (scaled to 2.2 world units),
     *   up (`CSS y = -50px` -> `Cocos y = +0.24`), `ry = -200 deg`, `rz = -16 deg` (CSS +16 deg).
     * - Switches `enter -> idle` after 900ms (0ms when `reducedMotion`).
     */
    public triggerIntro(reducedMotion = false): void {
        for (const sp of this.allSprings) {
            sp.reset(0);
        }
        this.packPose.x.configure(0.7, 0.28);
        this.packPose.y.configure(0.7, 0.28);
        this.packPose.rx.configure(0.7, 0.28);
        this.packPose.ry.configure(0.7, 0.28);
        this.packPose.rz.configure(0.7, 0.28);

        this.enterElapsedSec = 0;
        this.blinkProgressSec = -1;
        this.nextBlinkSec = this.clockSec + 2.2 + this.rng() * 3.2;
        this.nextIdleNudgeSec = this.clockSec + 4.2 + this.rng() * 2.8;

        if (reducedMotion) {
            this.stageState = 'idle';
            return;
        }

        this.stageState = 'enter';
        this.packPose.x.x = 2.2;
        this.packPose.y.x = 0.24;
        this.packPose.ry.x = -200;
        this.packPose.rz.x = -16;
    }

    /**
     * Subtle recoil/rattle kick during active tear progression (`main.js:2093-2096`).
     */
    public applyTearKick(dyWorld: number, drzCocosDeg: number, dp = 0): void {
        this.packPose.y.v += dyWorld;
        this.packPose.rz.v += drzCocosDeg;
        if (dp > 0) {
            this.squeezeSpring.v += dp * 19;
        }
    }

    /**
     * Triggers the exact burst recoil on `triggerPackBurst` (`main.js:1745-1766`):
     * - Smoothly zero `rx` / `ry` with `response = 0.3`
     * - Downward recoil velocity impulse (`+320 px/s` CSS -> `-320 * pxToWorld` Cocos)
     * - Rotational snap impulse (`rz.v -= dir * 40` CSS -> `+dir * 40` Cocos)
     */
    public enterBurstRecoil(direction: 1 | -1, pxToWorld: number): void {
        this.stageState = 'open';
        this.packPose.rx.configure(0.3, 0.28);
        this.packPose.ry.configure(0.3, 0.28);
        this.packPose.rx.to = 0;
        this.packPose.ry.to = 0;
        this.packPose.y.v += -320 * pxToWorld;
        this.packPose.rz.v += direction * 40;
    }

    /** Sets rotational tilt target during post-burst bag drop (`main.js:2165`). */
    public setBurstFallRotation(direction: 1 | -1): void {
        this.packPose.rz.to = -direction * 9;
    }

    public update(
        dt: number,
        pointer: PointerInputState,
        viewMode: PackViewMode = 'interactive',
        reducedMotion = false,
        tearInput: boolean | PackTearMotionInput = false,
    ): PackMotionFrameState {
        const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
        this.clockSec += safeDt;

        if (this.stageState === 'enter') {
            this.enterElapsedSec += safeDt;
            if (reducedMotion || this.enterElapsedSec >= 0.9) {
                this.stageState = 'idle';
            }
        }

        const tm: PackTearMotionInput = typeof tearInput === 'boolean' ? { burstActive: tearInput } : tearInput;
        const burstActive = Boolean(tm.burstActive) || this.stageState === 'open';
        const isDragging = Boolean(tm.isDragging);
        const dragMoved = Boolean(tm.dragMoved);
        const dragDyCss = tm.dragDyCss ?? 0;
        const tearP = tm.tearP ?? 0;
        const tearPTo = tm.tearPTo ?? 0;
        const tearDir: 1 | -1 = tm.tearDir ?? 1;
        const isBeingTorn = Boolean(tm.isBeingTorn);
        const pxToWorld = tm.pxToWorld ?? (2.0 / 406);

        const motionScale = reducedMotion ? 0 : 1;
        const dragDamp = dragMoved ? 0.25 : 1;
        const tiltFactor = dragDamp * (reducedMotion ? 0.5 : 1);

        const verticalTugCss = computeVerticalTugCss(dragDyCss, motionScale, dragMoved, tearPTo);
        this.squeezeSpring.to = verticalTugCss
            ? -Math.abs(verticalTugCss) / 90
            : isBeingTorn && this.stageState === 'idle'
                ? motionScale
                : 0;

        let idleNudgeZAngleKick = 0;

        if (burstActive) {
            // Keep rx/ry returning to 0 while packFall overrides rz.to (`main.js:1747-1748, 2165`)
            this.packPose.x.to = 0;
            this.packPose.y.to = 0;
            this.packPose.rx.to = 0;
            this.packPose.ry.to = 0;
        } else if (viewMode === 'interactive') {
            const nx = pointer.inside ? clamp(pointer.nx, -1, 1) : 0;
            const ny = pointer.inside ? clamp(pointer.ny, -1, 1) : 0;

            // Hover amplitude 7px * pxToWorld + verticalTug (`main.js:2038`)
            this.packPose.x.to = 0;
            this.packPose.y.to = -(Math.sin(this.clockSec * 1.4) * 7 * motionScale + verticalTugCss) * pxToWorld;
            this.packPose.ry.to = nx * 22 * tiltFactor;
            // CSS: rx.to = -ny * 16 * tiltFactor - squeezeSpring.x * 6; Cocos euler.x = -CSS_rx
            this.packPose.rx.to = ny * 16 * tiltFactor + this.squeezeSpring.x * 6;
            // CSS: rz.to = sin(t*0.9)*1.6*motionScale - (isBeingTorn && p>0 ? dir*p*3 : 0); Cocos euler.z = -CSS_rz
            const tearTiltCss = isBeingTorn && tearP > 0 ? tearDir * tearP * 3 : 0;
            this.packPose.rz.to = -Math.sin(this.clockSec * 0.9) * 1.6 * motionScale + tearTiltCss;

            if (this.stageState === 'idle' && !isDragging && tearPTo < 1 && motionScale && this.clockSec > this.nextIdleNudgeSec) {
                this.packPose.rz.v += (this.rng() < 0.5 ? -1 : 1) * 68;
                if (tearPTo > 0) {
                    idleNudgeZAngleKick = 115;
                }
                this.nextIdleNudgeSec = this.clockSec + 4.2 + this.rng() * 2.8;
            }
        } else {
            this.packPose.x.to = 0;
            this.packPose.y.to = 0;
            this.packPose.rx.to = 0;
            this.packPose.rz.to = 0;
            this.packPose.ry.to = viewMode === 'front' ? 0 : viewMode === 'side' ? 74 : 180;
        }

        // Mascot pupil follow in mascot-slot UV units (`main.js:2056-2063`, +x right, +y down)
        if (pointer.inside && viewMode === 'interactive') {
            const dist = Math.hypot(pointer.relX, pointer.relY) || 1;
            const maxShiftUv = Math.min(1, dist / PUPIL_DIST_SCALE_H) * PUPIL_MAX_SHIFT_UV;
            this.pupilOffset.x.to = (pointer.relX / dist) * maxShiftUv;
            this.pupilOffset.y.to = (pointer.relY / dist) * maxShiftUv;
        } else {
            this.pupilOffset.x.to = 0;
            this.pupilOffset.y.to = 0;
        }

        // Blink scheduler (`main.js:2050-2053, 326-332`: suppressed while tearing)
        if (this.clockSec > this.nextBlinkSec) {
            this.nextBlinkSec = this.clockSec + 2.2 + this.rng() * 3.2;
            if (motionScale && !isBeingTorn) {
                this.blinkProgressSec = 0;
            }
        }

        let eyeScaleY = 1;
        if (this.blinkProgressSec >= 0) {
            this.blinkProgressSec += safeDt;
            const blinkDuration = 0.165;
            if (this.blinkProgressSec >= blinkDuration) {
                this.blinkProgressSec = -1;
                eyeScaleY = 1;
            } else {
                const u = this.blinkProgressSec / blinkDuration;
                const tri = u < 0.5 ? u * 2 : (1 - u) * 2;
                const eased = tri * tri * (3 - 2 * tri);
                eyeScaleY = 1 - 0.92 * eased;
            }
        }

        stepSprings(this.allSprings, safeDt);

        const ry = this.packPose.ry.x;
        const cssRx = -this.packPose.rx.x;
        const shader: PackShaderUniformState = {
            glintX: clamp(-ry * 0.12, -1.5, 3),
            glintOpacity: clamp(0.8 - ry * 0.012, 0.45, 1),
            shinePosition: clamp(50 + ry * 1.2, 20, 80),
            shineOpacity: clamp(0.85 + cssRx * 0.015, 0.5, 1),
            hueShift: clamp(ry * 1.2 + cssRx * 0.8, -22, 22),
        };

        const scaleX = 1 + 0.03 * this.squeezeSpring.x;
        const scaleY = 1 - 0.06 * this.squeezeSpring.x;

        return {
            stageState: this.stageState,
            position: [this.packPose.x.x, this.packPose.y.x, 0],
            eulerDeg: [this.packPose.rx.x, this.packPose.ry.x, this.packPose.rz.x],
            pupilOffset: [this.pupilOffset.x.x, this.pupilOffset.y.x],
            eyeScaleY,
            scale: [scaleX, scaleY, 1],
            verticalTugCss,
            idleNudgeZAngleKick,
            shader,
        };
    }
}
