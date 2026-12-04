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

const { computeFanSlotPose } = await import('../../assets/scripts/core/card/CardFanLayout.ts');
const {
    ORBIT_DURATION_SEC,
    SPREAD_READY_DELAY_AFTER_ORBIT_SEC,
    SPREAD_READY_REDUCED_DELAY_SEC,
    createOrbitInitState,
    smoothStep,
    stepOrbitPose,
} = await import('../../assets/scripts/core/card/CardOrbitMotion.ts');

assert.equal(ORBIT_DURATION_SEC, 1.22);
assert.equal(SPREAD_READY_DELAY_AFTER_ORBIT_SEC, 0.22);
assert.equal(SPREAD_READY_REDUCED_DELAY_SEC, 0.1);

// 1. smoothStep bounds & monotonicity
assert.equal(smoothStep(0, 1, -1), 0);
assert.equal(smoothStep(0, 1, 0), 0);
assert.equal(smoothStep(0, 1, 0.5), 0.5);
assert.equal(smoothStep(0, 1, 1), 1);
assert.equal(smoothStep(0, 1, 2), 1);
let prevS = 0;
for (let i = 1; i <= 20; i++) {
    const s = smoothStep(0, 1, i / 20);
    assert.ok(s >= prevS, 'smoothStep must be monotonic');
    prevS = s;
}

// 2. Desktop spiral orbit trajectory (`u = 0`, `u = 0.5`, `u = 1`)
{
    const fan = computeFanSlotPose(3, 5, 1280, 720, 205.6);
    const orbitInit = createOrbitInitState(2.0, 1, 3, 5, -12, -210, -820, -8);
    assert.ok(Math.abs(orbitInit.orbitStartSec - 2.03) < 1e-6);
    assert.ok(Math.abs(orbitInit.landAtSec - (2.03 + ORBIT_DURATION_SEC)) < 1e-6);

    const out = { u: 0, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, landed: false };
    stepOrbitPose(orbitInit.orbitStartSec, 1280, 720, orbitInit, fan, out);
    assert.equal(out.u, 0);
    assert.equal(out.landed, false);
    assert.ok(Math.abs(out.x - -12) < 1e-6);
    assert.ok(Math.abs(out.y - -210) < 1e-6);
    assert.ok(Math.abs(out.z) < 1e-6);
    assert.ok(Math.abs(out.rx) < 1e-6);
    assert.ok(Math.abs(out.ry) < 1e-6);
    assert.ok(Math.abs(out.rz - -8) < 1e-6);

    stepOrbitPose(orbitInit.orbitStartSec + ORBIT_DURATION_SEC * 0.42, 1280, 720, orbitInit, fan, out);
    assert.equal(out.landed, false);
    assert.ok(Math.abs(out.z) > 20, 'Mid-orbit swings significantly in Z depth');
    assert.ok(Math.abs(out.rx) > 0.1 || Math.abs(out.ry) > 0.1, 'Mid-orbit tilts cleanly in 3D');

    stepOrbitPose(orbitInit.landAtSec, 1280, 720, orbitInit, fan, out);
    assert.equal(out.u, 1);
    assert.equal(out.landed, true);
    assert.ok(Math.abs(out.x - fan.x) < 1e-6);
    assert.ok(Math.abs(out.y - fan.y) < 1e-6);
    assert.ok(Math.abs(out.z - fan.z) < 1e-6);
    assert.ok(Math.abs(out.rx - 0) < 1e-6);
    assert.ok(Math.abs(out.ry - 0) < 1e-6);
    assert.ok(Math.abs(out.rz - fan.rz) < 1e-6);
}

// 3. Mobile portrait orbit (`390x844`) settles smoothly to 2-1-2 slot
{
    const fan = computeFanSlotPose(4, 5, 390, 844, 241);
    const orbitInit = createOrbitInitState(1.0, 0, 4, 5, 0, -220, -780, 0);
    const out = { u: 0, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, landed: false };
    stepOrbitPose(orbitInit.landAtSec + 0.05, 390, 844, orbitInit, fan, out);
    assert.equal(out.landed, true);
    assert.ok(Math.abs(out.x - fan.x) < 1e-6);
    assert.ok(Math.abs(out.y - fan.y) < 1e-6);
    assert.ok(Math.abs(out.rz - fan.rz) < 1e-6);
}

console.log('card-orbit.test.mjs: all assertions passed');
