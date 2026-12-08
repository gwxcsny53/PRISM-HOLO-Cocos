/**
 * Pure TypeScript core particle controller for PRISM-S2.4.2:
 * manages bounded pre-allocated pools of Shock Rings, 4-Point Star Sparks,
 * and 3D Tumbling Confetti across Pack Tear, Pack Burst, and Card Reveal.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\main.js:563-585, 871-999, 1667-1786, 2085-2120, 2378-2470`.
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

import type { CardFoilVariant, CardRarity } from '../card/CardData';
import { type TearContour97, type TearDirection, tearYAt } from '../pack/TearGeometry';
import {
    type Rgb01Tuple,
    type SparkEmitPreset,
    TEAR_TIP_SPARK_PRESET,
    getCardRevealPreset,
    getConfettiPalette,
    getConfettiPoolCount,
    getPackBurstRingSpecs,
    getPackBurstSparkPreset,
    getReservedLuckArmPreset,
    getReservedShakePackSparkPreset,
    parseHexColor01,
} from './ParticlePresets';
import {
    type PackStagePose,
    clamp,
    packLocalToStageCoords,
} from './ParticleProjection';

export type ParticleEmissionSource = 'tear-tip' | 'pack-burst' | 'card-reveal' | 'shake-peek' | 'luck-awaken' | 'debug';

export interface SparkParticle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    gravity: number;
    age: number;
    life: number;
    scale: number;
    /** Orientation angle in radians (matches Canvas2D `ctx.setTransform`). */
    rot: number;
    /** Angular speed in rad/s. */
    spin: number;
    color: string;
    rgb: Rgb01Tuple;
    active: boolean;
    emissionSource: ParticleEmissionSource;
    openingGeneration: number;
}

export interface ConfettiParticle {
    shapeIdx: 0 | 1 | 2;
    color: string;
    rgb: Rgb01Tuple;
    insidePouch: boolean;
    launched: boolean;
    lx: number;
    ly: number;
    lz: number;
    upSpeed: number;
    spreadAngle: number;
    burstSpeed: number;
    dragCoeff: number;
    flutterAmp: number;
    driftX: number;
    scale: number;
    age: number;
    phase: number;
    /** Orientation angle in degrees (matches original `b.rot`). */
    rot: number;
    /** Pouch-exit initial orientation in degrees (`b.rot0`). */
    rot0: number;
    /** Angular speed in deg/s. */
    spin: number;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    active: boolean;
    openingGeneration: number;
}

export interface ShockRing {
    x: number;
    y: number;
    r0: number;
    r1: number;
    age: number;
    life: number;
    color: string;
    rgb: Rgb01Tuple;
    width: number;
    active: boolean;
    emissionSource: ParticleEmissionSource;
    openingGeneration: number;
}

export interface ParticleOriginMarker {
    x: number;
    y: number;
    source: ParticleEmissionSource;
    ttl: number;
}

export interface ParticleStepViewport {
    viewportWidthCss: number;
    viewportHeightCss: number;
}

export interface ParticlePoolTelemetry {
    activeConfettiCount: number;
    insidePouchConfettiCount: number;
    visibleConfettiCount: number;
    activeSparkCount: number;
    activeRingCount: number;
    pendingRingCount: number;
    sparkCarry: number;
    totalEmittedSparks: number;
    totalLaunchedConfetti: number;
    totalEmittedRings: number;
    tearSparkCount: number;
    packBurstSparkCount: number;
    revealSparkCount: number;
    peekSparkCount: number;
    luckSparkCount: number;
    luckRingCount: number;
    poolCapacity: { confetti: number; sparks: number; rings: number };
    poolOverflowCount: number;
    droppedParticleCount: number;
    simulationCpuMs: number;
}

export const INITIAL_CONFETTI_CAP = 260;
export const MAX_CONFETTI_CAP = 520;
export const INITIAL_SPARK_CAP = 512;
export const MAX_SPARK_CAP = 1024;
export const INITIAL_RING_CAP = 32;
export const MAX_RING_CAP = 64;

const MAX_CONFETTI_LIFETIME_GUARD_SEC = 25;
const DEG_MAX_IDLE_STEPS = 0.05;

function createEmptySpark(): SparkParticle {
    return {
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        gravity: 680,
        age: 0,
        life: 0.4,
        scale: 1,
        rot: 0,
        spin: 0,
        color: '#ffffff',
        rgb: [1, 1, 1],
        active: false,
        emissionSource: 'tear-tip',
        openingGeneration: 0,
    };
}

function createEmptyConfetti(): ConfettiParticle {
    return {
        shapeIdx: 0,
        color: '#ffffff',
        rgb: [1, 1, 1],
        insidePouch: true,
        launched: false,
        lx: 50,
        ly: 12,
        lz: 5,
        upSpeed: 1000,
        spreadAngle: 0,
        burstSpeed: 800,
        dragCoeff: 0.01,
        flutterAmp: 1200,
        driftX: 0,
        scale: 1,
        age: 0,
        phase: 0,
        rot: 0,
        rot0: 0,
        spin: 0,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        active: false,
        openingGeneration: 0,
    };
}

function createEmptyRing(): ShockRing {
    return {
        x: 0,
        y: 0,
        r0: 20,
        r1: 120,
        age: 0,
        life: 0.45,
        color: '#ffffff',
        rgb: [1, 1, 1],
        width: 3,
        active: false,
        emissionSource: 'pack-burst',
        openingGeneration: 0,
    };
}

export interface ParticleCustomizationConfig {
    readonly confettiEnabled?: boolean;
    readonly confettiNormalPalette?: readonly string[];
    readonly confettiGodPalette?: readonly string[];
    readonly confettiCountScale?: number;
    readonly sparksEnabled?: boolean;
    readonly sparksPalette?: readonly string[] | null;
    readonly sparksCountScale?: number;
    readonly shockwaveEnabled?: boolean;
    readonly shockwaveColorOverride?: string | null;
    readonly shockwaveIntensity?: number;
}

/**
 * Stateful, allocation-free-in-hot-loop particle simulation controller.
 */
export class OpeningParticleController {
    public readonly confetti: ConfettiParticle[] = [];
    public readonly sparks: SparkParticle[] = [];
    public readonly rings: ShockRing[] = [];
    public readonly originMarkers: ParticleOriginMarker[] = [];

    private readonly rng: () => number;
    private readonly revealedKeys = new Set<string>();
    private readonly tmpStagePos: [number, number, number] = [0, 0, 0];

    private confettiEnabled = true;
    private confettiNormalPalette: readonly string[] | null = null;
    private confettiGodPalette: readonly string[] | null = null;
    private confettiCountScale = 1;
    private sparksEnabled = true;
    private sparksPalette: readonly string[] | null = null;
    private sparksCountScale = 1;
    private shockwaveEnabled = true;
    private shockwaveColorOverride: string | null = null;
    private shockwaveIntensity = 1;

    public currentGeneration = 0;
    private lastBurstGeneration = -1;
    private preparedGeneration = -1;
    private preparedConfettiCount = 0;
    private sparkCarry = 0;
    private reducedMotion = false;

    // Cumulative counters & telemetry
    public totalEmittedSparks = 0;
    public totalLaunchedConfetti = 0;
    public totalEmittedRings = 0;
    public tearSparkCount = 0;
    public packBurstSparkCount = 0;
    public revealSparkCount = 0;
    public peekSparkCount = 0;
    public luckSparkCount = 0;
    public luckRingCount = 0;
    public poolOverflowCount = 0;
    public droppedParticleCount = 0;
    public simulationCpuMs = 0;

    constructor(rng: () => number = Math.random) {
        this.rng = rng;
        for (let i = 0; i < INITIAL_CONFETTI_CAP; i++) {
            this.confetti.push(createEmptyConfetti());
        }
        for (let i = 0; i < INITIAL_SPARK_CAP; i++) {
            this.sparks.push(createEmptySpark());
        }
        for (let i = 0; i < INITIAL_RING_CAP; i++) {
            this.rings.push(createEmptyRing());
        }
        for (let i = 0; i < 16; i++) {
            this.originMarkers.push({ x: 0, y: 0, source: 'debug', ttl: 0 });
        }
    }

    private rand(min: number, max: number): number {
        return min + this.rng() * (max - min);
    }

    private pickOne(arr: readonly string[]): string {
        if (arr.length === 0) return '#ffffff';
        const idx = Math.floor(clamp(this.rng(), 0, 0.999999999) * arr.length);
        return arr[idx];
    }

    private recordOriginMarker(x: number, y: number, source: ParticleEmissionSource): void {
        let target = this.originMarkers[0];
        let minTtl = target.ttl;
        for (let i = 0; i < this.originMarkers.length; i++) {
            const m = this.originMarkers[i];
            if (m.ttl <= 0) {
                target = m;
                break;
            }
            if (m.ttl < minTtl) {
                minTtl = m.ttl;
                target = m;
            }
        }
        target.x = x;
        target.y = y;
        target.source = source;
        target.ttl = 0.75;
    }

    /**
     * Prepares a fresh pack generation (`FX-06`, `FX-15.1`):
     * - Binds `currentGeneration` and clears pending per-pack reveal deduplication
     * - Resets `sparkCarry = 0` cleanly per pack
     * - Replaces confetti pool for the new pack (`coarse ? 120 : isGodPack ? 260 : 210`)
     * - Leaves already-emitted short-lived sparks/rings to finish naturally unless `clearExistingShortLived`
     */
    public prepareForNewPack(
        openingGeneration: number,
        isGodPack: boolean,
        coarsePointer: boolean,
        reducedMotion: boolean,
        clearExistingShortLived = false,
    ): void {
        this.currentGeneration = openingGeneration;
        this.preparedGeneration = openingGeneration;
        this.lastBurstGeneration = -1;
        this.sparkCarry = 0;
        this.reducedMotion = reducedMotion;
        this.revealedKeys.clear();

        // Replace previous pack's confetti cleanly (`main.js:1668` `confettiBits = []`)
        for (let i = 0; i < this.confetti.length; i++) {
            this.confetti[i].active = false;
            this.confetti[i].launched = false;
            this.confetti[i].insidePouch = true;
        }

        if (clearExistingShortLived || reducedMotion) {
            for (let i = 0; i < this.sparks.length; i++) this.sparks[i].active = false;
            for (let i = 0; i < this.rings.length; i++) this.rings[i].active = false;
            for (let i = 0; i < this.originMarkers.length; i++) this.originMarkers[i].ttl = 0;
        }

        if (reducedMotion) {
            this.preparedConfettiCount = 0;
            return;
        }

        this.configureConfettiPool(openingGeneration, isGodPack, coarsePointer);
    }

    public setCustomization(cfg?: ParticleCustomizationConfig): void {
        this.confettiEnabled = cfg?.confettiEnabled ?? true;
        this.confettiNormalPalette =
            cfg?.confettiNormalPalette && cfg.confettiNormalPalette.length > 0 ? [...cfg.confettiNormalPalette] : null;
        this.confettiGodPalette =
            cfg?.confettiGodPalette && cfg.confettiGodPalette.length > 0 ? [...cfg.confettiGodPalette] : null;
        this.confettiCountScale =
            cfg?.confettiCountScale !== undefined && Number.isFinite(cfg.confettiCountScale)
                ? clamp(cfg.confettiCountScale, 0, 1)
                : 1;
        this.sparksEnabled = cfg?.sparksEnabled ?? true;
        this.sparksPalette =
            cfg?.sparksPalette && cfg.sparksPalette.length > 0 ? [...cfg.sparksPalette] : null;
        this.sparksCountScale =
            cfg?.sparksCountScale !== undefined && Number.isFinite(cfg.sparksCountScale)
                ? clamp(cfg.sparksCountScale, 0, 1)
                : 1;
        this.shockwaveEnabled = cfg?.shockwaveEnabled ?? true;
        this.shockwaveColorOverride = cfg?.shockwaveColorOverride ?? null;
        this.shockwaveIntensity =
            cfg?.shockwaveIntensity !== undefined && Number.isFinite(cfg.shockwaveIntensity)
                ? clamp(cfg.shockwaveIntensity, 0, 2)
                : 1;
    }

    /** Configures confetti slots cleanly without resetting `lastBurstGeneration` idempotency. */
    private configureConfettiPool(openingGeneration: number, isGodPack: boolean, coarsePointer: boolean): void {
        this.preparedGeneration = openingGeneration;
        if (!this.confettiEnabled || this.confettiCountScale <= 0) {
            this.preparedConfettiCount = 0;
            return;
        }
        const rawCount = getConfettiPoolCount(coarsePointer, isGodPack);
        const count = this.confettiCountScale >= 1 ? rawCount : Math.round(rawCount * this.confettiCountScale);
        if (count <= 0) {
            this.preparedConfettiCount = 0;
            return;
        }
        while (this.confetti.length < count && this.confetti.length < MAX_CONFETTI_CAP) {
            this.confetti.push(createEmptyConfetti());
        }
        this.preparedConfettiCount = Math.min(count, this.confetti.length);

        const colors = isGodPack
            ? this.confettiGodPalette ?? getConfettiPalette(true)
            : this.confettiNormalPalette ?? getConfettiPalette(false);
        for (let i = 0; i < this.preparedConfettiCount; i++) {
            const bit = this.confetti[i];
            const color = colors[i % colors.length];
            bit.shapeIdx = (i % 3) as 0 | 1 | 2;
            bit.color = color;
            bit.rgb = parseHexColor01(color);
            bit.insidePouch = true;
            bit.launched = false;
            bit.active = false;
            bit.openingGeneration = openingGeneration;
        }
    }

    /** Full technical reset for scene teardown or explicit Debug Reset (`FX-15.1`). */
    public resetAll(): void {
        this.sparkCarry = 0;
        this.lastBurstGeneration = -1;
        this.preparedGeneration = -1;
        this.preparedConfettiCount = 0;
        this.revealedKeys.clear();
        for (let i = 0; i < this.confetti.length; i++) {
            this.confetti[i].active = false;
            this.confetti[i].launched = false;
            this.confetti[i].insidePouch = true;
        }
        for (let i = 0; i < this.sparks.length; i++) this.sparks[i].active = false;
        for (let i = 0; i < this.rings.length; i++) this.rings[i].active = false;
        for (let i = 0; i < this.originMarkers.length; i++) this.originMarkers[i].ttl = 0;
    }

    /** Toggles Reduced Motion safely; hides & recycles active dynamic particles immediately when enabled (`FX-16`). */
    public setReducedMotion(enabled: boolean): void {
        if (this.reducedMotion === enabled) return;
        this.reducedMotion = enabled;
        if (enabled) {
            this.sparkCarry = 0;
            this.preparedConfettiCount = 0;
            for (let i = 0; i < this.confetti.length; i++) {
                this.confetti[i].active = false;
                this.confetti[i].launched = false;
            }
            for (let i = 0; i < this.sparks.length; i++) this.sparks[i].active = false;
            for (let i = 0; i < this.rings.length; i++) this.rings[i].active = false;
        }
    }

    /** Advances active particle generation when `CardSpreadController.startPackOpening` / `skipToSpread` increments it. */
    public bindGeneration(openingGeneration: number): void {
        if (openingGeneration > this.currentGeneration) {
            this.currentGeneration = openingGeneration;
            this.preparedGeneration = openingGeneration;
            this.revealedKeys.clear();
        }
    }

    public getSparkCarry(): number {
        return this.sparkCarry;
    }

    /** Generic spark emitter ported verbatim from `emitScreenSparks` (`main.js:924-943`). */
    public emitScreenSparks(
        sx: number,
        sy: number,
        preset: SparkEmitPreset,
        overrideCount?: number,
        source: ParticleEmissionSource = 'debug',
        generation = this.currentGeneration,
    ): number {
        if (generation !== this.currentGeneration) return 0;
        if (this.reducedMotion || !this.sparksEnabled || this.sparksCountScale <= 0) return 0;
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) return 0;
        const rawCount = Math.max(0, Math.floor(overrideCount ?? preset.count));
        const count = this.sparksCountScale >= 1 ? rawCount : Math.round(rawCount * this.sparksCountScale);
        if (count <= 0) return 0;

        this.recordOriginMarker(sx, sy, source);
        const palette = this.sparksPalette && this.sparksPalette.length > 0 ? this.sparksPalette : preset.colors;

        let emitted = 0;
        for (let n = 0; n < count; n++) {
            const slot = this.allocSparkSlot();
            if (!slot) {
                this.droppedParticleCount++;
                continue;
            }

            const ang = this.rand(0, Math.PI * 2);
            const spd = this.rand(preset.speedMin, preset.speedMax);
            const col = this.pickOne(palette);

            slot.x = sx;
            slot.y = sy;
            slot.vx = Math.cos(ang) * spd;
            slot.vy = Math.sin(ang) * spd - this.rand(20, 90);
            slot.gravity = preset.gravity;
            slot.age = 0;
            slot.life = Math.max(0.01, this.rand(preset.lifeMin, preset.lifeMax));
            slot.scale = this.rand(preset.scaleMin, preset.scaleMax);
            slot.rot = this.rand(0, Math.PI * 2);
            slot.spin = this.rand(-8, 8);
            slot.color = col;
            slot.rgb = parseHexColor01(col);
            slot.active = true;
            slot.emissionSource = source;
            slot.openingGeneration = generation;
            emitted++;
        }

        this.totalEmittedSparks += emitted;
        if (source === 'tear-tip') this.tearSparkCount += emitted;
        else if (source === 'pack-burst') this.packBurstSparkCount += emitted;
        else if (source === 'card-reveal') this.revealSparkCount += emitted;
        else if (source === 'shake-peek') this.peekSparkCount += emitted;
        else if (source === 'luck-awaken') this.luckSparkCount += emitted;
        return emitted;
    }

    private pushShockRing(
        sx: number,
        sy: number,
        r0: number,
        r1: number,
        age: number,
        life: number,
        color: string,
        width: number,
        source: ParticleEmissionSource,
        generation: number,
    ): boolean {
        if (generation !== this.currentGeneration) return false;
        if (this.reducedMotion || !this.shockwaveEnabled || this.shockwaveIntensity <= 0) return false;
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) return false;
        const ring = this.allocRingSlot();
        if (!ring) {
            this.droppedParticleCount++;
            return false;
        }
        const resolvedColor = this.shockwaveColorOverride ?? color;
        ring.x = sx;
        ring.y = sy;
        ring.r0 = r0;
        ring.r1 = r1;
        ring.age = age;
        ring.life = Math.max(0.01, life);
        ring.color = resolvedColor;
        ring.rgb = parseHexColor01(resolvedColor);
        ring.width = width * clamp(this.shockwaveIntensity, 0.25, 2);
        ring.active = true;
        ring.emissionSource = source;
        ring.openingGeneration = generation;
        this.totalEmittedRings++;
        if (source === 'luck-awaken') this.luckRingCount++;
        return true;
    }

    /** Tear-tip spark emitter (`FX-05`, `main.js:2099-2119`). Call with pre-transition `stageBeforeTear` and `firstTearDelta`. */
    public emitTearSparks(
        stageBeforeTear: 'enter' | 'idle' | 'open' | 'spread',
        progress: number,
        deltaProgress: number,
        sx: number,
        sy: number,
        reducedMotion: boolean,
        generation = this.currentGeneration,
    ): number {
        if (generation !== this.currentGeneration) return 0;
        this.reducedMotion = reducedMotion;
        if (reducedMotion || stageBeforeTear !== 'idle' || progress <= 0 || deltaProgress <= 0) {
            return 0;
        }
        this.sparkCarry += deltaProgress * 46;
        const emitCount = Math.min(6, Math.floor(this.sparkCarry));
        if (emitCount <= 0) return 0;

        this.sparkCarry -= emitCount;
        return this.emitScreenSparks(sx, sy, TEAR_TIP_SPARK_PRESET, emitCount, 'tear-tip', generation);
    }

    /** Full pack burst launcher (`FX-07` & `FX-12`, `main.js:896-922, 1767-1785`). Idempotent per `openingGeneration`. */
    public emitPackBurst(
        openingGeneration: number,
        isGodPack: boolean,
        coarsePointer: boolean,
        reducedMotion: boolean,
        contour: TearContour97,
        packWidthCss: number,
        viewportWidthCss: number,
        burstScreenX: number,
        burstScreenY: number,
    ): void {
        if (openingGeneration !== this.currentGeneration) return;
        this.reducedMotion = reducedMotion;
        if (this.lastBurstGeneration === openingGeneration) return;
        this.lastBurstGeneration = openingGeneration;

        if (reducedMotion) return;

        // Re-ensure confetti pool matches current deck/pointer settings without resetting idempotency
        if (this.confettiEnabled && this.confettiCountScale > 0 && (this.preparedGeneration !== openingGeneration || this.preparedConfettiCount === 0)) {
            this.configureConfettiPool(openingGeneration, isGodPack, coarsePointer);
        }

        // Launch confetti (`main.js:896-922`)
        if (this.confettiEnabled && this.confettiCountScale > 0) {
            const vwScale = clamp(viewportWidthCss / 1000, 0.5, 1);
            for (let i = 0; i < this.preparedConfettiCount; i++) {
                const bit = this.confetti[i];
                if (bit.launched && bit.openingGeneration === openingGeneration) continue;

                const lx = this.rand(6, 94);
                const termVel = 260 + 400 * Math.pow(this.rng(), 1.5);
                const dxSign = lx > 50 ? 1 : lx < 50 ? -1 : 0;

                bit.insidePouch = true;
                bit.launched = true;
                bit.active = true;
                bit.openingGeneration = openingGeneration;
                bit.lx = lx;
                bit.ly = tearYAt(contour, lx) + this.rand(1, 16);
                bit.lz = this.rand(4.5, 7.0);
                bit.upSpeed = this.rand(900, 2550);
                bit.spreadAngle = ((lx - 50) / 50 + this.rand(-0.5, 0.5)) * vwScale;
                bit.burstSpeed = this.rand(520, 2650);
                bit.rot = this.rand(0, 360);
                bit.rot0 = bit.rot;
                bit.spin = this.rand(-700, 700);
                bit.dragCoeff = 2600 / (termVel * termVel);
                bit.flutterAmp = this.rand(900, 2500);
                bit.driftX = dxSign * this.rand(-180, 880);
                bit.scale = this.rand(0.9, 1.85);
                bit.phase = this.rand(0, Math.PI * 2);
                bit.age = i < 48 ? 0 : -this.rand(0, 0.22);
                bit.x = 0;
                bit.y = 0;
                bit.z = 0;
                bit.vx = 0;
                bit.vy = 0;
                bit.vz = 0;
                this.totalLaunchedConfetti++;
            }
        }

        // Twin burst shock rings (`main.js:1770-1773`)
        this.recordOriginMarker(burstScreenX, burstScreenY, 'pack-burst');
        const rings = getPackBurstRingSpecs(packWidthCss, isGodPack);
        for (let i = 0; i < rings.length; i++) {
            const rs = rings[i];
            this.pushShockRing(
                burstScreenX,
                burstScreenY,
                rs.r0,
                rs.r1,
                rs.age,
                rs.life,
                rs.color,
                rs.width,
                'pack-burst',
                openingGeneration,
            );
        }

        // Burst sparks (`main.js:1774-1784`)
        const sparkPreset = getPackBurstSparkPreset(coarsePointer);
        this.emitScreenSparks(burstScreenX, burstScreenY, sparkPreset, sparkPreset.count, 'pack-burst', openingGeneration);
    }

    /** Card reveal particles (`FX-13`, `main.js:945-999`). Idempotent per `(generation, instanceId)`. */
    public emitCardReveal(
        openingGeneration: number,
        instanceId: string,
        rarity: CardRarity,
        foilVariant: CardFoilVariant,
        screenX: number,
        screenY: number,
        baseRadiusCss: number,
        coarsePointer: boolean,
        reducedMotion: boolean,
    ): boolean {
        if (openingGeneration !== this.currentGeneration) return false;
        this.reducedMotion = reducedMotion;
        if (reducedMotion) return false;

        const key = `${openingGeneration}:${instanceId}`;
        if (this.revealedKeys.has(key)) return false;

        const preset = getCardRevealPreset(rarity, foilVariant, baseRadiusCss, coarsePointer);
        this.revealedKeys.add(key);
        if (!preset) return false;

        this.recordOriginMarker(screenX, screenY, 'card-reveal');
        for (let i = 0; i < preset.rings.length; i++) {
            const rs = preset.rings[i];
            this.pushShockRing(
                screenX,
                screenY,
                rs.r0,
                rs.r1,
                rs.age,
                rs.life,
                rs.color,
                rs.width,
                'card-reveal',
                openingGeneration,
            );
        }
        this.emitScreenSparks(screenX, screenY, preset.sparks, preset.sparks.count, 'card-reveal', openingGeneration);
        return true;
    }

    /** Formal S2.4.3 Shake-Pack Peek slit sparks (`main.js:1048-1061`). */
    public emitShakePeekSparks(
        openingGeneration: number,
        topRarity: CardRarity,
        isGodPack: boolean,
        screenPoints: readonly { x: number; y: number }[],
        reducedMotion: boolean,
    ): number {
        if (openingGeneration !== this.currentGeneration) return 0;
        this.reducedMotion = reducedMotion;
        if (reducedMotion || screenPoints.length === 0) return 0;

        const preset = getReservedShakePackSparkPreset(topRarity, isGodPack);
        let emitted = 0;
        for (let i = 0; i < screenPoints.length; i++) {
            const pt = screenPoints[i];
            emitted += this.emitScreenSparks(pt.x, pt.y, preset, preset.count, 'shake-peek', openingGeneration);
        }
        return emitted;
    }

    /** Formal S2.4.3 Luck-Armed 360° awakening gold-green twin rings & sparks (`main.js:1594-1608`). */
    public emitLuckAwakenBurst(
        openingGeneration: number,
        screenX: number,
        screenY: number,
        packWidthCss: number,
        coarsePointer: boolean,
        reducedMotion: boolean,
    ): number {
        if (openingGeneration !== this.currentGeneration) return 0;
        this.reducedMotion = reducedMotion;
        if (reducedMotion || !Number.isFinite(screenX) || !Number.isFinite(screenY)) return 0;

        const preset = getReservedLuckArmPreset(packWidthCss, coarsePointer);
        this.recordOriginMarker(screenX, screenY, 'luck-awaken');
        for (let i = 0; i < preset.rings.length; i++) {
            const rs = preset.rings[i];
            this.pushShockRing(
                screenX,
                screenY,
                rs.r0,
                rs.r1,
                rs.age,
                rs.life,
                rs.color,
                rs.width,
                'luck-awaken',
                openingGeneration,
            );
        }
        return this.emitScreenSparks(screenX, screenY, preset.sparks, preset.sparks.count, 'luck-awaken', openingGeneration);
    }

    /** Debug-only burst preview (`FX-18`): never modifies card revealed state or pack burst idempotency. */
    public emitDebugTestBurst(
        screenX: number,
        screenY: number,
        packWidthCss: number,
        isGodPack: boolean,
        coarsePointer: boolean,
    ): void {
        if (this.reducedMotion) return;
        const rings = getPackBurstRingSpecs(packWidthCss, isGodPack);
        for (let i = 0; i < rings.length; i++) {
            const rs = rings[i];
            this.pushShockRing(screenX, screenY, rs.r0, rs.r1, rs.age, rs.life, rs.color, rs.width, 'debug', this.currentGeneration);
        }
        const preset = getPackBurstSparkPreset(coarsePointer);
        this.emitScreenSparks(screenX, screenY, preset, preset.count, 'debug', this.currentGeneration);
    }

    /** Debug-only rarity preview (`FX-18`): never marks card instances revealed. */
    public emitDebugRevealPreview(
        rarity: CardRarity,
        foilVariant: CardFoilVariant,
        screenX: number,
        screenY: number,
        baseRadiusCss: number,
        coarsePointer: boolean,
    ): boolean {
        if (this.reducedMotion) return false;
        const preset = getCardRevealPreset(rarity, foilVariant, baseRadiusCss, coarsePointer);
        if (!preset) return false;
        for (let i = 0; i < preset.rings.length; i++) {
            const rs = preset.rings[i];
            this.pushShockRing(screenX, screenY, rs.r0, rs.r1, rs.age, rs.life, rs.color, rs.width, 'debug', this.currentGeneration);
        }
        this.emitScreenSparks(screenX, screenY, preset.sparks, preset.sparks.count, 'debug', this.currentGeneration);
        return true;
    }

    /**
     * Advances all active Rings, Sparks, and Confetti by `dt` (clamped at `0.05s`, zero substeps)
     * in exact `main.js:2378-2469` order.
     */
    public step(
        dt: number,
        packPose: PackStagePose,
        contour: TearContour97,
        viewport: ParticleStepViewport,
    ): void {
        const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
        const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(DEG_MAX_IDLE_STEPS, dt) : 0;
        if (safeDt <= 0) {
            this.simulationCpuMs = 0;
            return;
        }

        for (let i = 0; i < this.originMarkers.length; i++) {
            if (this.originMarkers[i].ttl > 0) {
                this.originMarkers[i].ttl = Math.max(0, this.originMarkers[i].ttl - safeDt);
            }
        }

        // 1. Shock Rings (`main.js:2379-2399`)
        for (let i = 0; i < this.rings.length; i++) {
            const r = this.rings[i];
            if (!r.active) continue;
            r.age += safeDt;
            if (r.age < 0) continue;
            const u = r.age / r.life;
            if (!Number.isFinite(u) || u >= 1) {
                r.active = false;
            }
        }

        // 2. 4-Point Star Sparks (`main.js:2402-2423`)
        const dampX = 1 - Math.min(0.9, 2.4 * safeDt);
        for (let i = 0; i < this.sparks.length; i++) {
            const sp = this.sparks[i];
            if (!sp.active) continue;
            sp.age += safeDt;
            if (sp.age >= sp.life) {
                sp.active = false;
                continue;
            }
            sp.vy += sp.gravity * safeDt;
            sp.vx *= dampX;
            sp.x += sp.vx * safeDt;
            sp.y += sp.vy * safeDt;
            sp.rot += sp.spin * safeDt;
            if (!Number.isFinite(sp.x) || !Number.isFinite(sp.y)) {
                sp.active = false;
            }
        }

        // 3. 3D Tumbling Confetti (`main.js:2426-2469`)
        const safePackH = Math.max(24, packPose.packHeightCss);
        const recycleBottomY = viewport.viewportHeightCss * 0.5 + 40;

        for (let i = 0; i < this.confetti.length; i++) {
            const b = this.confetti[i];
            if (!b.active || !b.launched) continue;

            b.age += safeDt;
            if (b.age < 0) continue;

            if (b.insidePouch) {
                b.ly -= ((b.upSpeed * safeDt) / safePackH) * 100;
                b.rot += b.spin * safeDt;
                if (b.ly > tearYAt(contour, b.lx)) {
                    continue;
                }
                // Exit pouch using CURRENT frame's real pack pose + fall offset (`FX-08`)
                packLocalToStageCoords(b.lx, b.ly, b.lz, packPose, this.tmpStagePos);
                b.x = this.tmpStagePos[0];
                b.y = this.tmpStagePos[1];
                b.z = this.tmpStagePos[2];
                b.insidePouch = false;
                b.age = 0;
                b.rot0 = b.rot;
                b.vx = Math.sin(b.spreadAngle) * b.burstSpeed;
                b.vy = -Math.cos(b.spreadAngle) * b.burstSpeed;
                b.vz = this.rand(0, 160);
            }

            b.z += b.vz * safeDt;
            b.vy += 2600 * safeDt;
            b.vx += (Math.sin(b.phase) * b.flutterAmp + b.driftX) * safeDt;

            const speed = Math.hypot(b.vx, b.vy);
            const dragFactor = 1 / (1 + b.dragCoeff * Math.min(1, 0.06 + b.age / 0.45) * speed * safeDt);
            const tumbleRate = 0.35 + speed / 800;

            b.vx *= dragFactor;
            b.vy *= dragFactor;
            b.x += b.vx * safeDt;
            b.y += b.vy * safeDt;
            b.rot += b.spin * tumbleRate * safeDt;
            b.phase += 7 * tumbleRate * safeDt;

            if (
                b.y >= recycleBottomY ||
                b.age > MAX_CONFETTI_LIFETIME_GUARD_SEC ||
                !Number.isFinite(b.x) ||
                !Number.isFinite(b.y) ||
                !Number.isFinite(b.z)
            ) {
                b.active = false;
            }
        }

        const t1 = typeof performance !== 'undefined' ? performance.now() : 0;
        this.simulationCpuMs = Number((t1 - t0).toFixed(4));
    }

    public hasRenderableParticles(): boolean {
        for (let i = 0; i < this.rings.length; i++) {
            if (this.rings[i].active && this.rings[i].age >= 0) return true;
        }
        for (let i = 0; i < this.sparks.length; i++) {
            if (this.sparks[i].active) return true;
        }
        for (let i = 0; i < this.confetti.length; i++) {
            const b = this.confetti[i];
            if (b.active && b.launched && !b.insidePouch && b.age >= 0) return true;
        }
        return false;
    }

    public getTelemetry(out: ParticlePoolTelemetry = {
        activeConfettiCount: 0,
        insidePouchConfettiCount: 0,
        visibleConfettiCount: 0,
        activeSparkCount: 0,
        activeRingCount: 0,
        pendingRingCount: 0,
        sparkCarry: 0,
        totalEmittedSparks: 0,
        totalLaunchedConfetti: 0,
        totalEmittedRings: 0,
        tearSparkCount: 0,
        packBurstSparkCount: 0,
        revealSparkCount: 0,
        peekSparkCount: 0,
        luckSparkCount: 0,
        luckRingCount: 0,
        poolCapacity: { confetti: 0, sparks: 0, rings: 0 },
        poolOverflowCount: 0,
        droppedParticleCount: 0,
        simulationCpuMs: 0,
    }): ParticlePoolTelemetry {
        let activeConfetti = 0;
        let insidePouch = 0;
        let visibleConfetti = 0;
        for (let i = 0; i < this.confetti.length; i++) {
            const b = this.confetti[i];
            if (!b.active) continue;
            activeConfetti++;
            if (b.insidePouch) insidePouch++;
            else if (b.age >= 0) visibleConfetti++;
        }

        let activeSparks = 0;
        for (let i = 0; i < this.sparks.length; i++) {
            if (this.sparks[i].active) activeSparks++;
        }

        let activeRings = 0;
        let pendingRings = 0;
        for (let i = 0; i < this.rings.length; i++) {
            const r = this.rings[i];
            if (!r.active) continue;
            activeRings++;
            if (r.age < 0) pendingRings++;
        }

        out.activeConfettiCount = activeConfetti;
        out.insidePouchConfettiCount = insidePouch;
        out.visibleConfettiCount = visibleConfetti;
        out.activeSparkCount = activeSparks;
        out.activeRingCount = activeRings;
        out.pendingRingCount = pendingRings;
        out.sparkCarry = Number(this.sparkCarry.toFixed(4));
        out.totalEmittedSparks = this.totalEmittedSparks;
        out.totalLaunchedConfetti = this.totalLaunchedConfetti;
        out.totalEmittedRings = this.totalEmittedRings;
        out.tearSparkCount = this.tearSparkCount;
        out.packBurstSparkCount = this.packBurstSparkCount;
        out.revealSparkCount = this.revealSparkCount;
        out.peekSparkCount = this.peekSparkCount;
        out.luckSparkCount = this.luckSparkCount;
        out.luckRingCount = this.luckRingCount;
        out.poolCapacity.confetti = this.confetti.length;
        out.poolCapacity.sparks = this.sparks.length;
        out.poolCapacity.rings = this.rings.length;
        out.poolOverflowCount = this.poolOverflowCount;
        out.droppedParticleCount = this.droppedParticleCount;
        out.simulationCpuMs = this.simulationCpuMs;
        return out;
    }

    private allocSparkSlot(): SparkParticle | null {
        for (let i = 0; i < this.sparks.length; i++) {
            if (!this.sparks[i].active) return this.sparks[i];
        }
        if (this.sparks.length < MAX_SPARK_CAP) {
            this.poolOverflowCount++;
            const extra = createEmptySpark();
            this.sparks.push(extra);
            return extra;
        }
        this.poolOverflowCount++;
        return null;
    }

    private allocRingSlot(): ShockRing | null {
        for (let i = 0; i < this.rings.length; i++) {
            if (!this.rings[i].active) return this.rings[i];
        }
        if (this.rings.length < MAX_RING_CAP) {
            this.poolOverflowCount++;
            const extra = createEmptyRing();
            this.rings.push(extra);
            return extra;
        }
        this.poolOverflowCount++;
        return null;
    }
}
