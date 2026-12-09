/**
 * Pure reference-counted LRU cache for generated card-print textures.
 *
 * Guarantees:
 * - Entries with `refCount > 0` are NEVER evicted or disposed, even when exceeding `maxEntries`
 *   (controlled temporary overshoot is preferred over destroying a live texture).
 * - Unreferenced entries (`refCount === 0`) are evicted least-recently-used first once over `maxEntries`.
 * - `invalidate()` / `invalidateWhere()` removes keys from active lookup immediately, but defers
 *   disposal of still-referenced entries until their final `release()` drops `refCount` to 0.
 *
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

export interface CardTextureCacheOptions<T> {
    maxEntries: number;
    isValid?: (value: T) => boolean;
    onDispose?: (value: T, key: string) => void;
}

export interface CardTextureCacheStats {
    entryCount: number;
    activeRefEntries: number;
    totalRefCount: number;
    estimatedBytes: number;
    peakEntries: number;
    peakBytes: number;
    hitCount: number;
    missCount: number;
    evictionCount: number;
    deferredDisposalCount: number;
    maxEntries: number;
}

interface CacheEntry<T> {
    key: string;
    value: T;
    estimatedBytes: number;
    refCount: number;
    lastUsedSeq: number;
    invalidated: boolean;
}

export class CardTextureCache<T> {
    private maxEntries: number;
    private readonly isValidFn: (value: T) => boolean;
    private readonly onDisposeFn?: (value: T, key: string) => void;

    private readonly entries = new Map<string, CacheEntry<T>>();
    private readonly retiredEntries = new Set<CacheEntry<T>>();

    private seq = 0;
    private estimatedBytes = 0;
    private peakEntries = 0;
    private peakBytes = 0;
    private hitCount = 0;
    private missCount = 0;
    private evictionCount = 0;
    private deferredDisposalCount = 0;

    constructor(options: CardTextureCacheOptions<T>) {
        this.maxEntries = Math.max(1, Math.floor(options.maxEntries));
        this.isValidFn = options.isValid ?? (() => true);
        this.onDisposeFn = options.onDispose;
    }

    public getMaxEntries(): number {
        return this.maxEntries;
    }

    public setMaxEntries(maxEntries: number): number {
        this.maxEntries = Math.max(1, Math.floor(maxEntries));
        return this.evictUnreferenced();
    }

    /**
     * Acquires a reference-counted lease on `key`.
     * Existing valid entries increment `refCount` and bump LRU sequence; invalid entries are discarded.
     */
    public acquire(
        key: string,
        estimatedBytes: number,
        factory: () => T,
    ): { key: string; value: T; hit: boolean } {
        const existing = this.entries.get(key);
        if (existing) {
            if (this.isValidFn(existing.value)) {
                existing.refCount++;
                existing.lastUsedSeq = ++this.seq;
                this.hitCount++;
                return { key, value: existing.value, hit: true };
            }
            // Stale/destroyed Cocos object found in cache: remove and rebuild cleanly.
            this.entries.delete(key);
            this.estimatedBytes = Math.max(0, this.estimatedBytes - existing.estimatedBytes);
        }

        const safeBytes = Number.isFinite(estimatedBytes) && estimatedBytes > 0 ? Math.round(estimatedBytes) : 0;
        const value = factory();
        const entry: CacheEntry<T> = {
            key,
            value,
            estimatedBytes: safeBytes,
            refCount: 1,
            lastUsedSeq: ++this.seq,
            invalidated: false,
        };
        this.entries.set(key, entry);
        this.missCount++;
        this.estimatedBytes += safeBytes;

        this.evictUnreferenced();
        this.updatePeaks();

        return { key, value, hit: false };
    }

    /**
     * Releases one lease for `key` (or a previously invalidated entry matching `value`).
     * Returns true if a live lease was decremented.
     */
    public release(key: string, value?: T): boolean {
        const active = this.entries.get(key);
        if (active && (value === undefined || active.value === value)) {
            if (active.refCount > 0) {
                active.refCount--;
                if (active.refCount === 0) {
                    active.lastUsedSeq = ++this.seq;
                    this.evictUnreferenced();
                }
                return true;
            }
            return false;
        }

        for (const retired of this.retiredEntries) {
            if (retired.key === key && (value === undefined || retired.value === value)) {
                if (retired.refCount > 0) {
                    retired.refCount--;
                }
                if (retired.refCount === 0) {
                    this.retiredEntries.delete(retired);
                    this.estimatedBytes = Math.max(0, this.estimatedBytes - retired.estimatedBytes);
                    this.deferredDisposalCount++;
                    this.disposeEntry(retired);
                }
                return true;
            }
        }

        return false;
    }

    /**
     * Invalidates `key` from future cache hits.
     * If `refCount === 0`, disposes immediately; otherwise defers disposal until all leases release.
     */
    public invalidate(key: string): boolean {
        const entry = this.entries.get(key);
        if (!entry) return false;
        this.entries.delete(key);
        entry.invalidated = true;

        if (entry.refCount === 0) {
            this.estimatedBytes = Math.max(0, this.estimatedBytes - entry.estimatedBytes);
            this.disposeEntry(entry);
        } else {
            this.retiredEntries.add(entry);
        }
        return true;
    }

    public invalidateWhere(predicate: (key: string) => boolean): number {
        const keys: string[] = [];
        for (const key of this.entries.keys()) {
            if (predicate(key)) {
                keys.push(key);
            }
        }
        let count = 0;
        for (const k of keys) {
            if (this.invalidate(k)) count++;
        }
        return count;
    }

    /** Evicts unreferenced (`refCount === 0`) entries in LRU order until within `maxEntries`. */
    public evictUnreferenced(): number {
        if (this.entries.size <= this.maxEntries) {
            return 0;
        }

        const unreferenced: CacheEntry<T>[] = [];
        for (const entry of this.entries.values()) {
            if (entry.refCount === 0) {
                unreferenced.push(entry);
            }
        }
        if (unreferenced.length === 0) {
            return 0;
        }

        unreferenced.sort((a, b) => a.lastUsedSeq - b.lastUsedSeq);

        let evicted = 0;
        for (const candidate of unreferenced) {
            if (this.entries.size <= this.maxEntries) break;
            this.entries.delete(candidate.key);
            this.estimatedBytes = Math.max(0, this.estimatedBytes - candidate.estimatedBytes);
            this.evictionCount++;
            evicted++;
            this.disposeEntry(candidate);
        }
        return evicted;
    }

    public has(key: string): boolean {
        return this.entries.has(key);
    }

    public getRefCount(key: string): number {
        return this.entries.get(key)?.refCount ?? 0;
    }

    /** Disposes every cached and retired entry (used on final shared-scope shutdown). */
    public clearAll(): void {
        // Creator 3.8.8's Web transform lowers iterable spread to Array.concat,
        // which leaves Map/Set iterators unexpanded and skips texture disposal.
        const all = Array.from(this.entries.values());
        for (const entry of this.retiredEntries.values()) {
            all.push(entry);
        }
        this.entries.clear();
        this.retiredEntries.clear();
        this.estimatedBytes = 0;
        for (const entry of all) {
            this.disposeEntry(entry);
        }
    }

    public getStats(): CardTextureCacheStats {
        let activeRefEntries = 0;
        let totalRefCount = 0;
        for (const entry of this.entries.values()) {
            if (entry.refCount > 0) {
                activeRefEntries++;
                totalRefCount += entry.refCount;
            }
        }
        for (const retired of this.retiredEntries) {
            if (retired.refCount > 0) {
                activeRefEntries++;
                totalRefCount += retired.refCount;
            }
        }
        return {
            entryCount: this.entries.size + this.retiredEntries.size,
            activeRefEntries,
            totalRefCount,
            estimatedBytes: this.estimatedBytes,
            peakEntries: this.peakEntries,
            peakBytes: this.peakBytes,
            hitCount: this.hitCount,
            missCount: this.missCount,
            evictionCount: this.evictionCount,
            deferredDisposalCount: this.deferredDisposalCount,
            maxEntries: this.maxEntries,
        };
    }

    private updatePeaks(): void {
        const count = this.entries.size + this.retiredEntries.size;
        if (count > this.peakEntries) this.peakEntries = count;
        if (this.estimatedBytes > this.peakBytes) this.peakBytes = this.estimatedBytes;
    }

    private disposeEntry(entry: CacheEntry<T>): void {
        if (this.onDisposeFn && this.isValidFn(entry.value)) {
            this.onDisposeFn(entry.value, entry.key);
        }
    }
}
