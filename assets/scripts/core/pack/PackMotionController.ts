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
export type PackStageState = 'enter' | 'idle';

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
    /** Dynamic foil shader uniforms matching `main.js:2176-2180`. */
    shader: PackShaderUniformState;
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
        ];
    }

    public getStageState(): PackStageState {
        return this.stageState;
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
     * Subtle recoil/rattle kick during active tear progression (`main.js:2093-2094`).
     */
    public applyTearKick(dyWorld: number, drzCocosDeg: number): void {
        this.packPose.y.v += dyWorld;
        this.packPose.rz.v += drzCocosDeg;
    }

    /**
     * Triggers the exact burst recoil on `triggerPackBurst` (`main.js:1745-1766`):
     * - Smoothly zero `rx` / `ry` with `response = 0.3`
     * - Downward recoil velocity impulse (`+320 px/s` CSS -> `-320 * pxToWorld` Cocos)
     * - Rotational snap impulse (`rz.v -= dir * 40` CSS -> `+dir * 40` Cocos)
     */
    public enterBurstRecoil(direction: 1 | -1, pxToWorld: number): void {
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
        burstActive = false,
    ): PackMotionFrameState {
        const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
        this.clockSec += safeDt;

        if (this.stageState === 'enter') {
            this.enterElapsedSec += safeDt;
            if (reducedMotion || this.enterElapsedSec >= 0.9) {
                this.stageState = 'idle';
            }
        }

        const motionScale = reducedMotion ? 0 : 1;
        const tiltFactor = reducedMotion ? 0.5 : 1;

        if (burstActive) {
            // Keep rx/ry returning to 0 while packFall overrides rz.to (`main.js:1747-1748, 2165`)
            this.packPose.x.to = 0;
            this.packPose.y.to = 0;
            this.packPose.rx.to = 0;
            this.packPose.ry.to = 0;
        } else if (viewMode === 'interactive') {
            const nx = pointer.inside ? clamp(pointer.nx, -1, 1) : 0;
            const ny = pointer.inside ? clamp(pointer.ny, -1, 1) : 0;

            // Hover amplitude 7px / 410px * 2.0 world height ≈ 0.034 world units
            this.packPose.x.to = 0;
            this.packPose.y.to = -Math.sin(this.clockSec * 1.4) * 0.034 * motionScale;
            this.packPose.ry.to = nx * 22 * tiltFactor;
            // CSS: rx.to = -ny * 16; Cocos euler.x = -CSS_rx = +ny * 16
            // Moving mouse up (ny = -1) tilts top edge backward (-rx in Cocos).
            this.packPose.rx.to = ny * 16 * tiltFactor;
            // CSS: rz.to = sin(t*0.9)*1.6; Cocos euler.z = -CSS_rz
            this.packPose.rz.to = -Math.sin(this.clockSec * 0.9) * 1.6 * motionScale;

            if (this.stageState === 'idle' && motionScale && this.clockSec > this.nextIdleNudgeSec) {
                this.packPose.rz.v += (this.rng() < 0.5 ? -1 : 1) * 68;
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

        // Blink scheduler (`main.js:2050-2053, 326-332`: 2.2..5.4s interval, 165ms duration)
        if (this.clockSec > this.nextBlinkSec) {
            this.nextBlinkSec = this.clockSec + 2.2 + this.rng() * 3.2;
            if (motionScale) {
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
                // Cubic ease-in-out approximation matching CSS cubic-bezier(0.77, 0, 0.175, 1)
                const eased = tri * tri * (3 - 2 * tri);
                eyeScaleY = 1 - 0.92 * eased;
            }
        }

        stepSprings(this.allSprings, safeDt);

        // Shader parameters (`main.js:2176-2180`), mapped back to CSS rx convention (`cssRx = -cocosRx`)
        const ry = this.packPose.ry.x;
        const cssRx = -this.packPose.rx.x;
        const shader: PackShaderUniformState = {
            glintX: clamp(-ry * 0.12, -1.5, 3),
            glintOpacity: clamp(0.8 - ry * 0.012, 0.45, 1),
            shinePosition: clamp(50 + ry * 1.2, 20, 80),
            shineOpacity: clamp(0.85 + cssRx * 0.015, 0.5, 1),
            hueShift: clamp(ry * 1.2 + cssRx * 0.8, -22, 22),
        };

        return {
            stageState: this.stageState,
            position: [this.packPose.x.x, this.packPose.y.x, 0],
            eulerDeg: [this.packPose.rx.x, this.packPose.ry.x, this.packPose.rz.x],
            pupilOffset: [this.pupilOffset.x.x, this.pupilOffset.y.x],
            eyeScaleY,
            shader,
        };
    }
}
