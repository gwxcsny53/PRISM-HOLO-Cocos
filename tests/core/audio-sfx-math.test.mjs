import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
    resolve(specifier, context, nextResolve) {
        if ((specifier.startsWith('./') || specifier.startsWith('../')) && !specifier.endsWith('.ts') && context.parentURL?.includes('/assets/scripts/core/')) {
            return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
    },
});

const {
    BELL_HARMONICS,
    CARD_FLIP_BELL_STEPS,
    CARD_TEASE_STEP_MAP,
    COMPRESSOR_CONFIG,
    DEFAULT_MASTER_VOLUME,
    REVERB_WET_GAIN,
    RIP_BANDPASS_Q,
    RIP_LOWPASS_FREQ_HZ,
    RIP_REVERB_SEND,
    clampAudio,
    computeCardSlotPan,
    computeRipIntensity,
    computeRipParams,
    computeSmoothBellCurve,
    fillFoilCrackleBuffer,
    fillReverbImpulseBuffer,
    fillWhiteNoiseBuffer,
    pentatonicFreq,
} = await import('../../assets/scripts/core/audio/AudioSfxMath.ts');

function createMulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// 1. Constants & clampAudio
assert.equal(DEFAULT_MASTER_VOLUME, 0.78);
assert.equal(REVERB_WET_GAIN, 0.3);
assert.equal(RIP_REVERB_SEND, 0.12);
assert.equal(RIP_LOWPASS_FREQ_HZ, 6200);
assert.equal(RIP_BANDPASS_Q, 0.65);
assert.deepEqual(COMPRESSOR_CONFIG, { threshold: -10, knee: 6, ratio: 8, attack: 0.002, release: 0.1 });
assert.equal(BELL_HARMONICS.length, 3);
assert.equal(CARD_TEASE_STEP_MAP.secret, 11);
assert.deepEqual(CARD_FLIP_BELL_STEPS.secret, [5, 7, 9, 11, 12, 14]);
assert.equal(clampAudio(-0.5, 0, 1), 0);
assert.equal(clampAudio(1.5, 0, 1), 1);
assert.equal(clampAudio(Number.NaN, 0, 1), 0);

// 2. Pentatonic tuning (C5 major pentatonic: C5=0, D5=1, E5=2, G5=3, A5=4, C6=5)
assert.ok(Math.abs(pentatonicFreq(0) - 523.2511) < 0.01);
assert.ok(Math.abs(pentatonicFreq(1) - 587.3295) < 0.01);
assert.ok(Math.abs(pentatonicFreq(2) - 659.2551) < 0.01);
assert.ok(Math.abs(pentatonicFreq(3) - 783.9909) < 0.01);
assert.ok(Math.abs(pentatonicFreq(4) - 880.0) < 0.01);
assert.ok(Math.abs(pentatonicFreq(5) - 1046.5023) < 0.01);
assert.ok(Math.abs(pentatonicFreq(-1) - 440.0) < 0.01);
assert.ok(pentatonicFreq(14) > pentatonicFreq(12));

// 3. Rip intensity & parameter mapping
assert.equal(computeRipIntensity(0, 0.016), 0);
assert.equal(computeRipIntensity(-0.02, 0.016), 0);
assert.equal(computeRipIntensity(Number.NaN, 0.016), 0);

const vHalf = computeRipIntensity(0.032, 0.016); // 0.032 / (0.016 * 4) = 0.5 -> 0.5^0.6
assert.ok(Math.abs(vHalf - Math.pow(0.5, 0.6)) < 1e-6);

// dt < 0.004 is clamped to 0.004
const vTinyDt = computeRipIntensity(0.008, 0.0005); // 0.008 / (0.004 * 4) = 0.5 -> 0.5^0.6
assert.ok(Math.abs(vTinyDt - Math.pow(0.5, 0.6)) < 1e-6);

// Clamp to 1 at extreme speed
assert.equal(computeRipIntensity(0.25, 0.016), 1);

const rip0 = computeRipParams(0);
assert.deepEqual(rip0, { intensity: 0, gain: 0, bandFreqHz: 1750, playbackRate: 0.72 });

const rip05 = computeRipParams(0.5);
assert.ok(Math.abs(rip05.gain - Math.pow(0.5, 0.8) * 0.16) < 1e-6);
assert.ok(Math.abs(rip05.bandFreqHz - 2800) < 1e-6);
assert.ok(Math.abs(rip05.playbackRate - 1.13) < 1e-6);

const rip1 = computeRipParams(1);
assert.ok(Math.abs(rip1.gain - 0.16) < 1e-6);
assert.ok(Math.abs(rip1.bandFreqHz - 3850) < 1e-6);
assert.ok(Math.abs(rip1.playbackRate - 1.54) < 1e-6);

// 4. Stereo pan mapping across 5 slots
assert.ok(Math.abs(computeCardSlotPan(0) - -0.36) < 1e-6);
assert.ok(Math.abs(computeCardSlotPan(1) - -0.18) < 1e-6);
assert.ok(Math.abs(computeCardSlotPan(2) - 0) < 1e-6);
assert.ok(Math.abs(computeCardSlotPan(3) - 0.18) < 1e-6);
assert.ok(Math.abs(computeCardSlotPan(4) - 0.36) < 1e-6);

// 5. Smooth bell curve
const bell = computeSmoothBellCurve(0.04, 40);
assert.equal(bell.length, 40);
assert.ok(Math.abs(bell[0]) < 1e-7);
assert.ok(Math.abs(bell[39]) < 1e-7);
assert.ok(bell[19] > 0.039 && bell[19] <= 0.04);

// 6. Buffer generators with deterministic PRNG
const sr = 44100;
const white = new Float32Array(sr * 2);
fillWhiteNoiseBuffer(white, createMulberry32(1));
let whiteMin = Infinity;
let whiteMax = -Infinity;
for (let i = 0; i < white.length; i++) {
    assert.ok(Number.isFinite(white[i]));
    if (white[i] < whiteMin) whiteMin = white[i];
    if (white[i] > whiteMax) whiteMax = white[i];
}
assert.ok(whiteMin >= -1 && whiteMax <= 1 && whiteMax - whiteMin > 1.8);

const crackle = new Float32Array(sr * 2);
fillFoilCrackleBuffer(crackle, createMulberry32(2));
let nonZeroCrackle = 0;
let peakCrackle = 0;
for (let i = 0; i < crackle.length; i++) {
    assert.ok(Number.isFinite(crackle[i]));
    const a = Math.abs(crackle[i]);
    if (a > 1e-6) nonZeroCrackle++;
    if (a > peakCrackle) peakCrackle = a;
}
assert.ok(nonZeroCrackle > 5000 && peakCrackle > 0.1);

const reverb = new Float32Array(Math.floor(0.85 * sr));
fillReverbImpulseBuffer(reverb, createMulberry32(3));
let headEnergy = 0;
let tailEnergy = 0;
for (let i = 0; i < reverb.length; i++) {
    assert.ok(Number.isFinite(reverb[i]));
    if (i < 4000) headEnergy += reverb[i] * reverb[i];
    if (i > reverb.length - 4000) tailEnergy += reverb[i] * reverb[i];
}
assert.ok(headEnergy > 0.1 && tailEnergy < headEnergy * 0.01);

console.log('PASS: audio-sfx-math.test.mjs');
