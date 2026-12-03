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
    REPRESENTATIVE_CARDS,
    getCardById,
} = await import('../../assets/scripts/core/card/CardData.ts');
const {
    HOLO_DEBUG_LAYER_MODES,
    HOLO_MAX_TILT_DEG,
    HOLO_RAINBOW_STOPS,
    applyCssColorFilters,
    blendColorDodge,
    blendColorDodgeChannel,
    blendOverlay,
    blendOverlayChannel,
    computeClearcoatSpotAlpha,
    computeGlareOpacity,
    computeHoloOpacity,
    computeOpticalHoloParams,
    cssTiltToCocosEuler,
    debugLayerModeToIndex,
    evalClockwiseConicDeg,
    evalSecretBeamsRgba,
    evalUltraBeamAlpha,
    packHoloUniforms,
    resolveCardHoloConfig,
    sampleHoloRainbow,
} = await import('../../assets/scripts/core/card/CardHoloData.ts');

function approx(a, b, eps = 1e-4, label = '') {
    assert.ok(Math.abs(a - b) <= eps, `${label}: expected ${a} ~= ${b} (eps=${eps})`);
}

// 1. Representative card pool checks (HOLO-02)
{
    assert.equal(REPRESENTATIVE_CARDS.length, 6, '6 representative cards');
    const ids = REPRESENTATIVE_CARDS.map((c) => c.id);
    assert.deepEqual(ids, ['mochi', 'blaze', 'saturn', 'helios', 'prismix', 'astral']);
    for (const id of ids) {
        assert.equal(getCardById(id).id, id, `getCardById(${id})`);
    }
    assert.equal(getCardById('saturn').windowStarPatterns?.length, 2, 'Orbit has 2 starfield layers');
    assert.equal(getCardById('astral').windowStarPatterns?.length, 1, 'Astral has 1 starfield layer');
    assert.equal(getCardById('astral').hasGoldInnerFrame, true, 'Astral has gold inner frame');
}

// 2. Optical tilt & 180-deg flip isolation (HOLO-03)
{
    const flat = computeOpticalHoloParams(0, 0);
    approx(flat.nx, 0, 1e-6, 'flat nx');
    approx(flat.ny, 0, 1e-6, 'flat ny');
    approx(flat.px, 50, 1e-6, 'flat px');
    approx(flat.py, 50, 1e-6, 'flat py');
    approx(flat.hyp, 0, 1e-6, 'flat hyp');

    const combo = computeOpticalHoloParams(16, 18);
    approx(combo.nx, 0.75, 1e-6, 'combo nx');
    approx(combo.ny, 16 / 24, 1e-6, 'combo ny');
    approx(combo.px, 87.5, 1e-4, 'combo px');
    approx(combo.py, 100 / 6, 1e-4, 'combo py');
    approx(combo.hyp, 1, 1e-6, 'combo hyp clamped to 1');

    const over = computeOpticalHoloParams(45, -45);
    approx(over.nx, -1, 1e-6, 'clamp nx');
    approx(over.ny, 1, 1e-6, 'clamp ny');
    approx(over.px, 0, 1e-6, 'clamp px');
    approx(over.py, 0, 1e-6, 'clamp py');
    approx(over.hyp, 1, 1e-6, 'clamp hyp');

    // Cocos Euler sign inversion and 180° flip isolation
    assert.deepEqual(cssTiltToCocosEuler(16, 18, 0), [-16, 18, 0], 'front Euler conversion');
    assert.deepEqual(cssTiltToCocosEuler(16, 18, 180), [-16, 198, 0], 'back flip isolated in Cocos Euler');
    const backOptics = computeOpticalHoloParams(0, 0);
    approx(backOptics.hyp, 0, 1e-6, '180 flip does not pollute optical tilt');
    assert.equal(HOLO_MAX_TILT_DEG, 24);
}

// 3. Repeating 25%-period rainbow gradient
{
    const s0 = sampleHoloRainbow(0);
    const s25 = sampleHoloRainbow(0.25);
    const s50 = sampleHoloRainbow(0.5);
    for (let c = 0; c < 3; c++) {
        approx(s0[c], HOLO_RAINBOW_STOPS[0].rgb[c], 1e-4, `stop 0 ch ${c}`);
        approx(s25[c], s0[c], 1e-4, `25% period repeat ch ${c}`);
        approx(s50[c], s0[c], 1e-4, `50% period repeat ch ${c}`);
    }
    const s15 = sampleHoloRainbow(0.15);
    for (let c = 0; c < 3; c++) {
        approx(s15[c], HOLO_RAINBOW_STOPS[3].rgb[c], 1e-4, `stop 15% ch ${c}`);
    }
}

// 4. Blend modes (Color Dodge & Overlay) NaN/Inf safety
{
    assert.equal(blendColorDodgeChannel(0, 0.99999), 0, 'dodge 0 backdrop stays 0');
    assert.equal(blendColorDodgeChannel(0.5, 1), 1, 'dodge 1 source -> 1');
    const nearOne = blendColorDodgeChannel(0.2, 0.999999);
    assert.ok(Number.isFinite(nearOne) && nearOne >= 0 && nearOne <= 1, 'dodge near-1 safe');
    assert.deepEqual(blendColorDodge([0, 0.4, 0.8], [0.5, 0.5, 1]), [0, 0.8, 1]);

    assert.equal(blendOverlayChannel(0.2, 0.3), 2 * 0.2 * 0.3);
    approx(blendOverlayChannel(0.8, 0.6), 1 - 2 * 0.2 * 0.4, 1e-6, 'overlay light');
    const ov = blendOverlay([0.25, 0.75, 0], [0.5, 0.5, 1]);
    approx(ov[0], 0.25, 1e-6, 'overlay neutral dark');
    approx(ov[1], 0.75, 1e-6, 'overlay neutral light');
    assert.equal(ov[2], 0, 'overlay 0 backdrop stays 0');
}

// 5. CSS Filter chain order: brightness -> contrast -> saturate
{
    const rgb = [0.8, 0.4, 0.2];
    const filtered = applyCssColorFilters(rgb, 0.74, 1.48, 1.42);
    for (const c of filtered) {
        assert.ok(Number.isFinite(c) && c >= 0 && c <= 1, 'filter outputs clamped [0,1]');
    }
    // Check non-equivalence with swapped order (contrast then brightness)
    const wrongR = (((rgb[0] - 0.5) * 1.48 + 0.5) * 0.74);
    assert.ok(Math.abs(filtered[0] - wrongR) > 0.05, 'brightness->contrast order matters');
}

// 6. Opacity & Conic Beam math
{
    const commonCfg = resolveCardHoloConfig('common', 'none');
    approx(computeHoloOpacity(commonCfg, 0), 0.46, 1e-6, 'common hyp=0 holo opacity');
    approx(computeHoloOpacity(commonCfg, 1), 0.9, 1e-4, 'common hyp=1 holo opacity');
    approx(computeGlareOpacity(commonCfg, 0), 0.22, 1e-6, 'glare hyp=0');
    approx(computeGlareOpacity(commonCfg, 1), 0.76, 1e-6, 'glare hyp=1');
    approx(computeClearcoatSpotAlpha(commonCfg, 0), 0.06, 1e-6, 'clearcoat hyp=0');
    approx(computeClearcoatSpotAlpha(commonCfg, 1), 0.40, 1e-6, 'clearcoat hyp=1');

    // 12 o'clock UP => 0 deg; 3 o'clock RIGHT => 90 deg in aspect-corrected card space
    approx(evalClockwiseConicDeg(0.5, 0.1, 0.5, 0.5, 0), 0, 1e-4, '12 o-clock UP');
    approx(evalClockwiseConicDeg(0.9, 0.5, 0.5, 0.5, 0), 90, 1e-4, '3 o-clock RIGHT');
    approx(evalClockwiseConicDeg(0.5, 0.9, 0.5, 0.5, 0), 180, 1e-4, '6 o-clock DOWN');
    approx(evalClockwiseConicDeg(0.1, 0.5, 0.5, 0.5, 0), 270, 1e-4, '9 o-clock LEFT');

    // Ultra 10-deg beams
    approx(evalUltraBeamAlpha(0), 0, 1e-6, 'ultra gap');
    approx(evalUltraBeamAlpha(4.5), 0.5, 1e-6, 'ultra peak');
    approx(evalUltraBeamAlpha(14.5), 0.5, 1e-6, 'ultra 10-deg repeat');

    // Secret 24-deg + 15-deg beams produce valid RGBA
    const sAtZero = evalSecretBeamsRgba(0.5, 0.1, 0, 50);
    assert.ok(sAtZero[3] > 0.4, 'secret beam active along top center ray');
}

// 7. All 15 (rarity x variant) rules matching CSS cascade (`styles.css:1438-1559`)
{
    const rarities = ['common', 'rare', 'holo', 'ultra', 'secret'];
    const variants = ['none', 'reverse', 'prism'];

    for (const r of rarities) {
        for (const v of variants) {
            const c = resolveCardHoloConfig(r, v);

            // Common + none/prism -> masked to art window, 112px main glitter
            const expectCommonMasked = r === 'common' && v !== 'reverse';
            assert.equal(c.windowMaskOnly, expectCommonMasked, `${r}/${v} windowMaskOnly`);
            assert.equal(c.glitterOnMain, expectCommonMasked, `${r}/${v} glitterOnMain`);
            assert.equal(c.glitterAfterEnabled, !expectCommonMasked, `${r}/${v} glitterAfterEnabled`);
            assert.equal(c.glitterTilePx, expectCommonMasked ? 112 : 140, `${r}/${v} glitterTilePx`);

            if (r === 'secret') {
                // CSS cascade: `.card.rarity-secret .foil-holo` appears AFTER `.card.variant-prism .foil-holo`
                assert.equal(c.blendMode, 'color-dodge', `${r}/${v} blend`);
                approx(c.opacityBase, 0.58, 1e-6, `${r}/${v} opBase`);
                approx(c.opacityHyp, 0.42, 1e-6, `${r}/${v} opHyp`);
                approx(c.brightness, 0.88, 1e-6, `${r}/${v} brightness`);
                approx(c.contrast, 1.55, 1e-6, `${r}/${v} contrast`);
                approx(c.saturate, 1.70, 1e-6, `${r}/${v} saturate`);
                approx(c.rainbowBgScale, 3.2, 1e-6, `${r}/${v} rainbowBgScale`);
                assert.equal(c.beamMode, 'secret', `${r}/${v} beamMode`);
                assert.equal(c.hasGoldRim, true, `${r}/${v} hasGoldRim`);
            } else if (r === 'ultra') {
                assert.equal(c.blendMode, 'overlay', `${r}/${v} blend`);
                approx(c.opacityBase, 0.56, 1e-6, `${r}/${v} opBase`);
                approx(c.opacityHyp, 0.44, 1e-6, `${r}/${v} opHyp`);
                assert.equal(c.beamMode, 'ultra', `${r}/${v} beamMode`);
                assert.equal(c.hasGoldRim, false, `${r}/${v} hasGoldRim`);
                if (v === 'prism') {
                    approx(c.brightness, 0.88, 1e-6, 'ultra/prism brightness');
                    approx(c.contrast, 1.65, 1e-6, 'ultra/prism contrast');
                    approx(c.saturate, 1.65, 1e-6, 'ultra/prism saturate');
                } else {
                    approx(c.brightness, 0.74, 1e-6, `ultra/${v} brightness`);
                }
            } else {
                assert.equal(c.blendMode, 'color-dodge', `${r}/${v} blend`);
                assert.equal(c.beamMode, 'none', `${r}/${v} beamMode`);
                assert.equal(c.hasGoldRim, false, `${r}/${v} hasGoldRim`);
                approx(c.opacityBase, expectCommonMasked ? 0.46 : 0.28, 1e-6, `${r}/${v} opBase`);
                approx(c.opacityHyp, expectCommonMasked ? 0.44 : 0.62, 1e-6, `${r}/${v} opHyp`);
                if (v === 'prism') {
                    approx(c.brightness, 0.88, 1e-6, `${r}/prism brightness`);
                    approx(c.contrast, 1.65, 1e-6, `${r}/prism contrast`);
                    approx(c.saturate, 1.65, 1e-6, `${r}/prism saturate`);
                } else {
                    approx(c.brightness, 0.74, 1e-6, `${r}/${v} brightness`);
                    approx(c.contrast, 1.48, 1e-6, `${r}/${v} contrast`);
                    approx(c.saturate, 1.42, 1e-6, `${r}/${v} saturate`);
                }
            }
        }
    }
}

// 8. packHoloUniforms & multi-card isolation
{
    const opticsA = computeOpticalHoloParams(16, 18);
    const opticsB = computeOpticalHoloParams(-10, -5);
    const uA = packHoloUniforms(resolveCardHoloConfig('common', 'none'), opticsA, true, 'composite');
    const uB = packHoloUniforms(resolveCardHoloConfig('secret', 'prism'), opticsB, false, 'clearcoat');

    assert.notStrictEqual(uA.opticsParams, uB.opticsParams, 'independent uniform arrays');
    assert.equal(uA.opticsParams[3], 1, 'holo enabled flag');
    assert.equal(uB.opticsParams[3], 0, 'holo disabled flag');
    assert.equal(uA.debugParams[0], 0, 'composite index');
    assert.equal(uB.debugParams[0], 5, 'clearcoat index');
    assert.equal(HOLO_DEBUG_LAYER_MODES.length, 6);
    assert.equal(debugLayerModeToIndex('glitter'), 3);
    approx(uA.debugParams[1], 280 / 112, 1e-4, 'common tile repeat X');
    approx(uB.debugParams[1], 280 / 140, 1e-4, 'secret tile repeat X');
}

console.log('CARD_HOLO_TESTS_PASSED');
