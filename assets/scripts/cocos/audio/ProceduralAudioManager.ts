import { sys } from 'cc';
import type { CardRarity } from '../../core/card/CardData';
import {
    type AudioContextLifecycleState,
    type AudioTelemetry,
    type ProceduralAudioInterface,
    type SfxEventName,
    createEmptySfxCallCounts,
} from '../../core/audio/AudioEventTypes';
import {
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
    computeRipParams,
    computeSmoothBellCurve,
    fillFoilCrackleBuffer,
    fillReverbImpulseBuffer,
    fillWhiteNoiseBuffer,
    pentatonicFreq,
} from '../../core/audio/AudioSfxMath';

const MUTE_STORAGE_KEY = 'smkt-pack-muted';
const MAX_ACTIVE_VOICES = 48;

export interface AudioMuteStorageAdapter {
    getMuted(): boolean;
    setMuted(muted: boolean): void;
}

export interface ProceduralAudioOptions {
    enabled?: boolean;
    initialMuted?: boolean;
    masterVolume?: number;
    storage?: AudioMuteStorageAdapter | null;
}

/** Explicit opt-in storage adapter for Demo mode; production component defaults to in-memory only. */
export function createCocosMuteStorageAdapter(key = MUTE_STORAGE_KEY): AudioMuteStorageAdapter {
    return {
        getMuted(): boolean {
            try {
                return sys?.localStorage?.getItem?.(key) === '1';
            } catch {
                return false;
            }
        },
        setMuted(muted: boolean): void {
            try {
                sys?.localStorage?.setItem?.(key, muted ? '1' : '0');
            } catch {
                // ignore storage errors
            }
        },
    };
}

interface FilteredNoiseOptions {
    at?: number;
    buffer?: AudioBuffer | null;
    filterType?: BiquadFilterType;
    freqStart?: number;
    freqEnd?: number;
    q?: number;
    gain?: number;
    attack?: number;
    dur?: number;
    send?: number;
    panStart?: number;
    panEnd?: number;
    smoothBell?: boolean;
}

interface ToneContourOptions {
    at?: number;
    gain?: number;
    attack?: number;
    vibrato?: number;
    send?: number;
    pan?: number;
    wave?: OscillatorType;
}

interface BellOptions {
    at?: number;
    gain?: number;
    dur?: number;
    send?: number;
    pan?: number;
}

/**
 * Unified Web Audio API procedural SFX synthesizer for `PRISM-HOLO-Cocos`.
 * Ports `F:\proj\prism-holo-pack\src\sound.js` with strict single-context management,
 * persistent continuous foil-rip voice, voice concurrency budgeting, automatic node cleanup,
 * `sys.localStorage` mute persistence, and safe fallback when Web Audio is unavailable.
 */
export class ProceduralAudioManager implements ProceduralAudioInterface {
    private ctx: AudioContext | null = null;
    private master: GainNode | null = null;
    private compressor: DynamicsCompressorNode | null = null;
    private reverb: ConvolverNode | null = null;
    private wet: GainNode | null = null;
    private whiteNoise: AudioBuffer | null = null;
    private foilCrackle: AudioBuffer | null = null;

    private ripSource: AudioBufferSourceNode | null = null;
    private ripBand: BiquadFilterNode | null = null;
    private ripLowpass: BiquadFilterNode | null = null;
    private ripGain: GainNode | null = null;
    private ripSendGain: GainNode | null = null;

    private supported = true;
    private enabled = true;
    private destroyed = false;
    private muted = false;
    private masterVolume = DEFAULT_MASTER_VOLUME;
    private currentRip = 0;
    private readonly storage: AudioMuteStorageAdapter | null;

    private contextCreateCount = 0;
    private activeVoiceCount = 0;
    private peakVoiceCount = 0;
    private droppedVoiceCount = 0;
    private totalCalls = 0;
    private readonly callCounts: Record<SfxEventName, number> = createEmptySfxCallCounts();
    private readonly activeCleanups = new Set<() => void>();
    private readonly activeStopHandles = new Set<() => void>();

    constructor(options: ProceduralAudioOptions = {}) {
        this.supported = this.detectWebAudioConstructor() !== null;
        this.enabled = options.enabled ?? true;
        this.storage = options.storage ?? null;
        this.masterVolume = clampAudio(options.masterVolume ?? DEFAULT_MASTER_VOLUME, 0, 1);
        this.muted =
            options.initialMuted !== undefined
                ? Boolean(options.initialMuted)
                : (this.storage?.getMuted() ?? false);
    }

    public setEnabled(enabled: boolean): void {
        this.enabled = Boolean(enabled);
        if (!this.enabled) {
            this.stopActiveVoices();
        }
    }

    public isEnabled(): boolean {
        return this.enabled;
    }

    public unlock(): void {
        if (this.destroyed || !this.enabled || !this.supported) return;

        if (this.ctx) {
            if (this.ctx.state === 'suspended') {
                this.ctx
                    .resume()
                    .then(() => {
                        this.syncRipAfterResume();
                    })
                    .catch(() => {});
            }
            return;
        }

        const AudioCtx = this.detectWebAudioConstructor();
        if (!AudioCtx) {
            this.supported = false;
            return;
        }

        try {
            const ctx = new AudioCtx({ latencyHint: 'interactive' });
            this.ctx = ctx;
            this.contextCreateCount++;

            if (ctx.state === 'suspended') {
                ctx
                    .resume()
                    .then(() => {
                        this.syncRipAfterResume();
                    })
                    .catch(() => {});
            }

            const sr = ctx.sampleRate;
            const master = ctx.createGain();
            const compressor = ctx.createDynamicsCompressor();
            compressor.threshold.value = COMPRESSOR_CONFIG.threshold;
            compressor.knee.value = COMPRESSOR_CONFIG.knee;
            compressor.ratio.value = COMPRESSOR_CONFIG.ratio;
            compressor.attack.value = COMPRESSOR_CONFIG.attack;
            compressor.release.value = COMPRESSOR_CONFIG.release;

            const reverb = ctx.createConvolver();
            const wet = ctx.createGain();
            wet.gain.value = REVERB_WET_GAIN;
            master.gain.value = this.muted ? 0 : this.masterVolume;

            master.connect(compressor);
            compressor.connect(ctx.destination);
            reverb.connect(wet);
            wet.connect(master);

            const buildBuffer = (channels: number, seconds: number, filler: (data: Float32Array) => void): AudioBuffer => {
                const buf = ctx.createBuffer(channels, Math.max(1, Math.floor(seconds * sr)), sr);
                for (let ch = 0; ch < channels; ch++) {
                    filler(buf.getChannelData(ch));
                }
                return buf;
            };

            const whiteNoise = buildBuffer(1, 2.0, (d) => fillWhiteNoiseBuffer(d));
            const foilCrackle = buildBuffer(1, 2.0, (d) => fillFoilCrackleBuffer(d));
            reverb.buffer = buildBuffer(2, 0.85, (d) => fillReverbImpulseBuffer(d));

            const ripSource = ctx.createBufferSource();
            const ripBand = ctx.createBiquadFilter();
            const ripLowpass = ctx.createBiquadFilter();
            const ripGain = ctx.createGain();

            ripSource.buffer = foilCrackle;
            ripSource.loop = true;
            ripBand.type = 'bandpass';
            ripBand.Q.value = RIP_BANDPASS_Q;
            ripBand.frequency.value = 1750;
            ripLowpass.type = 'lowpass';
            ripLowpass.frequency.value = RIP_LOWPASS_FREQ_HZ;
            ripGain.gain.value = 0;

            ripSource.connect(ripBand);
            ripBand.connect(ripLowpass);
            ripLowpass.connect(ripGain);
            ripGain.connect(master);

            const ripSendGain = ctx.createGain();
            ripSendGain.gain.value = RIP_REVERB_SEND;
            ripGain.connect(ripSendGain);
            ripSendGain.connect(reverb);

            ripSource.start();

            this.master = master;
            this.compressor = compressor;
            this.reverb = reverb;
            this.wet = wet;
            this.whiteNoise = whiteNoise;
            this.foilCrackle = foilCrackle;
            this.ripSource = ripSource;
            this.ripBand = ripBand;
            this.ripLowpass = ripLowpass;
            this.ripGain = ripGain;
            this.ripSendGain = ripSendGain;
        } catch {
            this.teardownGraphOnly();
            this.supported = false;
        }
    }

    public setMuted(muted: boolean): void {
        this.muted = Boolean(muted);
        this.storage?.setMuted(this.muted);
        if (this.ctx && this.master && this.ctx.state !== 'closed') {
            this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, this.now(), 0.015);
        }
    }

    public toggleMute(): boolean {
        this.unlock();
        this.setMuted(!this.muted);
        if (!this.muted) {
            this.click();
        }
        return this.muted;
    }

    public isMuted(): boolean {
        return this.muted;
    }

    public setMasterVolume(volume: number): void {
        this.masterVolume = clampAudio(volume, 0, 1);
        if (!this.muted && this.ctx && this.master && this.ctx.state !== 'closed') {
            this.master.gain.setTargetAtTime(this.masterVolume, this.now(), 0.015);
        }
    }

    public getMasterVolume(): number {
        return this.masterVolume;
    }

    public packArrive(): void {
        this.recordCall('packArrive');
        if (!this.canPlay()) return;
        const t = this.now();
        this.playFilteredNoise({
            at: t,
            freqStart: 900,
            freqEnd: 2550,
            gain: 0.06,
            attack: 0.28,
            dur: 0.72,
            send: 0.4,
            panStart: 0.7,
            panEnd: 0,
        });
        this.playFilteredNoise({
            at: t + 0.7,
            buffer: this.foilCrackle,
            freqStart: 3000,
            freqEnd: 2150,
            q: 0.7,
            gain: 0.15,
            attack: 0.003,
            dur: 0.09,
        });
        this.playToneContour(pentatonicFreq(3), [[0, 0.9], [0.05, 1.03]], { at: t + 0.76, gain: 0.048 });
        this.playToneContour(pentatonicFreq(5), [[0, 0.9], [0.06, 1.03]], { at: t + 0.85, gain: 0.048 });
    }

    public grab(): void {
        this.recordCall('grab');
        if (!this.canPlay()) return;
        this.playFilteredNoise({
            buffer: this.foilCrackle,
            freqStart: 3100,
            freqEnd: 2100,
            q: 0.7,
            gain: 0.28,
            attack: 0.003,
            dur: 0.09,
        });
    }

    public ouch(): void {
        this.recordCall('ouch');
        if (!this.canPlay()) return;
        this.playToneContour(1220, [[0, 0.84], [0.05, 1.26], [0.13, 1.02]], { gain: 0.05, vibrato: 0.04 });
    }

    public setRip(intensity: number): void {
        const v = clampAudio(intensity, 0, 1);
        if (v === 0 && this.currentRip === 0) return;
        if (v > 0 && Math.abs(v - this.currentRip) < 0.01) return;

        this.recordCall('setRip');
        const rising = v > this.currentRip;
        this.currentRip = v;

        if (!this.canPlay() || !this.ripGain || !this.ripBand || !this.ripSource) {
            return;
        }

        const t = this.now();
        const params = computeRipParams(v);
        this.ripGain.gain.setTargetAtTime(params.gain, t, rising ? 0.008 : 0.048);
        this.ripBand.frequency.setTargetAtTime(params.bandFreqHz, t, 0.02);
        this.ripSource.playbackRate.setTargetAtTime(params.playbackRate, t, 0.02);
    }

    public relief(): void {
        this.recordCall('relief');
        if (!this.canPlay()) return;
        const t = this.now();
        this.playToneContour(880, [[0, 1.1], [0.24, 0.62]], { at: t, gain: 0.05, send: 0.42 });
        this.playFilteredNoise({ at: t, freqStart: 1500, freqEnd: 680, q: 0.6, gain: 0.03, attack: 0.02, dur: 0.25 });
    }

    public boing(): void {
        this.recordCall('boing');
        if (!this.canPlay()) return;
        this.playToneContour(330, [[0, 0.82], [0.05, 1.58], [0.12, 0.86], [0.21, 1.24], [0.3, 1]], {
            gain: 0.11,
            send: 0.2,
        });
    }

    public burst(isGodPack = false): void {
        this.recordCall('burst');
        if (!this.canPlay()) return;
        const t = this.now();
        this.playFilteredNoise({ at: t, freqStart: 4800, freqEnd: 1750, q: 0.9, gain: 0.15, attack: 0.002, dur: 0.1 });
        this.playToneContour(310, [[0, 0.8], [0.05, 3.3]], { at: t, gain: 0.28, send: 0.15 });
        this.playFilteredNoise({
            at: t + 0.01,
            freqStart: 520,
            freqEnd: 3300,
            q: 0.8,
            gain: 0.09,
            attack: 0.2,
            dur: 0.68,
            send: 0.6,
        });
        const bellCount = isGodPack ? 9 : 4;
        for (let i = 0; i < bellCount; i++) {
            const step = (isGodPack ? 9 : 7) + Math.floor(Math.random() * 6);
            this.playBell(pentatonicFreq(step), {
                at: t + 0.08 + i * 0.055,
                gain: 0.032,
                dur: 0.42,
                send: 0.85,
                pan: Math.random() * 1.4 - 0.7,
            });
        }
    }

    public shake(maxRank = 2): void {
        this.recordCall('shake');
        if (!this.canPlay()) return;
        const t = this.now();
        this.playFilteredNoise({
            at: t,
            buffer: this.foilCrackle,
            freqStart: 2400,
            freqEnd: 3600,
            q: 0.8,
            gain: 0.22,
            attack: 0.005,
            dur: 0.11,
            panStart: -0.35,
            panEnd: 0.35,
        });
        this.playFilteredNoise({
            at: t + 0.08,
            buffer: this.foilCrackle,
            freqStart: 3200,
            freqEnd: 2000,
            q: 0.8,
            gain: 0.18,
            attack: 0.005,
            dur: 0.1,
            panStart: 0.35,
            panEnd: -0.2,
        });
        if (maxRank >= 4) {
            this.playBell(pentatonicFreq(maxRank === 5 ? 12 : 9), {
                at: t + 0.06,
                gain: 0.045,
                dur: 0.45,
                send: 0.8,
            });
        }
    }

    public swirl(duration: number): void {
        this.recordCall('swirl');
        if (!this.canPlay()) return;
        const safeDur = Math.max(0.05, Number.isFinite(duration) ? duration : 1.22);
        this.playFilteredNoise({
            freqStart: 720,
            freqEnd: 1850,
            q: 0.9,
            gain: 0.11,
            attack: safeDur * 0.38,
            dur: safeDur,
            send: 0.4,
            panStart: -0.65,
            panEnd: 0.55,
        });
    }

    public cardLand(slot: number): void {
        this.recordCall('cardLand');
        if (!this.canPlay()) return;
        const pan = computeCardSlotPan(slot);
        this.playFilteredNoise({
            freqStart: 2500,
            freqEnd: 1250,
            q: 0.6,
            gain: 0.065,
            attack: 0.002,
            dur: 0.05,
            panStart: pan,
            panEnd: pan,
        });
    }

    public cardTease(rarity: CardRarity, slot: number): void {
        this.recordCall('cardTease');
        if (!this.canPlay()) return;
        const pan = computeCardSlotPan(slot);
        const step = CARD_TEASE_STEP_MAP[rarity] ?? 5;
        this.playBell(pentatonicFreq(step), { gain: 0.022, dur: 0.28, send: 0.75, pan });
    }

    public cardFlip(rarity: CardRarity, slot: number): void {
        this.recordCall('cardFlip');
        if (!this.canPlay()) return;
        const t = this.now();
        const pan = computeCardSlotPan(slot);

        this.playFilteredNoise({
            at: t,
            freqStart: 900,
            freqEnd: 2900,
            q: 0.75,
            gain: 0.11,
            attack: 0.008,
            dur: 0.14,
            panStart: pan,
            panEnd: pan,
        });

        if (rarity === 'common') {
            this.playToneContour(520, [[0, 0.92], [0.05, 1.08]], { at: t + 0.03, gain: 0.032, pan, wave: 'sine' });
        } else if (rarity === 'rare') {
            this.playBell(pentatonicFreq(CARD_FLIP_BELL_STEPS.rare[0]), {
                at: t + 0.04,
                gain: 0.05,
                dur: 0.4,
                send: 0.6,
                pan,
            });
            this.playBell(pentatonicFreq(CARD_FLIP_BELL_STEPS.rare[1]), {
                at: t + 0.1,
                gain: 0.045,
                dur: 0.45,
                send: 0.65,
                pan,
            });
        } else if (rarity === 'holo') {
            CARD_FLIP_BELL_STEPS.holo.forEach((st, idx) => {
                this.playBell(pentatonicFreq(st), {
                    at: t + 0.03 + idx * 0.055,
                    gain: 0.055,
                    dur: 0.52,
                    send: 0.75,
                    pan,
                });
            });
        } else if (rarity === 'ultra') {
            this.playToneContour(196, [[0, 1], [0.22, 2]], { at: t, gain: 0.09, send: 0.5, pan, wave: 'triangle' });
            CARD_FLIP_BELL_STEPS.ultra.forEach((st, idx) => {
                this.playBell(pentatonicFreq(st), {
                    at: t + 0.02 + idx * 0.055,
                    gain: 0.07,
                    dur: 0.7,
                    send: 0.85,
                    pan,
                });
            });
        } else if (rarity === 'secret') {
            this.playToneContour(164.8, [[0, 1], [0.32, 2.5]], { at: t, gain: 0.11, send: 0.6, pan });
            this.playFilteredNoise({
                at: t + 0.02,
                freqStart: 600,
                freqEnd: 4200,
                q: 0.9,
                gain: 0.09,
                attack: 0.08,
                dur: 0.55,
                send: 0.8,
            });
            CARD_FLIP_BELL_STEPS.secret.forEach((st, idx) => {
                this.playBell(pentatonicFreq(st), {
                    at: t + 0.02 + idx * 0.05,
                    gain: 0.075,
                    dur: 0.85,
                    send: 0.92,
                    pan: clampAudio(pan + (idx - 2.5) * 0.12, -1, 1),
                });
            });
        }
    }

    public cardHover(slot: number): void {
        this.recordCall('cardHover');
        if (!this.canPlay()) return;
        const pan = computeCardSlotPan(slot);
        this.playFilteredNoise({
            filterType: 'lowpass',
            freqStart: 760,
            freqEnd: 480,
            q: 0.32,
            gain: 0.04,
            smoothBell: true,
            dur: 0.2,
            panStart: pan,
            panEnd: pan,
        });
    }

    public click(): void {
        this.recordCall('click');
        if (!this.canPlay()) return;
        this.playToneContour(880, [[0, 0.9], [0.045, 1.14]], { gain: 0.04, send: 0 });
    }

    public getTelemetry(): AudioTelemetry {
        const contextState: AudioContextLifecycleState = !this.supported
            ? 'unsupported'
            : !this.ctx
              ? 'uninitialized'
              : (this.ctx.state as AudioContextLifecycleState);

        return {
            supported: this.supported,
            unlocked: Boolean(this.ctx && this.ctx.state === 'running'),
            contextState,
            contextCreateCount: this.contextCreateCount,
            muted: this.muted,
            masterVolume: Number(this.masterVolume.toFixed(3)),
            ripIntensity: Number(this.currentRip.toFixed(4)),
            activeVoiceCount: this.activeVoiceCount,
            peakVoiceCount: this.peakVoiceCount,
            droppedVoiceCount: this.droppedVoiceCount,
            totalCalls: this.totalCalls,
            callCounts: { ...this.callCounts },
        };
    }

    public stopActiveVoices(): void {
        this.currentRip = 0;
        if (this.ctx && this.ripGain && this.ctx.state !== 'closed') {
            const t = this.now();
            try {
                this.ripGain.gain.cancelScheduledValues(t);
                this.ripGain.gain.setValueAtTime(0, t);
            } catch {
                // ignore closed/invalid param errors
            }
        }
        for (const stopFn of Array.from(this.activeStopHandles)) {
            stopFn();
        }
        this.activeStopHandles.clear();
        for (const cleanup of Array.from(this.activeCleanups)) {
            cleanup();
        }
        this.activeCleanups.clear();
    }

    public destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.stopActiveVoices();
        this.teardownGraphOnly();
    }

    /* ---------- Internal Graph & Synthesis Helpers ---------- */

    private canPlay(): boolean {
        return (
            !this.destroyed &&
            this.enabled &&
            this.supported &&
            this.ctx !== null &&
            this.master !== null &&
            this.ctx.state === 'running'
        );
    }

    private syncRipAfterResume(): void {
        if (!this.canPlay() || !this.ripGain || !this.ripBand || !this.ripSource) return;
        const t = this.now();
        if (this.master) {
            this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, t, 0.015);
        }
        if (this.currentRip <= 0) {
            this.ripGain.gain.setTargetAtTime(0, t, 0.02);
            return;
        }
        const params = computeRipParams(this.currentRip);
        this.ripGain.gain.setTargetAtTime(params.gain, t, 0.015);
        this.ripBand.frequency.setTargetAtTime(params.bandFreqHz, t, 0.02);
        this.ripSource.playbackRate.setTargetAtTime(params.playbackRate, t, 0.02);
    }

    private now(): number {
        return this.ctx ? this.ctx.currentTime : 0;
    }

    private recordCall(name: SfxEventName): void {
        this.totalCalls++;
        this.callCounts[name]++;
    }

    private route(node: AudioNode, sendLevel: number, disconnectList: AudioNode[]): void {
        if (!this.ctx || !this.master) return;
        node.connect(this.master);
        if (sendLevel > 0 && this.reverb) {
            const send = this.ctx.createGain();
            send.gain.value = sendLevel;
            node.connect(send);
            send.connect(this.reverb);
            disconnectList.push(send);
        }
    }

    private applyEnvelope(param: AudioParam, start: number, peak: number, attack: number, duration: number): void {
        param.setValueAtTime(0.0001, start);
        param.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + attack);
        param.exponentialRampToValueAtTime(0.0001, start + duration);
    }

    private acquireVoiceCleanup(
        nodesToDisconnect: AudioNode[],
        stopNodes: AudioScheduledSourceNode[] = [],
    ): (() => void) | null {
        if (this.activeVoiceCount >= MAX_ACTIVE_VOICES) {
            this.droppedVoiceCount++;
            return null;
        }
        this.activeVoiceCount++;
        if (this.activeVoiceCount > this.peakVoiceCount) {
            this.peakVoiceCount = this.activeVoiceCount;
        }

        let cleaned = false;
        let cleanupRef: () => void = () => {};
        const stopHandle = () => {
            for (let i = 0; i < stopNodes.length; i++) {
                try {
                    stopNodes[i].stop();
                } catch {
                    // ignore already-stopped nodes
                }
            }
            cleanupRef();
        };
        const cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            this.activeCleanups.delete(cleanup);
            this.activeStopHandles.delete(stopHandle);
            for (let i = 0; i < nodesToDisconnect.length; i++) {
                try {
                    nodesToDisconnect[i].disconnect();
                } catch {
                    // ignore already-disconnected nodes
                }
            }
            this.activeVoiceCount = Math.max(0, this.activeVoiceCount - 1);
        };
        cleanupRef = cleanup;
        this.activeCleanups.add(cleanup);
        this.activeStopHandles.add(stopHandle);
        return cleanup;
    }

    private playFilteredNoise(opts: FilteredNoiseOptions): void {
        if (!this.canPlay() || !this.ctx || !this.master) return;
        if (this.activeVoiceCount >= MAX_ACTIVE_VOICES) {
            this.droppedVoiceCount++;
            return;
        }
        const buffer = opts.buffer ?? this.whiteNoise;
        if (!buffer) return;

        const at = opts.at ?? this.now();
        const filterType = opts.filterType ?? 'bandpass';
        const freqStart = opts.freqStart ?? 1200;
        const freqEnd = opts.freqEnd ?? 2400;
        const q = opts.q ?? 0.9;
        const gain = opts.gain ?? 0.1;
        const attack = opts.attack ?? 0.004;
        const dur = Math.max(0.02, opts.dur ?? 0.15);
        const send = opts.send ?? 0;
        const panStart = opts.panStart ?? 0;
        const panEnd = opts.panEnd ?? 0;
        const smoothBell = opts.smoothBell ?? false;

        const src = this.ctx.createBufferSource();
        const filter = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        const panner = this.ctx.createStereoPanner();
        const disconnectList: AudioNode[] = [src, filter, g, panner];

        const cleanup = this.acquireVoiceCleanup(disconnectList, [src]);
        if (!cleanup) {
            return;
        }

        src.buffer = buffer;
        src.loop = true;
        filter.type = filterType;
        filter.Q.value = q;
        filter.frequency.setValueAtTime(freqStart, at);
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), at + dur);

        if (smoothBell) {
            g.gain.setValueCurveAtTime(computeSmoothBellCurve(gain, 40), at, dur);
        } else {
            this.applyEnvelope(g.gain, at, gain, attack, dur);
        }

        panner.pan.setValueAtTime(clampAudio(panStart, -1, 1), at);
        panner.pan.linearRampToValueAtTime(clampAudio(panEnd, -1, 1), at + dur);

        src.connect(filter);
        filter.connect(g);
        g.connect(panner);
        this.route(panner, send, disconnectList);

        src.onended = cleanup;
        src.start(at, Math.random() * 1.5);
        src.stop(at + dur + 0.02);
    }

    private playToneContour(
        baseFreq: number,
        points: readonly (readonly [number, number])[],
        opts: ToneContourOptions = {},
    ): void {
        if (!this.canPlay() || !this.ctx || !this.master || points.length === 0) return;
        if (this.activeVoiceCount >= MAX_ACTIVE_VOICES) {
            this.droppedVoiceCount++;
            return;
        }

        const at = opts.at ?? this.now();
        const gain = opts.gain ?? 0.06;
        const attack = opts.attack ?? 0.008;
        const vibrato = opts.vibrato ?? 0;
        const send = opts.send ?? 0.25;
        const pan = opts.pan ?? 0;
        const wave = opts.wave ?? 'triangle';

        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const panner = this.ctx.createStereoPanner();
        const dur = points[points.length - 1][0] + 0.05;
        const disconnectList: AudioNode[] = [osc, g, panner];

        let lfo: OscillatorNode | null = null;
        const stopNodes: AudioScheduledSourceNode[] = [osc];
        if (vibrato > 0) {
            lfo = this.ctx.createOscillator();
            const lfoGain = this.ctx.createGain();
            lfo.frequency.value = 23;
            lfoGain.gain.value = baseFreq * vibrato;
            lfo.connect(lfoGain);
            lfoGain.connect(osc.frequency);
            disconnectList.push(lfo, lfoGain);
            stopNodes.push(lfo);
        }

        const cleanup = this.acquireVoiceCleanup(disconnectList, stopNodes);
        if (!cleanup) {
            return;
        }

        osc.type = wave;
        panner.pan.value = clampAudio(pan, -1, 1);
        for (let i = 0; i < points.length; i++) {
            const [sec, mult] = points[i];
            if (sec === 0) {
                osc.frequency.setValueAtTime(baseFreq * mult, at);
            } else {
                osc.frequency.exponentialRampToValueAtTime(baseFreq * mult, at + sec);
            }
        }
        this.applyEnvelope(g.gain, at, gain, attack, dur);

        osc.connect(g);
        g.connect(panner);
        this.route(panner, send, disconnectList);

        osc.onended = cleanup;
        if (lfo) {
            lfo.start(at);
            lfo.stop(at + dur + 0.02);
        }
        osc.start(at);
        osc.stop(at + dur + 0.02);
    }

    private playBell(freq: number, opts: BellOptions = {}): void {
        if (!this.canPlay() || !this.ctx || !this.master) return;
        if (this.activeVoiceCount >= MAX_ACTIVE_VOICES) {
            this.droppedVoiceCount++;
            return;
        }

        const at = opts.at ?? this.now();
        const gain = opts.gain ?? 0.09;
        const dur = opts.dur ?? 0.45;
        const send = opts.send ?? 0.55;
        const pan = opts.pan ?? 0;

        const g = this.ctx.createGain();
        const panner = this.ctx.createStereoPanner();
        const disconnectList: AudioNode[] = [g, panner];
        const stopNodes: AudioScheduledSourceNode[] = [];
        const cleanup = this.acquireVoiceCleanup(disconnectList, stopNodes);
        if (!cleanup) {
            return;
        }

        g.gain.value = gain;
        panner.pan.value = clampAudio(pan, -1, 1);
        g.connect(panner);
        this.route(panner, send, disconnectList);

        let remainingOscs = BELL_HARMONICS.length;
        for (let i = 0; i < BELL_HARMONICS.length; i++) {
            const [harmonic, amp, decayRatio] = BELL_HARMONICS[i];
            const osc = this.ctx.createOscillator();
            const og = this.ctx.createGain();
            const life = Math.max(0.03, dur * decayRatio);
            disconnectList.push(osc, og);
            stopNodes.push(osc);

            osc.frequency.value = freq * harmonic;
            this.applyEnvelope(og.gain, at, amp, 0.002, life);
            osc.connect(og);
            og.connect(g);
            osc.onended = () => {
                try {
                    osc.disconnect();
                    og.disconnect();
                } catch {
                    // ignore already-disconnected nodes
                }
                remainingOscs--;
                if (remainingOscs <= 0) {
                    cleanup();
                }
            };
            osc.start(at);
            osc.stop(at + life + 0.02);
        }
    }

    private teardownGraphOnly(): void {
        if (this.ripSource) {
            try {
                this.ripSource.stop();
            } catch {
                // ignore stop errors on already-stopped/unstarted nodes
            }
        }
        const nodes: Array<AudioNode | null> = [
            this.ripSource,
            this.ripBand,
            this.ripLowpass,
            this.ripGain,
            this.ripSendGain,
            this.reverb,
            this.wet,
            this.master,
            this.compressor,
        ];
        for (const node of nodes) {
            if (!node) continue;
            try {
                node.disconnect();
            } catch {
                // ignore already-disconnected nodes
            }
        }

        if (this.ctx && this.ctx.state !== 'closed') {
            this.ctx.close().catch(() => {});
        }

        this.ripSource = null;
        this.ripBand = null;
        this.ripLowpass = null;
        this.ripGain = null;
        this.ripSendGain = null;
        this.reverb = null;
        this.wet = null;
        this.master = null;
        this.compressor = null;
        this.whiteNoise = null;
        this.foilCrackle = null;
        this.ctx = null;
    }

    private detectWebAudioConstructor(): typeof AudioContext | null {
        if (typeof window === 'undefined') return null;
        const win = window as unknown as {
            AudioContext?: typeof AudioContext;
            webkitAudioContext?: typeof AudioContext;
        };
        return win.AudioContext ?? win.webkitAudioContext ?? null;
    }
}
