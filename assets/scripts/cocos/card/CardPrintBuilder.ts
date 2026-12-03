import { ImageAsset, Texture2D } from 'cc';
import {
    CARD_BACK_COPY,
    CARD_BACK_GRADIENT,
    type CardDefinition,
    type LinearGradientSpec,
    type RadialGradientSpec,
    hexToRgb01,
} from '../../core/card/CardData';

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
    tex.image = new ImageAsset(canvas);
    tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
    tex.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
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

/**
 * Converts a CSS linear-gradient angle (`0deg = bottom->top`, `90deg = left->right`,
 * `180deg = top->bottom`) into exact box endpoints in Canvas 2D coordinates.
 */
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

/**
 * Renders a CSS `radial-gradient(rx% ry% at cx% cy%, ...)` ellipse inside the target box.
 */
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
        typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement ||
        typeof HTMLCanvasElement !== 'undefined' && src instanceof HTMLCanvasElement ||
        typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap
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

/**
 * Generates crisp offscreen textures (1024x1434 front/back matching strict 5:7 proportion,
 * independent transparent character texture, and laminated side edge strip).
 */
export class CardPrintBuilder {
    public static buildFrontTexture(card: CardDefinition, existing?: Texture2D): Texture2D {
        const w = 1024;
        const h = 1434;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);

        // 1. Metallic Card Frame gradient (`cards-config.js:57`)
        ctx.fillStyle = createCssLinearGradient(ctx, 0, 0, w, h, card.frameGradient);
        ctx.fillRect(0, 0, w, h);

        // 2. Inner bevel frame (`styles.css:1227-1235`: inset 2.8% 3.8%, radius 3.8cqw)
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

        // 3. Art window (`styles.css:1237-1277`: left/right 6.4%, top 4.8%, height 58.6%, radius 3.2cqw)
        const winX = w * 0.064;
        const winY = h * 0.048;
        const winW = w * (1 - 0.064 * 2);
        const winH = h * 0.586;
        const winR = w * 0.032;

        ctx.save();
        drawRoundedRectPath(ctx, winX, winY, winW, winH, winR);
        ctx.clip();

        // Linear gradient base + radial glow layers (`cards-config.js:61-64`)
        ctx.fillStyle = createCssLinearGradient(ctx, winX, winY, winW, winH, card.windowLinearGradient);
        ctx.fillRect(winX, winY, winW, winH);
        for (const radLayer of card.windowRadialLayers) {
            fillEllipticalRadialGradient(ctx, winX, winY, winW, winH, radLayer);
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

        // .art-floor-shadow (`styles.css:1262-1277`: left/right 24%, bottom 6.5%, height 9%)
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

        // Inner top shadow & crisp art window border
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

        // 4. Collectible Plaque (`styles.css:1280-1363`: left/right 6.4%, top 65.4%, bottom 4.8%)
        const plX = w * 0.064;
        const plY = h * 0.654;
        const plW = w * (1 - 0.064 * 2);
        const plH = h * (1 - 0.654 - 0.048);
        const plR = w * 0.03;
        const [tr, tg, tb] = hexToRgb01(card.textColor).map((c) => Math.round(c * 255));

        ctx.save();
        // Drop shadow under plaque
        ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
        ctx.shadowBlur = w * 0.014;
        ctx.shadowOffsetY = w * 0.005;
        drawRoundedRectPath(ctx, plX, plY, plW, plH, plR);
        ctx.fillStyle = createCssLinearGradient(ctx, plX, plY, plW, plH, card.plaqueGradient);
        ctx.fill();
        ctx.restore();

        // Plaque border
        ctx.save();
        drawRoundedRectPath(ctx, plX, plY, plW, plH, plR);
        ctx.strokeStyle = `rgba(${tr}, ${tg}, ${tb}, 0.22)`;
        ctx.lineWidth = Math.max(2, w * 0.0024);
        ctx.stroke();
        ctx.restore();

        const padX = w * 0.042;
        const padTop = w * 0.034;
        const padBot = w * 0.030;
        const contentX = plX + padX;
        const contentR = plX + plW - padX;
        const contentTop = plY + padTop;
        const contentBot = plY + plH - padBot;

        // 4a. Head row: Title ("Mochi") + Tag pill ("SPARK")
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
        const tagChars = Array.from(card.tag);
        const tagTextW =
            tagChars.reduce((acc, ch) => acc + ctx.measureText(ch).width, 0) +
            tagSpacing * Math.max(0, tagChars.length - 1);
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

        // 4b. Trait line ("初生暖焰 · Ember Puff")
        const traitY = contentTop + (contentBot - contentTop) * 0.45;
        ctx.font = `500 ${Math.round(w * 0.0335)}px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif`;
        ctx.fillStyle = `rgba(${tr}, ${tg}, ${tb}, 0.72)`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(card.trait, contentX, traitY);

        // 4c. Foot separator hairline + serial & rarity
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

        // Rarity diamond gem slightly gold-tinted (`styles.css:1355-1357`)
        const gemX = contentR - rWidth - w * 0.012;
        ctx.fillStyle = `rgb(${Math.round(tr * 0.3 + 217 * 0.7)}, ${Math.round(tg * 0.3 + 155 * 0.7)}, ${Math.round(tb * 0.3 + 38 * 0.7)})`;
        ctx.textAlign = 'right';
        ctx.fillText(card.rarityMark, gemX, footTextY);
        ctx.restore();

        return canvasToTexture(canvas, existing);
    }

    public static buildBackTexture(existing?: Texture2D): Texture2D {
        const w = 1024;
        const h = 1434;
        const [canvas, ctx] = createCanvas(w, h);
        ctx.clearRect(0, 0, w, h);

        // 1. Dark base gradient (`styles.css:1110-1114`)
        ctx.fillStyle = createCssLinearGradient(ctx, 0, 0, w, h, CARD_BACK_GRADIENT);
        ctx.fillRect(0, 0, w, h);

        // Central subtle radial glow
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

        // Subtle concentric repeating radial rings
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

        // Subtle outer border (`1.5px solid rgba(228, 211, 168, 0.28)`)
        ctx.save();
        const outerR = w * 0.052;
        drawRoundedRectPath(ctx, 2, 2, w - 4, h - 4, outerR);
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.28)';
        ctx.lineWidth = Math.max(3, w * 0.005);
        ctx.stroke();
        ctx.restore();

        // 2. Guilloché SVG geometric lattice scaled from `viewBox="0 0 200 280"` (`main.js:1078-1088`)
        ctx.save();
        const sx = w / 200;
        const sy = h / 280;
        ctx.scale(sx, sy);

        // Outer frame (14,14,172,252 rx=10)
        drawRoundedRectPath(ctx, 14, 14, 172, 252, 10);
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.26)';
        ctx.lineWidth = 0.9;
        ctx.stroke();

        // Inner dashed frame (20,20,160,240 rx=7)
        ctx.save();
        ctx.setLineDash([2.5, 3]);
        drawRoundedRectPath(ctx, 20, 20, 160, 240, 7);
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.14)';
        ctx.lineWidth = 0.65;
        ctx.stroke();
        ctx.restore();

        // Corner bevel diagonals
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.32)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(14, 34); ctx.lineTo(34, 14);
        ctx.moveTo(166, 14); ctx.lineTo(186, 34);
        ctx.moveTo(14, 246); ctx.lineTo(34, 266);
        ctx.moveTo(166, 266); ctx.lineTo(186, 246);
        ctx.stroke();

        // Outer circle r=64
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.16)';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.arc(100, 132, 64, 0, Math.PI * 2);
        ctx.stroke();

        // Dashed circle r=53
        ctx.save();
        ctx.setLineDash([2, 3.5]);
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.26)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(100, 132, 53, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Twin rotated orbital ellipses (-32deg, +32deg)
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

        // Large 4-point compass star
        ctx.beginPath();
        ctx.moveTo(100, 62); ctx.lineTo(110, 122); ctx.lineTo(170, 132); ctx.lineTo(110, 142);
        ctx.lineTo(100, 202); ctx.lineTo(90, 142); ctx.lineTo(30, 132); ctx.lineTo(90, 122);
        ctx.closePath();
        ctx.fillStyle = 'rgba(228, 211, 168, 0.07)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.36)';
        ctx.lineWidth = 0.85;
        ctx.stroke();

        // Inner 4-point star
        ctx.beginPath();
        ctx.moveTo(100, 84); ctx.lineTo(106, 126); ctx.lineTo(148, 132); ctx.lineTo(106, 138);
        ctx.lineTo(100, 180); ctx.lineTo(94, 138); ctx.lineTo(52, 132); ctx.lineTo(94, 126);
        ctx.closePath();
        ctx.strokeStyle = 'rgba(228, 211, 168, 0.28)';
        ctx.lineWidth = 0.7;
        ctx.stroke();
        ctx.restore();

        // 3. Central crest (`styles.css:1129-1155`: center x=50%, y=47.2%, diameter 24% width)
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

        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(238, 218, 168, 0.58)';
        ctx.lineWidth = Math.max(2, w * 0.0045);
        ctx.stroke();

        // Center gem mark
        ctx.fillStyle = '#fff6dc';
        ctx.shadowColor = 'rgba(255, 230, 168, 0.65)';
        ctx.shadowBlur = w * 0.025;
        ctx.font = `700 ${Math.round(w * 0.085)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(CARD_BACK_COPY.gemMark, crestX, crestY + w * 0.004);
        ctx.restore();

        // 4. Top & bottom collector labels (`styles.css:1157-1175`: top 11.5%, bottom 11.5%, 3.1cqw)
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

    /**
     * Composites the loaded character body PNG with subtle drop shadow plus rigged eyes & smile mouth
     * onto an independent transparent texture for the floating Character Quad.
     */
    public static buildCharacterTexture(
        card: CardDefinition,
        bodyTexture: Texture2D,
        existing?: Texture2D,
    ): Texture2D {
        const size = 512;
        const [canvas, ctx] = createCanvas(size, size);
        ctx.clearRect(0, 0, size, size);

        // Draw character PNG body with drop-shadow (`styles.css:1424-1426`)
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
        ctx.shadowBlur = size * 0.032;
        ctx.shadowOffsetY = size * 0.018;
        const imgData = (bodyTexture.image as unknown as { data?: unknown })?.data ?? bodyTexture.image;
        drawImageSourceToCanvas(ctx, imgData, 0, 0, size, size);
        ctx.restore();

        const rig = card.character;
        if (rig.rigged && rig.eyeLeft && rig.eyeRight && rig.mouth) {
            for (const eye of [rig.eyeLeft, rig.eyeRight]) {
                const ex = (eye.x / 100) * size;
                const ey = (eye.y / 100) * size;
                const ew = (eye.size / 100) * size;
                const eh = ew * 1.18;
                const cx = ex + ew * 0.5;
                const cy = ey + eh * 0.5;

                // Sclera/iris ellipse (`main.js:265-268`)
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

            // Smile mouth (`main.js:271-274`)
            const mx = (rig.mouth.x / 100) * size;
            const my = (rig.mouth.y / 100) * size;
            const mw = (rig.mouth.width / 100) * size;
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

    /**
     * Generates a laminated cardstock side-wall texture matching CSS 3-layer card edges.
     */
    public static buildSideEdgeTexture(edgeHex: string, existing?: Texture2D): Texture2D {
        const w = 16;
        const h = 64;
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
