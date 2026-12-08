/**
 * Pure TypeScript procedural SFX math, pentatonic tuning, tear intensity/parameter curves,
 * stereo pan mapping, smooth bell envelope, and noise/reverb buffer generators.
 *
 * Strictly ported from `F:\proj\prism-holo-pack\src\sound.js`.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import type { CardRarity } from '../card/CardData';

export const DEFAULT_MASTER_VOLUME = 0.78;
export const REVERB_WET_GAIN = 0.3;
export const RIP_REVERB_SEND = 0.12;
export const RIP_LOWPASS_FREQ_HZ = 6200;
export const RIP_BANDPASS_Q = 0.65;

export const COMPRESSOR_CONFIG = {
    threshold: -10,
    knee: 6,
    ratio: 8,
    attack: 0.002,
    release: 0.1,
} as const;

/** [harmonicMultiplier, amplitudeRatio, decayDurationRatio] */
export const BELL_HARMONICS: readonly (readonly [number, number, number])[] = [
    [1, 1, 1],
    [3.95, 0.17, 0.22],
    [9.1, 0.05, 0.08],
] as const;

export const CARD_TEASE_STEP_MAP: Record<CardRarity, number> = {
    common: 5,
    rare: 5,
    holo: 7,
    ultra: 9,
    secret: 11,
};

export const CARD_FLIP_BELL_STEPS: Record<Exclude<CardRarity, 'common'>, readonly number[]> = {
    rare: [5, 7],
    holo: [5, 7, 9],
    ultra: [5, 7, 9, 12],
    secret: [5, 7, 9, 11, 12, 14],
};

export interface RipAudioParams {
    intensity: number;
    gain: number;
    bandFreqHz: number;
    playbackRate: number;
}

export function clampAudio(v: number, min: number, max: number): number {
    if (!Number.isFinite(v)) return min;
    return Math.min(max, Math.max(min, v));
}

export function pentatonicFreq(step: number): number {
    const scale = [0, 2, 4, 7, 9];
    const octave = Math.floor(step / 5);
    const midi = 72 + octave * 12 + scale[((step % 5) + 5) % 5];
    return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Computes real-time continuous tear intensity from progress delta and raw frame delta time.
 * Uses raw `dt` rather than time-scaled `effectiveDt` so slow-motion tearing reflects physical drag speed.
 */
export function computeRipIntensity(deltaProgress: number, rawDtSec: number): number {
    if (!Number.isFinite(deltaProgress) || deltaProgress <= 0) return 0;
    const safeDt = Number.isFinite(rawDtSec) ? Math.max(rawDtSec, 0.004) : 0.004;
    return clampAudio(Math.pow(deltaProgress / (safeDt * 4), 0.6), 0, 1);
}

export function computeRipParams(intensity: number): RipAudioParams {
    const v = clampAudio(intensity, 0, 1);
    return {
        intensity: v,
        gain: Math.pow(v, 0.8) * 0.16,
        bandFreqHz: 1750 + 2100 * v,
        playbackRate: 0.72 + 0.82 * v,
    };
}

export function computeCardSlotPan(slotIndex: number): number {
    return clampAudio((slotIndex - 2) * 0.18, -1, 1);
}

export function computeSmoothBellCurve(gain: number, length = 40): Float32Array {
    const count = Math.max(2, Math.floor(length));
    const curve = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        curve[i] = gain * Math.pow(Math.sin((Math.PI * i) / (count - 1)), 2);
    }
    return curve;
}

export function fillWhiteNoiseBuffer(data: Float32Array, rng: () => number = Math.random): void {
    for (let i = 0; i < data.length; i++) {
        data[i] = rng() * 2 - 1;
    }
}

export function fillFoilCrackleBuffer(data: Float32Array, rng: () => number = Math.random): void {
    data.fill(0);
    if (data.length <= 380) return;
    for (let n = 0; n < 880; n++) {
        const offset = Math.floor(rng() * (data.length - 380));
        const amp = Math.pow(rng(), 2.9) * (rng() < 0.5 ? -1 : 1);
        const span = 28 + Math.floor(rng() * 240);
        const limit = Math.min(span, data.length - offset);
        for (let i = 0; i < limit; i++) {
            data[offset + i] += amp * (rng() * 2 - 1) * Math.exp((-i / span) * 4.8);
        }
    }
}

export function fillReverbImpulseBuffer(data: Float32Array, rng: () => number = Math.random): void {
    const len = data.length;
    if (len === 0) return;
    let lp = 0;
    for (let i = 0; i < len; i++) {
        const u = i / len;
        lp += (rng() * 2 - 1 - lp) * (0.48 - 0.4 * u);
        data[i] = lp * Math.pow(1 - u, 3);
    }
}
