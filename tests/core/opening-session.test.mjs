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

const { DEFAULT_CARD_DIMENSIONS } = await import('../../assets/scripts/core/card/CardGeometry.ts');
const { CardSpreadController } = await import('../../assets/scripts/core/card/CardSpreadController.ts');
const { validateAndBuildPackOpeningData } = await import('../../assets/scripts/core/opening/PackOpeningRequest.ts');
const { PackOpeningSession } = await import('../../assets/scripts/core/opening/PackOpeningSession.ts');

const VP = {
    viewportWidthCss: 1280,
    viewportHeightCss: 720,
    referenceCardWidthCss: 205.6,
    cardWorldWidth: DEFAULT_CARD_DIMENSIONS.width,
    cameraDistanceZ: 4.9,
    zoomSafeScaleMultiplier: 1,
};

function makeMixedSnap(deck, generation) {
    return {
        packPoseXCss: 0,
        packPoseYCss: 0,
        packPoseRxDeg: 0,
        packPoseRyDeg: 0,
        packPoseRzDeg: 0,
        packWidthCss: 244.8,
        packHeightCss: 354.7,
        maxTearY: 14,
        tearDirection: 1,
        reducedMotion: true,
        deck,
    };
}

// 1. Initialize & Play guards (`NOT_INITIALIZED`, `ALREADY_INITIALIZING`, `BUSY`, `DISPOSED`)
{
    const session = new PackOpeningSession();
    assert.equal(session.state, 'uninitialized');
    assert.equal(session.canStartPlay().ok, false);
    assert.equal(session.canStartPlay().error.code, 'NOT_INITIALIZED');

    const init1 = session.beginInitialize();
    assert.equal(init1.ok, true);
    assert.equal(init1.alreadyReady, false);
    assert.equal(session.state, 'initializing');

    const initConcurrent = session.beginInitialize();
    assert.equal(initConcurrent.ok, false);
    assert.equal(initConcurrent.error.code, 'ALREADY_INITIALIZING');

    const events = [];
    session.subscribe((e) => events.push(e.type));
    assert.equal(session.finishInitialize(), true);
    assert.equal(session.state, 'ready');
    assert.deepEqual(events, ['ready']);

    // Idempotent second initialize
    const init2 = session.beginInitialize();
    assert.equal(init2.ok, true);
    assert.equal(init2.alreadyReady, true);

    // Begin preparing -> BUSY blocks concurrent play
    const sid1 = session.allocateSessionId();
    const built = validateAndBuildPackOpeningData(
        {
            packId: 'p1',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'voxel' },
                { cardId: 'blaze' },
                { cardId: 'helios' },
                { cardId: 'astral' },
            ],
        },
        { sessionId: sid1 },
    );
    const h1 = session.beginSession(sid1, {
        packId: 'p1',
        themeCode: built.themeCode,
        isGodPack: false,
        cards: built.cards,
    });
    assert.equal(session.state, 'preparing');
    assert.equal(session.canStartPlay().ok, false);
    assert.equal(session.canStartPlay().error.code, 'BUSY');

    // Cancel during preparing resolves finished ONCE with status=cancelled, returns to ready
    h1.cancel('user-abort-load');
    const out1 = await h1.finished;
    assert.equal(out1.status, 'cancelled');
    assert.equal(out1.wasCompleted, false);
    assert.equal(out1.reason, 'user-abort-load');
    assert.equal(session.state, 'ready');
    assert.equal(events.includes('completed'), false);
    assert.equal(events.includes('cancelled'), true);
}

// 2. CardSpreadController + PackOpeningSession exact completion barrier (`cardRevealed` -> `allCardsRevealed` -> `cardRevealSettled` -> `completed` -> stay open until `close()`)
{
    const session = new PackOpeningSession();
    session.beginInitialize();
    session.finishInitialize();

    const sid = session.allocateSessionId();
    const built = validateAndBuildPackOpeningData(
        {
            packId: 'p-complete',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'voxel' },
                { cardId: 'blaze' },
                { cardId: 'helios' },
                { cardId: 'astral' },
            ],
        },
        { sessionId: sid },
    );

    const spread = new CardSpreadController(built.data, () => 0.5);
    spread.setEvents({
        onPackOpened: (s) => session.handlePackOpened(s.openingGeneration, s.deck.isGodPack),
        onCardEjected: (c) => session.handleCardEjected(c),
        onOrbitStarted: (g) => session.handleOrbitStarted(g),
        onCardLanded: (c) => session.handleCardLanded(c),
        onSpreadReady: (g) => session.handleSpreadReady(g),
        onCardRevealed: (c) => session.handleCardRevealed(c),
        onRevealAnimationSettled: (c) => session.handleCardRevealSettled(c),
    });

    const log = [];
    session.subscribe((ev) => log.push(ev));

    const handle = session.beginSession(sid, {
        packId: built.data.id,
        themeCode: built.themeCode,
        isGodPack: false,
        cards: built.cards,
    });
    session.markPlaying(built.themeCode, false);

    // Reduced motion opening + flip all (`step` clamps each dt to 0.05s; SPREAD_READY_REDUCED_DELAY_SEC = 0.1s)
    spread.setStageIdle();
    spread.startPackOpening(makeMixedSnap(built.data), VP, { generation: handle.openingGeneration });
    for (let i = 0; i < 3; i++) spread.step(0.05, 0, 0, 0, VP); // 0.15s -> enters spread
    assert.equal(spread.stageState, 'spread');

    // Step enough to auto-flip commons, then flip remaining non-commons
    for (let i = 0; i < 4; i++) spread.step(0.05, 0, 0, 0, VP);
    spread.triggerFlipAll();
    for (let i = 0; i < 40; i++) spread.step(0.05, 0, 0, 0, VP);
    session.reconcileFromSpreadItems(spread.items, handle.openingGeneration);

    // Verify all 5 revealed & settled once, completed fired ONCE, and session stays in `completed` until `close()`
    assert.equal(log.filter((e) => e.type === 'cardRevealed').length, 5);
    assert.equal(log.filter((e) => e.type === 'cardRevealSettled').length, 5);
    assert.equal(log.filter((e) => e.type === 'allCardsRevealed').length, 1);
    assert.equal(log.filter((e) => e.type === 'completed').length, 1);
    assert.equal(session.state, 'completed');

    const allIdx = log.findIndex((e) => e.type === 'allCardsRevealed');
    const compIdx = log.findIndex((e) => e.type === 'completed');
    assert.ok(allIdx < compIdx, 'allCardsRevealed must occur before or at completed');

    // RequestNext emits passive event without mutating session or creating a new pack
    assert.equal(session.emitRequestNext(), true);
    assert.equal(log.filter((e) => e.type === 'requestNext').length, 1);
    assert.equal(session.state, 'completed');

    // Repeated handle.close() only closes once and resolves `finished` once
    handle.close();
    handle.close();
    const outcome = await handle.finished;
    assert.equal(outcome.status, 'completed');
    assert.equal(outcome.wasCompleted, true);
    assert.equal(log.filter((e) => e.type === 'closed').length, 1);
    assert.equal(session.state, 'ready');
}

// 3. `close()` before completion cancels instead of faking `completed`, and stale generation events are rejected
{
    const session = new PackOpeningSession();
    session.beginInitialize();
    session.finishInitialize();

    const sid = session.allocateSessionId();
    const built = validateAndBuildPackOpeningData(
        {
            packId: 'p-early-close',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
            ],
        },
        { sessionId: sid },
    );
    const events = [];
    session.subscribe((e) => events.push(e.type));

    const handle = session.beginSession(sid, {
        packId: built.data.id,
        themeCode: built.themeCode,
        isGodPack: false,
        cards: built.cards,
    });
    session.markPlaying(built.themeCode, false);

    // Emit stale generation card reveal -> must be ignored
    session.handleCardRevealed({
        openingGeneration: handle.openingGeneration + 99,
        instanceId: built.cards[0].instanceId,
        idx: 0,
        slot: 4,
        cardDefinition: built.data.entries[0].cardDefinition,
        foilVariant: 'none',
    });
    assert.equal(events.includes('cardRevealed'), false);

    // Close early -> emits cancelled, NOT completed or closed
    handle.close();
    const outcome = await handle.finished;
    assert.equal(outcome.status, 'cancelled');
    assert.equal(outcome.wasCompleted, false);
    assert.equal(events.includes('completed'), false);
    assert.equal(events.includes('closed'), false);
    assert.equal(events.includes('cancelled'), true);
}

// 4. Subscriber error isolation & synchronous re-entrant `close()` / `cancel()` / `play()` inside callbacks
{
    const subErrors = [];
    const session = new PackOpeningSession({
        onSubscriberError: (err) => subErrors.push(err),
    });
    session.beginInitialize();
    session.finishInitialize();

    const sid1 = session.allocateSessionId();
    const b1 = validateAndBuildPackOpeningData(
        {
            packId: 'reentrant-1',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'voxel' },
                { cardId: 'blaze' },
                { cardId: 'helios' },
                { cardId: 'astral' },
            ],
        },
        { sessionId: sid1 },
    );

    const observed = [];
    // Throwing subscriber must NOT stop healthy subscriber or state machine
    session.subscribe(() => {
        throw new Error('boom-from-subscriber');
    });
    const unsubReenter = session.subscribe((ev) => {
        observed.push(ev.type);
        if (ev.type === 'cardRevealed') {
            // Re-entrantly cancel current session synchronously during callback
            session.cancel('reentrant-abort');
        }
    });

    const h1 = session.beginSession(sid1, {
        packId: b1.data.id,
        themeCode: b1.themeCode,
        isGodPack: false,
        cards: b1.cards,
    });
    session.markPlaying(b1.themeCode, false);

    // Trigger cardRevealed; even if we attempt to emit allCardsRevealed right after, cancelled session blocks it
    session.handleCardRevealed({
        openingGeneration: h1.openingGeneration,
        instanceId: b1.cards[0].instanceId,
        idx: 0,
        slot: 4,
        cardDefinition: b1.data.entries[0].cardDefinition,
        foilVariant: 'none',
    });
    session.handleCardRevealSettled({
        openingGeneration: h1.openingGeneration,
        instanceId: b1.cards[0].instanceId,
        idx: 0,
        slot: 4,
        cardDefinition: b1.data.entries[0].cardDefinition,
        foilVariant: 'none',
    });

    const out = await h1.finished;
    assert.equal(out.status, 'cancelled');
    assert.equal(out.reason, 'reentrant-abort');
    assert.ok(subErrors.length >= 1);
    assert.equal(observed.includes('cancelled'), true);
    assert.equal(observed.includes('cardRevealSettled'), false);
    assert.equal(session.state, 'ready');

    // Unsubscribe idempotency & dispose idempotency
    unsubReenter();
    unsubReenter();
    session.dispose();
    session.dispose();
    assert.equal(session.state, 'disposed');
    assert.equal(session.canStartPlay().error.code, 'DISPOSED');
}

console.log('opening-session.test.mjs: ALL PASS');
