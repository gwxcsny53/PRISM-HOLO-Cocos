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
    resolveCustomizedCardHolo,
    sampleHoloRainbowWithPalette,
    packHoloUniformsInto,
} = await import('../../assets/scripts/core/card/CardHoloData.ts');
const { DEFAULT_CARD_DIMENSIONS } = await import('../../assets/scripts/core/card/CardGeometry.ts');
const { CardSpreadController } = await import('../../assets/scripts/core/card/CardSpreadController.ts');
const { CardSpreadInteractionController } = await import(
    '../../assets/scripts/core/card/CardSpreadInteractionController.ts'
);
const { OpeningParticleController } = await import('../../assets/scripts/core/effects/OpeningParticleController.ts');
const { PackFeedbackController } = await import('../../assets/scripts/core/effects/PackFeedbackController.ts');
const { PullBannerController } = await import('../../assets/scripts/core/effects/PullBannerController.ts');
const { RibbonJetController } = await import('../../assets/scripts/core/effects/RibbonJetController.ts');
const { StageImpactController } = await import('../../assets/scripts/core/effects/StageImpactController.ts');
const { validateAndBuildPackOpeningData } = await import('../../assets/scripts/core/opening/PackOpeningRequest.ts');
const { DEFAULT_PACK_DIMENSIONS } = await import('../../assets/scripts/core/pack/PackGeometry.ts');
const { PackMotionController } = await import('../../assets/scripts/core/pack/PackMotionController.ts');
const { generateTearLine } = await import('../../assets/scripts/core/pack/TearGeometry.ts');
const { TearInteractionController } = await import('../../assets/scripts/core/pack/TearInteractionController.ts');
const { TearSequenceController } = await import('../../assets/scripts/core/pack/TearSequenceController.ts');

const VP = {
    viewportWidthCss: 1280,
    viewportHeightCss: 720,
    referenceCardWidthCss: 205.6,
    cardWorldWidth: DEFAULT_CARD_DIMENSIONS.width,
    cameraDistanceZ: 4.9,
    zoomSafeScaleMultiplier: 1,
};

test('CardHoloData: cascade override priority and custom 5-stop rainbow sampling', () => {
    const resolved = resolveCustomizedCardHolo('ultra', 'prism', {
        intensity: 1.1,
        glareIntensity: 0.7,
        clearcoatIntensity: 0.8,
        byRarity: {
            ultra: { intensity: 1.4, beamMode: 'sweep' },
        },
        byRarityVariant: {
            'ultra:prism': { enabled: true, intensity: 1.8, beamMode: 'rainbow' },
        },
    });
    assert.equal(resolved.enabled, true);
    assert.equal(resolved.intensity, 1.8);
    assert.equal(resolved.glareIntensity, 0.7);
    assert.equal(resolved.clearcoatIntensity, 0.8);
    assert.equal(resolved.config.beamMode, 'rainbow');

    const [r, g, b] = sampleHoloRainbowWithPalette(0.1, [
        [1, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        [0, 0, 1],
    ]);
    assert.ok(g > 0.9 && r < 0.1 && b < 0.1);

    const ubo = {
        opticsParams: [0, 0, 0, 0],
        holoStyleA: [0, 0, 0, 0],
        holoStyleB: [0, 0, 0, 0],
        holoStyleC: [0, 0, 0, 0],
        debugParams: [0, 0, 0, 0],
    };
    packHoloUniformsInto(
        resolved.config,
        { pxNorm: 0.2, pyNorm: -0.1, hyp: 0.22 },
        resolved.enabled,
        'none',
        ubo,
        resolved.intensity,
        resolved.glareIntensity,
    );
    assert.ok(ubo.opticsParams[3] > 0);
    assert.ok(ubo.holoStyleA[1] >= 0 && ubo.holoStyleA[1] <= 1);
});

test('Particle, StageImpact, PackFeedback, PullBanner, and RibbonJet customizations behave cleanly', () => {
    const ribbon = new RibbonJetController();
    const ribbon2 = new RibbonJetController();
    ribbon.setPalette(['#112233', '#445566']);
    assert.deepEqual(ribbon.getPalette(), ['#112233', '#445566']);
    assert.notDeepEqual(ribbon2.getPalette(), ['#112233', '#445566']);

    const particles = new OpeningParticleController();
    particles.setCustomization({
        confettiEnabled: false,
        sparksEnabled: false,
        shockwaveEnabled: false,
        confettiCountScale: 0,
        sparksCountScale: 0,
    });
    const contour = generateTearLine();
    particles.prepareForNewPack(1, false, false, false, false);
    particles.emitPackBurst(1, false, false, false, contour, 260, 1280, 640, 360);
    // Re-enabling categories must respect generation idempotency (burst for gen 1 already marked)
    particles.setCustomization({ confettiEnabled: true, confettiCountScale: 1 });
    particles.emitPackBurst(1, false, false, false, contour, 260, 1280, 640, 360);
    assert.equal(particles.getTelemetry().totalLaunchedConfetti, 0);

    const stage = new StageImpactController();
    stage.setConfig({
        shakeEnabled: false,
        shakeAmplitudeScale: 0,
        flashEnabled: true,
        flashIntensity: 0.5,
    });
    stage.trigger('secret', false);
    const sf = stage.step(0.016);
    assert.equal(sf.shakeXCss, 0);
    assert.equal(sf.shakeYCss, 0);
    assert.ok(sf.flareOpacity > 0);

    const feedback = new PackFeedbackController();
    feedback.setConfig({ enabled: false });
    const deckRes = validateAndBuildPackOpeningData(
        {
            packId: 'fb',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'voxel' },
                { cardId: 'blaze' },
                { cardId: 'helios' },
                { cardId: 'astral' },
            ],
        },
        { sessionId: 'sess-fb' },
    );
    assert.equal(deckRes.ok, true);
    if (!deckRes.ok) return;
    const peek = feedback.triggerShakePeek('idle', 0, deckRes.data, 'button', false);
    assert.equal(peek.triggered, true);
    const aura = feedback.step(0.016, 'idle', false, false);
    assert.equal(aura.visible, false);

    const banner = new PullBannerController();
    banner.setConfig({
        enabled: true,
        secretTitleTemplate: 'PULL: {name}{variant}',
        variantLabels: { none: '', reverse: 'REV', prism: 'PRISM' },
    });
    banner.showCardPullBanner(
        {
            ...deckRes.cards[4],
            name: 'Hero $& $1',
        },
        'prism',
    );
    const bf = banner.step(0.05);
    assert.equal(bf.visible, true);
    assert.equal(bf.title, 'PULL: Hero $& $1 (PRISM)');
});

test('Interaction customization: tap-to-open, autoReveal all/none, allowSwipeReveal, and allowZoom', () => {
    const seq = new TearSequenceController();
    const packMotion = new PackMotionController();
    const tear = new TearInteractionController(seq);
    tear.setTearMode('tap-to-open');
    const contour = generateTearLine();
    // Drag move does NOT tear in tap-to-open mode
    tear.onPointerDown(
        { pointerId: 1, clientX: 600, clientY: 300, button: 0, pointerType: 'mouse' },
        packMotion,
        true,
    );
    const moved = tear.onPointerMove(
        { pointerId: 1, clientX: 760, clientY: 300, buttons: 1, pointerType: 'mouse' },
        packMotion,
        contour,
        260,
        390,
    );
    assert.equal(moved, false);
    tear.endDrag(1, 'up', packMotion, true);
    assert.equal(tear.getFeedback().autoCompleting, false);

    // Clean tap (< 18px move) triggers auto-open
    tear.onPointerDown(
        { pointerId: 2, clientX: 600, clientY: 300, button: 0, pointerType: 'mouse' },
        packMotion,
        true,
    );
    tear.onPointerMove(
        { pointerId: 2, clientX: 602, clientY: 301, buttons: 1, pointerType: 'mouse' },
        packMotion,
        contour,
        260,
        390,
    );
    tear.endDrag(2, 'up', packMotion, true);
    assert.equal(tear.getFeedback().autoCompleting, true);

    const deck = validateAndBuildPackOpeningData(
        {
            packId: 'int-test',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'voxel' },
                { cardId: 'blaze' },
                { cardId: 'helios' },
                { cardId: 'astral' },
            ],
        },
        { sessionId: 'sess-int' },
    );
    assert.equal(deck.ok, true);
    if (!deck.ok) return;

    const spread = new CardSpreadController(deck.data);
    spread.setAutoRevealMode('all');
    spread.setAllowZoom(false);
    spread.startPackOpening(
        {
            deck: deck.data,
            reducedMotion: false,
            packPoseYCss: 0,
            packHeightCss: 420,
            packWidthCss: 260,
            maxTearY: 16,
        },
        VP,
        { generation: 1 },
    );
    spread.skipToSpread(VP);
    for (let i = 0; i < 60; i++) {
        spread.step(0.05, 0, 0, 0, VP);
    }
    assert.equal(spread.getUnrevealedCount(), 0);

    const proj = {
        viewportWidthCss: 1280,
        viewportHeightCss: 720,
        referenceCardWidthCss: 205.6,
        cardRects: spread.items.map((item, idx) => ({
            instanceId: item.instanceId,
            slot: item.slot,
            left: 100 + idx * 180,
            right: 260 + idx * 180,
            top: 200,
            bottom: 450,
            cx: 180 + idx * 180,
            cy: 325,
        })),
    };
    const interaction = new CardSpreadInteractionController();
    interaction.setAllowZoom(false);
    interaction.setAllowSwipeReveal(false);

    interaction.onPointerDown(
        {
            pointerId: 2,
            pointerType: 'mouse',
            button: 0,
            clientX: 180,
            clientY: 325,
            strictHitInstanceId: spread.items[0].instanceId,
            overUi: false,
        },
        spread,
        proj,
    );
    const upRes = interaction.onPointerUp(
        {
            pointerId: 2,
            pointerType: 'mouse',
            button: 0,
            clientX: 180,
            clientY: 325,
            strictHitInstanceId: spread.items[0].instanceId,
            overUi: false,
        },
        spread,
        proj,
    );
    assert.notEqual(upRes.outcome, 'zoomed');
    assert.equal(spread.zoomedInstanceId, null);

    // Check autoReveal: 'none' keeps all cards (even common) unrevealed
    spread.setAutoRevealMode('none');
    spread.resetForNewPack(deck.data, VP, { generation: 2 });
    spread.startPackOpening(
        {
            deck: deck.data,
            reducedMotion: false,
            packPoseYCss: 0,
            packHeightCss: 420,
            packWidthCss: 260,
            maxTearY: 16,
        },
        VP,
        { generation: 2 },
    );
    spread.skipToSpread(VP);
    for (let i = 0; i < 40; i++) {
        spread.step(0.05, 0, 0, 0, VP);
    }
    assert.equal(spread.getUnrevealedCount(), 5);
});
