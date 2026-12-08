import { Color, Graphics, Label, Layers, Node, UIOpacity, UITransform } from 'cc';
import type { PullBannerFrame } from '../../core/effects/PullBannerController';

export interface PullBannerScreenRect {
    left: number;
    top: number;
    width: number;
    height: number;
}

/**
 * UI-layer floating high-rarity / God Pack pill banner (`styles.css:274-331`).
 * Lives under `UICamera` so stage shake does not move it, centered at `top: 74px`,
 * never intercepts pointer events, and updates zero-allocation per frame.
 */
export class PullBannerView {
    public readonly node: Node;
    private readonly uiOpacity: UIOpacity;
    private readonly uiTransform: UITransform;
    private readonly bg: Graphics;
    private readonly kickerLabel: Label;
    private readonly titleLabel: Label;

    private lastKicker = '';
    private lastTitle = '';
    private lastPillWidth = 240;
    private readonly pillHeight = 58;
    private lastRenderedLeft = 0;
    private lastRenderedTop = 74;
    private visible = false;
    private destroyed = false;

    private bgFillColor = new Color(11, 16, 14, 240);
    private borderStrokeColor = new Color(236, 198, 108, 165);

    constructor(uiParent: Node, uiLayer: number = Layers.Enum.UI_2D) {
        this.node = new Node('PullBannerPill');
        this.node.layer = uiLayer;
        this.node.parent = uiParent;
        this.uiTransform = this.node.addComponent(UITransform);
        this.uiTransform.setContentSize(this.lastPillWidth, this.pillHeight);
        this.uiOpacity = this.node.addComponent(UIOpacity);
        this.uiOpacity.opacity = 0;

        this.bg = this.node.addComponent(Graphics);

        const kickerNode = new Node('BannerKicker');
        kickerNode.layer = uiLayer;
        kickerNode.parent = this.node;
        kickerNode.setPosition(0, 12, 0);
        kickerNode.addComponent(UITransform).setContentSize(360, 18);
        this.kickerLabel = kickerNode.addComponent(Label);
        this.kickerLabel.fontSize = 10;
        this.kickerLabel.lineHeight = 14;
        this.kickerLabel.isBold = true;
        this.kickerLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
        this.kickerLabel.verticalAlign = Label.VerticalAlign.CENTER;
        this.kickerLabel.color = new Color(245, 202, 105, 255);
        this.kickerLabel.string = '';

        const titleNode = new Node('BannerTitle');
        titleNode.layer = uiLayer;
        titleNode.parent = this.node;
        titleNode.setPosition(0, -8, 0);
        titleNode.addComponent(UITransform).setContentSize(380, 24);
        this.titleLabel = titleNode.addComponent(Label);
        this.titleLabel.fontSize = 14;
        this.titleLabel.lineHeight = 20;
        this.titleLabel.isBold = true;
        this.titleLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
        this.titleLabel.verticalAlign = Label.VerticalAlign.CENTER;
        this.titleLabel.color = new Color(255, 246, 220, 255);
        this.titleLabel.string = '';

        this.redrawPill(this.lastPillWidth);
        this.node.active = false;
    }

    public setStyle(style?: {
        backgroundColor?: string;
        textColor?: string;
        kickerColor?: string;
    }): void {
        if (!style) return;
        const parse = (c: string | undefined, fallback: Color): Color => {
            if (!c) return fallback;
            const s = c.trim();
            if (s.startsWith('#')) {
                const hex = s.slice(1);
                if (hex.length === 6) {
                    return new Color(
                        parseInt(hex.slice(0, 2), 16),
                        parseInt(hex.slice(2, 4), 16),
                        parseInt(hex.slice(4, 6), 16),
                        255,
                    );
                }
            }
            const m = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/i.exec(s);
            if (m) {
                return new Color(
                    Math.round(Number(m[1])),
                    Math.round(Number(m[2])),
                    Math.round(Number(m[3])),
                    m[4] !== undefined ? Math.round(Number(m[4]) * 255) : 255,
                );
            }
            return fallback;
        };
        if (style.backgroundColor) {
            this.bgFillColor = parse(style.backgroundColor, this.bgFillColor);
            this.redrawPill(this.lastPillWidth);
        }
        if (style.kickerColor) {
            const kc = parse(style.kickerColor, this.kickerLabel.color);
            this.kickerLabel.color = kc;
            this.borderStrokeColor = new Color(kc.r, kc.g, kc.b, 175);
            this.redrawPill(this.lastPillWidth);
        }
        if (style.textColor) {
            this.titleLabel.color = parse(style.textColor, this.titleLabel.color);
        }
    }

    public applyFrame(frame: PullBannerFrame, viewportW: number, viewportH: number, uiHeight = viewportH): void {
        if (this.destroyed) return;
        this.visible = frame.visible;
        if (!frame.visible) {
            if (this.node.active) {
                this.node.active = false;
            }
            this.uiOpacity.opacity = 0;
            return;
        }

        if (!this.node.active) {
            this.node.active = true;
        }

        const cssToUi = uiHeight / Math.max(1, viewportH);
        const maxPillW = Math.max(180, viewportW - 28);
        if (frame.kicker !== this.lastKicker || frame.title !== this.lastTitle || maxPillW !== this.lastPillWidth) {
            this.lastKicker = frame.kicker;
            this.lastTitle = frame.title;
            this.kickerLabel.string = frame.kicker;
            this.titleLabel.string = frame.title;

            const estTextW = Math.max(
                frame.kicker.length * 8.2,
                this.estimateTextWidthPx(frame.title, 14.5),
            );
            const targetW = Math.min(maxPillW, Math.max(216, Math.round(estTextW + 52)));
            if (targetW !== this.lastPillWidth) {
                this.lastPillWidth = targetW;
                this.redrawPill(targetW);
            }
        }

        // CSS `.pull-banner`: top 74px, translate -50% offsetYCss mapped cleanly to UI_2D units
        const topCss = 74 + frame.offsetYCss;
        const centerYUi = uiHeight * 0.5 - (topCss + this.pillHeight * 0.5) * cssToUi;
        this.node.setPosition(0, centerYUi, 0);
        this.node.setScale(frame.scale * cssToUi, frame.scale * cssToUi, 1);
        this.uiOpacity.opacity = Math.max(0, Math.min(255, Math.round(frame.opacity * 255)));

        const scaledW = this.lastPillWidth * frame.scale;
        this.lastRenderedLeft = viewportW * 0.5 - scaledW * 0.5;
        this.lastRenderedTop = topCss + (this.pillHeight * (1 - frame.scale)) * 0.5;
    }

    public isVisible(): boolean {
        return this.visible;
    }

    public getScreenRect(): PullBannerScreenRect | null {
        if (!this.visible) return null;
        return {
            left: Number(this.lastRenderedLeft.toFixed(1)),
            top: Number(this.lastRenderedTop.toFixed(1)),
            width: Math.round(this.lastPillWidth),
            height: this.pillHeight,
        };
    }

    private estimateTextWidthPx(text: string, fontSize: number): number {
        let w = 0;
        for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i);
            w += code > 255 ? fontSize : fontSize * 0.58;
        }
        return w;
    }

    private redrawPill(width: number): void {
        const h = this.pillHeight;
        const hw = width * 0.5;
        const hh = h * 0.5;
        const r = Math.min(29, hh);
        this.uiTransform.setContentSize(width, h);

        this.bg.clear();
        // Subtle outer golden shadow glow
        this.bg.fillColor = new Color(255, 198, 76, 36);
        this.bg.roundRect(-hw - 3, -hh - 3, width + 6, h + 6, r + 2);
        this.bg.fill();

        // Dark architectural glass pill fill
        this.bg.fillColor = this.bgFillColor;
        this.bg.roundRect(-hw, -hh, width, h, r);
        this.bg.fill();

        // Golden rim (`rgba(236, 198, 108, 0.58)`)
        this.bg.lineWidth = 1.4;
        this.bg.strokeColor = this.borderStrokeColor;
        this.bg.roundRect(-hw, -hh, width, h, r);
        this.bg.stroke();
    }

    public destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.node.destroy();
    }
}
