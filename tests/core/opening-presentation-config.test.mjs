import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (
            (specifier.startsWith('./') || specifier.startsWith('../')) &&
            !specifier.endsWith('.ts') &&
            context.parentURL?.includes('/assets/scripts/')
        ) {
            return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
    },
});

const {
    createDefaultOpeningPresentationConfig,
    PRISM_DEFAULT_PRESENTATION,
    MINIMAL_OPENING_PRESENTATION,
    validateAndResolvePresentationConfig,
} = await import('../../assets/scripts/core/opening/OpeningPresentationConfig.ts');

test('OpeningPresentationConfig: default preset and minimal preset resolve cleanly', () => {
    const def = createDefaultOpeningPresentationConfig('host');
    assert.equal(def.pack.mode, 'procedural');
    assert.equal(def.pack.mascot.mode, 'default');
    assert.equal(def.pack.foilIntensity, 1);
    assert.equal(def.interaction.tearMode, 'drag');
    assert.equal(def.interaction.autoReveal, 'common-none');
    assert.equal(def.hud.showDefaultHud, true);

    const defRes = validateAndResolvePresentationConfig(PRISM_DEFAULT_PRESENTATION);
    assert.equal(defRes.ok, true);

    const minRes = validateAndResolvePresentationConfig(MINIMAL_OPENING_PRESENTATION);
    assert.equal(minRes.ok, true);
    if (minRes.ok) {
        assert.equal(minRes.config.holo.enabled, false);
        assert.equal(minRes.config.effects.ribbon.enabled, false);
        assert.equal(minRes.config.effects.confetti.enabled, false);
        assert.equal(minRes.config.effects.sparks.enabled, false);
        assert.equal(minRes.config.effects.shockwave.enabled, false);
        assert.equal(minRes.config.audio.enabled, false);
        assert.equal(minRes.config.pack.mascot.mode, 'default');
    }
});

test('OpeningPresentationConfig: rejects unknown keys & prototype pollution strictly', () => {
    const unknownTop = validateAndResolvePresentationConfig({ bogusTopKey: true });
    assert.equal(unknownTop.ok, false);
    if (!unknownTop.ok) {
        assert.equal(unknownTop.error.code, 'INVALID_CONFIG');
        assert.match(unknownTop.error.message, /bogusTopKey/);
    }

    const unknownNested = validateAndResolvePresentationConfig({
        pack: { mascot: { unsupportedField: 123 } },
    });
    assert.equal(unknownNested.ok, false);
    if (!unknownNested.ok) {
        assert.equal(unknownNested.error.code, 'INVALID_CONFIG');
    }

    const protoObj = JSON.parse('{"__proto__":{"polluted":true}}');
    const protoRes = validateAndResolvePresentationConfig(protoObj);
    assert.equal(protoRes.ok, false);
    if (!protoRes.ok) {
        assert.equal(protoRes.error.code, 'INVALID_CONFIG');
    }
});

test('OpeningPresentationConfig: rejects out-of-range numbers, invalid colors, palettes, paths, and themes', () => {
    const badFoil = validateAndResolvePresentationConfig({ pack: { foilIntensity: -0.5 } });
    assert.equal(badFoil.ok, false);

    const nanTime = validateAndResolvePresentationConfig({ motion: { timeScale: Number.NaN } });
    assert.equal(nanTime.ok, false);

    const badColor = validateAndResolvePresentationConfig({ hud: { colors: { textPrimary: 'not-a-color' } } });
    assert.equal(badColor.ok, false);

    const badHoloPalette = validateAndResolvePresentationConfig({
        holo: { palette: ['#112233', '#445566'] },
    });
    assert.equal(badHoloPalette.ok, false);

    const emptyThemes = validateAndResolvePresentationConfig({ pack: { themes: [] } });
    assert.equal(emptyThemes.ok, false);

    const missingDefaultTheme = validateAndResolvePresentationConfig({
        pack: {
            themes: [{ name: 'CUSTOM', code: 'CUST-01', color: '#112233', highlight: '#445566', shadow: '#050810' }],
            defaultThemeId: 'NON_EXISTENT',
        },
    });
    assert.equal(missingDefaultTheme.ok, false);

    const unsafePath = validateAndResolvePresentationConfig({
        pack: { frontArtworkPath: '../secret/leak' },
    });
    assert.equal(unsafePath.ok, false);
});

test('OpeningPresentationConfig: legacy top-level OpeningOptions override nested presentation and isolate input', () => {
    const mutableInput = {
        audio: { enabled: true, initialMuted: false, masterVolume: 0.9 },
        motion: { reducedMotion: false, timeScale: 1.5 },
        hud: { showDefaultHud: true, copy: { title: 'My Title' } },
        effects: { confetti: { normalPalette: ['#ff0000', '#00ff00'] } },
    };

    const res = validateAndResolvePresentationConfig(mutableInput, {
        audioEnabled: false,
        initialMuted: true,
        masterVolume: 0.25,
        reducedMotion: true,
        showDefaultHud: false,
        brandCopyMode: 'demo',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    // Mutate caller object after resolution -> resolved config remains isolated
    mutableInput.effects.confetti.normalPalette.push('#0000ff');
    assert.equal(res.config.audio.enabled, false);
    assert.equal(res.config.audio.initialMuted, true);
    assert.equal(res.config.audio.masterVolume, 0.25);
    assert.equal(res.config.motion.reducedMotion, true);
    assert.equal(res.config.motion.reducedMotionExplicit, true);
    assert.equal(res.config.motion.timeScale, 1.5);
    assert.equal(res.config.hud.showDefaultHud, false);
    assert.equal(res.config.effects.confetti.normalPalette.length, 2);
});
