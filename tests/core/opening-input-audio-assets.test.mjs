import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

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

const { AudioEventRouter, createEmptySfxCallCounts } = await import('../../assets/scripts/core/audio/AudioEventTypes.ts');
const { computeCardFrontConfigHash } = await import('../../assets/scripts/core/card/CardCatalog.ts');
const { MOCHI_CARD } = await import('../../assets/scripts/core/card/CardData.ts');
const { PackFeedbackController } = await import('../../assets/scripts/core/effects/PackFeedbackController.ts');
const { OpeningInputLeaseManager } = await import('../../assets/scripts/core/opening/OpeningInputLease.ts');
const { validateAndBuildPackOpeningData } = await import('../../assets/scripts/core/opening/PackOpeningRequest.ts');

// 1. OpeningInputLeaseManager: single-owner contention, sequential handoff, and conflict-safe style restore
{
    const lease = new OpeningInputLeaseManager();
    const canvas = { tag: 'canvas-1' };

    const a1 = lease.acquire(canvas, 'compA', { touchAction: 'auto', tabIndex: -1, hadTabIndexAttr: false }, 'none', 0);
    assert.equal(a1.ok, true);
    assert.equal(lease.isOccupied(canvas), true);
    assert.equal(lease.getOwnerId(canvas), 'compA');

    // Second instance rejected while compA holds lease
    const b1 = lease.acquire(canvas, 'compB', { touchAction: 'none', tabIndex: 0, hadTabIndexAttr: true }, 'none', 0);
    assert.equal(b1.ok, false);
    assert.equal(b1.activeOwnerId, 'compA');

    // Releasing by wrong owner fails
    const wrongRel = lease.release(canvas, 'compB', { touchAction: 'none', tabIndex: 0 });
    assert.equal(wrongRel.released, false);
    assert.equal(lease.isOccupied(canvas), true);

    // If host actively modified touchAction during session, do NOT clobber host's new value
    const relA = lease.release(canvas, 'compA', { touchAction: 'pan-y', tabIndex: 0 });
    assert.equal(relA.released, true);
    assert.equal(relA.restoration.restoreTouchAction, false);
    assert.equal(relA.restoration.restoreTabIndex, true);
    assert.equal(relA.restoration.removeTabIndexAttr, true);
    assert.equal(lease.isOccupied(canvas), false);

    // Second instance succeeds after compA released
    const b2 = lease.acquire(canvas, 'compB', { touchAction: 'pan-y', tabIndex: -1, hadTabIndexAttr: false }, 'none', 0);
    assert.equal(b2.ok, true);
    const relB = lease.release(canvas, 'compB', { touchAction: 'none', tabIndex: 0 });
    assert.equal(relB.released, true);
    assert.equal(relB.restoration.restoreTouchAction, true);
    assert.equal(relB.restoration.touchActionValue, 'pan-y');
}

// 2. S2.4.3 Auto-Peek Gate fix (`PackFeedbackController.samplePointerMove`): idle-only + UI/drag/tear/modal blocking & energy reset
{
    const fb = new PackFeedbackController(() => 0.4);
    const built = validateAndBuildPackOpeningData(
        {
            packId: 'peek-gate',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'astral' },
            ],
        },
        { sessionId: 's_peek' },
    );
    fb.step(0.5, 'idle', false, false);

    // Blocked in `enter` stage (only button shake works in `enter`)
    assert.equal(fb.samplePointerMove(100, 'enter', 0, false, built.data, false), null);
    assert.equal(fb.samplePointerMove(250, 'enter', 0, false, built.data, false), null);
    assert.equal(fb.samplePointerMove(400, 'enter', 0, false, built.data, false), null);
    assert.equal(fb.getPointerShakeEnergy(), 0);

    // Button shake still allowed in `enter`
    const btnPeek = fb.triggerShakePeek('enter', 0, built.data, 'button', false);
    assert.equal(btnPeek.triggered, true);
    assert.equal(btnPeek.interruptedEnter, true);

    // Wait cooldown
    for (let i = 0; i < 10; i++) fb.step(0.05, 'idle', false, false);

    // Build partial energy in `idle`, then swipe over UI (`blockedByUiOrPointer=true`) -> must reset energy!
    fb.samplePointerMove(100, 'idle', 0, false, built.data, false);
    fb.samplePointerMove(220, 'idle', 0, false, built.data, false);
    assert.ok(fb.getPointerShakeEnergy() > 0);
    assert.equal(fb.samplePointerMove(360, 'idle', 0, false, built.data, false, false, true), null);
    assert.equal(fb.getPointerShakeEnergy(), 0);
}

// 3. S2.4.4 AudioEventRouter full generation rejection & stopAllSessionAudio
{
    const calls = [];
    let stopActiveCount = 0;
    let rip = 0;
    const sink = {
        unlock() {},
        setMuted() {},
        toggleMute() { return false; },
        isMuted() { return false; },
        setMasterVolume() {},
        getMasterVolume() { return 0.78; },
        packArrive() { calls.push('packArrive'); },
        grab() { calls.push('grab'); },
        ouch() { calls.push('ouch'); },
        setRip(v) {
            rip = v;
            calls.push(`setRip:${v.toFixed(2)}`);
        },
        relief() { calls.push('relief'); },
        boing() { calls.push('boing'); },
        burst(g) { calls.push(`burst:${g}`); },
        shake(r) { calls.push(`shake:${r}`); },
        swirl(d) { calls.push(`swirl:${d}`); },
        cardLand(s) { calls.push(`cardLand:${s}`); },
        cardTease(r, s) { calls.push(`cardTease:${r}:${s}`); },
        cardFlip(r, s) { calls.push(`cardFlip:${r}:${s}`); },
        cardHover(s) { calls.push(`cardHover:${s}`); },
        click() { calls.push('click'); },
        stopActiveVoices() {
            stopActiveCount++;
            rip = 0;
        },
        getTelemetry() {
            return {
                supported: true,
                unlocked: true,
                contextState: 'running',
                contextCreateCount: 1,
                muted: false,
                masterVolume: 0.78,
                ripIntensity: rip,
                activeVoiceCount: 0,
                peakVoiceCount: 0,
                droppedVoiceCount: 0,
                totalCalls: calls.length,
                callCounts: createEmptySfxCallCounts(),
            };
        },
        destroy() {},
    };

    const router = new AudioEventRouter(sink);
    router.bindGeneration(2);
    router.onTearProgressFrame('idle', 0.05, 0.016, false, true, 2);
    assert.ok(rip > 0);

    // Stale gen=1 events across ALL entry points must be dropped BEFORE mutating rip!
    const prevLen = calls.length;
    router.onPackArrive(1);
    router.onPackGrabbed(1);
    router.onTearWinceStart(1);
    router.onTearProgressFrame('idle', 0, 0.016, false, false, 1);
    router.onTearRelease(true, true, 1);
    router.onPackOpened(1, true);
    router.onOrbitStarted(1, 1.22);
    router.onShakePeek(5, 1);
    router.onCardLanded(0, 1);
    router.onCardHoverChanged(0, 'secret', true, false, 1);
    router.onCardRevealed('secret', 0, 1);
    assert.equal(calls.length, prevLen, 'Stale generation=1 must emit zero SFX and must not silence gen=2 rip');
    assert.ok(rip > 0);

    router.stopAllSessionAudio();
    assert.equal(stopActiveCount, 1);
    assert.equal(rip, 0);
}

// 4. CardPrintBuilder config hash isolation for same-ID custom CardDefinitions
{
    const baseHash = computeCardFrontConfigHash(MOCHI_CARD);
    const diffFrame = {
        ...MOCHI_CARD,
        frameGradient: {
            angleDeg: 155,
            stops: [
                { offset: 0, color: '#53237d' },
                { offset: 1, color: '#220c38' },
            ],
        },
    };
    const diffWindow = {
        ...MOCHI_CARD,
        windowRadialLayers: [
            {
                centerXRatio: 0.2,
                centerYRatio: 0.8,
                radiusXRatio: 0.5,
                radiusYRatio: 0.5,
                stops: [{ offset: 0, color: '#00ffaa' }],
            },
        ],
    };
    assert.notEqual(computeCardFrontConfigHash(diffFrame), baseHash);
    assert.notEqual(computeCardFrontConfigHash(diffWindow), baseHash);
    assert.notEqual(computeCardFrontConfigHash(diffFrame), computeCardFrontConfigHash(diffWindow));
}

console.log('opening-input-audio-assets.test.mjs: ALL PASS');
