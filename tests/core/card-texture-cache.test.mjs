import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
    resolve(specifier, context, nextResolve) {
        if ((specifier.startsWith('./') || specifier.startsWith('../')) && !specifier.endsWith('.ts') && context.parentURL?.includes('/assets/scripts/core/')) {
            return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
    },
});

const { CardTextureCache } = await import('../../assets/scripts/core/card/CardTextureCache.ts');

function makeCache(maxEntries = 3) {
    const disposed = [];
    let seq = 1;
    const cache = new CardTextureCache({
        maxEntries,
        isValid: (v) => !v.destroyed,
        onDispose: (v, key) => {
            v.destroyed = true;
            disposed.push({ key, id: v.id });
        },
    });
    const makeTex = (tag) => () => ({ id: seq++, tag, destroyed: false });
    return { cache, disposed, makeTex };
}

// 1. Hit/miss, refCount, and protection of live referenced textures under forced LRU overflow
{
    const { cache, disposed, makeTex } = makeCache(2);

    const a1 = cache.acquire('A', 100, makeTex('A'));
    assert.equal(a1.hit, false);
    assert.equal(cache.getRefCount('A'), 1);

    const b1 = cache.acquire('B', 100, makeTex('B'));
    assert.equal(b1.hit, false);
    assert.equal(cache.getRefCount('B'), 1);

    // Acquiring C and D while A & B are still referenced must NOT destroy A or B
    const c1 = cache.acquire('C', 100, makeTex('C'));
    const d1 = cache.acquire('D', 100, makeTex('D'));
    assert.equal(c1.value.destroyed, false);
    assert.equal(d1.value.destroyed, false);
    assert.equal(a1.value.destroyed, false);
    assert.equal(b1.value.destroyed, false);
    assert.equal(disposed.length, 0);
    assert.equal(cache.getStats().entryCount, 4);

    // Release B and D -> oldest unreferenced entries should be evicted back to maxEntries (2)
    assert.equal(cache.release('B', b1.value), true);
    assert.equal(cache.release('D', d1.value), true);
    assert.equal(a1.value.destroyed, false, 'still referenced A must survive');
    assert.equal(c1.value.destroyed, false, 'still referenced C must survive');
    assert.equal(disposed.length, 2);
    assert.deepEqual(
        disposed.map((d) => d.key),
        ['B', 'D'],
    );
}

// 2. LRU order: re-acquiring/releasing bumps recency
{
    const { cache, disposed, makeTex } = makeCache(2);
    const a = cache.acquire('A', 50, makeTex('A'));
    const b = cache.acquire('B', 50, makeTex('B'));
    cache.release('A', a.value);
    cache.release('B', b.value);

    // Touch A so B becomes least-recently-used
    const aHit = cache.acquire('A', 50, makeTex('A'));
    assert.equal(aHit.hit, true);
    assert.equal(aHit.value, a.value);
    cache.release('A', aHit.value);

    const c = cache.acquire('C', 50, makeTex('C'));
    assert.equal(c.hit, false);
    assert.deepEqual(
        disposed.map((d) => d.key),
        ['B'],
    );
    assert.equal(cache.has('A'), true);
    assert.equal(cache.has('C'), true);
}

// 3. Deferred disposal on invalidate() while referenced + idempotent release
{
    const { cache, disposed, makeTex } = makeCache(4);
    const a1 = cache.acquire('A', 100, makeTex('A'));
    const a2 = cache.acquire('A', 100, makeTex('A'));
    assert.equal(a2.hit, true);
    assert.equal(cache.getRefCount('A'), 2);

    assert.equal(cache.invalidate('A'), true);
    assert.equal(cache.has('A'), false);
    assert.equal(a1.value.destroyed, false, 'deferred while refCount > 0');

    // New acquire builds fresh entry without colliding with retired one
    const aNew = cache.acquire('A', 100, makeTex('A_new'));
    assert.notEqual(aNew.value, a1.value);
    assert.equal(a1.value.destroyed, false);

    assert.equal(cache.release('A', a1.value), true);
    assert.equal(a1.value.destroyed, false);
    assert.equal(cache.release('A', a2.value), true);
    assert.equal(a1.value.destroyed, true, 'disposed once all retired leases released');
    assert.equal(aNew.value.destroyed, false);
    assert.equal(disposed.length, 1);

    // Idempotent/extra release does not throw or corrupt state
    assert.equal(cache.release('A', a1.value), false);
    assert.equal(cache.getRefCount('A'), 1);

    cache.clearAll();
    assert.equal(aNew.value.destroyed, true);
    assert.equal(cache.getStats().entryCount, 0);
}

// 4. Final shutdown disposes BOTH current and retired entries, exactly once.
{
    const { cache, disposed, makeTex } = makeCache(4);
    const retired = cache.acquire('A', 100, makeTex('A_old'));
    cache.invalidate('A');
    const current = cache.acquire('A', 200, makeTex('A_new'));
    const other = cache.acquire('B', 300, makeTex('B'));
    cache.clearAll();
    assert.equal(retired.value.destroyed, true);
    assert.equal(current.value.destroyed, true);
    assert.equal(other.value.destroyed, true);
    assert.deepEqual(disposed.map(d => d.id).sort(), [retired.value.id, current.value.id, other.value.id].sort());
    assert.equal(cache.getStats().entryCount, 0);
    assert.equal(cache.getStats().estimatedBytes, 0);
    cache.clearAll();
    assert.equal(disposed.length, 3, 'second shutdown must not dispose anything twice');
}

console.log('card-texture-cache.test.mjs: ALL PASS');
