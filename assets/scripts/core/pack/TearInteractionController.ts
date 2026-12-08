/**
 * Pure TypeScript pointer gesture lifecycle, strict local hit-test, tear threshold,
 * direction lock, monotonic progress, 54% release auto-complete, tap/keyboard open,
 * contour steering, and mascot feedback controller.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\main.js:1698-1714, 1816-1906, 2024-2132`
 * with S2.2.3.1 strict gesture ownership (`FIX-01`) and zero-pad tight hit area (`FIX-02`).
 * Reuses `TearSequenceController`'s springs directly (zero duplicate tear springs).
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import type { PackDimensions } from './PackGeometry';
import type { PackMotionController, PackTearMotionInput } from './PackMotionController';
import { type TearContour97, type TearDirection, steerRemainingTear, tearYAt } from './TearGeometry';
import type { TearSequenceController } from './TearSequenceController';

export interface TearDragSession {
    pointerId: number;
    pointerType: string;
    x0: number;
    y0: number;
    /** Stores `tearSequence.p.to` at session start (`main.js:1833`), NEVER `p.x`. */
    p0: number;
    moved: boolean;
    dy: number;
    steer: number;
}

export interface PointerGestureRecord {
    pointerId: number;
    pointerType: string;
    hitPack: boolean;
    sessionStarted: boolean;
    startX: number;
    startY: number;
    moved: boolean;
    canceled: boolean;
    endedNormally: boolean;
    clickConsumed: boolean;
}

export interface PackHitPadding {
    padX: number;
    padTop: number;
    padBot: number;
}

export const STRICT_PACK_HIT_PADDING: PackHitPadding = {
    padX: 0,
    padTop: 0,
    padBot: 0,
};

export interface MascotFeedbackFlags {
    tugging: boolean;
    tearing: boolean;
    wincing: boolean;
    autoCompleting: boolean;
}

export interface PointerDownInput {
    pointerId: number;
    clientX: number;
    clientY: number;
    button?: number;
    pointerType?: string;
}

export interface PointerMoveInput {
    pointerId: number;
    clientX: number;
    clientY: number;
    buttons?: number;
    pointerType?: string;
}

export type DragEndReason = 'up' | 'cancel' | 'lostcapture' | 'blur' | 'reset';

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

/**
 * Pure local-space hit predicate for the pack front/center silhouette (`FIX-02`).
 * Strictly enforces `padX = padTop = padBot = 0` by default and excludes empty
 * torn-away area above the 97-point cut polyline once tearing progresses.
 */
export function isLocalPackPointHit(
    hx: number,
    hy: number,
    dims: PackDimensions,
    contour: TearContour97 | null,
    tearProgress: number,
    tearDirection: TearDirection,
    padding: PackHitPadding = STRICT_PACK_HIT_PADDING,
): boolean {
    const halfW = dims.width * 0.5;
    const halfH = dims.height * 0.5;
    const minX = -halfW - padding.padX;
    const maxX = halfW + padding.padX;
    const minY = -halfH - padding.padBot;
    const maxY = halfH + padding.padTop;

    if (hx < minX || hx > maxX || hy < minY || hy > maxY) {
        return false;
    }

    const p = clamp(tearProgress, 0, 1);
    if (contour && p > 1e-3 && dims.width > 1e-6 && dims.height > 1e-6) {
        const u = (hx + halfW) / dims.width;
        const v = (halfH - hy) / dims.height;
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
            const inTornX = tearDirection > 0 ? u < p : u > 1 - p;
            if (inTornX) {
                const vCut = clamp(tearYAt(contour, u * 100) / 100, 0.015, 0.985);
                if (v < vCut) {
                    return false;
                }
            }
        }
    }

    return true;
}

export class TearInteractionController {
    private readonly sequence: TearSequenceController;
    private readonly rng: () => number;

    private dragSession: TearDragSession | null = null;
    private readonly gestures = new Map<number, PointerGestureRecord>();
    private lastGesture: PointerGestureRecord | null = null;
    private tearMode: 'drag' | 'tap-to-open' = 'drag';
    private feedback: MascotFeedbackFlags = {
        tugging: false,
        tearing: false,
        wincing: false,
        autoCompleting: false,
    };

    constructor(sequence: TearSequenceController, rng: () => number = Math.random) {
        this.sequence = sequence;
        this.rng = rng;
    }

    public setTearMode(mode: 'drag' | 'tap-to-open'): void {
        this.tearMode = mode;
    }

    public getTearMode(): 'drag' | 'tap-to-open' {
        return this.tearMode;
    }

    public getDragSession(): TearDragSession | null {
        return this.dragSession ? { ...this.dragSession } : null;
    }

    public hasTrackedPointer(pointerId: number): boolean {
        return this.gestures.has(pointerId);
    }

    public getGestureRecord(pointerId: number): PointerGestureRecord | null {
        const rec = this.gestures.get(pointerId);
        return rec ? { ...rec } : null;
    }

    public getLastGesture(): PointerGestureRecord | null {
        return this.lastGesture ? { ...this.lastGesture } : null;
    }

    public getFeedback(): MascotFeedbackFlags {
        return { ...this.feedback };
    }

    public isDragging(): boolean {
        return this.dragSession !== null;
    }

    public hasMovedDrag(): boolean {
        return this.dragSession?.moved ?? false;
    }

    public onPointerDown(
        evt: PointerDownInput,
        motion: PackMotionController,
        hitPack = true,
    ): boolean {
        if ((evt.button ?? 0) !== 0) {
            return false;
        }

        const pType = evt.pointerType ?? 'mouse';
        if (this.dragSession !== null) {
            // Secondary or concurrent pointer cannot steal/inherit active session ownership.
            const blocked: PointerGestureRecord = {
                pointerId: evt.pointerId,
                pointerType: pType,
                hitPack,
                sessionStarted: false,
                startX: evt.clientX,
                startY: evt.clientY,
                moved: false,
                canceled: false,
                endedNormally: false,
                clickConsumed: false,
            };
            this.gestures.set(evt.pointerId, blocked);
            return false;
        }

        if (!hitPack) {
            const missRecord: PointerGestureRecord = {
                pointerId: evt.pointerId,
                pointerType: pType,
                hitPack: false,
                sessionStarted: false,
                startX: evt.clientX,
                startY: evt.clientY,
                moved: false,
                canceled: false,
                endedNormally: false,
                clickConsumed: false,
            };
            this.gestures.set(evt.pointerId, missRecord);
            return false;
        }

        if (motion.getStageState() === 'enter') {
            motion.interruptIntroForGrab();
        }
        if (motion.getStageState() !== 'idle') {
            const rejected: PointerGestureRecord = {
                pointerId: evt.pointerId,
                pointerType: pType,
                hitPack: true,
                sessionStarted: false,
                startX: evt.clientX,
                startY: evt.clientY,
                moved: false,
                canceled: false,
                endedNormally: false,
                clickConsumed: false,
            };
            this.gestures.set(evt.pointerId, rejected);
            return false;
        }

        const activeRecord: PointerGestureRecord = {
            pointerId: evt.pointerId,
            pointerType: pType,
            hitPack: true,
            sessionStarted: true,
            startX: evt.clientX,
            startY: evt.clientY,
            moved: false,
            canceled: false,
            endedNormally: false,
            clickConsumed: false,
        };
        this.gestures.set(evt.pointerId, activeRecord);
        this.dragSession = {
            pointerId: evt.pointerId,
            pointerType: pType,
            x0: evt.clientX,
            y0: evt.clientY,
            p0: this.sequence.p.to,
            moved: false,
            dy: 0,
            steer: 0,
        };
        return true;
    }

    public onPointerMove(
        evt: PointerMoveInput,
        motion: PackMotionController,
        contour: TearContour97,
        packWidthCss: number,
        packHeightCss: number,
    ): boolean {
        const record = this.gestures.get(evt.pointerId);
        const moveThreshold = this.tearMode === 'tap-to-open' ? 18 : 6;
        if (record && !record.moved) {
            if (Math.hypot(evt.clientX - record.startX, evt.clientY - record.startY) >= moveThreshold) {
                record.moved = true;
            }
        }

        if (this.tearMode === 'tap-to-open') {
            return false;
        }

        const session = this.dragSession;
        if (
            !session ||
            evt.pointerId !== session.pointerId ||
            !record ||
            !record.hitPack ||
            !record.sessionStarted ||
            record.canceled ||
            record.endedNormally ||
            motion.getStageState() !== 'idle'
        ) {
            return false;
        }

        // Mouse primary button released silently outside focus/capture (`main.js:1842-1845`)
        const pType = evt.pointerType ?? session.pointerType;
        if (pType === 'mouse' && evt.buttons !== undefined && (evt.buttons & 1) === 0) {
            this.endDrag(evt.pointerId, 'up', motion, false);
            return false;
        }

        const dx = evt.clientX - session.x0;
        let dy = evt.clientY - session.y0;

        if (!session.moved) {
            if (Math.hypot(dx, dy) < 6) {
                return false;
            }
            session.moved = true;
            record.moved = true;
            this.sequence.p.configure(0.1, 0);
            this.feedback.tugging = true;
        }

        if (this.sequence.p.to === 0) {
            session.dy = dy;
            if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 0.5) {
                return false;
            }
            const dir: TearDirection = dx < 0 ? -1 : 1;
            this.sequence.setDirection(dir);
            session.y0 = evt.clientY;
            dy = 0;
        }

        this.activateTearingFeedback();

        const dir = this.sequence.getDirection();
        const safeW = Math.max(1e-3, packWidthCss);
        const safeH = Math.max(1e-3, packHeightCss);
        const deltaP = (session.p0 ? Math.abs(dx) : dx * dir) / (safeW * 0.85);
        this.sequence.p.to = clamp(session.p0 + deltaP, this.sequence.p.to, 1);

        this.sequence.zAngle.to = 6 + this.sequence.p.to * 14 + clamp(-dy * 0.16, -6, 22);
        this.sequence.xAngle.to = -(8 + this.sequence.p.to * 22) - clamp(-dy * 0.2, 0, 24);

        const targetSteer = clamp(dy / Math.max(60, Math.abs(dx)), -0.7, 0.7) * (safeW / safeH);
        session.steer += (targetSteer - session.steer) * 0.3;
        steerRemainingTear(contour, session.steer, this.sequence.p.x, dir);
        return true;
    }

    public endDrag(
        pointerId: number | undefined,
        reason: DragEndReason,
        motion: PackMotionController,
        endHitPack = true,
    ): boolean {
        const session = this.dragSession;

        if (pointerId !== undefined && (!session || session.pointerId !== pointerId)) {
            const nonSession = this.gestures.get(pointerId);
            if (nonSession) {
                nonSession.canceled = reason !== 'up';
                nonSession.endedNormally = reason === 'up';
                this.lastGesture = { ...nonSession };
                this.gestures.delete(pointerId);
            }
            if (reason === 'blur' || reason === 'reset') {
                this.cancelAllNonSessionGestures();
            }
            return false;
        }

        if (!session) {
            if (reason === 'blur' || reason === 'reset') {
                this.cancelAllNonSessionGestures();
            }
            return false;
        }

        const targetId = session.pointerId;
        const record = this.gestures.get(targetId) ?? {
            pointerId: targetId,
            pointerType: session.pointerType,
            hitPack: true,
            sessionStarted: true,
            startX: session.x0,
            startY: session.y0,
            moved: session.moved,
            canceled: false,
            endedNormally: false,
            clickConsumed: false,
        };
        const wasMoved = session.moved || record.moved;
        this.dragSession = null;
        this.gestures.delete(targetId);

        if (reason === 'reset') {
            record.canceled = true;
            record.endedNormally = false;
            record.clickConsumed = true;
            this.lastGesture = { ...record };
            this.cancelAllNonSessionGestures();
            this.clearFeedback();
            return true;
        }

        if (reason === 'cancel' || reason === 'lostcapture' || reason === 'blur') {
            record.canceled = true;
            record.endedNormally = false;
            record.clickConsumed = true;
            this.lastGesture = { ...record };
            if (reason === 'blur') {
                this.cancelAllNonSessionGestures();
            }
            if (!wasMoved || motion.getStageState() !== 'idle') {
                return false;
            }
            if (this.sequence.p.to > 0.54) {
                this.autoCompleteTear(0.18);
                return true;
            }
            this.settleAfterPartialTear();
            return true;
        }

        // reason === 'up'
        record.endedNormally = true;

        if (wasMoved) {
            record.clickConsumed = true;
            this.lastGesture = { ...record };
            if (motion.getStageState() !== 'idle') {
                return false;
            }
            if (this.sequence.p.to > 0.54) {
                this.autoCompleteTear(0.18);
                return true;
            }
            this.settleAfterPartialTear();
            return true;
        }

        const eligibleTap =
            endHitPack &&
            record.hitPack &&
            record.sessionStarted &&
            !record.canceled &&
            !record.clickConsumed &&
            motion.getStageState() === 'idle';
        record.clickConsumed = true;
        this.lastGesture = { ...record };

        if (!eligibleTap) {
            return false;
        }

        return this.triggerAutoOpen(motion);
    }

    /** Dedicated keyboard (`Enter` / `Space`) activation path; never bypassed by mouse events. */
    public onKeyboardActivate(motion: PackMotionController): boolean {
        if (this.dragSession !== null || motion.getStageState() !== 'idle') {
            return false;
        }
        return this.triggerAutoOpen(motion);
    }

    public checkAutoBurst(
        motion: PackMotionController,
        reducedMotion: boolean,
        viewportHeightCss = 720,
    ): boolean {
        if (motion.getStageState() !== 'idle') {
            return false;
        }
        if (this.sequence.p.x > 0.985 && this.sequence.p.to >= 1) {
            this.dragSession = null;
            this.gestures.clear();
            motion.setStageOpen();
            return this.sequence.triggerFinish(reducedMotion, viewportHeightCss);
        }
        return false;
    }

    public getMotionInput(pxToWorld: number): PackTearMotionInput {
        return {
            burstActive: this.sequence.isBurstActive(),
            isDragging: this.dragSession !== null,
            dragMoved: this.dragSession?.moved ?? false,
            dragDyCss: this.dragSession?.dy ?? 0,
            tearP: Math.min(1, this.sequence.p.x),
            tearPTo: this.sequence.p.to,
            tearDir: this.sequence.getDirection(),
            isBeingTorn: this.feedback.tearing,
            pxToWorld,
        };
    }

    public reset(): void {
        this.dragSession = null;
        this.gestures.clear();
        this.lastGesture = null;
        this.clearFeedback();
    }

    private triggerAutoOpen(motion: PackMotionController): boolean {
        if (motion.getStageState() !== 'idle') {
            return false;
        }
        if (!this.sequence.p.to) {
            this.sequence.setDirection(this.rng() < 0.5 ? -1 : 1);
        }
        this.activateTearingFeedback();
        this.autoCompleteTear(this.sequence.p.to > 0 ? 0.18 : 0.52);
        return true;
    }

    private cancelAllNonSessionGestures(): void {
        for (const rec of this.gestures.values()) {
            rec.canceled = true;
            rec.clickConsumed = true;
            this.lastGesture = { ...rec };
        }
        this.gestures.clear();
    }

    private settleAfterPartialTear(): void {
        this.clearFeedback();
        this.sequence.zAngle.to = 3 + this.sequence.p.to * 10;
        this.sequence.xAngle.to = -this.sequence.p.to * 14;
    }

    private activateTearingFeedback(): void {
        this.feedback.tugging = false;
        this.feedback.tearing = true;
        this.feedback.wincing = true;
    }

    private clearFeedback(): void {
        this.feedback.tugging = false;
        this.feedback.tearing = false;
        this.feedback.wincing = false;
        this.feedback.autoCompleting = false;
    }

    private autoCompleteTear(responseSec: number): void {
        const rand = (min: number, max: number) => min + this.rng() * (max - min);
        this.sequence.p.configure(responseSec, 0);
        this.sequence.p.to = 1;
        this.sequence.zAngle.to = rand(14, 30);
        this.sequence.xAngle.to = -rand(20, 44);
        this.feedback.autoCompleting = true;
    }
}
