/**
 * Pure TypeScript unified multi-card pointer, swipe-to-flip, click/zoom, and keyboard router.
 *
 * Strictly enforces:
 * - Single primary pointer ownership (`pointerId`) with concurrent pointer isolation
 * - Stable fanned hover projection (`main.js:1412-1452`) with `fan.z` tie-breaking (`>=`)
 * - Strict 3D frontmost card click hit-test (`CARD_DRAG_THRESHOLD_CSS_PX = 6` drag guard)
 * - Swipe-to-flip (`stageState === 'spread' && pointer.down && !zoomedCard`, `main.js:1932-1938`)
 *   cleanly isolated from click/zoom release (`pointerup`)
 * - Keyboard navigation (`ArrowLeft`/`ArrowRight` clamped `[0,4]`, `Enter`/`Space`, `Escape`, `Tab`)
 *
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import { CARD_DRAG_THRESHOLD_CSS_PX } from './CardInteractionController';
import { type CardSpreadItem, CardSpreadController } from './CardSpreadController';

export interface SpreadViewportProjection {
    viewportLeftCss: number;
    viewportTopCss: number;
    viewportWidthCss: number;
    viewportHeightCss: number;
    referenceCardWidthCss: number;
    /** Projected client X/Y of world `(0,0,0)` stage origin (defaults to viewport center when omitted). */
    stageOriginClientX?: number;
    stageOriginClientY?: number;
    zoomCenterClientX: number;
    zoomCenterClientY: number;
    zoomWidthCss: number;
    zoomHeightCss: number;
}

export interface SpreadPointerInput {
    pointerId: number;
    pointerType: 'mouse' | 'touch' | 'pen' | string;
    button: number;
    clientX: number;
    clientY: number;
    /** Frontmost card `instanceId` hit by exact 3D rounded-rect raycast (excluding back aura / char overhang). */
    strictHitInstanceId: string | null;
    overUi: boolean;
}

interface ActiveSpreadGesture {
    pointerId: number;
    pointerType: string;
    startedOnInstanceId: string | null;
    startedOverUi: boolean;
    startedInSpread: boolean;
    startX: number;
    startY: number;
    moved: boolean;
    swipedAnyReveal: boolean;
    canceled: boolean;
}

function clamp01(v: number): number {
    return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

export interface SpreadHoverPick {
    item: CardSpreadItem | null;
    hx: number;
    hy: number;
}

/**
 * Exact port of multi-card stable `hitTestHoveredCard` (`src/main.js:1421-1452`).
 * When `zoomedInstanceId` is active, returns only that zoomed card with `[0, 1]` clamped coords.
 */
export function pickHoveredSpreadCard(
    clientX: number,
    clientY: number,
    spread: CardSpreadController,
    proj: SpreadViewportProjection,
): SpreadHoverPick {
    if (spread.zoomedInstanceId) {
        const zItem = spread.getItemByInstanceId(spread.zoomedInstanceId);
        if (zItem) {
            const hx = clamp01((clientX - proj.zoomCenterClientX) / Math.max(1, proj.zoomWidthCss) + 0.5);
            const hy = clamp01((clientY - proj.zoomCenterClientY) / Math.max(1, proj.zoomHeightCss) + 0.5);
            return { item: zItem, hx, hy };
        }
    }

    let picked: CardSpreadItem | null = null;
    let pickedHx = 0.5;
    let pickedHy = 0.5;

    const vw = proj.viewportWidthCss;
    const vh = proj.viewportHeightCss;
    const baseW = proj.referenceCardWidthCss;
    const originX = proj.stageOriginClientX ?? proj.viewportLeftCss + vw * 0.5;
    const originY = proj.stageOriginClientY ?? proj.viewportTopCss + vh * 0.5;

    for (const item of spread.items) {
        if (item.phase !== 'fanned') continue;
        const f = item.fan;
        const persp = 1400 / Math.max(120, 1400 - f.z);
        const rad = (f.rz * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const w = baseW * f.s * persp;
        const h = w * 1.4;
        const dx = clientX - (originX + f.x * persp);
        const dy = clientY - (originY - vh * 0.1 + (vh * 0.1 + f.y) * persp);
        const hx = (dx * cos + dy * sin) / Math.max(1, w) + 0.5;
        const hy = (dy * cos - dx * sin) / Math.max(1, h) + 0.5;
        if (hx >= 0 && hx <= 1 && hy >= 0 && hy <= 1 && (!picked || f.z >= picked.fan.z)) {
            picked = item;
            pickedHx = hx;
            pickedHy = hy;
        }
    }

    return { item: picked, hx: pickedHx, hy: pickedHy };
}

export class CardSpreadInteractionController {
    private activeGesture: ActiveSpreadGesture | null = null;
    private readonly ignoredPointerIds = new Set<number>();
    private pointerDownActive = false;
    private allowSwipeReveal = true;
    private allowZoom = true;

    public setAllowSwipeReveal(allowed: boolean): void {
        this.allowSwipeReveal = Boolean(allowed);
    }

    public isSwipeRevealAllowed(): boolean {
        return this.allowSwipeReveal;
    }

    public setAllowZoom(allowed: boolean): void {
        this.allowZoom = Boolean(allowed);
    }

    public isZoomAllowed(): boolean {
        return this.allowZoom;
    }

    public reset(spread?: CardSpreadController): void {
        this.activeGesture = null;
        this.ignoredPointerIds.clear();
        this.pointerDownActive = false;
        if (spread) {
            for (const item of spread.items) {
                item.motion.clearHoverAndTouch();
            }
        }
    }

    public onPointerDown(
        evt: SpreadPointerInput,
        spread: CardSpreadController,
        proj: SpreadViewportProjection,
    ): { captured: boolean; swipedInstanceId: string | null } {
        if (evt.overUi || (spread.stageState !== 'open' && spread.stageState !== 'spread')) {
            return { captured: false, swipedInstanceId: null };
        }

        const isTouch = evt.pointerType !== 'mouse';
        if (!isTouch && evt.button !== 0) {
            return { captured: false, swipedInstanceId: null };
        }

        // Strict multi-pointer isolation: second pointer never steals ownership
        if (this.activeGesture !== null) {
            this.ignoredPointerIds.add(evt.pointerId);
            return { captured: false, swipedInstanceId: null };
        }

        const hoverPick = pickHoveredSpreadCard(evt.clientX, evt.clientY, spread, proj);
        this.applyExclusiveHover(spread, hoverPick, isTouch);

        this.pointerDownActive = true;
        this.activeGesture = {
            pointerId: evt.pointerId,
            pointerType: evt.pointerType,
            startedOnInstanceId: evt.strictHitInstanceId,
            startedOverUi: false,
            startedInSpread: spread.stageState === 'spread',
            startX: evt.clientX,
            startY: evt.clientY,
            moved: false,
            swipedAnyReveal: false,
            canceled: false,
        };

        return {
            captured: Boolean(evt.strictHitInstanceId),
            swipedInstanceId: null,
        };
    }

    public onPointerMove(
        evt: SpreadPointerInput,
        spread: CardSpreadController,
        proj: SpreadViewportProjection,
    ): { hoveredInstanceId: string | null; swipedInstanceId: string | null } {
        if (spread.stageState !== 'open' && spread.stageState !== 'spread') {
            this.applyExclusiveHover(spread, { item: null, hx: 0.5, hy: 0.5 }, false);
            return { hoveredInstanceId: null, swipedInstanceId: null };
        }

        if (this.ignoredPointerIds.has(evt.pointerId)) {
            return { hoveredInstanceId: null, swipedInstanceId: null };
        }

        const isTouch = evt.pointerType !== 'mouse';
        const g = this.activeGesture && this.activeGesture.pointerId === evt.pointerId ? this.activeGesture : null;
        if (g && !g.moved) {
            const dist = Math.hypot(evt.clientX - g.startX, evt.clientY - g.startY);
            if (dist > CARD_DRAG_THRESHOLD_CSS_PX) {
                g.moved = true;
            }
        }

        const hoverPick = !evt.overUi
            ? pickHoveredSpreadCard(evt.clientX, evt.clientY, spread, proj)
            : { item: null, hx: 0.5, hy: 0.5 };

        if (g) {
            this.applyExclusiveHover(spread, hoverPick, isTouch);
        } else if (!isTouch && !this.pointerDownActive) {
            this.applyExclusiveHover(spread, hoverPick, false);
        }

        // Swipe-to-flip: ONLY when stageState === 'spread', active pointer held down from non-UI start, not zoomed (`main.js:1932-1938`)
        let swipedId: string | null = null;
        if (
            this.allowSwipeReveal &&
            g &&
            !g.canceled &&
            !g.startedOverUi &&
            g.startedInSpread &&
            this.pointerDownActive &&
            spread.stageState === 'spread' &&
            !spread.zoomedInstanceId &&
            !evt.overUi &&
            hoverPick.item &&
            hoverPick.item.phase === 'fanned' &&
            !hoverPick.item.motion.revealed
        ) {
            if (spread.revealCardById(hoverPick.item.instanceId)) {
                g.swipedAnyReveal = true;
                swipedId = hoverPick.item.instanceId;
            }
        }

        return {
            hoveredInstanceId: hoverPick.item?.instanceId ?? null,
            swipedInstanceId: swipedId,
        };
    }

    public onPointerUp(
        evt: SpreadPointerInput,
        spread: CardSpreadController,
        proj: SpreadViewportProjection,
    ): { outcome: string; instanceId: string | null } {
        if (this.ignoredPointerIds.has(evt.pointerId)) {
            this.ignoredPointerIds.delete(evt.pointerId);
            return { outcome: 'rejected', instanceId: null };
        }

        const g = this.activeGesture;
        if (!g || g.pointerId !== evt.pointerId) {
            return { outcome: 'rejected', instanceId: null };
        }

        this.activeGesture = null;
        this.pointerDownActive = false;

        if (g.canceled || evt.overUi || (spread.stageState !== 'open' && spread.stageState !== 'spread')) {
            return { outcome: 'rejected', instanceId: null };
        }

        if (!g.moved) {
            const dist = Math.hypot(evt.clientX - g.startX, evt.clientY - g.startY);
            if (dist > CARD_DRAG_THRESHOLD_CSS_PX) g.moved = true;
        }

        const isTouch = g.pointerType !== 'mouse';
        if (isTouch) {
            // Release live hover on touchend while letting any touched card retain 1.1s touchHoldUntil
            for (const item of spread.items) {
                if (item.motion.hovered) {
                    item.motion.setPointerHover(false, item.motion.hx, item.motion.hy, false);
                    item.motion.refreshTouchHold();
                } else {
                    item.motion.setPointerHover(false);
                }
            }
        }

        // Swipe-to-flip release NEVER triggers zoom/click
        if (g.moved || g.swipedAnyReveal) {
            return { outcome: g.swipedAnyReveal ? 'swipe-ended' : 'drag-rejected', instanceId: null };
        }

        // Strict origin/end ownership for click
        if (!g.startedOnInstanceId) {
            if (spread.zoomedInstanceId && !evt.strictHitInstanceId && spread.exitZoom()) {
                return { outcome: 'zoom-outside-exit', instanceId: null };
            }
            return { outcome: 'rejected', instanceId: null };
        }

        if (evt.strictHitInstanceId !== g.startedOnInstanceId) {
            return { outcome: 'rejected', instanceId: null };
        }

        const targetItem = spread.getItemByInstanceId(g.startedOnInstanceId);
        if (targetItem && targetItem.motion.revealed && !this.allowZoom && !spread.zoomedInstanceId) {
            return { outcome: 'ignored', instanceId: g.startedOnInstanceId };
        }

        const outcome = spread.activateCardById(g.startedOnInstanceId);
        void proj;
        return { outcome, instanceId: g.startedOnInstanceId };
    }

    public onPointerCancelOrLostCapture(pointerId: number, spread: CardSpreadController): void {
        this.ignoredPointerIds.delete(pointerId);
        if (this.activeGesture && this.activeGesture.pointerId === pointerId) {
            this.activeGesture.canceled = true;
            this.activeGesture = null;
            this.pointerDownActive = false;
            this.applyExclusiveHover(spread, { item: null, hx: 0.5, hy: 0.5 }, false);
        }
    }

    public onPointerLeave(pointerId: number, spread: CardSpreadController): void {
        if (this.activeGesture?.pointerId === pointerId) {
            this.activeGesture.canceled = true;
            this.activeGesture = null;
        }
        this.pointerDownActive = false;
        this.applyExclusiveHover(spread, { item: null, hx: 0.5, hy: 0.5 }, false);
    }

    public onWindowBlur(spread: CardSpreadController): void {
        this.reset(spread);
    }

    public onKeyDown(
        key: string,
        repeat: boolean,
        uiFocused: boolean,
        spread: CardSpreadController,
    ): { action: string; slot: number | null } {
        if (repeat) return { action: 'none', slot: spread.focusedSlot };

        if (key === 'Escape') {
            if (spread.exitZoom()) return { action: 'escape-zoom', slot: spread.focusedSlot };
            return { action: 'none', slot: spread.focusedSlot };
        }

        if (uiFocused) return { action: 'none', slot: spread.focusedSlot };

        if (spread.stageState === 'spread' && (key === 'ArrowLeft' || key === 'ArrowRight')) {
            const step = key === 'ArrowLeft' ? -1 : 1;
            const nextSlot =
                spread.focusedSlot !== null
                    ? clamp(spread.focusedSlot + step, 0, 4)
                    : step > 0
                        ? 0
                        : 4;
            spread.setKeyboardFocusSlot(nextSlot);
            return { action: 'focus-slot', slot: nextSlot };
        }

        if ((key === 'Enter' || key === ' ') && spread.focusedSlot !== null) {
            const target = spread.getItemBySlot(spread.focusedSlot);
            if (target) {
                const outcome = spread.activateCardById(target.instanceId);
                return { action: outcome, slot: spread.focusedSlot };
            }
        }

        return { action: 'none', slot: spread.focusedSlot };
    }

    private applyExclusiveHover(spread: CardSpreadController, pick: SpreadHoverPick, isTouch: boolean): void {
        for (const item of spread.items) {
            if (pick.item && item.instanceId === pick.item.instanceId) {
                item.motion.setPointerHover(true, pick.hx, pick.hy, isTouch);
            } else {
                item.motion.setPointerHover(false);
            }
        }
    }
}
