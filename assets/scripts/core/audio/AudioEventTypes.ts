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
 * Pure TS gameplay-to-SFX event router enforcing original timing, generation guards,
 * Reduced Motion suppression rules (`packArrive` + `swirl` only), and tear-loop silencing.
 */
export class AudioEventRouter {
    private readonly sink: ProceduralAudioInterface;
    private reducedMotion = false;
    private ouchFiredForCurrentTear = false;
    private ripActive = false;
    private boundGeneration: number | null = null;
    private lastBurstGeneration = -1;
    private lastSwirlGeneration = -1;

    constructor(sink: ProceduralAudioInterface) {
        this.sink = sink;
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
        this.sink.stopActiveVoices?.();
    }

    private isStaleGeneration(generation?: number): boolean {
        return generation !== undefined && this.boundGeneration !== null && generation !== this.boundGeneration;
    }

    public onPackArrive(generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        if (this.reducedMotion) return;
        this.sink.packArrive();
    }

    public onPackGrabbed(generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        this.sink.grab();
    }

    public onTearWinceStart(generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        if (this.ouchFiredForCurrentTear) return;
        this.ouchFiredForCurrentTear = true;
        this.sink.ouch();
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
        if (stageBeforeTear === 'idle' && !isPaused && isActivelyTearing) {
            const intensity = computeRipIntensity(deltaProgress, rawDtSec);
            if (intensity > 0) {
                this.ripActive = true;
                this.sink.setRip(intensity);
            } else if (this.ripActive) {
                this.ripActive = false;
                this.sink.setRip(0);
            }
            return;
        }

        if (this.ripActive) {
            this.ripActive = false;
            this.sink.setRip(0);
        }
    }

    public onTearRelease(wasWincing: boolean, isPartialSettle: boolean, generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        this.onStopRip();
        this.ouchFiredForCurrentTear = false;
        if (isPartialSettle) {
            if (wasWincing) {
                this.sink.relief();
            } else {
                this.sink.boing();
            }
        }
    }

    public onStopRip(): void {
        this.ripActive = false;
        this.sink.setRip(0);
    }

    public onPackOpened(openingGeneration: number, isGodPack: boolean): void {
        if (this.isStaleGeneration(openingGeneration)) return;
        if (openingGeneration <= this.lastBurstGeneration) return;
        this.onStopRip();
        this.ouchFiredForCurrentTear = false;
        this.lastBurstGeneration = openingGeneration;
        this.sink.burst(isGodPack);
    }

    public onOrbitStarted(openingGeneration: number, durationSec: number): void {
        if (this.isStaleGeneration(openingGeneration)) return;
        if (openingGeneration <= this.lastSwirlGeneration) return;
        this.lastSwirlGeneration = openingGeneration;
        if (this.reducedMotion) return;
        this.sink.swirl(durationSec);
    }

    public onShakePeek(maxRank: number, generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        this.sink.shake(maxRank);
    }

    public onCardLanded(slot: number, generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        this.sink.cardLand(slot);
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
            this.sink.cardTease(rarity, slot);
        } else {
            this.sink.cardHover(slot);
        }
    }

    public onCardRevealed(rarity: CardRarity, slot: number, generation?: number): void {
        if (this.isStaleGeneration(generation)) return;
        this.sink.cardFlip(rarity, slot);
    }

    public onUiClick(): void {
        this.sink.click();
    }

    public onResetForNewPack(nextGeneration?: number): void {
        this.onStopRip();
        this.ouchFiredForCurrentTear = false;
        if (nextGeneration !== undefined) {
            this.boundGeneration = nextGeneration;
        }
    }
}
