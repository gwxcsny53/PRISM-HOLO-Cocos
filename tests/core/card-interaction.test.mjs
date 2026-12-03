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

const { ASTRAL_CARD, ORBIT_CARD } = await import('../../assets/scripts/core/card/CardData.ts');
const { DEFAULT_CARD_DIMENSIONS } = await import('../../assets/scripts/core/card/CardGeometry.ts');
const {
    CARD_DRAG_THRESHOLD_CSS_PX,
    CardInteractionController,
    computeStableHover,
    isLocalCardPointHit,
} = await import('../../assets/scripts/core/card/CardInteractionController.ts');
const { CardMotionController, TOUCH_HOLD_DURATION_SEC } = await import('../../assets/scripts/core/card/CardMotionController.ts');

const VP = {
    viewportWidthCss: 1280,
    viewportHeightCss: 720,
    referenceCardWidthCss: 245,
    cardWorldWidth: DEFAULT_CARD_DIMENSIONS.width,
    cameraDistanceZ: 4.1,
    zoomSafeScaleMultiplier: 1,
};

const LAYOUT = {
    viewportLeftCss: 0,
    viewportTopCss: 0,
    viewportWidthCss: 1280,
    viewportHeightCss: 720,
    referenceCardWidthCss: 245,
    fanCenterClientX: 640,
    fanCenterClientY: 360,
    fanWidthCss: 245,
    fanHeightCss: 343,
    fanRzDeg: 0,
    zoomCenterClientX: 640,
    zoomCenterClientY: 331,
    zoomWidthCss: 338,
    zoomHeightCss: 473,
};

// 1. Strict rounded-rect 3D local hit test excludes corners and external aura
{
    const d = DEFAULT_CARD_DIMENSIONS;
    assert.equal(isLocalCardPointHit(0, 0, d), true, 'center hits');
    assert.equal(isLocalCardPointHit(d.width * 0.49, 0, d), true, 'inside side edge');
    assert.equal(isLocalCardPointHit(d.width * 0.51, 0, d), false, 'outside edge rejected (pad=0)');
    // Exact outer corner `(hw, hh)` lies outside rounded corner fillet
    assert.equal(isLocalCardPointHit(d.width * 0.5, d.height * 0.5, d), false, 'cut rounded corner excluded');
}

// 2. Stable hover separation vs live zoom clamp
{
    const hCenter = computeStableHover(640, 360, false, LAYOUT);
    assert.equal(hCenter.inside, true);
    assert.equal(hCenter.hx, 0.5);
    assert.equal(hCenter.hy, 0.5);

    const hOutside = computeStableHover(100, 100, false, LAYOUT);
    assert.equal(hOutside.inside, false);
    assert.equal(hOutside.hx, 0);

    // Zoomed clamps pointer even outside card footprint (`main.js:1421-1429`)
    const zOutside = computeStableHover(1200, 20, true, LAYOUT);
    assert.equal(zOutside.inside, true);
    assert.equal(zOutside.hx, 1);
    assert.equal(zOutside.hy, 0);
}

function advance(ctrl, totalSec, vp = VP) {
    let rem = totalSec;
    let last = null;
    while (rem > 1e-6) {
        const dt = Math.min(0.05, rem);
        last = ctrl.step(dt, vp);
        rem -= dt;
    }
    return last;
}

// 3. Outside-down slide-in rejected; valid click reveals; >=0.24s enters zoom; Escape & outside click exit
{
    const motion = new CardMotionController(ORBIT_CARD);
    const inter = new CardInteractionController();
    motion.resetForCard(ORBIT_CARD);

    // Press outside card, move onto card, release -> must NOT reveal
    inter.onPointerDown({ pointerId: 1, pointerType: 'mouse', button: 0, clientX: 200, clientY: 360, strictHitCard3D: false, overUi: false }, motion, LAYOUT, true);
    inter.onPointerMove({ pointerId: 1, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    const slideInUp = inter.onPointerUp({ pointerId: 1, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    assert.equal(slideInUp.outcome, 'rejected', 'slide-in from outside must not trigger reveal');
    assert.equal(motion.revealed, false);

    // Inside click with <= 6px jitter reveals once
    inter.onPointerDown({ pointerId: 2, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    const clickUp = inter.onPointerUp({ pointerId: 2, pointerType: 'mouse', button: 0, clientX: 642, clientY: 361, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    assert.equal(clickUp.outcome, 'revealed');
    assert.equal(motion.revealed, true);

    // Inside drag > 6 CSS px must not zoom after 0.24s
    advance(motion, 0.3);
    inter.onPointerDown({ pointerId: 3, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    inter.onPointerMove({ pointerId: 3, pointerType: 'mouse', button: 0, clientX: 640 + CARD_DRAG_THRESHOLD_CSS_PX + 4, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    const dragUp = inter.onPointerUp({ pointerId: 3, pointerType: 'mouse', button: 0, clientX: 650, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    assert.equal(dragUp.outcome, 'rejected', 'drag > 6px does not zoom');
    assert.equal(motion.zoomed, false);

    // Clean click zooms
    inter.onPointerDown({ pointerId: 4, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    const zoomUp = inter.onPointerUp({ pointerId: 4, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    assert.equal(zoomUp.outcome, 'zoomed');
    assert.equal(motion.zoomed, true);

    // Outside click exits zoom
    inter.onPointerDown({ pointerId: 5, pointerType: 'mouse', button: 0, clientX: 50, clientY: 50, strictHitCard3D: false, overUi: false }, motion, LAYOUT, true);
    const exitOut = inter.onPointerUp({ pointerId: 5, pointerType: 'mouse', button: 0, clientX: 50, clientY: 50, strictHitCard3D: false, overUi: false }, motion, LAYOUT, true);
    assert.equal(exitOut.outcome, 'zoom-outside-exit');
    assert.equal(motion.zoomed, false);

    // Enter re-zooms & Escape exits
    assert.equal(inter.onKeyDown('Enter', false, true, false, motion, true), 'zoomed');
    assert.equal(inter.onKeyDown('Escape', false, true, false, motion, true), 'escape-zoom');
    assert.equal(motion.zoomed, false);
    // UI-focused Enter must NOT affect card
    assert.equal(inter.onKeyDown('Enter', false, true, true, motion, true), 'none');
}

// 4. Multi-pointer isolation, cancel/lostcapture/blur, UI hit priority & touch 1.1s hold
{
    const motion = new CardMotionController(ASTRAL_CARD);
    const inter = new CardInteractionController();
    motion.resetForCard(ASTRAL_CARD);

    // Touch drag tilts and refreshes 1.1s touchHoldUntil without falsely clicking
    inter.onPointerDown({ pointerId: 10, pointerType: 'touch', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    // Second concurrent touch pointer is isolated and ignored
    const secDown = inter.onPointerDown({ pointerId: 11, pointerType: 'touch', button: 0, clientX: 660, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    assert.equal(secDown.captured, false);
    assert.equal(inter.isOwnedPointer(10), true);
    assert.equal(inter.isOwnedPointer(11), false);

    inter.onPointerMove({ pointerId: 10, pointerType: 'touch', button: 0, clientX: 700, clientY: 320, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    const frameTouch = motion.step(0.05, VP);
    assert.equal(frameTouch.hovered, true, 'touchHold keeps hovered active');
    assert.ok(motion.touchHoldUntil >= motion.clockSec + TOUCH_HOLD_DURATION_SEC - 0.1);

    const tUp = inter.onPointerUp({ pointerId: 10, pointerType: 'touch', button: 0, clientX: 700, clientY: 320, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    assert.equal(tUp.outcome, 'rejected', 'touch drag tilt does not trigger flip click');
    assert.equal(motion.revealed, false);

    // Second pointer release cannot trigger action
    const secUp = inter.onPointerUp({ pointerId: 11, pointerType: 'touch', button: 0, clientX: 660, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    assert.equal(secUp.outcome, 'rejected');

    // After 1.15s touchHold expires cleanly and returns to idle
    const frameExpired = advance(motion, 1.2);
    assert.equal(frameExpired.hovered, false, 'touchHold expires cleanly');

    // Cancel / blur invalidates active click eligibility
    inter.onPointerDown({ pointerId: 20, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    inter.onPointerCancelOrLostCapture(20, motion);
    const afterCancel = inter.onPointerUp({ pointerId: 20, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    assert.equal(afterCancel.outcome, 'rejected');

    inter.onPointerDown({ pointerId: 21, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    inter.onWindowBlur(motion);
    const afterBlur = inter.onPointerUp({ pointerId: 21, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: false }, motion, LAYOUT, true);
    assert.equal(afterBlur.outcome, 'rejected');

    // Over-UI rejects click
    inter.onPointerDown({ pointerId: 22, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: true }, motion, LAYOUT, true);
    const overUiUp = inter.onPointerUp({ pointerId: 22, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360, strictHitCard3D: true, overUi: true }, motion, LAYOUT, true);
    assert.equal(overUiUp.outcome, 'rejected');
}

console.log('CARD_INTERACTION_TESTS_PASSED');
