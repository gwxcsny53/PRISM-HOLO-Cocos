/**
 * Pure TypeScript pointer, hover, touch, and keyboard state machine for interactive card inspection.
 *
 * Strictly enforces S2.2.3.1 pointer ownership principles + original `main.js:1412-1452, 1908-1995`
 * stable hover region separation and click/zoom/Escape rules.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import { type CardDimensions, DEFAULT_CARD_DIMENSIONS } from './CardGeometry';
import { type CardActivationOutcome, CardMotionController } from './CardMotionController';

/**
 * Cocos Web Pointer drag-vs-click disambiguation threshold in CSS pixels.
 * Prevents touch tilt gestures or micro-drags inside the card from accidentally toggling zoom/reveal.
 * (Documented Cocos input adaptation constraint; separate from hit-test boundary.)
 */
export const CARD_DRAG_THRESHOLD_CSS_PX = 6;

export interface StableCardHoverLayout {
    viewportLeftCss: number;
    viewportTopCss: number;
    viewportWidthCss: number;
    viewportHeightCss: number;
    referenceCardWidthCss: number;
    /** Settled baseline center X in client CSS px. */
    fanCenterClientX: number;
    /** Settled baseline center Y in client CSS px. */
    fanCenterClientY: number;
    /** Settled baseline projected width/height in CSS px (adjusted for `fan.s` & `fan.z`). */
    fanWidthCss: number;
    fanHeightCss: number;
    fanRzDeg: number;
    /** Zoomed reference center X/Y/W/H in client CSS px. */
    zoomCenterClientX: number;
    zoomCenterClientY: number;
    zoomWidthCss: number;
    zoomHeightCss: number;
}

export interface StableHoverResult {
    inside: boolean;
    hx: number;
    hy: number;
}

export interface CardPointerEventInput {
    pointerId: number;
    pointerType: 'mouse' | 'touch' | 'pen' | string;
    button: number;
    clientX: number;
    clientY: number;
    /** Exact 3D ray-plane local hit result (`isLocalCardPointHit`) against live rotated card mesh. */
    strictHitCard3D: boolean;
    overUi: boolean;
}

interface ActiveGestureRecord {
    pointerId: number;
    pointerType: string;
    startedOnCard: boolean;
    startX: number;
    startY: number;
    moved: boolean;
    canceled: boolean;
}

function clamp01(v: number): number {
    return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Strict 3D rounded-rectangle hit test on the card's own local XY plane (`z = 0`).
 * Zero outer padding (`pad = 0`); excludes character Z-pop overhang and back aura bleed.
 */
export function isLocalCardPointHit(
    localX: number,
    localY: number,
    dims: CardDimensions = DEFAULT_CARD_DIMENSIONS,
): boolean {
    if (!Number.isFinite(localX) || !Number.isFinite(localY)) return false;
    const hw = dims.width * 0.5;
    const hh = dims.height * 0.5;
    const r = Math.min(dims.cornerRadius, hw, hh);
    const qx = Math.abs(localX) - (hw - r);
    const qy = Math.abs(localY) - (hh - r);
    const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    const inDist = Math.min(Math.max(qx, qy), 0);
    return outDist + inDist - r <= 1e-5;
}

/**
 * Computes stable `[0, 1]` hover `(hx, hy)` from non-tilting reference geometry (`main.js:1421-1450`),
 * preventing frame-by-frame tilt oscillation from jittering hover entry/exit boundaries.
 */
export function computeStableHover(
    clientX: number,
    clientY: number,
    zoomed: boolean,
    layout: StableCardHoverLayout,
): StableHoverResult {
    if (zoomed) {
        const w = Math.max(1, layout.zoomWidthCss);
        const h = Math.max(1, layout.zoomHeightCss);
        const hx = clamp01((clientX - layout.zoomCenterClientX) / w + 0.5);
        const hy = clamp01((clientY - layout.zoomCenterClientY) / h + 0.5);
        return { inside: true, hx, hy };
    }

    const w = Math.max(1, layout.fanWidthCss);
    const h = Math.max(1, layout.fanHeightCss);
    const rad = (layout.fanRzDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = clientX - layout.fanCenterClientX;
    const dy = clientY - layout.fanCenterClientY;
    const hx = (dx * cos + dy * sin) / w + 0.5;
    const hy = (dy * cos - dx * sin) / h + 0.5;
    const inside = hx >= 0 && hx <= 1 && hy >= 0 && hy <= 1;
    return {
        inside,
        hx: clamp01(hx),
        hy: clamp01(hy),
    };
}

export class CardInteractionController {
    private activeGesture: ActiveGestureRecord | null = null;
    private readonly ignoredPointerIds = new Set<number>();
    private pointerDownActive = false;

    public reset(motion?: CardMotionController): void {
        this.activeGesture = null;
        this.ignoredPointerIds.clear();
        this.pointerDownActive = false;
        motion?.clearHoverAndTouch();
    }

    public isOwnedPointer(pointerId: number): boolean {
        return this.activeGesture !== null && this.activeGesture.pointerId === pointerId;
    }

    public onPointerDown(
        evt: CardPointerEventInput,
        motion: CardMotionController,
        layout: StableCardHoverLayout,
        enabled: boolean,
    ): { captured: boolean; stableHover: StableHoverResult } {
        const stableHover = computeStableHover(evt.clientX, evt.clientY, motion.zoomed, layout);
        if (!enabled || evt.overUi || !motion.settled) {
            return { captured: false, stableHover };
        }

        const isTouch = evt.pointerType !== 'mouse';
        if (!isTouch && evt.button !== 0) {
            return { captured: false, stableHover };
        }

        // Strict single-pointer ownership: second concurrent pointer cannot hijack or queue a click
        if (this.activeGesture !== null) {
            this.ignoredPointerIds.add(evt.pointerId);
            return { captured: false, stableHover };
        }

        this.pointerDownActive = true;
        this.activeGesture = {
            pointerId: evt.pointerId,
            pointerType: evt.pointerType,
            startedOnCard: evt.strictHitCard3D,
            startX: evt.clientX,
            startY: evt.clientY,
            moved: false,
            canceled: false,
        };

        if (isTouch && (evt.strictHitCard3D || motion.zoomed)) {
            motion.setPointerHover(true, stableHover.hx, stableHover.hy, true);
        }

        return {
            captured: evt.strictHitCard3D,
            stableHover,
        };
    }

    public onPointerMove(
        evt: CardPointerEventInput,
        motion: CardMotionController,
        layout: StableCardHoverLayout,
        enabled: boolean,
    ): StableHoverResult {
        const stableHover = computeStableHover(evt.clientX, evt.clientY, motion.zoomed, layout);
        if (!enabled || !motion.settled) {
            motion.setPointerHover(false);
            return stableHover;
        }

        if (this.ignoredPointerIds.has(evt.pointerId)) {
            return stableHover;
        }

        if (this.activeGesture && this.activeGesture.pointerId === evt.pointerId) {
            const g = this.activeGesture;
            if (!g.moved) {
                const dist = Math.hypot(evt.clientX - g.startX, evt.clientY - g.startY);
                if (dist > CARD_DRAG_THRESHOLD_CSS_PX) {
                    g.moved = true;
                }
            }
            const isTouch = g.pointerType !== 'mouse';
            if (isTouch) {
                if (g.startedOnCard || motion.zoomed) {
                    motion.setPointerHover(true, stableHover.hx, stableHover.hy, true);
                }
            } else if (!evt.overUi && (stableHover.inside || motion.zoomed)) {
                motion.setPointerHover(true, stableHover.hx, stableHover.hy, false);
            } else {
                motion.setPointerHover(false);
            }
            return stableHover;
        }

        // Free mouse hover (`main.js:1913-1938`, no button press required)
        const isTouch = evt.pointerType !== 'mouse';
        if (!isTouch && !this.pointerDownActive) {
            if (!evt.overUi && (stableHover.inside || motion.zoomed)) {
                motion.setPointerHover(true, stableHover.hx, stableHover.hy, false);
            } else {
                motion.setPointerHover(false);
            }
        }
        return stableHover;
    }

    public onPointerUp(
        evt: CardPointerEventInput,
        motion: CardMotionController,
        layout: StableCardHoverLayout,
        enabled: boolean,
    ): { outcome: CardActivationOutcome | 'zoom-outside-exit' | 'rejected'; stableHover: StableHoverResult } {
        const stableHover = computeStableHover(evt.clientX, evt.clientY, motion.zoomed, layout);

        if (this.ignoredPointerIds.has(evt.pointerId)) {
            this.ignoredPointerIds.delete(evt.pointerId);
            return { outcome: 'rejected', stableHover };
        }

        const g = this.activeGesture;
        if (!g || g.pointerId !== evt.pointerId) {
            return { outcome: 'rejected', stableHover };
        }

        this.activeGesture = null;
        this.pointerDownActive = false;

        if (!enabled || g.canceled || evt.overUi || !motion.settled) {
            return { outcome: 'rejected', stableHover };
        }

        if (!g.moved) {
            const dist = Math.hypot(evt.clientX - g.startX, evt.clientY - g.startY);
            if (dist > CARD_DRAG_THRESHOLD_CSS_PX) g.moved = true;
        }

        const isTouch = g.pointerType !== 'mouse';
        if (isTouch) {
            // Release touch pointer immediately from active hover target while preserving 1.1s touchHoldUntil
            if (g.startedOnCard) {
                motion.setPointerHover(false, stableHover.hx, stableHover.hy, false);
                motion.refreshTouchHold();
            } else {
                motion.setPointerHover(false);
            }
        }

        // Reject drag gestures so mobile touch tilt drags or mouse drags never accidentally flip/zoom
        if (g.moved) {
            return { outcome: 'rejected', stableHover };
        }

        // Strict origin ownership: pointer started outside card cannot activate card by slipping onto it
        if (!g.startedOnCard) {
            if (motion.zoomed && !evt.strictHitCard3D && motion.exitZoom()) {
                return { outcome: 'zoom-outside-exit', stableHover };
            }
            return { outcome: 'rejected', stableHover };
        }

        // Must ALSO end on strict 3D card surface
        if (!evt.strictHitCard3D) {
            return { outcome: 'rejected', stableHover };
        }

        const outcome = motion.handleActivate();
        return { outcome, stableHover };
    }

    public onPointerCancelOrLostCapture(pointerId: number, motion: CardMotionController): void {
        this.ignoredPointerIds.delete(pointerId);
        if (this.activeGesture && this.activeGesture.pointerId === pointerId) {
            this.activeGesture.canceled = true;
            this.activeGesture = null;
            this.pointerDownActive = false;
            motion.setPointerHover(false);
        }
    }

    public onPointerLeave(pointerId: number, motion: CardMotionController): void {
        if (this.activeGesture?.pointerId === pointerId) {
            this.activeGesture.canceled = true;
            this.activeGesture = null;
        }
        this.pointerDownActive = false;
        motion.setPointerHover(false);
    }

    public onWindowBlur(motion: CardMotionController): void {
        this.reset(motion);
    }

    public onKeyDown(
        key: string,
        repeat: boolean,
        cardFocused: boolean,
        uiFocused: boolean,
        motion: CardMotionController,
        enabled: boolean,
    ): 'none' | 'revealed' | 'zoomed' | 'unzoomed' | 'cooldown' | 'escape-zoom' {
        if (!enabled || repeat || !motion.settled) return 'none';

        if (key === 'Escape') {
            if (motion.exitZoom()) return 'escape-zoom';
            return 'none';
        }

        if ((key === 'Enter' || key === ' ') && cardFocused && !uiFocused) {
            const res = motion.handleActivate();
            if (res === 'ignored') return 'none';
            return res;
        }

        return 'none';
    }
}
