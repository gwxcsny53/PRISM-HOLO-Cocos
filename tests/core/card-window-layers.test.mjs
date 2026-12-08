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

const {
    CARD_POOL,
    FACET_CARD,
    NIMBUS_CARD,
    SPROUT_CARD,
    TIDE_CARD,
    VORTEX_CARD,
    VOXEL_CARD,
    resolveWindowLayers,
} = await import('../../assets/scripts/core/card/CardData.ts');

function checkStops(stops, label) {
    assert.ok(stops.length >= 2, `${label}: at least 2 stops`);
    let prev = -Infinity;
    for (const s of stops) {
        assert.ok(Number.isFinite(s.offset) && s.offset >= 0 && s.offset <= 1, `${label}: valid offset ${s.offset}`);
        assert.ok(s.offset >= prev, `${label}: non-decreasing offset ${s.offset} >= ${prev}`);
        prev = s.offset;
        assert.notEqual(s.color.trim(), 'transparent', `${label}: must use matching-RGB 0-alpha instead of bare transparent`);
    }
}

// 1. All 12 cards resolve finite bottom-to-top window layers
{
    for (const card of CARD_POOL) {
        const layers = resolveWindowLayers(card);
        assert.ok(layers.length >= 2, `${card.id}: at least base linear + 1 layer`);
        assert.equal(layers[0].kind, 'linear', `${card.id}: bottom layer must be base linear`);
        for (let i = 0; i < layers.length; i++) {
            const l = layers[i];
            if (l.kind === 'linear') {
                assert.ok(Number.isFinite(l.gradient.angleDeg));
                checkStops(l.gradient.stops, `${card.id}.layer[${i}].linear`);
            } else if (l.kind === 'radial') {
                assert.ok(Number.isFinite(l.gradient.centerXRatio) && Number.isFinite(l.gradient.centerYRatio));
                assert.ok(l.gradient.radiusXRatio > 0 && l.gradient.radiusYRatio > 0);
                checkStops(l.gradient.stops, `${card.id}.layer[${i}].radial`);
            } else if (l.kind === 'tiled-linear') {
                assert.ok(l.tile.tileWidthRefPx > 0 && l.tile.tileHeightRefPx > 0);
                assert.ok(Number.isFinite(l.tile.gradient.angleDeg));
                checkStops(l.tile.gradient.stops, `${card.id}.layer[${i}].tiled-linear`);
            } else if (l.kind === 'starfield') {
                assert.ok(l.pattern.tileSizeRefPx > 0 && l.pattern.dotRadiusRefPx > 0);
                assert.ok(l.pattern.fadeRadiusRefPx >= l.pattern.dotRadiusRefPx);
            }
        }
    }
}

// 2. Voxel bottom-to-top lattice layers (linear 175 -> 28x28 135deg hard-stop tile -> top radial glow)
{
    const layers = resolveWindowLayers(VOXEL_CARD);
    assert.deepEqual(
        layers.map((l) => l.kind),
        ['linear', 'tiled-linear', 'radial'],
    );
    assert.equal(layers[0].gradient.angleDeg, 175);
    const tile = layers[1].tile;
    assert.equal(tile.tileWidthRefPx, 28);
    assert.equal(tile.tileHeightRefPx, 28);
    assert.equal(tile.offsetXRefPx, 0);
    assert.equal(tile.offsetYRefPx, 0);
    assert.equal(tile.gradient.angleDeg, 135);
    // Hard stops at 0.25, 0.5, 0.75
    assert.deepEqual(
        tile.gradient.stops.map((s) => s.offset),
        [0, 0.25, 0.25, 0.5, 0.5, 0.75, 0.75, 1],
    );
    assert.equal(layers[2].gradient.centerYRatio, 0.3);
}

// 3. Sprout, Nimbus, Tide layer ordering
{
    const sprout = resolveWindowLayers(SPROUT_CARD);
    assert.deepEqual(
        sprout.map((l) => l.kind),
        ['linear', 'radial', 'radial'],
    );
    assert.equal(sprout[1].gradient.centerYRatio, 1.0);
    assert.equal(sprout[2].gradient.centerYRatio, 0.22);

    const nimbus = resolveWindowLayers(NIMBUS_CARD);
    assert.deepEqual(
        nimbus.map((l) => l.kind),
        ['linear', 'radial'],
    );
    assert.equal(nimbus[1].gradient.centerYRatio, 0.2);

    const tide = resolveWindowLayers(TIDE_CARD);
    assert.deepEqual(
        tide.map((l) => l.kind),
        ['linear', 'radial', 'radial'],
    );
    assert.equal(tide[1].gradient.centerYRatio, 0.68);
    assert.equal(tide[2].gradient.centerYRatio, 0.18);
}

// 4. Facet oblique transparent highlight over radial glow
{
    const layers = resolveWindowLayers(FACET_CARD);
    assert.deepEqual(
        layers.map((l) => l.kind),
        ['linear', 'radial', 'linear'],
    );
    assert.equal(layers[0].gradient.angleDeg, 175);
    assert.equal(layers[1].gradient.centerYRatio, 0.42);
    assert.equal(layers[2].gradient.angleDeg, 125);
    assert.equal(layers[2].gradient.stops[0].color, 'rgba(255, 255, 255, 0.14)');
    assert.equal(layers[2].gradient.stops[3].color, 'rgba(176, 138, 255, 0.18)');
}

// 5. Vortex nebula starfield
{
    const layers = resolveWindowLayers(VORTEX_CARD);
    assert.deepEqual(
        layers.map((l) => l.kind),
        ['linear', 'radial', 'starfield'],
    );
    assert.equal(layers[0].gradient.angleDeg, 170);
    assert.equal(layers[2].pattern.tileSizeRefPx, 28);
    assert.equal(layers[2].pattern.offsetXRefPx, 6);
    assert.equal(layers[2].pattern.offsetYRefPx, 8);
    assert.equal(layers[2].pattern.dotRadiusRefPx, 1.0);
    assert.equal(layers[2].pattern.fadeRadiusRefPx, 1.6);
}

console.log('card-window-layers.test.mjs: ALL PASS');
