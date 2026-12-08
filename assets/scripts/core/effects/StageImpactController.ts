/**
 * Pure TypeScript controller for high-rarity stage impact shake and radial screen-flare,
 * ported from `F:\proj\prism-holo-pack\src\main.js:1001-1008, 1785` and
 * `F:\proj\prism-holo-pack\src\styles.css:5, 398-444, 2155-2163`.
 *
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

export type StageImpactKind = 'none' | 'ultra' | 'secret';

export interface StageImpactFrame {
    shakeKind: StageImpactKind;
    flareKind: StageImpactKind;
    shakeActive: boolean;
    flareActive: boolean;
    /** Horizontal stage offset in CSS pixels (+right). */
    shakeXCss: number;
    /** Vertical stage offset in CSS pixels (+down). */
    shakeYCss: number;
    /** Radial flare opacity in [0, 0.96]. */
    flareOpacity: number;
    shakeElapsedSec: number;
    shakeDurationSec: number;
    flareElapsedSec: number;
    flareDurationSec: number;
    impactTriggerCount: number;
}

interface ShakeKeyframe {
    readonly t: number;
    readonly x: number;
    readonly y: number;
}

const ULTRA_SHAKE_DURATION_SEC = 0.26;
const SECRET_SHAKE_DURATION_SEC = 0.38;
const ULTRA_FLARE_DURATION_SEC = 0.44;
const SECRET_FLARE_DURATION_SEC = 0.58;
const FLARE_PEAK_OPACITY = 0.96;

// `styles.css:430-443`
const ULTRA_SHAKE_KEYFRAMES: readonly ShakeKeyframe[] = [
    { t: 0.0, x: 0, y: 0 },
    { t: 0.25, x: -4, y: 3 },
    { t: 0.55, x: 4, y: -2 },
    { t: 0.8, x: -2, y: 1 },
    { t: 1.0, x: 0, y: 0 },
];

const SECRET_SHAKE_KEYFRAMES: readonly ShakeKeyframe[] = [
    { t: 0.0, x: 0, y: 0 },
    { t: 0.18, x: -7, y: 5 },
    { t: 0.38, x: 7, y: -4 },
    { t: 0.6, x: -5, y: -2 },
    { t: 0.82, x: 3, y: 2 },
    { t: 1.0, x: 0, y: 0 },
];

// `styles.css:5`: `--ease-out: cubic-bezier(0.22, 1, 0.36, 1)`
const BEZIER_X1 = 0.22;
const BEZIER_Y1 = 1.0;
const BEZIER_X2 = 0.36;
const BEZIER_Y2 = 1.0;

function sampleCubicBezierCoord(t: number, p1: number, p2: number): number {
    const u = 1 - t;
    return 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t;
}

function sampleCubicBezierSlope(t: number, p1: number, p2: number): number {
    const u = 1 - t;
    return 3 * u * u * p1 + 6 * u * t * (p2 - p1) + 3 * t * t * (1 - p2);
}

/**
 * Evaluates CSS `cubic-bezier(0.22, 1, 0.36, 1)` at normalized progress `u` in `[0, 1]`.
 */
export function solveCubicBezierEaseOut(u: number): number {
    if (!Number.isFinite(u) || u <= 0) return 0;
    if (u >= 1) return 1;

    let lo = 0;
    let hi = 1;
    let t = u;

    for (let i = 0; i < 6; i++) {
        const x = sampleCubicBezierCoord(t, BEZIER_X1, BEZIER_X2) - u;
        if (Math.abs(x) < 1e-6) {
            return sampleCubicBezierCoord(t, BEZIER_Y1, BEZIER_Y2);
        }
        const dx = sampleCubicBezierSlope(t, BEZIER_X1, BEZIER_X2);
        if (Math.abs(dx) < 1e-5) break;
        const next = t - x / dx;
        if (next <= lo || next >= hi) break;
        if (x < 0) lo = t;
        else hi = t;
        t = next;
    }

    for (let i = 0; i < 12; i++) {
        const x = sampleCubicBezierCoord(t, BEZIER_X1, BEZIER_X2);
        if (Math.abs(x - u) < 1e-6) break;
        if (x < u) lo = t;
        else hi = t;
        t = (lo + hi) * 0.5;
    }

    return sampleCubicBezierCoord(t, BEZIER_Y1, BEZIER_Y2);
}

function sampleShakeKeyframes(keyframes: readonly ShakeKeyframe[], p: number, out: [number, number]): void {
    const clampedP = p <= 0 ? 0 : p >= 1 ? 1 : p;
    for (let i = 0; i < keyframes.length - 1; i++) {
        const k0 = keyframes[i];
        const k1 = keyframes[i + 1];
        if (clampedP <= k1.t || i === keyframes.length - 2) {
            const span = Math.max(1e-6, k1.t - k0.t);
            const localU = (clampedP - k0.t) / span;
            const eased = solveCubicBezierEaseOut(localU);
            out[0] = k0.x + (k1.x - k0.x) * eased;
            out[1] = k0.y + (k1.y - k0.y) * eased;
            return;
        }
    }
    out[0] = 0;
    out[1] = 0;
}

export interface StageImpactConfig {
    readonly shakeEnabled?: boolean;
    readonly shakeAmplitudeScale?: number;
    readonly flashEnabled?: boolean;
    readonly flashIntensity?: number;
}

export class StageImpactController {
    private shakeKind: StageImpactKind = 'none';
    private flareKind: StageImpactKind = 'none';
    private shakeElapsedSec = 0;
    private shakeDurationSec = 0;
    private flareElapsedSec = 0;
    private flareDurationSec = 0;
    private reducedMotion = false;
    private shakeEnabled = true;
    private shakeAmplitudeScale = 1;
    private flashEnabled = true;
    private flashIntensity = 1;
    private impactTriggerCount = 0;
    private readonly tmpOffset: [number, number] = [0, 0];

    public setConfig(cfg?: StageImpactConfig): void {
        this.shakeEnabled = cfg?.shakeEnabled ?? true;
        this.shakeAmplitudeScale =
            cfg?.shakeAmplitudeScale !== undefined && Number.isFinite(cfg.shakeAmplitudeScale)
                ? Math.max(0, Math.min(2, cfg.shakeAmplitudeScale))
                : 1;
        this.flashEnabled = cfg?.flashEnabled ?? true;
        this.flashIntensity =
            cfg?.flashIntensity !== undefined && Number.isFinite(cfg.flashIntensity)
                ? Math.max(0, Math.min(2, cfg.flashIntensity))
                : 1;
        if (!this.shakeEnabled || this.shakeAmplitudeScale <= 0) {
            this.shakeKind = 'none';
            this.shakeElapsedSec = 0;
            this.shakeDurationSec = 0;
        }
        if (!this.flashEnabled || this.flashIntensity <= 0) {
            this.flareKind = 'none';
            this.flareElapsedSec = 0;
            this.flareDurationSec = 0;
        }
    }

    public setReducedMotion(enabled: boolean): void {
        this.reducedMotion = enabled;
        if (enabled) {
            this.reset();
        }
    }

    public getReducedMotion(): boolean {
        return this.reducedMotion;
    }

    /**
     * Triggers `ultra` or `secret` stage shake + radial flare (`main.js:1001-1008`).
     * Replacing an in-progress impact cleanly restarts both timers from 0.
     */
    public trigger(rarity: string, reducedMotion = this.reducedMotion): boolean {
        this.reducedMotion = reducedMotion;
        if (reducedMotion) {
            this.reset();
            return false;
        }

        const kind: StageImpactKind = rarity === 'secret' ? 'secret' : rarity === 'ultra' ? 'ultra' : 'none';
        if (kind === 'none') {
            return false;
        }

        const wantShake = this.shakeEnabled && this.shakeAmplitudeScale > 0;
        const wantFlash = this.flashEnabled && this.flashIntensity > 0;
        if (!wantShake && !wantFlash) {
            return false;
        }

        if (wantShake) {
            this.shakeKind = kind;
            this.shakeElapsedSec = 0;
            this.shakeDurationSec = kind === 'secret' ? SECRET_SHAKE_DURATION_SEC : ULTRA_SHAKE_DURATION_SEC;
        } else {
            this.shakeKind = 'none';
            this.shakeElapsedSec = 0;
            this.shakeDurationSec = 0;
        }
        if (wantFlash) {
            this.flareKind = kind;
            this.flareElapsedSec = 0;
            this.flareDurationSec = kind === 'secret' ? SECRET_FLARE_DURATION_SEC : ULTRA_FLARE_DURATION_SEC;
        } else {
            this.flareKind = 'none';
            this.flareElapsedSec = 0;
            this.flareDurationSec = 0;
        }
        this.impactTriggerCount++;
        return true;
    }

    public reset(): void {
        this.shakeKind = 'none';
        this.flareKind = 'none';
        this.shakeElapsedSec = 0;
        this.shakeDurationSec = 0;
        this.flareElapsedSec = 0;
        this.flareDurationSec = 0;
    }

    public step(dt: number, out?: StageImpactFrame): StageImpactFrame {
        const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;

        if (this.shakeKind !== 'none' && safeDt > 0) {
            this.shakeElapsedSec += safeDt;
            if (this.shakeElapsedSec >= this.shakeDurationSec) {
                this.shakeKind = 'none';
                this.shakeElapsedSec = 0;
                this.shakeDurationSec = 0;
            }
        }

        if (this.flareKind !== 'none' && safeDt > 0) {
            this.flareElapsedSec += safeDt;
            if (this.flareElapsedSec >= this.flareDurationSec) {
                this.flareKind = 'none';
                this.flareElapsedSec = 0;
                this.flareDurationSec = 0;
            }
        }

        return this.getFrame(out);
    }

    public getFrame(
        out: StageImpactFrame = {
            shakeKind: 'none',
            flareKind: 'none',
            shakeActive: false,
            flareActive: false,
            shakeXCss: 0,
            shakeYCss: 0,
            flareOpacity: 0,
            shakeElapsedSec: 0,
            shakeDurationSec: 0,
            flareElapsedSec: 0,
            flareDurationSec: 0,
            impactTriggerCount: 0,
        },
    ): StageImpactFrame {
        const shakeActive =
            !this.reducedMotion &&
            this.shakeEnabled &&
            this.shakeAmplitudeScale > 0 &&
            this.shakeKind !== 'none' &&
            this.shakeDurationSec > 0;
        const flareActive =
            !this.reducedMotion &&
            this.flashEnabled &&
            this.flashIntensity > 0 &&
            this.flareKind !== 'none' &&
            this.flareDurationSec > 0;

        let shakeXCss = 0;
        let shakeYCss = 0;
        if (shakeActive) {
            const p = this.shakeElapsedSec / this.shakeDurationSec;
            const table = this.shakeKind === 'secret' ? SECRET_SHAKE_KEYFRAMES : ULTRA_SHAKE_KEYFRAMES;
            sampleShakeKeyframes(table, p, this.tmpOffset);
            shakeXCss = this.tmpOffset[0] * this.shakeAmplitudeScale;
            shakeYCss = this.tmpOffset[1] * this.shakeAmplitudeScale;
        }

        let flareOpacity = 0;
        if (flareActive) {
            const p = this.flareElapsedSec / this.flareDurationSec;
            const eased = solveCubicBezierEaseOut(p);
            flareOpacity = Math.min(1, Math.max(0, FLARE_PEAK_OPACITY * this.flashIntensity * (1 - eased)));
        }

        out.shakeKind = shakeActive ? this.shakeKind : 'none';
        out.flareKind = flareActive ? this.flareKind : 'none';
        out.shakeActive = shakeActive;
        out.flareActive = flareActive;
        out.shakeXCss = shakeXCss;
        out.shakeYCss = shakeYCss;
        out.flareOpacity = flareOpacity;
        out.shakeElapsedSec = this.shakeElapsedSec;
        out.shakeDurationSec = this.shakeDurationSec;
        out.flareElapsedSec = this.flareElapsedSec;
        out.flareDurationSec = this.flareDurationSec;
        out.impactTriggerCount = this.impactTriggerCount;
        return out;
    }
}
