/**
 * Verdant Relic — Original Procedural Demo Theme & Assets (MIT / Programmatic Canvas Art).
 *
 * Demonstrates complete host customization of `PrismPackOpeningComponent`:
 * - Custom pack foil front/back/top-seal/bottom-seal artwork & custom vector-like logo
 * - Custom mascot rig (custom eyes/mouth/ouch + unrigged/hidden variants)
 * - Custom 5-card catalog (full-art secret, rigged ultra, unrigged rare, prism foil variant, duplicate common)
 * - Custom card back artwork, custom crest, frame overlay, and gold-emerald 5-stop holo palette
 * - Custom ribbon/confetti/spark/shockwave/stage-flash/pack-aura/banner colors & HUD theme
 * - Custom `ProceduralAudioInterface` sink with call telemetry
 *
 * Notice: All artwork is generated 100% procedurally via HTML5 Canvas 2D at runtime.
 */

import { ImageAsset, Texture2D } from 'cc';
import type {
    AudioTelemetry,
    ProceduralAudioInterface,
    SfxEventName,
} from '../core/audio/AudioEventTypes';
import type { CardDefinition, CardRarity } from '../core/card/CardData';
import {
    MINIMAL_OPENING_PRESENTATION,
    type OpeningPresentationConfig,
} from '../core/opening/OpeningPresentationConfig';
import type { CardDefinitionProvider, PackOpeningRequest } from '../core/opening/PackOpeningTypes';
import type { PackTheme } from '../core/pack/PackThemeData';

export { MINIMAL_OPENING_PRESENTATION };

function makeCanvasTexture(
    width: number,
    height: number,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): Texture2D {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    draw(ctx, width, height);
    const tex = new Texture2D();
    tex.image = new ImageAsset(canvas);
    tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
    tex.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
    return tex;
}

export interface VerdantRelicAssetBundle {
    readonly textures: Record<string, Texture2D>;
    dispose(): void;
}

export const VERDANT_THEMES: readonly PackTheme[] = [
    {
        name: 'VERDANT RELIC',
        code: 'VERDANT-01',
        color: '#1b6e4a',
        highlight: '#8ef5b3',
        shadow: '#062619',
    },
    {
        name: 'AMBER GROVE',
        code: 'AMBER-02',
        color: '#9c6b1c',
        highlight: '#ffe07d',
        shadow: '#2b1a05',
    },
];

function buildVerdantCardDef(opts: {
    id: string;
    name: string;
    tag: string;
    trait: string;
    serial: string;
    rarity: CardRarity;
    rarityMark: string;
    rarityLabel: string;
    frameTop: string;
    frameBottom: string;
    edgeColor: string;
    textColor: string;
    resourcePath: string;
    rigged: boolean;
    fullArtResourcePath?: string;
    eyeLeft?: { x: number; y: number; size: number };
    eyeRight?: { x: number; y: number; size: number };
    mouth?: { x: number; y: number; width: number };
}): CardDefinition {
    return {
        id: opts.id,
        name: opts.name,
        tag: opts.tag,
        trait: opts.trait,
        serial: opts.serial,
        rarity: opts.rarity,
        rarityMark: opts.rarityMark,
        rarityLabel: opts.rarityLabel,
        frameBg: `linear-gradient(150deg, ${opts.frameTop}, ${opts.frameBottom})`,
        plaqueBg: `linear-gradient(180deg, ${opts.frameTop}, ${opts.frameBottom})`,
        edgeColor: opts.edgeColor,
        textColor: opts.textColor,
        windowBg: `linear-gradient(175deg, ${opts.frameTop}, ${opts.frameBottom})`,
        frameGradient: {
            angleDeg: 150,
            stops: [
                { offset: 0, color: opts.frameTop },
                { offset: 1, color: opts.frameBottom },
            ],
        },
        plaqueGradient: {
            angleDeg: 180,
            stops: [
                { offset: 0, color: opts.frameTop },
                { offset: 1, color: opts.frameBottom },
            ],
        },
        windowLinearGradient: {
            angleDeg: 175,
            stops: [
                { offset: 0, color: opts.frameTop },
                { offset: 1, color: opts.frameBottom },
            ],
        },
        windowRadialLayers: [
            {
                centerXRatio: 0.5,
                centerYRatio: 0.42,
                radiusXRatio: 0.72,
                radiusYRatio: 0.58,
                stops: [
                    { offset: 0, color: 'rgba(243, 209, 107, 0.42)' },
                    { offset: 1, color: 'rgba(243, 209, 107, 0)' },
                ],
            },
        ],
        fullArtImage: opts.fullArtResourcePath,
        fullArtResourcePath: opts.fullArtResourcePath,
        character: {
            resourcePath: opts.resourcePath,
            image: opts.resourcePath,
            rigged: opts.rigged,
            eyeLeft: opts.eyeLeft,
            eyeRight: opts.eyeRight,
            mouth: opts.mouth,
        },
    };
}

export const VERDANT_RELIC_CARDS: readonly CardDefinition[] = [
    buildVerdantCardDef({
        id: 'verdant-warden-full',
        name: 'Sylvan Warden',
        tag: 'VRD-001',
        trait: '古树圣域守护者 · 全画秘藏',
        serial: '001/050',
        rarity: 'secret',
        rarityMark: '✦✦✦',
        rarityLabel: 'SECRET RARE',
        frameTop: '#1b593c',
        frameBottom: '#0a2419',
        edgeColor: '#f3d16b',
        textColor: '#fff8de',
        resourcePath: 'verdant/cards/warden-full',
        fullArtResourcePath: 'verdant/cards/warden-full',
        rigged: false,
    }),
    buildVerdantCardDef({
        id: 'verdant-sylph-rigged',
        name: 'Emerald Sylph',
        tag: 'VRD-002',
        trait: '苔息灵精 · 会眨眼注视',
        serial: '012/050',
        rarity: 'ultra',
        rarityMark: '★★★',
        rarityLabel: 'ULTRA RARE',
        frameTop: '#226b49',
        frameBottom: '#0c2b1d',
        edgeColor: '#ffd96e',
        textColor: '#f4fff4',
        resourcePath: 'verdant/cards/sylph-rigged',
        rigged: true,
        eyeLeft: { x: 42.5, y: 45.0, size: 6.5 },
        eyeRight: { x: 57.5, y: 45.0, size: 6.5 },
        mouth: { x: 50.0, y: 58.0, width: 7.5 },
    }),
    buildVerdantCardDef({
        id: 'verdant-moss-golem',
        name: 'Runic Moss Golem',
        tag: 'VRD-003',
        trait: '静态符石构装体 · 非骨骼立绘',
        serial: '024/050',
        rarity: 'rare',
        rarityMark: '◆◆',
        rarityLabel: 'RARE',
        frameTop: '#2b4d3e',
        frameBottom: '#11241c',
        edgeColor: '#86d9a7',
        textColor: '#e8fff1',
        resourcePath: 'verdant/cards/moss-golem',
        rigged: false,
    }),
    buildVerdantCardDef({
        id: 'verdant-spore-prism',
        name: 'Gilded Sporeling',
        tag: 'VRD-004',
        trait: '琥珀孢子 · 棱镜星尘闪膜',
        serial: '033/050',
        rarity: 'holo',
        rarityMark: '◆◆◆',
        rarityLabel: 'HOLO RARE',
        frameTop: '#3c5922',
        frameBottom: '#16260b',
        edgeColor: '#d4f279',
        textColor: '#f8ffe0',
        resourcePath: 'verdant/cards/spore-prism',
        rigged: false,
    }),
    buildVerdantCardDef({
        id: 'verdant-acorn-common',
        name: 'Acorn Sprout',
        tag: 'VRD-005',
        trait: '林间橡果灵 · 基础圣物卡',
        serial: '045/050',
        rarity: 'common',
        rarityMark: '◆',
        rarityLabel: 'COMMON',
        frameTop: '#2c3e35',
        frameBottom: '#141f19',
        edgeColor: '#8fa899',
        textColor: '#e4f0e8',
        resourcePath: 'verdant/cards/acorn-common',
        rigged: false,
    }),
];

export const VERDANT_RELIC_CATALOG: CardDefinitionProvider = {
    findCardById(id: string): CardDefinition | undefined {
        return VERDANT_RELIC_CARDS.find((c) => c.id === id);
    },
};

export function createVerdantPackRequest(packId = 'verdant-demo-001'): PackOpeningRequest {
    return {
        packId,
        themeId: 'VERDANT-01',
        isGodPack: false,
        playAwakening: false,
        cards: [
            { cardId: 'verdant-acorn-common', variant: 'none' },
            { cardId: 'verdant-moss-golem', variant: 'none' },
            { cardId: 'verdant-spore-prism', variant: 'prism' },
            { cardId: 'verdant-sylph-rigged', variant: 'reverse' },
            { cardId: 'verdant-warden-full', variant: 'prism' },
        ],
    };
}

export function createVerdantAssetBundle(): VerdantRelicAssetBundle {
    const packFront = makeCanvasTexture(400, 600, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#0a2b1c');
        g.addColorStop(0.42, '#1d6b48');
        g.addColorStop(0.75, '#134d34');
        g.addColorStop(1, '#071b12');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);

        const glow = ctx.createRadialGradient(w * 0.5, h * 0.45, 24, w * 0.5, h * 0.45, w * 0.48);
        glow.addColorStop(0, 'rgba(246, 212, 102, 0.36)');
        glow.addColorStop(0.5, 'rgba(112, 245, 168, 0.16)');
        glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = 'rgba(243, 209, 107, 0.72)';
        ctx.lineWidth = 4;
        ctx.strokeRect(26, 78, w - 52, h - 156);
        ctx.strokeStyle = 'rgba(154, 247, 186, 0.38)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(36, 88, w - 72, h - 176);

        // Botanical diamond seal center
        ctx.save();
        ctx.translate(w * 0.5, h * 0.48);
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = 'rgba(243, 209, 107, 0.55)';
        ctx.lineWidth = 3;
        ctx.strokeRect(-92, -92, 184, 184);
        ctx.restore();
    });

    const packBack = makeCanvasTexture(400, 600, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#092217');
        g.addColorStop(0.5, '#13422c');
        g.addColorStop(1, '#06160f');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = 'rgba(243, 209, 107, 0.45)';
        ctx.lineWidth = 2;
        for (let r = 46; r <= 146; r += 25) {
            ctx.beginPath();
            ctx.arc(w * 0.5, h * 0.5, r, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.fillStyle = '#f3d16b';
        ctx.font = '700 20px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('VERDANT RELIC ARCHIVE', w * 0.5, h * 0.8);
    });

    const drawSealBand = (ctx: CanvasRenderingContext2D, w: number, h: number, flipChevrons: boolean): void => {
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, '#805b1b');
        g.addColorStop(0.5, '#f0cc69');
        g.addColorStop(1, '#7a5618');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(10, 32, 22, 0.36)';
        for (let x = 0; x < w; x += 8) {
            ctx.fillRect(x, 0, 3, h);
        }
        ctx.fillStyle = '#0e291c';
        ctx.fillRect(0, flipChevrons ? 0 : h - 6, w, 6);
    };
    const packTopSeal = makeCanvasTexture(400, 88, (ctx, w, h) => drawSealBand(ctx, w, h, false));
    const packBottomSeal = makeCanvasTexture(400, 88, (ctx, w, h) => drawSealBand(ctx, w, h, true));

    const packLogo = makeCanvasTexture(320, 104, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(7, 24, 16, 0.72)';
        ctx.strokeStyle = '#f3d16b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(12, 12, w - 24, h - 24, 16);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff3c4';
        ctx.font = '900 32px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('VERDANT', w * 0.5, h * 0.44);
        ctx.fillStyle = '#8ff5b6';
        ctx.font = '700 13px system-ui, sans-serif';
        ctx.fillText('RELIC SANCTUARY', w * 0.5, h * 0.73);
    });

    const drawSpiritMascot = (ouch: boolean) =>
        makeCanvasTexture(256, 256, (ctx, w, h) => {
            ctx.clearRect(0, 0, w, h);
            const g = ctx.createRadialGradient(w * 0.5, h * 0.45, 16, w * 0.5, h * 0.52, 92);
            g.addColorStop(0, ouch ? '#ffe896' : '#aefad0');
            g.addColorStop(0.65, ouch ? '#369e6a' : '#268a58');
            g.addColorStop(1, '#0f472c');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(w * 0.5, h * 0.54, 78, 0, Math.PI * 2);
            ctx.fill();
            // Leaf crown
            ctx.fillStyle = '#f3d16b';
            ctx.beginPath();
            ctx.moveTo(w * 0.5, 22);
            ctx.quadraticCurveTo(w * 0.64, 50, w * 0.5, 68);
            ctx.quadraticCurveTo(w * 0.36, 50, w * 0.5, 22);
            ctx.fill();
            ctx.strokeStyle = '#e7ffef';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(w * 0.5, h * 0.54, 78, 0, Math.PI * 2);
            ctx.stroke();
            if (ouch) {
                // Wide surprised blush accents (eyes/mouth drawn or overlaid)
                ctx.fillStyle = 'rgba(255, 120, 120, 0.45)';
                ctx.beginPath();
                ctx.arc(w * 0.34, h * 0.58, 12, 0, Math.PI * 2);
                ctx.arc(w * 0.66, h * 0.58, 12, 0, Math.PI * 2);
                ctx.fill();
            }
        });

    const cardBack = makeCanvasTexture(400, 560, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#072417');
        g.addColorStop(0.5, '#144d33');
        g.addColorStop(1, '#061a11');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#d4b259';
        ctx.lineWidth = 6;
        ctx.strokeRect(20, 20, w - 40, h - 40);
        ctx.strokeStyle = 'rgba(130, 238, 174, 0.4)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.5, 118, 0, Math.PI * 2);
        ctx.stroke();
    });

    const cardCrest = makeCanvasTexture(160, 160, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(12, 40, 27, 0.85)';
        ctx.strokeStyle = '#f3d16b';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.5, 62, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#8ef5b3';
        ctx.beginPath();
        ctx.moveTo(w * 0.5, 32);
        ctx.lineTo(w * 0.68, h * 0.5);
        ctx.lineTo(w * 0.5, h - 32);
        ctx.lineTo(w * 0.32, h * 0.5);
        ctx.closePath();
        ctx.fill();
    });

    const cardFrameOverlay = makeCanvasTexture(400, 560, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.strokeStyle = '#f5d778';
        ctx.lineWidth = 4;
        const c = 34;
        const m = 14;
        // 4 ornamental corner brackets leaving center transparent
        const drawCorner = (x: number, y: number, dx: number, dy: number) => {
            ctx.beginPath();
            ctx.moveTo(x + dx * c, y);
            ctx.lineTo(x, y);
            ctx.lineTo(x, y + dy * c);
            ctx.stroke();
        };
        drawCorner(m, m, 1, 1);
        drawCorner(w - m, m, -1, 1);
        drawCorner(m, h - m, 1, -1);
        drawCorner(w - m, h - m, -1, -1);
    });

    const stageBackdrop = makeCanvasTexture(512, 512, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#072216');
        g.addColorStop(0.55, '#0b3020');
        g.addColorStop(1, '#04100b');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        const halo = ctx.createRadialGradient(w * 0.5, h * 0.34, 18, w * 0.5, h * 0.34, 240);
        halo.addColorStop(0, 'rgba(130, 242, 174, 0.30)');
        halo.addColorStop(0.55, 'rgba(243, 209, 107, 0.12)');
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, w, h);
    });

    const makeCardArt = (bgA: string, bgB: string, accent: string, label: string, fullArt: boolean) =>
        makeCanvasTexture(fullArt ? 400 : 256, fullArt ? 560 : 256, (ctx, w, h) => {
            if (fullArt) {
                const g = ctx.createLinearGradient(0, 0, w, h);
                g.addColorStop(0, bgA);
                g.addColorStop(1, bgB);
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, w, h);
                ctx.strokeStyle = accent;
                ctx.lineWidth = 6;
                ctx.strokeRect(18, 18, w - 36, h - 36);
            } else {
                ctx.clearRect(0, 0, w, h);
            }
            const orb = ctx.createRadialGradient(w * 0.5, h * 0.45, 10, w * 0.5, h * 0.45, Math.min(w, h) * 0.38);
            orb.addColorStop(0, accent);
            orb.addColorStop(0.6, bgA);
            orb.addColorStop(1, bgB);
            ctx.fillStyle = orb;
            ctx.beginPath();
            ctx.arc(w * 0.5, h * 0.46, Math.min(w, h) * 0.32, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 4;
            ctx.stroke();

            ctx.fillStyle = '#ffffff';
            ctx.font = `800 ${fullArt ? 32 : 24}px Georgia, serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, w * 0.5, fullArt ? h * 0.84 : h * 0.47);
        });

    const textures: Record<string, Texture2D> = {
        'verdant/pack/front': packFront,
        'verdant/pack/back': packBack,
        'verdant/pack/top-seal': packTopSeal,
        'verdant/pack/bottom-seal': packBottomSeal,
        'verdant/pack/logo': packLogo,
        'verdant/mascot/spirit': drawSpiritMascot(false),
        'verdant/mascot/spirit-ouch': drawSpiritMascot(true),
        'verdant/card/back': cardBack,
        'verdant/card/crest': cardCrest,
        'verdant/card/frame-overlay': cardFrameOverlay,
        'verdant/stage/backdrop': stageBackdrop,
        'verdant/cards/warden-full': makeCardArt('#1d6b47', '#082116', '#ffd666', 'SYLVAN WARDEN', true),
        'verdant/cards/sylph-rigged': makeCardArt('#268a5c', '#0d3623', '#9cfad0', 'SYLPH', false),
        'verdant/cards/moss-golem': makeCardArt('#3d5e4c', '#15241c', '#a9e6bf', 'GOLEM', false),
        'verdant/cards/spore-prism': makeCardArt('#6c8729', '#1b2908', '#f5e27a', 'SPORE', false),
        'verdant/cards/acorn-common': makeCardArt('#4d6b58', '#19261d', '#cce8d5', 'ACORN', false),
    };

    return {
        textures,
        dispose(): void {
            for (const key of Object.keys(textures)) {
                textures[key]?.destroy();
            }
        },
    };
}

export type VerdantPresentationVariant =
    | 'verdant-artwork'
    | 'verdant-procedural-logo'
    | 'mascot-custom-rig'
    | 'mascot-unrigged'
    | 'mascot-hidden'
    | 'tap-to-open'
    | 'auto-reveal-all'
    | 'minimal';

export function createVerdantPresentationConfig(
    variant: VerdantPresentationVariant = 'verdant-artwork',
): OpeningPresentationConfig {
    if (variant === 'minimal') {
        return MINIMAL_OPENING_PRESENTATION;
    }

    const useArtworkPack = variant !== 'verdant-procedural-logo';
    const mascotMode =
        variant === 'mascot-hidden'
            ? 'hidden'
            : variant === 'mascot-custom-rig' || variant === 'mascot-unrigged' || variant === 'verdant-artwork'
              ? 'custom'
              : 'default';
    const mascotRigged = variant !== 'mascot-unrigged';

    return {
        pack: {
            brand: {
                logo: 'VERDANT',
                seriesCode: 'RELIC · 01',
                tearHint: '◀ TEAR RELIC SEAL ⟶',
                footerLeft: 'VERDANT SANCTUARY',
                footerRight: '5 RELIC CARDS',
                microSpec: 'BOTANICAL FOIL · VERDANT SERIES',
                backHeadline: 'Verdant Relic Edition\nSanctuary Archive',
                backSpec: 'VERDANT MYLAR SEAL · 2026',
            },
            themes: VERDANT_THEMES,
            defaultThemeId: 'VERDANT-01',
            godPackTheme: {
                name: 'SANCTUARY',
                code: 'OMNI-G',
                color: '#8f6b18',
                highlight: '#fff099',
                shadow: '#241804',
            },
            mode: useArtworkPack ? 'artwork' : 'procedural',
            logoResourcePath: 'verdant/pack/logo',
            frontArtworkPath: useArtworkPack ? 'verdant/pack/front' : null,
            backArtworkPath: useArtworkPack ? 'verdant/pack/back' : null,
            topSealArtworkPath: useArtworkPack ? 'verdant/pack/top-seal' : null,
            bottomSealArtworkPath: useArtworkPack ? 'verdant/pack/bottom-seal' : null,
            artworkFit: 'cover',
            foilIntensity: 0.92,
            mascot: {
                mode: mascotMode,
                imagePath: mascotMode === 'custom' ? 'verdant/mascot/spirit' : null,
                ouchImagePath: mascotMode === 'custom' ? 'verdant/mascot/spirit-ouch' : null,
                rigged: mascotRigged,
                rig: {
                    eyeLeft: { x: 42.5, y: 45, size: 6.2 },
                    eyeRight: { x: 57.5, y: 45, size: 6.2 },
                    mouth: { x: 50, y: 58, width: 8.5 },
                },
                scale: 1.08,
                offsetX: 0,
                offsetY: -0.02,
            },
        },
        card: {
            back: {
                mode: 'artwork',
                artworkPath: 'verdant/card/back',
                crestPath: 'verdant/card/crest',
                showCrest: true,
                showRarityRim: true,
            },
            frame: {
                colorOverride: '#16452f',
                plaqueColorOverride: '#0d2b1d',
                edgeColorOverride: '#f3d16b',
                overlayPath: 'verdant/card/frame-overlay',
                applyOverlayToFullArt: false,
            },
        },
        holo: {
            enabled: true,
            intensity: 1.15,
            glareIntensity: 0.85,
            clearcoatIntensity: 0.9,
            palette: ['#f5d76e', '#6df2a7', '#2bc47d', '#a8ffcf', '#ffd97a'],
            glitterEnabled: true,
            glitterTileScale: 1.2,
            byRarity: {
                common: { enabled: false },
                secret: { intensity: 1.4, beamMode: 'secret' },
            },
        },
        effects: {
            ribbon: {
                enabled: true,
                palette: ['#f5d76e', '#78f5ad', '#2bc47d', '#fff3b8'],
            },
            confetti: {
                enabled: true,
                normalPalette: ['#f5d76e', '#6df2a7', '#ffffff', '#b8ffd6'],
                godPalette: ['#ffe878', '#ffd147', '#fff8d4'],
                countScale: 0.9,
            },
            sparks: {
                enabled: true,
                palette: ['#fff3b8', '#8ef5b3', '#f5d76e'],
                countScale: 1.0,
            },
            shockwave: {
                enabled: true,
                colorOverride: '#8ef5b3',
                intensity: 1.1,
            },
            stageShake: { enabled: true, amplitudeScale: 1.0 },
            stageFlash: {
                enabled: true,
                intensity: 1.0,
                ultraColor: '#9cf5bd',
                secretColor: '#ffe078',
            },
            packAura: {
                enabled: true,
                peekColors: { rare: '#7bf0a8', ultra: '#f5d76e', secret: '#ffe87d' },
                godColor: '#ffe066',
            },
            rarityBanner: { enabled: true },
            cardAura: { enabled: true, intensity: 1.0 },
        },
        interaction: {
            tearMode: variant === 'tap-to-open' ? 'tap-to-open' : 'drag',
            autoReveal: variant === 'auto-reveal-all' ? 'all' : 'none',
            allowRevealAll: true,
            allowSwipeReveal: true,
            allowZoom: true,
            allowShake: true,
            allowPointerShake: true,
            allowAwakeningEffect: true,
        },
        hud: {
            showDefaultHud: true,
            copy: {
                title: 'VERDANT RELIC // SANCTUARY',
                subtitle: 'HOST CUSTOM THEME',
                tearHintIdle: '拖动顶部金色封条拆开圣物包 · 可摇包感应',
                tearHintTap: '点击圣物封口直接拆封 · 支持摇包感应',
                spreadHint: '逐张翻开圣物卡 · 点击放大检视全息',
                shakeLabel: '摇包感应',
                revealAllLabel: '全部显形',
                nextPackLabel: '下一圣物包',
                closeLabel: '收起',
                muteLabel: '音效: 静',
                unmuteLabel: '音效: 响',
            },
            colors: {
                textPrimary: '#e9fff1',
                textSecondary: '#9cdbb5',
                buttonFill: 'rgba(13, 46, 31, 0.90)',
                buttonBorder: 'rgba(243, 209, 107, 0.58)',
                buttonText: '#fff8de',
            },
            fontSizeScale: 1.0,
            buttonRadius: 10,
            banner: {
                ultraKicker: 'SANCTUARY RELIC',
                ultraTitleTemplate: '圣物显形 · {name}{variant}',
                secretKicker: 'ANCIENT SECRET',
                secretTitleTemplate: '秘境古神现世 · {name}{variant}',
                godKicker: 'SANCTUARY BLESSING',
                godAllHighTitle: '圣域全闪赐福降临',
                godMixedTitle: '圣域高光卡包降临',
                backgroundColor: 'rgba(10, 34, 23, 0.94)',
                textColor: '#fff8de',
                kickerColor: '#f5d76e',
            },
            stage: {
                backgroundImagePath: 'verdant/stage/backdrop',
                backgroundFit: 'cover',
            },
        },
    };
}

export interface DemoAudioCallRecord {
    readonly method: string;
    readonly args: readonly unknown[];
}

/**
 * Custom external audio sink implementation for host injection verification.
 * Tracks all lifecycle & SFX calls and synthesizes gentle distinguishable chimes when unlocked.
 */
export class DemoCustomAudioSink implements ProceduralAudioInterface {
    public readonly calls: DemoAudioCallRecord[] = [];
    public readonly eventCounts: Record<SfxEventName, number> = {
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
    private muted = false;
    private masterVolume = 0.85;
    private unlocked = false;
    private ripValue = 0;
    private destroyed = false;
    private contextCreateCount = 0;
    private totalCalls = 0;
    private audioCtx: AudioContext | null = null;

    constructor(initialMuted = false) {
        this.muted = initialMuted;
    }

    private record(method: string, eventName?: SfxEventName, ...args: unknown[]): void {
        this.calls.push({ method, args });
        if (this.calls.length > 200) this.calls.shift();
        this.totalCalls += 1;
        if (eventName) {
            this.eventCounts[eventName] = (this.eventCounts[eventName] ?? 0) + 1;
        }
    }

    private beep(freqHz: number, durationSec: number): void {
        if (this.muted || this.masterVolume <= 0.001 || this.destroyed) return;
        const ctx = this.audioCtx;
        if (!ctx || ctx.state !== 'running') return;
        try {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.value = freqHz;
            gain.gain.setValueAtTime(0.08 * this.masterVolume, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationSec);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + durationSec);
        } catch {
            // ignore Web Audio autoplay or context limitations
        }
    }

    public unlock(): void {
        this.unlocked = true;
        this.record('unlock');
        if (!this.audioCtx && typeof AudioContext !== 'undefined') {
            try {
                this.audioCtx = new AudioContext();
                this.contextCreateCount += 1;
            } catch {
                this.audioCtx = null;
            }
        }
        if (this.audioCtx && this.audioCtx.state === 'suspended') {
            void this.audioCtx.resume().catch(() => {});
        }
    }

    public setMuted(muted: boolean): void {
        this.muted = Boolean(muted);
        this.record('setMuted', undefined, this.muted);
    }

    public toggleMute(): boolean {
        this.setMuted(!this.muted);
        return this.muted;
    }

    public isMuted(): boolean {
        return this.muted;
    }

    public setMasterVolume(volume: number): void {
        if (Number.isFinite(volume)) {
            this.masterVolume = Math.max(0, Math.min(1, volume));
        }
        this.record('setMasterVolume', undefined, this.masterVolume);
    }

    public getMasterVolume(): number {
        return this.masterVolume;
    }

    public packArrive(): void {
        this.record('packArrive', 'packArrive');
        this.beep(330, 0.09);
    }

    public grab(): void {
        this.record('grab', 'grab');
        this.beep(392, 0.06);
    }

    public ouch(): void {
        this.record('ouch', 'ouch');
        this.beep(523, 0.08);
    }

    public setRip(intensity: number): void {
        this.ripValue = Math.max(0, Math.min(1, intensity));
        this.record('setRip', 'setRip', this.ripValue);
    }

    public relief(): void {
        this.record('relief', 'relief');
        this.beep(294, 0.12);
    }

    public boing(): void {
        this.record('boing', 'boing');
        this.beep(466, 0.1);
    }

    public burst(isGodPack: boolean): void {
        this.record('burst', 'burst', isGodPack);
        this.beep(isGodPack ? 880 : 659, 0.14);
    }

    public shake(maxRank: number): void {
        this.record('shake', 'shake', maxRank);
        this.beep(349 + maxRank * 55, 0.11);
    }

    public swirl(duration: number): void {
        this.record('swirl', 'swirl', duration);
        this.beep(440, 0.11);
    }

    public cardLand(slot: number): void {
        this.record('cardLand', 'cardLand', slot);
        this.beep(440 + slot * 40, 0.05);
    }

    public cardTease(rarity: CardRarity, slot: number): void {
        this.record('cardTease', 'cardTease', rarity, slot);
        this.beep(784, 0.04);
    }

    public cardFlip(rarity: CardRarity, slot: number): void {
        this.record('cardFlip', 'cardFlip', rarity, slot);
        this.beep(rarity === 'secret' || rarity === 'ultra' ? 880 : 587, 0.12);
    }

    public cardHover(slot: number): void {
        this.record('cardHover', 'cardHover', slot);
        this.beep(740, 0.03);
    }

    public click(): void {
        this.record('click', 'click');
        this.beep(698, 0.04);
    }

    public stopActiveVoices(): void {
        this.ripValue = 0;
        this.record('stopActiveVoices');
    }

    public getTelemetry(): AudioTelemetry {
        const ctxState = this.audioCtx?.state;
        const contextState =
            ctxState === 'running' || ctxState === 'suspended' || ctxState === 'closed'
                ? ctxState
                : typeof AudioContext !== 'undefined'
                  ? 'uninitialized'
                  : 'unsupported';
        return {
            supported: typeof AudioContext !== 'undefined',
            unlocked: this.unlocked,
            contextState,
            contextCreateCount: this.contextCreateCount,
            muted: this.muted,
            masterVolume: this.masterVolume,
            ripIntensity: Number(this.ripValue.toFixed(3)),
            activeVoiceCount: 0,
            peakVoiceCount: 0,
            droppedVoiceCount: 0,
            totalCalls: this.totalCalls,
            callCounts: { ...this.eventCounts },
        };
    }

    public destroy(): void {
        this.destroyed = true;
        this.record('destroy');
        if (this.audioCtx) {
            try {
                void this.audioCtx.close().catch(() => {});
            } catch {
                // ignore
            }
            this.audioCtx = null;
        }
    }
}
