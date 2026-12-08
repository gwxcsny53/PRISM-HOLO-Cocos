import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

registerHooks({
    resolve(specifier, context, nextResolve) {
        if ((specifier.startsWith('./') || specifier.startsWith('../')) && !specifier.endsWith('.ts') && context.parentURL?.includes('/assets/scripts/')) {
            return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
    },
});

const { AudioEventRouter, createEmptySfxCallCounts } = await import('../../assets/scripts/core/audio/AudioEventTypes.ts');
const { CardSpreadController } = await import('../../assets/scripts/core/card/CardSpreadController.ts');
const { getFixedTestDeck } = await import('../../assets/scripts/demo/DemoFixedDecks.ts');

function createMockAudioSink() {
    const log = [];
    let muted = false;
    let volume = 0.78;
    let rip = 0;
    const callCounts = createEmptySfxCallCounts();

    const record = (method, ...args) => {
        log.push({ method, args });
        if (method in callCounts) {
            callCounts[method]++;
        }
    };

    const sink = {
        unlock() {},
        setMuted(m) { muted = m; },
        toggleMute() { muted = !muted; return muted; },
        isMuted() { return muted; },
        setMasterVolume(v) { volume = v; },
        getMasterVolume() { return volume; },
        packArrive() { record('packArrive'); },
        grab() { record('grab'); },
        ouch() { record('ouch'); },
        setRip(v) {
            if (v === 0 && rip === 0) return;
            rip = v;
            record('setRip', v);
        },
        relief() { record('relief'); },
        boing() { record('boing'); },
        burst(isGodPack) { record('burst', isGodPack); },
        shake(maxRank) { record('shake', maxRank); },
        swirl(duration) { record('swirl', duration); },
        cardLand(slot) { record('cardLand', slot); },
        cardTease(rarity, slot) { record('cardTease', rarity, slot); },
        cardFlip(rarity, slot) { record('cardFlip', rarity, slot); },
        cardHover(slot) { record('cardHover', slot); },
        click() { record('click'); },
        getTelemetry() {
            return {
                supported: true,
                unlocked: true,
                contextState: 'running',
                contextCreateCount: 1,
                muted,
                masterVolume: volume,
                ripIntensity: rip,
                activeVoiceCount: 0,
                peakVoiceCount: 0,
                droppedVoiceCount: 0,
                totalCalls: log.length,
                callCounts: { ...callCounts },
            };
        },
        destroy() {},
    };

    return { sink, log, clear: () => { log.length = 0; } };
}

// 1. Verify zero cc / DOM / window dependency inside assets/scripts/core/audio/
{
    const audioCoreDir = path.resolve('assets/scripts/core/audio');
    const files = fs.readdirSync(audioCoreDir).filter((f) => f.endsWith('.ts'));
    assert.ok(files.includes('AudioSfxMath.ts'));
    assert.ok(files.includes('AudioEventTypes.ts'));
    for (const file of files) {
        const raw = fs.readFileSync(path.join(audioCoreDir, file), 'utf8');
        const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        assert.equal(/\bfrom\s+['"]cc['"]/.test(codeOnly), false, `${file} must not import cc`);
        assert.equal(/\bwindow\b|\bdocument\b|\bAudioContext\b/.test(codeOnly), false, `${file} must not reference DOM/window/AudioContext`);
    }
}

// 2. All 14 SFX events & tear guards
{
    const { sink, log, clear } = createMockAudioSink();
    const router = new AudioEventRouter(sink);

    router.onPackArrive();
    router.onPackGrabbed();
    router.onTearWinceStart();
    router.onTearWinceStart(); // duplicate wince in same tear ignored
    router.onTearProgressFrame('idle', 0.04, 0.016, false);
    router.onTearProgressFrame('idle', 0, 0.016, false); // stops rip
    router.onTearProgressFrame('idle', 0, 0.016, false); // already stopped -> no duplicate setRip(0)
    router.onTearRelease(true, true); // relief + setRip(0)

    router.onTearWinceStart(); // allowed again after release
    router.onTearRelease(false, true); // boing + setRip(0)

    router.onShakePeek(5);
    router.onPackOpened(1, true);
    router.onPackOpened(1, true); // same generation burst ignored
    router.onOrbitStarted(1, 1.22);
    router.onOrbitStarted(1, 1.22); // same generation swirl ignored
    router.onCardLanded(3);
    router.onCardHoverChanged(1, 'ultra', true, false); // tease
    router.onCardHoverChanged(1, 'ultra', false, false); // leave -> silent
    router.onCardHoverChanged(4, 'common', true, false); // common hover -> cardHover
    router.onCardHoverChanged(1, 'ultra', true, true); // revealed hover -> cardHover
    router.onCardRevealed('secret', 2);
    router.onUiClick();

    const methods = log.map((e) => e.method);
    assert.deepEqual(methods, [
        'packArrive',
        'grab',
        'ouch',
        'setRip',
        'setRip',
        'relief',
        'ouch',
        'boing',
        'shake',
        'burst',
        'swirl',
        'cardLand',
        'cardTease',
        'cardHover',
        'cardHover',
        'cardFlip',
        'click',
    ]);
    assert.equal(log.find((e) => e.method === 'burst').args[0], true);
    assert.equal(log.find((e) => e.method === 'shake').args[0], 5);
    assert.deepEqual(log.find((e) => e.method === 'cardTease').args, ['ultra', 1]);
    assert.deepEqual(log.find((e) => e.method === 'cardFlip').args, ['secret', 2]);

    // Pause, release, inactive settle, and packOpened stop active rip (> 0 -> 0)
    clear();
    router.onTearProgressFrame('idle', 0.05, 0.016, false, true);
    router.onTearProgressFrame('idle', 0.05, 0.016, true, true);
    assert.equal(log[0].method, 'setRip');
    assert.ok(log[0].args[0] > 0);
    assert.deepEqual(log[1], { method: 'setRip', args: [0] });

    // Inactive spring settle after partial release must NOT re-trigger setRip
    clear();
    router.onTearRelease(true, true);
    router.onTearProgressFrame('idle', 0.04, 0.016, false, false);
    assert.deepEqual(log, [{ method: 'relief', args: [] }]);

    clear();
    router.onTearProgressFrame('idle', 0.05, 0.016, false);
    router.onPackOpened(99, false);
    assert.ok(log[0].method === 'setRip' && log[0].args[0] > 0);
    assert.deepEqual(log[1], { method: 'setRip', args: [0] });
    assert.deepEqual(log[2], { method: 'burst', args: [false] });
}

// 3. Reduced Motion suppresses ONLY packArrive and swirl
{
    const { sink, log } = createMockAudioSink();
    const router = new AudioEventRouter(sink);
    router.setReducedMotion(true);

    router.onPackArrive(); // suppressed
    router.onOrbitStarted(2, 1.22); // suppressed

    router.onPackGrabbed();
    router.onTearWinceStart();
    router.onTearProgressFrame('idle', 0.03, 0.016, false);
    router.onTearRelease(true, true);
    router.onTearRelease(false, true);
    router.onShakePeek(4);
    router.onPackOpened(2, false);
    router.onCardLanded(0);
    router.onCardHoverChanged(1, 'holo', true, false);
    router.onCardHoverChanged(4, 'common', true, true);
    router.onCardRevealed('ultra', 3);
    router.onUiClick();

    const methods = log.map((e) => e.method);
    assert.equal(methods.includes('packArrive'), false);
    assert.equal(methods.includes('swirl'), false);
    for (const expected of ['grab', 'ouch', 'setRip', 'relief', 'boing', 'shake', 'burst', 'cardLand', 'cardTease', 'cardHover', 'cardFlip', 'click']) {
        assert.equal(methods.includes(expected), true, `Expected ${expected} to stay active in Reduced Motion`);
    }
}

// 4. CardSpreadController onCardHoverChanged edge-only integration
{
    const { sink, log, clear } = createMockAudioSink();
    const router = new AudioEventRouter(sink);
    const spread = new CardSpreadController(getFixedTestDeck('mixed'), () => 0.5);
    spread.setEvents({
        onPackOpened: (s) => router.onPackOpened(s.openingGeneration, s.deck.isGodPack),
        onOrbitStarted: (g) => router.onOrbitStarted(g, 1.22),
        onCardLanded: (ctx) => router.onCardLanded(ctx.slot),
        onCardRevealed: (ctx) => router.onCardRevealed(ctx.cardDefinition.rarity, ctx.slot),
        onCardHoverChanged: (ctx, hovered, revealed) =>
            router.onCardHoverChanged(ctx.slot, ctx.cardDefinition.rarity, hovered, revealed),
    });

    const viewport = {
        viewportWidthCss: 1280,
        viewportHeightCss: 720,
        referenceCardWidthCss: 205.6,
        cardWorldWidth: 1.0,
        cameraDistanceZ: 4.9,
        zoomSafeScaleMultiplier: 1,
    };

    spread.startPackOpening({
        packPoseXCss: 0,
        packPoseYCss: 0,
        packPoseRxDeg: 0,
        packPoseRyDeg: 0,
        packPoseRzDeg: 0,
        packWidthCss: 280,
        packHeightCss: 406,
        maxTearY: 16,
        tearDirection: 1,
        reducedMotion: true,
        deck: getFixedTestDeck('mixed'),
    }, viewport);

    // Step past spread ready gate
    for (let i = 0; i < 10; i++) spread.step(0.03, 0, 0, 0, viewport);
    assert.equal(spread.stageState, 'spread');

    clear();
    // Mixed deck: idx 0 (slot 4) is ASTRAL (secret), idx 4 (slot 0) is MOCHI (common, auto-flipped)
    const secretItem = spread.items[0];
    assert.equal(secretItem.entry.cardDefinition.rarity, 'secret');

    // Hover secret card across multiple frames -> only 1 cardTease call!
    secretItem.motion.setPointerHover(true, 0.5, 0.5);
    for (let i = 0; i < 12; i++) spread.step(0.016, 0, 0, 0, viewport);
    assert.equal(log.length, 1);
    assert.deepEqual(log[0], { method: 'cardTease', args: ['secret', secretItem.slot] });

    // Leave secret card -> silent
    clear();
    secretItem.motion.setPointerHover(false, 0.5, 0.5);
    for (let i = 0; i < 6; i++) spread.step(0.016, 0, 0, 0, viewport);
    assert.equal(log.length, 0);

    // Reveal secret card -> cardFlip, then hover again -> cardHover (not tease)
    clear();
    spread.revealCardById(secretItem.instanceId);
    spread.step(0.016, 0, 0, 0, viewport);
    assert.deepEqual(log[0], { method: 'cardFlip', args: ['secret', secretItem.slot] });

    clear();
    secretItem.motion.setPointerHover(true, 0.5, 0.5);
    spread.step(0.016, 0, 0, 0, viewport);
    assert.deepEqual(log, [{ method: 'cardHover', args: [secretItem.slot] }]);
}

console.log('PASS: audio-event-routing.test.mjs');
