/**
 * Pure TypeScript controller for Shake-Pack Peek, Fast Pointer Shake Detection,
 * Pack Peek Aura, God Pack Breathing Aura, and Luck-Armed State Machine.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\main.js:143-168, 1010-1066, 1578-1622, 1913-1931, 2021`
 * and `F:\proj\prism-holo-pack\src\styles.css:445-478`.
 *
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

import { type CardRarity, RARITY_META } from '../card/CardData';
import type { OpeningStageState, PackOpeningData, TestDeckId } from '../card/CardSpreadController';

export const SHAKE_PEEK_COOLDOWN_SEC = 0.32;
export const PEEK_AURA_DURATION_SEC = 1.35;
export const GOD_AURA_BREATHE_PERIOD_SEC = 2.2;
export const POINTER_SHAKE_VX_THRESHOLD = 34;
export const POINTER_SHAKE_ENERGY_THRESHOLD = 290;
export const POINTER_SHAKE_DECAY_RATE = 4.5;

const PEEK_AURA_TRANSITION_OPACITY_SEC = 0.38;
const PEEK_AURA_TRANSITION_SCALE_SEC = 0.45;

export const PEEK_RARITY_NAMES: Record<CardRarity, string> = {
    common: '常规卡包',
    rare: '稀有微光',
    holo: '全息虹彩',
    ultra: '超稀有金光',
    secret: '秘藏幻彩神迹',
};

export interface DeckRaritySummary {
    topRarity: CardRarity;
    maxRank: number;
    isGodPack: boolean;
}

export function computeDeckRaritySummary(deck: PackOpeningData): DeckRaritySummary {
    let maxRank = 1;
    let topRarity: CardRarity = 'common';
    for (let i = 0; i < deck.entries.length; i++) {
        const rarity = deck.entries[i].cardDefinition.rarity;
        const rank = RARITY_META[rarity].rank;
        if (rank > maxRank) {
            maxRank = rank;
            topRarity = rarity;
        }
    }
    return {
        topRarity,
        maxRank,
        isGodPack: deck.isGodPack,
    };
}

export interface ParsedRgbaColor {
    r: number;
    g: number;
    b: number;
    a: number;
}

export function parseCssColorRgba(color: string): ParsedRgbaColor {
    const hexMatch = /^#([0-9a-f]{6})$/i.exec(color.trim());
    if (hexMatch) {
        const hex = hexMatch[1];
        return {
            r: parseInt(hex.slice(0, 2), 16) / 255,
            g: parseInt(hex.slice(2, 4), 16) / 255,
            b: parseInt(hex.slice(4, 6), 16) / 255,
            a: 1,
        };
    }

    const rgbaMatch = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/i.exec(color.trim());
    if (rgbaMatch) {
        return {
            r: Math.min(1, Math.max(0, Number(rgbaMatch[1]) / 255)),
            g: Math.min(1, Math.max(0, Number(rgbaMatch[2]) / 255)),
            b: Math.min(1, Math.max(0, Number(rgbaMatch[3]) / 255)),
            a: rgbaMatch[4] !== undefined ? Math.min(1, Math.max(0, Number(rgbaMatch[4]))) : 1,
        };
    }

    return { r: 1, g: 0.77, b: 0.22, a: 0.58 };
}

export type ShakePeekSource = 'button' | 'pointer' | 'awaken' | 'debug';

export interface ShakePeekLocalSparkPoint {
    lx: number;
    ly: number;
    lz: number;
}

export interface ShakePeekResult {
    triggered: boolean;
    reason?: 'wrong-stage' | 'torn-past-threshold' | 'cooldown';
    source: ShakePeekSource;
    interruptedEnter: boolean;
    topRarity: CardRarity;
    maxRank: number;
    isGodPack: boolean;
    label: string;
    hintText: string;
    auraCssColor: string;
    /** Cocos rotational velocity impulse (deg/s). */
    rzVelDeg: number;
    /** Horizontal velocity impulse in CSS px/s (same sign in Cocos +X). */
    xVelCssPx: number;
    /** Vertical velocity impulse in Cocos world-aligned up CSS px/s (+up). */
    yUpVelCssPx: number;
    squeezeVelImpulse: number;
    sparkPoints: ShakePeekLocalSparkPoint[];
}

export interface LuckToggleDecision {
    luckArmed: boolean;
    action: 'awaken-sealed' | 'restore-sealed' | 'deferred';
    nextDeckId: TestDeckId;
    shouldAwakenAnimation: boolean;
    shouldShakePeek: boolean;
}

export interface PackAuraFrame {
    visible: boolean;
    active: boolean;
    godMode: boolean;
    opacity: number;
    scale: number;
    colorCss: string;
    rgba: [number, number, number, number];
}

const DEFAULT_GOD_AURA_CSS = 'rgba(255, 198, 64, 0.65)';
const PEEK_GOD_AURA_CSS = 'rgba(255, 198, 58, 0.78)';
const DEFAULT_PEEK_AURA_CSS = 'rgba(255, 196, 56, 0.58)';

export class PackFeedbackController {
    private readonly rng: () => number;

    private selectedBaseDeckId: TestDeckId = 'mixed';
    private luckArmed = false;

    private clockSec = 0;
    private lastShakeAtSec = -10;
    private peekAuraUntilSec = -10;
    private peekAuraColorCss = DEFAULT_PEEK_AURA_CSS;
    private peekOpacityBlend = 0;
    private peekScaleBlend = 0.86;
    private godBreatheElapsedSec = 0;
    private prevGodMode = false;

    private prevPointerClientX: number | null = null;
    private pointerShakeEnergy = 0;

    private peekCount = 0;
    private awakenCount = 0;
    private lastPeekLabel = '';
    private lastHintText = '';

    constructor(rng: () => number = Math.random) {
        this.rng = rng;
    }

    public getSelectedBaseDeckId(): TestDeckId {
        return this.selectedBaseDeckId;
    }

    public setSelectedBaseDeckId(deckId: TestDeckId): void {
        this.selectedBaseDeckId = deckId;
    }

    public isLuckArmed(): boolean {
        return this.luckArmed;
    }

    /** Returns the deck that should be active when entering a fresh pack (`enterFreshPack`). */
    public getDeckIdForFreshPack(): TestDeckId {
        return this.luckArmed ? 'all-high-rarity' : this.selectedBaseDeckId;
    }

    public getEffectiveSealedDeckId(): TestDeckId {
        return this.luckArmed ? 'all-high-rarity' : this.selectedBaseDeckId;
    }

    public getLuckLabel(): string {
        return this.luckArmed ? '欧皇已装填' : '欧皇待命';
    }

    public getCooldownRemainingSec(): number {
        return Math.max(0, SHAKE_PEEK_COOLDOWN_SEC - (this.clockSec - this.lastShakeAtSec));
    }

    public getPointerShakeEnergy(): number {
        return this.pointerShakeEnergy;
    }

    public getPeekCount(): number {
        return this.peekCount;
    }

    public getAwakenCount(): number {
        return this.awakenCount;
    }

    public getLastPeekLabel(): string {
        return this.lastPeekLabel;
    }

    public getLastHintText(): string {
        return this.lastHintText;
    }

    /** Resets transient pack-level aura/pointer-energy timers while intentionally keeping `luckArmed` & `selectedBaseDeckId`. */
    public resetForNewPack(clearCooldown = false): void {
        this.peekAuraUntilSec = -10;
        this.peekOpacityBlend = 0;
        this.peekScaleBlend = 0.86;
        this.godBreatheElapsedSec = 0;
        this.prevGodMode = false;
        this.prevPointerClientX = null;
        this.pointerShakeEnergy = 0;
        this.lastPeekLabel = '';
        this.lastHintText = '';
        if (clearCooldown) {
            this.lastShakeAtSec = -10;
        }
    }

    public clearPeekAuraOnBurst(): void {
        this.peekAuraUntilSec = -10;
        this.peekOpacityBlend = 0;
        this.peekScaleBlend = 0.86;
        this.godBreatheElapsedSec = 0;
        this.prevGodMode = false;
        this.pointerShakeEnergy = 0;
    }

    /** Consumes `luckArmed` on pack burst (`main.js:1732`). */
    public consumeLuckOnBurst(): boolean {
        const wasArmed = this.luckArmed;
        this.luckArmed = false;
        this.clearPeekAuraOnBurst();
        return wasArmed;
    }

    /**
     * Toggles `luckArmed` matching `main.js:1579-1614`:
     * - When `(idle || enter) && tearTargetProgress === 0`: switches sealed pack immediately;
     *   if armed, awakens with 360° spin + twin rings + sparks + `shakePackPeek()`.
     * - When tearing or `open`/`spread`: defers to next pack (`Play Again`).
     */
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

    /**
     * Executes Shake-Pack Peek if stage, tear threshold (`<= 0.05`), and `0.32s` cooldown allow.
     * Reduced Motion preserves hint label + static aura while disabling strong impulses & sparks.
     */
    public triggerShakePeek(
        stageState: OpeningStageState,
        tearTargetProgress: number,
        deck: PackOpeningData,
        source: ShakePeekSource,
        reducedMotion: boolean,
    ): ShakePeekResult {
        const summary = computeDeckRaritySummary(deck);
        if (stageState !== 'idle' && stageState !== 'enter') {
            return this.buildRejectedResult('wrong-stage', source, summary);
        }
        if (tearTargetProgress > 0.05) {
            return this.buildRejectedResult('torn-past-threshold', source, summary);
        }
        if (this.clockSec - this.lastShakeAtSec < SHAKE_PEEK_COOLDOWN_SEC) {
            return this.buildRejectedResult('cooldown', source, summary);
        }

        this.lastShakeAtSec = this.clockSec;
        this.peekCount++;

        const interruptedEnter = stageState === 'enter';
        const label = summary.isGodPack ? '欧皇全闪气息' : PEEK_RARITY_NAMES[summary.topRarity];
        const hintText = `验包感应：封口透出【${label}】· 拖动顶部撕开`;
        const auraCssColor = summary.isGodPack
            ? PEEK_GOD_AURA_CSS
            : RARITY_META[summary.topRarity].aura || 'rgba(130, 175, 255, 0.45)';

        this.lastPeekLabel = label;
        this.lastHintText = hintText;
        this.peekAuraColorCss = auraCssColor;
        this.peekAuraUntilSec = this.clockSec + PEEK_AURA_DURATION_SEC;

        const signRz: 1 | -1 = this.rng() < 0.5 ? -1 : 1;
        const signX: 1 | -1 = this.rng() < 0.5 ? -1 : 1;

        const sparkPoints: ShakePeekLocalSparkPoint[] = [];
        if (!reducedMotion) {
            for (let i = 0; i < 4; i++) {
                sparkPoints.push({
                    lx: 18 + this.rng() * (82 - 18),
                    ly: 8,
                    lz: 8,
                });
            }
        }

        return {
            triggered: true,
            source,
            interruptedEnter,
            topRarity: summary.topRarity,
            maxRank: summary.maxRank,
            isGodPack: summary.isGodPack,
            label,
            hintText,
            auraCssColor,
            rzVelDeg: reducedMotion ? 0 : -signRz * (210 + summary.maxRank * 35),
            xVelCssPx: reducedMotion ? 0 : signX * 320,
            yUpVelCssPx: reducedMotion ? 0 : 180,
            squeezeVelImpulse: reducedMotion ? 0 : 11,
            sparkPoints,
        };
    }

    /**
     * Tracks pointer horizontal speed and triggers Shake-Pack Peek automatically when shaken rapidly
     * (`main.js:1914-1930`): `vx > 34`, cumulative `energy > 290`.
     */
    public samplePointerMove(
        clientX: number,
        stageState: OpeningStageState,
        tearTargetProgress: number,
        isDragging: boolean,
        deck: PackOpeningData,
        reducedMotion: boolean,
        modalOpen = false,
    ): ShakePeekResult | null {
        if (!Number.isFinite(clientX)) return null;
        if (this.prevPointerClientX === null) {
            this.prevPointerClientX = clientX;
            return null;
        }
        const vx = Math.abs(clientX - this.prevPointerClientX);
        this.prevPointerClientX = clientX;

        if ((stageState === 'idle' || stageState === 'enter') && !isDragging && tearTargetProgress === 0 && !modalOpen) {
            if (vx > POINTER_SHAKE_VX_THRESHOLD) {
                this.pointerShakeEnergy += vx;
                if (this.pointerShakeEnergy > POINTER_SHAKE_ENERGY_THRESHOLD) {
                    this.pointerShakeEnergy = 0;
                    return this.triggerShakePeek(stageState, tearTargetProgress, deck, 'pointer', reducedMotion);
                }
            }
        }
        return null;
    }

    public clearPointerTracking(): void {
        this.prevPointerClientX = null;
        this.pointerShakeEnergy = 0;
    }

    public step(
        dt: number,
        stageState: OpeningStageState,
        isGodPack: boolean,
        reducedMotion: boolean,
        out?: PackAuraFrame,
    ): PackAuraFrame {
        const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
        this.clockSec += safeDt;

        if (safeDt > 0) {
            this.pointerShakeEnergy *= Math.exp(-safeDt * POINTER_SHAKE_DECAY_RATE);
            if (this.pointerShakeEnergy < 1e-3) {
                this.pointerShakeEnergy = 0;
            }
        }

        const isSealed = stageState === 'enter' || stageState === 'idle';
        const peekActive = isSealed && this.clockSec < this.peekAuraUntilSec;
        const godMode = isSealed && isGodPack;

        if (!isSealed) {
            this.peekAuraUntilSec = -10;
            this.peekOpacityBlend = 0;
            this.peekScaleBlend = 0.86;
            this.godBreatheElapsedSec = 0;
            this.prevGodMode = false;
        } else {
            // Track peek transition (`opacity 0.38s`, `scale 0.45s`)
            const targetOp = peekActive ? 0.92 : 0;
            const targetSc = peekActive ? 1.05 : 0.86;
            if (reducedMotion) {
                this.peekOpacityBlend = targetOp;
                this.peekScaleBlend = targetSc;
            } else if (safeDt > 0) {
                const stepOp = (safeDt / PEEK_AURA_TRANSITION_OPACITY_SEC) * 0.92;
                const stepSc = (safeDt / PEEK_AURA_TRANSITION_SCALE_SEC) * (1.05 - 0.86);
                if (this.peekOpacityBlend < targetOp) {
                    this.peekOpacityBlend = Math.min(targetOp, this.peekOpacityBlend + stepOp);
                } else {
                    this.peekOpacityBlend = Math.max(targetOp, this.peekOpacityBlend - stepOp);
                }
                if (this.peekScaleBlend < targetSc) {
                    this.peekScaleBlend = Math.min(targetSc, this.peekScaleBlend + stepSc);
                } else {
                    this.peekScaleBlend = Math.max(targetSc, this.peekScaleBlend - stepSc);
                }
            }

            // God Pack idle breathing (`styles.css:466-478`, priority overrides `.active`)
            if (godMode) {
                if (!this.prevGodMode) {
                    this.godBreatheElapsedSec = 0;
                } else if (!reducedMotion && safeDt > 0) {
                    this.godBreatheElapsedSec = (this.godBreatheElapsedSec + safeDt) % GOD_AURA_BREATHE_PERIOD_SEC;
                }
            } else {
                this.godBreatheElapsedSec = 0;
            }
            this.prevGodMode = godMode;
        }

        return this.getAuraFrame(stageState, isGodPack, reducedMotion, out);
    }

    public getAuraFrame(
        stageState: OpeningStageState,
        isGodPack: boolean,
        reducedMotion: boolean,
        out: PackAuraFrame = {
            visible: false,
            active: false,
            godMode: false,
            opacity: 0,
            scale: 0.86,
            colorCss: DEFAULT_PEEK_AURA_CSS,
            rgba: [1, 0.77, 0.22, 0.58],
        },
    ): PackAuraFrame {
        const isSealed = stageState === 'enter' || stageState === 'idle';
        const peekActive = isSealed && this.clockSec < this.peekAuraUntilSec;
        const godMode = isSealed && isGodPack;

        out.active = peekActive;
        out.godMode = godMode;

        if (!isSealed) {
            out.visible = false;
            out.opacity = 0;
            out.scale = 0.86;
            out.colorCss = this.peekAuraColorCss;
            const c = parseCssColorRgba(this.peekAuraColorCss);
            out.rgba[0] = c.r;
            out.rgba[1] = c.g;
            out.rgba[2] = c.b;
            out.rgba[3] = c.a;
            return out;
        }

        if (godMode) {
            // `.pack-aura.god-mode` overrides `.active` CSS rules cleanly
            let opacity = 0.76;
            let scale = 1.0;
            if (!reducedMotion) {
                const phase = (this.godBreatheElapsedSec / GOD_AURA_BREATHE_PERIOD_SEC) * Math.PI * 2;
                const k = 0.5 - 0.5 * Math.cos(phase); // 0 -> 1 (at 50%) -> 0 (`ease-in-out`)
                opacity = 0.76 + (0.98 - 0.76) * k;
                scale = 1.0 + (1.09 - 1.0) * k;
            }
            out.visible = true;
            out.opacity = opacity;
            out.scale = scale;
            out.colorCss = DEFAULT_GOD_AURA_CSS;
            const c = parseCssColorRgba(DEFAULT_GOD_AURA_CSS);
            out.rgba[0] = c.r;
            out.rgba[1] = c.g;
            out.rgba[2] = c.b;
            out.rgba[3] = c.a;
            return out;
        }

        const c = parseCssColorRgba(this.peekAuraColorCss);
        out.colorCss = this.peekAuraColorCss;
        out.rgba[0] = c.r;
        out.rgba[1] = c.g;
        out.rgba[2] = c.b;
        out.rgba[3] = c.a;
        out.opacity = this.peekOpacityBlend;
        out.scale = this.peekScaleBlend;
        out.visible = this.peekOpacityBlend > 0.005 && c.a > 0.005;
        return out;
    }

    private buildRejectedResult(
        reason: 'wrong-stage' | 'torn-past-threshold' | 'cooldown',
        source: ShakePeekSource,
        summary: DeckRaritySummary,
    ): ShakePeekResult {
        return {
            triggered: false,
            reason,
            source,
            interruptedEnter: false,
            topRarity: summary.topRarity,
            maxRank: summary.maxRank,
            isGodPack: summary.isGodPack,
            label: '',
            hintText: '',
            auraCssColor: DEFAULT_PEEK_AURA_CSS,
            rzVelDeg: 0,
            xVelCssPx: 0,
            yUpVelCssPx: 0,
            squeezeVelImpulse: 0,
            sparkPoints: [],
        };
    }
}
