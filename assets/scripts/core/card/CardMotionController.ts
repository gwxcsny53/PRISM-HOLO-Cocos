/**
 * Pure TypeScript card spring physics, flip reveal, idle/hover/zoom motion,
 * character 90-deg pop-out, blink & Joy expressions, and back suspense aura.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\main.js` and `src\styles.css`.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import { SpringValue, createSpringGroup, stepSprings } from '../pack/SpringValue';
import {
    type CardDefinition,
    type CardFoilVariant,
    type CardRarity,
    RARITY_META,
} from './CardData';
import {
    type OpticalHoloParams,
    computeOpticalHoloParamsInto,
    cssCardRotationToQuat,
    mapCssPoseToCocosWorld,
} from './CardHoloData';

/** Exact 31-sample `--spring-css` easing LUT (`styles.css:6-10`). */
export const SPRING_CSS_LUT: readonly number[] = [
    0, 0.055, 0.193, 0.378, 0.577, 0.767, 0.93, 1.056, 1.142, 1.19, 1.205,
    1.195, 1.167, 1.13, 1.089, 1.05, 1.016, 0.99, 0.972, 0.961, 0.958,
    0.96, 0.965, 0.973, 0.981, 0.989, 0.996, 1.002, 1.006, 1.008, 1,
];

export const REVEAL_IMPULSE_Z_NORMAL = 280;
export const REVEAL_IMPULSE_Y_NORMAL = -135;
export const REVEAL_IMPULSE_Z_HIGH = 540;
export const REVEAL_IMPULSE_Y_HIGH = -250;
export const ZOOM_CLICK_GUARD_SEC = 0.24;
export const TOUCH_HOLD_DURATION_SEC = 1.1;
export const BLINK_DURATION_SEC = 0.165;
export const AUTO_FLIP_BASE_MS = 110;
export const AUTO_FLIP_SLOT_STEP_MS = 85;

export interface CardFanPose {
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    rz: number;
    s: number;
}

export interface CardViewportMetrics {
    viewportWidthCss: number;
    viewportHeightCss: number;
    referenceCardWidthCss: number;
    cardWorldWidth: number;
    cameraDistanceZ: number;
    /** Optional Cocos mobile safe-area clamp multiplier applied when zoomed projected size exceeds viewport bounds. */
    zoomSafeScaleMultiplier?: number;
}

export interface CardBackAuraFrame {
    active: boolean;
    /** RGB `[0..1]` for outer glow & border edge */
    glowRgb: [number, number, number];
    /** Normalized glow intensity `[0..1]` */
    glowAlpha: number;
    /** Edge rim RGB `[0..1]` */
    borderRgb: [number, number, number];
    /** Secret pulse phase `[0..1]` */
    pulsePhase: number;
    /** Back crest scale (`1.0` .. `1.14`) */
    crestScale: number;
    /** Back crest hover boost `[0..1]` */
    crestGlow: number;
}

export interface CardExpressionFrame {
    eyeScaleY: number;
    normalOpacity: number;
    normalScale: number;
    joyOpacity: number;
    joyScale: number;
    isBlinking: boolean;
    joyActive: boolean;
}

export interface CardMotionFrame {
    clockSec: number;
    settled: boolean;
    revealed: boolean;
    frontShown: boolean;
    hovered: boolean;
    zoomed: boolean;
    kbFocused: boolean;
    reducedMotion: boolean;
    rarity: CardRarity;
    variant: CardFoilVariant;
    /** CSS pixels & degrees */
    cssX: number;
    cssY: number;
    cssZ: number;
    cssScale: number;
    rxDeg: number;
    tiltRyDeg: number;
    flipDeg: number;
    totalRyDeg: number;
    rzDeg: number;
    /** World transform for Cocos card root */
    worldPosition: [number, number, number];
    worldQuaternion: [number, number, number, number];
    worldScale: number;
    /** Character Z-pop & visibility */
    charPopWorldZOffset: number;
    charOpacity: number;
    charShadowAlpha: number;
    /** Optical params computed solely from `(rxDeg, tiltRyDeg)` */
    optics: OpticalHoloParams;
    /** Back suspense aura & crest */
    backAura: CardBackAuraFrame;
    /** Character blink & Joy weights */
    expression: CardExpressionFrame;
    /** Active target tilt coords `[0..1]` */
    hx: number;
    hy: number;
}

export type CardActivationOutcome = 'ignored' | 'revealed' | 'cooldown' | 'zoomed' | 'unzoomed';

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

function clamp01(v: number): number {
    return clamp(v, 0, 1);
}

/** Linearly samples the exact 31-point `--spring-css` curve for `t in [0, 1]`. */
export function evaluateSpringCssLut(t: number): number {
    if (t <= 0) return SPRING_CSS_LUT[0];
    if (t >= 1) return SPRING_CSS_LUT[SPRING_CSS_LUT.length - 1];
    const scaled = t * (SPRING_CSS_LUT.length - 1);
    const i0 = Math.floor(scaled);
    const i1 = Math.min(SPRING_CSS_LUT.length - 1, i0 + 1);
    const frac = scaled - i0;
    return SPRING_CSS_LUT[i0] + (SPRING_CSS_LUT[i1] - SPRING_CSS_LUT[i0]) * frac;
}

/** Evaluates `cubic-bezier(0.77, 0, 0.175, 1)` (blink easing, `main.js:330`). */
export function evaluateEaseInOutQuart(t: number): number {
    const u = clamp01(t);
    if (u < 0.5) return 8 * u * u * u * u;
    const f = -2 * u + 2;
    return 1 - (f * f * f * f) * 0.5;
}

function parseHexRgb01(hex: string): [number, number, number] {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return [1, 1, 1];
    const n = parseInt(clean, 16);
    if (!Number.isFinite(n)) return [1, 1, 1];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function lerpRgbInto(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    t: number,
    out: [number, number, number],
): void {
    const u = clamp01(t);
    out[0] = a[0] + (b[0] - a[0]) * u;
    out[1] = a[1] + (b[1] - a[1]) * u;
    out[2] = a[2] + (b[2] - a[2]) * u;
}

const SECRET_EDGE_PINK: readonly [number, number, number] = parseHexRgb01('#ff66dc');
const SECRET_EDGE_CYAN: readonly [number, number, number] = parseHexRgb01('#5ce6ff');
const SECRET_GLOW_PINK: readonly [number, number, number] = [1, 92 / 255, 214 / 255];
const SECRET_GLOW_CYAN: readonly [number, number, number] = [92 / 255, 230 / 255, 1];

export interface CardMotionResetOptions {
    variant?: CardFoilVariant;
    reducedMotion?: boolean;
    slotIndex?: number;
    cardIdx?: number;
    fanPose?: Partial<CardFanPose>;
    settled?: boolean;
    /** Optional initial front/revealed state (rarely used in tests). */
    startRevealed?: boolean;
}

/**
 * Pure TS state & physics core for one interactive collectible card.
 * Designed for S2.3.3 single-card inspection and S2.3.4 `setSettled(slotPose, slotIndex)` integration.
 */
export class CardMotionController {
    public settled = true;
    public revealed = false;
    public frontShown = false;
    public hovered = false;
    public wasHovered = false;
    public zoomed = false;
    public kbFocused = false;
    public touchHoldUntil = 0;
    public flippedAt = -10;
    public autoFlipScheduled = false;
    public slotIndex = 0;
    public cardIdx = 0;
    public clockSec = 0;
    public hx = 0.5;
    public hy = 0.5;

    public readonly flip: SpringValue;
    public readonly pose: ReturnType<typeof createSpringGroup<Record<keyof CardFanPose, number>>>;
    public fan: CardFanPose = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1 };

    private card: CardDefinition;
    private variant: CardFoilVariant = 'none';
    private reducedMotion = false;
    private autoRevealMode: 'common-none' | 'none' | 'all' = 'common-none';
    private allowZoom = true;
    private hoverTargetActive = false;
    private paused = false;
    public externalDisplayMode: 'normal' | 'retreat-for-zoom' = 'normal';

    private autoFlipDueSec = Number.POSITIVE_INFINITY;
    private revealSettledFired = false;
    private onCardRevealedCb: ((card: CardDefinition, variant: CardFoilVariant) => void) | null = null;
    private onRevealSettledCb: ((card: CardDefinition, variant: CardFoilVariant) => void) | null = null;
    private onHoverChangeCb: ((hovered: boolean, revealed: boolean, rarity: CardRarity) => void) | null = null;

    // Character pop-out & ground shadow transition timers (`styles.css:1412, 1245`)
    private frontShownAtSec = -10;
    private charPopElapsed = 0;
    private charOpacityElapsed = 0;
    private charShadowElapsed = 0;

    // Blink scheduler (`main.js:326-333, 1276, 2280-2283`)
    private rng: () => number;
    private nextBlinkSec = 1.6;
    private blinkStartedAtSec = -10;
    private blinkCount = 0;

    // Joy vs Normal transition clocks (`styles.css:870, 882, 890`)
    private joyEnterElapsed = 0;
    private normalVisProgress = 1; // 1 = normal visible, 0 = hidden under joy
    private normalScaleProgress = 1; // 1 = normal scale 1, 0 = scale 0.7
    private joyOpacityProgress = 0;
    private joyScaleElapsed = 0;
    private prevJoyTarget = false;

    // Back crest hover clocks (`styles.css:1147, 1200`)
    private crestScaleElapsed = 0;
    private crestGlowProgress = 0;
    private crestHoverDirection: 1 | -1 = -1;

    private rarityAuraRgb: [number, number, number] = [0.5, 0.5, 0.5];
    private readonly springList: SpringValue[];

    private readonly frame: CardMotionFrame = {
        clockSec: 0,
        settled: true,
        revealed: false,
        frontShown: false,
        hovered: false,
        zoomed: false,
        kbFocused: false,
        reducedMotion: false,
        rarity: 'common',
        variant: 'none',
        cssX: 0,
        cssY: 0,
        cssZ: 0,
        cssScale: 1,
        rxDeg: 0,
        tiltRyDeg: 0,
        flipDeg: 180,
        totalRyDeg: 180,
        rzDeg: 0,
        worldPosition: [0, 0, 0],
        worldQuaternion: [0, 0, 0, 1],
        worldScale: 1,
        charPopWorldZOffset: 0,
        charOpacity: 0,
        charShadowAlpha: 0,
        optics: {
            rxDeg: 0,
            tiltRyDeg: 0,
            nx: 0,
            ny: 0,
            px: 50,
            py: 50,
            pxNorm: 0.5,
            pyNorm: 0.5,
            hyp: 0,
        },
        backAura: {
            active: false,
            glowRgb: [0, 0, 0],
            glowAlpha: 0,
            borderRgb: [0, 0, 0],
            pulsePhase: 0,
            crestScale: 1,
            crestGlow: 0,
        },
        expression: {
            eyeScaleY: 1,
            normalOpacity: 1,
            normalScale: 1,
            joyOpacity: 0,
            joyScale: 0.86,
            isBlinking: false,
            joyActive: false,
        },
        hx: 0.5,
        hy: 0.5,
    };

    constructor(card: CardDefinition, rng: () => number = Math.random) {
        this.card = card;
        this.rng = rng;
        this.flip = new SpringValue(180, 0.46, 0.24);
        this.pose = createSpringGroup<Record<keyof CardFanPose, number>>(
            { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1 },
            0.5,
            0.22,
        );
        this.springList = [
            this.pose.x,
            this.pose.y,
            this.pose.z,
            this.pose.rx,
            this.pose.ry,
            this.pose.rz,
            this.pose.s,
            this.flip,
        ];
        this.resetForCard(card);
    }

    public setCallbacks(cbs: {
        onCardRevealed?: (card: CardDefinition, variant: CardFoilVariant) => void;
        onRevealAnimationSettled?: (card: CardDefinition, variant: CardFoilVariant) => void;
        onHoverChange?: (hovered: boolean, revealed: boolean, rarity: CardRarity) => void;
    }): void {
        this.onCardRevealedCb = cbs.onCardRevealed ?? null;
        this.onRevealSettledCb = cbs.onRevealSettled ?? null;
        this.onHoverChangeCb = cbs.onHoverChange ?? null;
    }

    public setReducedMotion(enabled: boolean): void {
        if (this.reducedMotion === enabled) return;
        this.reducedMotion = enabled;
        if (enabled && this.settled && !this.revealed) {
            // Reduced motion: Common None reveals immediately; flip & pop settle cleanly
            if (this.shouldAutoFlip()) {
                this.reveal();
            }
        }
        if (enabled && this.revealed) {
            this.flip.x = 0;
            this.flip.to = 0;
            this.flip.v = 0;
            this.frontShown = true;
            this.charPopElapsed = 0.65;
            this.charOpacityElapsed = 0.14;
            this.charShadowElapsed = 0.4;
        }
    }

    public isReducedMotion(): boolean {
        return this.reducedMotion;
    }

    public setPaused(paused: boolean): void {
        this.paused = paused;
        if (paused) {
            this.cancelAutoFlip();
        }
    }

    /**
     * S2.3.4 integration contract: marks card as settled in a fan slot and schedules auto-flip if eligible.
     * When `preserveCurrentPose = true` (hand-off from orbit), keeps live spring state to avoid jumps.
     */
    public setSettled(slotPose: Partial<CardFanPose>, slotIndex = 0, preserveCurrentPose = false): void {
        this.slotIndex = slotIndex;
        this.fan = {
            x: slotPose.x ?? 0,
            y: slotPose.y ?? 0,
            z: slotPose.z ?? 0,
            rx: slotPose.rx ?? 0,
            ry: slotPose.ry ?? 0,
            rz: slotPose.rz ?? 0,
            s: slotPose.s ?? 1,
        };
        if (!preserveCurrentPose) {
            this.pose.x.reset(this.fan.x);
            this.pose.y.reset(this.fan.y);
            this.pose.z.reset(this.fan.z);
            this.pose.rx.reset(this.fan.rx);
            this.pose.ry.reset(this.fan.ry);
            this.pose.rz.reset(this.fan.rz);
            this.pose.s.reset(this.fan.s);
        }
        this.pose.x.configure(0.5, 0.22);
        this.pose.y.configure(0.5, 0.22);
        this.pose.z.configure(0.5, 0.22);
        this.pose.rx.configure(0.5, 0.22);
        this.pose.ry.configure(0.5, 0.22);
        this.pose.rz.configure(0.5, 0.22);
        this.pose.s.configure(0.5, 0.22);
        this.settled = true;

        this.scheduleAutoFlipIfCommon();
    }

    /** Updates fan slot target cleanly on viewport resize without resetting revealed/autoFlip state. */
    public updateFanPose(slotPose: Partial<CardFanPose>): void {
        if (slotPose.x !== undefined) this.fan.x = slotPose.x;
        if (slotPose.y !== undefined) this.fan.y = slotPose.y;
        if (slotPose.z !== undefined) this.fan.z = slotPose.z;
        if (slotPose.rx !== undefined) this.fan.rx = slotPose.rx;
        if (slotPose.ry !== undefined) this.fan.ry = slotPose.ry;
        if (slotPose.rz !== undefined) this.fan.rz = slotPose.rz;
        if (slotPose.s !== undefined) this.fan.s = slotPose.s;
    }

    /** Explicit spread display override so neighbor retreat during another card's zoom is never overwritten. */
    public setExternalDisplayMode(mode: 'normal' | 'retreat-for-zoom'): void {
        this.externalDisplayMode = mode;
    }

    public resetForCard(card: CardDefinition, opts: CardMotionResetOptions = {}): void {
        this.card = card;
        this.variant = opts.variant ?? 'none';
        if (opts.reducedMotion !== undefined) {
            this.reducedMotion = opts.reducedMotion;
        }
        this.slotIndex = opts.slotIndex ?? 0;
        this.cardIdx = opts.cardIdx ?? 0;
        const fp = opts.fanPose ?? {};
        this.fan = {
            x: fp.x ?? 0,
            y: fp.y ?? 0,
            z: fp.z ?? 0,
            rx: fp.rx ?? 0,
            ry: fp.ry ?? 0,
            rz: fp.rz ?? 0,
            s: fp.s ?? 1,
        };

        this.pose.x.reset(this.fan.x);
        this.pose.y.reset(this.fan.y);
        this.pose.z.reset(this.fan.z);
        this.pose.rx.reset(this.fan.rx);
        this.pose.ry.reset(this.fan.ry);
        this.pose.rz.reset(this.fan.rz);
        this.pose.s.reset(this.fan.s);
        this.pose.x.configure(0.5, 0.22);
        this.pose.y.configure(0.5, 0.22);
        this.pose.z.configure(0.5, 0.22);
        this.pose.rx.configure(0.5, 0.22);
        this.pose.ry.configure(0.5, 0.22);
        this.pose.rz.configure(0.5, 0.22);
        this.pose.s.configure(0.5, 0.22);

        this.flip.reset(180);
        this.flip.configure(0.46, 0.24);

        this.settled = opts.settled ?? true;
        this.revealed = false;
        this.frontShown = false;
        this.hovered = false;
        this.wasHovered = false;
        this.zoomed = false;
        this.kbFocused = false;
        this.hoverTargetActive = false;
        this.externalDisplayMode = 'normal';
        this.touchHoldUntil = 0;
        this.flippedAt = -10;
        this.autoFlipScheduled = false;
        this.autoFlipDueSec = Number.POSITIVE_INFINITY;
        this.revealSettledFired = false;
        this.hx = 0.5;
        this.hy = 0.5;

        this.frontShownAtSec = -10;
        this.charPopElapsed = 0;
        this.charOpacityElapsed = 0;
        this.charShadowElapsed = 0;

        this.nextBlinkSec = this.clockSec + this.randRange(0.8, 3.2);
        this.blinkStartedAtSec = -10;
        this.blinkCount = 0;

        this.joyEnterElapsed = 0;
        this.normalVisProgress = 1;
        this.normalScaleProgress = 1;
        this.joyOpacityProgress = 0;
        this.joyScaleElapsed = 0;
        this.prevJoyTarget = false;

        this.crestScaleElapsed = 0;
        this.crestGlowProgress = 0;
        this.crestHoverDirection = -1;

        this.rarityAuraRgb = parseHexRgb01(RARITY_META[card.rarity].aura);

        if (opts.startRevealed) {
            this.reveal();
        } else if (this.settled) {
            this.scheduleAutoFlipIfCommon();
        }
    }

    public cancelAutoFlip(): void {
        this.autoFlipDueSec = Number.POSITIVE_INFINITY;
    }

    public setAutoRevealMode(mode: 'common-none' | 'none' | 'all'): void {
        this.autoRevealMode = mode;
    }

    public getAutoRevealMode(): 'common-none' | 'none' | 'all' {
        return this.autoRevealMode;
    }

    public setAllowZoom(allowed: boolean): void {
        this.allowZoom = Boolean(allowed);
        if (!this.allowZoom && this.zoomed) {
            this.zoomed = false;
        }
    }

    public shouldAutoFlip(): boolean {
        if (this.autoRevealMode === 'none') return false;
        if (this.autoRevealMode === 'all') return true;
        return Boolean(RARITY_META[this.card.rarity].autoFlip) && this.variant === 'none';
    }

    private scheduleAutoFlipIfCommon(): void {
        if (this.autoFlipScheduled) return;
        this.autoFlipScheduled = true;
        if (!this.shouldAutoFlip() || this.paused) return;

        if (this.reducedMotion) {
            this.reveal();
        } else {
            const delaySec = (AUTO_FLIP_BASE_MS + this.slotIndex * AUTO_FLIP_SLOT_STEP_MS) / 1000;
            this.autoFlipDueSec = this.clockSec + delaySec;
        }
    }

    /** Exact `flipCard` transition (`main.js:1198-1241`). Only unrevealed settled cards can reveal once. */
    public reveal(): boolean {
        if (!this.settled || this.revealed) return false;

        this.revealed = true;
        this.flippedAt = this.clockSec;
        this.autoFlipDueSec = Number.POSITIVE_INFINITY;

        const rank = RARITY_META[this.card.rarity].rank;
        this.flip.configure(rank >= 4 ? 0.58 : 0.44, 0.25);
        this.flip.to = 0;

        if (!this.reducedMotion) {
            this.pose.z.v += rank >= 4 ? REVEAL_IMPULSE_Z_HIGH : REVEAL_IMPULSE_Z_NORMAL;
            this.pose.y.v += rank >= 4 ? REVEAL_IMPULSE_Y_HIGH : REVEAL_IMPULSE_Y_NORMAL;
        } else {
            this.flip.x = 0;
            this.flip.v = 0;
            this.enterFrontShown(true);
        }

        this.onCardRevealedCb?.(this.card, this.variant);
        return true;
    }

    public setPointerHover(active: boolean, hx = 0.5, hy = 0.5, isTouch = false): void {
        this.hoverTargetActive = active;
        if (active) {
            this.hx = clamp01(hx);
            this.hy = clamp01(hy);
            if (isTouch) {
                this.touchHoldUntil = this.clockSec + TOUCH_HOLD_DURATION_SEC;
            }
        }
    }

    public refreshTouchHold(): void {
        this.touchHoldUntil = this.clockSec + TOUCH_HOLD_DURATION_SEC;
    }

    public clearHoverAndTouch(): void {
        this.hoverTargetActive = false;
        this.externalDisplayMode = 'normal';
        this.touchHoldUntil = 0;
    }

    public setKeyboardFocus(focused: boolean): void {
        this.kbFocused = focused;
    }

    /** Handles card click / Enter / Space activation (`main.js:1310-1320`). */
    public handleActivate(): CardActivationOutcome {
        if (!this.settled) return 'ignored';
        if (!this.revealed) {
            this.reveal();
            return 'revealed';
        }
        if (!this.allowZoom) {
            if (this.zoomed) {
                this.zoomed = false;
                return 'unzoomed';
            }
            return 'ignored';
        }
        if (this.clockSec - this.flippedAt < ZOOM_CLICK_GUARD_SEC) {
            return 'cooldown';
        }
        this.zoomed = !this.zoomed;
        return this.zoomed ? 'zoomed' : 'unzoomed';
    }

    public exitZoom(): boolean {
        if (!this.zoomed) return false;
        this.zoomed = false;
        return true;
    }

    public step(dt: number, viewport: CardViewportMetrics, depthZBiasWorld = 0): CardMotionFrame {
        const clampedDt = !this.paused && Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
        this.clockSec += clampedDt;
        const motionScale = this.reducedMotion ? 0 : 1;

        if (!this.paused && this.settled && !this.revealed && this.clockSec >= this.autoFlipDueSec) {
            this.reveal();
        }

        if (!this.paused && this.settled) {
            const retreating = this.externalDisplayMode === 'retreat-for-zoom';
            const active =
                !retreating &&
                (this.zoomed ||
                    this.hoverTargetActive ||
                    this.clockSec < this.touchHoldUntil ||
                    this.kbFocused);
            this.hovered = active;

            if (this.kbFocused && !this.hoverTargetActive && !this.zoomed) {
                this.hx = 0.5 + Math.sin(this.clockSec * 1.7) * 0.22 * motionScale;
                this.hy = 0.5 + Math.cos(this.clockSec * 1.3) * 0.16 * motionScale;
            }

            if (active !== this.wasHovered) {
                this.wasHovered = active;
                this.onHoverChangeCb?.(active, this.revealed, this.card.rarity);
            }

            // Blink scheduler when revealed (`main.js:2280-2283`)
            if (motionScale > 0 && this.revealed && this.clockSec > this.nextBlinkSec) {
                this.nextBlinkSec = this.clockSec + this.randRange(2.2, 5.4);
                this.blinkStartedAtSec = this.clockSec;
                this.blinkCount = this.rng() < 0.25 ? 2 : 1;
            }

            const f = this.fan;
            const rank = RARITY_META[this.card.rarity].rank;
            const idleWave = this.clockSec * 0.8 + this.cardIdx * 1.9;
            const suspenseTremor =
                !this.revealed && active && motionScale > 0 && rank >= 3
                    ? Math.sin(this.clockSec * 44) * (rank - 1.5) * 0.55
                    : 0;

            if (this.zoomed) {
                const baseScale = Math.min(
                    1.32,
                    (viewport.viewportWidthCss * 0.78) / Math.max(1, viewport.referenceCardWidthCss),
                );
                const safeMul = viewport.zoomSafeScaleMultiplier ?? 1;
                this.pose.x.to = 0;
                this.pose.y.to = -viewport.viewportHeightCss * 0.04;
                this.pose.z.to = 260;
                this.pose.rz.to = 0;
                this.pose.s.to = baseScale * safeMul;
                this.pose.rx.to = (0.5 - this.hy) * 32;
                this.pose.ry.to = (this.hx - 0.5) * 36;
            } else if (this.externalDisplayMode === 'retreat-for-zoom') {
                this.hovered = false;
                this.pose.x.to = f.x * 1.06;
                this.pose.y.to = f.y + 18;
                this.pose.z.to = f.z - 80;
                this.pose.rz.to = f.rz;
                this.pose.s.to = f.s * 0.92;
                this.pose.rx.to = 0;
                this.pose.ry.to = 0;
            } else {
                const tiltSign = this.revealed ? 1 : -1;
                this.pose.x.to = f.x;
                this.pose.s.to = f.s;
                this.pose.y.to = f.y + (active ? -18 : Math.sin(idleWave * 1.2) * 5 * motionScale);
                this.pose.z.to = f.z + (active ? 115 : 0);
                this.pose.rz.to = (active ? f.rz * 0.3 : f.rz) + suspenseTremor;
                this.pose.rx.to = active ? (0.5 - this.hy) * 32 : Math.cos(idleWave * 0.9) * 4 * motionScale;
                this.pose.ry.to = active ? (this.hx - 0.5) * 36 * tiltSign : Math.sin(idleWave) * 8 * motionScale;
            }

            stepSprings(this.springList, clampedDt, 0.05, 240);
        }

        // Front-visible 90-degree crossing triggers independent character pop-out (`main.js:2250-2253`)
        if (!this.frontShown && this.flip.x < 90) {
            this.enterFrontShown(this.reducedMotion);
        }

        if (!this.paused && this.frontShown) {
            if (this.reducedMotion) {
                this.charPopElapsed = 0.65;
                this.charOpacityElapsed = 0.14;
                this.charShadowElapsed = 0.4;
            } else {
                this.charPopElapsed = Math.min(0.65, this.charPopElapsed + clampedDt);
                this.charOpacityElapsed = Math.min(0.14, this.charOpacityElapsed + clampedDt);
                this.charShadowElapsed = Math.min(0.4, this.charShadowElapsed + clampedDt);
            }
        }

        // Reveal animation settle callback
        if (
            this.revealed &&
            !this.revealSettledFired &&
            Math.abs(this.flip.x) < 1.2 &&
            Math.abs(this.flip.v) < 6
        ) {
            this.revealSettledFired = true;
            this.onRevealSettledCb?.(this.card, this.variant);
        }

        // Step expression & crest transitions
        this.stepExpressions(clampedDt);
        this.stepBackAura(clampedDt);

        return this.finalizeFrameOutput(viewport, true, 0, 0, depthZBiasWorld);
    }

    /**
     * S2.3.4 helper: syncs `CardMotionFrame` while card is in `inside` / `ejected` / `orbit`
     * without double-stepping `pose` springs (called after `CardSpreadController` advances ejection/orbit).
     */
    public buildUnmanagedFrame(
        clampedDt: number,
        viewport: CardViewportMetrics,
        isFreeRotation: boolean,
        packRxDeg: number,
        packRyDeg: number,
        depthZBiasWorld = 0,
    ): CardMotionFrame {
        this.clockSec += clampedDt;
        this.stepExpressions(clampedDt);
        this.stepBackAura(clampedDt);
        return this.finalizeFrameOutput(viewport, isFreeRotation, packRxDeg, packRyDeg, depthZBiasWorld);
    }

    private finalizeFrameOutput(
        viewport: CardViewportMetrics,
        isFreeRotation: boolean,
        packRxDeg: number,
        packRyDeg: number,
        depthZBiasWorld: number,
    ): CardMotionFrame {
        // Final pose outputs (`main.js:2321-2341`)
        const rx = isFreeRotation
            ? this.pose.rx.x - clamp(this.pose.y.v * 0.006, -8, 8)
            : packRxDeg;
        const tiltRy = isFreeRotation
            ? this.pose.ry.x + clamp(this.pose.x.v * 0.008, -12, 12)
            : packRyDeg;
        const totalRy = tiltRy + this.flip.x;
        const rz = this.pose.rz.x;

        const fOut = this.frame;
        fOut.clockSec = this.clockSec;
        fOut.settled = this.settled;
        fOut.revealed = this.revealed;
        fOut.frontShown = this.frontShown;
        fOut.hovered = this.hovered;
        fOut.zoomed = this.zoomed;
        fOut.kbFocused = this.kbFocused;
        fOut.reducedMotion = this.reducedMotion;
        fOut.rarity = this.card.rarity;
        fOut.variant = this.variant;
        fOut.cssX = this.pose.x.x;
        fOut.cssY = this.pose.y.x;
        fOut.cssZ = this.pose.z.x;
        fOut.cssScale = this.pose.s.x;
        fOut.rxDeg = rx;
        fOut.tiltRyDeg = tiltRy;
        fOut.flipDeg = this.flip.x;
        fOut.totalRyDeg = totalRy;
        fOut.rzDeg = rz;
        fOut.hx = this.hx;
        fOut.hy = this.hy;

        mapCssPoseToCocosWorld(
            fOut.cssX,
            fOut.cssY,
            fOut.cssZ,
            viewport.referenceCardWidthCss,
            viewport.cardWorldWidth,
            viewport.cameraDistanceZ,
            fOut.worldPosition,
        );
        fOut.worldPosition[2] += depthZBiasWorld;
        cssCardRotationToQuat(rz, rx, totalRy, fOut.worldQuaternion);
        fOut.worldScale = fOut.cssScale;

        // Character Z pop-out: CSS `1px` -> `0.14 * W` over `0.65s --spring-css`
        const startZWorld = (1 / 235.2) * viewport.cardWorldWidth;
        const targetZWorld = 0.14 * viewport.cardWorldWidth;
        const popCurve = this.frontShown ? evaluateSpringCssLut(clamp01(this.charPopElapsed / 0.65)) : 0;
        fOut.charPopWorldZOffset = this.frontShown
            ? startZWorld + (targetZWorld - startZWorld) * popCurve
            : startZWorld;
        fOut.charOpacity = this.frontShown ? clamp01(this.charOpacityElapsed / 0.14) : 0;
        fOut.charShadowAlpha = this.frontShown && this.settled ? clamp01(this.charShadowElapsed / 0.4) : 0;

        if (this.frontShown) {
            computeOpticalHoloParamsInto(rx, tiltRy, fOut.optics);
        }

        return fOut;
    }

    private enterFrontShown(snapImmediate: boolean): void {
        this.frontShown = true;
        this.frontShownAtSec = this.clockSec;
        if (snapImmediate) {
            this.charPopElapsed = 0.65;
            this.charOpacityElapsed = 0.14;
            this.charShadowElapsed = 0.4;
        } else {
            this.charPopElapsed = 0;
            this.charOpacityElapsed = 0;
            this.charShadowElapsed = 0;
        }
    }

    private stepExpressions(dt: number): void {
        const exp = this.frame.expression;
        const joyTarget = this.revealed && this.hovered;

        if (joyTarget !== this.prevJoyTarget) {
            this.prevJoyTarget = joyTarget;
            if (joyTarget) {
                this.joyScaleElapsed = 0;
                this.joyEnterElapsed = 0;
            }
        }

        if (this.reducedMotion) {
            this.normalVisProgress = joyTarget ? 0 : 1;
            this.normalScaleProgress = joyTarget ? 0 : 1;
            this.joyOpacityProgress = joyTarget ? 1 : 0;
            this.joyScaleElapsed = joyTarget ? 0.32 : 0;
        } else {
            const dir = joyTarget ? 1 : -1;
            this.normalVisProgress = clamp01(this.normalVisProgress - dir * (dt / 0.09));
            this.normalScaleProgress = clamp01(this.normalScaleProgress - dir * (dt / 0.14));
            this.joyOpacityProgress = clamp01(this.joyOpacityProgress + dir * (dt / 0.1));
            if (joyTarget) {
                this.joyScaleElapsed = Math.min(0.32, this.joyScaleElapsed + dt);
                this.joyEnterElapsed += dt;
            } else {
                this.joyScaleElapsed = Math.max(0, this.joyScaleElapsed - dt * 1.4);
            }
        }

        // Blink eyeScaleY: 1 -> 0.08 -> 1 over 165ms using cubic-bezier(0.77, 0, 0.175, 1)
        let eyeScaleY = 1;
        let isBlinking = false;
        if (!joyTarget && !this.reducedMotion && this.blinkCount > 0) {
            const elapsedBlink = this.clockSec - this.blinkStartedAtSec;
            const totalBlink = BLINK_DURATION_SEC * this.blinkCount;
            if (elapsedBlink >= 0 && elapsedBlink < totalBlink) {
                isBlinking = true;
                const phase = (elapsedBlink % BLINK_DURATION_SEC) / BLINK_DURATION_SEC;
                const half = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
                eyeScaleY = 1 - (1 - 0.08) * evaluateEaseInOutQuart(half);
            } else if (elapsedBlink >= totalBlink) {
                this.blinkCount = 0;
            }
        }

        exp.eyeScaleY = eyeScaleY;
        exp.isBlinking = isBlinking;
        exp.joyActive = joyTarget;
        exp.normalOpacity = this.normalVisProgress;
        exp.normalScale = 0.7 + 0.3 * this.normalScaleProgress;
        exp.joyOpacity = this.joyOpacityProgress;
        exp.joyScale = joyTarget
            ? 0.86 + 0.14 * evaluateSpringCssLut(clamp01(this.joyScaleElapsed / 0.32))
            : 0.86 + 0.14 * this.joyOpacityProgress;
    }

    private stepBackAura(dt: number): void {
        const aura = this.frame.backAura;
        const shouldGlow = this.settled && !this.revealed && this.card.rarity !== 'common';
        aura.active = shouldGlow;

        if (!shouldGlow) {
            aura.glowAlpha = 0;
            aura.crestScale = 1;
            aura.crestGlow = 0;
            return;
        }

        if (this.card.rarity === 'secret') {
            const pulseT = this.reducedMotion ? 0 : (this.clockSec % 1.5) / 1.5;
            const blend = 0.5 - 0.5 * Math.cos(pulseT * Math.PI * 2); // 0 -> 1 at 50% -> 0 at 100%
            aura.pulsePhase = blend;
            lerpRgbInto(SECRET_GLOW_PINK, SECRET_GLOW_CYAN, blend, aura.glowRgb);
            lerpRgbInto(SECRET_EDGE_PINK, SECRET_EDGE_CYAN, blend, aura.borderRgb);
            aura.glowAlpha = 0.82 + 0.04 * blend;
        } else {
            aura.pulsePhase = 0;
            aura.glowRgb[0] = this.rarityAuraRgb[0];
            aura.glowRgb[1] = this.rarityAuraRgb[1];
            aura.glowRgb[2] = this.rarityAuraRgb[2];
            aura.borderRgb[0] = this.rarityAuraRgb[0];
            aura.borderRgb[1] = this.rarityAuraRgb[1];
            aura.borderRgb[2] = this.rarityAuraRgb[2];
            aura.glowAlpha = 0.88;
        }

        const backHovered = this.settled && !this.revealed && this.hovered;
        this.crestHoverDirection = backHovered ? 1 : -1;
        if (this.reducedMotion) {
            this.crestScaleElapsed = backHovered ? 0.3 : 0;
            this.crestGlowProgress = backHovered ? 1 : 0;
        } else {
            this.crestScaleElapsed = clamp(this.crestScaleElapsed + this.crestHoverDirection * dt, 0, 0.3);
            this.crestGlowProgress = clamp01(this.crestGlowProgress + this.crestHoverDirection * (dt / 0.25));
        }
        aura.crestScale = 1 + 0.14 * evaluateSpringCssLut(clamp01(this.crestScaleElapsed / 0.3));
        aura.crestGlow = this.crestGlowProgress;
    }

    private randRange(min: number, max: number): number {
        return min + (max - min) * this.rng();
    }
}
