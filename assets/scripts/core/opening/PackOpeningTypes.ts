/**
 * Pure TypeScript public data contracts, session states, lifecycle events, and error types
 * for the reusable PRISM pack-opening presentation component.
 *
 * Zero dependency on `cc`, `DOM`, `window`, or Demo fixtures.
 */

import type { CardDefinition, CardFoilVariant, CardRarity } from '../card/CardData';

export interface OpeningCardInput {
    readonly cardId: string;
    readonly variant?: CardFoilVariant;
    readonly instanceId?: string;
}

export type PackThemeId =
    | 'CBL-01'
    | 'CRM-02'
    | 'VLT-03'
    | 'EMR-04'
    | 'OBS-05'
    | 'RSE-06'
    | 'prism-blue'
    | 'solar-gold';

export interface PackOpeningRequest {
    readonly packId: string;
    readonly cards: readonly OpeningCardInput[];
    readonly themeId?: string;
    readonly isGodPack?: boolean;
    readonly label?: string;
    readonly playAwakening?: boolean;
}

export interface CardDefinitionProvider {
    findCardById(id: string): CardDefinition | undefined;
}

export interface PackCardEntry {
    readonly instanceId: string;
    readonly cardDefinition: CardDefinition;
    readonly foilVariant: CardFoilVariant;
}

export interface PackOpeningData {
    readonly id: string;
    readonly label: string;
    readonly isGodPack: boolean;
    readonly themeId: string;
    readonly themeIndex?: number;
    readonly playAwakening?: boolean;
    readonly entries: readonly PackCardEntry[];
}

export type OpeningState =
    | 'uninitialized'
    | 'initializing'
    | 'ready'
    | 'preparing'
    | 'playing'
    | 'completed'
    | 'error'
    | 'disposed';

export type OpeningErrorCode =
    | 'INVALID_CONFIG'
    | 'INVALID_REQUEST'
    | 'NOT_INITIALIZED'
    | 'ALREADY_INITIALIZING'
    | 'BUSY'
    | 'CANVAS_OCCUPIED'
    | 'ASSET_LOAD_FAILED'
    | 'CANCELLED'
    | 'DISPOSED'
    | 'LAYER_CONFLICT'
    | 'INTERNAL_ERROR';

export type OpeningErrorPhase = 'initialize' | 'validate' | 'prepare' | 'play' | 'runtime' | 'close';

export interface OpeningError {
    readonly code: OpeningErrorCode;
    readonly phase: OpeningErrorPhase;
    readonly message: string;
    readonly field?: string;
    readonly sessionId?: string;
    readonly packId?: string;
    readonly details?: readonly string[];
    readonly failedResources?: readonly string[];
}

export class OpeningErrorException extends Error {
    public readonly openingError: OpeningError;

    constructor(error: OpeningError) {
        super(`[${error.code}] (${error.phase}): ${error.message}`);
        this.name = 'OpeningErrorException';
        this.openingError = error;
    }
}

export interface OpeningCardSnapshot {
    readonly instanceId: string;
    readonly cardId: string;
    readonly variant: CardFoilVariant;
    readonly rarity: CardRarity;
    readonly name: string;
    readonly serial: string;
    readonly inputIndex: number;
    readonly slot: number;
}

export type OpeningEvent =
    | { readonly type: 'ready' }
    | {
          readonly type: 'started';
          readonly sessionId: string;
          readonly packId: string;
          readonly openingGeneration: number;
          readonly themeCode: string;
          readonly isGodPack: boolean;
          readonly cards: readonly OpeningCardSnapshot[];
      }
    | {
          readonly type: 'packOpened';
          readonly sessionId: string;
          readonly packId: string;
          readonly openingGeneration: number;
          readonly isGodPack: boolean;
      }
    | {
          readonly type: 'cardEjected' | 'cardLanded' | 'cardRevealed' | 'cardRevealSettled';
          readonly sessionId: string;
          readonly packId: string;
          readonly openingGeneration: number;
          readonly instanceId: string;
          readonly cardId: string;
          readonly variant: CardFoilVariant;
          readonly rarity: CardRarity;
          readonly inputIndex: number;
          readonly slot: number;
          readonly card: OpeningCardSnapshot;
      }
    | {
          readonly type: 'orbitStarted' | 'spreadReady' | 'allCardsRevealed';
          readonly sessionId: string;
          readonly packId: string;
          readonly openingGeneration: number;
      }
    | {
          readonly type: 'completed';
          readonly sessionId: string;
          readonly packId: string;
          readonly openingGeneration: number;
          readonly cards: readonly OpeningCardSnapshot[];
      }
    | {
          readonly type: 'requestNext';
          readonly sessionId: string;
          readonly packId: string;
          readonly openingGeneration: number;
      }
    | {
          readonly type: 'closed';
          readonly sessionId: string;
          readonly packId: string;
          readonly openingGeneration: number;
          readonly wasCompleted: boolean;
      }
    | {
          readonly type: 'cancelled';
          readonly sessionId: string;
          readonly packId: string;
          readonly openingGeneration: number;
          readonly reason: string;
          readonly phase: 'preparing' | 'playing';
      }
    | {
          readonly type: 'error';
          readonly error: OpeningError;
      };

export interface OpeningSessionOutcome {
    readonly status: 'completed' | 'cancelled' | 'error';
    readonly wasCompleted: boolean;
    readonly sessionId: string;
    readonly packId: string;
    readonly openingGeneration: number;
    readonly reason?: string;
    readonly error?: OpeningError;
}

export interface OpeningSessionHandle {
    readonly sessionId: string;
    readonly packId: string;
    readonly openingGeneration: number;
    readonly finished: Promise<OpeningSessionOutcome>;
    cancel(reason?: string): void;
    close(): void;
}
