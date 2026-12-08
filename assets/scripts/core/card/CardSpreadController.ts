/**
 * Pure TypeScript 5-card spread orchestration controller:
 * manages fixed test decks, pack-open snapshot handoff, staggered ejection,
 * real-time bag-mouth orbit trigger, 1.22s spiral trajectory, fan settling,
 * spread gate, Flip-All queue, unique zoomed-card neighbor retreat, depth ranking,
 * resize preservation, Reduced Motion, Play-Again cleanup, and lifecycle events.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\main.js:1136-1452, 1715-1814, 2212-2342`.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import { stepSprings } from '../pack/SpringValue';
import {
    ASTRAL_CARD,
    type CardDefinition,
    type CardFoilVariant,
    EMBER_CARD,
    FACET_CARD,
    HELIOS_CARD,
    MOCHI_CARD,
    NIMBUS_CARD,
    ORBIT_CARD,
    PRISMIX_CARD,
    RARITY_META,
    SPROUT_CARD,
    TIDE_CARD,
    VORTEX_CARD,
    VOXEL_CARD,
} from './CardData';
import { type ComputedFanSlot, computeFanSlotPose } from './CardFanLayout';
import {
    CardMotionController,
    type CardMotionFrame,
    type CardViewportMetrics,
} from './CardMotionController';
import {
    type CardOrbitInitState,
    ORBIT_DURATION_SEC,
    type OrbitPoseResult,
    SPREAD_READY_DELAY_AFTER_ORBIT_SEC,
    SPREAD_READY_REDUCED_DELAY_SEC,
    createOrbitInitState,
    stepOrbitPose,
} from './CardOrbitMotion';

export type OpeningStageState = 'enter' | 'idle' | 'open' | 'spread';
export type CardSpreadPhase = 'inside' | 'ejected' | 'orbit' | 'fanned';
export type TestDeckId = 'mixed' | 'foil-variant' | 'all-high-rarity' | 'catalog-a' | 'catalog-b';

export interface PackCardEntry {
    instanceId: string;
    cardDefinition: CardDefinition;
    foilVariant: CardFoilVariant;
}

export interface PackOpeningData {
    id: TestDeckId;
    label: string;
    isGodPack: boolean;
    themeId: 'prism-blue' | 'solar-gold';
    entries: readonly PackCardEntry[];
}

export interface PackOpenSnapshot {
    openingGeneration: number;
    packPoseXCss: number;
    packPoseYCss: number;
    packPoseRxDeg: number;
    packPoseRyDeg: number;
    packPoseRzDeg: number;
    packWidthCss: number;
    packHeightCss: number;
    maxTearY: number;
    tearDirection: 1 | -1;
    reducedMotion: boolean;
    deck: PackOpeningData;
}

export interface CardEventContext {
    openingGeneration: number;
    instanceId: string;
    idx: number;
    slot: number;
    cardDefinition: CardDefinition;
    foilVariant: CardFoilVariant;
}

export interface SpreadLifecycleEvents {
    onPackOpened?: (snapshot: PackOpenSnapshot) => void;
    onCardEjected?: (ctx: CardEventContext) => void;
    onOrbitStarted?: (openingGeneration: number) => void;
    onCardLanded?: (ctx: CardEventContext) => void;
    onSpreadReady?: (openingGeneration: number) => void;
    onCardRevealed?: (ctx: CardEventContext) => void;
    onRevealAnimationSettled?: (ctx: CardEventContext) => void;
    onCardHoverChanged?: (ctx: CardEventContext, hovered: boolean, revealed: boolean) => void;
    onAllCardsRevealed?: (openingGeneration: number) => void;
    onPackReset?: (openingGeneration: number) => void;
}

export interface CardSpreadItem {
    readonly idx: number;
    readonly slot: number;
    instanceId: string;
    entry: PackCardEntry;
    phase: CardSpreadPhase;
    visible: boolean;
    depthRank: number;
    elevated: boolean;
    zIndex: number;
    fan: ComputedFanSlot;
    orbitInit: CardOrbitInitState | null;
    ejectedEventFired: boolean;
    landedEventFired: boolean;
    readonly motion: CardMotionController;
    lastFrame: CardMotionFrame | null;
}

interface PendingBatchReveal {
    generation: number;
    instanceId: string;
    dueSec: number;
}

const FIXED_MIXED_ENTRIES: readonly PackCardEntry[] = [
    { instanceId: 'mixed_0_astral', cardDefinition: ASTRAL_CARD, foilVariant: 'none' },
    { instanceId: 'mixed_1_helios', cardDefinition: HELIOS_CARD, foilVariant: 'none' },
    { instanceId: 'mixed_2_orbit', cardDefinition: ORBIT_CARD, foilVariant: 'none' },
    { instanceId: 'mixed_3_blaze', cardDefinition: EMBER_CARD, foilVariant: 'none' },
    { instanceId: 'mixed_4_mochi', cardDefinition: MOCHI_CARD, foilVariant: 'none' },
];

const FIXED_FOIL_ENTRIES: readonly PackCardEntry[] = [
    { instanceId: 'foil_0_mochi_none', cardDefinition: MOCHI_CARD, foilVariant: 'none' },
    { instanceId: 'foil_1_mochi_reverse', cardDefinition: MOCHI_CARD, foilVariant: 'reverse' },
    { instanceId: 'foil_2_mochi_prism', cardDefinition: MOCHI_CARD, foilVariant: 'prism' },
    { instanceId: 'foil_3_prismix_none', cardDefinition: PRISMIX_CARD, foilVariant: 'none' },
    { instanceId: 'foil_4_astral_prism', cardDefinition: ASTRAL_CARD, foilVariant: 'prism' },
];

const FIXED_HIGH_RARITY_ENTRIES: readonly PackCardEntry[] = [
    { instanceId: 'high_0_astral_prism', cardDefinition: ASTRAL_CARD, foilVariant: 'prism' },
    { instanceId: 'high_1_prismix_none', cardDefinition: PRISMIX_CARD, foilVariant: 'none' },
    { instanceId: 'high_2_helios_reverse', cardDefinition: HELIOS_CARD, foilVariant: 'reverse' },
    { instanceId: 'high_3_orbit_prism', cardDefinition: ORBIT_CARD, foilVariant: 'prism' },
    { instanceId: 'high_4_orbit_none', cardDefinition: ORBIT_CARD, foilVariant: 'none' },
];

const FIXED_CATALOG_A_ENTRIES: readonly PackCardEntry[] = [
    { instanceId: 'catA_0_voxel_none', cardDefinition: VOXEL_CARD, foilVariant: 'none' },
    { instanceId: 'catA_1_sprout_none', cardDefinition: SPROUT_CARD, foilVariant: 'none' },
    { instanceId: 'catA_2_cloudy_none', cardDefinition: NIMBUS_CARD, foilVariant: 'none' },
    { instanceId: 'catA_3_ripple_reverse', cardDefinition: TIDE_CARD, foilVariant: 'reverse' },
    { instanceId: 'catA_4_nebula_none', cardDefinition: VORTEX_CARD, foilVariant: 'none' },
];

const FIXED_CATALOG_B_ENTRIES: readonly PackCardEntry[] = [
    { instanceId: 'catB_0_amethyst_none', cardDefinition: FACET_CARD, foilVariant: 'none' },
    { instanceId: 'catB_1_ripple_none', cardDefinition: TIDE_CARD, foilVariant: 'none' },
    { instanceId: 'catB_2_voxel_prism', cardDefinition: VOXEL_CARD, foilVariant: 'prism' },
    { instanceId: 'catB_3_mochi_reverse', cardDefinition: MOCHI_CARD, foilVariant: 'reverse' },
    { instanceId: 'catB_4_saturn_none', cardDefinition: ORBIT_CARD, foilVariant: 'none' },
];

export const FIXED_TEST_DECKS: Record<TestDeckId, PackOpeningData> = {
    mixed: {
        id: 'mixed',
        label: '普通混合包 (Astral..Mochi)',
        isGodPack: false,
        themeId: 'prism-blue',
        entries: FIXED_MIXED_ENTRIES,
    },
    'foil-variant': {
        id: 'foil-variant',
        label: '异画测试包 (3×Mochi异画+Ultra/Secret)',
        isGodPack: false,
        themeId: 'solar-gold',
        entries: FIXED_FOIL_ENTRIES,
    },
    'all-high-rarity': {
        id: 'all-high-rarity',
        label: '全高罕测试包 (全手动揭晓)',
        isGodPack: true,
        themeId: 'prism-blue',
        entries: FIXED_HIGH_RARITY_ENTRIES,
    },
    'catalog-a': {
        id: 'catalog-a',
        label: '扩展图鉴包 A (Voxel..Vortex)',
        isGodPack: false,
        themeId: 'prism-blue',
        entries: FIXED_CATALOG_A_ENTRIES,
    },
    'catalog-b': {
        id: 'catalog-b',
        label: '扩展图鉴包 B (Facet/Tide/Voxel/Mochi/Orbit)',
        isGodPack: false,
        themeId: 'solar-gold',
        entries: FIXED_CATALOG_B_ENTRIES,
    },
};

export function getFixedTestDeck(id: TestDeckId): PackOpeningData {
    const deck = FIXED_TEST_DECKS[id];
    if (!deck) {
        throw new Error(`Unknown test deck id: "${String(id)}"`);
    }
    return deck;
}

export class CardSpreadController {
    public stageState: OpeningStageState = 'enter';
    public openingGeneration = 0;
    public openedAtSec = -10;
    public orbitStartedAtSec: number | null = null;
    public spreadReady = false;
    public clockSec = 0;
    public paused = false;
    public reducedMotion = false;
    public zoomedInstanceId: string | null = null;
    public focusedSlot: number | null = null;

    public readonly items: CardSpreadItem[] = [];

    private activeDeck: PackOpeningData = FIXED_TEST_DECKS.mixed;
    private snapshot: PackOpenSnapshot | null = null;
    private events: SpreadLifecycleEvents = {};
    private readonly rng: () => number;
    private batchQueue: PendingBatchReveal[] = [];
    private allRevealedFired = false;
    private orbitStartedFired = false;
    private spreadReadyFired = false;

    private readonly tmpOrbit: OrbitPoseResult = { u: 0, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, landed: false };
    private readonly depthSortScratch: CardSpreadItem[] = [];

    constructor(deck: PackOpeningData = FIXED_TEST_DECKS.mixed, rng: () => number = Math.random) {
        this.activeDeck = deck;
        this.rng = rng;
        for (let i = 0; i < 5; i++) {
            const entry = deck.entries[i];
            const slot = 4 - i;
            const item: CardSpreadItem = {
                idx: i,
                slot,
                instanceId: entry.instanceId,
                entry,
                phase: 'inside',
                visible: false,
                depthRank: 5 - i,
                elevated: false,
                zIndex: 5 - i,
                fan: computeFanSlotPose(slot, 5, 1280, 720, 220),
                orbitInit: null,
                ejectedEventFired: false,
                landedEventFired: false,
                motion: new CardMotionController(entry.cardDefinition, rng),
                lastFrame: null,
            };
            this.bindItemCallbacks(item);
            this.items.push(item);
        }
    }

    public setEvents(events: SpreadLifecycleEvents): void {
        this.events = events;
    }

    public setDeck(deck: PackOpeningData): void {
        if (deck.entries.length !== 5) {
            throw new Error(`Expected exactly 5 entries in PackOpeningData, got ${deck.entries.length}`);
        }
        this.activeDeck = deck;
        for (let i = 0; i < 5; i++) {
            const entry = deck.entries[i];
            const item = this.items[i];
            item.entry = entry;
            item.instanceId = entry.instanceId;
        }
    }

    public getDeck(): PackOpeningData {
        return this.activeDeck;
    }

    /**
     * Safely replaces the 5 sealed-pack cards while preserving `openingGeneration`,
     * `clockSec`, and current sealed pack pose (`enter` / `idle`).
     */
    public swapSealedDeck(deck: PackOpeningData, viewport?: CardViewportMetrics): boolean {
        if (this.stageState !== 'enter' && this.stageState !== 'idle') {
            return false;
        }
        this.setDeck(deck);
        for (let i = 0; i < 5; i++) {
            const item = this.items[i];
            item.phase = 'inside';
            item.visible = false;
            item.orbitInit = null;
            item.ejectedEventFired = false;
            item.landedEventFired = false;
            item.elevated = false;
            item.motion.setExternalDisplayMode('normal');
            item.motion.resetForCard(item.entry.cardDefinition, {
                variant: item.entry.foilVariant,
                reducedMotion: this.reducedMotion,
                slotIndex: item.slot,
                cardIdx: item.idx,
                settled: false,
            });
            item.motion.setPaused(this.paused);
            if (viewport) {
                item.lastFrame = item.motion.buildUnmanagedFrame(0, viewport, false, 0, 0, -0.078 - i * 0.034);
            }
        }
        return true;
    }

    public setStageIdle(): void {
        if (this.stageState === 'enter') {
            this.stageState = 'idle';
        }
    }

    public setPaused(paused: boolean): void {
        this.paused = paused;
        for (const item of this.items) {
            item.motion.setPaused(paused);
        }
    }

    public setReducedMotion(enabled: boolean): void {
        this.reducedMotion = enabled;
        for (const item of this.items) {
            item.motion.setReducedMotion(enabled);
        }
        if (enabled && this.stageState === 'open' && !this.spreadReady) {
            this.jumpRemainingToSpreadImmediate();
        }
    }

    public getUnrevealedCount(): number {
        let count = 0;
        for (const item of this.items) {
            if (!item.motion.revealed) count++;
        }
        return count;
    }

    public getItemByInstanceId(instanceId: string | null): CardSpreadItem | null {
        if (!instanceId) return null;
        for (const item of this.items) {
            if (item.instanceId === instanceId) return item;
        }
        return null;
    }

    public getItemBySlot(slot: number): CardSpreadItem | null {
        for (const item of this.items) {
            if (item.slot === slot) return item;
        }
        return null;
    }

    /** Called cleanly once per pack burst (`main.js:1243-1340, 1715-1793`). */
    public startPackOpening(snap: Omit<PackOpenSnapshot, 'openingGeneration'>, viewport: CardViewportMetrics): void {
        if (this.stageState === 'open' || this.stageState === 'spread') {
            return;
        }

        const gen = this.openingGeneration + 1;
        this.openingGeneration = gen;
        this.activeDeck = snap.deck;
        this.reducedMotion = snap.reducedMotion;
        this.snapshot = { ...snap, openingGeneration: gen };
        this.stageState = 'open';
        this.openedAtSec = this.clockSec;
        this.orbitStartedAtSec = null;
        this.spreadReady = false;
        this.zoomedInstanceId = null;
        this.focusedSlot = null;
        this.batchQueue.length = 0;
        this.allRevealedFired = false;
        this.orbitStartedFired = false;
        this.spreadReadyFired = false;

        const initY = snap.packPoseYCss + snap.packHeightCss * ((snap.maxTearY + 39) / 100 - 0.5);

        for (let i = 0; i < 5; i++) {
            const entry = snap.deck.entries[i];
            const item = this.items[i];
            item.entry = entry;
            item.instanceId = entry.instanceId;
            item.orbitInit = null;
            item.ejectedEventFired = false;
            item.landedEventFired = false;
            item.elevated = false;

            const fan = computeFanSlotPose(
                item.slot,
                5,
                viewport.viewportWidthCss,
                viewport.viewportHeightCss,
                viewport.referenceCardWidthCss,
            );
            item.fan = fan;

            item.motion.resetForCard(entry.cardDefinition, {
                variant: entry.foilVariant,
                reducedMotion: snap.reducedMotion,
                slotIndex: item.slot,
                cardIdx: item.idx,
                fanPose: fan,
                settled: false,
            });
            item.motion.setPaused(this.paused);

            if (snap.reducedMotion) {
                item.phase = 'fanned';
                item.visible = true;
                item.motion.setSettled(fan, item.slot, false);
                item.lastFrame = item.motion.step(0, viewport);
            } else {
                item.phase = 'inside';
                // Stay invisible until launch (`sinceOpen > idx * 0.022`) so thick 3D cards never peek inside sealed pouch
                item.visible = false;
                const p = item.motion.pose;
                p.x.reset(snap.packPoseXCss);
                p.y.reset(initY);
                p.z.reset(3.5 - i * 1.75);
                p.rx.reset(0);
                p.ry.reset(0);
                p.rz.reset(snap.packPoseRzDeg);
                p.s.reset(0.94);
                p.x.configure(0.55, 0.22);
                p.y.configure(0.55, 0.22);
                p.z.configure(0.55, 0.22);
                p.rx.configure(0.55, 0.22);
                p.ry.configure(0.55, 0.22);
                p.rz.configure(0.55, 0.22);
                p.s.configure(0.55, 0.22);
                item.motion.flip.reset(180);
                item.motion.flip.configure(0.46, 0.24);
                item.lastFrame = item.motion.buildUnmanagedFrame(
                    0,
                    viewport,
                    false,
                    snap.packPoseRxDeg,
                    snap.packPoseRyDeg,
                    -0.078 - i * 0.034,
                );
            }
        }

        this.events.onPackOpened?.(this.snapshot);

        if (snap.reducedMotion) {
            this.orbitStartedAtSec = this.clockSec;
            this.orbitStartedFired = true;
            this.events.onOrbitStarted?.(gen);
            for (const item of this.items) {
                item.landedEventFired = true;
                this.events.onCardLanded?.(this.ctxFor(item));
            }
        }
    }

    /** Recomputes fan slots cleanly on viewport resize or orientation flip without resetting revealed states. */
    public updateViewportLayout(viewportWidthCss: number, viewportHeightCss: number, referenceCardWidthCss: number): void {
        for (const item of this.items) {
            const fan = computeFanSlotPose(item.slot, 5, viewportWidthCss, viewportHeightCss, referenceCardWidthCss);
            item.fan = fan;
            item.motion.updateFanPose(fan);
        }
    }

    /** Queues staggered batch reveal sorted ascending by rarity rank (`main.js:1803-1814`). */
    public triggerFlipAll(): number {
        if (this.stageState !== 'spread') return 0;
        const gen = this.openingGeneration;
        const unrevealed = this.items
            .filter((item) => !item.motion.revealed && item.phase === 'fanned')
            .sort((a, b) => {
                const diff = RARITY_META[a.entry.cardDefinition.rarity].rank - RARITY_META[b.entry.cardDefinition.rarity].rank;
                return diff !== 0 ? diff : a.idx - b.idx;
            });

        this.batchQueue.length = 0;
        unrevealed.forEach((item, orderIdx) => {
            this.batchQueue.push({
                generation: gen,
                instanceId: item.instanceId,
                dueSec: this.clockSec + orderIdx * 0.145,
            });
        });
        return unrevealed.length;
    }

    /** Reveals specific card if settled & unrevealed (handles single click, swipe, batch). */
    public revealCardById(instanceId: string): boolean {
        const item = this.getItemByInstanceId(instanceId);
        if (!item || item.phase !== 'fanned' || item.motion.revealed) {
            return false;
        }
        return item.motion.reveal();
    }

    /** Handles direct click/Enter activation on a card (`main.js:1310-1320`). */
    public activateCardById(instanceId: string): 'ignored' | 'revealed' | 'cooldown' | 'zoomed' | 'unzoomed' {
        const item = this.getItemByInstanceId(instanceId);
        if (!item || item.phase !== 'fanned') return 'ignored';

        // If another card is currently zoomed, first exit zoom cleanly (`main.js:1910`)
        if (this.zoomedInstanceId && this.zoomedInstanceId !== instanceId) {
            this.exitZoom();
            return 'unzoomed';
        }

        const outcome = item.motion.handleActivate();
        if (outcome === 'zoomed') {
            this.zoomedInstanceId = item.instanceId;
        } else if (outcome === 'unzoomed') {
            if (this.zoomedInstanceId === item.instanceId) {
                this.zoomedInstanceId = null;
            }
        }
        return outcome;
    }

    public exitZoom(): boolean {
        if (!this.zoomedInstanceId) return false;
        const z = this.getItemByInstanceId(this.zoomedInstanceId);
        this.zoomedInstanceId = null;
        return z ? z.motion.exitZoom() : true;
    }

    public setKeyboardFocusSlot(slot: number | null): void {
        this.focusedSlot = slot;
        for (const item of this.items) {
            item.motion.setKeyboardFocus(slot !== null && item.slot === slot);
        }
    }

    /** Skips remaining opening/orbit animation straight to settled spread (debug helper). */
    public skipToSpread(viewport: CardViewportMetrics): void {
        if (this.stageState !== 'open') return;
        this.jumpRemainingToSpreadImmediate(viewport);
    }

    /** Resets spread, cancels all timers/queues, and returns stage for Play Again (`main.js:2004-2014`). */
    public resetForNewPack(nextDeck?: PackOpeningData, viewport?: CardViewportMetrics): void {
        this.openingGeneration++;
        if (nextDeck) {
            this.setDeck(nextDeck);
        }
        this.batchQueue.length = 0;
        this.zoomedInstanceId = null;
        this.focusedSlot = null;
        this.orbitStartedAtSec = null;
        this.spreadReady = false;
        this.allRevealedFired = false;
        this.orbitStartedFired = false;
        this.spreadReadyFired = false;
        this.snapshot = null;
        this.stageState = 'enter';

        for (let i = 0; i < 5; i++) {
            const item = this.items[i];
            item.phase = 'inside';
            item.visible = false;
            item.orbitInit = null;
            item.ejectedEventFired = false;
            item.landedEventFired = false;
            item.elevated = false;
            item.motion.setExternalDisplayMode('normal');
            item.motion.resetForCard(item.entry.cardDefinition, {
                variant: item.entry.foilVariant,
                reducedMotion: this.reducedMotion,
                slotIndex: item.slot,
                cardIdx: item.idx,
                settled: false,
            });
            if (viewport) {
                item.lastFrame = item.motion.buildUnmanagedFrame(0, viewport, false, 0, 0, -0.078 - i * 0.034);
            }
        }

        this.events.onPackReset?.(this.openingGeneration);
    }

    public step(
        dt: number,
        packFallYCss: number,
        packRxDeg: number,
        packRyDeg: number,
        viewport: CardViewportMetrics,
    ): void {
        const clampedDt = !this.paused && Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
        this.clockSec += clampedDt;

        if (this.stageState === 'enter' || this.stageState === 'idle') {
            return;
        }

        // 1. Flush matured Flip-All items (guarded by current openingGeneration)
        if (!this.paused && this.batchQueue.length > 0) {
            for (let i = this.batchQueue.length - 1; i >= 0; i--) {
                const task = this.batchQueue[i];
                if (task.generation !== this.openingGeneration) {
                    this.batchQueue.splice(i, 1);
                    continue;
                }
                if (this.clockSec >= task.dueSec) {
                    this.batchQueue.splice(i, 1);
                    this.revealCardById(task.instanceId);
                }
            }
        }

        const snap = this.snapshot;
        const sinceOpen = this.clockSec - this.openedAtSec;
        const isPortrait = viewport.viewportHeightCss > viewport.viewportWidthCss * 1.15;

        // 2. Staggered card ejection (`sinceOpen > idx * 0.022`, `main.js:2241-2247`)
        if (!this.paused && !this.reducedMotion && snap) {
            for (const item of this.items) {
                if (item.phase === 'inside' && sinceOpen > item.idx * 0.022) {
                    item.phase = 'ejected';
                    item.visible = true;
                    const p = item.motion.pose;
                    p.s.to = 1;
                    p.y.k = 0;
                    p.y.c = 1.2;
                    p.y.v = (-(1260 + this.rng() * 190) * snap.packHeightCss) / 420;
                    if (!item.ejectedEventFired) {
                        item.ejectedEventFired = true;
                        this.events.onCardEjected?.(this.ctxFor(item));
                    }
                }
            }
        }

        // 3. Real-time bag-mouth orbit trigger (`main.js:2217-2223`)
        if (
            !this.paused &&
            this.stageState === 'open' &&
            this.orbitStartedAtSec === null &&
            !this.reducedMotion &&
            snap &&
            this.items.every((c) => c.phase === 'ejected')
        ) {
            const mouthY = snap.packPoseYCss + packFallYCss + snap.packHeightCss * (snap.maxTearY / 100 - 0.5);
            const cardHeightApprox = snap.packWidthCss * 1.176;
            if (this.items.every((c) => c.motion.pose.y.x + cardHeightApprox * 0.36 < mouthY)) {
                this.beginCardOrbit(viewport);
            }
        }

        // 4. Advance Orbit mathematical formulas
        if (!this.paused) {
            for (const item of this.items) {
                if (item.phase === 'orbit' && item.orbitInit) {
                    const fan = computeFanSlotPose(
                        item.slot,
                        5,
                        viewport.viewportWidthCss,
                        viewport.viewportHeightCss,
                        viewport.referenceCardWidthCss,
                    );
                    item.fan = fan;
                    stepOrbitPose(
                        this.clockSec,
                        viewport.viewportWidthCss,
                        viewport.viewportHeightCss,
                        item.orbitInit,
                        fan,
                        this.tmpOrbit,
                    );
                    const p = item.motion.pose;
                    p.x.x = this.tmpOrbit.x;
                    p.y.x = this.tmpOrbit.y;
                    p.z.x = this.tmpOrbit.z;
                    p.rx.x = this.tmpOrbit.rx;
                    p.ry.x = this.tmpOrbit.ry;
                    p.rz.x = this.tmpOrbit.rz;

                    // Step only `s` and `flip` springs while position/rotation follow orbital math
                    stepSprings([p.s, item.motion.flip], clampedDt, 0.05, 240);

                    if (this.tmpOrbit.landed) {
                        item.phase = 'fanned';
                        item.visible = true;
                        item.motion.setSettled(fan, item.slot, true);
                        if (!item.landedEventFired) {
                            item.landedEventFired = true;
                            this.events.onCardLanded?.(this.ctxFor(item));
                        }
                    }
                } else if (item.phase === 'inside' || item.phase === 'ejected') {
                    const p = item.motion.pose;
                    stepSprings([p.x, p.y, p.z, p.rx, p.ry, p.rz, p.s, item.motion.flip], clampedDt, 0.05, 240);
                }
            }
        }

        // 5. Overall spread ready gate (`orbitStartedAt + ORBIT_DURATION + 0.22`, or `+0.1` reducedMotion)
        if (!this.paused && this.stageState === 'open' && this.orbitStartedAtSec !== null) {
            const gateSec = this.reducedMotion
                ? SPREAD_READY_REDUCED_DELAY_SEC
                : ORBIT_DURATION_SEC + SPREAD_READY_DELAY_AFTER_ORBIT_SEC;
            if (this.clockSec > this.orbitStartedAtSec + gateSec) {
                this.stageState = 'spread';
                this.spreadReady = true;
                if (!this.spreadReadyFired) {
                    this.spreadReadyFired = true;
                    this.events.onSpreadReady?.(this.openingGeneration);
                }
            }
        }

        // 6. Compute per-frame depthRank ascending by pose.z.x (`main.js:2229-2231`)
        this.depthSortScratch.length = 0;
        for (const item of this.items) this.depthSortScratch.push(item);
        this.depthSortScratch.sort((a, b) => a.motion.pose.z.x - b.motion.pose.z.x);
        for (let i = 0; i < this.depthSortScratch.length; i++) {
            this.depthSortScratch[i].depthRank = i + 1;
        }

        // 7. Update all CardMotionController frames cleanly (zero double stepping!)
        for (const item of this.items) {
            const isZoomed = this.zoomedInstanceId === item.instanceId;
            if (item.phase === 'fanned') {
                item.motion.setExternalDisplayMode(
                    this.zoomedInstanceId && !isZoomed ? 'retreat-for-zoom' : 'normal',
                );
                item.elevated =
                    isZoomed ||
                    (!this.zoomedInstanceId &&
                        (item.motion.hovered || (item.elevated && item.motion.pose.z.x > item.fan.z + 30)));
                item.zIndex = isZoomed
                    ? 20
                    : item.elevated
                        ? 10
                        : isPortrait
                            ? item.depthRank
                            : this.items.length - item.idx;

                // Small depth bias separates overlapping coplanar thickness (0.0286) while honoring exact visual order
                const biasWorld =
                    (item.depthRank - 3) * 0.004 +
                    (item.elevated ? 0.014 : 0) +
                    (isZoomed ? 0.05 : 0);
                item.lastFrame = item.motion.step(clampedDt, viewport, biasWorld);
            } else if (item.phase === 'orbit') {
                item.elevated = false;
                item.zIndex = item.depthRank;
                const orbitU =
                    item.orbitInit
                        ? Math.max(0, Math.min(1, (this.clockSec - item.orbitInit.orbitStartSec) / ORBIT_DURATION_SEC))
                        : 1;
                const ejectBias = -0.078 - item.idx * 0.034;
                const targetBias = (item.depthRank - 3) * 0.008;
                const blendOut = Math.min(1, orbitU / 0.45);
                const biasWorld = ejectBias * (1 - blendOut) + targetBias * blendOut;
                item.lastFrame = item.motion.buildUnmanagedFrame(clampedDt, viewport, true, 0, 0, biasWorld);
            } else {
                // inside / ejected: locked strictly behind torn front pouch with clean card thickness gap
                item.elevated = false;
                item.zIndex = this.items.length - item.idx;
                const biasWorld = -0.078 - item.idx * 0.034;
                item.lastFrame = item.motion.buildUnmanagedFrame(
                    clampedDt,
                    viewport,
                    false,
                    packRxDeg,
                    packRyDeg,
                    biasWorld,
                );
            }
        }
    }

    private beginCardOrbit(viewport: CardViewportMetrics): void {
        this.orbitStartedAtSec = this.clockSec;
        for (const item of this.items) {
            const fan = computeFanSlotPose(
                item.slot,
                5,
                viewport.viewportWidthCss,
                viewport.viewportHeightCss,
                viewport.referenceCardWidthCss,
            );
            item.fan = fan;
            item.phase = 'orbit';
            const p = item.motion.pose;
            item.orbitInit = createOrbitInitState(
                this.clockSec,
                item.idx,
                item.slot,
                5,
                p.x.x,
                p.y.x,
                p.y.v,
                p.rz.x,
            );
            p.s.to = fan.s;
            p.x.k = p.x.c = p.x.v = 0;
            p.y.k = p.y.c = p.y.v = 0;
            p.z.k = p.z.c = p.z.v = 0;
            p.rx.k = p.rx.c = p.rx.v = 0;
            p.ry.k = p.ry.c = p.ry.v = 0;
            p.rz.k = p.rz.c = p.rz.v = 0;
        }
        if (!this.orbitStartedFired) {
            this.orbitStartedFired = true;
            this.events.onOrbitStarted?.(this.openingGeneration);
        }
    }

    private jumpRemainingToSpreadImmediate(viewport?: CardViewportMetrics): void {
        if (!this.orbitStartedFired) {
            this.orbitStartedAtSec = this.clockSec;
            this.orbitStartedFired = true;
            this.events.onOrbitStarted?.(this.openingGeneration);
        }
        for (const item of this.items) {
            item.visible = true;
            if (!item.ejectedEventFired) {
                item.ejectedEventFired = true;
                this.events.onCardEjected?.(this.ctxFor(item));
            }
            if (viewport) {
                item.fan = computeFanSlotPose(
                    item.slot,
                    5,
                    viewport.viewportWidthCss,
                    viewport.viewportHeightCss,
                    viewport.referenceCardWidthCss,
                );
            }
            if (item.phase !== 'fanned') {
                item.phase = 'fanned';
                item.motion.setSettled(item.fan, item.slot, false);
                if (!item.landedEventFired) {
                    item.landedEventFired = true;
                    this.events.onCardLanded?.(this.ctxFor(item));
                }
            }
        }
        this.stageState = 'spread';
        this.spreadReady = true;
        if (!this.spreadReadyFired) {
            this.spreadReadyFired = true;
            this.events.onSpreadReady?.(this.openingGeneration);
        }
    }

    private bindItemCallbacks(item: CardSpreadItem): void {
        item.motion.setCallbacks({
            onCardRevealed: () => {
                this.events.onCardRevealed?.(this.ctxFor(item));
                if (!this.allRevealedFired && this.getUnrevealedCount() === 0) {
                    this.allRevealedFired = true;
                    this.events.onAllCardsRevealed?.(this.openingGeneration);
                }
            },
            onRevealAnimationSettled: () => {
                this.events.onRevealAnimationSettled?.(this.ctxFor(item));
            },
            onHoverChange: (hovered, revealed) => {
                this.events.onCardHoverChanged?.(this.ctxFor(item), hovered, revealed);
            },
        });
    }

    private ctxFor(item: CardSpreadItem): CardEventContext {
        return {
            openingGeneration: this.openingGeneration,
            instanceId: item.instanceId,
            idx: item.idx,
            slot: item.slot,
            cardDefinition: item.entry.cardDefinition,
            foilVariant: item.entry.foilVariant,
        };
    }
}
