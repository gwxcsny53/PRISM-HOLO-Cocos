/**
 * Pure TypeScript audio event contracts, telemetry types, and gameplay-to-SFX router.
 *
 * Centralizes Reduced Motion gating, generation idempotency, single-ouch tear guarding,
 * continuous rip intensity routing, and hover tease/hover selection.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import { type CardRarity, RARITY_META } from '../card/CardData';
import type { OpeningStageState } from '../card/CardSpreadController';
import { computeRipIntensity } from './AudioSfxMath';

export type SfxEventName =
    | 'packArrive'
    | 'grab'
    | 'ouch'
    | 'setRip'
    | 'relief'
    | 'boing'
    | 'burst'
    | 'shake'
    | 'swirl'
    | 'cardLand'
    | 'cardTease'
    | 'cardFlip'
    | 'cardHover'
    | 'click';

export const ALL_SFX_EVENT_NAMES: readonly SfxEventName[] = [
    'packArrive',
    'grab',
    'ouch',
    'setRip',
    'relief',
    'boing',
    'burst',
    'shake',
    'swirl',
    'cardLand',
    'cardTease',
    'cardFlip',
    'cardHover',
    'click',
] as const;

export type AudioContextLifecycleState =
    | 'uninitialized'
    | 'suspended'
    | 'running'
    | 'closed'
    | 'unsupported';

export interface AudioTelemetry {
    supported: boolean;
    unlocked: boolean;
    contextState: AudioContextLifecycleState;
    contextCreateCount: number;
    muted: boolean;
    masterVolume: number;
    ripIntensity: number;
    activeVoiceCount: number;
    peakVoiceCount: number;
    droppedVoiceCount: number;
    totalCalls: number;
    callCounts: Record<SfxEventName, number>;
}

export interface ProceduralAudioInterface {
    unlock(): void;
    setMuted(muted: boolean): void;
    toggleMute(): boolean;
    isMuted(): boolean;
    setMasterVolume(volume: number): void;
    getMasterVolume(): number;
    packArrive(): void;
    grab(): void;
    ouch(): void;
    setRip(intensity: number): void;
    relief(): void;
    boing(): void;
    burst(isGodPack: boolean): void;
    shake(maxRank: number): void;
    swirl(duration: number): void;
    cardLand(slot: number): void;
    cardTease(rarity: CardRarity, slot: number): void;
    cardFlip(rarity: CardRarity, slot: number): void;
    cardHover(slot: number): void;
    click(): void;
    getTelemetry(): AudioTelemetry;
    stopActiveVoices?(): void;
    destroy(): void;
}

export function createEmptySfxCallCounts(): Record<SfxEventName, number> {
    return {
        packArrive: 0,
        grab: 0,
        ouch: 0,
        setRip: 0,
        relief: 0,
        boing: 0,
        burst: 0,
        shake: 0,
        swirl: 0,
        cardLand: 0,
        cardTease: 0,
        cardFlip: 0,
        cardHover: 0,
        click: 0,
    };
}

/**
 * Pure TypeScript gameplay-to-SFX event router enforcing original timing, generation guards,
 * Reduced Motion suppression rules (`packArrive` + `swirl` only), per-event filtering,
 * external sink fault isolation, and unconditional tear-loop silencing.
 */
export interface AudioRouterOptions {
    readonly enabled?: boolean;
    readonly eventFilters?: Partial<Record<SfxEventName, boolean>>;
    readonly maxConsecutiveErrors?: number;
    readonly onSinkError?: (error: unknown, method: string, disabledSessionAudio: boolean) => void;
}

const DEFAULT_MAX_CONSECUTIVE_SINK_ERRORS = 5;

export class AudioEventRouter {
    private readonly sink: ProceduralAudioInterface;
    private enabled = true;
    private readonly eventFilters: Record<SfxEventName, boolean>;
    private readonly maxConsecutiveErrors: number;
    private readonly onSinkError?: (error: unknown, method: string, disabledSessionAudio: boolean) => void;

    private reducedMotion = false;
    private ouchFiredForCurrentTear = false;
    private ripActive = false;
    private boundGeneration: number | null = null;
    private lastBurstGeneration = -1;
    private lastSwirlGeneration = -1;
    private consecutiveErrorCount = 0;
    private totalErrorCount = 0;
    private faultDisabled = false;

    constructor(sink: ProceduralAudioInterface, options: AudioRouterOptions = {}) {
        this.sink = sink;
        this.enabled = options.enabled ?? true;
        this.maxConsecutiveErrors = Math.max(1, options.maxConsecutiveErrors ?? DEFAULT_MAX_CONSECUTIVE_SINK_ERRORS);
        this.onSinkError = options.onSinkError;
        this.eventFilters = {
            packArrive: true,
            grab: true,
            ouch: true,
            setRip: true,
            relief: true,
            boing: true,
            burst: true,
            shake: true,
            swirl: true,
            cardLand: true,
            cardTease: true,
            cardFlip: true,
            cardHover: true,
            click: true,
        };
        if (options.eventFilters) {
            this.setEventFilters(options.eventFilters);
        }
    }

    public setEnabled(enabled: boolean): void {
        this.enabled = Boolean(enabled);
        if (!this.enabled) {
            this.stopAllSessionAudio();
        }
    }

    public isEnabled(): boolean {
        return this.enabled;
    }

    public setEventFilter(event: SfxEventName, enabled: boolean): void {
        this.eventFilters[event] = Boolean(enabled);
        if (event === 'setRip' && !this.eventFilters.setRip && this.ripActive) {
            this.onStopRip();
        }
    }

    public setEventFilters(filters: Partial<Record<SfxEventName, boolean>>): void {
        for (let i = 0; i < ALL_SFX_EVENT_NAMES.length; i++) {
            const name = ALL_SFX_EVENT_NAMES[i];
            if (filters[name] !== undefined) {
                this.eventFilters[name] = Boolean(filters[name]);
            }
        }
        if (!this.eventFilters.setRip && this.ripActive) {
            this.onStopRip();
        }
    }

    public isEventEnabled(event: SfxEventName): boolean {
        return this.enabled && !this.faultDisabled && this.eventFilters[event];
    }

    public getErrorCount(): number {
        return this.totalErrorCount;
    }

    public isFaultDisabled(): boolean {
        return this.faultDisabled;
    }

    private callSinkSafe(method: string, fn: () => void): void {
        try {
            fn();
            this.consecutiveErrorCount = 0;
        } catch (err) {
            this.totalErrorCount++;
            this.consecutiveErrorCount++;
            const tripped = !this.faultDisabled && this.consecutiveErrorCount >= this.maxConsecutiveErrors;
            if (tripped) {
                this.faultDisabled = true;
            }
            this.onSinkError?.(err, method, tripped);
        }
    }

    public unlock(): void {
        if (!this.enabled || this.faultDisabled) return;
        this.callSinkSafe('unlock', () => this.sink.unlock());
    }

    public setMuted(muted: boolean): void {
        this.callSinkSafe('setMuted', () => this.sink.setMuted(muted));
    }

    public isMuted(): boolean {
        try {
            return this.sink.isMuted();
        } catch {
            return false;
        }
    }

    public setMasterVolume(volume: number): void {
        this.callSinkSafe('setMasterVolume', () => this.sink.setMasterVolume(volume));
    }

    public getMasterVolume(): number {
        try {
            return this.sink.getMasterVolume();
        } catch {
            return 0;
        }
    }

    public getTelemetry(): AudioTelemetry {
        try {
            return this.sink.getTelemetry();
        } catch {
            return {
                supported: false,
                unlocked: false,
                contextState: 'closed',
                contextCreateCount: 0,
                muted: true,
                masterVolume: 0,
                ripIntensity: 0,
                activeVoiceCount: 0,
                peakVoiceCount: 0,
                droppedVoiceCount: 0,
                totalCalls: 0,
                callCounts: createEmptySfxCallCounts(),
            };
        }
    }

    public setReducedMotion(enabled: boolean): void {
        this.reducedMotion = enabled;
    }

    public getReducedMotion(): boolean {
        return this.reducedMotion;
    }

    public bindGeneration(generation: number): void {
        this.onStopRip();
        this.ouchFiredForCurrentTear = false;
        this.boundGeneration = generation;
    }

    public getBoundGeneration(): number | null {
        return this.boundGeneration;
    }

    public unbindSession(): void {
        this.stopAllSessionAudio();
        this.boundGeneration = null;
    }

    public stopAllSessionAudio(): void {
        this.onStopRip();
        this.ouchFiredForCurrentTear = false;
        this.callSinkSafe('stopActiveVoices', () => this.sink.stopActiveVoices?.());
    }

    private isStaleGeneration(generation?: number): boolean {
        return generation !== undefined && this.boundGeneration !== null && generation !== this.boundGeneration;
    }

    public onPackArrive(generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        if (this.reducedMotion || !this.isEventEnabled('packArrive')) return;
        this.callSinkSafe('packArrive', () => this.sink.packArrive());
    }

    public onPackGrabbed(generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        if (!this.isEventEnabled('grab')) return;
        this.callSinkSafe('grab', () => this.sink.grab());
    }

    public onTearWinceStart(generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        if (this.ouchFiredForCurrentTear) return;
        this.ouchFiredForCurrentTear = true;
        if (!this.isEventEnabled('ouch')) return;
        this.callSinkSafe('ouch', () => this.sink.ouch());
    }

    public onTearProgressFrame(
        stageBeforeTear: OpeningStageState,
        deltaProgress: number,
        rawDtSec: number,
        isPaused: boolean,
        isActivelyTearing = true,
        generation?: number,
    ): void {
        if (this.isStaleGeneration(generation)) return;
        if (stageBeforeTear === 'idle' && !isPaused && isActivelyTearing && this.isEventEnabled('setRip')) {
            const intensity = computeRipIntensity(deltaProgress, rawDtSec);
            if (intensity > 0) {
                this.ripActive = true;
                this.callSinkSafe('setRip', () => this.sink.setRip(intensity));
            } else if (this.ripActive) {
                this.ripActive = false;
                this.callSinkSafe('setRip', () => this.sink.setRip(0));
            }
            return;
        }

        if (this.ripActive) {
            this.ripActive = false;
            this.callSinkSafe('setRip', () => this.sink.setRip(0));
        }
    }

    public onTearRelease(wasWincing: boolean, isPartialSettle: boolean, generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        this.onStopRip();
        this.ouchFiredForCurrentTear = false;
        if (isPartialSettle) {
            if (wasWincing) {
                if (this.isEventEnabled('relief')) {
                    this.callSinkSafe('relief', () => this.sink.relief());
                }
            } else if (this.isEventEnabled('boing')) {
                this.callSinkSafe('boing', () => this.sink.boing());
            }
        }
    }

    public onStopRip(): void {
        this.ripActive = false;
        // Unconditional stop-rip forwarding: never suppressed by event filter or enabled flag
        this.callSinkSafe('setRip', () => this.sink.setRip(0));
    }

    public onPackOpened(openingGeneration: number, isGodPack: boolean): void {
        if (this.isStaleGeneration(openingGeneration)) return;
        if (openingGeneration <= this.lastBurstGeneration) return;
        this.onStopRip();
        this.ouchFiredForCurrentTear = false;
        this.lastBurstGeneration = openingGeneration;
        if (!this.isEventEnabled('burst')) return;
        this.callSinkSafe('burst', () => this.sink.burst(isGodPack));
    }

    public onOrbitStarted(openingGeneration: number, durationSec: number): void {
        if (this.isStaleGeneration(openingGeneration)) return;
        if (openingGeneration <= this.lastSwirlGeneration) return;
        this.lastSwirlGeneration = openingGeneration;
        if (this.reducedMotion || !this.isEventEnabled('swirl')) return;
        this.callSinkSafe('swirl', () => this.sink.swirl(durationSec));
    }

    public onShakePeek(maxRank: number, generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        if (!this.isEventEnabled('shake')) return;
        this.callSinkSafe('shake', () => this.sink.shake(maxRank));
    }

    public onCardLanded(slot: number, generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        if (!this.isEventEnabled('cardLand')) return;
        this.callSinkSafe('cardLand', () => this.sink.cardLand(slot));
    }

    public onCardHoverChanged(
        slot: number,
        rarity: CardRarity,
        hovered: boolean,
        revealed: boolean,
        generation?: number,
    ): void {
        if (this.isStaleGeneration(generation)) return;
        if (!hovered) return;
        if (!revealed && RARITY_META[rarity].rank >= 2) {
            if (this.isEventEnabled('cardTease')) {
                this.callSinkSafe('cardTease', () => this.sink.cardTease(rarity, slot));
            }
        } else if (this.isEventEnabled('cardHover')) {
            this.callSinkSafe('cardHover', () => this.sink.cardHover(slot));
        }
    }

    public onCardRevealed(rarity: CardRarity, slot: number, generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        if (!this.isEventEnabled('cardFlip')) return;
        this.callSinkSafe('cardFlip', () => this.sink.cardFlip(rarity, slot));
    }

    public onUiClick(): void {
        if (!this.isEventEnabled('click')) return;
        this.callSinkSafe('click', () => this.sink.click());
    }

    public onResetForNewPack(nextGeneration?: number): void {
        this.onStopRip();
        this.ouchFiredForCurrentTear = false;
        if (nextGeneration !== undefined) {
            this.boundGeneration = nextGeneration;
        }
    }
}
