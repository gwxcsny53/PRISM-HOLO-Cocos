import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
    resolve(specifier, context, nextResolve) {
        if ((specifier.startsWith('./') || specifier.startsWith('../')) && !specifier.endsWith('.ts') && context.parentURL?.includes('/assets/scripts/')) {
            return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
    },
});

const { DEFAULT_CARD_DIMENSIONS } = await import('../../assets/scripts/core/card/CardGeometry.ts');
const { ORBIT_DURATION_SEC, SPREAD_READY_DELAY_AFTER_ORBIT_SEC, SPREAD_READY_REDUCED_DELAY_SEC } = await import('../../assets/scripts/core/card/CardOrbitMotion.ts');
const { CardSpreadController } = await import('../../assets/scripts/core/card/CardSpreadController.ts');
const { FIXED_TEST_DECKS, getFixedTestDeck } = await import('../../assets/scripts/demo/DemoFixedDecks.ts');

const VP_DESKTOP = {
    viewportWidthCss: 1280,
    viewportHeightCss: 720,
    referenceCardWidthCss: 205.6,
    cardWorldWidth: DEFAULT_CARD_DIMENSIONS.width,
    cameraDistanceZ: 4.9,
    zoomSafeScaleMultiplier: 1,
};

const VP_MOBILE = {
    viewportWidthCss: 390,
    viewportHeightCss: 844,
    referenceCardWidthCss: 241,
    cardWorldWidth: DEFAULT_CARD_DIMENSIONS.width,
    cameraDistanceZ: 4.9,
    zoomSafeScaleMultiplier: 1,
};

function makeSnapshot(deckId = 'mixed', reducedMotion = false) {
    return {
        packPoseXCss: 0,
        packPoseYCss: 0,
        packPoseRxDeg: 4,
        packPoseRyDeg: -6,
        packPoseRzDeg: -2,
        packWidthCss: 244.8,
        packHeightCss: 354.7,
        maxTearY: 14,
        tearDirection: 1,
        reducedMotion,
        deck: getFixedTestDeck(deckId),
    };
}

// 1. Test decks (`mixed`, `foil-variant` 3x Mochi distinct instanceIds, `all-high-rarity`)
{
    assert.equal(FIXED_TEST_DECKS.mixed.entries.length, 5);
    const foil = getFixedTestDeck('foil-variant');
    const mochiIds = foil.entries.filter((e) => e.cardDefinition.id === 'mochi').map((e) => e.instanceId);
    assert.equal(mochiIds.length, 3);
    assert.equal(new Set(mochiIds).size, 3, 'Duplicate Mochi cards must have distinct instanceIds');

    const god = getFixedTestDeck('all-high-rarity');
    assert.equal(god.isGodPack, true);
    assert.ok(god.entries.every((e) => e.cardDefinition.rarity === 'holo' || e.cardDefinition.rarity === 'ultra' || e.cardDefinition.rarity === 'secret'));
}

// 2. Full lifecycle: snapshot one-shot -> staggered ejection -> bag-mouth trigger -> orbit -> fanned -> spread -> common autoFlip
{
    let seq = 0.25;
    const events = [];
    const ctrl = new CardSpreadController(getFixedTestDeck('mixed'), () => {
        seq = (seq + 0.17) % 1;
        return seq;
    });
    ctrl.setEvents({
        onPackOpened: (s) => events.push(`open:${s.openingGeneration}`),
        onCardEjected: (c) => events.push(`eject:${c.idx}`),
        onOrbitStarted: (g) => events.push(`orbit:${g}`),
        onCardLanded: (c) => events.push(`land:${c.idx}`),
        onSpreadReady: (g) => events.push(`spread:${g}`),
        onCardRevealed: (c) => events.push(`reveal:${c.idx}`),
        onAllCardsRevealed: (g) => events.push(`all:${g}`),
        onPackReset: (g) => events.push(`reset:${g}`),
    });
    ctrl.setStageIdle();
    ctrl.startPackOpening(makeSnapshot('mixed', false), VP_DESKTOP);
    assert.equal(ctrl.stageState, 'open');
    assert.equal(ctrl.openingGeneration, 1);

    // Calling startPackOpening twice while open must be ignored
    ctrl.startPackOpening(makeSnapshot('mixed', false), VP_DESKTOP);
    assert.equal(ctrl.openingGeneration, 1);

    // At t=0: all items hidden inside
    assert.ok(ctrl.items.every((it) => it.phase === 'inside' && it.visible === false));

    // Step 16ms: idx=0 (delay 0ms) ejects immediately (`sinceOpen > 0`), idx=1..4 remain inside until `idx * 0.022`
    ctrl.step(0.016, 0, 0, 0, VP_DESKTOP);
    assert.equal(ctrl.items[0].phase, 'ejected');
    assert.equal(ctrl.items[1].phase, 'inside');

    // Step another 16ms (clock=0.032s): idx=1 (0.022s) ejects! idx=4 (0.088s) stays inside
    ctrl.step(0.016, 10, 0, 0, VP_DESKTOP);
    assert.equal(ctrl.items[0].phase, 'ejected');
    assert.equal(ctrl.items[0].visible, true);
    assert.equal(ctrl.items[1].phase, 'ejected');
    assert.equal(ctrl.items[4].phase, 'inside');

    // Finish staggered ejection (`clockSec > 0.088s`), simulate pack falling downward (+Y in CSS)
    let packFallCss = 0;
    let enteredOrbit = false;
    for (let i = 0; i < 40; i++) {
        packFallCss += 18; // accelerating empty bag fall
        ctrl.step(1 / 60, packFallCss, 0, 0, VP_DESKTOP);
        if (ctrl.orbitStartedAtSec !== null) {
            enteredOrbit = true;
            break;
        }
    }
    assert.equal(enteredOrbit, true, 'All 5 ejected cards must clear bag mouth and enter orbit simultaneously');
    assert.ok(ctrl.items.every((it) => it.phase === 'orbit'));

    // Orbit must last ORBIT_DURATION_SEC (`1.22s`) and spread must gate after `orbitStartedAt + 1.22 + 0.22`
    const orbitStart = ctrl.orbitStartedAtSec;
    while (ctrl.clockSec < orbitStart + ORBIT_DURATION_SEC - 0.03) {
        ctrl.step(1 / 60, packFallCss, 0, 0, VP_DESKTOP);
    }
    assert.equal(ctrl.stageState, 'open');

    // Reach spread gate (`1.22 + 0.22`) and Common auto-flip (`idx=4` is Common at `slot=0`, `110ms`, `idx=3` Rare stays unrevealed)
    for (let i = 0; i < 60; i++) {
        ctrl.step(1 / 60, packFallCss, 0, 0, VP_DESKTOP);
    }
    assert.equal(ctrl.stageState, 'spread');
    assert.equal(ctrl.spreadReady, true);
    assert.ok(ctrl.items.every((it) => it.phase === 'fanned'));
    // In mixed deck, idx 4 = Mochi (common) -> auto-flipped; idx 0..3 are rare+ -> remain unrevealed
    assert.equal(ctrl.items[4].motion.revealed, true);
    assert.equal(ctrl.items[3].motion.revealed, false);
    assert.equal(ctrl.getUnrevealedCount(), 4);

    // 3. Resize during spread recomputes fan targets while keeping revealed state
    ctrl.updateViewportLayout(VP_MOBILE.viewportWidthCss, VP_MOBILE.viewportHeightCss, VP_MOBILE.referenceCardWidthCss);
    assert.equal(ctrl.items[0].fan.isPortrait, true);
    assert.equal(ctrl.items[4].motion.revealed, true, 'Resize must preserve revealed state');

    // Restore desktop layout & Flip All (`145ms` rank-sorted)
    ctrl.updateViewportLayout(VP_DESKTOP.viewportWidthCss, VP_DESKTOP.viewportHeightCss, VP_DESKTOP.referenceCardWidthCss);
    const queued = ctrl.triggerFlipAll();
    assert.equal(queued, 4);

    const revealOrder = [];
    for (let i = 0; i < 60; i++) {
        ctrl.step(0.016, packFallCss, 0, 0, VP_DESKTOP);
        for (const it of ctrl.items) {
            if (it.idx !== 4 && it.motion.revealed && !revealOrder.includes(it.idx)) {
                revealOrder.push(it.idx);
            }
        }
    }
    // Ranks in mixed deck: ember(rare,idx=3), saturn(holo,idx=2), helios(ultra,idx=1), astral(secret,idx=0)
    assert.deepEqual(revealOrder, [3, 2, 1, 0], 'Flip-All must reveal ascending by rarity rank');
    assert.equal(ctrl.getUnrevealedCount(), 0);
    assert.ok(events.includes('all:1'));

    // 4. Unique zoom & neighbor retreat (`retreat-for-zoom`)
    for (let i = 0; i < 20; i++) ctrl.step(0.02, packFallCss, 0, 0, VP_DESKTOP);
    const zoomRes = ctrl.activateCardById(ctrl.items[0].instanceId);
    assert.equal(zoomRes, 'zoomed');
    assert.equal(ctrl.zoomedInstanceId, ctrl.items[0].instanceId);
    ctrl.step(0.016, packFallCss, 0, 0, VP_DESKTOP);
    assert.equal(ctrl.items[0].motion.externalDisplayMode, 'normal');
    assert.equal(ctrl.items[1].motion.externalDisplayMode, 'retreat-for-zoom');

    // Clicking another card while zoomed exits zoom cleanly (`unzoomed`)
    const otherRes = ctrl.activateCardById(ctrl.items[1].instanceId);
    assert.equal(otherRes, 'unzoomed');
    assert.equal(ctrl.zoomedInstanceId, null);

    // 5. Play Again reset cleans state & switches deck cleanly
    ctrl.resetForNewPack(getFixedTestDeck('foil-variant'), VP_DESKTOP);
    assert.equal(ctrl.openingGeneration, 2);
    assert.equal(ctrl.stageState, 'enter');
    assert.equal(ctrl.zoomedInstanceId, null);
    assert.ok(ctrl.items.every((it) => it.phase === 'inside' && it.visible === false && !it.motion.revealed));
    assert.ok(events.includes('reset:2'));
}

// 6. Reduced Motion direct fan & `0.1s` spread gate + batch reveal generation isolation
{
    const ctrl = new CardSpreadController(getFixedTestDeck('foil-variant'), () => 0.5);
    ctrl.setStageIdle();
    ctrl.startPackOpening(makeSnapshot('foil-variant', true), VP_DESKTOP);
    assert.ok(ctrl.items.every((it) => it.phase === 'fanned' && it.visible === true));
    assert.equal(ctrl.stageState, 'open');

    // Only Common with variant === 'none' (`idx=0` in foil-variant) auto-flips; variant foils (`idx=1,2`) stay unrevealed for suspense!
    for (let i = 0; i < 30; i++) ctrl.step(0.02, 0, 0, 0, VP_DESKTOP);
    assert.equal(ctrl.items[0].motion.revealed, true);
    assert.equal(ctrl.items[1].motion.revealed, false);
    assert.equal(ctrl.items[2].motion.revealed, false);

    // Queue Flip-All and immediately reset mid-queue -> old batch tasks must be dropped
    ctrl.triggerFlipAll();
    ctrl.resetForNewPack(getFixedTestDeck('all-high-rarity'), VP_DESKTOP);
    for (let i = 0; i < 30; i++) ctrl.step(0.02, 0, 0, 0, VP_DESKTOP);
    assert.equal(ctrl.stageState, 'enter');
    assert.ok(ctrl.items.every((it) => !it.motion.revealed), 'Stale batchQueue tasks must never reveal after reset');
}

console.log('card-spread.test.mjs: all assertions passed');
