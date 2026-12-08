/**
 * Pure TypeScript controller for high-rarity / God Pack top notification banner,
 * ported from `F:\proj\prism-holo-pack\src\main.js:170-178, 1233-1238, 1740-1742`
 * and `F:\proj\prism-holo-pack\src\styles.css:6-10, 274-331`.
 *
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

import { type CardDefinition, type CardFoilVariant, FOIL_VARIANT_LABELS } from '../card/CardData';

export const BANNER_ENTRANCE_SEC = 0.42;
export const DEFAULT_BANNER_DURATION_MS = 2900;
export const GOD_PACK_BANNER_DURATION_MS = 3600;

/** Exact 31-sample `--spring-css` curve from `styles.css:6-10`. */
export const SPRING_CSS_LUT: readonly number[] = [
    0, 0.055, 0.193, 0.378, 0.577, 0.767, 0.93, 1.056, 1.142, 1.19, 1.205,
    1.195, 1.167, 1.13, 1.089, 1.05, 1.016, 0.99, 0.972, 0.961, 0.958,
    0.96, 0.965, 0.973, 0.981, 0.989, 0.996, 1.002, 1.006, 1.008, 1,
];

export function sampleSpringCss(u: number): number {
    if (!Number.isFinite(u) || u <= 0) return SPRING_CSS_LUT[0];
    if (u >= 1) return SPRING_CSS_LUT[SPRING_CSS_LUT.length - 1];
    const scaled = u * (SPRING_CSS_LUT.length - 1);
    const i0 = Math.floor(scaled);
    const i1 = Math.min(SPRING_CSS_LUT.length - 1, i0 + 1);
    const frac = scaled - i0;
    return SPRING_CSS_LUT[i0] + (SPRING_CSS_LUT[i1] - SPRING_CSS_LUT[i0]) * frac;
}

export interface PullBannerFrame {
    visible: boolean;
    kicker: string;
    title: string;
    opacity: number;
    scale: number;
    offsetYCss: number;
    elapsedSec: number;
    durationSec: number;
    remainingSec: number;
    showCount: number;
}

export class PullBannerController {
    private visible = false;
    private kicker = '';
    private title = '';
    private elapsedSec = 0;
    private durationSec = DEFAULT_BANNER_DURATION_MS / 1000;
    private reducedMotion = false;
    private showCount = 0;

    public setReducedMotion(enabled: boolean): void {
        this.reducedMotion = enabled;
    }

    public getReducedMotion(): boolean {
        return this.reducedMotion;
    }

    /** Shows or immediately replaces any active pull banner (`main.js:170-178`). */
    public show(kicker: string, title: string, durationMs = DEFAULT_BANNER_DURATION_MS): void {
        this.visible = true;
        this.kicker = kicker;
        this.title = title;
        this.elapsedSec = 0;
        this.durationSec = Math.max(0.1, durationMs / 1000);
        this.showCount++;
    }

    /** Shows God Pack banner on burst (`main.js:1740-1742`). */
    public showGodPackBanner(allHighRarity = true): void {
        if (allHighRarity) {
            this.show('GOD PACK TRIGGERED', '欧皇全闪包降临 · 5 张全高罕悬念卡', GOD_PACK_BANNER_DURATION_MS);
        } else {
            this.show('GOD PACK TRIGGERED', '幻彩高光卡包降临', GOD_PACK_BANNER_DURATION_MS);
        }
    }

    /** Shows Ultra / Secret pull banner on card reveal (`main.js:1233-1238`). */
    public showCardPullBanner(cardDef: CardDefinition, foilVariant: CardFoilVariant): boolean {
        if (cardDef.rarity !== 'secret' && cardDef.rarity !== 'ultra') {
            return false;
        }
        const variantLabel = foilVariant !== 'none' ? FOIL_VARIANT_LABELS[foilVariant] : '';
        const foilSuffix = variantLabel ? ` (${variantLabel})` : '';
        if (cardDef.rarity === 'secret') {
            this.show('SECRET RARE DISCOVERED', `秘藏幻彩出货 · ${cardDef.name}${foilSuffix}`, DEFAULT_BANNER_DURATION_MS);
        } else {
            this.show('ULTRA RARE HIT', `超稀有金卡 · ${cardDef.name}${foilSuffix}`, DEFAULT_BANNER_DURATION_MS);
        }
        return true;
    }

    public hide(): void {
        this.visible = false;
        this.elapsedSec = 0;
    }

    public step(dt: number, out?: PullBannerFrame): PullBannerFrame {
        const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
        if (this.visible && safeDt > 0) {
            this.elapsedSec += safeDt;
            if (this.elapsedSec >= this.durationSec) {
                this.visible = false;
                this.elapsedSec = 0;
            }
        }
        return this.getFrame(out);
    }

    public getFrame(
        out: PullBannerFrame = {
            visible: false,
            kicker: '',
            title: '',
            opacity: 0,
            scale: 1,
            offsetYCss: 0,
            elapsedSec: 0,
            durationSec: DEFAULT_BANNER_DURATION_MS / 1000,
            remainingSec: 0,
            showCount: 0,
        },
    ): PullBannerFrame {
        out.visible = this.visible;
        out.kicker = this.kicker;
        out.title = this.title;
        out.elapsedSec = this.elapsedSec;
        out.durationSec = this.durationSec;
        out.remainingSec = this.visible ? Math.max(0, this.durationSec - this.elapsedSec) : 0;
        out.showCount = this.showCount;

        if (!this.visible) {
            out.opacity = 0;
            out.scale = 1;
            out.offsetYCss = 0;
            return out;
        }

        if (this.reducedMotion || this.elapsedSec >= BANNER_ENTRANCE_SEC) {
            out.opacity = 1;
            out.scale = 1;
            out.offsetYCss = 0;
            return out;
        }

        const u = Math.max(0, Math.min(1, this.elapsedSec / BANNER_ENTRANCE_SEC));
        const s = sampleSpringCss(u);
        out.opacity = Math.max(0, Math.min(1, s));
        out.scale = 0.84 + 0.16 * s;
        out.offsetYCss = -10 * (1 - s);
        return out;
    }
}
