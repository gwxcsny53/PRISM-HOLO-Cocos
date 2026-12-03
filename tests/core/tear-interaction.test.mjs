import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier.startsWith('./') && !specifier.endsWith('.ts') && context.parentURL?.includes('/assets/scripts/core/')) {
            return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
    },
});

const { DEFAULT_PACK_DIMENSIONS } = await import('../../assets/scripts/core/pack/PackGeometry.ts');
const { PackMotionController, computeVerticalTugCss } = await import('../../assets/scripts/core/pack/PackMotionController.ts');
const {
    generateTearLine,
    shouldRebuildTearSlice,
    steerRemainingTear,
} = await import('../../assets/scripts/core/pack/TearGeometry.ts');
const { buildTearStripSlice } = await import('../../assets/scripts/core/pack/TearMeshBuilder.ts');
const { TearSequenceController } = await import('../../assets/scripts/core/pack/TearSequenceController.ts');
const { TearInteractionController } = await import('../../assets/scripts/core/pack/TearInteractionController.ts');

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const zeroPointer = { nx: 0, ny: 0, relX: 0, relY: 0, inside: false };
const dims = DEFAULT_PACK_DIMENSIONS;
const PACK_W_CSS = 280;
const PACK_H_CSS = 406;

function createHarness(seed = 123) {
    const rng = mulberry32(seed);
    let opened = 0;
    const motion = new PackMotionController(rng);
    const sequence = new TearSequenceController(rng, () => { opened++; });
    const interaction = new TearInteractionController(sequence, rng);
    const contour = generateTearLine(rng);
    return { motion, sequence, interaction, contour, getOpened: () => opened };
}

// 1. Drag thresholds: <6px, ==6px, <8px, ==8px, ratio <0.5, ratio ==0.5, pure vertical tug
{
    const h = createHarness(1);
    assert.equal(h.interaction.onPointerDown({ pointerId: 1, clientX: 500, clientY: 300 }, h.motion), true);
    // < 6px -> moved stays false
    assert.equal(h.interaction.onPointerMove({ pointerId: 1, clientX: 504, clientY: 304, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS), false);
    assert.equal(h.interaction.hasMovedDrag(), false);

    // == 6px vertical (dx=0, dy=6) -> moved=true, tugging=true, p.to stays 0
    assert.equal(h.interaction.onPointerMove({ pointerId: 1, clientX: 500, clientY: 306, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS), false);
    assert.equal(h.interaction.hasMovedDrag(), true);
    assert.equal(h.interaction.getFeedback().tugging, true);
    assert.equal(h.interaction.getFeedback().tearing, false);
    assert.equal(h.sequence.p.to, 0);

    // Pure vertical pull (dx=7 < 8) -> vertical tug only, dy recorded
    h.interaction.onPointerMove({ pointerId: 1, clientX: 507, clientY: 380, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS);
    assert.equal(h.sequence.p.to, 0);
    assert.equal(h.interaction.getDragSession().dy, 80);

    // Ratio < 0.5: dy=40, dx=19 (19 < 20) -> still blocked from tearing
    h.interaction.onPointerMove({ pointerId: 1, clientX: 519, clientY: 340, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS);
    assert.equal(h.sequence.p.to, 0);

    // Ratio == 0.5 & dx >= 8: dy=40, dx=20 (20 >= 8 and 20 >= 20) -> tearing begins LTR, y0 resets
    const ok = h.interaction.onPointerMove({ pointerId: 1, clientX: 520, clientY: 340, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS);
    assert.equal(ok, true);
    assert.equal(h.sequence.getDirection(), 1);
    assert.equal(h.interaction.getFeedback().tearing, true);
    assert.equal(h.interaction.getFeedback().wincing, true);
    assert.equal(h.interaction.getFeedback().tugging, false);
    assert.ok(h.sequence.p.to > 0);
    assert.equal(h.interaction.getDragSession().y0, 340);

    // Reset & check exact dx=8 horizontal threshold with dy=0
    const h2 = createHarness(2);
    h2.interaction.onPointerDown({ pointerId: 2, clientX: 500, clientY: 300 }, h2.motion);
    assert.equal(h2.interaction.onPointerMove({ pointerId: 2, clientX: 507, clientY: 300, buttons: 1 }, h2.motion, h2.contour, PACK_W_CSS, PACK_H_CSS), false);
    assert.equal(h2.sequence.p.to, 0);
    assert.equal(h2.interaction.onPointerMove({ pointerId: 2, clientX: 508, clientY: 300, buttons: 1 }, h2.motion, h2.contour, PACK_W_CSS, PACK_H_CSS), true);
    assert.equal(h2.sequence.getDirection(), 1);
}

// 2. Progress, direction (LTR/RTL), monotonic guard, re-grab reverse move, p.x vs p.to in steer
{
    const h = createHarness(3);
    h.interaction.onPointerDown({ pointerId: 1, clientX: 600, clientY: 300 }, h.motion);
    // RTL start
    h.interaction.onPointerMove({ pointerId: 1, clientX: 550, clientY: 300, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS);
    assert.equal(h.sequence.getDirection(), -1);
    const p1 = h.sequence.p.to;
    assert.ok(Math.abs(p1 - 50 / (PACK_W_CSS * 0.85)) < 1e-6);

    // Moving backwards rightwards toward x0 must NOT reduce p.to
    h.interaction.onPointerMove({ pointerId: 1, clientX: 580, clientY: 300, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS);
    assert.equal(h.sequence.p.to, p1);
    h.interaction.endDrag(1, 'up', h.motion);

    // Re-grab: p0 saves p.to (not p.x which is still 0!), and dragging opposite direction advances using abs(dx)!
    assert.equal(h.sequence.p.x, 0);
    h.interaction.onPointerDown({ pointerId: 2, clientX: 520, clientY: 300 }, h.motion);
    assert.equal(h.interaction.getDragSession().p0, p1);
    h.interaction.onPointerMove({ pointerId: 2, clientX: 570, clientY: 340, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS);
    assert.equal(h.sequence.getDirection(), -1, 'Direction stays locked on re-grab');
    assert.ok(h.sequence.p.to > p1, 'Opposite-direction drag after re-grab still advances via abs(dx)');

    // Steering uses p.x (0 here -> pivotIdx = 96), NOT p.to (~0.42), so rightmost vertices remain unsteered
    assert.equal(h.contour.vertexRevisions[96], 1);
    assert.ok(h.contour.vertexRevisions[50] > 1);
}

// 3. 54% release boundary, click auto-complete, post-drag click suppression, 0.985 + p.to>=1 burst
{
    const testRelease = (targetP, expectAutoComplete) => {
        const h = createHarness(10);
        h.interaction.onPointerDown({ pointerId: 1, clientX: 400, clientY: 300 }, h.motion);
        h.interaction.onPointerMove({ pointerId: 1, clientX: 400 + PACK_W_CSS * 0.85 * targetP, clientY: 300, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS);
        assert.ok(Math.abs(h.sequence.p.to - targetP) < 1e-6);
        h.interaction.endDrag(1, 'up', h.motion);
        if (expectAutoComplete) {
            assert.equal(h.sequence.p.to, 1);
            assert.equal(h.interaction.getFeedback().autoCompleting, true);
            assert.equal(h.interaction.getFeedback().tearing, true);
        } else {
            assert.ok(Math.abs(h.sequence.p.to - targetP) < 1e-6);
            assert.equal(h.interaction.getFeedback().tearing, false);
            assert.equal(h.interaction.getFeedback().wincing, false);
        }
        // Synthetic click right after drag must be suppressed!
        assert.equal(h.interaction.onClick(false, h.motion), false);
    };

    testRelease(0.53, false);
    testRelease(0.54, false);
    testRelease(0.540001, true);
    testRelease(0.55, true);

    // Direct click intact pack -> random direction + response 0.52
    const hIntact = createHarness(11);
    assert.equal(hIntact.interaction.onClick(false, hIntact.motion), true);
    assert.equal(hIntact.sequence.p.to, 1);
    assert.ok(Math.abs(hIntact.sequence.p.k - Math.pow((2 * Math.PI) / 0.52, 2)) < 1e-3);

    // Partial tear click -> keeps original direction + response 0.18
    const hPartial = createHarness(12);
    hPartial.sequence.setDirection(-1);
    hPartial.sequence.p.to = 0.3;
    assert.equal(hPartial.interaction.onClick(false, hPartial.motion), true);
    assert.equal(hPartial.sequence.getDirection(), -1);
    assert.ok(Math.abs(hPartial.sequence.p.k - Math.pow((2 * Math.PI) / 0.18, 2)) < 1e-3);

    // Burst threshold boundaries: p.x == 0.985 does not fire; p.x > 0.985 with p.to < 1 does not fire
    const hBurst = createHarness(13);
    hBurst.sequence.p.to = 1;
    hBurst.sequence.p.x = 0.985;
    assert.equal(hBurst.interaction.checkAutoBurst(hBurst.motion, false, 720), false);
    hBurst.sequence.p.to = 0.99;
    hBurst.sequence.p.x = 0.99;
    assert.equal(hBurst.interaction.checkAutoBurst(hBurst.motion, false, 720), false);
    hBurst.sequence.p.to = 1;
    hBurst.sequence.p.x = 0.986;
    assert.equal(hBurst.interaction.checkAutoBurst(hBurst.motion, false, 720), true);
    assert.equal(hBurst.motion.getStageState(), 'open');
    assert.equal(hBurst.getOpened(), 1);
    assert.equal(hBurst.interaction.checkAutoBurst(hBurst.motion, false, 720), false);
}

// 4. Input lifecycle: enter interruption, 2nd finger, wrong id up, mouse buttons=0, cancel/lostcapture/blur/reset/open
{
    const h = createHarness(20);
    h.motion.triggerIntro(false);
    assert.equal(h.motion.getStageState(), 'enter');
    assert.equal(h.interaction.onPointerDown({ pointerId: 10, clientX: 500, clientY: 300 }, h.motion), true);
    assert.equal(h.motion.getStageState(), 'idle', 'Grabbing during enter must advance to idle');
    assert.equal(h.motion.squeezeSpring.v, -6);

    // Second pointer rejected
    assert.equal(h.interaction.onPointerDown({ pointerId: 11, clientX: 520, clientY: 300 }, h.motion), false);
    assert.equal(h.interaction.getDragSession().pointerId, 10);

    // Wrong pointer up ignored
    assert.equal(h.interaction.endDrag(11, 'up', h.motion), false);
    assert.equal(h.interaction.isDragging(), true);

    // Mouse buttons === 0 silently released -> ends drag
    h.interaction.onPointerMove({ pointerId: 10, clientX: 550, clientY: 300, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS);
    assert.equal(h.interaction.onPointerMove({ pointerId: 10, clientX: 560, clientY: 300, buttons: 0, pointerType: 'mouse' }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS), false);
    assert.equal(h.interaction.isDragging(), false);

    // Cancel / lostpointercapture / blur do NOT trigger synthetic click
    for (const reason of ['cancel', 'lostcapture', 'blur']) {
        h.interaction.onPointerDown({ pointerId: 20, clientX: 500, clientY: 300 }, h.motion);
        h.interaction.endDrag(reason === 'blur' ? undefined : 20, reason, h.motion);
        assert.equal(h.interaction.isDragging(), false);
        assert.equal(h.interaction.getDragSession(), null);
    }

    // Open state blocks all pointerdown and clicks
    h.motion.setStageOpen();
    assert.equal(h.interaction.onPointerDown({ pointerId: 30, clientX: 500, clientY: 300 }, h.motion), false);
    assert.equal(h.interaction.onClick(false, h.motion), false);

    // Reset restores clean interactive session
    h.interaction.reset();
    h.sequence.reset();
    h.motion.triggerIntro(true);
    assert.equal(h.interaction.onPointerDown({ pointerId: 31, clientX: 500, clientY: 300 }, h.motion), true);
}

// 5. verticalTug formula, squeezeSpring, dragDamp, reducedMotion, and local slice cache reuse under steering
{
    assert.equal(computeVerticalTugCss(100, 0, true, 0), 0);
    assert.equal(computeVerticalTugCss(100, 1, false, 0), 0);
    assert.equal(computeVerticalTugCss(100, 1, true, 0.2), 0);
    const tug170 = computeVerticalTugCss(170, 1, true, 0);
    assert.ok(Math.abs(tug170 - 85) < 1e-6);

    const h = createHarness(30);
    h.interaction.onPointerDown({ pointerId: 1, clientX: 400, clientY: 300 }, h.motion);
    h.interaction.onPointerMove({ pointerId: 1, clientX: 400, clientY: 470, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS);
    const mTug = h.motion.update(0.016, { nx: 1, ny: 1, relX: 0, relY: 0, inside: true }, 'interactive', false, h.interaction.getMotionInput(dims.height / PACK_H_CSS));
    assert.ok(mTug.verticalTugCss > 80);
    assert.ok(h.motion.squeezeSpring.to < -0.8, 'Vertical tug drives negative squeezeSpring.to');
    assert.ok(Math.abs(h.motion.packPose.ry.to - 5.5) < 1e-6, 'dragDamp=0.25 caps ry target to 22*0.25=5.5');

    // Now tear horizontally -> positive squeezeSpring.to & scaleX > 1, scaleY < 1
    h.interaction.onPointerMove({ pointerId: 1, clientX: 520, clientY: 470, buttons: 1 }, h.motion, h.contour, PACK_W_CSS, PACK_H_CSS);
    for (let i = 0; i < 10; i++) {
        h.motion.update(0.016, zeroPointer, 'interactive', false, h.interaction.getMotionInput(dims.height / PACK_H_CSS));
    }
    const mTear = h.motion.update(0.016, zeroPointer, 'interactive', false, h.interaction.getMotionInput(dims.height / PACK_H_CSS));
    assert.ok(mTear.scale[0] > 1.005 && mTear.scale[1] < 0.995);

    // Local slice revision reuse under continuous steering at p = 0.50 LTR:
    // Slices 0..4 cover [0..5/12 = 0.4167], well behind pivot at ~0.50
    const contour = generateTearLine(mulberry32(44));
    const slotCaches = Array.from({ length: 12 }, (_, i) => ({
        valid: true,
        locked: i < 5,
        loU: i / 12,
        hiU: (i + 1) / 12,
        localVertRevision: 1,
        globalRevision: contour.globalRevision,
        direction: 1,
        sliceCount: 12,
    }));

    steerRemainingTear(contour, 0.25, 0.50, 1);
    for (let i = 0; i < 4; i++) {
        const res = shouldRebuildTearSlice(slotCaches[i], contour, i / 12, (i + 1) / 12, 0.50, 1, 12, 0.0025);
        assert.equal(res.rebuild, false, `Locked slice ${i} far from steer pivot must NOT rebuild`);
    }
    const aheadSlice = shouldRebuildTearSlice(slotCaches[7], contour, 7 / 12, 8 / 12, 0.80, 1, 12, 0.0025);
    assert.equal(aheadSlice.rebuild, true, 'Slice in steered ahead region must invalidate cleanly');
    const slTest = buildTearStripSlice(contour, 0.50, 1, 0, 1 / 12, dims, { seamOverlap: 0.0025 });
    assert.ok(slTest.front.indices.length > 0 && slTest.lining.indices.length > 0);
}

console.log('tear-interaction.test.mjs: ALL TESTS PASSED');
