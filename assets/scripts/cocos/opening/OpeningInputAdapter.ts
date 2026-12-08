import {
    type CanvasInputStyleSnapshot,
    SHARED_CANVAS_INPUT_LEASE,
} from '../../core/opening/OpeningInputLease';

export interface OpeningDomInputHandlers {
    onPointerDown: (e: PointerEvent) => void;
    onPointerMove: (e: PointerEvent) => void;
    onPointerUp: (e: PointerEvent) => void;
    onPointerCancel: (e: PointerEvent) => void;
    onLostPointerCapture: (e: PointerEvent) => void;
    onWindowBlur: () => void;
    onWindowResize: () => void;
    onWindowKeyDown: (e: KeyboardEvent) => void;
    onDocumentLeave: (e: PointerEvent) => void;
    onVisibilityChange: () => void;
}

/**
 * Manages modal DOM pointer/keyboard listeners and per-canvas input ownership
 * for one `PrismPackOpeningComponent` instance.
 */
export class OpeningInputAdapter {
    private canvas: HTMLCanvasElement | null = null;
    private ownerId: string | null = null;
    private handlers: OpeningDomInputHandlers | null = null;
    private bound = false;
    private readonly ownedPointerCaptures = new Set<number>();

    public isBound(): boolean {
        return this.bound;
    }

    public getOwnedPointerCaptureCount(): number {
        return this.ownedPointerCaptures.size;
    }

    public isCanvasOccupiedByOther(canvas: HTMLCanvasElement | null | undefined, ownerId: string): string | null {
        if (!canvas) return null;
        const holder = SHARED_CANVAS_INPUT_LEASE.getOwnerId(canvas);
        return holder && holder !== ownerId ? holder : null;
    }

    public acquire(
        canvas: HTMLCanvasElement | null | undefined,
        ownerId: string,
        handlers: OpeningDomInputHandlers,
    ): { ok: true } | { ok: false; activeOwnerId: string } {
        if (this.bound && this.canvas === canvas && this.ownerId === ownerId) {
            return { ok: true };
        }
        if (!canvas) {
            return { ok: true };
        }

        const originalSnapshot: CanvasInputStyleSnapshot = {
            touchAction: canvas.style.touchAction ?? '',
            tabIndex: canvas.tabIndex,
            hadTabIndexAttr: canvas.hasAttribute('tabindex'),
        };
        const targetTabIndex = originalSnapshot.tabIndex < 0 ? 0 : originalSnapshot.tabIndex;

        const leaseRes = SHARED_CANVAS_INPUT_LEASE.acquire(
            canvas,
            ownerId,
            originalSnapshot,
            'none',
            targetTabIndex,
        );
        if (!leaseRes.ok) {
            return { ok: false, activeOwnerId: leaseRes.activeOwnerId };
        }

        this.canvas = canvas;
        this.ownerId = ownerId;
        this.handlers = handlers;
        this.bound = true;

        canvas.style.touchAction = 'none';
        if (originalSnapshot.tabIndex < 0) {
            canvas.tabIndex = 0;
        }

        canvas.addEventListener('pointerdown', handlers.onPointerDown);
        canvas.addEventListener('lostpointercapture', handlers.onLostPointerCapture);
        window.addEventListener('pointermove', handlers.onPointerMove);
        window.addEventListener('pointerup', handlers.onPointerUp);
        window.addEventListener('pointercancel', handlers.onPointerCancel);
        window.addEventListener('blur', handlers.onWindowBlur);
        window.addEventListener('resize', handlers.onWindowResize);
        window.addEventListener('keydown', handlers.onWindowKeyDown, true);
        document.documentElement?.addEventListener('pointerleave', handlers.onDocumentLeave);
        document.addEventListener('visibilitychange', handlers.onVisibilityChange);

        return { ok: true };
    }

    public capturePointer(pointerId: number): void {
        if (!this.bound || !this.canvas) return;
        this.ownedPointerCaptures.add(pointerId);
        try {
            this.canvas.setPointerCapture(pointerId);
        } catch {
            // ignore synthetic pointer capture errors
        }
    }

    public releaseCapturedPointer(pointerId: number): void {
        if (!this.ownedPointerCaptures.has(pointerId)) return;
        this.ownedPointerCaptures.delete(pointerId);
        if (!this.canvas) return;
        try {
            if (this.canvas.hasPointerCapture?.(pointerId)) {
                this.canvas.releasePointerCapture(pointerId);
            }
        } catch {
            // ignore synthetic pointer release errors
        }
    }

    public releaseAllOwnedPointers(): void {
        for (const pid of Array.from(this.ownedPointerCaptures)) {
            this.releaseCapturedPointer(pid);
        }
        this.ownedPointerCaptures.clear();
    }

    public release(): void {
        this.releaseAllOwnedPointers();
        const canvas = this.canvas;
        const ownerId = this.ownerId;
        const handlers = this.handlers;

        if (this.bound && handlers) {
            if (canvas) {
                canvas.removeEventListener('pointerdown', handlers.onPointerDown);
                canvas.removeEventListener('lostpointercapture', handlers.onLostPointerCapture);
            }
            window.removeEventListener('pointermove', handlers.onPointerMove);
            window.removeEventListener('pointerup', handlers.onPointerUp);
            window.removeEventListener('pointercancel', handlers.onPointerCancel);
            window.removeEventListener('blur', handlers.onWindowBlur);
            window.removeEventListener('resize', handlers.onWindowResize);
            window.removeEventListener('keydown', handlers.onWindowKeyDown, true);
            document.documentElement?.removeEventListener('pointerleave', handlers.onDocumentLeave);
            document.removeEventListener('visibilitychange', handlers.onVisibilityChange);
        }

        if (canvas && ownerId) {
            const rel = SHARED_CANVAS_INPUT_LEASE.release(canvas, ownerId, {
                touchAction: canvas.style.touchAction ?? '',
                tabIndex: canvas.tabIndex,
            });
            if (rel.released && rel.restoration) {
                if (rel.restoration.restoreTouchAction) {
                    canvas.style.touchAction = rel.restoration.touchActionValue;
                }
                if (rel.restoration.restoreTabIndex) {
                    if (rel.restoration.removeTabIndexAttr) {
                        canvas.removeAttribute('tabindex');
                    } else {
                        canvas.tabIndex = rel.restoration.tabIndexValue;
                    }
                }
            }
        }

        this.bound = false;
        this.canvas = null;
        this.ownerId = null;
        this.handlers = null;
    }
}
