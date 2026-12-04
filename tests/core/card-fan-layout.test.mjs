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

const {
    PORTRAIT_ASPECT_THRESHOLD,
    computeAllFanSlots,
    computeFanSlotPose,
} = await import('../../assets/scripts/core/card/CardFanLayout.ts');

// 1. Exact portrait aspect boundary (`vh > vw * 1.15`)
{
    const vw = 600;
    const baseW = 180;
    const atBoundary = computeFanSlotPose(2, 5, vw, vw * PORTRAIT_ASPECT_THRESHOLD, baseW);
    const overBoundary = computeFanSlotPose(2, 5, vw, vw * PORTRAIT_ASPECT_THRESHOLD + 1, baseW);
    assert.equal(atBoundary.isPortrait, false, 'vh === vw * 1.15 must remain desktop fan');
    assert.equal(overBoundary.isPortrait, true, 'vh > vw * 1.15 must switch to portrait 2-1-2');
}

// 2. Desktop wide fan (`1280x720`, `1920x1080`, `1440x900`)
for (const [vw, vh, baseW] of [
    [1920, 1080, 308],
    [1440, 900, 256],
    [1280, 720, 205.6],
]) {
    const slots = computeAllFanSlots(5, vw, vh, baseW);
    assert.equal(slots.length, 5);
    assert.equal(slots[0].isPortrait, false);
    assert.equal(slots[0].isTight, false);
    for (let i = 0; i < 4; i++) {
        assert.ok(slots[i].x < slots[i + 1].x, `Expected monotonic X for ${vw}x${vh}`);
    }
    assert.ok(Math.abs(slots[2].x) < 1e-6);
    assert.ok(Math.abs(slots[0].x + slots[4].x) < 1e-6);
    assert.ok(Math.abs(slots[0].rz + slots[4].rz) < 1e-6);
    assert.equal(slots[2].rz, 0);
}

// 3. Narrow overlapping tight fan (`640x480`, `1024x768` with large card)
for (const [vw, vh, baseW] of [
    [640, 480, 220],
    [520, 500, 180],
    [800, 600, 280],
]) {
    const slots = computeAllFanSlots(5, vw, vh, baseW);
    assert.equal(slots[0].isPortrait, false);
    assert.equal(slots[0].isTight, true, `Expected tight fan at ${vw}x${vh} baseW=${baseW}`);
    assert.deepEqual(
        slots.map((s) => s.z),
        [-80, -40, 0, 40, 80],
    );
    assert.deepEqual(
        slots.map((s) => s.rz),
        [-14, -7, 0, 7, 14],
    );
    // Rightmost outer corner must stay inside half viewport width (`<= vw / 2`)
    const last = slots[4];
    const scaledW = baseW * last.s;
    const persp = 1400 / (1400 - last.z);
    const leanRad = (14 * Math.PI) / 180;
    const rightExtent = last.x * persp + (scaledW * 0.5 * Math.cos(leanRad) + scaledW * 0.7 * Math.sin(leanRad)) * persp;
    assert.ok(rightExtent <= vw * 0.5 + 1, `Tight fan must not overflow viewport edge: ${rightExtent} vs ${vw * 0.5}`);
}

// 4. Mobile portrait 2-1-2 (`390x844`, `360x640`, `412x915`)
for (const [vw, vh, baseW] of [
    [390, 844, 241],
    [360, 640, 183],
    [412, 915, 261],
]) {
    const slots = computeAllFanSlots(5, vw, vh, baseW);
    assert.equal(slots[0].isPortrait, true);
    assert.deepEqual(
        slots.map((s) => s.z),
        [0, 0, 40, 0, 0],
    );
    assert.deepEqual(
        slots.map((s) => s.rz),
        [-4, 4, 0, 3, -3],
    );
    // Top 2 left/right, center 1, bottom 2 left/right
    assert.ok(slots[0].y < slots[2].y && slots[1].y < slots[2].y);
    assert.ok(slots[3].y > slots[2].y && slots[4].y > slots[2].y);
    assert.ok(slots[0].x < 0 && slots[1].x > 0);
    assert.ok(Math.abs(slots[2].x) < 1e-6);
    assert.ok(slots[3].x < 0 && slots[4].x > 0);
    // Check safe margin inside viewport
    const cardW = baseW * slots[0].s;
    assert.ok(Math.abs(slots[0].x) + cardW * 0.5 <= vw * 0.5, `Portrait side card overflows width at ${vw}x${vh}`);
}

console.log('card-fan-layout.test.mjs: all assertions passed');
