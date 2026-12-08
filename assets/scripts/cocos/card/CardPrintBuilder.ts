import { ImageAsset, Texture2D } from 'cc';
import {
    computeCardFrontConfigHash,
    computeCardRigSignature,
    fnv1aHex,
} from '../../core/card/CardCatalog';
import {
    CARD_BACK_COPY,
    CARD_BACK_GRADIENT,
    type CardDefinition,
    type CardFoilVariant,
    FOIL_VARIANT_LABELS,
    type LinearGradientSpec,
    type RadialGradientSpec,
    type TiledLinearGradientSpec,
    hexToRgb01,
    isCharacterRigActive,
    isFullArtCard,
    resolveWindowLayers,
} from '../../core/card/CardData';
import { HOLO_REFERENCE_CARD_WIDTH_PX } from '../../core/card/CardHoloData';
import { CardTextureCache, type CardTextureCacheStats } from '../../core/card/CardTextureCache';

const CARD_PRINT_WIDTH = 1024;
const CARD_PRINT_HEIGHT = 1434;
const CHAR_PRINT_SIZE = 512;
const SIDE_PRINT_WIDTH = 16;
const SIDE_PRINT_HEIGHT = 64;

const BYTES_FRONT_PRINT = CARD_PRINT_WIDTH * CARD_PRINT_HEIGHT * 4;
const BYTES_CHAR_PRINT = CHAR_PRINT_SIZE * CHAR_PRINT_SIZE * 4;
const BYTES_SIDE_PRINT = SIDE_PRINT_WIDTH * SIDE_PRINT_HEIGHT * 4;

export type PrintCacheBucket =
    | 'frontBase'
    | 'frontPlaque'
    | 'frontFallback'
    | 'sideEdge'
    | 'charBody'
    | 'charJoy'
    | 'charComposite';

export interface PrintTextureLease {
    readonly bucket: PrintCacheBucket;
    readonly key: string;
    readonly texture: Texture2D;
    released: boolean;
}

export interface CardFrameStyleOptions {
    readonly colorOverride?: string | null;
    readonly plaqueColorOverride?: string | null;
    readonly edgeColorOverride?: string | null;
    readonly overlayTexture?: Texture2D | null;
    readonly applyOverlayToFullArt?: boolean;
}

export function computeFrameStyleCacheKey(style?: CardFrameStyleOptions): string {
    if (!style) return 'default';
    const fc = style.colorOverride ? style.colorOverride.toLowerCase() : '';
    const pc = style.plaqueColorOverride ? style.plaqueColorOverride.toLowerCase() : '';
    const ec = style.edgeColorOverride ? style.edgeColorOverride.toLowerCase() : '';
    const ov = getTextureRuntimeId(style.overlayTexture);
    const faov = style.applyOverlayToFullArt ? 1 : 0;
    if (!fc && !pc && !ec && ov === 0 && faov === 0) return 'default';
    return `fc=${fc}|pc=${pc}|ec=${ec}|ov=${ov}|faov=${faov}`;
}

export interface PrintCacheSummaryStats {
    uniqueTextures: number;
    scopeRefCount: number;
    softLimit: number;
    activeRefEntries: number;
    totalRefCount: number;
    estimatedBytes: number;
    peakEntries: number;
    peakBytes: number;
    hitCount: number;
    missCount: number;
    evictionCount: number;
    deferredDisposalCount: number;
    byBucket: Record<PrintCacheBucket, CardTextureCacheStats>;
}

const runtimeTextureIds = new WeakMap<Texture2D, number>();
let nextRuntimeTextureId = 1;

function getTextureRuntimeId(tex: Texture2D | null | undefined): number {
    if (!tex) return 0;
    let id = runtimeTextureIds.get(tex);
    if (id === undefined) {
        id = nextRuntimeTextureId++;
        runtimeTextureIds.set(tex, id);
    }
    return id;
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        throw new Error('2D canvas context unavailable');
    }
    return [canvas, ctx];
}

function canvasToTexture(
    canvas: HTMLCanvasElement,
    existing?: Texture2D,
    repeat = false,
    useMipmaps = false,
): Texture2D {
    const tex = existing ?? new Texture2D();
    tex.image = new ImageAsset(canvas);
    tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
    tex.setMipFilter(useMipmaps ? Texture2D.Filter.LINEAR : Texture2D.Filter.NONE);
    tex.setWrapMode(
        repeat ? Texture2D.WrapMode.REPEAT : Texture2D.WrapMode.CLAMP_TO_EDGE,
        repeat ? Texture2D.WrapMode.REPEAT : Texture2D.WrapMode.CLAMP_TO_EDGE,
    );
    return tex;
}

function drawRoundedRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
): void {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
}

function createCssLinearGradient(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    spec: LinearGradientSpec,
): CanvasGradient {
    const rad = (spec.angleDeg * Math.PI) / 180;
    const dx = Math.sin(rad);
    const dy = -Math.cos(rad);
    const halfLen = (Math.abs(dx) * w + Math.abs(dy) * h) * 0.5;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const grad = ctx.createLinearGradient(
        cx - dx * halfLen,
        cy - dy * halfLen,
        cx + dx * halfLen,
        cy + dy * halfLen,
    );
    for (const stop of spec.stops) {
        grad.addColorStop(stop.offset, stop.color);
    }
    return grad;
}

function fillEllipticalRadialGradient(
    ctx: CanvasRenderingContext2D,
    boxX: number,
    boxY: number,
    boxW: number,
    boxH: number,
    spec: RadialGradientSpec,
): void {
    const cx = boxX + boxW * spec.centerXRatio;
    const cy = boxY + boxH * spec.centerYRatio;
    const rx = Math.max(1, boxW * spec.radiusXRatio);
    const ry = Math.max(1, boxH * spec.radiusYRatio);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const stop of spec.stops) {
        grad.addColorStop(stop.offset, stop.color);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(-1.5, -1.5, 3, 3);
    ctx.restore();
}

function drawTiledLinearPattern(
    ctx: CanvasRenderingContext2D,
    winX: number,
    winY: number,
    winW: number,
    winH: number,
    tile: TiledLinearGradientSpec,
    pxScale: number,
): void {
    const tileW = Math.max(8, Math.round(tile.tileWidthRefPx * pxScale));
    const tileH = Math.max(8, Math.round(tile.tileHeightRefPx * pxScale));
    const [tileCanvas, tileCtx] = createCanvas(tileW, tileH);
    tileCtx.clearRect(0, 0, tileW, tileH);
    tileCtx.fillStyle = createCssLinearGradient(tileCtx, 0, 0, tileW, tileH, tile.gradient);
    tileCtx.fillRect(0, 0, tileW, tileH);

    const pat = ctx.createPattern(tileCanvas, 'repeat');
    if (!pat) return;

    const ox = ((tile.offsetXRefPx * pxScale) % tileW + tileW) % tileW;
    const oy = ((tile.offsetYRefPx * pxScale) % tileH + tileH) % tileH;

    ctx.save();
    ctx.translate(winX + ox, winY + oy);
    ctx.fillStyle = pat;
    ctx.fillRect(-ox, -oy, winW, winH);
    ctx.restore();
}

function drawSpacedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    letterSpacing: number,
    align: 'left' | 'center' | 'right' = 'left',
): void {
    if (letterSpacing <= 0.1) {
        ctx.textAlign = align;
        ctx.fillText(text, x, y);
        return;
    }
    const chars = Array.from(text);
    const widths = chars.map((c) => ctx.measureText(c).width);
    const totalW = widths.reduce((a, b) => a + b, 0) + letterSpacing * Math.max(0, chars.length - 1);
    let cursorX = x;
    if (align === 'center') cursorX = x - totalW * 0.5;
    else if (align === 'right') cursorX = x - totalW;

    ctx.textAlign = 'left';
    for (let i = 0; i < chars.length; i++) {
        ctx.fillText(chars[i], cursorX, y);
        cursorX += widths[i] + letterSpacing;
    }
}

function getDrawableSize(src: unknown): { width: number; height: number } | null {
    if (!src) return null;
    if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) {
        return src.naturalWidth > 0 && src.naturalHeight > 0
            ? { width: src.naturalWidth, height: src.naturalHeight }
            : null;
    }
    if (
        (typeof HTMLCanvasElement !== 'undefined' && src instanceof HTMLCanvasElement) ||
        (typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap)
    ) {
        return src.width > 0 && src.height > 0 ? { width: src.width, height: src.height } : null;
    }
    const rec = src as { width?: number; height?: number; _data?: Uint8Array; data?: Uint8Array };
    if ((rec._data || rec.data) && rec.width && rec.height) {
        return { width: rec.width, height: rec.height };
    }
    return null;
}

function drawImageSourceToCanvas(
    ctx: CanvasRenderingContext2D,
    src: unknown,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
): boolean {
    if (!src) return false;
    if (
        (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) ||
        (typeof HTMLCanvasElement !== 'undefined' && src instanceof HTMLCanvasElement) ||
        (typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap)
    ) {
        ctx.drawImage(src, dx, dy, dw, dh);
        return true;
    }
    const rec = src as { width?: number; height?: number; _data?: Uint8Array; data?: Uint8Array };
    const raw = rec._data ?? rec.data;
    if (raw && rec.width && rec.height) {
        const [tmpCanvas, tmpCtx] = createCanvas(rec.width, rec.height);
        const imgData = tmpCtx.createImageData(rec.width, rec.height);
        imgData.data.set(raw);
        tmpCtx.putImageData(imgData, 0, 0);
        ctx.drawImage(tmpCanvas, dx, dy, dw, dh);
        return true;
    }
    return false;
}

function drawImageCoverToCanvas(
    ctx: CanvasRenderingContext2D,
    src: unknown,
    targetW: number,
    targetH: number,
): boolean {
    const dim = getDrawableSize(src);
    if (!dim) return false;
    const scale = Math.max(targetW / dim.width, targetH / dim.height);
    const dw = dim.width * scale;
    const dh = dim.height * scale;
    const dx = (targetW - dw) * 0.5;
    const dy = (targetH - dh) * 0.5;
    return drawImageSourceToCanvas(ctx, src, dx, dy, dw, dh);
}

/** Deterministic periodic value noise hash on integer lattice `[0, period)`. */
function periodicHash(ix: number, iy: number, period: number, seed: number): number {
    const wx = ((ix % period) + period) % period;
    const wy = ((iy % period) + period) % period;
    let h = Math.imul(wx + 374761393, 668265263) ^ Math.imul(wy + 1274126177, 2246822519) ^ Math.imul(seed, 3266489917);
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function samplePeriodicNoise(u: number, v: number, period: number, seed: number): number {
    const x = u * period;
    const y = v * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = periodicHash(ix, iy, period, seed);
    const b = periodicHash(ix + 1, iy, period, seed);
    const c = periodicHash(ix, iy + 1, period, seed);
    const d = periodicHash(ix + 1, iy + 1, period, seed);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function drawBaseFrameAndWindow(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    card: CardDefinition,
    style?: CardFrameStyleOptions,
): void {
    // 1. Metallic Card Frame gradient (or custom host color override)
    if (style?.colorOverride) {
        const [r, g, b] = hexToRgb01(style.colorOverride).map((c) => Math.round(c * 255));
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0.0, `rgb(${Math.min(255, r + 24)}, ${Math.min(255, g + 24)}, ${Math.min(255, b + 24)})`);
        grad.addColorStop(0.5, `rgb(${r}, ${g}, ${b})`);
        grad.addColorStop(1.0, `rgb(${Math.max(0, r - 24)}, ${Math.max(0, g - 24)}, ${Math.max(0, b - 24)})`);
        ctx.fillStyle = grad;
    } else {
        ctx.fillStyle = createCssLinearGradient(ctx, 0, 0, w, h, card.frameGradient);
    }
    ctx.fillRect(0, 0, w, h);

    if (style?.overlayTexture && style.overlayTexture.isValid) {
        const ovData = (style.overlayTexture.image as unknown as { data?: unknown })?.data ?? style.overlayTexture.image;
        drawImageSourceToCanvas(ctx, ovData, 0, 0, w, h);
    }

    // Optional inset gold rim for Secret Rare (`styles.css:1537-1538`)
    if (card.hasGoldInnerFrame) {
        ctx.save();
        const pad = Math.max(2, w * 0.006);
        drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, w * 0.052 - pad);
        ctx.strokeStyle = 'rgba(255, 214, 122, 0.72)';
        ctx.lineWidth = Math.max(3, w * 0.0055);
        ctx.stroke();
        ctx.restore();
    }

    // 2. Inner bevel frame (`styles.css:1227-1235`)
    const bevelX = w * 0.038;
    const bevelY = h * 0.028;
    const bevelW = w - bevelX * 2;
    const bevelH = h - bevelY * 2;
    const bevelR = w * 0.038;
    ctx.save();
    drawRoundedRectPath(ctx, bevelX, bevelY, bevelW, bevelH, bevelR);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = Math.max(2, w * 0.0022);
    ctx.stroke();
    drawRoundedRectPath(ctx, bevelX + 2, bevelY + 2, bevelW - 4, bevelH - 4, Math.max(2, bevelR - 2));
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.lineWidth = Math.max(1.5, w * 0.0018);
    ctx.stroke();
    ctx.restore();

    // 3. Art window (`styles.css:1237-1277`)
    const winX = w * 0.064;
    const winY = h * 0.048;
    const winW = w * (1 - 0.064 * 2);
    const winH = h * 0.586;
    const winR = w * 0.032;

    ctx.save();
    drawRoundedRectPath(ctx, winX, winY, winW, winH, winR);
    ctx.clip();

    const pxScale = w / HOLO_REFERENCE_CARD_WIDTH_PX;
    const layers = resolveWindowLayers(card);
    for (const layer of layers) {
        if (layer.kind === 'linear') {
            ctx.fillStyle = createCssLinearGradient(ctx, winX, winY, winW, winH, layer.gradient);
            ctx.fillRect(winX, winY, winW, winH);
        } else if (layer.kind === 'radial') {
            fillEllipticalRadialGradient(ctx, winX, winY, winW, winH, layer.gradient);
        } else if (layer.kind === 'tiled-linear') {
            drawTiledLinearPattern(ctx, winX, winY, winW, winH, layer.tile, pxScale);
        } else if (layer.kind === 'starfield') {
            const star = layer.pattern;
            const tile = Math.max(8, Math.round(star.tileSizeRefPx * pxScale));
            const [tileCanvas, tileCtx] = createCanvas(tile, tile);
            const cx = ((star.offsetXRefPx * pxScale) % tile + tile) % tile;
            const cy = ((star.offsetYRefPx * pxScale) % tile + tile) % tile;
            const rInner = Math.max(0.8, star.dotRadiusRefPx * pxScale);
            const rOuter = Math.max(rInner + 0.6, star.fadeRadiusRefPx * pxScale);
            for (const ox of [-tile, 0, tile]) {
                for (const oy of [-tile, 0, tile]) {
                    const gx = cx + ox;
                    const gy = cy + oy;
                    if (gx + rOuter < 0 || gx - rOuter > tile || gy + rOuter < 0 || gy - rOuter > tile) continue;
                    const rg = tileCtx.createRadialGradient(gx, gy, rInner, gx, gy, rOuter);
                    rg.addColorStop(0.0, star.color);
                    rg.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
                    tileCtx.fillStyle = rg;
                    tileCtx.fillRect(gx - rOuter - 1, gy - rOuter - 1, (rOuter + 1) * 2, (rOuter + 1) * 2);
                }
            }
            const pat = ctx.createPattern(tileCanvas, 'repeat');
            if (pat) {
                ctx.save();
                ctx.translate(winX, winY);
                ctx.fillStyle = pat;
                ctx.fillRect(0, 0, winW, winH);
                ctx.restore();
            }
        }
    }

    // .art-vignette (`styles.css:1253-1259`)
    fillEllipticalRadialGradient(ctx, winX, winY, winW, winH, {
        centerXRatio: 0.5,
        centerYRatio: 0.42,
        radiusXRatio: 0.8,
        radiusYRatio: 0.7,
        stops: [
            { offset: 0.0, color: 'rgba(0, 0, 0, 0.0)' },
            { offset: 0.52, color: 'rgba(0, 0, 0, 0.0)' },
            { offset: 1.0, color: 'rgba(0, 0, 0, 0.34)' },
        ],
    });
    ctx.fillStyle = createCssLinearGradient(ctx, winX, winY, winW, winH, {
        angleDeg: 180,
        stops: [
            { offset: 0.0, color: 'rgba(255, 255, 255, 0.12)' },
            { offset: 0.22, color: 'rgba(255, 255, 255, 0.0)' },
            { offset: 1.0, color: 'rgba(0, 0, 0, 0.24)' },
        ],
    });
    ctx.fillRect(winX, winY, winW, winH);

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = w * 0.008;
    drawRoundedRectPath(ctx, winX, winY + 2, winW, winH, winR);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    drawRoundedRectPath(ctx, winX, winY, winW, winH, winR);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.44)';
    ctx.lineWidth = Math.max(2, w * 0.003);
    ctx.stroke();
    ctx.restore();
}

function drawFullArtCover(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    card: CardDefinition,
    fullArtTexture?: Texture2D | null,
    style?: CardFrameStyleOptions,
): void {
    ctx.save();
    drawRoundedRectPath(ctx, 0, 0, w, h, w * 0.052);
    ctx.clip();

    const imgData = (fullArtTexture?.image as unknown as { data?: unknown })?.data ?? fullArtTexture?.image;
    const drew = fullArtTexture && fullArtTexture.isValid && drawImageCoverToCanvas(ctx, imgData, w, h);
    if (drew && style?.applyOverlayToFullArt && style.overlayTexture && style.overlayTexture.isValid) {
        const ovData = (style.overlayTexture.image as unknown as { data?: unknown })?.data ?? style.overlayTexture.image;
        drawImageSourceToCanvas(ctx, ovData, 0, 0, w, h);
    }
    if (!drew) {
        // Controlled non-Mochi error placeholder when full-art asset failed to load or is missing
        ctx.fillStyle = '#1b1322';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(255, 92, 124, 0.55)';
        ctx.lineWidth = 6;
        ctx.strokeRect(24, 24, w - 48, h - 48);
        ctx.fillStyle = '#ffd0d8';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '700 42px system-ui, sans-serif';
        ctx.fillText('MISSING FULL ART', w * 0.5, h * 0.46);
        ctx.font = '600 28px system-ui, sans-serif';
        ctx.fillText(`${card.serial} · ${card.id}`, w * 0.5, h * 0.52);
    }

    ctx.restore();
}

function drawFoilStampOnly(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    variant: CardFoilVariant,
): void {
    // Foil Stamp (`styles.css:1386-1399`: right 9%, top 7.2%, above clearcoat)
    if (variant === 'none') return;
    const label = FOIL_VARIANT_LABELS[variant];
    const stampFont = Math.round(w * 0.0305);
    ctx.save();
    ctx.font = `700 ${stampFont}px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif`;
    const padStH = w * 0.025;
    const padStV = w * 0.013;
    const sSpacing = stampFont * 0.06;
    const textW =
        Array.from(label).reduce((acc, ch) => acc + ctx.measureText(ch).width, 0) +
        sSpacing * Math.max(0, label.length - 1);
    const sw = textW + padStH * 2;
    const sh = stampFont + padStV * 2;
    const sx = w * (1 - 0.09) - sw;
    const sy = h * 0.072;

    drawRoundedRectPath(ctx, sx, sy, sw, sh, sh * 0.5);
    ctx.fillStyle = 'rgba(14, 16, 28, 0.84)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 232, 168, 0.55)';
    ctx.lineWidth = Math.max(2, w * 0.0025);
    ctx.stroke();

    ctx.fillStyle = '#fff3c4';
    ctx.textBaseline = 'middle';
    drawSpacedText(ctx, label, sx + padStH, sy + sh * 0.52, sSpacing, 'left');
    ctx.restore();
}

function drawPlaqueAndStamp(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    card: CardDefinition,
    variant: CardFoilVariant,
    style?: CardFrameStyleOptions,
): void {
    // Lower Collectible Plaque (`styles.css:1280-1369`)
    const plX = w * 0.064;
    const plY = h * 0.654;
    const plW = w * (1 - 0.064 * 2);
    const plH = h * (1 - 0.654 - 0.048);
    const plR = w * 0.03;
    const [tr, tg, tb] = hexToRgb01(card.textColor).map((c) => Math.round(c * 255));

    ctx.save();
    ctx.shadowColor = card.rarity === 'secret' ? 'rgba(0, 0, 0, 0.50)' : 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = w * 0.014;
    ctx.shadowOffsetY = w * 0.005;
    drawRoundedRectPath(ctx, plX, plY, plW, plH, plR);
    ctx.fillStyle = style?.plaqueColorOverride
        ? style.plaqueColorOverride
        : createCssLinearGradient(ctx, plX, plY, plW, plH, card.plaqueGradient);
    ctx.fill();
    ctx.restore();

    // Inner specular + plaque border
    ctx.save();
    drawRoundedRectPath(ctx, plX, plY, plW, plH, plR);
    ctx.strokeStyle =
        card.rarity === 'secret'
            ? 'rgba(235, 196, 104, 0.48)'
            : `rgba(${tr}, ${tg}, ${tb}, 0.22)`;
    ctx.lineWidth = Math.max(2, w * 0.0024);
    ctx.stroke();
    ctx.restore();

    const padX = w * 0.042;
    const padTop = w * 0.034;
    const padBot = w * 0.03;
    const contentX = plX + padX;
    const contentR = plX + plW - padX;
    const contentTop = plY + padTop;
    const contentBot = plY + plH - padBot;

    ctx.save();
    ctx.fillStyle = card.textColor;
    ctx.font = `800 ${Math.round(w * 0.082)}px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(card.name, contentX, contentTop);

    const tagFontSize = Math.round(w * 0.0305);
    ctx.font = `700 ${tagFontSize}px system-ui, -apple-system, sans-serif`;
    const tagPadH = w * 0.024;
    const tagPadV = w * 0.013;
    const tagSpacing = tagFontSize * 0.12;
    const tagTextW =
        Array.from(card.tag).reduce((acc, ch) => acc + ctx.measureText(ch).width, 0) +
        tagSpacing * Math.max(0, card.tag.length - 1);
    const pillW = tagTextW + tagPadH * 2;
    const pillH = tagFontSize + tagPadV * 2;
    const pillX = contentR - pillW;
    const pillY = contentTop + w * 0.082 * 0.5 - pillH * 0.5;

    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
    ctx.fillStyle = `rgba(${tr}, ${tg}, ${tb}, 0.08)`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${tr}, ${tg}, ${tb}, 0.20)`;
    ctx.lineWidth = Math.max(1.5, w * 0.002);
    ctx.stroke();

    ctx.fillStyle = card.textColor;
    ctx.textBaseline = 'middle';
    drawSpacedText(ctx, card.tag, pillX + tagPadH, pillY + pillH * 0.52, tagSpacing, 'left');

    const traitY = contentTop + (contentBot - contentTop) * 0.45;
    ctx.font = `500 ${Math.round(w * 0.0335)}px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif`;
    ctx.fillStyle = `rgba(${tr}, ${tg}, ${tb}, 0.72)`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(card.trait, contentX, traitY);

    const footTop = contentBot - w * 0.0325 - w * 0.021;
    ctx.strokeStyle = `rgba(${tr}, ${tg}, ${tb}, 0.14)`;
    ctx.lineWidth = Math.max(1.5, w * 0.002);
    ctx.beginPath();
    ctx.moveTo(contentX, footTop);
    ctx.lineTo(contentR, footTop);
    ctx.stroke();

    const footTextY = contentBot - w * 0.006;
    const footFont = Math.round(w * 0.0325);
    ctx.font = `600 ${footFont}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = `rgba(${tr}, ${tg}, ${tb}, 0.64)`;
    ctx.textBaseline = 'bottom';
    drawSpacedText(ctx, `NO. ${card.serial}`, contentX, footTextY, footFont * 0.08, 'left');

    ctx.font = `700 ${footFont}px system-ui, -apple-system, sans-serif`;
    const rarityText = card.rarityLabel;
    const rSpacing = footFont * 0.06;
    const rWidth =
        Array.from(rarityText).reduce((acc, ch) => acc + ctx.measureText(ch).width, 0) +
        rSpacing * Math.max(0, rarityText.length - 1);
    ctx.fillStyle = `rgba(${tr}, ${tg}, ${tb}, 0.94)`;
    drawSpacedText(ctx, rarityText, contentR, footTextY, rSpacing, 'right');

    const gemX = contentR - rWidth - w * 0.012;
    if (card.rarity === 'ultra' || card.rarity === 'secret') {
        ctx.fillStyle = '#e09f1f';
    } else {
        ctx.fillStyle = `rgb(${Math.round(tr * 0.3 + 217 * 0.7)}, ${Math.round(tg * 0.3 + 155 * 0.7)}, ${Math.round(tb * 0.3 + 38 * 0.7)})`;
    }
    ctx.textAlign = 'right';
    ctx.fillText(card.rarityMark, gemX, footTextY);
    ctx.restore();

    drawFoilStampOnly(ctx, w, h, variant);
}

function disposeGeneratedTexture(tex: Texture2D): void {
    if (tex && tex.isValid) {
        tex.destroy();
    }
}

function isTextureValid(tex: Texture2D): boolean {
    return Boolean(tex && tex.isValid);
}

/**
 * Generates layered Canvas 2D textures for cards plus reference-counted LRU caches
 * and shared back / glitter / expression / missing-placeholder textures.
 */
export class CardPrintBuilder {
    private static sharedScopeRefCount = 0;
    private static sharedBackTex: Texture2D | null = null;
    private static sharedBackBaseTex: Texture2D | null = null;
    private static sharedBackCrestTex: Texture2D | null = null;
    private static sharedGlitterTex: Texture2D | null = null;
    private static sharedEyeTex: Texture2D | null = null;
    private static sharedMouthTex: Texture2D | null = null;
    private static sharedMissingPlaceholderTex: Texture2D | null = null;

    public static readonly DEFAULT_MAX_PRINT_CACHE_ENTRIES = 48;
    private static printCacheSoftLimit = CardPrintBuilder.DEFAULT_MAX_PRINT_CACHE_ENTRIES;

    private static createBucketCache(): CardTextureCache<Texture2D> {
        return new CardTextureCache<Texture2D>({
            maxEntries: CardPrintBuilder.printCacheSoftLimit,
            isValid: isTextureValid,
            onDispose: disposeGeneratedTexture,
        });
    }

    private static readonly caches: Record<PrintCacheBucket, CardTextureCache<Texture2D>> = {
        frontBase: CardPrintBuilder.createBucketCache(),
        frontPlaque: CardPrintBuilder.createBucketCache(),
        frontFallback: CardPrintBuilder.createBucketCache(),
        sideEdge: CardPrintBuilder.createBucketCache(),
        charBody: CardPrintBuilder.createBucketCache(),
        charJoy: CardPrintBuilder.createBucketCache(),
        charComposite: CardPrintBuilder.createBucketCache(),
    };

    /** Acquires one owner reference on shared card textures (`PackOpeningController` / `CardPrototypeController`). */
    public static acquireSharedScope(): void {
        this.sharedScopeRefCount++;
    }

    /** Releases one owner reference and destroys cached shared textures only when the active count reaches 0. */
    public static releaseSharedScope(): void {
        if (this.sharedScopeRefCount > 0) {
            this.sharedScopeRefCount--;
        }
        if (this.sharedScopeRefCount === 0) {
            this.releaseSharedTextures();
        }
    }

    public static getSharedScopeRefCount(): number {
        return this.sharedScopeRefCount;
    }

    public static setPrintCacheSoftLimit(maxEntries: number): number {
        this.printCacheSoftLimit = Math.max(1, Math.floor(maxEntries));
        let evicted = 0;
        for (const bucket of Object.keys(this.caches) as PrintCacheBucket[]) {
            evicted += this.caches[bucket].setMaxEntries(this.printCacheSoftLimit);
        }
        return evicted;
    }

    public static getPrintCacheSoftLimit(): number {
        return this.printCacheSoftLimit;
    }

    public static invalidateCardCaches(cardId: string): number {
        const prefix = `${cardId}:`;
        let count = 0;
        for (const bucket of Object.keys(this.caches) as PrintCacheBucket[]) {
            count += this.caches[bucket].invalidateWhere((k) => k === cardId || k.startsWith(prefix));
        }
        return count;
    }

    private static acquireFromBucket(
        bucket: PrintCacheBucket,
        key: string,
        estimatedBytes: number,
        builder: () => Texture2D,
    ): PrintTextureLease {
        const res = this.caches[bucket].acquire(key, estimatedBytes, builder);
        return {
            bucket,
            key: res.key,
            texture: res.value,
            released: false,
        };
    }

    public static releasePrintLease(lease: PrintTextureLease | null | undefined): boolean {
        if (!lease || lease.released) return false;
        lease.released = true;
        return this.caches[lease.bucket].release(lease.key, lease.texture);
    }

    public static acquireCachedFrontBase(
        card: CardDefinition,
        fullArtTexture?: Texture2D | null,
        style?: CardFrameStyleOptions,
    ): PrintTextureLease {
        const fullArt = isFullArtCard(card);
        const srcId = fullArt ? getTextureRuntimeId(fullArtTexture) : 0;
        const cfgHash = computeCardFrontConfigHash(card);
        const styleKey = computeFrameStyleCacheKey(style);
        const key = `${card.id}:fa=${fullArt ? 1 : 0}:src=${srcId}:cfg=${cfgHash}:sty=${styleKey}`;
        return this.acquireFromBucket('frontBase', key, BYTES_FRONT_PRINT, () =>
            this.buildFrontBaseTexture(card, undefined, fullArtTexture, style),
        );
    }

    public static acquireCachedPlaque(
        card: CardDefinition,
        variant: CardFoilVariant,
        style?: CardFrameStyleOptions,
    ): PrintTextureLease {
        const fullArt = isFullArtCard(card);
        const cfgHash = computeCardFrontConfigHash(card);
        const styleKey = computeFrameStyleCacheKey(style);
        const key = `${card.id}:${variant}:fa=${fullArt ? 1 : 0}:cfg=${cfgHash}:sty=${styleKey}`;
        return this.acquireFromBucket('frontPlaque', key, BYTES_FRONT_PRINT, () =>
            this.buildFrontPlaqueTexture(card, variant, undefined, style),
        );
    }

    public static acquireCachedCompositeFrontFallback(
        card: CardDefinition,
        variant: CardFoilVariant,
        fullArtTexture?: Texture2D | null,
        style?: CardFrameStyleOptions,
    ): PrintTextureLease {
        const fullArt = isFullArtCard(card);
        const srcId = fullArt ? getTextureRuntimeId(fullArtTexture) : 0;
        const cfgHash = computeCardFrontConfigHash(card);
        const styleKey = computeFrameStyleCacheKey(style);
        const key = `${card.id}:${variant}:fa=${fullArt ? 1 : 0}:src=${srcId}:cfg=${cfgHash}:sty=${styleKey}`;
        return this.acquireFromBucket('frontFallback', key, BYTES_FRONT_PRINT, () =>
            this.buildCompositeFrontFallbackTexture(card, variant, undefined, fullArtTexture, style),
        );
    }

    public static acquireCachedSide(edgeHex: string): PrintTextureLease {
        const key = edgeHex.toLowerCase();
        return this.acquireFromBucket('sideEdge', key, BYTES_SIDE_PRINT, () =>
            this.buildSideEdgeTexture(edgeHex),
        );
    }

    public static acquireCachedCharBody(card: CardDefinition, bodyTexture: Texture2D): PrintTextureLease {
        const texId = getTextureRuntimeId(bodyTexture);
        const key = `${card.id}:tex=${texId}:${card.character.resourcePath}`;
        return this.acquireFromBucket('charBody', key, BYTES_CHAR_PRINT, () =>
            this.buildCharacterBodyTexture(bodyTexture),
        );
    }

    public static acquireCachedCharJoy(card: CardDefinition): PrintTextureLease {
        const rigSig = computeCardRigSignature(card);
        const key = `${card.id}:${fnv1aHex(rigSig)}`;
        return this.acquireFromBucket('charJoy', key, BYTES_CHAR_PRINT, () =>
            this.buildCharacterJoyTexture(card),
        );
    }

    public static acquireCachedCompositeCharacter(
        card: CardDefinition,
        bodyTexture: Texture2D,
    ): PrintTextureLease {
        const texId = getTextureRuntimeId(bodyTexture);
        const rigSig = computeCardRigSignature(card);
        const key = `${card.id}:tex=${texId}:${fnv1aHex(rigSig)}`;
        return this.acquireFromBucket('charComposite', key, BYTES_CHAR_PRINT, () =>
            this.buildCharacterTexture(card, bodyTexture),
        );
    }

    public static getCachedPrintStats(): { uniqueTextures: number; scopeRefCount: number } {
        const d = this.getDetailedCacheStats();
        return {
            uniqueTextures: d.uniqueTextures,
            scopeRefCount: d.scopeRefCount,
        };
    }

    public static getDetailedCacheStats(): PrintCacheSummaryStats {
        const byBucket = {} as Record<PrintCacheBucket, CardTextureCacheStats>;
        let uniqueTextures = 0;
        let activeRefEntries = 0;
        let totalRefCount = 0;
        let estimatedBytes = 0;
        let peakEntries = 0;
        let peakBytes = 0;
        let hitCount = 0;
        let missCount = 0;
        let evictionCount = 0;
        let deferredDisposalCount = 0;

        for (const bucket of Object.keys(this.caches) as PrintCacheBucket[]) {
            const st = this.caches[bucket].getStats();
            byBucket[bucket] = st;
            uniqueTextures += st.entryCount;
            activeRefEntries += st.activeRefEntries;
            totalRefCount += st.totalRefCount;
            estimatedBytes += st.estimatedBytes;
            peakEntries += st.peakEntries;
            peakBytes += st.peakBytes;
            hitCount += st.hitCount;
            missCount += st.missCount;
            evictionCount += st.evictionCount;
            deferredDisposalCount += st.deferredDisposalCount;
        }

        return {
            uniqueTextures,
            scopeRefCount: this.sharedScopeRefCount,
            softLimit: this.printCacheSoftLimit,
            activeRefEntries,
            totalRefCount,
            estimatedBytes,
            peakEntries,
            peakBytes,
            hitCount,
            missCount,
            evictionCount,
            deferredDisposalCount,
            byBucket,
        };
    }

    /** Controlled geometric missing-asset placeholder (never substitutes Mochi on missing texture errors). */
    public static getSharedMissingPlaceholderTexture(): Texture2D {
        if (this.sharedMissingPlaceholderTex && this.sharedMissingPlaceholderTex.isValid) {
            return this.sharedMissingPlaceholderTex;
        }
        const size = 512;
        const [canvas, ctx] = createCanvas(size, size);
        ctx.clearRect(0, 0, size, size);

        ctx.fillStyle = 'rgba(28, 16, 36, 0.92)';
        drawRoundedRectPath(ctx, 48, 48, size - 96, size - 96, 40);
        ctx.fill();
        ctx.strokeStyle = '#ff6b8a';
        ctx.lineWidth = 10;
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 107, 138, 0.35)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(84, 84);
        ctx.lineTo(size - 84, size - 84);
        ctx.moveTo(size - 84, 84);
        ctx.lineTo(84, size - 84);
        ctx.stroke();

        ctx.fillStyle = '#ffe2ea';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '700 34px system-ui, sans-serif';
        ctx.fillText('MISSING ASSET', size * 0.5, size * 0.5);

        this.sharedMissingPlaceholderTex = canvasToTexture(canvas);
        return this.sharedMissingPlaceholderTex;
    }

    /**
     * Generates a self-made geometric test texture (zero commercial/external media) for verifying
     * `fullArtImage` cover rendering and round-trip restoration in tests/previewers.
     */
    public static createTestFullArtGeometricTexture(): Texture2D {
        const w = 1024;
        const h = 1434;
        const [canvas, ctx] = createCanvas(w, h);
        const bg = ctx.createLinearGradient(0, 0, w, h);
        bg.addColorStop(0.0, '#12183a');
        bg.addColorStop(0.5, '#2b2068');
        bg.addColorStop(1.0, '#0b3b4e');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        // Geometric prism rings & diamond emblem
        ctx.save();
        ctx.translate(w * 0.5, h * 0.44);
        for (let i = 0; i < 6; i++) {
            ctx.rotate(Math.PI / 6);
            ctx.strokeStyle = i % 2 === 0 ? 'rgba(120, 240, 255, 0.45)' : 'rgba(255, 204, 120, 0.45)';
            ctx.lineWidth = 8;
            ctx.strokeRect(-230, -230, 460, 460);
        }
        ctx.beginPath();
        ctx.moveTo(0, -180);
        ctx.lineTo(140, 0);
        ctx.lineTo(0, 180);
        ctx.lineTo(-140, 0);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.fill();
        ctx.strokeStyle = '#fff5cf';
        ctx.lineWidth = 10;
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.textAlign = 'center';
        ctx.font = '800 54px system-ui, sans-serif';
        ctx.fillText('FULL-ART TEST', w * 0.5, h * 0.82);
        ctx.font = '600 28px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(180, 236, 255, 0.86)';
        ctx.fillText('PROCEDURAL GEOMETRIC COVER', w * 0.5, h * 0.865);

        return canvasToTexture(canvas);
    }

    /** Shared cached 1024x1434 collector card back (`styles.css:1103-1175`). */
    public static getSharedBackTexture(): Texture2D {
        if (this.sharedBackTex && this.sharedBackTex.isValid) {
            return this.sharedBackTex;
        }
        this.sharedBackTex = this.buildBackTexture(undefined, true);
        return this.sharedBackTex;
    }

    /** Shared cached 1024x1434 collector card back WITHOUT central crest (`S2.3.3` layered shader). */
    public static getSharedBackBaseTexture(): Texture2D {
        if (this.sharedBackBaseTex && this.sharedBackBaseTex.isValid) {
            return this.sharedBackBaseTex;
        }
        this.sharedBackBaseTex = this.buildBackTexture(undefined, false);
        return this.sharedBackBaseTex;
    }

    /** Shared cached 256x256 circular holographic crest + gem for independent back hover scale. */
    public static getSharedBackCrestTexture(): Texture2D {
        if (this.sharedBackCrestTex && this.sharedBackCrestTex.isValid) {
            return this.sharedBackCrestTex;
        }
        const size = 256;
        const [canvas, ctx] = createCanvas(size, size);
        ctx.clearRect(0, 0, size, size);
        const cx = size * 0.5;
        const cy = size * 0.5;
        const r = size * 0.47;

        const crestGrad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.08, cx, cy, r);
        crestGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.45)');
        crestGrad.addColorStop(0.68, 'rgba(30, 38, 76, 0.88)');
        crestGrad.addColorStop(1.0, 'rgba(22, 28, 58, 0.94)');
        ctx.fillStyle = crestGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.globalAlpha = 0.24;
        ctx.fillStyle = createCssLinearGradient(ctx, cx - r, cy - r, r * 2, r * 2, {
            angleDeg: 112,
            stops: [
                { offset: 0.0, color: '#ff75a8' },
                { offset: 0.25, color: '#ffd166' },
                { offset: 0.5, color: '#9eff87' },
                { offset: 0.75, color: '#66e3ff' },
                { offset: 1.0, color: '#9c8aff' },
            ],
        });
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        ctx.restore();

        ctx.strokeStyle = 'rgba(238, 218, 168, 0.58)';
        ctx.lineWidth = Math.max(2, size * 0.018);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.save();
        ctx.fillStyle = '#fff6dc';
        ctx.shadowColor = 'rgba(255, 230, 168, 0.65)';
        ctx.shadowBlur = size * 0.08;
        ctx.font = `700 ${Math.round(size * 0.35)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(CARD_BACK_COPY.gemMark, cx, cy + size * 0.014);
        ctx.restore();

        this.sharedBackCrestTex = canvasToTexture(canvas);
        return this.sharedBackCrestTex;
    }

    /** Shared 128x128 normal eye sprite (`main.js:263-269`). */
    public static getSharedEyeTexture(): Texture2D {
        if (this.sharedEyeTex && this.sharedEyeTex.isValid) {
            return this.sharedEyeTex;
        }
        const size = 128;
        const [canvas, ctx] = createCanvas(size, size);
        ctx.clearRect(0, 0, size, size);
        const sx = size / 24;
        const sy = size / 28;
        ctx.save();
        ctx.scale(sx, sy);
        ctx.fillStyle = '#1b1417';
        ctx.beginPath();
        ctx.ellipse(12, 14, 9.5, 11.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(8.5, 9.5, 3.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.beginPath();
        ctx.arc(15.5, 18.2, 1.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        this.sharedEyeTex = canvasToTexture(canvas);
        return this.sharedEyeTex;
    }

    /** Shared 128x64 normal smile mouth sprite (`main.js:271-275`). */
    public static getSharedMouthTexture(): Texture2D {
        if (this.sharedMouthTex && this.sharedMouthTex.isValid) {
            return this.sharedMouthTex;
        }
        const w = 128;
        const h = 64;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);
        ctx.save();
        ctx.scale(w / 28, h / 14);
        ctx.strokeStyle = '#1b1417';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(4, 4.5);
        ctx.quadraticCurveTo(14, 13, 24, 4.5);
        ctx.stroke();
        ctx.restore();
        this.sharedMouthTex = canvasToTexture(canvas);
        return this.sharedMouthTex;
    }

    /** Explicit shared texture cleanup for stage shutdown. Prefer `releaseSharedScope()` when multiple views share scope. */
    public static releaseSharedTextures(): void {
        const list = [
            this.sharedBackTex,
            this.sharedBackBaseTex,
            this.sharedBackCrestTex,
            this.sharedGlitterTex,
            this.sharedEyeTex,
            this.sharedMouthTex,
            this.sharedMissingPlaceholderTex,
        ];
        for (const tex of list) {
            if (tex && tex.isValid) {
                tex.destroy();
            }
        }
        this.sharedBackTex = null;
        this.sharedBackBaseTex = null;
        this.sharedBackCrestTex = null;
        this.sharedGlitterTex = null;
        this.sharedEyeTex = null;
        this.sharedMouthTex = null;
        this.sharedMissingPlaceholderTex = null;

        for (const bucket of Object.keys(this.caches) as PrintCacheBucket[]) {
            this.caches[bucket].clearAll();
        }
    }

    /**
     * Shared cached 256x256 POT seamless deterministic glitter noise texture (`styles.css:76`):
     * `feTurbulence type='fractalNoise' baseFrequency='.82' seed='11'` + threshold alpha matrix.
     */
    public static getSharedGlitterTexture(): Texture2D {
        if (this.sharedGlitterTex && this.sharedGlitterTex.isValid) {
            return this.sharedGlitterTex;
        }
        const size = 256;
        const [canvas, ctx] = createCanvas(size, size);
        const img = ctx.createImageData(size, size);
        const data = img.data;

        for (let y = 0; y < size; y++) {
            const v = y / size;
            for (let x = 0; x < size; x++) {
                const u = x / size;
                // Deterministic multi-scale periodic fractal noise approximating baseFrequency=0.82
                const n0 = samplePeriodicNoise(u, v, 96, 11);
                const n1 = samplePeriodicNoise(u, v, 192, 47);
                const fine = periodicHash(x, y, size, 11);
                const n = n0 * 0.35 + n1 * 0.35 + fine * 0.3;
                const alphaF = Math.max(0, Math.min(1, 14.0 * n - 8.5));
                const idx = (y * size + x) * 4;
                data[idx] = 255;
                data[idx + 1] = 255;
                data[idx + 2] = 255;
                data[idx + 3] = Math.round(alphaF * 255);
            }
        }
        ctx.putImageData(img, 0, 0);
        this.sharedGlitterTex = canvasToTexture(canvas, undefined, true, true);
        return this.sharedGlitterTex;
    }

    /** Layer A (`1024x1434`): frame, bevel, starfield/matrix art window, vignette — or full-art cover. */
    public static buildFrontBaseTexture(
        card: CardDefinition,
        existing?: Texture2D,
        fullArtTexture?: Texture2D | null,
        style?: CardFrameStyleOptions,
    ): Texture2D {
        const w = CARD_PRINT_WIDTH;
        const h = CARD_PRINT_HEIGHT;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);
        if (isFullArtCard(card)) {
            drawFullArtCover(ctx, w, h, card, fullArtTexture, style);
        } else {
            drawBaseFrameAndWindow(ctx, w, h, card, style);
        }
        return canvasToTexture(canvas, existing);
    }

    /** Layer B (`1024x1434` transparent): semi-opaque matte plaque + foil stamp (stamp only on full-art). */
    public static buildFrontPlaqueTexture(
        card: CardDefinition,
        variant: CardFoilVariant,
        existing?: Texture2D,
        style?: CardFrameStyleOptions,
    ): Texture2D {
        const w = CARD_PRINT_WIDTH;
        const h = CARD_PRINT_HEIGHT;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);
        if (isFullArtCard(card)) {
            drawFoilStampOnly(ctx, w, h, variant);
        } else {
            drawPlaqueAndStamp(ctx, w, h, card, variant, style);
        }
        return canvasToTexture(canvas, existing);
    }

    /** Complete composite fallback texture (`1024x1434`, base + floor shadow + plaque + stamp). */
    public static buildCompositeFrontFallbackTexture(
        card: CardDefinition,
        variant: CardFoilVariant,
        existing?: Texture2D,
        fullArtTexture?: Texture2D | null,
        style?: CardFrameStyleOptions,
    ): Texture2D {
        const w = CARD_PRINT_WIDTH;
        const h = CARD_PRINT_HEIGHT;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);
        if (isFullArtCard(card)) {
            drawFullArtCover(ctx, w, h, card, fullArtTexture, style);
            drawFoilStampOnly(ctx, w, h, variant);
            return canvasToTexture(canvas, existing);
        }

        drawBaseFrameAndWindow(ctx, w, h, card, style);

        const winX = w * 0.064;
        const winY = h * 0.048;
        const winW = w * (1 - 0.064 * 2);
        const winH = h * (1 - 0.048 - 0.366);
        fillEllipticalRadialGradient(
            ctx,
            winX + winW * 0.24,
            winY + winH * (1 - 0.065 - 0.09),
            winW * 0.52,
            winH * 0.09,
            {
                centerXRatio: 0.5,
                centerYRatio: 0.5,
                radiusXRatio: 0.5,
                radiusYRatio: 0.5,
                stops: [
                    { offset: 0.0, color: 'rgba(0, 0, 0, 0.56)' },
                    { offset: 1.0, color: 'rgba(0, 0, 0, 0.0)' },
                ],
            },
        );
        drawPlaqueAndStamp(ctx, w, h, card, variant, style);
        return canvasToTexture(canvas, existing);
    }

    /** Legacy combined non-holo card front texture (`S2.3.1`). */
    public static buildFrontTexture(card: CardDefinition, existing?: Texture2D): Texture2D {
        return this.buildCompositeFrontFallbackTexture(card, 'none', existing);
    }

    public static buildBackTexture(existing?: Texture2D, includeCrest = true): Texture2D {
        const w = CARD_PRINT_WIDTH;
        const h = CARD_PRINT_HEIGHT;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);

        ctx.fillStyle = createCssLinearGradient(ctx, 0, 0, w, h, CARD_BACK_GRADIENT);
        ctx.fillRect(0, 0, w, h);

        fillEllipticalRadialGradient(ctx, 0, 0, w, h, {
            centerXRatio: 0.5,
            centerYRatio: 0.47,
            radiusXRatio: 0.58,
            radiusYRatio: 0.58,
            stops: [
                { offset: 0.0, color: 'rgba(124, 152, 255, 0.20)' },
                { offset: 1.0, color: 'rgba(124, 152, 255, 0.0)' },
            ],
        });

        ctx.save();
        const cx = w * 0.5;
        const cy = h * 0.47;
        const stepPx = (9 / 280) * h;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
        ctx.lineWidth = Math.max(1.5, w * 0.0022);
        for (let r = stepPx; r < h * 0.75; r += stepPx) {
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.restore();

        ctx.save();
        const outerR = w * 0.052;
        drawRoundedRectPath(ctx, 2, 2, w - 4, h - 4, outerR);
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.28)';
        ctx.lineWidth = Math.max(3, w * 0.005);
        ctx.stroke();
        ctx.restore();

        ctx.save();
        const sx = w / 200;
        const sy = h / 280;
        ctx.scale(sx, sy);

        drawRoundedRectPath(ctx, 14, 14, 172, 252, 10);
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.26)';
        ctx.lineWidth = 0.9;
        ctx.stroke();

        ctx.save();
        ctx.setLineDash([2.5, 3]);
        drawRoundedRectPath(ctx, 20, 20, 160, 240, 7);
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.14)';
        ctx.lineWidth = 0.65;
        ctx.stroke();
        ctx.restore();

        ctx.strokeStyle = 'rgba(228, 211, 168, 0.32)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(14, 34); ctx.lineTo(34, 14);
        ctx.moveTo(166, 14); ctx.lineTo(186, 34);
        ctx.moveTo(14, 246); ctx.lineTo(34, 266);
        ctx.moveTo(166, 266); ctx.lineTo(186, 246);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(228, 211, 168, 0.16)';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.arc(100, 132, 64, 0, Math.PI * 2);
        ctx.stroke();

        ctx.save();
        ctx.setLineDash([2, 3.5]);
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.26)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(100, 132, 53, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        for (const deg of [-32, 32]) {
            ctx.save();
            ctx.translate(100, 132);
            ctx.rotate((deg * Math.PI) / 180);
            ctx.strokeStyle = 'rgba(228, 211, 168, 0.22)';
            ctx.lineWidth = 0.75;
            ctx.beginPath();
            ctx.ellipse(0, 0, 62, 25, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }

        ctx.beginPath();
        ctx.moveTo(100, 62); ctx.lineTo(110, 122); ctx.lineTo(170, 132); ctx.lineTo(110, 142);
        ctx.lineTo(100, 202); ctx.lineTo(90, 142); ctx.lineTo(30, 132); ctx.lineTo(90, 122);
        ctx.closePath();
        ctx.fillStyle = 'rgba(228, 211, 168, 0.07)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.36)';
        ctx.lineWidth = 0.85;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(100, 84); ctx.lineTo(106, 126); ctx.lineTo(148, 132); ctx.lineTo(106, 138);
        ctx.lineTo(100, 180); ctx.lineTo(94, 138); ctx.lineTo(52, 132); ctx.lineTo(94, 126);
        ctx.closePath();
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.28)';
        ctx.lineWidth = 0.7;
        ctx.stroke();
        ctx.restore();

        if (includeCrest) {
            const crestX = w * 0.5;
            const crestY = h * 0.472;
            const crestR = w * 0.12;
            ctx.save();
            ctx.shadowColor = 'rgba(228, 211, 168, 0.28)';
            ctx.shadowBlur = w * 0.035;
            const crestGrad = ctx.createRadialGradient(
                crestX - crestR * 0.3,
                crestY - crestR * 0.35,
                crestR * 0.08,
                crestX,
                crestY,
                crestR,
            );
            crestGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.45)');
            crestGrad.addColorStop(0.68, 'rgba(30, 38, 76, 0.88)');
            crestGrad.addColorStop(1.0, 'rgba(22, 28, 58, 0.94)');
            ctx.fillStyle = crestGrad;
            ctx.beginPath();
            ctx.arc(crestX, crestY, crestR, 0, Math.PI * 2);
            ctx.fill();

            ctx.save();
            ctx.beginPath();
            ctx.arc(crestX, crestY, crestR, 0, Math.PI * 2);
            ctx.clip();
            ctx.globalAlpha = 0.22;
            ctx.fillStyle = createCssLinearGradient(ctx, crestX - crestR, crestY - crestR, crestR * 2, crestR * 2, {
                angleDeg: 112,
                stops: [
                    { offset: 0.0, color: '#ff75a8' },
                    { offset: 0.25, color: '#ffd166' },
                    { offset: 0.5, color: '#9eff87' },
                    { offset: 0.75, color: '#66e3ff' },
                    { offset: 1.0, color: '#9c8aff' },
                ],
            });
            ctx.fillRect(crestX - crestR, crestY - crestR, crestR * 2, crestR * 2);
            ctx.restore();

            ctx.shadowBlur = 0;
            ctx.strokeStyle = 'rgba(238, 218, 168, 0.58)';
            ctx.lineWidth = Math.max(2, w * 0.0045);
            ctx.beginPath();
            ctx.arc(crestX, crestY, crestR, 0, Math.PI * 2);
            ctx.stroke();

            ctx.fillStyle = '#fff6dc';
            ctx.shadowColor = 'rgba(255, 230, 168, 0.65)';
            ctx.shadowBlur = w * 0.025;
            ctx.font = `700 ${Math.round(w * 0.085)}px system-ui, -apple-system, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(CARD_BACK_COPY.gemMark, crestX, crestY + w * 0.004);
            ctx.restore();
        }

        ctx.save();
        const labelFont = Math.round(w * 0.031);
        ctx.font = `700 ${labelFont}px system-ui, -apple-system, sans-serif`;
        ctx.fillStyle = 'rgba(236, 222, 186, 0.64)';
        ctx.textBaseline = 'top';
        drawSpacedText(ctx, CARD_BACK_COPY.topLabel, w * 0.5, h * 0.115, labelFont * 0.24, 'center');

        ctx.textBaseline = 'bottom';
        drawSpacedText(ctx, CARD_BACK_COPY.bottomLabel, w * 0.5, h * (1 - 0.115), labelFont * 0.24, 'center');
        ctx.restore();

        return canvasToTexture(canvas, existing);
    }

    /** Clean character body + drop-shadow (`512x512`, no eyes/mouth baked for shader blinking/joy). */
    public static buildCharacterBodyTexture(
        bodyTexture: Texture2D,
        existing?: Texture2D,
    ): Texture2D {
        const size = CHAR_PRINT_SIZE;
        const [canvas, ctx] = createCanvas(size, size);
        ctx.clearRect(0, 0, size, size);

        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
        ctx.shadowBlur = size * 0.032;
        ctx.shadowOffsetY = size * 0.018;
        const imgData = (bodyTexture?.image as unknown as { data?: unknown })?.data ?? bodyTexture?.image;
        drawImageSourceToCanvas(ctx, imgData, 0, 0, size, size);
        ctx.restore();

        return canvasToTexture(canvas, existing);
    }

    /** Per-card Joy expression overlay (`512x512`) strictly ported from `joyOverlaySvg` (`main.js:277-292`). */
    public static buildCharacterJoyTexture(
        card: CardDefinition,
        existing?: Texture2D,
    ): Texture2D {
        const size = CHAR_PRINT_SIZE;
        const [canvas, ctx] = createCanvas(size, size);
        ctx.clearRect(0, 0, size, size);

        if (isCharacterRigActive(card)) {
            const rig = card.character;
            const eyeLeft = rig.eyeLeft!;
            const eyeRight = rig.eyeRight!;
            const mouth = rig.mouth!;
            const s = size / 100;
            const lx = eyeLeft.x + eyeLeft.size * 0.5;
            const ly = eyeLeft.y + eyeLeft.size * 0.55;
            const rx = eyeRight.x + eyeRight.size * 0.5;
            const ry = eyeRight.y + eyeRight.size * 0.55;
            const mx = mouth.x + mouth.width * 0.5;
            const my = mouth.y + 1.5;
            const r = eyeLeft.size * 0.48;

            ctx.save();
            ctx.scale(s, s);

            // Rosy cheeks
            ctx.fillStyle = 'rgba(255, 107, 139, 0.45)';
            ctx.beginPath();
            ctx.ellipse(lx - r * 0.9, ly + r * 1.05, r * 0.85, r * 0.48, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(rx + r * 0.9, ry + r * 1.05, r * 0.85, r * 0.48, 0, 0, Math.PI * 2);
            ctx.fill();

            // Arched happy eyes
            ctx.strokeStyle = '#1b1417';
            ctx.lineWidth = 2.4;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(lx - r, ly + r * 0.2);
            ctx.quadraticCurveTo(lx, ly - r * 1.05, lx + r, ly + r * 0.2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(rx - r, ry + r * 0.2);
            ctx.quadraticCurveTo(rx, ry - r * 1.05, rx + r, ry + r * 0.2);
            ctx.stroke();

            // Open happy mouth (`fill="#d9385a" stroke="#1b1417"`)
            ctx.fillStyle = '#d9385a';
            ctx.strokeStyle = '#1b1417';
            ctx.lineWidth = 1.8;
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(mx - 4.2, my);
            ctx.quadraticCurveTo(mx, my + 6.2, mx + 4.2, my);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.restore();
        }

        return canvasToTexture(canvas, existing);
    }

    public static buildCharacterTexture(
        card: CardDefinition,
        bodyTexture: Texture2D,
        existing?: Texture2D,
    ): Texture2D {
        const size = CHAR_PRINT_SIZE;
        const [canvas, ctx] = createCanvas(size, size);
        ctx.clearRect(0, 0, size, size);

        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
        ctx.shadowBlur = size * 0.032;
        ctx.shadowOffsetY = size * 0.018;
        const imgData = (bodyTexture?.image as unknown as { data?: unknown })?.data ?? bodyTexture?.image;
        drawImageSourceToCanvas(ctx, imgData, 0, 0, size, size);
        ctx.restore();

        if (isCharacterRigActive(card)) {
            const rig = card.character;
            const eyeLeft = rig.eyeLeft!;
            const eyeRight = rig.eyeRight!;
            const mouth = rig.mouth!;
            for (const eye of [eyeLeft, eyeRight]) {
                const ex = (eye.x / 100) * size;
                const ey = (eye.y / 100) * size;
                const ew = (eye.size / 100) * size;
                const eh = ew * 1.18;
                const cx = ex + ew * 0.5;
                const cy = ey + eh * 0.5;

                ctx.save();
                ctx.fillStyle = '#1b1417';
                ctx.beginPath();
                ctx.ellipse(cx, cy, ew * (9.5 / 24), eh * (11.5 / 28), 0, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = '#ffffff';
                ctx.beginPath();
                ctx.arc(ex + ew * (8.5 / 24), ey + eh * (9.5 / 28), ew * (3.3 / 24), 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
                ctx.beginPath();
                ctx.arc(ex + ew * (15.5 / 24), ey + eh * (18.2 / 28), ew * (1.4 / 24), 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }

            const mx = (mouth.x / 100) * size;
            const my = (mouth.y / 100) * size;
            const mw = (mouth.width / 100) * size;
            const mh = mw * 0.5;
            ctx.save();
            ctx.strokeStyle = '#1b1417';
            ctx.lineWidth = mw * (3.2 / 28);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(mx + mw * (4 / 28), my + mh * (4.5 / 14));
            ctx.quadraticCurveTo(mx + mw * 0.5, my + mh * (13 / 14), mx + mw * (24 / 28), my + mh * (4.5 / 14));
            ctx.stroke();
            ctx.restore();
        }

        return canvasToTexture(canvas, existing);
    }

    public static buildSideEdgeTexture(edgeHex: string, existing?: Texture2D): Texture2D {
        const w = SIDE_PRINT_WIDTH;
        const h = SIDE_PRINT_HEIGHT;
        const [canvas, ctx] = createCanvas(w, h);
        const [r, g, b] = hexToRgb01(edgeHex).map((c) => Math.round(c * 255));
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0.0, `rgb(${Math.min(255, r + 28)}, ${Math.min(255, g + 28)}, ${Math.min(255, b + 28)})`);
        grad.addColorStop(0.32, `rgb(${r}, ${g}, ${b})`);
        grad.addColorStop(0.55, `rgb(${Math.max(0, r - 20)}, ${Math.max(0, g - 20)}, ${Math.max(0, b - 20)})`);
        grad.addColorStop(1.0, `rgb(${Math.min(255, r + 10)}, ${Math.min(255, g + 10)}, ${Math.min(255, b + 10)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        return canvasToTexture(canvas, existing);
    }
}
