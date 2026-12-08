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

const { AudioEventRouter } = await import('../../assets/scripts/core/audio/AudioEventTypes.ts');
const { resolvePackTheme, validateAndBuildPackOpeningData } = await import(
    '../../assets/scripts/core/opening/PackOpeningRequest.ts'
);
const { PackOpeningSession } = await import('../../assets/scripts/core/opening/PackOpeningSession.ts');

test('resolvePackTheme & validateAndBuildPackOpeningData support custom theme catalog + defaultThemeId + legacy aliases', () => {
    const customThemes = [
        { name: 'VERDANT', code: 'VRD-01', color: '#1b6e4a', highlight: '#8ef5b3', shadow: '#062619' },
        { name: 'AMBER', code: 'AMB-02', color: '#9c6b1c', highlight: '#ffe07d', shadow: '#2b1a05' },
    ];

    const defRes = resolvePackTheme(undefined, customThemes, 'AMB-02');
    assert.equal(defRes.ok, true);
    if (defRes.ok) {
        assert.equal(defRes.themeIndex, 1);
        assert.equal(defRes.themeCode, 'AMB-02');
    }

    const legacyRes = resolvePackTheme('prism-blue');
    assert.equal(legacyRes.ok, true);
    if (legacyRes.ok) {
        assert.equal(legacyRes.themeCode, 'VLT-03');
        assert.equal(legacyRes.themeIndex, 2);
    }

    const badCustomTheme = validateAndBuildPackOpeningData(
        {
            packId: 'p1',
            themeId: 'UNKNOWN-99',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'voxel' },
                { cardId: 'blaze' },
                { cardId: 'helios' },
                { cardId: 'astral' },
            ],
        },
        {
            sessionId: 'sess-custom-bad',
            themes: customThemes,
            defaultThemeId: 'VRD-01',
        },
    );
    assert.equal(badCustomTheme.ok, false);

    const goodCustom = validateAndBuildPackOpeningData(
        {
            packId: 'p2',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'voxel' },
                { cardId: 'blaze' },
                { cardId: 'helios' },
                { cardId: 'astral' },
            ],
        },
        {
            sessionId: 'sess-custom-good',
            themes: customThemes,
            defaultThemeId: 'VRD-01',
        },
    );
    assert.equal(goodCustom.ok, true);
    if (goodCustom.ok) {
        assert.equal(goodCustom.themeCode, 'VRD-01');
        assert.equal(goodCustom.themeIndex, 0);
    }
});

test('AudioEventRouter: filters, enabled gate, fault isolation, and clean rip reset', () => {
    const calls = [];
    const fakeSink = {
        unlock: () => calls.push('unlock'),
        setMuted: (m) => {
            calls.push(['setMuted', m]);
            return m;
        },
        toggleMute: () => true,
        isMuted: () => false,
        setMasterVolume: (v) => calls.push(['setMasterVolume', v]),
        getMasterVolume: () => 1,
        setRip: (v) => calls.push(['setRip', v]),
        packArrive: () => calls.push('packArrive'),
        grab: () => calls.push('grab'),
        ouch: () => calls.push('ouch'),
        relief: () => calls.push('relief'),
        boing: () => calls.push('boing'),
        burst: (g) => calls.push(['burst', g]),
        swirl: (d) => calls.push(['swirl', d]),
        cardLand: (s) => calls.push(['cardLand', s]),
        cardTease: (r, s) => calls.push(['cardTease', r, s]),
        cardHover: (s) => calls.push(['cardHover', s]),
        cardFlip: (r, s) => calls.push(['cardFlip', r, s]),
        click: () => calls.push('click'),
        shake: (r) => calls.push(['shake', r]),
        stopActiveVoices: () => calls.push('stopActiveVoices'),
        getTelemetry: () => ({}),
        destroy: () => calls.push('destroy'),
    };

    const router = new AudioEventRouter(fakeSink);
    router.bindGeneration(1);
    router.setEnabled(true);
    router.setEventFilters({ cardTease: false });

    router.onCardHoverChanged(0, 'ultra', true, false, 1);
    router.onCardRevealed('ultra', 0, 1);
    assert.equal(
        calls.some((c) => Array.isArray(c) && c[0] === 'cardTease'),
        false,
    );
    assert.equal(
        calls.some((c) => Array.isArray(c) && c[0] === 'cardFlip'),
        true,
    );

    router.setEnabled(false);
    calls.length = 0;
    router.onCardRevealed('secret', 1, 1);
    assert.equal(calls.length, 0);

    // Fault isolation: throwing sink disables router after consecutive errors without throwing
    let errorCount = 0;
    const throwingSink = {
        ...fakeSink,
        cardFlip: () => {
            errorCount += 1;
            throw new Error('sink boom');
        },
        setRip: () => {
            // safe reset
        },
    };
    const faultyRouter = new AudioEventRouter(throwingSink);
    faultyRouter.bindGeneration(2);
    for (let i = 0; i < 10; i++) {
        faultyRouter.onCardRevealed('common', i % 5, 2);
    }
    assert.equal(faultyRouter.isFaultDisabled(), true);
    assert.equal(errorCount, 5);

    // Stop / unbind unconditionally zeros rip
    calls.length = 0;
    router.stopAllSessionAudio();
    assert.equal(
        calls.some((c) => Array.isArray(c) && c[0] === 'setRip' && c[1] === 0),
        true,
    );
});

test('PackOpeningSession: handle.finished settles even if hooks.onTerminate throws', async () => {
    const events = [];
    const session = new PackOpeningSession({
        onTerminate: () => {
            throw new Error('host cleanup blew up');
        },
    });
    session.subscribe((e) => events.push(e));
    const Built = validateAndBuildPackOpeningData(
        {
            packId: 'p-term',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'voxel' },
                { cardId: 'blaze' },
                { cardId: 'helios' },
                { cardId: 'astral' },
            ],
        },
        { sessionId: 'sess-1' },
    );
    assert.equal(Built.ok, true);
    if (!Built.ok) return;
    session.beginInitialize();
    session.finishInitialize();
    const handle = session.beginSession('sess-1', {
        packId: Built.data.id,
        cards: Built.cards,
    });
    session.markPlaying(Built.themeCode, Built.data.isGodPack);
    assert.throws(() => session.cancel('test-cancel'), /host cleanup blew up/);
    const result = await handle.finished;
    assert.equal(result.status, 'cancelled');
    assert.equal(result.reason, 'test-cancel');
    assert.equal(events.some((e) => e.type === 'cancelled'), true);
});
