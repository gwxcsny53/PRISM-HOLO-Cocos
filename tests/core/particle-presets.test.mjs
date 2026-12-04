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
    CONFETTI_COLORS_GOD,
    CONFETTI_COLORS_NORMAL,
    DEFAULT_SPARK_PRESET,
    TEAR_TIP_SPARK_PRESET,
    getCardRevealPreset,
    getConfettiPalette,
    getConfettiPoolCount,
    getPackBurstRingSpecs,
    getPackBurstSparkPreset,
    getReservedLuckArmPreset,
    getReservedShakePackSparkPreset,
    parseHexColor01,
} = await import('../../assets/scripts/core/effects/ParticlePresets.ts');

// 1. Confetti pool counts & palettes (Normal vs God Pack vs Coarse)
assert.equal(getConfettiPoolCount(false, false), 210);
assert.equal(getConfettiPoolCount(false, true), 260);
assert.equal(getConfettiPoolCount(true, false), 120);
assert.equal(getConfettiPoolCount(true, true), 120);
assert.equal(getConfettiPalette(false).length, 8);
assert.deepEqual(getConfettiPalette(false), CONFETTI_COLORS_NORMAL);
assert.equal(getConfettiPalette(true).length, 6);
assert.deepEqual(getConfettiPalette(true), CONFETTI_COLORS_GOD);

// 2. Pack burst twin rings & spark presets
const normalRings = getPackBurstRingSpecs(280, false);
assert.equal(normalRings.length, 2);
assert.equal(normalRings[0].color, '#5ce6ff');
assert.equal(normalRings[0].age, 0);
assert.equal(normalRings[1].color, '#ff66dc');
assert.equal(normalRings[1].age, -0.05);

const godRings = getPackBurstRingSpecs(280, true);
assert.equal(godRings[0].color, '#ffd454');
assert.equal(getPackBurstSparkPreset(false).count, 42);
assert.equal(getPackBurstSparkPreset(true).count, 24);
assert.equal(DEFAULT_SPARK_PRESET.count, 12);
assert.equal(TEAR_TIP_SPARK_PRESET.colors.length, 5);

// 3. Exhaustive 5 rarities x 3 foil variants x Fine/Coarse matrix
const rarities = ['common', 'rare', 'holo', 'ultra', 'secret'];
const variants = ['none', 'reverse', 'prism'];
for (const rarity of rarities) {
    for (const variant of variants) {
        const fine = getCardRevealPreset(rarity, variant, 100, false);
        const coarse = getCardRevealPreset(rarity, variant, 100, true);
        if (rarity === 'common' && variant === 'none') {
            assert.equal(fine, null, 'Common None must emit 0 reveal particles');
            assert.equal(coarse, null);
        } else if (rarity === 'common' || rarity === 'rare') {
            assert.equal(fine.rings.length, 1);
            assert.equal(fine.sparks.count, 15);
            assert.equal(coarse.sparks.count, 15, `${rarity}/${variant} sparks must NOT change on coarsePointer`);
            assert.equal(fine.rings[0].r0, 35);
            assert.equal(fine.rings[0].r1, 175);
        } else if (rarity === 'holo') {
            assert.equal(fine.rings.length, 1);
            assert.equal(fine.sparks.count, 24);
            assert.equal(coarse.sparks.count, 24, 'Holo sparks unaffected by coarsePointer');
        } else if (rarity === 'ultra') {
            assert.equal(fine.rings.length, 2);
            assert.equal(fine.rings[0].color, '#ffd454');
            assert.equal(fine.rings[1].color, '#ffffff');
            assert.equal(fine.rings[1].age, -0.05);
            assert.equal(fine.sparks.count, 40);
            assert.equal(coarse.sparks.count, 24);
        } else if (rarity === 'secret') {
            assert.equal(fine.rings.length, 3);
            assert.deepEqual(fine.rings.map((r) => r.color), ['#ff5cd6', '#ffd454', '#5ce6ff']);
            assert.equal(fine.rings[2].age, -0.11);
            assert.equal(fine.sparks.count, 58);
            assert.equal(coarse.sparks.count, 34);
        }
    }
}

// 4. Color parsing & reserved future presets
const [r, g, b] = parseHexColor01('#ffd454');
assert.ok(Math.abs(r - 1) < 1e-4 && Math.abs(g - 212 / 255) < 1e-4 && Math.abs(b - 84 / 255) < 1e-4);
const luckPreset = getReservedLuckArmPreset(280, false);
assert.equal(luckPreset.rings.length, 2);
assert.equal(luckPreset.sparks.count, 30);
assert.equal(getReservedShakePackSparkPreset('secret', true).count, 9);

console.log('particle-presets.test.mjs: all assertions passed');
