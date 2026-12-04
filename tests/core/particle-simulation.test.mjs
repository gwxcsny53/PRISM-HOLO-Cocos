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

const { OpeningParticleController } = await import('../../assets/scripts/core/effects/OpeningParticleController.ts');
const {
    computeConfettiTumbleTransform,
    packLocalToStageCoords,
    projectStageToScreen,
} = await import('../../assets/scripts/core/effects/ParticleProjection.ts');
const { generateTearLine } = await import('../../assets/scripts/core/pack/TearGeometry.ts');

function createDetRng(seed = 12345) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 0x100000000;
    };
}

const CONTOUR = generateTearLine(createDetRng(42));
const POSE = {
    xCss: 0,
    yCss: 0,
    fallYCss: 0,
    rxDeg: 0,
    ryDeg: 0,
    rzDeg: 0,
    packWidthCss: 280,
    packHeightCss: 406,
};
const VP = { viewportWidthCss: 1280, viewportHeightCss: 720 };

// 1. Projection parity (`stageToScreen`, `packLocalToStageCoords`, signed foreshorten)
{
    const p0 = projectStageToScreen(0, -138, 20, 1280, 720);
    assert.ok(Math.abs(p0.persp - 1400 / 1380) < 1e-6);
    assert.equal(p0.x, 640);
    assert.ok(Math.abs(p0.y - (720 * 0.4 + (72 + -138) * p0.persp)) < 1e-5);

    // Clamp min denominator at 200 for z >= 1200 in stageToScreen
    const pExtreme = projectStageToScreen(10, 0, 1350, 1280, 720);
    assert.equal(pExtreme.persp, 1400 / 200);

    // Z -> Y -> X rotation order parity
    const stagePt = packLocalToStageCoords(75, 25, 10, {
        ...POSE,
        xCss: 12,
        yCss: -8,
        fallYCss: 25,
        rxDeg: 10,
        ryDeg: -15,
        rzDeg: 6,
    });
    assert.ok(Number.isFinite(stagePt[0]) && Number.isFinite(stagePt[1]) && Number.isFinite(stagePt[2]));

    // Signed foreshorten turns negative when rotated beyond 90 / 0.7 deg
    const mat = { screenX: 0, screenY: 0, persp: 1, k: 1, cr: 1, sr: 0, foreshorten: 1 };
    computeConfettiTumbleTransform(0, 0, 0, 1.5, 180, 0, 1280, 720, mat);
    assert.ok(mat.foreshorten < 0, 'Signed foreshorten must go negative when tumbling to back side');
}

// 2. Tear sparks: carry accumulation, cap=6, zero emit on stop, re-grab continue, Reduced Motion block
{
    const ctrl = new OpeningParticleController(createDetRng(7));
    ctrl.prepareForNewPack(1, false, false, false);

    // No advance -> 0 emitted
    assert.equal(ctrl.emitTearSparks('idle', 0.2, 0, 600, 200, false, 1), 0);

    // Small delta (`0.015 * 46 = 0.69` -> carry retained, 0 emitted)
    assert.equal(ctrl.emitTearSparks('idle', 0.1, 0.015, 600, 200, false, 1), 0);
    assert.ok(Math.abs(ctrl.getSparkCarry() - 0.69) < 1e-6);

    // Next step (`0.02 * 46 = 0.92`, carry=1.61 -> emits 1, carry=0.61)
    assert.equal(ctrl.emitTearSparks('idle', 0.12, 0.02, 610, 200, false, 1), 1);
    assert.ok(Math.abs(ctrl.getSparkCarry() - 0.61) < 1e-6);

    // Huge jump (`0.5 * 46 = 23` -> capped at 6!)
    const bigEmit = ctrl.emitTearSparks('idle', 0.62, 0.5, 680, 200, false, 1);
    assert.equal(bigEmit, 6);

    // Non-idle / burst frame does not double-emit when stage is already open
    assert.equal(ctrl.emitTearSparks('open', 1.0, 0.05, 700, 200, false, 1), 0);

    // Reduced Motion suppresses tear sparks cleanly
    assert.equal(ctrl.emitTearSparks('idle', 0.5, 0.2, 650, 200, true, 1), 0);
}

// 3. Spark Euler physics, scale/alpha fade & pool reuse
{
    const ctrl = new OpeningParticleController(createDetRng(99));
    ctrl.prepareForNewPack(1, false, false, false);
    const count = ctrl.emitScreenSparks(640, 240, {
        count: 10,
        colors: ['#ffffff', '#ffd454'],
        speedMin: 120,
        speedMax: 420,
        gravity: 680,
        lifeMin: 0.3,
        lifeMax: 0.4,
        scaleMin: 0.8,
        scaleMax: 1.2,
    }, 10, 'pack-burst');
    assert.equal(count, 10);
    const sp0VxInit = ctrl.sparks[0].vx;
    const sp0VyInit = ctrl.sparks[0].vy;

    ctrl.step(0.05, POSE, CONTOUR, VP);
    assert.ok(ctrl.sparks[0].vy > sp0VyInit, 'Gravity must accelerate downward vy');
    assert.ok(Math.abs(ctrl.sparks[0].vx) < Math.abs(sp0VxInit), 'Horizontal drag must damp vx');

    for (let i = 0; i < 12; i++) {
        ctrl.step(0.05, POSE, CONTOUR, VP);
    }
    assert.equal(ctrl.getTelemetry().activeSparkCount, 0, 'Sparks recycle once age >= life');
}

// 4. Confetti launch: 210 / 260 / 120, 48 immediate vs delayed, insidePouch -> exit with CURRENT pose, bottom recycle
{
    const ctrl = new OpeningParticleController(createDetRng(1001));
    ctrl.prepareForNewPack(1, true, false, false); // God Pack -> 260
    ctrl.emitPackBurst(1, true, false, false, CONTOUR, 280, 1280, 640, 220);

    // Duplicate same-generation burst must be ignored (`idempotent`)
    const prevLaunched = ctrl.totalLaunchedConfetti;
    ctrl.emitPackBurst(1, true, false, false, CONTOUR, 280, 1280, 640, 220);
    assert.equal(ctrl.totalLaunchedConfetti, prevLaunched);
    assert.equal(ctrl.totalLaunchedConfetti, 260);
    assert.equal(ctrl.getTelemetry().activeRingCount, 2);

    // Check first 48 confetti age == 0 while indices >= 48 have negative stagger delay
    for (let i = 0; i < 48; i++) assert.equal(ctrl.confetti[i].age, 0);
    assert.ok(ctrl.confetti.slice(48, 260).some((b) => b.age < 0));

    // At very first tiny step, most confetti remain insidePouch (`visibleConfettiCount < activeConfettiCount`)
    ctrl.step(0.002, POSE, CONTOUR, VP);
    const telInit = ctrl.getTelemetry();
    assert.ok(telInit.insidePouchConfettiCount > 0);
    assert.ok(telInit.visibleConfettiCount < telInit.activeConfettiCount);

    // Move pouch downward before later confetti exit -> verifies live pose snapshot (`FX-08`)
    const fallenPose = { ...POSE, fallYCss: 140 };
    for (let i = 0; i < 12; i++) {
        ctrl.step(0.025, fallenPose, CONTOUR, VP);
    }
    const telMid = ctrl.getTelemetry();
    assert.ok(telMid.visibleConfettiCount > 50, 'Confetti must exit tear silhouette into stage');

    // Verify ring expansion, second delayed ring, and full bottom recycle after sufficient simulation
    for (let i = 0; i < 120; i++) {
        ctrl.step(0.04, fallenPose, CONTOUR, VP);
    }
    const telEnd = ctrl.getTelemetry();
    assert.equal(telEnd.activeConfettiCount, 0, 'All confetti must recycle after passing viewportHeight/2 + 40');
    assert.equal(telEnd.activeRingCount, 0);
    assert.equal(telEnd.poolOverflowCount, 0, 'Normal God Pack opening must NOT overflow pool');
    assert.equal(telEnd.droppedParticleCount, 0);
}

// 5. Card reveal presets + one-shot idempotency + generation isolation + Reduced Motion runtime toggle + Reset
{
    const ctrl = new OpeningParticleController(createDetRng(2026));
    ctrl.prepareForNewPack(3, false, false, false);

    assert.equal(ctrl.emitCardReveal(3, 'c0', 'common', 'none', 500, 360, 95, false, false), false);
    assert.equal(ctrl.emitCardReveal(3, 'c1', 'common', 'reverse', 560, 360, 95, false, false), true);
    // Re-trigger / zoom on same card id in same generation must be ignored
    assert.equal(ctrl.emitCardReveal(3, 'c1', 'common', 'reverse', 560, 360, 95, false, false), false);
    // Secret emits 3 staggered rings & 58 sparks
    assert.equal(ctrl.emitCardReveal(3, 'c4', 'secret', 'none', 700, 360, 95, false, false), true);
    // Wrong generation ignored cleanly
    assert.equal(ctrl.emitCardReveal(2, 'old', 'ultra', 'none', 640, 360, 95, false, false), false);

    const tActive = ctrl.getTelemetry();
    assert.equal(tActive.activeRingCount, 4); // 1 (reverse) + 3 (secret)
    assert.equal(tActive.pendingRingCount, 2); // secret rings 1 & 2 staggered
    assert.equal(tActive.revealSparkCount, 15 + 58);

    // Pause (`dt = 0`) preserves exact state
    ctrl.step(0, POSE, CONTOUR, VP);
    assert.equal(ctrl.getTelemetry().activeSparkCount, 15 + 58);

    // Runtime toggle Reduced Motion clears active particles immediately
    ctrl.setReducedMotion(true);
    assert.equal(ctrl.hasRenderableParticles(), false);
    assert.equal(ctrl.getTelemetry().activeRingCount, 0);
    assert.equal(ctrl.getTelemetry().activeSparkCount, 0);
}

// 6. Deterministic sequence parity (`2` instances with identical RNG seed & dt produce bit-identical state)
{
    const runSeq = () => {
        const c = new OpeningParticleController(createDetRng(777));
        c.prepareForNewPack(1, false, false, false);
        c.emitTearSparks('idle', 0.4, 0.25, 620, 210, false, 1);
        c.emitPackBurst(1, false, false, false, CONTOUR, 280, 1280, 640, 210);
        for (let i = 0; i < 30; i++) c.step(1 / 60, POSE, CONTOUR, VP);
        const tel = c.getTelemetry();
        tel.simulationCpuMs = 0;
        return {
            tel,
            sampleConfetti: c.confetti.slice(0, 5).map((b) => [b.x, b.y, b.z, b.rot, b.phase]),
            sampleSpark: c.sparks.slice(0, 5).map((s) => [s.x, s.y, s.rot, s.age]),
        };
    };
    assert.deepEqual(runSeq(), runSeq());
}

console.log('particle-simulation.test.mjs: all assertions passed');
