/**
 * Pure TypeScript pointer session, tear threshold, direction lock, monotonic progress,
 * 54% release auto-complete, click-to-open, contour steering, and mascot feedback controller.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\main.js:1698-1714, 1816-1906, 2024-2132`.
 * Reuses `TearSequenceController`'s springs directly (zero duplicate tear springs).
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import type { PackMotionController, PackStageState, PackTearMotionInput } from './PackMotionController';
import { type TearContour97, type TearDirection, steerRemainingTear } from './TearGeometry';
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

export class TearInteractionController {
    private readonly sequence: TearSequenceController;
    private readonly rng: () => number;

    private dragSession: TearDragSession | null = null;
    private didDragMove = false;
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

    public getDragSession(): TearDragSession | null {
        return this.dragSession ? { ...this.dragSession } : null;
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

    public onPointerDown(evt: PointerDownInput, motion: PackMotionController): boolean {
        if ((evt.button ?? 0) !== 0 || this.dragSession !== null) {
            return false;
        }
        if (motion.getStageState() === 'enter') {
            motion.interruptIntroForGrab();
        }
        if (motion.getStageState() !== 'idle') {
            return false;
        }

        this.dragSession = {
            pointerId: evt.pointerId,
            pointerType: evt.pointerType ?? 'mouse',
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
        const session = this.dragSession;
        if (!session || evt.pointerId !== session.pointerId || motion.getStageState() !== 'idle') {
            return false;
        }

        // Mouse primary button released silently outside focus/capture (`main.js:1842-1845`)
        const pType = evt.pointerType ?? session.pointerType;
        if (pType === 'mouse' && evt.buttons !== undefined && (evt.buttons & 1) === 0) {
            this.endDrag(evt.pointerId, 'up', motion);
            return false;
        }

        const dx = evt.clientX - session.x0;
        let dy = evt.clientY - session.y0;

        if (!session.moved) {
            if (Math.hypot(dx, dy) < 6) {
                return false;
            }
            session.moved = true;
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
        allowSyntheticClickReset = true,
    ): boolean {
        const session = this.dragSession;
        if (!session) {
            return false;
        }
        if (pointerId !== undefined && pointerId !== session.pointerId) {
            return false;
        }

        const wasMoved = session.moved;
        this.didDragMove = reason === 'up' && allowSyntheticClickReset ? wasMoved : false;
        this.dragSession = null;

        if (!wasMoved || motion.getStageState() !== 'idle') {
            if (!wasMoved && reason !== 'up') {
                this.didDragMove = false;
            }
            return false;
        }

        if (reason !== 'blur' && reason !== 'reset' && this.sequence.p.to > 0.54) {
            this.autoCompleteTear(0.18);
            return true;
        }

        if (reason === 'reset') {
            this.clearFeedback();
            return true;
        }

        if (reason === 'blur' && this.sequence.p.to > 0.54) {
            this.autoCompleteTear(0.18);
            return true;
        }

        this.feedback.tearing = false;
        this.feedback.wincing = false;
        this.feedback.tugging = false;
        this.feedback.autoCompleting = false;
        this.sequence.zAngle.to = 3 + this.sequence.p.to * 10;
        this.sequence.xAngle.to = -this.sequence.p.to * 14;
        return true;
    }

    /** Clears pending synthetic click latch when pointerup landed outside target bounds. */
    public clearSyntheticClickLatch(): void {
        this.didDragMove = false;
    }

    public onClick(isKeyboard: boolean, motion: PackMotionController): boolean {
        if (this.didDragMove && !isKeyboard) {
            this.didDragMove = false;
            return false;
        }
        if (this.dragSession !== null || motion.getStageState() !== 'idle') {
            return false;
        }
        if (!this.sequence.p.to) {
            this.sequence.setDirection(this.rng() < 0.5 ? -1 : 1);
        }
        this.activateTearingFeedback();
        this.autoCompleteTear(this.sequence.p.to > 0 ? 0.18 : 0.52);
        return true;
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
        this.didDragMove = false;
        this.clearFeedback();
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
