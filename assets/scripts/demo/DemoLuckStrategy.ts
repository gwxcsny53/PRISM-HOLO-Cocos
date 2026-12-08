/**
 * Demo-only Luck-Armed sealed-pack swap strategy extracted from `PackFeedbackController.ts`.
 * Production runtime never swaps sealed decks or reads Luck state.
 *
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import type { OpeningStageState } from '../core/card/CardSpreadController';
import type { TestDeckId } from './DemoFixedDecks';

export interface LuckToggleDecision {
    luckArmed: boolean;
    action: 'awaken-sealed' | 'restore-sealed' | 'deferred';
    nextDeckId: TestDeckId;
    shouldAwakenAnimation: boolean;
    shouldShakePeek: boolean;
}

export class DemoLuckStrategy {
    private selectedBaseDeckId: TestDeckId = 'mixed';
    private luckArmed = false;
    private awakenCount = 0;

    public getSelectedBaseDeckId(): TestDeckId {
        return this.selectedBaseDeckId;
    }

    public setSelectedBaseDeckId(deckId: TestDeckId): void {
        this.selectedBaseDeckId = deckId;
    }

    public isLuckArmed(): boolean {
        return this.luckArmed;
    }

    public getDeckIdForFreshPack(): TestDeckId {
        return this.luckArmed ? 'all-high-rarity' : this.selectedBaseDeckId;
    }

    public getEffectiveSealedDeckId(): TestDeckId {
        return this.luckArmed ? 'all-high-rarity' : this.selectedBaseDeckId;
    }

    public getLuckLabel(): string {
        return this.luckArmed ? '欧皇已装填' : '欧皇待命';
    }

    public getAwakenCount(): number {
        return this.awakenCount;
    }

    public consumeLuckOnBurst(): boolean {
        const wasArmed = this.luckArmed;
        this.luckArmed = false;
        return wasArmed;
    }

    public toggleLuckArmed(stageState: OpeningStageState, tearTargetProgress: number): LuckToggleDecision {
        this.luckArmed = !this.luckArmed;

        if ((stageState === 'idle' || stageState === 'enter') && tearTargetProgress === 0) {
            if (this.luckArmed) {
                this.awakenCount++;
                return {
                    luckArmed: true,
                    action: 'awaken-sealed',
                    nextDeckId: 'all-high-rarity',
                    shouldAwakenAnimation: true,
                    shouldShakePeek: true,
                };
            }
            return {
                luckArmed: false,
                action: 'restore-sealed',
                nextDeckId: this.selectedBaseDeckId,
                shouldAwakenAnimation: false,
                shouldShakePeek: false,
            };
        }

        return {
            luckArmed: this.luckArmed,
            action: 'deferred',
            nextDeckId: this.luckArmed ? 'all-high-rarity' : this.selectedBaseDeckId,
            shouldAwakenAnimation: false,
            shouldShakePeek: false,
        };
    }
}
