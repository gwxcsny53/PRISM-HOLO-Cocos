import { Camera, EffectAsset, Mat4, Node, Texture2D, Vec3, geometry, resources } from 'cc';
import { type CardDefinition, resolveFullArtResourcePath } from '../../core/card/CardData';
import { isLocalCardPointHit } from '../../core/card/CardInteractionController';
import type { CardSpreadItem, PackOpeningData } from '../../core/card/CardSpreadController';
import type { CardHoloCustomization } from '../../core/card/CardHoloData';
import {
    type CardFrameStyleOptions,
    CardPrintBuilder,
    type PrintCacheSummaryStats,
} from '../card/CardPrintBuilder';
import {
    type CardAuraStyleOptions,
    type CardBackStyleOptions,
    CardView,
    type CardResourceStats,
} from '../card/CardView';
import { setLayerRecursive } from './OpeningLayerUtils';

export interface CardSpreadViewAssets {
    baseEffect: EffectAsset;
    holoEffect?: EffectAsset | null;
    charEffect?: EffectAsset | null;
    backEffect?: EffectAsset | null;
    auraEffect?: EffectAsset | null;
    fallbackCharTexture: Texture2D;
    preloadedCharTextures?: Map<string, Texture2D>;
    frameStyle?: CardFrameStyleOptions;
    backStyle?: CardBackStyleOptions;
    holoCustomization?: CardHoloCustomization;
    cardAuraStyle?: CardAuraStyleOptions;
    renderLayer?: number;
    deferInitialLoad?: boolean;
}

export interface ProjectedCardScreenRect {
    instanceId: string;
    idx: number;
    slot: number;
    cardId: string;
    rarity: string;
    variant: string;
    phase: string;
    visible: boolean;
    revealed: boolean;
    frontShown: boolean;
    zoomed: boolean;
    hovered: boolean;
    zIndex: number;
    depthRank: number;
    left: number;
    right: number;
    top: number;
    bottom: number;
    centerX: number;
    centerY: number;
    width: number;
    height: number;
}

export interface SpreadResourceSummary {
    cardCount: number;
    totalMeshes: number;
    totalMaterials: number;
    totalOwnedTextures: number;
    uniqueCachedPrintTextures: number;
    scopeRefCount: number;
    perCardStats: CardResourceStats[];
    cacheStats?: PrintCacheSummaryStats;
}

/**
 * Pooled Cocos 3D view managing the 5 pre-warmed `CardView` instances for `PackOpening.scene`.
 * Reuses meshes, GPU materials, and cached immutable card-print textures across Play-Again
 * cycles and test decks without burst allocation hitches.
 */
export class CardSpreadView {
    public readonly root: Node;
    private readonly cardViews: CardView[] = [];
    private readonly charTexCache = new Map<string, Texture2D>();
    private readonly fullArtTexCache = new Map<string, Texture2D>();
    private readonly inflightTexLoads = new Map<string, Array<(tex: Texture2D | null) => void>>();
    private readonly fallbackCharTex: Texture2D;
    private readonly renderLayer?: number;
    private deckLoadToken = 0;
    private destroyed = false;

    // Scratch math objects for zero-allocation 3D raycast & screen projection
    private readonly tmpInvWorld = new Mat4();
    private readonly tmpLocalO = new Vec3();
    private readonly tmpLocalD = new Vec3();
    private readonly tmpLocalPt = new Vec3();
    private readonly tmpWorldPt = new Vec3();
    private readonly tmpScreenPt = new Vec3();

    constructor(parent: Node, deck: PackOpeningData, assets: CardSpreadViewAssets) {
        this.root = new Node('CardSpreadRoot');
        this.root.parent = parent;
        this.fallbackCharTex = assets.fallbackCharTexture;
        this.renderLayer = assets.renderLayer;
        if (this.renderLayer !== undefined) {
            this.root.layer = this.renderLayer;
        }

        if (assets.preloadedCharTextures) {
            assets.preloadedCharTextures.forEach((tex, key) => {
                if (tex && tex.isValid) {
                    this.charTexCache.set(key, tex);
                }
            });
        }

        // Pre-warm all 5 hidden CardView slots immediately (`useSharedPrintCache: true`)
        for (let i = 0; i < 5; i++) {
            const entry = deck.entries[i];
            const charTex = this.getCachedOrFallbackCharTex(entry.cardDefinition);
            const cv = new CardView(this.root, entry.cardDefinition, {
                baseEffect: assets.baseEffect,
                holoEffect: assets.holoEffect,
                charEffect: assets.charEffect,
                backEffect: assets.backEffect,
                auraEffect: assets.auraEffect,
                characterBodyTexture: charTex,
                useSharedPrintCache: true,
                frameStyle: assets.frameStyle,
                backStyle: assets.backStyle,
                holoCustomization: assets.holoCustomization,
                cardAuraStyle: assets.cardAuraStyle,
                renderLayer: this.renderLayer,
            });
            cv.setFoilVariant(entry.foilVariant);
            cv.root.name = `SpreadCardSlot_${i}`;
            cv.root.active = false;
            this.cardViews.push(cv);
        }

        if (!assets.deferInitialLoad) {
            this.applyDeck(deck);
        }
    }

    /**
     * Synchronously binds pre-loaded textures onto the 5 pooled `CardView` slots
     * without issuing hidden background `resources.load` requests.
     */
    public applyDeckPrepared(
        deck: PackOpeningData,
        charTextures: ReadonlyMap<string, Texture2D>,
        fullArtTextures: ReadonlyMap<string, Texture2D>,
    ): void {
        if (this.destroyed) return;
        this.deckLoadToken++;
        const count = Math.min(this.cardViews.length, deck.entries.length);
        for (let i = 0; i < count; i++) {
            const entry = deck.entries[i];
            const cv = this.cardViews[i];
            const charPath = entry.cardDefinition.character.resourcePath;
            const charTex = (charPath ? charTextures.get(charPath) : undefined) ?? this.fallbackCharTex;
            const fullArtPath = resolveFullArtResourcePath(entry.cardDefinition);
            const fullArtTex = fullArtPath ? fullArtTextures.get(fullArtPath) ?? null : null;
            cv.setCard(
                entry.cardDefinition,
                charTex && charTex.isValid ? charTex : this.fallbackCharTex,
                entry.foilVariant,
                fullArtTex && fullArtTex.isValid ? fullArtTex : null,
            );
            if (this.renderLayer !== undefined) {
                setLayerRecursive(cv.root, this.renderLayer);
            }
        }
    }

    public applyDeck(deck: PackOpeningData): void {
        if (this.destroyed) return;
        const token = ++this.deckLoadToken;
        const count = Math.min(this.cardViews.length, deck.entries.length);

        for (let i = 0; i < count; i++) {
            const entry = deck.entries[i];
            const cv = this.cardViews[i];
            const cachedChar = this.charTexCache.get(entry.cardDefinition.character.resourcePath);
            const charTex = cachedChar && cachedChar.isValid ? cachedChar : this.fallbackCharTex;
            const fullArtPath = resolveFullArtResourcePath(entry.cardDefinition);
            const cachedFullArt = fullArtPath ? this.fullArtTexCache.get(fullArtPath) : undefined;
            const fullArtTex = cachedFullArt && cachedFullArt.isValid ? cachedFullArt : null;

            cv.setCard(entry.cardDefinition, charTex, entry.foilVariant, fullArtTex);

            if (!cachedChar || !cachedChar.isValid) {
                this.loadTexAsync(entry.cardDefinition.character.resourcePath, this.charTexCache, (loadedTex) => {
                    if (this.destroyed || token !== this.deckLoadToken || !cv.root.isValid) return;
                    const resolvedChar =
                        loadedTex && loadedTex.isValid
                            ? loadedTex
                            : CardPrintBuilder.getSharedMissingPlaceholderTexture();
                    const latestFullArt = fullArtPath ? this.fullArtTexCache.get(fullArtPath) ?? null : null;
                    cv.setCard(entry.cardDefinition, resolvedChar, entry.foilVariant, latestFullArt);
                });
            }

            if (fullArtPath && (!cachedFullArt || !cachedFullArt.isValid)) {
                this.loadTexAsync(fullArtPath, this.fullArtTexCache, (loadedFullArt) => {
                    if (this.destroyed || token !== this.deckLoadToken || !cv.root.isValid) return;
                    const latestChar =
                        this.charTexCache.get(entry.cardDefinition.character.resourcePath) ??
                        CardPrintBuilder.getSharedMissingPlaceholderTexture();
                    cv.setCard(entry.cardDefinition, latestChar, entry.foilVariant, loadedFullArt);
                });
            }
        }
    }

    /** Synchronizes 5 card nodes, transforms, and shader uniforms from `CardSpreadController.items`. */
    public applyItems(items: readonly CardSpreadItem[]): void {
        if (this.destroyed) return;
        const count = Math.min(this.cardViews.length, items.length);
        for (let i = 0; i < count; i++) {
            const item = items[i];
            const cv = this.cardViews[i];
            if (cv.root.active !== item.visible) {
                cv.root.active = item.visible;
            }
            if (item.visible && item.lastFrame) {
                cv.applyMotionFrame(item.lastFrame);
            }
        }
    }

    public getCardWorldWidth(): number {
        return this.cardViews[0]?.dims.width ?? 1.1592;
    }

    public getCardViewAt(idx: number): CardView | null {
        return this.cardViews[idx] ?? null;
    }

    /**
     * Strict frontmost 3D ray-plane rounded-rectangle hit test across settled fanned cards
     * (`pad = 0`, excludes back suspense aura quad & popped character Z overhang).
     * Resolves overlaps by `item.zIndex` descending, then smallest positive ray distance `t`.
     */
    public hitTestStrict3D(ray: geometry.Ray, items: readonly CardSpreadItem[]): CardSpreadItem | null {
        if (this.destroyed) return null;

        let bestItem: CardSpreadItem | null = null;
        let bestZ = Number.NEGATIVE_INFINITY;
        let bestT = Number.POSITIVE_INFINITY;

        const count = Math.min(this.cardViews.length, items.length);
        for (let i = 0; i < count; i++) {
            const item = items[i];
            const cv = this.cardViews[i];
            if (!item.visible || item.phase !== 'fanned' || !cv.root.isValid || !cv.root.activeInHierarchy) {
                continue;
            }

            Mat4.invert(this.tmpInvWorld, cv.root.worldMatrix);
            Vec3.transformMat4(this.tmpLocalO, ray.o, this.tmpInvWorld);
            Vec3.transformMat4Normal(this.tmpLocalD, ray.d, this.tmpInvWorld);

            if (Math.abs(this.tmpLocalD.z) < 1e-6) continue;
            const t = (0 - this.tmpLocalO.z) / this.tmpLocalD.z;
            if (t <= 0) continue;

            const hx = this.tmpLocalO.x + this.tmpLocalD.x * t;
            const hy = this.tmpLocalO.y + this.tmpLocalD.y * t;
            if (!isLocalCardPointHit(hx, hy, cv.dims)) continue;

            if (item.zIndex > bestZ || (item.zIndex === bestZ && t < bestT)) {
                bestZ = item.zIndex;
                bestT = t;
                bestItem = item;
            }
        }

        return bestItem;
    }

    /** Projects every card's 4 local front corners + center into client CSS coordinates for tests & assertions. */
    public getProjectedCardMetrics(
        camera: Camera | null,
        rect: { left: number; top: number; width: number; height: number },
        items: readonly CardSpreadItem[],
    ): {
        cards: ProjectedCardScreenRect[];
        unionBounds: { left: number; right: number; top: number; bottom: number; width: number; height: number } | null;
    } {
        const cards: ProjectedCardScreenRect[] = [];
        let uMinX = Number.POSITIVE_INFINITY;
        let uMaxX = Number.NEGATIVE_INFINITY;
        let uMinY = Number.POSITIVE_INFINITY;
        let uMaxY = Number.NEGATIVE_INFINITY;

        const camW = camera?.camera?.width || rect.width;
        const camH = camera?.camera?.height || rect.height;
        const count = Math.min(this.cardViews.length, items.length);

        for (let i = 0; i < count; i++) {
            const item = items[i];
            const cv = this.cardViews[i];
            const halfW = cv.dims.width * 0.5;
            const halfH = cv.dims.height * 0.5;

            let minX = 0;
            let maxX = 0;
            let minY = 0;
            let maxY = 0;
            let cx = 0;
            let cy = 0;

            if (camera && item.visible && cv.root.isValid) {
                minX = Number.POSITIVE_INFINITY;
                maxX = Number.NEGATIVE_INFINITY;
                minY = Number.POSITIVE_INFINITY;
                maxY = Number.NEGATIVE_INFINITY;

                const wm = cv.root.worldMatrix;
                const cornerX = [-halfW, halfW, halfW, -halfW];
                const cornerY = [-halfH, -halfH, halfH, halfH];
                for (let k = 0; k < 4; k++) {
                    this.tmpLocalPt.set(cornerX[k], cornerY[k], 0);
                    Vec3.transformMat4(this.tmpWorldPt, this.tmpLocalPt, wm);
                    camera.worldToScreen(this.tmpWorldPt, this.tmpScreenPt);
                    const px = rect.left + (this.tmpScreenPt.x / camW) * rect.width;
                    const py = rect.top + (1 - this.tmpScreenPt.y / camH) * rect.height;
                    if (px < minX) minX = px;
                    if (px > maxX) maxX = px;
                    if (py < minY) minY = py;
                    if (py > maxY) maxY = py;
                }

                this.tmpLocalPt.set(0, 0, 0);
                Vec3.transformMat4(this.tmpWorldPt, this.tmpLocalPt, wm);
                camera.worldToScreen(this.tmpWorldPt, this.tmpScreenPt);
                cx = rect.left + (this.tmpScreenPt.x / camW) * rect.width;
                cy = rect.top + (1 - this.tmpScreenPt.y / camH) * rect.height;

                if (minX < uMinX) uMinX = minX;
                if (maxX > uMaxX) uMaxX = maxX;
                if (minY < uMinY) uMinY = minY;
                if (maxY > uMaxY) uMaxY = maxY;
            }

            cards.push({
                instanceId: item.instanceId,
                idx: item.idx,
                slot: item.slot,
                cardId: item.entry.cardDefinition.id,
                rarity: item.entry.cardDefinition.rarity,
                variant: item.entry.foilVariant,
                phase: item.phase,
                visible: item.visible,
                revealed: item.motion.revealed,
                frontShown: item.motion.frontShown,
                zoomed: item.motion.zoomed,
                hovered: item.motion.hovered,
                zIndex: item.zIndex,
                depthRank: item.depthRank,
                left: Number(minX.toFixed(2)),
                right: Number(maxX.toFixed(2)),
                top: Number(minY.toFixed(2)),
                bottom: Number(maxY.toFixed(2)),
                centerX: Number(cx.toFixed(2)),
                centerY: Number(cy.toFixed(2)),
                width: Number((maxX - minX).toFixed(2)),
                height: Number((maxY - minY).toFixed(2)),
            });
        }

        const unionBounds =
            uMinX < Number.POSITIVE_INFINITY
                ? {
                      left: Number(uMinX.toFixed(2)),
                      right: Number(uMaxX.toFixed(2)),
                      top: Number(uMinY.toFixed(2)),
                      bottom: Number(uMaxY.toFixed(2)),
                      width: Number((uMaxX - uMinX).toFixed(2)),
                      height: Number((uMaxY - uMinY).toFixed(2)),
                  }
                : null;

        return { cards, unionBounds };
    }

    public getResourceSummary(): SpreadResourceSummary {
        const perCardStats: CardResourceStats[] = [];
        let totalMeshes = 0;
        let totalMaterials = 0;
        let totalOwnedTextures = 0;
        for (const cv of this.cardViews) {
            const st = cv.getResourceStats();
            perCardStats.push(st);
            totalMeshes += st.meshCount;
            totalMaterials += st.materialCount;
            totalOwnedTextures += st.ownedTextureCount;
        }
        const cacheStats = CardPrintBuilder.getDetailedCacheStats();
        return {
            cardCount: this.cardViews.length,
            totalMeshes,
            totalMaterials,
            totalOwnedTextures,
            uniqueCachedPrintTextures: cacheStats.uniqueTextures,
            scopeRefCount: cacheStats.scopeRefCount,
            perCardStats,
            cacheStats,
        };
    }

    public destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.deckLoadToken++;
        for (const cv of this.cardViews) {
            cv.destroy();
        }
        this.cardViews.length = 0;
        this.charTexCache.clear();
        this.fullArtTexCache.clear();
        this.inflightTexLoads.clear();
        if (this.root.isValid) {
            this.root.destroy();
        }
    }

    private getCachedOrFallbackCharTex(card: CardDefinition): Texture2D {
        const cached = this.charTexCache.get(card.character.resourcePath);
        return cached && cached.isValid ? cached : this.fallbackCharTex;
    }

    private loadTexAsync(
        resourcePath: string,
        targetCache: Map<string, Texture2D>,
        cb: (tex: Texture2D | null) => void,
    ): void {
        const cached = targetCache.get(resourcePath);
        if (cached && cached.isValid) {
            cb(cached);
            return;
        }
        const existingWaiters = this.inflightTexLoads.get(resourcePath);
        if (existingWaiters) {
            existingWaiters.push(cb);
            return;
        }
        const waiters: Array<(tex: Texture2D | null) => void> = [cb];
        this.inflightTexLoads.set(resourcePath, waiters);
        resources.load(resourcePath, Texture2D, (err, asset) => {
            const callbacks = this.inflightTexLoads.get(resourcePath) ?? waiters;
            this.inflightTexLoads.delete(resourcePath);
            if (this.destroyed) return;
            if (err || !asset) {
                console.error(`[CardSpreadView] Failed to load texture ${resourcePath}:`, err);
                for (const fn of callbacks) fn(null);
                return;
            }
            targetCache.set(resourcePath, asset);
            for (const fn of callbacks) fn(asset);
        });
    }
}
