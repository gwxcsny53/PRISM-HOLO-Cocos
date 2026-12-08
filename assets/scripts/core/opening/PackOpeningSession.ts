/**
 * Pure TypeScript session state machine, event dispatcher, completion barrier,
 * re-entrancy guard, and subscriber error isolation for `PrismPackOpeningComponent`.
 *
 * Zero dependency on `cc`, `DOM`, `window`, or Demo fixtures.
 */

import type { CardSpreadItem, CardEventContext } from '../card/CardSpreadController';
import type {
    OpeningCardSnapshot,
    OpeningError,
    OpeningEvent,
    OpeningSessionHandle,
    OpeningSessionOutcome,
    OpeningState,
} from './PackOpeningTypes';

export type OpeningEventListener = (event: OpeningEvent) => void;

export interface SessionBeginParams {
    readonly packId: string;
    readonly themeCode: string;
    readonly isGodPack: boolean;
    readonly cards: readonly OpeningCardSnapshot[];
}

export interface SessionLifecycleHooks {
    onTerminate?: (
        reason: 'cancelled' | 'closed' | 'error' | 'disposed',
        sessionId: string,
        detail?: string,
    ) => void;
    onSubscriberError?: (err: unknown, event: OpeningEvent) => void;
}

interface QueuedEvent {
    readonly event: OpeningEvent;
    readonly sessionId?: string;
    readonly isTerminationEvent?: boolean;
}

export class PackOpeningSession {
    public state: OpeningState = 'uninitialized';
    public paused = false;

    private nextSessionSeq = 0;
    private nextGeneration = 0;

    private activeSessionId: string | null = null;
    private activePackId: string | null = null;
    private activeGeneration = 0;
    private activeCards: readonly OpeningCardSnapshot[] = [];
    private cardSnapshotByInstanceId = new Map<string, OpeningCardSnapshot>();

    private readonly revealedIds = new Set<string>();
    private readonly settledIds = new Set<string>();
    private allRevealedEmitted = false;
    private completedEmitted = false;
    private sessionTerminated = false;

    private resolveFinished: ((outcome: OpeningSessionOutcome) => void) | null = null;
    private activeHandle: OpeningSessionHandle | null = null;

    private readonly listeners = new Set<OpeningEventListener>();
    private readonly eventQueue: QueuedEvent[] = [];
    private readonly terminatedSessionIds = new Set<string>();
    private isDispatching = false;
    private hooks: SessionLifecycleHooks;

    constructor(hooks: SessionLifecycleHooks = {}) {
        this.hooks = hooks;
    }

    public setHooks(hooks: SessionLifecycleHooks): void {
        this.hooks = hooks;
    }

    public getActiveSessionId(): string | null {
        return this.activeSessionId;
    }

    public getActivePackId(): string | null {
        return this.activePackId;
    }

    public getActiveGeneration(): number {
        return this.activeGeneration;
    }

    public getCurrentGeneration(): number {
        return this.nextGeneration;
    }

    public isBusy(): boolean {
        return this.state === 'preparing' || this.state === 'playing' || this.state === 'completed';
    }

    public getRevealedCount(): number {
        return this.revealedIds.size;
    }

    public getSettledCount(): number {
        return this.settledIds.size;
    }

    public subscribe(listener: OpeningEventListener): () => void {
        if (this.state === 'disposed' || typeof listener !== 'function') {
            return () => {};
        }
        this.listeners.add(listener);
        let unsubscribed = false;
        return () => {
            if (unsubscribed) return;
            unsubscribed = true;
            this.listeners.delete(listener);
        };
    }

    public allocateSessionId(): string {
        this.nextSessionSeq += 1;
        return `prism_sess_${this.nextSessionSeq}`;
    }

    public beginInitialize(): { ok: true; alreadyReady: boolean } | { ok: false; error: OpeningError } {
        if (this.state === 'disposed') {
            return {
                ok: false,
                error: { code: 'DISPOSED', phase: 'initialize', message: 'Component has been disposed' },
            };
        }
        if (this.state === 'initializing') {
            return {
                ok: false,
                error: { code: 'ALREADY_INITIALIZING', phase: 'initialize', message: 'Initialization already in progress' },
            };
        }
        if (this.state === 'ready' || this.state === 'preparing' || this.state === 'playing' || this.state === 'completed') {
            return { ok: true, alreadyReady: true };
        }
        this.state = 'initializing';
        return { ok: true, alreadyReady: false };
    }

    public finishInitialize(): boolean {
        if (this.state !== 'initializing') return false;
        this.state = 'ready';
        this.dispatchEvent({ event: { type: 'ready' } });
        return true;
    }

    public failInitialize(error: OpeningError): void {
        if (this.state === 'disposed') return;
        this.state = 'error';
        this.dispatchEvent({ event: { type: 'error', error }, isTerminationEvent: true });
    }

    public canStartPlay(): { ok: true } | { ok: false; error: OpeningError } {
        if (this.state === 'disposed') {
            return {
                ok: false,
                error: { code: 'DISPOSED', phase: 'play', message: 'Cannot play on a disposed component' },
            };
        }
        if (this.state === 'uninitialized' || this.state === 'initializing' || this.state === 'error') {
            return {
                ok: false,
                error: {
                    code: 'NOT_INITIALIZED',
                    phase: 'play',
                    message: `Component must be initialized before play() (current state: ${this.state})`,
                },
            };
        }
        if (this.state === 'preparing' || this.state === 'playing' || this.state === 'completed') {
            return {
                ok: false,
                error: {
                    code: 'BUSY',
                    phase: 'play',
                    message: `A pack opening session is already active (${this.activeSessionId ?? 'unknown'}, state=${this.state})`,
                    sessionId: this.activeSessionId ?? undefined,
                    packId: this.activePackId ?? undefined,
                },
            };
        }
        return { ok: true };
    }

    public beginSession(sessionId: string, params: SessionBeginParams): OpeningSessionHandle {
        this.nextGeneration += 1;
        this.activeSessionId = sessionId;
        this.activePackId = params.packId;
        this.activeGeneration = this.nextGeneration;
        this.activeCards = params.cards;
        this.cardSnapshotByInstanceId.clear();
        for (const c of params.cards) {
            this.cardSnapshotByInstanceId.set(c.instanceId, c);
        }

        this.revealedIds.clear();
        this.settledIds.clear();
        this.allRevealedEmitted = false;
        this.completedEmitted = false;
        this.sessionTerminated = false;
        this.state = 'preparing';

        let resolveFn!: (outcome: OpeningSessionOutcome) => void;
        const finished = new Promise<OpeningSessionOutcome>((resolve) => {
            resolveFn = resolve;
        });
        this.resolveFinished = resolveFn;

        const gen = this.activeGeneration;
        const handle: OpeningSessionHandle = {
            sessionId,
            packId: params.packId,
            openingGeneration: gen,
            finished,
            cancel: (reason?: string) => {
                if (this.activeSessionId === sessionId) {
                    this.cancel(reason);
                }
            },
            close: () => {
                if (this.activeSessionId === sessionId) {
                    this.close();
                }
            },
        };
        this.activeHandle = handle;
        return handle;
    }

    public getActiveHandle(): OpeningSessionHandle | null {
        return this.activeHandle;
    }

    public markPlaying(themeCode: string, isGodPack: boolean): boolean {
        if (this.state !== 'preparing' || this.sessionTerminated || !this.activeSessionId || !this.activePackId) {
            return false;
        }
        this.state = 'playing';
        this.dispatchEvent({
            sessionId: this.activeSessionId,
            event: {
                type: 'started',
                sessionId: this.activeSessionId,
                packId: this.activePackId,
                openingGeneration: this.activeGeneration,
                themeCode,
                isGodPack,
                cards: this.activeCards,
            },
        });
        return true;
    }

    public handlePackOpened(generation: number, isGodPack: boolean): void {
        if (!this.isLiveSessionGeneration(generation)) return;
        this.dispatchEvent({
            sessionId: this.activeSessionId!,
            event: {
                type: 'packOpened',
                sessionId: this.activeSessionId!,
                packId: this.activePackId!,
                openingGeneration: this.activeGeneration,
                isGodPack,
            },
        });
    }

    public handleCardEjected(ctx: CardEventContext): void {
        if (!this.isLiveSessionGeneration(ctx.openingGeneration)) return;
        const card = this.cardSnapshotByInstanceId.get(ctx.instanceId);
        if (!card) return;
        this.dispatchEvent({
            sessionId: this.activeSessionId!,
            event: {
                type: 'cardEjected',
                sessionId: this.activeSessionId!,
                packId: this.activePackId!,
                openingGeneration: this.activeGeneration,
                instanceId: card.instanceId,
                cardId: card.cardId,
                variant: card.variant,
                rarity: card.rarity,
                inputIndex: card.inputIndex,
                slot: card.slot,
                card,
            },
        });
    }

    public handleOrbitStarted(generation: number): void {
        if (!this.isLiveSessionGeneration(generation)) return;
        this.dispatchEvent({
            sessionId: this.activeSessionId!,
            event: {
                type: 'orbitStarted',
                sessionId: this.activeSessionId!,
                packId: this.activePackId!,
                openingGeneration: this.activeGeneration,
            },
        });
    }

    public handleCardLanded(ctx: CardEventContext): void {
        if (!this.isLiveSessionGeneration(ctx.openingGeneration)) return;
        const card = this.cardSnapshotByInstanceId.get(ctx.instanceId);
        if (!card) return;
        this.dispatchEvent({
            sessionId: this.activeSessionId!,
            event: {
                type: 'cardLanded',
                sessionId: this.activeSessionId!,
                packId: this.activePackId!,
                openingGeneration: this.activeGeneration,
                instanceId: card.instanceId,
                cardId: card.cardId,
                variant: card.variant,
                rarity: card.rarity,
                inputIndex: card.inputIndex,
                slot: card.slot,
                card,
            },
        });
    }

    public handleSpreadReady(generation: number): void {
        if (!this.isLiveSessionGeneration(generation)) return;
        this.dispatchEvent({
            sessionId: this.activeSessionId!,
            event: {
                type: 'spreadReady',
                sessionId: this.activeSessionId!,
                packId: this.activePackId!,
                openingGeneration: this.activeGeneration,
            },
        });
    }

    public handleCardRevealed(ctx: CardEventContext): void {
        if (!this.isLiveSessionGeneration(ctx.openingGeneration)) return;
        const card = this.cardSnapshotByInstanceId.get(ctx.instanceId);
        if (!card || this.revealedIds.has(card.instanceId)) return;

        this.revealedIds.add(card.instanceId);
        const sid = this.activeSessionId!;
        const pid = this.activePackId!;
        const gen = this.activeGeneration;

        this.dispatchEvent({
            sessionId: sid,
            event: {
                type: 'cardRevealed',
                sessionId: sid,
                packId: pid,
                openingGeneration: gen,
                instanceId: card.instanceId,
                cardId: card.cardId,
                variant: card.variant,
                rarity: card.rarity,
                inputIndex: card.inputIndex,
                slot: card.slot,
                card,
            },
        });

        if (
            !this.sessionTerminated &&
            this.activeSessionId === sid &&
            !this.allRevealedEmitted &&
            this.revealedIds.size === this.activeCards.length
        ) {
            this.allRevealedEmitted = true;
            this.dispatchEvent({
                sessionId: sid,
                event: {
                    type: 'allCardsRevealed',
                    sessionId: sid,
                    packId: pid,
                    openingGeneration: gen,
                },
            });
        }
    }

    public handleCardRevealSettled(ctx: CardEventContext): void {
        if (!this.isLiveSessionGeneration(ctx.openingGeneration)) return;
        const card = this.cardSnapshotByInstanceId.get(ctx.instanceId);
        if (!card || this.settledIds.has(card.instanceId)) return;

        this.settledIds.add(card.instanceId);
        const sid = this.activeSessionId!;
        const pid = this.activePackId!;
        const gen = this.activeGeneration;

        this.dispatchEvent({
            sessionId: sid,
            event: {
                type: 'cardRevealSettled',
                sessionId: sid,
                packId: pid,
                openingGeneration: gen,
                instanceId: card.instanceId,
                cardId: card.cardId,
                variant: card.variant,
                rarity: card.rarity,
                inputIndex: card.inputIndex,
                slot: card.slot,
                card,
            },
        });

        this.tryCompleteSession(sid, pid, gen);
    }

    /**
     * Reconciles completion using current controller item flags as a safety net when
     * `reducedMotion` or synchronous flip settled all items in the same tick.
     */
    public reconcileFromSpreadItems(items: readonly CardSpreadItem[], generation: number): void {
        if (!this.isLiveSessionGeneration(generation)) return;
        for (const item of items) {
            if (item.motion.revealed && !this.revealedIds.has(item.instanceId)) {
                this.handleCardRevealed({
                    openingGeneration: generation,
                    instanceId: item.instanceId,
                    idx: item.idx,
                    slot: item.slot,
                    cardDefinition: item.entry.cardDefinition,
                    foilVariant: item.entry.foilVariant,
                });
            }
            if (item.motion.revealSettledFired && !this.settledIds.has(item.instanceId)) {
                this.handleCardRevealSettled({
                    openingGeneration: generation,
                    instanceId: item.instanceId,
                    idx: item.idx,
                    slot: item.slot,
                    cardDefinition: item.entry.cardDefinition,
                    foilVariant: item.entry.foilVariant,
                });
            }
        }
    }

    public emitRequestNext(): boolean {
        if ((this.state !== 'playing' && this.state !== 'completed') || !this.activeSessionId || !this.activePackId) {
            return false;
        }
        this.dispatchEvent({
            sessionId: this.activeSessionId,
            event: {
                type: 'requestNext',
                sessionId: this.activeSessionId,
                packId: this.activePackId,
                openingGeneration: this.activeGeneration,
            },
        });
        return true;
    }

    public cancel(reason = 'cancelled'): boolean {
        if (this.state === 'completed') {
            return this.close();
        }
        if ((this.state !== 'preparing' && this.state !== 'playing') || this.sessionTerminated) {
            return false;
        }
        const phase: 'preparing' | 'playing' = this.state;
        const sid = this.activeSessionId!;
        const pid = this.activePackId!;
        const gen = this.activeGeneration;
        const resolve = this.resolveFinished;

        this.markTerminated(sid, 'ready');
        try {
            this.hooks.onTerminate?.('cancelled', sid, reason);
        } finally {
            resolve?.({
                status: 'cancelled',
                wasCompleted: false,
                sessionId: sid,
                packId: pid,
                openingGeneration: gen,
                reason,
            });
            this.dispatchEvent({
                sessionId: sid,
                isTerminationEvent: true,
                event: {
                    type: 'cancelled',
                    sessionId: sid,
                    packId: pid,
                    openingGeneration: gen,
                    reason,
                    phase,
                },
            });
        }
        return true;
    }

    public close(): boolean {
        if (this.state === 'preparing' || this.state === 'playing') {
            return this.cancel('closed-before-complete');
        }
        if (this.state !== 'completed' || this.sessionTerminated) {
            return false;
        }

        const sid = this.activeSessionId!;
        const pid = this.activePackId!;
        const gen = this.activeGeneration;
        const resolve = this.resolveFinished;

        this.markTerminated(sid, 'ready');
        try {
            this.hooks.onTerminate?.('closed', sid);
        } finally {
            resolve?.({
                status: 'completed',
                wasCompleted: true,
                sessionId: sid,
                packId: pid,
                openingGeneration: gen,
            });
            this.dispatchEvent({
                sessionId: sid,
                isTerminationEvent: true,
                event: {
                    type: 'closed',
                    sessionId: sid,
                    packId: pid,
                    openingGeneration: gen,
                    wasCompleted: true,
                },
            });
        }
        return true;
    }

    public failSession(error: OpeningError, fatal = false): boolean {
        if (this.state !== 'preparing' && this.state !== 'playing' && this.state !== 'completed') {
            this.dispatchEvent({ event: { type: 'error', error }, isTerminationEvent: true });
            return false;
        }
        const sid = this.activeSessionId!;
        const pid = this.activePackId!;
        const gen = this.activeGeneration;
        const resolve = this.resolveFinished;

        this.markTerminated(sid, fatal ? 'error' : 'ready');
        try {
            this.hooks.onTerminate?.('error', sid, error.message);
        } finally {
            resolve?.({
                status: 'error',
                wasCompleted: false,
                sessionId: sid,
                packId: pid,
                openingGeneration: gen,
                error,
            });
            this.dispatchEvent({
                sessionId: sid,
                isTerminationEvent: true,
                event: { type: 'error', error },
            });
        }
        return true;
    }

    public emitNonSessionError(error: OpeningError): void {
        if (this.state === 'disposed') return;
        this.dispatchEvent({ event: { type: 'error', error }, isTerminationEvent: true });
    }

    public dispose(): void {
        if (this.state === 'disposed') return;
        if (this.state === 'preparing' || this.state === 'playing') {
            this.cancel('disposed');
        } else if (this.state === 'completed') {
            this.close();
        }
        this.state = 'disposed';
        this.paused = false;
        this.activeSessionId = null;
        this.activePackId = null;
        this.activeCards = [];
        this.cardSnapshotByInstanceId.clear();
        this.revealedIds.clear();
        this.settledIds.clear();
        this.eventQueue.length = 0;
        this.listeners.clear();
    }

    private tryCompleteSession(sid: string, pid: string, gen: number): void {
        if (
            this.sessionTerminated ||
            this.activeSessionId !== sid ||
            this.completedEmitted ||
            this.activeCards.length === 0 ||
            this.revealedIds.size < this.activeCards.length ||
            this.settledIds.size < this.activeCards.length
        ) {
            return;
        }
        this.completedEmitted = true;
        this.state = 'completed';
        this.dispatchEvent({
            sessionId: sid,
            event: {
                type: 'completed',
                sessionId: sid,
                packId: pid,
                openingGeneration: gen,
                cards: this.activeCards,
            },
        });
    }

    private isLiveSessionGeneration(generation: number): boolean {
        return (
            !this.sessionTerminated &&
            this.activeSessionId !== null &&
            (this.state === 'playing' || this.state === 'completed') &&
            generation === this.activeGeneration
        );
    }

    private markTerminated(sessionId: string, nextState: OpeningState): void {
        this.sessionTerminated = true;
        this.terminatedSessionIds.add(sessionId);
        if (this.terminatedSessionIds.size > 128) {
            const first = this.terminatedSessionIds.values().next().value;
            if (first !== undefined) this.terminatedSessionIds.delete(first);
        }
        this.state = nextState;
        this.activeSessionId = null;
        this.activePackId = null;
        this.activeHandle = null;
        this.resolveFinished = null;
        this.activeCards = [];
        this.cardSnapshotByInstanceId.clear();
        this.revealedIds.clear();
        this.settledIds.clear();
    }

    private dispatchEvent(queued: QueuedEvent): void {
        this.eventQueue.push(queued);
        if (this.isDispatching) {
            return;
        }
        this.isDispatching = true;
        try {
            while (this.eventQueue.length > 0) {
                const item = this.eventQueue.shift()!;
                if (
                    item.sessionId &&
                    !item.isTerminationEvent &&
                    this.terminatedSessionIds.has(item.sessionId)
                ) {
                    continue;
                }
                const snapshot = Array.from(this.listeners);
                for (let i = 0; i < snapshot.length; i++) {
                    const listener = snapshot[i];
                    if (!this.listeners.has(listener)) continue;
                    try {
                        listener(item.event);
                    } catch (err) {
                        this.hooks.onSubscriberError?.(err, item.event);
                    }
                }
            }
        } finally {
            this.isDispatching = false;
        }
    }
}
