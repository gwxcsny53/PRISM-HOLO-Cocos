import { ImageAsset, Texture2D } from 'cc';
import { PACK_BRAND, type PackBrandConfig, type PackTheme } from '../../core/pack/PackThemeData';

export interface PackPrintStyleOptions {
    readonly mode?: 'procedural' | 'artwork';
    readonly logoTexture?: Texture2D | null;
    readonly frontArtworkTexture?: Texture2D | null;
    readonly backArtworkTexture?: Texture2D | null;
    readonly topSealArtworkTexture?: Texture2D | null;
    readonly bottomSealArtworkTexture?: Texture2D | null;
    readonly artworkFit?: 'cover' | 'stretch';
    readonly crimpRatio?: number;
    readonly godPackTheme?: PackTheme;
}

function getSourceDimensions(src: CanvasImageSource): { width: number; height: number } {
    if (src instanceof HTMLImageElement) {
        return { width: src.naturalWidth || src.width, height: src.naturalHeight || src.height };
    }
    if (src instanceof HTMLCanvasElement) {
        return { width: src.width, height: src.height };
    }
    if (typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap) {
        return { width: src.width, height: src.height };
    }
    const anySrc = src as { width?: number; height?: number };
    return { width: anySrc.width || 0, height: anySrc.height || 0 };
}

export function extractCanvasDrawable(tex: Texture2D, label: string): CanvasImageSource {
    if (!tex || !tex.isValid) {
        throw new Error(`Texture "${label}" is invalid or destroyed`);
    }
    const imgAsset = tex.image;
    const rawData = imgAsset?.data as unknown;
    if (
        rawData instanceof HTMLImageElement ||
        rawData instanceof HTMLCanvasElement ||
        (typeof ImageBitmap !== 'undefined' && rawData instanceof ImageBitmap)
    ) {
        const dims = getSourceDimensions(rawData);
        if (dims.width > 0 && dims.height > 0) {
            return rawData;
        }
    }
    if (ArrayBuffer.isView(rawData) && imgAsset && imgAsset.width > 0 && imgAsset.height > 0) {
        const w = imgAsset.width;
        const h = imgAsset.height;
        const [scratch, sCtx] = createCanvas(w, h);
        const bytes = new Uint8ClampedArray(rawData.buffer, rawData.byteOffset, Math.min(rawData.byteLength, w * h * 4));
        if (bytes.length === w * h * 4) {
            sCtx.putImageData(new ImageData(bytes, w, h), 0, 0);
            return scratch;
        }
    }
    throw new Error(
        `Texture "${label}" is GPU-only or compressed and cannot be drawn onto a 2D canvas; supply an uncompressed HTMLImageElement/HTMLCanvasElement/ImageBitmap Texture2D`,
    );
}

function drawImageFitted(
    ctx: CanvasRenderingContext2D,
    src: CanvasImageSource,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
    fit: 'cover' | 'stretch' | 'contain',
): void {
    const { width: sw, height: sh } = getSourceDimensions(src);
    if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;

    if (fit === 'stretch') {
        ctx.drawImage(src, dx, dy, dw, dh);
        return;
    }

    const srcRatio = sw / sh;
    const dstRatio = dw / dh;
    if (fit === 'contain') {
        let rw = dw;
        let rh = dh;
        if (srcRatio > dstRatio) {
            rh = dw / srcRatio;
        } else {
            rw = dh * srcRatio;
        }
        const rx = dx + (dw - rw) * 0.5;
        const ry = dy + (dh - rh) * 0.5;
        ctx.drawImage(src, rx, ry, rw, rh);
        return;
    }

    // 'cover'
    let sx = 0;
    let sy = 0;
    let sCropW = sw;
    let sCropH = sh;
    if (srcRatio > dstRatio) {
        sCropW = sh * dstRatio;
        sx = (sw - sCropW) * 0.5;
    } else {
        sCropH = sw / dstRatio;
        sy = (sh - sCropH) * 0.5;
    }
    ctx.drawImage(src, sx, sy, sCropW, sCropH, dx, dy, dw, dh);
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

function canvasToTexture(canvas: HTMLCanvasElement, existing?: Texture2D): Texture2D {
    const tex = existing ?? new Texture2D();
    const img = new ImageAsset(canvas);
    tex.image = img;
    tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
    tex.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
    return tex;
}

function drawRoundedRect(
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

/**
 * Generates crisp offscreen textures for the pack front print, back print,
 * per-pack randomized crease map, and mascot eye/mouth decals.
 */
export class PackPrintBuilder {
    public static buildFrontPrint(
        theme: PackTheme,
        isGodPack: boolean,
        existing?: Texture2D,
        brand: PackBrandConfig = PACK_BRAND,
        style?: PackPrintStyleOptions,
    ): Texture2D {
        const w = 1024;
        const h = 1484;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);

        if (style?.mode === 'artwork' && style.frontArtworkTexture) {
            const fit = style.artworkFit ?? 'cover';
            const frontSrc = extractCanvasDrawable(style.frontArtworkTexture, 'pack.frontArtworkPath');
            drawImageFitted(ctx, frontSrc, 0, 0, w, h, fit);

            const crimpRatio = style.crimpRatio ?? 0.068;
            if (style.topSealArtworkTexture) {
                const topSrc = extractCanvasDrawable(style.topSealArtworkTexture, 'pack.topSealArtworkPath');
                drawImageFitted(ctx, topSrc, 0, 0, w, Math.round(h * crimpRatio), fit);
            }
            if (style.bottomSealArtworkTexture) {
                const botSrc = extractCanvasDrawable(style.bottomSealArtworkTexture, 'pack.bottomSealArtworkPath');
                const botH = Math.round(h * crimpRatio);
                drawImageFitted(ctx, botSrc, 0, h - botH, w, botH, fit);
            }
            return canvasToTexture(canvas, existing);
        }

        // 1. Tear label (`styles.css:654-664`): left 8.5%, top 6.8% + 1.1% = 7.9%
        if (brand.tearHint.trim().length > 0) {
            ctx.save();
            ctx.font = `700 ${Math.round(w * 0.028)}px system-ui, -apple-system, sans-serif`;
            ctx.textBaseline = 'top';
            ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
            ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
            ctx.shadowBlur = 4;
            ctx.shadowOffsetY = 2;
            drawSpacedText(ctx, brand.tearHint, w * 0.085, h * 0.078, w * 0.005, 'left');
            ctx.restore();
        }

        // 2. Dashed tear guide (`styles.css:666-673`): left 5%..95%, top 11.4%
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
        ctx.lineWidth = 3;
        ctx.setLineDash([14, 10]);
        ctx.beginPath();
        ctx.moveTo(w * 0.05, h * 0.114);
        ctx.lineTo(w * 0.95, h * 0.114);
        ctx.stroke();
        ctx.restore();

        // 3. Foil inner frame (`styles.css:676-689`): x=[7.5%, 92.5%], y=[20.2%, 90.4%]
        const fx = w * 0.075;
        const fy = h * 0.202;
        const fw = w * 0.85;
        const fh = h * 0.702;
        const fr = w * 0.032;

        ctx.save();
        drawRoundedRect(ctx, fx, fy, fw, fh, fr);
        const frameGrad = ctx.createLinearGradient(0, fy, 0, fy + fh);
        frameGrad.addColorStop(0, 'rgba(255, 255, 255, 0.07)');
        frameGrad.addColorStop(0.26, 'rgba(255, 255, 255, 0.0)');
        frameGrad.addColorStop(1, 'rgba(0, 0, 0, 0.20)');
        ctx.fillStyle = frameGrad;
        ctx.fill();

        ctx.strokeStyle = isGodPack ? 'rgba(255, 224, 138, 0.34)' : 'rgba(255, 255, 255, 0.28)';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Subtle inner bevel line
        drawRoundedRect(ctx, fx + 3, fy + 3, fw - 6, fh - 6, Math.max(2, fr - 2));
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        // 4. Halo ring behind mascot (`styles.css:728-741`)
        const haloCx = fx + fw * 0.5;
        const haloCy = fy + fh * 0.52;
        const haloR = fw * 0.37;
        ctx.save();
        const haloGlow = ctx.createRadialGradient(haloCx, haloCy, 0, haloCx, haloCy, haloR);
        haloGlow.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
        haloGlow.addColorStop(0.68, 'rgba(255, 255, 255, 0.04)');
        haloGlow.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
        ctx.fillStyle = haloGlow;
        ctx.beginPath();
        ctx.arc(haloCx, haloCy, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.arc(haloCx, haloCy, haloR + 7, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = isGodPack ? 'rgba(255, 224, 138, 0.34)' : 'rgba(255, 255, 255, 0.24)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(haloCx, haloCy, haloR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // 5. Header: PRISM brand mark or custom logo + edition pill (`styles.css:691-725`)
        const headerY = fy + fw * 0.065;
        const logoSize = Math.round(w * 0.102);
        if (style?.logoTexture) {
            const logoSrc = extractCanvasDrawable(style.logoTexture, 'pack.logoResourcePath');
            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
            ctx.shadowBlur = 12;
            ctx.shadowOffsetY = 5;
            drawImageFitted(ctx, logoSrc, fx + fw * 0.068, headerY, fw * 0.46, logoSize * 1.15, 'contain');
            ctx.restore();
        } else if (brand.logo.trim().length > 0) {
            ctx.save();
            ctx.font = `800 ${logoSize}px system-ui, -apple-system, sans-serif`;
            ctx.textBaseline = 'top';
            const logoGrad = ctx.createLinearGradient(0, headerY, 0, headerY + logoSize);
            logoGrad.addColorStop(0.15, '#ffffff');
            logoGrad.addColorStop(1.0, 'rgba(230, 238, 255, 0.84)');
            ctx.fillStyle = logoGrad;
            ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
            ctx.shadowBlur = 12;
            ctx.shadowOffsetY = 5;
            drawSpacedText(ctx, brand.logo, fx + fw * 0.068, headerY, w * 0.011, 'left');
            ctx.restore();
        }

        // Edition tag pill on top-right
        ctx.save();
        const tagText = isGodPack
            ? style?.godPackTheme
                ? `${style.godPackTheme.name} · ${style.godPackTheme.code}`
                : 'GOD PACK · OMNI'
            : `${theme.name} · ${theme.code}`;
        const tagFontSize = Math.round(w * 0.025);
        ctx.font = `700 ${tagFontSize}px system-ui, -apple-system, sans-serif`;
        const padX = w * 0.026;
        const padY = w * 0.014;
        const textSpacing = w * 0.0025;
        const chars = Array.from(tagText);
        const textW = chars.reduce((s, c) => s + ctx.measureText(c).width, 0) + textSpacing * Math.max(0, chars.length - 1);
        const pillW = textW + padX * 2;
        const pillH = tagFontSize + padY * 2;
        const pillX = fx + fw * 0.932 - pillW;
        const pillY = headerY + logoSize * 0.45 - pillH * 0.5;

        drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
        ctx.fillStyle = isGodPack ? 'rgba(34, 24, 8, 0.68)' : 'rgba(8, 12, 28, 0.38)';
        ctx.fill();
        ctx.strokeStyle = isGodPack ? 'rgba(255, 218, 118, 0.78)' : 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.fillStyle = isGodPack ? '#ffe699' : 'rgba(255, 255, 255, 0.94)';
        ctx.textBaseline = 'middle';
        drawSpacedText(ctx, tagText, pillX + pillW * 0.5, pillY + pillH * 0.52, textSpacing, 'center');
        ctx.restore();

        // 6. Footer specs (`styles.css:743-773`)
        const hasFooterCopy =
            brand.microSpec.trim().length > 0 ||
            brand.footerLeft.trim().length > 0 ||
            brand.footerRight.trim().length > 0;
        if (hasFooterCopy) {
            ctx.save();
            const footLeftX = w * 0.12;
            const footRightX = w * 0.88;
            const footBottomY = h * (1 - 0.068 - 0.046);
            const microFont = Math.round(w * 0.022);
            const footFont = Math.round(w * 0.030);

            if (brand.microSpec.trim().length > 0) {
                ctx.font = `600 ${microFont}px system-ui, -apple-system, sans-serif`;
                ctx.fillStyle = 'rgba(255, 255, 255, 0.64)';
                ctx.textBaseline = 'bottom';
                drawSpacedText(ctx, brand.microSpec, w * 0.5, footBottomY, w * 0.003, 'center');
            }

            const ruleY = footBottomY - microFont - w * 0.018;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(footLeftX, ruleY);
            ctx.lineTo(footRightX, ruleY);
            ctx.stroke();

            const rowY = ruleY - w * 0.015;
            ctx.font = `700 ${footFont}px system-ui, -apple-system, sans-serif`;
            ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
            if (brand.footerLeft.trim().length > 0) {
                drawSpacedText(ctx, brand.footerLeft, footLeftX, rowY, w * 0.0032, 'left');
            }
            if (brand.footerRight.trim().length > 0) {
                drawSpacedText(ctx, brand.footerRight, footRightX, rowY, w * 0.0032, 'right');
            }
            ctx.restore();
        }

        return canvasToTexture(canvas, existing);
    }

    public static buildBackPrint(
        isGodPack: boolean,
        existing?: Texture2D,
        brand: PackBrandConfig = PACK_BRAND,
        style?: PackPrintStyleOptions,
    ): Texture2D {
        const w = 1024;
        const h = 1484;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);

        if (style?.mode === 'artwork' && style.backArtworkTexture) {
            const fit = style.artworkFit ?? 'cover';
            const backSrc = extractCanvasDrawable(style.backArtworkTexture, 'pack.backArtworkPath');
            drawImageFitted(ctx, backSrc, 0, 0, w, h, fit);

            const crimpRatio = style.crimpRatio ?? 0.068;
            if (style.topSealArtworkTexture) {
                const topSrc = extractCanvasDrawable(style.topSealArtworkTexture, 'pack.topSealArtworkPath');
                drawImageFitted(ctx, topSrc, 0, 0, w, Math.round(h * crimpRatio), fit);
            }
            if (style.bottomSealArtworkTexture) {
                const botSrc = extractCanvasDrawable(style.bottomSealArtworkTexture, 'pack.bottomSealArtworkPath');
                const botH = Math.round(h * crimpRatio);
                drawImageFitted(ctx, botSrc, 0, h - botH, w, botH, fit);
            }
            return canvasToTexture(canvas, existing);
        }

        // 1. Back print box (`styles.css:788-817`): left 10%, right 10%, top 22%
        const bx = w * 0.10;
        const by = h * 0.22;
        const bw = w * 0.80;
        const bh = h * 0.34;
        const br = w * 0.028;

        ctx.save();
        drawRoundedRect(ctx, bx, by, bw, bh, br);
        ctx.fillStyle = 'rgba(6, 10, 24, 0.24)';
        ctx.fill();
        ctx.strokeStyle = isGodPack ? 'rgba(255, 224, 138, 0.30)' : 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        const centerX = w * 0.5;
        const markSize = Math.round(w * 0.088);
        if (style?.logoTexture) {
            const logoSrc = extractCanvasDrawable(style.logoTexture, 'pack.logoResourcePath');
            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
            ctx.shadowBlur = 10;
            drawImageFitted(ctx, logoSrc, centerX - bw * 0.24, by + bh * 0.12, bw * 0.48, markSize * 1.15, 'contain');
            ctx.restore();
        } else if (brand.logo.trim().length > 0) {
            ctx.font = `800 ${markSize}px system-ui, -apple-system, sans-serif`;
            ctx.textBaseline = 'top';
            ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
            ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
            ctx.shadowBlur = 10;
            drawSpacedText(ctx, brand.logo, centerX, by + bh * 0.14, w * 0.009, 'center');
            ctx.shadowBlur = 0;
        }

        if (brand.backHeadline.trim().length > 0) {
            const lines = brand.backHeadline.split('\n');
            const blurbSize = Math.round(w * 0.036);
            ctx.font = `500 ${blurbSize}px system-ui, -apple-system, sans-serif`;
            ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
            ctx.textAlign = 'center';
            ctx.fillText(lines[0] ?? '', centerX, by + bh * 0.43);
            ctx.fillText(lines[1] ?? '', centerX, by + bh * 0.56);
        }

        if (brand.backSpec.trim().length > 0) {
            const specSize = Math.round(w * 0.021);
            ctx.font = `600 ${specSize}px system-ui, -apple-system, sans-serif`;
            ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
            drawSpacedText(ctx, brand.backSpec, centerX, by + bh * 0.76, w * 0.0025, 'center');
        }
        ctx.restore();

        // 2. Back barcode (`styles.css:819-836`): left 28%..72%, bottom 6.8%+6% = 12.8%, height 9.2%
        const codeX = w * 0.28;
        const codeW = w * 0.44;
        const codeH = h * 0.092;
        const codeY = h * (1 - 0.068 - 0.06) - codeH;

        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.32)';
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 4;
        drawRoundedRect(ctx, codeX, codeY, codeW, codeH, 10);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.fill();
        ctx.restore();

        // Crisp repeating barcode bars matching `styles.css:828-833`
        const padX = 24;
        const padY = 16;
        const innerX = codeX + padX;
        const innerW = codeW - padX * 2;
        const innerY = codeY + padY;
        const innerH = codeH - padY * 2;
        const pattern = [6, 3, 3, 9, 9, 6]; // bar, gap, bar, gap, bar, gap
        ctx.fillStyle = '#101218';
        let cx = innerX;
        let pIdx = 0;
        while (cx < innerX + innerW - 2) {
            const barW = Math.min(pattern[pIdx % pattern.length], innerX + innerW - cx);
            if (pIdx % 2 === 0 && barW > 0) {
                ctx.fillRect(cx, innerY, barW, innerH);
            }
            cx += barW;
            pIdx++;
        }

        return canvasToTexture(canvas, existing);
    }

    /**
     * Generates a pre-baked foil crease & bottom fold shadow map once per pack (`main.js:421-448`).
     * Red channel = top random specular streaks; Green channel = bottom fold shadows.
     */
    public static buildCreaseMap(existing?: Texture2D): Texture2D {
        const w = 512;
        const h = 512;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, w, h);

        // Top specular streaks (`v = 0.068 .. 0.16`) -> written into Red channel
        ctx.save();
        for (let x = 0; x < w; ) {
            const streakW = (0.5 + Math.random() * 2.0) * (w / 100);
            const streakH = (3.2 + Math.random() * 5.2) * (h / 100);
            const alpha = 0.10 + Math.random() * 0.34;
            const y0 = 0.068 * h;
            const g = ctx.createLinearGradient(0, y0, 0, y0 + streakH);
            g.addColorStop(0, `rgba(255, 0, 0, ${(alpha * 0.85).toFixed(3)})`);
            g.addColorStop(1, 'rgba(255, 0, 0, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(x, y0, streakW, streakH);
            x += streakW + Math.random() * 1.4 * (w / 100);
        }
        ctx.restore();

        // Bottom scalloped fold shadow (`v = 0.86 .. 0.932`) -> additive Green channel
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(0, 255, 0, 0.72)';
        ctx.beginPath();
        ctx.moveTo(0, 0.932 * h);
        ctx.lineTo(0, 0.916 * h);
        for (let x = 0; x < w; ) {
            const segW = (2.5 + Math.random() * 4.3) * (w / 100);
            const peakX = x + segW * (0.35 + Math.random() * 0.3);
            const peakY = (0.866 + Math.random() * 0.034) * h;
            x = Math.min(w, x + segW);
            const endY = (0.911 + Math.random() * 0.006) * h;
            ctx.quadraticCurveTo(peakX, peakY, x, endY);
        }
        ctx.lineTo(w, 0.932 * h);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        return canvasToTexture(canvas, existing);
    }

    public static buildEyeTexture(): Texture2D {
        const w = 128;
        const h = 150;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);

        const sx = w / 24;
        const sy = h / 28;
        ctx.fillStyle = '#1b1417';
        ctx.beginPath();
        ctx.ellipse(12 * sx, 14 * sy, 9.5 * sx, 11.5 * sy, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(8.5 * sx, 9.5 * sy, 3.3 * sx, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.beginPath();
        ctx.arc(15.5 * sx, 18.2 * sy, 1.4 * sx, 0, Math.PI * 2);
        ctx.fill();

        return canvasToTexture(canvas);
    }

    public static buildMouthTexture(): Texture2D {
        const w = 140;
        const h = 70;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);

        const s = w / 28;
        ctx.strokeStyle = '#1b1417';
        ctx.lineWidth = 3.2 * s;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(4 * s, 4.5 * s);
        ctx.quadraticCurveTo(14 * s, 13 * s, 24 * s, 4.5 * s);
        ctx.stroke();

        return canvasToTexture(canvas);
    }

    /**
     * One-time composite `rig-ouch` overlay texture (`main.js:294-306`) matching 100x100 mascot-slot UVs:
     * squeezed `> <` eyes + wavy shocked mouth.
     */
    public static buildOuchTexture(
        rig: {
            eyeLeft: { x: number; y: number; size: number };
            eyeRight: { x: number; y: number; size: number };
            mouth: { x: number; y: number; width: number };
        },
    ): Texture2D {
        const w = 512;
        const h = 512;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);

        const sPx = w / 100;
        const lx = rig.eyeLeft.x + rig.eyeLeft.size * 0.5;
        const ly = rig.eyeLeft.y + rig.eyeLeft.size * 0.55;
        const rx = rig.eyeRight.x + rig.eyeRight.size * 0.5;
        const ry = rig.eyeRight.y + rig.eyeRight.size * 0.55;
        const mx = rig.mouth.x + rig.mouth.width * 0.5;
        const my = rig.mouth.y + 2.2;
        const s = rig.eyeLeft.size * 0.46;

        ctx.strokeStyle = '#1b1417';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.lineWidth = 2.5 * sPx;
        ctx.beginPath();
        ctx.moveTo((lx - s) * sPx, (ly - s * 0.75) * sPx);
        ctx.lineTo((lx + s * 0.85) * sPx, ly * sPx);
        ctx.lineTo((lx - s) * sPx, (ly + s * 0.75) * sPx);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo((rx + s) * sPx, (ry - s * 0.75) * sPx);
        ctx.lineTo((rx - s * 0.85) * sPx, ry * sPx);
        ctx.lineTo((rx + s) * sPx, (ry + s * 0.75) * sPx);
        ctx.stroke();

        ctx.lineWidth = 2.2 * sPx;
        ctx.beginPath();
        ctx.moveTo((mx - 4.6) * sPx, (my + 1.2) * sPx);
        ctx.quadraticCurveTo((mx - 2.3) * sPx, (my - 1.6) * sPx, mx * sPx, (my + 1.2) * sPx);
        ctx.quadraticCurveTo((mx + 2.3) * sPx, (my + 4.0) * sPx, (mx + 4.6) * sPx, (my + 1.2) * sPx);
        ctx.stroke();

        return canvasToTexture(canvas);
    }

    /**
     * One-time cyan sweat teardrop texture matching `main.js:307-310` (`viewBox="0 0 20 28"`).
     */
    public static buildSweatTexture(): Texture2D {
        const w = 100;
        const h = 140;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);

        const sx = w / 20;
        const sy = h / 28;
        ctx.beginPath();
        ctx.moveTo(10 * sx, 1 * sy);
        ctx.bezierCurveTo(10 * sx, 1 * sy, 18 * sx, 12 * sy, 18 * sx, 18.5 * sy);
        ctx.arc(10 * sx, 18.5 * sy, 8 * sx, 0, Math.PI, false);
        ctx.bezierCurveTo(2 * sx, 12 * sy, 10 * sx, 1 * sy, 10 * sx, 1 * sy);
        ctx.closePath();

        ctx.fillStyle = '#5ce1ff';
        ctx.fill();
        ctx.lineWidth = 1.4 * sx;
        ctx.strokeStyle = '#1b6ca8';
        ctx.stroke();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.beginPath();
        ctx.ellipse(7.2 * sx, 17 * sy, 2 * sx, 3.2 * sy, 0, 0, Math.PI * 2);
        ctx.fill();

        return canvasToTexture(canvas);
    }
}
