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

const { ASTRAL_CARD, EMBER_CARD, HELIOS_CARD, MOCHI_CARD, ORBIT_CARD, RARITY_META } = await import('../../assets/scripts/core/card/CardData.ts');
const { CardSpreadController } = await import('../../assets/scripts/core/card/CardSpreadController.ts');
const { getFixedTestDeck } = await import('../../assets/scripts/demo/DemoFixedDecks.ts');
const { DemoLuckStrategy } = await import('../../assets/scripts/demo/DemoLuckStrategy.ts');
const { OpeningParticleController } = await import('../../assets/scripts/core/effects/OpeningParticleController.ts');
const { PackFeedbackController, computeDeckRaritySummary } = await import('../../assets/scripts/core/effects/PackFeedbackController.ts');
const { PackMotionController } = await import('../../assets/scripts/core/pack/PackMotionController.ts');
const { generateTearLine } = await import('../../assets/scripts/core/pack/TearGeometry.ts');

function makeDeckWithTopRarity(cardDef, isGodPack = false) {
    return {
        id: 'mixed',
        label: 'test',
        isGodPack,
        themeId: 'prism-blue',
        entries: [
            { instanceId: 't0', cardDefinition: MOCHI_CARD, foilVariant: 'none' },
            { instanceId: 't1', cardDefinition: MOCHI_CARD, foilVariant: 'none' },
            { instanceId: 't2', cardDefinition: MOCHI_CARD, foilVariant: 'none' },
            { instanceId: 't3', cardDefinition: MOCHI_CARD, foilVariant: 'none' },
            { instanceId: 't4', cardDefinition: cardDef, foilVariant: 'none' },
        ],
    };
}

// 1. all-high-rarity fixed deck must contain ONLY Holo / Ultra / Secret cards (0 common / rare)
{
    const godDeck = getFixedTestDeck('all-high-rarity');
    assert.equal(godDeck.isGodPack, true);
    assert.equal(godDeck.entries.length, 5);
    const ids = godDeck.entries.map((e) => e.instanceId);
    assert.equal(new Set(ids).size, 5, 'Duplicate card instances must keep unique instanceIds');
    for (const entry of godDeck.entries) {
        assert.ok(
            RARITY_META[entry.cardDefinition.rarity].rank >= 3,
            `Expected rank >= 3 in all-high-rarity deck, got ${entry.cardDefinition.id} (${entry.cardDefinition.rarity})`,
        );
    }
}

// 2. 6 rarity Shake-Pack Peek labels, transparent Common aura, 0.32s cooldown, and tear <= 0.05 gate
{
    const fb = new PackFeedbackController(() => 0.3);
    const cases = [
        [makeDeckWithTopRarity(MOCHI_CARD, false), '常规卡包', false],
        [makeDeckWithTopRarity(EMBER_CARD, false), '稀有微光', true],
        [makeDeckWithTopRarity(ORBIT_CARD, false), '全息虹彩', true],
        [makeDeckWithTopRarity(HELIOS_CARD, false), '超稀有金光', true],
        [makeDeckWithTopRarity(ASTRAL_CARD, false), '秘藏幻彩神迹', true],
        [getFixedTestDeck('all-high-rarity'), '欧皇全闪气息', true],
    ];

    for (const [deck, expectedLabel, expectVisibleAura] of cases) {
        for (let i = 0; i < 8; i++) fb.step(0.05, 'idle', deck.isGodPack, false);
        const res = fb.triggerShakePeek('idle', 0, deck, 'button', false);
        assert.equal(res.triggered, true);
        assert.equal(res.label, expectedLabel);
        assert.ok(res.hintText.includes(expectedLabel));
        assert.equal(res.sparkPoints.length, 4);
        for (const sp of res.sparkPoints) {
            assert.ok(sp.lx >= 18 && sp.lx <= 82 && sp.ly === 8 && sp.lz === 8);
        }
        const aura = fb.step(0.05, 'idle', deck.isGodPack, false);
        assert.equal(aura.visible, expectVisibleAura, `Aura visibility mismatch for ${expectedLabel}`);
    }

    // Cooldown (< 0.32s blocked, >= 0.32s allowed) & tear > 0.05 blocked
    const mixed = getFixedTestDeck('mixed');
    const blockedCd = fb.triggerShakePeek('idle', 0.05, mixed, 'button', false);
    assert.equal(blockedCd.triggered, false);
    assert.equal(blockedCd.reason, 'cooldown');

    for (let i = 0; i < 8; i++) fb.step(0.05, 'idle', false, false);
    const blockedTear = fb.triggerShakePeek('idle', 0.06, mixed, 'button', false);
    assert.equal(blockedTear.triggered, false);
    assert.equal(blockedTear.reason, 'torn-past-threshold');
}

// 3. Fast pointer shake energy accumulation (> 34 delta, > 290 energy) & exp(-dt * 4.5) decay
{
    const fb = new PackFeedbackController(() => 0.4);
    const mixed = getFixedTestDeck('mixed');
    fb.step(0.05, 'idle', false, false);
    assert.equal(fb.samplePointerMove(100, 'idle', 0, false, mixed, false), null);
    assert.equal(fb.samplePointerMove(120, 'idle', 0, false, mixed, false), null); // vx=20 ignored

    let triggered = null;
    for (let i = 0; i < 4; i++) {
        triggered = fb.samplePointerMove(120 + (i + 1) * 90, 'idle', 0, false, mixed, false);
    }
    assert.ok(triggered && triggered.triggered && triggered.source === 'pointer');

    // Slow movement decays with exp(-dt * 4.5)
    fb.samplePointerMove(100, 'idle', 0, false, mixed, false);
    fb.samplePointerMove(180, 'idle', 0, false, mixed, false);
    const e0 = fb.getPointerShakeEnergy();
    assert.ok(e0 > 0);
    for (let i = 0; i < 20; i++) fb.step(0.05, 'idle', false, false);
    assert.ok(fb.getPointerShakeEnergy() < e0 * 0.05, 'Pointer shake energy must decay quickly');
}

// 4. God Pack breathing aura overrides `.active` priority + Reduced Motion
{
    const fb = new PackFeedbackController(() => 0.5);
    const god = getFixedTestDeck('all-high-rarity');
    fb.triggerShakePeek('idle', 0, god, 'button', false);
    const at0 = fb.step(0.01, 'idle', true, false);
    assert.equal(at0.godMode, true);
    assert.equal(at0.colorCss, 'rgba(255, 198, 64, 0.65)');

    // Halfway through 2.2s period (~1.1s): peaks near opacity 0.98, scale 1.09
    let peak = at0;
    for (let i = 0; i < 22; i++) peak = fb.step(0.05, 'idle', true, false);
    assert.ok(peak.opacity > 0.96 && peak.scale > 1.08, `expected peak ~0.98/1.09, got ${peak.opacity}/${peak.scale}`);

    // Reduced Motion fixes God Pack aura to 0.76 / 1.0
    const red = fb.step(0.05, 'idle', true, true);
    assert.equal(red.opacity, 0.76);
    assert.equal(red.scale, 1.0);
}

// 5. DemoLuckStrategy 4 scenarios + CardSpreadController.swapSealedDeck + PackMotionController 360° awaken
{
    const luck = new DemoLuckStrategy();
    luck.setSelectedBaseDeckId('foil-variant');
    const spread = new CardSpreadController(getFixedTestDeck('foil-variant'));
    spread.setStageIdle();
    const packMotion = new PackMotionController(() => 0.2);
    packMotion.triggerIntro(false);

    // (a) Arm while sealed -> swap to God Pack + trigger 360° spin & peek without stage shake
    const d1 = luck.toggleLuckArmed('enter', 0);
    assert.equal(d1.action, 'awaken-sealed');
    assert.equal(d1.luckArmed, true);
    assert.equal(spread.swapSealedDeck(getFixedTestDeck(d1.nextDeckId)), true);
    assert.equal(spread.getDeck().isGodPack, true);
    assert.equal(packMotion.interruptIntroForPeek(), true);
    assert.equal(packMotion.getStageState(), 'idle');
    assert.equal(packMotion.squeezeSpring.v, 0, 'interruptIntroForPeek must not apply grab squeeze');

    packMotion.triggerLuckAwakening(2 / 406, false);
    assert.ok(packMotion.packPose.ry.x < -300, 'triggerLuckAwakening must not normalize 360° ry spin');
    assert.ok(packMotion.packPose.y.v > 1, 'triggerLuckAwakening must impart upward Cocos velocity impulse');

    // (b) Unarm while still sealed -> restore selectedBaseDeckId ('foil-variant')
    const d2 = luck.toggleLuckArmed('idle', 0);
    assert.equal(d2.action, 'restore-sealed');
    assert.equal(d2.luckArmed, false);
    assert.equal(spread.swapSealedDeck(getFixedTestDeck(d2.nextDeckId)), true);
    assert.equal(spread.getDeck().id, 'foil-variant');
    assert.equal(spread.getDeck().isGodPack, false);

    // (c) Burst consumes luckArmed
    luck.toggleLuckArmed('idle', 0);
    assert.equal(luck.consumeLuckOnBurst(), true);
    assert.equal(luck.isLuckArmed(), false);
    assert.equal(luck.getDeckIdForFreshPack(), 'foil-variant');

    // (d) Arm during 'spread' -> deferred to next pack
    const d4 = luck.toggleLuckArmed('spread', 1);
    assert.equal(d4.action, 'deferred');
    assert.equal(d4.luckArmed, true);
    assert.equal(luck.getDeckIdForFreshPack(), 'all-high-rarity');
}

// 6. S2.4.2 Particle Tech Debt Regression (`FEEDBACK-16`)
{
    const p = new OpeningParticleController(() => 0.35);
    const contour = generateTearLine();
    p.prepareForNewPack(2, false, false, false, true);

    // (a) Stale generation rejected BEFORE mutating reducedMotion / sparkCarry / revealedKeys / lastBurst
    assert.equal(p.emitTearSparks('idle', 0.5, 0.2, 100, 100, true, 1), 0);
    assert.equal(p.getSparkCarry(), 0);
    assert.equal(p.emitCardReveal(1, 'id_1', 'ultra', 'none', 200, 200, 80, false, true), false);
    p.emitPackBurst(1, false, false, true, contour, 280, 1280, 640, 360);
    assert.equal(p.totalLaunchedConfetti, 0);

    // Verify stale generation did NOT lock controller into reducedMotion
    const sparks = p.emitTearSparks('idle', 0.5, 0.2, 100, 100, false, 2);
    assert.ok(sparks > 0, 'Stale reducedMotion call must not pollute generation 2');

    // (b) emitPackBurst idempotency even when preparedConfettiCount === 0 (no prepareForNewPack reset loop!)
    p.prepareForNewPack(3, false, false, false, true);
    p.preparedConfettiCount = 0; // force re-configure path inside emitPackBurst
    p.emitPackBurst(3, false, false, false, contour, 280, 1280, 640, 360);
    const firstLaunched = p.totalLaunchedConfetti;
    const firstRings = p.totalEmittedRings;
    p.emitPackBurst(3, false, false, false, contour, 280, 1280, 640, 360);
    assert.equal(p.totalLaunchedConfetti, firstLaunched, 'Second emitPackBurst in same generation must be idempotent');
    assert.equal(p.totalEmittedRings, firstRings, 'Second emitPackBurst must not emit duplicate shock rings');

    // (c) Formal Shake-Peek & Luck-Awaken particle emitters & telemetry counters
    const peekCount = p.emitShakePeekSparks(
        3,
        'ultra',
        false,
        [
            { x: 600, y: 120 },
            { x: 620, y: 120 },
            { x: 640, y: 120 },
            { x: 660, y: 120 },
        ],
        false,
    );
    assert.equal(peekCount, 4 * (4 + RARITY_META.ultra.rank));
    const luckCount = p.emitLuckAwakenBurst(3, 640, 360, 280, false, false);
    assert.equal(luckCount, 30);
    const tel = p.getTelemetry();
    assert.equal(tel.peekSparkCount, peekCount);
    assert.equal(tel.luckSparkCount, 30);
    assert.equal(tel.luckRingCount, 2);
}

console.log('pack-feedback.test.mjs: ALL PASS');
