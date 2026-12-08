/**
 * Pure TypeScript unified strongly-typed presentation configuration, validation,
 * deep-cloning resolution, legacy option precedence, and presets.
 *
 * Zero dependency on `cc`, `DOM`, `window`, or Demo fixtures.
 */

import { ALL_SFX_EVENT_NAMES, type SfxEventName } from '../audio/AudioEventTypes';
import { DEFAULT_MASTER_VOLUME } from '../audio/AudioSfxMath';
import {
    CARD_FOIL_VARIANTS,
    CARD_RARITIES,
    type CardFoilVariant,
    type CardRarity,
    FOIL_VARIANT_LABELS,
    RARITY_META,
} from '../card/CardData';
import { HOLO_RAINBOW_STOPS, type HoloBeamMode } from '../card/CardHoloData';
import {
    DEFAULT_BANNER_DURATION_MS,
    GOD_PACK_BANNER_DURATION_MS,
} from '../effects/PullBannerController';
import {
    CONFETTI_COLORS_GOD,
    CONFETTI_COLORS_NORMAL,
    TEAR_TIP_SPARK_PRESET,
} from '../effects/ParticlePresets';
import { RAINBOW_PALETTE } from '../effects/RibbonJetController';
import {
    GOD_PACK_THEME,
    HOST_PACK_BRAND,
    MASCOT_RIG_CONFIG,
    PACK_BRAND,
    PACK_THEMES,
    type MascotRigConfig,
    type PackBrandConfig,
    type PackTheme,
} from '../pack/PackThemeData';
import type { OpeningError } from './PackOpeningTypes';

export type PackPresentationMode = 'procedural' | 'artwork';
export type CardBackPresentationMode = 'procedural' | 'artwork';
export type ArtworkFitMode = 'cover' | 'stretch';
export type MascotPresentationMode = 'default' | 'custom' | 'hidden';
export type HoloMaskOverrideMode = 'inherit' | 'window' | 'full';
export type HoloBeamOverrideMode = 'inherit' | HoloBeamMode;
export type TearInteractionMode = 'drag' | 'tap-to-open';
export type AutoRevealMode = 'common-none' | 'none' | 'all';
export type BrandCopyMode = 'host' | 'demo';

export type RarityVariantKey = `${CardRarity}:${CardFoilVariant}`;

export interface MascotRigEyeConfig {
    readonly x: number;
    readonly y: number;
    readonly size: number;
}

export interface MascotRigWidthConfig {
    readonly x: number;
    readonly y: number;
    readonly width: number;
}

export interface MascotRigOverride {
    readonly eyeLeft?: Partial<MascotRigEyeConfig>;
    readonly eyeRight?: Partial<MascotRigEyeConfig>;
    readonly mouth?: Partial<MascotRigWidthConfig>;
    readonly sweat?: Partial<MascotRigWidthConfig>;
}

export interface PackMascotPresentationConfig {
    readonly mode?: MascotPresentationMode;
    readonly imagePath?: string | null;
    readonly ouchImagePath?: string | null;
    readonly rigged?: boolean;
    readonly rig?: MascotRigOverride;
    readonly scale?: number;
    readonly offsetX?: number;
    readonly offsetY?: number;
}

export interface PackPresentationConfig {
    readonly brand?: Partial<PackBrandConfig>;
    readonly themes?: readonly PackTheme[];
    readonly defaultThemeId?: string;
    readonly godPackTheme?: Partial<PackTheme>;
    readonly mode?: PackPresentationMode;
    readonly logoResourcePath?: string | null;
    readonly frontArtworkPath?: string | null;
    readonly backArtworkPath?: string | null;
    readonly topSealArtworkPath?: string | null;
    readonly bottomSealArtworkPath?: string | null;
    readonly artworkFit?: ArtworkFitMode;
    readonly foilIntensity?: number;
    readonly mascot?: PackMascotPresentationConfig;
}

export interface CardBackPresentationConfig {
    readonly mode?: CardBackPresentationMode;
    readonly artworkPath?: string | null;
    readonly crestPath?: string | null;
    readonly showCrest?: boolean;
    readonly showRarityRim?: boolean;
}

export interface CardFramePresentationConfig {
    readonly colorOverride?: string | null;
    readonly plaqueColorOverride?: string | null;
    readonly edgeColorOverride?: string | null;
    readonly overlayPath?: string | null;
    readonly applyOverlayToFullArt?: boolean;
}

export interface CardPresentationConfig {
    readonly back?: CardBackPresentationConfig;
    readonly frame?: CardFramePresentationConfig;
}

export interface CardHoloOverride {
    readonly enabled?: boolean;
    readonly intensity?: number;
    readonly glareIntensity?: number;
    readonly clearcoatIntensity?: number;
    readonly palette?: readonly [string, string, string, string, string];
    readonly rainbowScale?: number | null;
    readonly glitterEnabled?: boolean | null;
    readonly glitterTileScale?: number;
    readonly beamMode?: HoloBeamOverrideMode;
    readonly mask?: HoloMaskOverrideMode;
    readonly goldRim?: boolean | null;
}

export interface HoloPresentationConfig extends CardHoloOverride {
    readonly byRarity?: Partial<Record<CardRarity, CardHoloOverride>>;
    readonly byRarityVariant?: Partial<Record<RarityVariantKey, CardHoloOverride>>;
}

export interface RibbonEffectPresentationConfig {
    readonly enabled?: boolean;
    readonly palette?: readonly string[];
}

export interface ConfettiEffectPresentationConfig {
    readonly enabled?: boolean;
    readonly normalPalette?: readonly string[];
    readonly godPalette?: readonly string[];
    readonly countScale?: number;
}

export interface SparksEffectPresentationConfig {
    readonly enabled?: boolean;
    readonly palette?: readonly string[];
    readonly countScale?: number;
}

export interface ShockwaveEffectPresentationConfig {
    readonly enabled?: boolean;
    readonly colorOverride?: string | null;
    readonly intensity?: number;
}

export interface StageShakePresentationConfig {
    readonly enabled?: boolean;
    readonly amplitudeScale?: number;
}

export interface StageFlashPresentationConfig {
    readonly enabled?: boolean;
    readonly intensity?: number;
    readonly ultraColor?: string | null;
    readonly secretColor?: string | null;
}

export interface PackAuraPresentationConfig {
    readonly enabled?: boolean;
    readonly peekColors?: Partial<Record<CardRarity, string>>;
    readonly godColor?: string | null;
}

export interface RarityBannerEffectPresentationConfig {
    readonly enabled?: boolean;
}

export interface CardAuraPresentationConfig {
    readonly enabled?: boolean;
    readonly intensity?: number;
}

export interface EffectsPresentationConfig {
    readonly ribbon?: RibbonEffectPresentationConfig;
    readonly confetti?: ConfettiEffectPresentationConfig;
    readonly sparks?: SparksEffectPresentationConfig;
    readonly shockwave?: ShockwaveEffectPresentationConfig;
    readonly stageShake?: StageShakePresentationConfig;
    readonly stageFlash?: StageFlashPresentationConfig;
    readonly packAura?: PackAuraPresentationConfig;
    readonly rarityBanner?: RarityBannerEffectPresentationConfig;
    readonly cardAura?: CardAuraPresentationConfig;
}

export interface AudioPresentationConfig {
    readonly enabled?: boolean;
    readonly initialMuted?: boolean;
    readonly masterVolume?: number;
    readonly events?: Partial<Record<SfxEventName, boolean>>;
}

export interface MotionPresentationConfig {
    readonly timeScale?: number;
    readonly reducedMotion?: boolean;
}

export interface InteractionPresentationConfig {
    readonly tearMode?: TearInteractionMode;
    readonly autoReveal?: AutoRevealMode;
    readonly allowRevealAll?: boolean;
    readonly allowSwipeReveal?: boolean;
    readonly allowZoom?: boolean;
    readonly allowShake?: boolean;
    readonly allowPointerShake?: boolean;
    readonly allowAwakeningEffect?: boolean;
}

export interface HudButtonsVisibilityConfig {
    readonly shake?: boolean;
    readonly revealAll?: boolean;
    readonly nextPack?: boolean;
    readonly close?: boolean;
    readonly mute?: boolean;
    readonly hint?: boolean;
    readonly themeBadge?: boolean;
}

export interface HudCopyConfig {
    readonly title?: string;
    readonly subtitle?: string;
    readonly tearHintIdle?: string;
    readonly tearHintTap?: string;
    readonly tearHintDragging?: string;
    readonly spreadHint?: string;
    readonly shakeLabel?: string;
    readonly revealAllLabel?: string;
    readonly nextPackLabel?: string;
    readonly closeLabel?: string;
    readonly muteLabel?: string;
    readonly unmuteLabel?: string;
    readonly peekRarityLabels?: Partial<Record<CardRarity, string>>;
}

export interface HudColorsConfig {
    readonly textPrimary?: string;
    readonly textSecondary?: string;
    readonly buttonFill?: string;
    readonly buttonBorder?: string;
    readonly buttonText?: string;
}

export interface HudBannerConfig {
    readonly ultraKicker?: string;
    readonly ultraTitleTemplate?: string;
    readonly secretKicker?: string;
    readonly secretTitleTemplate?: string;
    readonly godKicker?: string;
    readonly godAllHighTitle?: string;
    readonly godMixedTitle?: string;
    readonly variantLabels?: Partial<Record<CardFoilVariant, string>>;
    readonly durationMs?: number;
    readonly godDurationMs?: number;
    readonly backgroundColor?: string;
    readonly textColor?: string;
    readonly kickerColor?: string;
}

export interface HudStageBackdropConfig {
    readonly backgroundTopColor?: string;
    readonly backgroundBottomColor?: string;
    readonly backgroundImagePath?: string | null;
    readonly backgroundFit?: ArtworkFitMode;
}

export interface HudPresentationConfig {
    readonly showDefaultHud?: boolean;
    readonly buttons?: HudButtonsVisibilityConfig;
    readonly copy?: HudCopyConfig;
    readonly colors?: HudColorsConfig;
    readonly fontSizeScale?: number;
    readonly buttonRadius?: number;
    readonly banner?: HudBannerConfig;
    readonly stage?: HudStageBackdropConfig;
}

export interface OpeningPresentationConfig {
    readonly pack?: PackPresentationConfig;
    readonly card?: CardPresentationConfig;
    readonly holo?: HoloPresentationConfig;
    readonly effects?: EffectsPresentationConfig;
    readonly audio?: AudioPresentationConfig;
    readonly motion?: MotionPresentationConfig;
    readonly interaction?: InteractionPresentationConfig;
    readonly hud?: HudPresentationConfig;
}

export interface LegacyOpeningOptionOverrides {
    readonly audioEnabled?: boolean;
    readonly initialMuted?: boolean;
    readonly masterVolume?: number;
    readonly reducedMotion?: boolean;
    readonly showDefaultHud?: boolean;
    readonly brandCopyMode?: BrandCopyMode;
    readonly systemReducedMotion?: boolean;
}

/* ==================== Resolved Immutable Snapshot Types ==================== */

export interface ResolvedCardHoloOverride {
    readonly enabled: boolean;
    readonly intensity: number;
    readonly glareIntensity: number;
    readonly clearcoatIntensity: number;
    readonly palette: readonly [string, string, string, string, string];
    readonly rainbowScale: number | null;
    readonly glitterEnabled: boolean | null;
    readonly glitterTileScale: number;
    readonly beamMode: HoloBeamOverrideMode;
    readonly mask: HoloMaskOverrideMode;
    readonly goldRim: boolean | null;
}

export interface ResolvedOpeningPresentationConfig {
    readonly pack: {
        readonly brand: PackBrandConfig;
        readonly themes: readonly PackTheme[];
        readonly defaultThemeId: string;
        readonly godPackTheme: PackTheme;
        readonly mode: PackPresentationMode;
        readonly logoResourcePath: string | null;
        readonly frontArtworkPath: string | null;
        readonly backArtworkPath: string | null;
        readonly topSealArtworkPath: string | null;
        readonly bottomSealArtworkPath: string | null;
        readonly artworkFit: ArtworkFitMode;
        readonly foilIntensity: number;
        readonly mascot: {
            readonly mode: MascotPresentationMode;
            readonly imagePath: string | null;
            readonly ouchImagePath: string | null;
            readonly rigged: boolean;
            readonly rig: {
                readonly eyeLeft: MascotRigEyeConfig;
                readonly eyeRight: MascotRigEyeConfig;
                readonly mouth: MascotRigWidthConfig;
                readonly sweat: MascotRigWidthConfig;
            };
            readonly scale: number;
            readonly offsetX: number;
            readonly offsetY: number;
        };
    };
    readonly card: {
        readonly back: {
            readonly mode: CardBackPresentationMode;
            readonly artworkPath: string | null;
            readonly crestPath: string | null;
            readonly showCrest: boolean;
            readonly showRarityRim: boolean;
        };
        readonly frame: {
            readonly colorOverride: string | null;
            readonly plaqueColorOverride: string | null;
            readonly edgeColorOverride: string | null;
            readonly overlayPath: string | null;
            readonly applyOverlayToFullArt: boolean;
        };
    };
    readonly holo: ResolvedCardHoloOverride & {
        readonly byRarity: Partial<Record<CardRarity, Partial<CardHoloOverride>>>;
        readonly byRarityVariant: Partial<Record<RarityVariantKey, Partial<CardHoloOverride>>>;
    };
    readonly effects: {
        readonly ribbon: {
            readonly enabled: boolean;
            readonly palette: readonly string[];
        };
        readonly confetti: {
            readonly enabled: boolean;
            readonly normalPalette: readonly string[];
            readonly godPalette: readonly string[];
            readonly countScale: number;
        };
        readonly sparks: {
            readonly enabled: boolean;
            readonly palette: readonly string[] | null;
            readonly countScale: number;
        };
        readonly shockwave: {
            readonly enabled: boolean;
            readonly colorOverride: string | null;
            readonly intensity: number;
        };
        readonly stageShake: {
            readonly enabled: boolean;
            readonly amplitudeScale: number;
        };
        readonly stageFlash: {
            readonly enabled: boolean;
            readonly intensity: number;
            readonly ultraColor: string | null;
            readonly secretColor: string | null;
        };
        readonly packAura: {
            readonly enabled: boolean;
            readonly peekColors: Record<CardRarity, string>;
            readonly godColor: string;
        };
        readonly rarityBanner: {
            readonly enabled: boolean;
        };
        readonly cardAura: {
            readonly enabled: boolean;
            readonly intensity: number;
        };
    };
    readonly audio: {
        readonly enabled: boolean;
        readonly initialMuted: boolean;
        readonly masterVolume: number;
        readonly events: Record<SfxEventName, boolean>;
    };
    readonly motion: {
        readonly timeScale: number;
        readonly reducedMotion: boolean;
        readonly reducedMotionExplicit: boolean;
    };
    readonly interaction: {
        readonly tearMode: TearInteractionMode;
        readonly autoReveal: AutoRevealMode;
        readonly allowRevealAll: boolean;
        readonly allowSwipeReveal: boolean;
        readonly allowZoom: boolean;
        readonly allowShake: boolean;
        readonly allowPointerShake: boolean;
        readonly allowAwakeningEffect: boolean;
    };
    readonly hud: {
        readonly showDefaultHud: boolean;
        readonly buttons: {
            readonly shake: boolean;
            readonly revealAll: boolean;
            readonly nextPack: boolean;
            readonly close: boolean;
            readonly mute: boolean;
            readonly hint: boolean;
            readonly themeBadge: boolean;
        };
        readonly copy: {
            readonly title: string;
            readonly subtitle: string;
            readonly tearHintIdle: string;
            readonly tearHintTap: string;
            readonly tearHintDragging: string;
            readonly spreadHint: string;
            readonly shakeLabel: string;
            readonly revealAllLabel: string;
            readonly nextPackLabel: string;
            readonly closeLabel: string;
            readonly muteLabel: string;
            readonly unmuteLabel: string;
            readonly peekRarityLabels: Record<CardRarity, string>;
        };
        readonly colors: {
            readonly textPrimary: string;
            readonly textSecondary: string;
            readonly buttonFill: string;
            readonly buttonBorder: string;
            readonly buttonText: string;
        };
        readonly fontSizeScale: number;
        readonly buttonRadius: number;
        readonly banner: {
            readonly ultraKicker: string;
            readonly ultraTitleTemplate: string;
            readonly secretKicker: string;
            readonly secretTitleTemplate: string;
            readonly godKicker: string;
            readonly godAllHighTitle: string;
            readonly godMixedTitle: string;
            readonly variantLabels: Record<CardFoilVariant, string>;
            readonly durationMs: number;
            readonly godDurationMs: number;
            readonly backgroundColor: string;
            readonly textColor: string;
            readonly kickerColor: string;
        };
        readonly stage: {
            readonly backgroundTopColor: string;
            readonly backgroundBottomColor: string;
            readonly backgroundImagePath: string | null;
            readonly backgroundFit: ArtworkFitMode;
        };
    };
}

/* ==================== Constants & Default Factories ==================== */

export const DEFAULT_HOLO_PALETTE_HEX: readonly [string, string, string, string, string] = [
    '#ff75a8',
    '#ffd166',
    '#9eff87',
    '#66e3ff',
    '#9c8aff',
];

export const DEFAULT_PEEK_RARITY_LABELS: Record<CardRarity, string> = {
    common: '常规卡包',
    rare: '稀有微光',
    holo: '全息虹彩',
    ultra: '超稀有金光',
    secret: '秘藏幻彩神迹',
};

function rgb01ToHex(rgb: readonly [number, number, number]): string {
    const c = (v: number): string =>
        Math.max(0, Math.min(255, Math.round(v * 255)))
            .toString(16)
            .padStart(2, '0');
    return `#${c(rgb[0])}${c(rgb[1])}${c(rgb[2])}`;
}

export function getDefaultHoloPaletteFromStops(): readonly [string, string, string, string, string] {
    return [
        rgb01ToHex(HOLO_RAINBOW_STOPS[0].rgb),
        rgb01ToHex(HOLO_RAINBOW_STOPS[1].rgb),
        rgb01ToHex(HOLO_RAINBOW_STOPS[2].rgb),
        rgb01ToHex(HOLO_RAINBOW_STOPS[3].rgb),
        rgb01ToHex(HOLO_RAINBOW_STOPS[4].rgb),
    ];
}

function createDefaultAudioEventsMap(): Record<SfxEventName, boolean> {
    const out = {} as Record<SfxEventName, boolean>;
    for (let i = 0; i < ALL_SFX_EVENT_NAMES.length; i++) {
        out[ALL_SFX_EVENT_NAMES[i]] = true;
    }
    return out;
}

function createDefaultPeekColors(): Record<CardRarity, string> {
    return {
        common: RARITY_META.common.aura || 'rgba(130, 175, 255, 0.45)',
        rare: RARITY_META.rare.aura,
        holo: RARITY_META.holo.aura,
        ultra: RARITY_META.ultra.aura,
        secret: RARITY_META.secret.aura,
    };
}

export function createDefaultOpeningPresentationConfig(
    brandCopyMode: BrandCopyMode = 'host',
): ResolvedOpeningPresentationConfig {
    const brandSrc = brandCopyMode === 'demo' ? PACK_BRAND : HOST_PACK_BRAND;
    return {
        pack: {
            brand: { ...brandSrc },
            themes: PACK_THEMES.map((t) => ({ ...t })),
            defaultThemeId: 'VLT-03',
            godPackTheme: { ...GOD_PACK_THEME },
            mode: 'procedural',
            logoResourcePath: null,
            frontArtworkPath: null,
            backArtworkPath: null,
            topSealArtworkPath: null,
            bottomSealArtworkPath: null,
            artworkFit: 'cover',
            foilIntensity: 1,
            mascot: {
                mode: 'default',
                imagePath: MASCOT_RIG_CONFIG.imagePath,
                ouchImagePath: null,
                rigged: true,
                rig: {
                    eyeLeft: { ...MASCOT_RIG_CONFIG.eyeLeft },
                    eyeRight: { ...MASCOT_RIG_CONFIG.eyeRight },
                    mouth: { ...MASCOT_RIG_CONFIG.mouth },
                    sweat: { ...MASCOT_RIG_CONFIG.sweat },
                },
                scale: 1,
                offsetX: 0,
                offsetY: 0,
            },
        },
        card: {
            back: {
                mode: 'procedural',
                artworkPath: null,
                crestPath: null,
                showCrest: true,
                showRarityRim: true,
            },
            frame: {
                colorOverride: null,
                plaqueColorOverride: null,
                edgeColorOverride: null,
                overlayPath: null,
                applyOverlayToFullArt: false,
            },
        },
        holo: {
            enabled: true,
            intensity: 1,
            glareIntensity: 1,
            clearcoatIntensity: 1,
            palette: [...DEFAULT_HOLO_PALETTE_HEX],
            rainbowScale: null,
            glitterEnabled: null,
            glitterTileScale: 1,
            beamMode: 'inherit',
            mask: 'inherit',
            goldRim: null,
            byRarity: {},
            byRarityVariant: {},
        },
        effects: {
            ribbon: {
                enabled: true,
                palette: [...RAINBOW_PALETTE],
            },
            confetti: {
                enabled: true,
                normalPalette: [...CONFETTI_COLORS_NORMAL],
                godPalette: [...CONFETTI_COLORS_GOD],
                countScale: 1,
            },
            sparks: {
                enabled: true,
                palette: null,
                countScale: 1,
            },
            shockwave: {
                enabled: true,
                colorOverride: null,
                intensity: 1,
            },
            stageShake: {
                enabled: true,
                amplitudeScale: 1,
            },
            stageFlash: {
                enabled: true,
                intensity: 1,
                ultraColor: null,
                secretColor: null,
            },
            packAura: {
                enabled: true,
                peekColors: createDefaultPeekColors(),
                godColor: 'rgba(255, 198, 58, 0.78)',
            },
            rarityBanner: {
                enabled: true,
            },
            cardAura: {
                enabled: true,
                intensity: 1,
            },
        },
        audio: {
            enabled: true,
            initialMuted: false,
            masterVolume: DEFAULT_MASTER_VOLUME,
            events: createDefaultAudioEventsMap(),
        },
        motion: {
            timeScale: 1,
            reducedMotion: false,
            reducedMotionExplicit: false,
        },
        interaction: {
            tearMode: 'drag',
            autoReveal: 'common-none',
            allowRevealAll: true,
            allowSwipeReveal: true,
            allowZoom: true,
            allowShake: true,
            allowPointerShake: true,
            allowAwakeningEffect: true,
        },
        hud: {
            showDefaultHud: true,
            buttons: {
                shake: true,
                revealAll: true,
                nextPack: true,
                close: true,
                mute: true,
                hint: true,
                themeBadge: true,
            },
            copy: {
                title: brandCopyMode === 'demo' ? 'PRISM // ARCHIVE S01' : 'PRISM · 启封台',
                subtitle: 'HOST COMPONENT',
                tearHintIdle: '按住卡包顶部虚线处横向拖动撕开，或点击「摇包验包」感应气息',
                tearHintTap: '点击卡包顶部封口撕开，或点击「摇包验包」感应气息',
                tearHintDragging: '继续向右拉动撕开封条…',
                spreadHint: '点击或横向扫过卡牌翻面，已揭晓卡牌可点击放大检视',
                shakeLabel: '摇包验包',
                revealAllLabel: '一键翻开',
                nextPackLabel: '再开一包',
                closeLabel: '退出开包',
                muteLabel: '声音: 关',
                unmuteLabel: '声音: 开',
                peekRarityLabels: { ...DEFAULT_PEEK_RARITY_LABELS },
            },
            colors: {
                textPrimary: '#e4eaf8',
                textSecondary: '#9aa8cc',
                buttonFill: 'rgba(22, 28, 52, 0.88)',
                buttonBorder: 'rgba(138, 158, 224, 0.42)',
                buttonText: '#f0f4ff',
            },
            fontSizeScale: 1,
            buttonRadius: 8,
            banner: {
                ultraKicker: 'ULTRA RARE HIT',
                ultraTitleTemplate: '超稀有金卡 · {name}{variant}',
                secretKicker: 'SECRET RARE DISCOVERED',
                secretTitleTemplate: '秘藏幻彩出货 · {name}{variant}',
                godKicker: 'GOD PACK TRIGGERED',
                godAllHighTitle: '欧皇全闪包降临 · 5 张全高罕悬念卡',
                godMixedTitle: '幻彩高光卡包降临',
                variantLabels: { ...FOIL_VARIANT_LABELS },
                durationMs: DEFAULT_BANNER_DURATION_MS,
                godDurationMs: GOD_PACK_BANNER_DURATION_MS,
                backgroundColor: 'rgba(14, 18, 36, 0.92)',
                textColor: '#ffffff',
                kickerColor: '#ffd466',
            },
            stage: {
                backgroundTopColor: '#11162b',
                backgroundBottomColor: '#050710',
                backgroundImagePath: null,
                backgroundFit: 'cover',
            },
        },
    };
}

function deepFreeze<T>(obj: T): T {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Object.isFrozen(obj)) return obj;
    const keys = Object.keys(obj as Record<string, unknown>);
    for (let i = 0; i < keys.length; i++) {
        deepFreeze((obj as Record<string, unknown>)[keys[i]]);
    }
    return Object.freeze(obj);
}

export const PRISM_DEFAULT_PRESENTATION: OpeningPresentationConfig = deepFreeze({
    pack: {
        mode: 'procedural',
        foilIntensity: 1,
        mascot: { mode: 'default' },
    },
    interaction: {
        tearMode: 'drag',
        autoReveal: 'common-none',
    },
    hud: {
        showDefaultHud: true,
    },
});

export const MINIMAL_OPENING_PRESENTATION: OpeningPresentationConfig = deepFreeze({
    holo: {
        enabled: false,
        glareIntensity: 0,
        clearcoatIntensity: 0,
    },
    effects: {
        ribbon: { enabled: false },
        confetti: { enabled: false, countScale: 0 },
        sparks: { enabled: false, countScale: 0 },
        shockwave: { enabled: false, intensity: 0 },
        stageShake: { enabled: false, amplitudeScale: 0 },
        stageFlash: { enabled: false, intensity: 0 },
        packAura: { enabled: false },
        rarityBanner: { enabled: false },
        cardAura: { enabled: false, intensity: 0 },
    },
    audio: {
        enabled: false,
    },
});

/* ==================== Strict Validation & Resolution ==================== */

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGBA_COLOR_RE = /^rgba?\(\s*([0-9]+(?:\.[0-9]+)?)\s*,\s*([0-9]+(?:\.[0-9]+)?)\s*,\s*([0-9]+(?:\.[0-9]+)?)(?:\s*,\s*([0-9]+(?:\.[0-9]+)?))?\s*\)$/i;

export function isValidColorString(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    if (HEX_COLOR_RE.test(trimmed)) return true;
    const m = RGBA_COLOR_RE.exec(trimmed);
    if (!m) return false;
    const r = Number(m[1]);
    const g = Number(m[2]);
    const b = Number(m[3]);
    const a = m[4] !== undefined ? Number(m[4]) : 1;
    return (
        Number.isFinite(r) &&
        r >= 0 &&
        r <= 255 &&
        Number.isFinite(g) &&
        g >= 0 &&
        g <= 255 &&
        Number.isFinite(b) &&
        b >= 0 &&
        b <= 255 &&
        Number.isFinite(a) &&
        a >= 0 &&
        a <= 1
    );
}

export function isValidHex6Color(value: unknown): value is string {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim());
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainRecord(v: unknown): v is Record<string, unknown> {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
}

function checkAllowedKeys(
    obj: Record<string, unknown>,
    allowed: ReadonlySet<string>,
    path: string,
    errors: string[],
): boolean {
    const ownNames = Object.getOwnPropertyNames(obj);
    let ok = true;
    for (let i = 0; i < ownNames.length; i++) {
        const key = ownNames[i];
        if (FORBIDDEN_KEYS.has(key)) {
            errors.push(`${path}.${key}: forbidden key`);
            ok = false;
            continue;
        }
        if (!allowed.has(key)) {
            errors.push(`${path}.${key}: unknown configuration field`);
            ok = false;
        }
    }
    return ok;
}

function readBoolean(v: unknown, path: string, errors: string[]): boolean | undefined {
    if (v === undefined) return undefined;
    if (typeof v !== 'boolean') {
        errors.push(`${path}: expected boolean, got ${typeof v}`);
        return undefined;
    }
    return v;
}

function readFiniteNumber(
    v: unknown,
    path: string,
    min: number,
    max: number,
    errors: string[],
): number | undefined {
    if (v === undefined) return undefined;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
        errors.push(`${path}: expected finite number`);
        return undefined;
    }
    if (v < min || v > max) {
        errors.push(`${path}: value ${v} out of range [${min}, ${max}]`);
        return undefined;
    }
    return v;
}

function readStringAllowEmpty(
    v: unknown,
    path: string,
    maxLen: number,
    errors: string[],
): string | undefined {
    if (v === undefined) return undefined;
    if (typeof v !== 'string') {
        errors.push(`${path}: expected string`);
        return undefined;
    }
    if (v.length > maxLen) {
        errors.push(`${path}: length ${v.length} exceeds max ${maxLen}`);
        return undefined;
    }
    return v;
}

function readNullablePath(
    v: unknown,
    path: string,
    errors: string[],
): string | null | undefined {
    if (v === undefined) return undefined;
    if (v === null) return null;
    if (typeof v !== 'string' || v.trim().length === 0) {
        errors.push(`${path}: expected non-empty resource path string or null`);
        return undefined;
    }
    if (v.length > 512) {
        errors.push(`${path}: resource path exceeds 512 characters`);
        return undefined;
    }
    const trimmed = v.trim();
    if (/(^|[\\/])\.\.([\\/]|$)/.test(trimmed) || /^(javascript|vbscript|data):/i.test(trimmed)) {
        errors.push(`${path}: unsafe resource path`);
        return undefined;
    }
    return trimmed;
}

function readNullableColor(
    v: unknown,
    path: string,
    errors: string[],
    hex6Only = false,
): string | null | undefined {
    if (v === undefined) return undefined;
    if (v === null) return null;
    const valid = hex6Only ? isValidHex6Color(v) : isValidColorString(v);
    if (!valid) {
        errors.push(`${path}: invalid ${hex6Only ? '#rrggbb' : 'hex/rgba'} color`);
        return undefined;
    }
    return (v as string).trim();
}

function readColor(
    v: unknown,
    path: string,
    errors: string[],
    hex6Only = false,
): string | undefined {
    if (v === undefined) return undefined;
    const valid = hex6Only ? isValidHex6Color(v) : isValidColorString(v);
    if (!valid) {
        errors.push(`${path}: invalid ${hex6Only ? '#rrggbb' : 'hex/rgba'} color`);
        return undefined;
    }
    return (v as string).trim();
}

function readEnum<T extends string>(
    v: unknown,
    allowed: readonly T[],
    path: string,
    errors: string[],
): T | undefined {
    if (v === undefined) return undefined;
    if (typeof v !== 'string' || !allowed.includes(v as T)) {
        errors.push(`${path}: expected one of [${allowed.join(', ')}]`);
        return undefined;
    }
    return v as T;
}

function readColorArray(
    v: unknown,
    path: string,
    errors: string[],
    opts: { minLen?: number; maxLen?: number; exactLen?: number; hex6Only?: boolean } = {},
): string[] | undefined {
    if (v === undefined) return undefined;
    if (!Array.isArray(v)) {
        errors.push(`${path}: expected color array`);
        return undefined;
    }
    if (opts.exactLen !== undefined && v.length !== opts.exactLen) {
        errors.push(`${path}: expected exactly ${opts.exactLen} colors, got ${v.length}`);
        return undefined;
    }
    if (opts.minLen !== undefined && v.length < opts.minLen) {
        errors.push(`${path}: expected at least ${opts.minLen} colors`);
        return undefined;
    }
    if (opts.maxLen !== undefined && v.length > opts.maxLen) {
        errors.push(`${path}: expected at most ${opts.maxLen} colors`);
        return undefined;
    }
    const out: string[] = [];
    for (let i = 0; i < v.length; i++) {
        const c = readColor(v[i], `${path}[${i}]`, errors, opts.hex6Only);
        if (c !== undefined) out.push(c);
    }
    return out;
}

const ROOT_KEYS = new Set(['pack', 'card', 'holo', 'effects', 'audio', 'motion', 'interaction', 'hud']);
const PACK_KEYS = new Set([
    'brand',
    'themes',
    'defaultThemeId',
    'godPackTheme',
    'mode',
    'logoResourcePath',
    'frontArtworkPath',
    'backArtworkPath',
    'topSealArtworkPath',
    'bottomSealArtworkPath',
    'artworkFit',
    'foilIntensity',
    'mascot',
]);
const BRAND_KEYS = new Set([
    'logo',
    'seriesCode',
    'tearHint',
    'footerLeft',
    'footerRight',
    'microSpec',
    'backHeadline',
    'backSpec',
]);
const THEME_KEYS = new Set(['name', 'code', 'color', 'highlight', 'shadow']);
const MASCOT_KEYS = new Set(['mode', 'imagePath', 'ouchImagePath', 'rigged', 'rig', 'scale', 'offsetX', 'offsetY']);
const MASCOT_RIG_KEYS = new Set(['eyeLeft', 'eyeRight', 'mouth', 'sweat']);
const EYE_RIG_KEYS = new Set(['x', 'y', 'size']);
const WIDTH_RIG_KEYS = new Set(['x', 'y', 'width']);
const CARD_KEYS = new Set(['back', 'frame']);
const CARD_BACK_KEYS = new Set(['mode', 'artworkPath', 'crestPath', 'showCrest', 'showRarityRim']);
const CARD_FRAME_KEYS = new Set([
    'colorOverride',
    'plaqueColorOverride',
    'edgeColorOverride',
    'overlayPath',
    'applyOverlayToFullArt',
]);
const HOLO_OVERRIDE_KEY_LIST = [
    'enabled',
    'intensity',
    'glareIntensity',
    'clearcoatIntensity',
    'palette',
    'rainbowScale',
    'glitterEnabled',
    'glitterTileScale',
    'beamMode',
    'mask',
    'goldRim',
] as const;
const HOLO_OVERRIDE_KEYS = new Set<string>(HOLO_OVERRIDE_KEY_LIST);
const HOLO_ROOT_KEYS = new Set<string>([...HOLO_OVERRIDE_KEY_LIST, 'byRarity', 'byRarityVariant']);
const EFFECTS_KEYS = new Set([
    'ribbon',
    'confetti',
    'sparks',
    'shockwave',
    'stageShake',
    'stageFlash',
    'packAura',
    'rarityBanner',
    'cardAura',
]);
const RIBBON_KEYS = new Set(['enabled', 'palette']);
const CONFETTI_KEYS = new Set(['enabled', 'normalPalette', 'godPalette', 'countScale']);
const SPARKS_KEYS = new Set(['enabled', 'palette', 'countScale']);
const SHOCKWAVE_KEYS = new Set(['enabled', 'colorOverride', 'intensity']);
const STAGE_SHAKE_KEYS = new Set(['enabled', 'amplitudeScale']);
const STAGE_FLASH_KEYS = new Set(['enabled', 'intensity', 'ultraColor', 'secretColor']);
const PACK_AURA_KEYS = new Set(['enabled', 'peekColors', 'godColor']);
const RARITY_BANNER_EFF_KEYS = new Set(['enabled']);
const CARD_AURA_KEYS = new Set(['enabled', 'intensity']);
const AUDIO_KEYS = new Set(['enabled', 'initialMuted', 'masterVolume', 'events']);
const SFX_EVENT_KEYS = new Set<string>(ALL_SFX_EVENT_NAMES);
const MOTION_KEYS = new Set(['timeScale', 'reducedMotion']);
const INTERACTION_KEYS = new Set([
    'tearMode',
    'autoReveal',
    'allowRevealAll',
    'allowSwipeReveal',
    'allowZoom',
    'allowShake',
    'allowPointerShake',
    'allowAwakeningEffect',
]);
const HUD_KEYS = new Set(['showDefaultHud', 'buttons', 'copy', 'colors', 'fontSizeScale', 'buttonRadius', 'banner', 'stage']);
const HUD_BUTTONS_KEYS = new Set(['shake', 'revealAll', 'nextPack', 'close', 'mute', 'hint', 'themeBadge']);
const HUD_COPY_KEYS = new Set([
    'title',
    'subtitle',
    'tearHintIdle',
    'tearHintTap',
    'tearHintDragging',
    'spreadHint',
    'shakeLabel',
    'revealAllLabel',
    'nextPackLabel',
    'closeLabel',
    'muteLabel',
    'unmuteLabel',
    'peekRarityLabels',
]);
const HUD_COLORS_KEYS = new Set(['textPrimary', 'textSecondary', 'buttonFill', 'buttonBorder', 'buttonText']);
const HUD_BANNER_KEYS = new Set([
    'ultraKicker',
    'ultraTitleTemplate',
    'secretKicker',
    'secretTitleTemplate',
    'godKicker',
    'godAllHighTitle',
    'godMixedTitle',
    'variantLabels',
    'durationMs',
    'godDurationMs',
    'backgroundColor',
    'textColor',
    'kickerColor',
]);
const HUD_STAGE_KEYS = new Set(['backgroundTopColor', 'backgroundBottomColor', 'backgroundImagePath', 'backgroundFit']);
const RARITY_KEY_SET = new Set<string>(CARD_RARITIES);
const VARIANT_KEY_SET = new Set<string>(CARD_FOIL_VARIANTS);

function validateHoloOverride(
    raw: unknown,
    path: string,
    errors: string[],
    allowedKeys: ReadonlySet<string>,
): Partial<CardHoloOverride> | undefined {
    if (raw === undefined) return undefined;
    if (!isPlainRecord(raw)) {
        errors.push(`${path}: expected object`);
        return undefined;
    }
    checkAllowedKeys(raw, allowedKeys, path, errors);

    const out: {
        enabled?: boolean;
        intensity?: number;
        glareIntensity?: number;
        clearcoatIntensity?: number;
        palette?: readonly [string, string, string, string, string];
        rainbowScale?: number | null;
        glitterEnabled?: boolean | null;
        glitterTileScale?: number;
        beamMode?: HoloBeamOverrideMode;
        mask?: HoloMaskOverrideMode;
        goldRim?: boolean | null;
    } = {};

    const enabled = readBoolean(raw.enabled, `${path}.enabled`, errors);
    if (enabled !== undefined) out.enabled = enabled;

    const intensity = readFiniteNumber(raw.intensity, `${path}.intensity`, 0, 2, errors);
    if (intensity !== undefined) out.intensity = intensity;

    const glareIntensity = readFiniteNumber(raw.glareIntensity, `${path}.glareIntensity`, 0, 2, errors);
    if (glareIntensity !== undefined) out.glareIntensity = glareIntensity;

    const clearcoatIntensity = readFiniteNumber(raw.clearcoatIntensity, `${path}.clearcoatIntensity`, 0, 2, errors);
    if (clearcoatIntensity !== undefined) out.clearcoatIntensity = clearcoatIntensity;

    if (raw.palette !== undefined) {
        const arr = readColorArray(raw.palette, `${path}.palette`, errors, { exactLen: 5, hex6Only: true });
        if (arr && arr.length === 5) {
            out.palette = [arr[0], arr[1], arr[2], arr[3], arr[4]];
        }
    }

    if (raw.rainbowScale !== undefined) {
        if (raw.rainbowScale === null) {
            out.rainbowScale = null;
        } else {
            const rs = readFiniteNumber(raw.rainbowScale, `${path}.rainbowScale`, 0.5, 12, errors);
            if (rs !== undefined) out.rainbowScale = rs;
        }
    }

    if (raw.glitterEnabled !== undefined) {
        if (raw.glitterEnabled === null) {
            out.glitterEnabled = null;
        } else {
            const ge = readBoolean(raw.glitterEnabled, `${path}.glitterEnabled`, errors);
            if (ge !== undefined) out.glitterEnabled = ge;
        }
    }

    const glitterTileScale = readFiniteNumber(raw.glitterTileScale, `${path}.glitterTileScale`, 0.25, 4, errors);
    if (glitterTileScale !== undefined) out.glitterTileScale = glitterTileScale;

    const beamMode = readEnum(raw.beamMode, ['inherit', 'none', 'ultra', 'secret'] as const, `${path}.beamMode`, errors);
    if (beamMode !== undefined) out.beamMode = beamMode;

    const mask = readEnum(raw.mask, ['inherit', 'window', 'full'] as const, `${path}.mask`, errors);
    if (mask !== undefined) out.mask = mask;

    if (raw.goldRim !== undefined) {
        if (raw.goldRim === null) {
            out.goldRim = null;
        } else {
            const gr = readBoolean(raw.goldRim, `${path}.goldRim`, errors);
            if (gr !== undefined) out.goldRim = gr;
        }
    }

    return out;
}

export type ValidatePresentationConfigResult =
    | { readonly ok: true; readonly config: ResolvedOpeningPresentationConfig }
    | { readonly ok: false; readonly error: OpeningError };

/**
 * Strictly validates `presentation` + legacy `OpeningOptions` overrides and returns
 * a freshly deep-cloned, isolated `ResolvedOpeningPresentationConfig`.
 * Precedence: explicit legacy option -> nested `presentation.*` -> S4.1 default.
 */
export function validateAndResolvePresentationConfig(
    presentation?: OpeningPresentationConfig,
    legacy: LegacyOpeningOptionOverrides = {},
): ValidatePresentationConfigResult {
    const errors: string[] = [];

    if (presentation !== undefined && !isPlainRecord(presentation)) {
        errors.push('presentation: expected plain object');
        return {
            ok: false,
            error: {
                code: 'INVALID_CONFIG',
                phase: 'initialize',
                field: 'presentation',
                message: errors[0],
                details: errors,
            },
        };
    }

    const brandCopyMode: BrandCopyMode = legacy.brandCopyMode ?? 'host';
    if (brandCopyMode !== 'host' && brandCopyMode !== 'demo') {
        errors.push(`brandCopyMode: expected 'host' or 'demo'`);
    }

    const resolved = createDefaultOpeningPresentationConfig(brandCopyMode === 'demo' ? 'demo' : 'host');

    // Mutable working references inside fresh object created above
    if (presentation) {
        checkAllowedKeys(presentation as unknown as Record<string, unknown>, ROOT_KEYS, 'presentation', errors);

        /* ---- 1. pack ---- */
        if (presentation.pack !== undefined) {
            if (!isPlainRecord(presentation.pack)) {
                errors.push('presentation.pack: expected object');
            } else {
                const p = presentation.pack as unknown as Record<string, unknown>;
                checkAllowedKeys(p, PACK_KEYS, 'presentation.pack', errors);

                if (p.brand !== undefined) {
                    if (!isPlainRecord(p.brand)) {
                        errors.push('presentation.pack.brand: expected object');
                    } else {
                        checkAllowedKeys(p.brand, BRAND_KEYS, 'presentation.pack.brand', errors);
                        const dst = resolved.pack.brand as unknown as Record<string, string>;
                        for (const k of BRAND_KEYS) {
                            const val = readStringAllowEmpty(p.brand[k], `presentation.pack.brand.${k}`, 160, errors);
                            if (val !== undefined) dst[k] = val;
                        }
                    }
                }

                if (p.themes !== undefined) {
                    if (!Array.isArray(p.themes) || p.themes.length === 0) {
                        errors.push('presentation.pack.themes: expected non-empty array of PackTheme');
                    } else {
                        const seenCodes = new Set<string>();
                        const themeList = [...resolved.pack.themes];
                        for (let i = 0; i < p.themes.length; i++) {
                            const rawT = p.themes[i];
                            const tPath = `presentation.pack.themes[${i}]`;
                            if (!isPlainRecord(rawT)) {
                                errors.push(`${tPath}: expected object`);
                                continue;
                            }
                            checkAllowedKeys(rawT, THEME_KEYS, tPath, errors);
                            const name = readStringAllowEmpty(rawT.name, `${tPath}.name`, 48, errors);
                            const code = readStringAllowEmpty(rawT.code, `${tPath}.code`, 32, errors);
                            if (!name || !name.trim()) {
                                errors.push(`${tPath}.name: expected non-empty string`);
                            }
                            if (!code || !code.trim()) {
                                errors.push(`${tPath}.code: expected non-empty string`);
                            }
                            const color = readColor(rawT.color, `${tPath}.color`, errors, true);
                            const highlight = readColor(rawT.highlight, `${tPath}.highlight`, errors, true);
                            const shadow = readColor(rawT.shadow, `${tPath}.shadow`, errors, true);
                            if (color === undefined) errors.push(`${tPath}.color: required hex #rrggbb color`);
                            if (highlight === undefined) errors.push(`${tPath}.highlight: required hex #rrggbb color`);
                            if (shadow === undefined) errors.push(`${tPath}.shadow: required hex #rrggbb color`);

                            if (code && code.trim()) {
                                const normCode = code.trim().toUpperCase();
                                if (seenCodes.has(normCode)) {
                                    errors.push(`${tPath}.code: duplicate theme code "${code.trim()}"`);
                                    continue;
                                }
                                seenCodes.add(normCode);
                                if (name && name.trim() && color && highlight && shadow) {
                                    const entry: PackTheme = {
                                        name: name.trim(),
                                        code: code.trim(),
                                        color,
                                        highlight,
                                        shadow,
                                    };
                                    const existingIdx = themeList.findIndex(
                                        (t) => t.code.toUpperCase() === normCode,
                                    );
                                    if (existingIdx >= 0) {
                                        themeList[existingIdx] = entry;
                                    } else {
                                        themeList.push(entry);
                                    }
                                }
                            }
                        }
                        (resolved.pack as { themes: readonly PackTheme[] }).themes = themeList;
                    }
                }

                if (p.godPackTheme !== undefined) {
                    if (!isPlainRecord(p.godPackTheme)) {
                        errors.push('presentation.pack.godPackTheme: expected object');
                    } else {
                        checkAllowedKeys(p.godPackTheme, THEME_KEYS, 'presentation.pack.godPackTheme', errors);
                        const g = resolved.pack.godPackTheme as unknown as Record<string, string>;
                        const name = readStringAllowEmpty(p.godPackTheme.name, 'presentation.pack.godPackTheme.name', 48, errors);
                        if (name !== undefined) {
                            if (!name.trim()) errors.push('presentation.pack.godPackTheme.name: must not be empty');
                            else g.name = name.trim();
                        }
                        const code = readStringAllowEmpty(p.godPackTheme.code, 'presentation.pack.godPackTheme.code', 32, errors);
                        if (code !== undefined) {
                            if (!code.trim()) errors.push('presentation.pack.godPackTheme.code: must not be empty');
                            else g.code = code.trim();
                        }
                        const color = readColor(p.godPackTheme.color, 'presentation.pack.godPackTheme.color', errors, true);
                        if (color !== undefined) g.color = color;
                        const highlight = readColor(
                            p.godPackTheme.highlight,
                            'presentation.pack.godPackTheme.highlight',
                            errors,
                            true,
                        );
                        if (highlight !== undefined) g.highlight = highlight;
                        const shadow = readColor(p.godPackTheme.shadow, 'presentation.pack.godPackTheme.shadow', errors, true);
                        if (shadow !== undefined) g.shadow = shadow;
                    }
                }

                const mode = readEnum(p.mode, ['procedural', 'artwork'] as const, 'presentation.pack.mode', errors);
                if (mode !== undefined) (resolved.pack as { mode: PackPresentationMode }).mode = mode;

                const logoPath = readNullablePath(p.logoResourcePath, 'presentation.pack.logoResourcePath', errors);
                if (logoPath !== undefined) (resolved.pack as { logoResourcePath: string | null }).logoResourcePath = logoPath;

                const frontPath = readNullablePath(p.frontArtworkPath, 'presentation.pack.frontArtworkPath', errors);
                if (frontPath !== undefined) (resolved.pack as { frontArtworkPath: string | null }).frontArtworkPath = frontPath;

                const backPath = readNullablePath(p.backArtworkPath, 'presentation.pack.backArtworkPath', errors);
                if (backPath !== undefined) (resolved.pack as { backArtworkPath: string | null }).backArtworkPath = backPath;

                const topSealPath = readNullablePath(p.topSealArtworkPath, 'presentation.pack.topSealArtworkPath', errors);
                if (topSealPath !== undefined) {
                    (resolved.pack as { topSealArtworkPath: string | null }).topSealArtworkPath = topSealPath;
                }

                const botSealPath = readNullablePath(
                    p.bottomSealArtworkPath,
                    'presentation.pack.bottomSealArtworkPath',
                    errors,
                );
                if (botSealPath !== undefined) {
                    (resolved.pack as { bottomSealArtworkPath: string | null }).bottomSealArtworkPath = botSealPath;
                }

                const fit = readEnum(p.artworkFit, ['cover', 'stretch'] as const, 'presentation.pack.artworkFit', errors);
                if (fit !== undefined) (resolved.pack as { artworkFit: ArtworkFitMode }).artworkFit = fit;

                const foilIntensity = readFiniteNumber(p.foilIntensity, 'presentation.pack.foilIntensity', 0, 2, errors);
                if (foilIntensity !== undefined) (resolved.pack as { foilIntensity: number }).foilIntensity = foilIntensity;

                if (resolved.pack.mode === 'artwork') {
                    if (!resolved.pack.frontArtworkPath || !resolved.pack.backArtworkPath) {
                        errors.push('presentation.pack: artwork mode requires both frontArtworkPath and backArtworkPath');
                    }
                }

                if (p.defaultThemeId !== undefined) {
                    if (typeof p.defaultThemeId !== 'string' || !p.defaultThemeId.trim()) {
                        errors.push('presentation.pack.defaultThemeId: expected non-empty string');
                    } else {
                        const tid = p.defaultThemeId.trim();
                        const upper = tid.toUpperCase();
                        const matches =
                            tid === 'prism-blue' ||
                            tid === 'solar-gold' ||
                            resolved.pack.themes.some(
                                (t) => t.code.toUpperCase() === upper || t.name.toUpperCase() === upper,
                            );
                        if (!matches) {
                            errors.push(`presentation.pack.defaultThemeId: unknown theme "${tid}"`);
                        } else {
                            (resolved.pack as { defaultThemeId: string }).defaultThemeId = tid;
                        }
                    }
                }

                if (p.mascot !== undefined) {
                    if (!isPlainRecord(p.mascot)) {
                        errors.push('presentation.pack.mascot: expected object');
                    } else {
                        checkAllowedKeys(p.mascot, MASCOT_KEYS, 'presentation.pack.mascot', errors);
                        const mDst = resolved.pack.mascot as {
                            mode: MascotPresentationMode;
                            imagePath: string | null;
                            ouchImagePath: string | null;
                            rigged: boolean;
                            rig: {
                                eyeLeft: MascotRigEyeConfig;
                                eyeRight: MascotRigEyeConfig;
                                mouth: MascotRigWidthConfig;
                                sweat: MascotRigWidthConfig;
                            };
                            scale: number;
                            offsetX: number;
                            offsetY: number;
                        };
                        const mMode = readEnum(
                            p.mascot.mode,
                            ['default', 'custom', 'hidden'] as const,
                            'presentation.pack.mascot.mode',
                            errors,
                        );
                        if (mMode !== undefined) mDst.mode = mMode;

                        const mPath = readNullablePath(p.mascot.imagePath, 'presentation.pack.mascot.imagePath', errors);
                        if (mPath !== undefined) mDst.imagePath = mPath;

                        const ouchPath = readNullablePath(
                            p.mascot.ouchImagePath,
                            'presentation.pack.mascot.ouchImagePath',
                            errors,
                        );
                        if (ouchPath !== undefined) mDst.ouchImagePath = ouchPath;

                        const scale = readFiniteNumber(p.mascot.scale, 'presentation.pack.mascot.scale', 0.4, 1.4, errors);
                        if (scale !== undefined) mDst.scale = scale;

                        const ox = readFiniteNumber(p.mascot.offsetX, 'presentation.pack.mascot.offsetX', -0.15, 0.15, errors);
                        if (ox !== undefined) mDst.offsetX = ox;

                        const oy = readFiniteNumber(p.mascot.offsetY, 'presentation.pack.mascot.offsetY', -0.15, 0.15, errors);
                        if (oy !== undefined) mDst.offsetY = oy;

                        let rigProvided = false;
                        if (p.mascot.rig !== undefined) {
                            if (!isPlainRecord(p.mascot.rig)) {
                                errors.push('presentation.pack.mascot.rig: expected object');
                            } else {
                                rigProvided = true;
                                checkAllowedKeys(p.mascot.rig, MASCOT_RIG_KEYS, 'presentation.pack.mascot.rig', errors);
                                const readEye = (src: unknown, ep: string, dst: { x: number; y: number; size: number }) => {
                                    if (src === undefined) return;
                                    if (!isPlainRecord(src)) {
                                        errors.push(`${ep}: expected object`);
                                        return;
                                    }
                                    checkAllowedKeys(src, EYE_RIG_KEYS, ep, errors);
                                    const x = readFiniteNumber(src.x, `${ep}.x`, 0, 100, errors);
                                    const y = readFiniteNumber(src.y, `${ep}.y`, 0, 100, errors);
                                    const size = readFiniteNumber(src.size, `${ep}.size`, 1, 60, errors);
                                    if (x !== undefined) dst.x = x;
                                    if (y !== undefined) dst.y = y;
                                    if (size !== undefined) dst.size = size;
                                };
                                const readWidthPart = (src: unknown, wp: string, dst: { x: number; y: number; width: number }) => {
                                    if (src === undefined) return;
                                    if (!isPlainRecord(src)) {
                                        errors.push(`${wp}: expected object`);
                                        return;
                                    }
                                    checkAllowedKeys(src, WIDTH_RIG_KEYS, wp, errors);
                                    const x = readFiniteNumber(src.x, `${wp}.x`, 0, 100, errors);
                                    const y = readFiniteNumber(src.y, `${wp}.y`, 0, 100, errors);
                                    const width = readFiniteNumber(src.width, `${wp}.width`, 1, 60, errors);
                                    if (x !== undefined) dst.x = x;
                                    if (y !== undefined) dst.y = y;
                                    if (width !== undefined) dst.width = width;
                                };
                                readEye(p.mascot.rig.eyeLeft, 'presentation.pack.mascot.rig.eyeLeft', mDst.rig.eyeLeft as { x: number; y: number; size: number });
                                readEye(p.mascot.rig.eyeRight, 'presentation.pack.mascot.rig.eyeRight', mDst.rig.eyeRight as { x: number; y: number; size: number });
                                readWidthPart(p.mascot.rig.mouth, 'presentation.pack.mascot.rig.mouth', mDst.rig.mouth as { x: number; y: number; width: number });
                                readWidthPart(p.mascot.rig.sweat, 'presentation.pack.mascot.rig.sweat', mDst.rig.sweat as { x: number; y: number; width: number });
                            }
                        }

                        const rigged = readBoolean(p.mascot.rigged, 'presentation.pack.mascot.rigged', errors);
                        if (rigged !== undefined) {
                            mDst.rigged = rigged;
                        } else if (mDst.mode === 'custom') {
                            mDst.rigged = rigProvided;
                        } else if (mDst.mode === 'hidden') {
                            mDst.rigged = false;
                        }

                        if (mDst.mode === 'custom' && (!mDst.imagePath || mDst.imagePath === MASCOT_RIG_CONFIG.imagePath && p.mascot.imagePath === undefined)) {
                            errors.push('presentation.pack.mascot: custom mode requires imagePath');
                        }
                    }
                }
            }
        }

        /* ---- 2. card ---- */
        if (presentation.card !== undefined) {
            if (!isPlainRecord(presentation.card)) {
                errors.push('presentation.card: expected object');
            } else {
                const c = presentation.card as unknown as Record<string, unknown>;
                checkAllowedKeys(c, CARD_KEYS, 'presentation.card', errors);

                if (c.back !== undefined) {
                    if (!isPlainRecord(c.back)) {
                        errors.push('presentation.card.back: expected object');
                    } else {
                        checkAllowedKeys(c.back, CARD_BACK_KEYS, 'presentation.card.back', errors);
                        const bDst = resolved.card.back as {
                            mode: CardBackPresentationMode;
                            artworkPath: string | null;
                            crestPath: string | null;
                            showCrest: boolean;
                            showRarityRim: boolean;
                        };
                        const bMode = readEnum(c.back.mode, ['procedural', 'artwork'] as const, 'presentation.card.back.mode', errors);
                        if (bMode !== undefined) bDst.mode = bMode;

                        const artPath = readNullablePath(c.back.artworkPath, 'presentation.card.back.artworkPath', errors);
                        if (artPath !== undefined) bDst.artworkPath = artPath;

                        const crestPath = readNullablePath(c.back.crestPath, 'presentation.card.back.crestPath', errors);
                        if (crestPath !== undefined) bDst.crestPath = crestPath;

                        const showCrest = readBoolean(c.back.showCrest, 'presentation.card.back.showCrest', errors);
                        if (showCrest !== undefined) {
                            bDst.showCrest = showCrest;
                        } else if (bDst.mode === 'artwork') {
                            bDst.showCrest = Boolean(bDst.crestPath);
                        }

                        const showRarityRim = readBoolean(c.back.showRarityRim, 'presentation.card.back.showRarityRim', errors);
                        if (showRarityRim !== undefined) bDst.showRarityRim = showRarityRim;

                        if (bDst.mode === 'artwork' && !bDst.artworkPath) {
                            errors.push('presentation.card.back: artwork mode requires artworkPath');
                        }
                    }
                }

                if (c.frame !== undefined) {
                    if (!isPlainRecord(c.frame)) {
                        errors.push('presentation.card.frame: expected object');
                    } else {
                        checkAllowedKeys(c.frame, CARD_FRAME_KEYS, 'presentation.card.frame', errors);
                        const fDst = resolved.card.frame as {
                            colorOverride: string | null;
                            plaqueColorOverride: string | null;
                            edgeColorOverride: string | null;
                            overlayPath: string | null;
                            applyOverlayToFullArt: boolean;
                        };
                        const co = readNullableColor(c.frame.colorOverride, 'presentation.card.frame.colorOverride', errors, true);
                        if (co !== undefined) fDst.colorOverride = co;

                        const pco = readNullableColor(
                            c.frame.plaqueColorOverride,
                            'presentation.card.frame.plaqueColorOverride',
                            errors,
                            true,
                        );
                        if (pco !== undefined) fDst.plaqueColorOverride = pco;

                        const eco = readNullableColor(
                            c.frame.edgeColorOverride,
                            'presentation.card.frame.edgeColorOverride',
                            errors,
                            true,
                        );
                        if (eco !== undefined) fDst.edgeColorOverride = eco;

                        const ov = readNullablePath(c.frame.overlayPath, 'presentation.card.frame.overlayPath', errors);
                        if (ov !== undefined) fDst.overlayPath = ov;

                        const fullArtOv = readBoolean(
                            c.frame.applyOverlayToFullArt,
                            'presentation.card.frame.applyOverlayToFullArt',
                            errors,
                        );
                        if (fullArtOv !== undefined) fDst.applyOverlayToFullArt = fullArtOv;
                    }
                }
            }
        }

        /* ---- 3. holo ---- */
        if (presentation.holo !== undefined) {
            const hOv = validateHoloOverride(presentation.holo, 'presentation.holo', errors, HOLO_ROOT_KEYS);
            if (hOv) {
                Object.assign(resolved.holo, hOv);
            }
            const rawHolo = presentation.holo as unknown as Record<string, unknown>;
            if (isPlainRecord(rawHolo) && rawHolo.byRarity !== undefined) {
                if (!isPlainRecord(rawHolo.byRarity)) {
                    errors.push('presentation.holo.byRarity: expected object');
                } else {
                    checkAllowedKeys(rawHolo.byRarity, RARITY_KEY_SET, 'presentation.holo.byRarity', errors);
                    for (const rarity of CARD_RARITIES) {
                        if (rawHolo.byRarity[rarity] !== undefined) {
                            const rOv = validateHoloOverride(
                                rawHolo.byRarity[rarity],
                                `presentation.holo.byRarity.${rarity}`,
                                errors,
                                HOLO_OVERRIDE_KEYS,
                            );
                            if (rOv) {
                                (resolved.holo.byRarity as Record<string, Partial<CardHoloOverride>>)[rarity] = rOv;
                            }
                        }
                    }
                }
            }
            if (isPlainRecord(rawHolo) && rawHolo.byRarityVariant !== undefined) {
                if (!isPlainRecord(rawHolo.byRarityVariant)) {
                    errors.push('presentation.holo.byRarityVariant: expected object');
                } else {
                    const rvKeys = Object.getOwnPropertyNames(rawHolo.byRarityVariant);
                    for (let i = 0; i < rvKeys.length; i++) {
                        const key = rvKeys[i];
                        if (FORBIDDEN_KEYS.has(key)) {
                            errors.push(`presentation.holo.byRarityVariant.${key}: forbidden key`);
                            continue;
                        }
                        const parts = key.split(':');
                        if (parts.length !== 2 || !RARITY_KEY_SET.has(parts[0]) || !VARIANT_KEY_SET.has(parts[1])) {
                            errors.push(
                                `presentation.holo.byRarityVariant.${key}: key must match "<rarity>:<variant>"`,
                            );
                            continue;
                        }
                        const rvOv = validateHoloOverride(
                            rawHolo.byRarityVariant[key],
                            `presentation.holo.byRarityVariant.${key}`,
                            errors,
                            HOLO_OVERRIDE_KEYS,
                        );
                        if (rvOv) {
                            (resolved.holo.byRarityVariant as Record<string, Partial<CardHoloOverride>>)[key] = rvOv;
                        }
                    }
                }
            }
        }

        /* ---- 4. effects ---- */
        if (presentation.effects !== undefined) {
            if (!isPlainRecord(presentation.effects)) {
                errors.push('presentation.effects: expected object');
            } else {
                const e = presentation.effects as unknown as Record<string, unknown>;
                checkAllowedKeys(e, EFFECTS_KEYS, 'presentation.effects', errors);

                if (e.ribbon !== undefined) {
                    if (!isPlainRecord(e.ribbon)) errors.push('presentation.effects.ribbon: expected object');
                    else {
                        checkAllowedKeys(e.ribbon, RIBBON_KEYS, 'presentation.effects.ribbon', errors);
                        const en = readBoolean(e.ribbon.enabled, 'presentation.effects.ribbon.enabled', errors);
                        if (en !== undefined) (resolved.effects.ribbon as { enabled: boolean }).enabled = en;
                        const pal = readColorArray(e.ribbon.palette, 'presentation.effects.ribbon.palette', errors, {
                            minLen: 1,
                            maxLen: 16,
                            hex6Only: true,
                        });
                        if (pal !== undefined) (resolved.effects.ribbon as { palette: readonly string[] }).palette = pal;
                    }
                }

                if (e.confetti !== undefined) {
                    if (!isPlainRecord(e.confetti)) errors.push('presentation.effects.confetti: expected object');
                    else {
                        checkAllowedKeys(e.confetti, CONFETTI_KEYS, 'presentation.effects.confetti', errors);
                        const en = readBoolean(e.confetti.enabled, 'presentation.effects.confetti.enabled', errors);
                        if (en !== undefined) (resolved.effects.confetti as { enabled: boolean }).enabled = en;
                        const nPal = readColorArray(
                            e.confetti.normalPalette,
                            'presentation.effects.confetti.normalPalette',
                            errors,
                            { minLen: 1, maxLen: 16, hex6Only: true },
                        );
                        if (nPal !== undefined) (resolved.effects.confetti as { normalPalette: readonly string[] }).normalPalette = nPal;
                        const gPal = readColorArray(
                            e.confetti.godPalette,
                            'presentation.effects.confetti.godPalette',
                            errors,
                            { minLen: 1, maxLen: 16, hex6Only: true },
                        );
                        if (gPal !== undefined) (resolved.effects.confetti as { godPalette: readonly string[] }).godPalette = gPal;
                        const cs = readFiniteNumber(e.confetti.countScale, 'presentation.effects.confetti.countScale', 0, 1, errors);
                        if (cs !== undefined) (resolved.effects.confetti as { countScale: number }).countScale = cs;
                    }
                }

                if (e.sparks !== undefined) {
                    if (!isPlainRecord(e.sparks)) errors.push('presentation.effects.sparks: expected object');
                    else {
                        checkAllowedKeys(e.sparks, SPARKS_KEYS, 'presentation.effects.sparks', errors);
                        const en = readBoolean(e.sparks.enabled, 'presentation.effects.sparks.enabled', errors);
                        if (en !== undefined) (resolved.effects.sparks as { enabled: boolean }).enabled = en;
                        if (e.sparks.palette === null) {
                            (resolved.effects.sparks as { palette: readonly string[] | null }).palette = null;
                        } else {
                            const pal = readColorArray(e.sparks.palette, 'presentation.effects.sparks.palette', errors, {
                                minLen: 1,
                                maxLen: 16,
                                hex6Only: true,
                            });
                            if (pal !== undefined) (resolved.effects.sparks as { palette: readonly string[] | null }).palette = pal;
                        }
                        const cs = readFiniteNumber(e.sparks.countScale, 'presentation.effects.sparks.countScale', 0, 1, errors);
                        if (cs !== undefined) (resolved.effects.sparks as { countScale: number }).countScale = cs;
                    }
                }

                if (e.shockwave !== undefined) {
                    if (!isPlainRecord(e.shockwave)) errors.push('presentation.effects.shockwave: expected object');
                    else {
                        checkAllowedKeys(e.shockwave, SHOCKWAVE_KEYS, 'presentation.effects.shockwave', errors);
                        const en = readBoolean(e.shockwave.enabled, 'presentation.effects.shockwave.enabled', errors);
                        if (en !== undefined) (resolved.effects.shockwave as { enabled: boolean }).enabled = en;
                        const co = readNullableColor(
                            e.shockwave.colorOverride,
                            'presentation.effects.shockwave.colorOverride',
                            errors,
                            true,
                        );
                        if (co !== undefined) (resolved.effects.shockwave as { colorOverride: string | null }).colorOverride = co;
                        const inten = readFiniteNumber(e.shockwave.intensity, 'presentation.effects.shockwave.intensity', 0, 2, errors);
                        if (inten !== undefined) (resolved.effects.shockwave as { intensity: number }).intensity = inten;
                    }
                }

                if (e.stageShake !== undefined) {
                    if (!isPlainRecord(e.stageShake)) errors.push('presentation.effects.stageShake: expected object');
                    else {
                        checkAllowedKeys(e.stageShake, STAGE_SHAKE_KEYS, 'presentation.effects.stageShake', errors);
                        const en = readBoolean(e.stageShake.enabled, 'presentation.effects.stageShake.enabled', errors);
                        if (en !== undefined) (resolved.effects.stageShake as { enabled: boolean }).enabled = en;
                        const amp = readFiniteNumber(
                            e.stageShake.amplitudeScale,
                            'presentation.effects.stageShake.amplitudeScale',
                            0,
                            2,
                            errors,
                        );
                        if (amp !== undefined) (resolved.effects.stageShake as { amplitudeScale: number }).amplitudeScale = amp;
                    }
                }

                if (e.stageFlash !== undefined) {
                    if (!isPlainRecord(e.stageFlash)) errors.push('presentation.effects.stageFlash: expected object');
                    else {
                        checkAllowedKeys(e.stageFlash, STAGE_FLASH_KEYS, 'presentation.effects.stageFlash', errors);
                        const en = readBoolean(e.stageFlash.enabled, 'presentation.effects.stageFlash.enabled', errors);
                        if (en !== undefined) (resolved.effects.stageFlash as { enabled: boolean }).enabled = en;
                        const inten = readFiniteNumber(e.stageFlash.intensity, 'presentation.effects.stageFlash.intensity', 0, 2, errors);
                        if (inten !== undefined) (resolved.effects.stageFlash as { intensity: number }).intensity = inten;
                        const uc = readNullableColor(e.stageFlash.ultraColor, 'presentation.effects.stageFlash.ultraColor', errors, true);
                        if (uc !== undefined) (resolved.effects.stageFlash as { ultraColor: string | null }).ultraColor = uc;
                        const sc = readNullableColor(e.stageFlash.secretColor, 'presentation.effects.stageFlash.secretColor', errors, true);
                        if (sc !== undefined) (resolved.effects.stageFlash as { secretColor: string | null }).secretColor = sc;
                    }
                }

                if (e.packAura !== undefined) {
                    if (!isPlainRecord(e.packAura)) errors.push('presentation.effects.packAura: expected object');
                    else {
                        checkAllowedKeys(e.packAura, PACK_AURA_KEYS, 'presentation.effects.packAura', errors);
                        const en = readBoolean(e.packAura.enabled, 'presentation.effects.packAura.enabled', errors);
                        if (en !== undefined) (resolved.effects.packAura as { enabled: boolean }).enabled = en;
                        const gc = readNullableColor(e.packAura.godColor, 'presentation.effects.packAura.godColor', errors, false);
                        if (gc !== undefined && gc !== null) (resolved.effects.packAura as { godColor: string }).godColor = gc;
                        if (e.packAura.peekColors !== undefined) {
                            if (!isPlainRecord(e.packAura.peekColors)) {
                                errors.push('presentation.effects.packAura.peekColors: expected object');
                            } else {
                                checkAllowedKeys(e.packAura.peekColors, RARITY_KEY_SET, 'presentation.effects.packAura.peekColors', errors);
                                for (const r of CARD_RARITIES) {
                                    const col = readColor(
                                        e.packAura.peekColors[r],
                                        `presentation.effects.packAura.peekColors.${r}`,
                                        errors,
                                        false,
                                    );
                                    if (col !== undefined) resolved.effects.packAura.peekColors[r] = col;
                                }
                            }
                        }
                    }
                }

                if (e.rarityBanner !== undefined) {
                    if (!isPlainRecord(e.rarityBanner)) errors.push('presentation.effects.rarityBanner: expected object');
                    else {
                        checkAllowedKeys(e.rarityBanner, RARITY_BANNER_EFF_KEYS, 'presentation.effects.rarityBanner', errors);
                        const en = readBoolean(e.rarityBanner.enabled, 'presentation.effects.rarityBanner.enabled', errors);
                        if (en !== undefined) (resolved.effects.rarityBanner as { enabled: boolean }).enabled = en;
                    }
                }

                if (e.cardAura !== undefined) {
                    if (!isPlainRecord(e.cardAura)) errors.push('presentation.effects.cardAura: expected object');
                    else {
                        checkAllowedKeys(e.cardAura, CARD_AURA_KEYS, 'presentation.effects.cardAura', errors);
                        const en = readBoolean(e.cardAura.enabled, 'presentation.effects.cardAura.enabled', errors);
                        if (en !== undefined) (resolved.effects.cardAura as { enabled: boolean }).enabled = en;
                        const inten = readFiniteNumber(e.cardAura.intensity, 'presentation.effects.cardAura.intensity', 0, 2, errors);
                        if (inten !== undefined) (resolved.effects.cardAura as { intensity: number }).intensity = inten;
                    }
                }
            }
        }

        /* ---- 5. audio ---- */
        if (presentation.audio !== undefined) {
            if (!isPlainRecord(presentation.audio)) {
                errors.push('presentation.audio: expected object');
            } else {
                const a = presentation.audio as unknown as Record<string, unknown>;
                checkAllowedKeys(a, AUDIO_KEYS, 'presentation.audio', errors);
                const en = readBoolean(a.enabled, 'presentation.audio.enabled', errors);
                if (en !== undefined) (resolved.audio as { enabled: boolean }).enabled = en;
                const im = readBoolean(a.initialMuted, 'presentation.audio.initialMuted', errors);
                if (im !== undefined) (resolved.audio as { initialMuted: boolean }).initialMuted = im;
                const mv = readFiniteNumber(a.masterVolume, 'presentation.audio.masterVolume', 0, 1, errors);
                if (mv !== undefined) (resolved.audio as { masterVolume: number }).masterVolume = mv;
                if (a.events !== undefined) {
                    if (!isPlainRecord(a.events)) {
                        errors.push('presentation.audio.events: expected object');
                    } else {
                        checkAllowedKeys(a.events, SFX_EVENT_KEYS, 'presentation.audio.events', errors);
                        for (let i = 0; i < ALL_SFX_EVENT_NAMES.length; i++) {
                            const evName = ALL_SFX_EVENT_NAMES[i];
                            const val = readBoolean(a.events[evName], `presentation.audio.events.${evName}`, errors);
                            if (val !== undefined) resolved.audio.events[evName] = val;
                        }
                    }
                }
            }
        }

        /* ---- 6. motion ---- */
        if (presentation.motion !== undefined) {
            if (!isPlainRecord(presentation.motion)) {
                errors.push('presentation.motion: expected object');
            } else {
                const m = presentation.motion as unknown as Record<string, unknown>;
                checkAllowedKeys(m, MOTION_KEYS, 'presentation.motion', errors);
                const ts = readFiniteNumber(m.timeScale, 'presentation.motion.timeScale', 0.05, 4, errors);
                if (ts !== undefined) (resolved.motion as { timeScale: number }).timeScale = ts;
                const rm = readBoolean(m.reducedMotion, 'presentation.motion.reducedMotion', errors);
                if (rm !== undefined) {
                    (resolved.motion as { reducedMotion: boolean }).reducedMotion = rm;
                    (resolved.motion as { reducedMotionExplicit: boolean }).reducedMotionExplicit = true;
                }
            }
        }

        /* ---- 7. interaction ---- */
        if (presentation.interaction !== undefined) {
            if (!isPlainRecord(presentation.interaction)) {
                errors.push('presentation.interaction: expected object');
            } else {
                const it = presentation.interaction as unknown as Record<string, unknown>;
                checkAllowedKeys(it, INTERACTION_KEYS, 'presentation.interaction', errors);
                const tm = readEnum(it.tearMode, ['drag', 'tap-to-open'] as const, 'presentation.interaction.tearMode', errors);
                if (tm !== undefined) (resolved.interaction as { tearMode: TearInteractionMode }).tearMode = tm;
                const ar = readEnum(it.autoReveal, ['common-none', 'none', 'all'] as const, 'presentation.interaction.autoReveal', errors);
                if (ar !== undefined) (resolved.interaction as { autoReveal: AutoRevealMode }).autoReveal = ar;

                const boolKeys = [
                    'allowRevealAll',
                    'allowSwipeReveal',
                    'allowZoom',
                    'allowShake',
                    'allowPointerShake',
                    'allowAwakeningEffect',
                ] as const;
                for (const bk of boolKeys) {
                    const bv = readBoolean(it[bk], `presentation.interaction.${bk}`, errors);
                    if (bv !== undefined) (resolved.interaction as Record<string, unknown>)[bk] = bv;
                }
            }
        }

        /* ---- 8. hud ---- */
        if (presentation.hud !== undefined) {
            if (!isPlainRecord(presentation.hud)) {
                errors.push('presentation.hud: expected object');
            } else {
                const h = presentation.hud as unknown as Record<string, unknown>;
                checkAllowedKeys(h, HUD_KEYS, 'presentation.hud', errors);

                const sdh = readBoolean(h.showDefaultHud, 'presentation.hud.showDefaultHud', errors);
                if (sdh !== undefined) (resolved.hud as { showDefaultHud: boolean }).showDefaultHud = sdh;

                const fss = readFiniteNumber(h.fontSizeScale, 'presentation.hud.fontSizeScale', 0.7, 1.5, errors);
                if (fss !== undefined) (resolved.hud as { fontSizeScale: number }).fontSizeScale = fss;

                const br = readFiniteNumber(h.buttonRadius, 'presentation.hud.buttonRadius', 0, 32, errors);
                if (br !== undefined) (resolved.hud as { buttonRadius: number }).buttonRadius = br;

                if (h.buttons !== undefined) {
                    if (!isPlainRecord(h.buttons)) errors.push('presentation.hud.buttons: expected object');
                    else {
                        checkAllowedKeys(h.buttons, HUD_BUTTONS_KEYS, 'presentation.hud.buttons', errors);
                        for (const k of HUD_BUTTONS_KEYS) {
                            const bv = readBoolean(h.buttons[k], `presentation.hud.buttons.${k}`, errors);
                            if (bv !== undefined) (resolved.hud.buttons as Record<string, boolean>)[k] = bv;
                        }
                    }
                }

                if (h.copy !== undefined) {
                    if (!isPlainRecord(h.copy)) errors.push('presentation.hud.copy: expected object');
                    else {
                        checkAllowedKeys(h.copy, HUD_COPY_KEYS, 'presentation.hud.copy', errors);
                        for (const k of HUD_COPY_KEYS) {
                            if (k === 'peekRarityLabels') continue;
                            const sv = readStringAllowEmpty(h.copy[k], `presentation.hud.copy.${k}`, 160, errors);
                            if (sv !== undefined) (resolved.hud.copy as Record<string, unknown>)[k] = sv;
                        }
                        if (h.copy.peekRarityLabels !== undefined) {
                            if (!isPlainRecord(h.copy.peekRarityLabels)) {
                                errors.push('presentation.hud.copy.peekRarityLabels: expected object');
                            } else {
                                checkAllowedKeys(
                                    h.copy.peekRarityLabels,
                                    RARITY_KEY_SET,
                                    'presentation.hud.copy.peekRarityLabels',
                                    errors,
                                );
                                for (const r of CARD_RARITIES) {
                                    const sv = readStringAllowEmpty(
                                        h.copy.peekRarityLabels[r],
                                        `presentation.hud.copy.peekRarityLabels.${r}`,
                                        48,
                                        errors,
                                    );
                                    if (sv !== undefined) resolved.hud.copy.peekRarityLabels[r] = sv;
                                }
                            }
                        }
                    }
                }

                if (h.colors !== undefined) {
                    if (!isPlainRecord(h.colors)) errors.push('presentation.hud.colors: expected object');
                    else {
                        checkAllowedKeys(h.colors, HUD_COLORS_KEYS, 'presentation.hud.colors', errors);
                        for (const k of HUD_COLORS_KEYS) {
                            const cv = readColor(h.colors[k], `presentation.hud.colors.${k}`, errors, false);
                            if (cv !== undefined) (resolved.hud.colors as Record<string, string>)[k] = cv;
                        }
                    }
                }

                if (h.banner !== undefined) {
                    if (!isPlainRecord(h.banner)) errors.push('presentation.hud.banner: expected object');
                    else {
                        checkAllowedKeys(h.banner, HUD_BANNER_KEYS, 'presentation.hud.banner', errors);
                        const strFields = [
                            'ultraKicker',
                            'ultraTitleTemplate',
                            'secretKicker',
                            'secretTitleTemplate',
                            'godKicker',
                            'godAllHighTitle',
                            'godMixedTitle',
                        ] as const;
                        for (const sf of strFields) {
                            const sv = readStringAllowEmpty(h.banner[sf], `presentation.hud.banner.${sf}`, 160, errors);
                            if (sv !== undefined) (resolved.hud.banner as Record<string, unknown>)[sf] = sv;
                        }
                        const dMs = readFiniteNumber(h.banner.durationMs, 'presentation.hud.banner.durationMs', 200, 15000, errors);
                        if (dMs !== undefined) (resolved.hud.banner as { durationMs: number }).durationMs = dMs;
                        const gdMs = readFiniteNumber(h.banner.godDurationMs, 'presentation.hud.banner.godDurationMs', 200, 15000, errors);
                        if (gdMs !== undefined) (resolved.hud.banner as { godDurationMs: number }).godDurationMs = gdMs;

                        const bgCol = readColor(h.banner.backgroundColor, 'presentation.hud.banner.backgroundColor', errors, false);
                        if (bgCol !== undefined) (resolved.hud.banner as { backgroundColor: string }).backgroundColor = bgCol;
                        const txtCol = readColor(h.banner.textColor, 'presentation.hud.banner.textColor', errors, false);
                        if (txtCol !== undefined) (resolved.hud.banner as { textColor: string }).textColor = txtCol;
                        const kCol = readColor(h.banner.kickerColor, 'presentation.hud.banner.kickerColor', errors, false);
                        if (kCol !== undefined) (resolved.hud.banner as { kickerColor: string }).kickerColor = kCol;

                        if (h.banner.variantLabels !== undefined) {
                            if (!isPlainRecord(h.banner.variantLabels)) {
                                errors.push('presentation.hud.banner.variantLabels: expected object');
                            } else {
                                checkAllowedKeys(
                                    h.banner.variantLabels,
                                    VARIANT_KEY_SET,
                                    'presentation.hud.banner.variantLabels',
                                    errors,
                                );
                                for (const v of CARD_FOIL_VARIANTS) {
                                    const sv = readStringAllowEmpty(
                                        h.banner.variantLabels[v],
                                        `presentation.hud.banner.variantLabels.${v}`,
                                        32,
                                        errors,
                                    );
                                    if (sv !== undefined) resolved.hud.banner.variantLabels[v] = sv;
                                }
                            }
                        }
                    }
                }

                if (h.stage !== undefined) {
                    if (!isPlainRecord(h.stage)) errors.push('presentation.hud.stage: expected object');
                    else {
                        checkAllowedKeys(h.stage, HUD_STAGE_KEYS, 'presentation.hud.stage', errors);
                        const tc = readColor(h.stage.backgroundTopColor, 'presentation.hud.stage.backgroundTopColor', errors, true);
                        if (tc !== undefined) (resolved.hud.stage as { backgroundTopColor: string }).backgroundTopColor = tc;
                        const bc = readColor(
                            h.stage.backgroundBottomColor,
                            'presentation.hud.stage.backgroundBottomColor',
                            errors,
                            true,
                        );
                        if (bc !== undefined) (resolved.hud.stage as { backgroundBottomColor: string }).backgroundBottomColor = bc;
                        const bip = readNullablePath(h.stage.backgroundImagePath, 'presentation.hud.stage.backgroundImagePath', errors);
                        if (bip !== undefined) (resolved.hud.stage as { backgroundImagePath: string | null }).backgroundImagePath = bip;
                        const bf = readEnum(h.stage.backgroundFit, ['cover', 'stretch'] as const, 'presentation.hud.stage.backgroundFit', errors);
                        if (bf !== undefined) (resolved.hud.stage as { backgroundFit: ArtworkFitMode }).backgroundFit = bf;
                    }
                }
            }
        }
    }

    /* ---- Legacy Top-Level Option Precedence ---- */
    if (legacy.audioEnabled !== undefined) {
        if (typeof legacy.audioEnabled !== 'boolean') {
            errors.push('audioEnabled: expected boolean');
        } else {
            (resolved.audio as { enabled: boolean }).enabled = legacy.audioEnabled;
        }
    }
    if (legacy.initialMuted !== undefined) {
        if (typeof legacy.initialMuted !== 'boolean') {
            errors.push('initialMuted: expected boolean');
        } else {
            (resolved.audio as { initialMuted: boolean }).initialMuted = legacy.initialMuted;
        }
    }
    if (legacy.masterVolume !== undefined) {
        const mv = readFiniteNumber(legacy.masterVolume, 'masterVolume', 0, 1, errors);
        if (mv !== undefined) {
            (resolved.audio as { masterVolume: number }).masterVolume = mv;
        }
    }
    if (legacy.reducedMotion !== undefined) {
        if (typeof legacy.reducedMotion !== 'boolean') {
            errors.push('reducedMotion: expected boolean');
        } else {
            (resolved.motion as { reducedMotion: boolean }).reducedMotion = legacy.reducedMotion;
            (resolved.motion as { reducedMotionExplicit: boolean }).reducedMotionExplicit = true;
        }
    } else if (!resolved.motion.reducedMotionExplicit && legacy.systemReducedMotion !== undefined) {
        (resolved.motion as { reducedMotion: boolean }).reducedMotion = Boolean(legacy.systemReducedMotion);
    }
    if (legacy.showDefaultHud !== undefined) {
        if (typeof legacy.showDefaultHud !== 'boolean') {
            errors.push('showDefaultHud: expected boolean');
        } else {
            (resolved.hud as { showDefaultHud: boolean }).showDefaultHud = legacy.showDefaultHud;
        }
    }

    if (errors.length > 0) {
        return {
            ok: false,
            error: {
                code: 'INVALID_CONFIG',
                phase: 'initialize',
                field: errors[0].split(':')[0],
                message: errors[0],
                details: errors,
            },
        };
    }

    return { ok: true, config: resolved };
}
