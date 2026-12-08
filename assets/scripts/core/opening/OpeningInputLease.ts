/**
 * Pure TypeScript per-canvas modal input lease manager ensuring single active session
 * ownership per GameCanvas and conflict-safe restoration of `touchAction` and `tabIndex`.
 *
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

export interface CanvasInputStyleSnapshot {
    readonly touchAction: string;
    readonly tabIndex: number;
    readonly hadTabIndexAttr: boolean;
}

export interface CanvasStyleRestorationPlan {
    readonly restoreTouchAction: boolean;
    readonly touchActionValue: string;
    readonly restoreTabIndex: boolean;
    readonly removeTabIndexAttr: boolean;
    readonly tabIndexValue: number;
}

export interface LeaseAcquireSuccess {
    readonly ok: true;
    readonly leaseToken: number;
}

export interface LeaseAcquireConflict {
    readonly ok: false;
    readonly activeOwnerId: string;
}

interface ActiveLeaseRecord {
    readonly ownerId: string;
    readonly leaseToken: number;
    readonly originalStyle: CanvasInputStyleSnapshot;
    readonly appliedTouchAction: string;
    readonly appliedTabIndex: number;
}

export class OpeningInputLeaseManager {
    private nextLeaseToken = 1;
    private readonly leases = new WeakMap<object, ActiveLeaseRecord>();

    public isOccupied(canvasKey: object | null | undefined): boolean {
        if (!canvasKey) return false;
        return this.leases.has(canvasKey);
    }

    public getOwnerId(canvasKey: object | null | undefined): string | null {
        if (!canvasKey) return null;
        return this.leases.get(canvasKey)?.ownerId ?? null;
    }

    public acquire(
        canvasKey: object,
        ownerId: string,
        originalStyle: CanvasInputStyleSnapshot = {
            touchAction: '',
            tabIndex: -1,
            hadTabIndexAttr: false,
        },
        appliedTouchAction = 'none',
        appliedTabIndex?: number,
    ): LeaseAcquireSuccess | LeaseAcquireConflict {
        const existing = this.leases.get(canvasKey);
        if (existing) {
            if (existing.ownerId === ownerId) {
                return { ok: true, leaseToken: existing.leaseToken };
            }
            return { ok: false, activeOwnerId: existing.ownerId };
        }

        const leaseToken = this.nextLeaseToken++;
        const effectiveAppliedTabIndex =
            appliedTabIndex ?? (originalStyle.tabIndex < 0 ? 0 : originalStyle.tabIndex);
        this.leases.set(canvasKey, {
            ownerId,
            leaseToken,
            originalStyle: { ...originalStyle },
            appliedTouchAction,
            appliedTabIndex: effectiveAppliedTabIndex,
        });
        return { ok: true, leaseToken };
    }

    public release(
        canvasKey: object | null | undefined,
        ownerId: string,
        liveStyle?: { readonly touchAction: string; readonly tabIndex: number },
    ): { readonly released: boolean; readonly restoration: CanvasStyleRestorationPlan | null } {
        if (!canvasKey) {
            return { released: false, restoration: null };
        }
        const record = this.leases.get(canvasKey);
        if (!record || record.ownerId !== ownerId) {
            return { released: false, restoration: null };
        }
        this.leases.delete(canvasKey);

        const restoreTouchAction =
            liveStyle === undefined || liveStyle.touchAction === record.appliedTouchAction;
        const tabIndexChangedByUs =
            record.originalStyle.tabIndex < 0 && record.appliedTabIndex !== record.originalStyle.tabIndex;
        const restoreTabIndex =
            tabIndexChangedByUs &&
            (liveStyle === undefined || liveStyle.tabIndex === record.appliedTabIndex);

        return {
            released: true,
            restoration: {
                restoreTouchAction,
                touchActionValue: record.originalStyle.touchAction,
                restoreTabIndex,
                removeTabIndexAttr: !record.originalStyle.hadTabIndexAttr,
                tabIndexValue: record.originalStyle.tabIndex,
            },
        };
    }
}

export const SHARED_CANVAS_INPUT_LEASE = new OpeningInputLeaseManager();
