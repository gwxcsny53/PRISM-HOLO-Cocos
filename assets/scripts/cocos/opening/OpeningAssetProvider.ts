import { EffectAsset, Texture2D, resources } from 'cc';
import { isFullArtCard, resolveFullArtResourcePath } from '../../core/card/CardData';
import type { PackOpeningData } from '../../core/opening/PackOpeningTypes';

export interface OpeningAssetProvider {
    loadEffect(path: string): Promise<EffectAsset>;
    loadTexture(path: string): Promise<Texture2D>;
    release?(): void;
}

export const CORE_OPENING_EFFECT_PATHS = [
    'effects/pouch-foil',
    'effects/pouch-mascot',
    'effects/pouch-tear-lip',
    'effects/card-base',
    'effects/card-holo',
    'effects/card-character',
    'effects/card-back',
    'effects/card-aura',
    'effects/ribbon-jet',
    'effects/opening-particles',
    'effects/stage-feedback',
] as const;

export const CORE_MASCOT_TEXTURE_PATH = 'textures/mascot/texture';

export interface AssetProviderTelemetry {
    borrowedEffectCount: number;
    borrowedTextureCount: number;
    inflightCount: number;
    hostProvidedEffectCount: number;
    hostProvidedTextureCount: number;
}

/**
 * Default Cocos `resources.load` asset provider with request deduplication and
 * symmetric `addRef()` / `decRef()` asset reference tracking.
 * Never calls `resources.releaseAll()` or `assetManager.releaseAll()`.
 */
export class ResourcesOpeningAssetProvider implements OpeningAssetProvider {
    private readonly borrowedEffects = new Map<string, EffectAsset>();
    private readonly borrowedTextures = new Map<string, Texture2D>();
    private readonly inflightEffects = new Map<string, Promise<EffectAsset>>();
    private readonly inflightTextures = new Map<string, Promise<Texture2D>>();
    private disposed = false;

    public loadEffect(path: string): Promise<EffectAsset> {
        if (this.disposed) {
            return Promise.reject(new Error(`ResourcesOpeningAssetProvider disposed while loading effect "${path}"`));
        }
        const existing = this.borrowedEffects.get(path);
        if (existing && existing.isValid) {
            return Promise.resolve(existing);
        }
        const inflight = this.inflightEffects.get(path);
        if (inflight) {
            return inflight;
        }
        const promise = new Promise<EffectAsset>((resolve, reject) => {
            resources.load(path, EffectAsset, (err, asset) => {
                this.inflightEffects.delete(path);
                if (this.disposed) {
                    reject(new Error(`Asset provider released during load of "${path}"`));
                    return;
                }
                if (err || !asset || !asset.isValid) {
                    reject(err ?? new Error(`EffectAsset not found or invalid: "${path}"`));
                    return;
                }
                if (!this.borrowedEffects.has(path)) {
                    asset.addRef();
                    this.borrowedEffects.set(path, asset);
                }
                resolve(asset);
            });
        });
        this.inflightEffects.set(path, promise);
        return promise;
    }

    public loadTexture(path: string): Promise<Texture2D> {
        if (this.disposed) {
            return Promise.reject(new Error(`ResourcesOpeningAssetProvider disposed while loading texture "${path}"`));
        }
        const existing = this.borrowedTextures.get(path);
        if (existing && existing.isValid) {
            return Promise.resolve(existing);
        }
        const inflight = this.inflightTextures.get(path);
        if (inflight) {
            return inflight;
        }
        const promise = new Promise<Texture2D>((resolve, reject) => {
            resources.load(path, Texture2D, (err, asset) => {
                this.inflightTextures.delete(path);
                if (this.disposed) {
                    reject(new Error(`Asset provider released during load of "${path}"`));
                    return;
                }
                if (err || !asset || !asset.isValid) {
                    reject(err ?? new Error(`Texture2D not found or invalid: "${path}"`));
                    return;
                }
                if (!this.borrowedTextures.has(path)) {
                    asset.addRef();
                    this.borrowedTextures.set(path, asset);
                }
                resolve(asset);
            });
        });
        this.inflightTextures.set(path, promise);
        return promise;
    }

    public getTelemetry(): AssetProviderTelemetry {
        return {
            borrowedEffectCount: this.borrowedEffects.size,
            borrowedTextureCount: this.borrowedTextures.size,
            inflightCount: this.inflightEffects.size + this.inflightTextures.size,
            hostProvidedEffectCount: 0,
            hostProvidedTextureCount: 0,
        };
    }

    public release(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.inflightEffects.clear();
        this.inflightTextures.clear();

        this.borrowedEffects.forEach((asset) => {
            if (asset && asset.isValid) {
                asset.decRef(true);
            }
        });
        this.borrowedEffects.clear();

        this.borrowedTextures.forEach((asset) => {
            if (asset && asset.isValid) {
                asset.decRef(true);
            }
        });
        this.borrowedTextures.clear();
    }
}

export interface OpeningAssetCustomLoader {
    loadEffect?(path: string): Promise<EffectAsset | null | undefined>;
    loadTexture?(path: string): Promise<Texture2D | null | undefined>;
}

export interface CompositeOpeningAssetProviderOptions {
    /** Host-owned EffectAssets keyed by resource path. Never destroyed or `decRef`'d by the component. */
    effects?: Readonly<Record<string, EffectAsset>>;
    /** Host-owned Texture2Ds keyed by resource path. Never destroyed or `decRef`'d by the component. */
    textures?: Readonly<Record<string, Texture2D>>;
    /** Optional custom async loader; return `null`/`undefined` to fall through to fallback, or reject to surface a load failure. */
    customLoader?: OpeningAssetCustomLoader;
    /** Fallback provider (defaults to `ResourcesOpeningAssetProvider` unless `disableResourcesFallback: true`). */
    fallback?: OpeningAssetProvider;
    disableResourcesFallback?: boolean;
}

/**
 * Host-extensible asset provider that checks host-injected assets first (preserving external ownership),
 * then `customLoader`, and finally an optional fallback `ResourcesOpeningAssetProvider`.
 */
export class CompositeOpeningAssetProvider implements OpeningAssetProvider {
    private readonly hostEffects: Readonly<Record<string, EffectAsset>>;
    private readonly hostTextures: Readonly<Record<string, Texture2D>>;
    private readonly customLoader?: OpeningAssetCustomLoader;
    private readonly fallback: OpeningAssetProvider | null;
    private readonly ownsFallback: boolean;

    constructor(opts: CompositeOpeningAssetProviderOptions = {}) {
        this.hostEffects = opts.effects ?? {};
        this.hostTextures = opts.textures ?? {};
        this.customLoader = opts.customLoader;
        if (opts.fallback) {
            this.fallback = opts.fallback;
            this.ownsFallback = false;
        } else if (opts.disableResourcesFallback) {
            this.fallback = null;
            this.ownsFallback = false;
        } else {
            this.fallback = new ResourcesOpeningAssetProvider();
            this.ownsFallback = true;
        }
    }

    public async loadEffect(path: string): Promise<EffectAsset> {
        const direct = this.hostEffects[path];
        if (direct && direct.isValid) {
            return direct;
        }
        if (this.customLoader?.loadEffect) {
            const loaded = await this.customLoader.loadEffect(path);
            if (loaded && loaded.isValid) return loaded;
        }
        if (this.fallback) {
            return this.fallback.loadEffect(path);
        }
        throw new Error(`No asset provider could resolve EffectAsset "${path}"`);
    }

    public async loadTexture(path: string): Promise<Texture2D> {
        const direct = this.hostTextures[path];
        if (direct && direct.isValid) {
            return direct;
        }
        if (this.customLoader?.loadTexture) {
            const loaded = await this.customLoader.loadTexture(path);
            if (loaded && loaded.isValid) return loaded;
        }
        if (this.fallback) {
            return this.fallback.loadTexture(path);
        }
        throw new Error(`No asset provider could resolve Texture2D "${path}"`);
    }

    public getTelemetry(): AssetProviderTelemetry {
        const fbTel =
            this.fallback instanceof ResourcesOpeningAssetProvider
                ? this.fallback.getTelemetry()
                : { borrowedEffectCount: 0, borrowedTextureCount: 0, inflightCount: 0 };
        return {
            borrowedEffectCount: fbTel.borrowedEffectCount,
            borrowedTextureCount: fbTel.borrowedTextureCount,
            inflightCount: fbTel.inflightCount,
            hostProvidedEffectCount: Object.keys(this.hostEffects).length,
            hostProvidedTextureCount: Object.keys(this.hostTextures).length,
        };
    }

    public release(): void {
        if (this.ownsFallback) {
            this.fallback?.release?.();
        }
    }
}

/**
 * Deduplicates ONLY the texture paths actually required by the active 5-card `PackOpeningData`
 * (avoiding unnecessary character loads on Full-Art cards and avoiding whole-catalog preloads).
 */
export function collectRequiredCardTexturePaths(deck: PackOpeningData): {
    charPaths: string[];
    fullArtPaths: string[];
} {
    const charSet = new Set<string>();
    const fullArtSet = new Set<string>();
    for (let i = 0; i < deck.entries.length; i++) {
        const card = deck.entries[i].cardDefinition;
        if (isFullArtCard(card)) {
            const fullPath = resolveFullArtResourcePath(card);
            if (fullPath) {
                fullArtSet.add(fullPath);
            }
        } else if (card.character.resourcePath) {
            charSet.add(card.character.resourcePath);
        }
    }
    return {
        charPaths: Array.from(charSet),
        fullArtPaths: Array.from(fullArtSet),
    };
}
