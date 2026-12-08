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
const { TOUCH_HOLD_DURATION_SEC } = await import('../../assets/scripts/core/card/CardMotionController.ts');
const { CardSpreadController } = await import('../../assets/scripts/core/card/CardSpreadController.ts');
const { getFixedTestDeck } = await import('../../assets/scripts/demo/DemoFixedDecks.ts');
const { CardSpreadInteractionController, pickHoveredSpreadCard } = await import('../../assets/scripts/core/card/CardSpreadInteractionController.ts');

const VP = {
    viewportWidthCss: 1280,
    viewportHeightCss: 720,
    referenceCardWidthCss: 205.6,
    cardWorldWidth: DEFAULT_CARD_DIMENSIONS.width,
    cameraDistanceZ: 4.9,
    zoomSafeScaleMultiplier: 1,
};

const PROJ = {
    viewportLeftCss: 0,
    viewportTopCss: 0,
    viewportWidthCss: 1280,
    viewportHeightCss: 720,
    referenceCardWidthCss: 205.6,
    stageOriginClientX: 640,
    stageOriginClientY: 360,
    zoomCenterClientX: 640,
    zoomCenterClientY: 330,
    zoomWidthCss: 280,
    zoomHeightCss: 392,
};

function setupSpread(reducedMotion = true) {
    const spread = new CardSpreadController(getFixedTestDeck('mixed'), () => 0.5);
    spread.setStageIdle();
    spread.startPackOpening(
        {
            packPoseXCss: 0,
            packPoseYCss: 0,
            packPoseRxDeg: 0,
            packPoseRyDeg: 0,
            packPoseRzDeg: 0,
            packWidthCss: 244.8,
            packHeightCss: 354.7,
            maxTearY: 14,
            tearDirection: 1,
            reducedMotion,
            deck: getFixedTestDeck('mixed'),
        },
        VP,
    );
    // Advance past 0.1s spread gate
    for (let i = 0; i < 10; i++) spread.step(0.03, 0, 0, 0, VP);
    assert.equal(spread.stageState, 'spread');
    return spread;
}

// 1. Hover projection accuracy + exclusive hover
{
    const spread = setupSpread();
    const slot0 = spread.getItemBySlot(0);
    const slot2 = spread.getItemBySlot(2);
    const x0 = PROJ.stageOriginClientX + slot0.fan.x;
    const y0 = PROJ.stageOriginClientY + slot0.fan.y;
    const pick = pickHoveredSpreadCard(x0, y0, spread, PROJ);
    assert.equal(pick.item?.instanceId, slot0.instanceId);

    const interaction = new CardSpreadInteractionController();
    interaction.onPointerMove(
        {
            pointerId: 1,
            pointerType: 'mouse',
            button: 0,
            clientX: x0,
            clientY: y0,
            strictHitInstanceId: slot0.instanceId,
            overUi: false,
        },
        spread,
        PROJ,
    );
    spread.step(0.016, 0, 0, 0, VP);
    assert.equal(slot0.motion.hovered, true);
    assert.equal(slot2.motion.hovered, false);
}

// 2. Swipe-to-flip strictly in spread + pointerup never triggers zoom, plus 6px drag threshold & multi-pointer isolation
{
    const spread = setupSpread();
    const interaction = new CardSpreadInteractionController();
    const target0 = spread.getItemBySlot(0); // Secret astral (unrevealed)
    const target1 = spread.getItemBySlot(1); // Ultra helios (unrevealed)
    const x0 = PROJ.stageOriginClientX + target0.fan.x;
    const y0 = PROJ.stageOriginClientY + target0.fan.y;
    const x1 = PROJ.stageOriginClientX + target1.fan.x;
    const y1 = PROJ.stageOriginClientY + target1.fan.y;

    // UI click rejected cleanly
    const uiDown = interaction.onPointerDown(
        { pointerId: 10, pointerType: 'mouse', button: 0, clientX: x0, clientY: y0, strictHitInstanceId: target0.instanceId, overUi: true },
        spread,
        PROJ,
    );
    assert.equal(uiDown.captured, false);

    // Primary pointer down on slot 0
    const down1 = interaction.onPointerDown(
        { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x0, clientY: y0, strictHitInstanceId: target0.instanceId, overUi: false },
        spread,
        PROJ,
    );
    assert.equal(down1.captured, true);

    // Concurrent second pointer must be ignored cleanly
    const down2 = interaction.onPointerDown(
        { pointerId: 2, pointerType: 'touch', button: 0, clientX: x1, clientY: y1, strictHitInstanceId: target1.instanceId, overUi: false },
        spread,
        PROJ,
    );
    assert.equal(down2.captured, false);

    // Drag across slot 0 -> slot 1 reveals both without zooming
    interaction.onPointerMove(
        { pointerId: 1, pointerType: 'mouse', button: 1, clientX: x0 + 12, clientY: y0, strictHitInstanceId: null, overUi: false },
        spread,
        PROJ,
    );
    interaction.onPointerMove(
        { pointerId: 1, pointerType: 'mouse', button: 1, clientX: x1, clientY: y1, strictHitInstanceId: null, overUi: false },
        spread,
        PROJ,
    );
    // Pointer 2 move/up must remain ignored
    const mv2 = interaction.onPointerMove(
        { pointerId: 2, pointerType: 'touch', button: 0, clientX: x1, clientY: y1, strictHitInstanceId: null, overUi: false },
        spread,
        PROJ,
    );
    assert.equal(mv2.hoveredInstanceId, null);
    const up2 = interaction.onPointerUp(
        { pointerId: 2, pointerType: 'touch', button: 0, clientX: x1, clientY: y1, strictHitInstanceId: target1.instanceId, overUi: false },
        spread,
        PROJ,
    );
    assert.equal(up2.outcome, 'rejected');

    const up1 = interaction.onPointerUp(
        { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x1, clientY: y1, strictHitInstanceId: target1.instanceId, overUi: false },
        spread,
        PROJ,
    );
    assert.equal(up1.outcome, 'swipe-ended');
    assert.equal(target0.motion.revealed, true);
    assert.equal(target1.motion.revealed, true);
    assert.equal(spread.zoomedInstanceId, null);
}

// 3. Touch hold refresh (`1.1s`) + click zoom + outside click zoom-exit + keyboard clamped navigation
{
    const spread = setupSpread();
    const interaction = new CardSpreadInteractionController();
    const slot2 = spread.getItemBySlot(2);
    const x2 = PROJ.stageOriginClientX + slot2.fan.x;
    const y2 = PROJ.stageOriginClientY + slot2.fan.y;

    // Touch tap without >6px drag flips card and refreshes 1.1s hold
    interaction.onPointerDown(
        { pointerId: 5, pointerType: 'touch', button: 0, clientX: x2, clientY: y2, strictHitInstanceId: slot2.instanceId, overUi: false },
        spread,
        PROJ,
    );
    const tap = interaction.onPointerUp(
        { pointerId: 5, pointerType: 'touch', button: 0, clientX: x2 + 2, clientY: y2 - 2, strictHitInstanceId: slot2.instanceId, overUi: false },
        spread,
        PROJ,
    );
    assert.equal(tap.outcome, 'revealed');
    assert.ok(slot2.motion.touchHoldUntil >= spread.clockSec + TOUCH_HOLD_DURATION_SEC - 0.05);

    // Wait past zoom guard (`0.24s`), click again to zoom, then click outside to exit
    for (let i = 0; i < 15; i++) spread.step(0.02, 0, 0, 0, VP);
    interaction.onPointerDown(
        { pointerId: 6, pointerType: 'mouse', button: 0, clientX: x2, clientY: y2, strictHitInstanceId: slot2.instanceId, overUi: false },
        spread,
        PROJ,
    );
    const zoomUp = interaction.onPointerUp(
        { pointerId: 6, pointerType: 'mouse', button: 0, clientX: x2, clientY: y2, strictHitInstanceId: slot2.instanceId, overUi: false },
        spread,
        PROJ,
    );
    assert.equal(zoomUp.outcome, 'zoomed');
    assert.equal(spread.zoomedInstanceId, slot2.instanceId);

    // Click empty background exits zoom cleanly
    interaction.onPointerDown(
        { pointerId: 7, pointerType: 'mouse', button: 0, clientX: 20, clientY: 20, strictHitInstanceId: null, overUi: false },
        spread,
        PROJ,
    );
    const outUp = interaction.onPointerUp(
        { pointerId: 7, pointerType: 'mouse', button: 0, clientX: 20, clientY: 20, strictHitInstanceId: null, overUi: false },
        spread,
        PROJ,
    );
    assert.equal(outUp.outcome, 'zoom-outside-exit');
    assert.equal(spread.zoomedInstanceId, null);

    // Keyboard clamped [0..4] + Enter reveal/zoom + Escape exit
    // Note: `slot = 4 - idx`: `idx=4 (Mochi common)` is auto-flipped at `slot=0`, `idx=0 (Astral secret)` is at `slot=4`
    assert.equal(interaction.onKeyDown('ArrowLeft', false, true, spread).action, 'none'); // uiFocused blocks nav
    assert.equal(interaction.onKeyDown('ArrowRight', false, false, spread).slot, 0);
    assert.equal(interaction.onKeyDown('ArrowLeft', false, false, spread).slot, 0); // clamped at 0
    assert.equal(interaction.onKeyDown('ArrowRight', false, false, spread).slot, 1);
    assert.equal(interaction.onKeyDown('ArrowLeft', false, false, spread).slot, 0);
    assert.equal(interaction.onKeyDown('Enter', false, false, spread).action, 'zoomed');
    assert.equal(interaction.onKeyDown('Escape', false, false, spread).action, 'escape-zoom');
    assert.equal(spread.zoomedInstanceId, null);
}

console.log('card-spread-interaction.test.mjs: all assertions passed');
