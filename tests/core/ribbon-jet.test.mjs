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
    EDGE_COUNT,
    JET_ORIGIN_Y,
    JET_SPAN,
    JET_TIP,
    MOTE_COUNT,
    RAINBOW_PALETTE,
    RIBBON_COUNT,
    RibbonJetController,
    lightenHex,
} = await import('../../assets/scripts/core/effects/RibbonJetController.ts');

function createDetRng(seed = 123456) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

const METRICS_DESKTOP = {
    viewportWidthCss: 1280,
    viewportHeightCss: 720,
    packWidthCss: 280,
    packHeightCss: 406,
};

function makeStepInput(overrides = {}) {
    return {
        dt: 1 / 60,
        stageState: 'idle',
        progress: 0,
        deltaProgress: 0,
        direction: 1,
        justBurst: false,
        packFalling: false,
        packPoseXCss: 0,
        packPoseYCss: 0,
        packPoseRxDeg: 0,
        packPoseRyDeg: 0,
        packPoseRzDeg: 0,
        packSqueeze: 0,
        ...METRICS_DESKTOP,
        reducedMotion: false,
        coarsePointer: false,
        ...overrides,
    };
}

// 1. Constants, palette & lightenHex parity
assert.equal(RIBBON_COUNT, 32);
assert.equal(EDGE_COUNT, 33);
assert.equal(JET_ORIGIN_Y, 107.5);
assert.equal(JET_SPAN, 1500);
assert.equal(JET_TIP, 36);
assert.equal(MOTE_COUNT, 10);
assert.equal(RAINBOW_PALETTE.length, 7);
// Exact lightenHex integer rounding check
assert.equal(lightenHex('#ff3d6e', 0.7), '#ffc5d4');
assert.equal(lightenHex('#4fb2ff', 0.7), '#cae8ff');

// 2. Deterministic initialization + edge/band structure + motes
{
    const a = new RibbonJetController(createDetRng(42));
    const b = new RibbonJetController(createDetRng(42));
    a.resetForNewPack(METRICS_DESKTOP, false, false);
    b.resetForNewPack(METRICS_DESKTOP, false, false);

    assert.equal(a.edges.length, 33);
    assert.equal(a.bands.length, 32);
    assert.equal(a.motes.length, 10);
    assert.equal(a.colorOffset, b.colorOffset);
    assert.equal(a.edges[0].phase, b.edges[0].phase);

    // Adjacent bands share the boundary geometry
    for (let j = 0; j < 32; j++) {
        assert.equal(a.bands[j].colorHex, RAINBOW_PALETTE[(j + a.colorOffset) % 7]);
        assert.ok(Math.abs(a.bands[j].midX - (a.edges[j].ox + a.edges[j + 1].ox) * 0.5) < 1e-9);
    }
    // Check angle/phase jitter bounds
    const straightAngle = Math.atan2(a.edges[5].x - 50, a.jetRadius0);
    const actualAngle = Math.atan2(a.edges[5].ux, -a.edges[5].uy);
    assert.ok(Math.abs(actualAngle - straightAngle) <= 0.0121);
    assert.ok(Math.abs(a.edges[5].phase - 5 * 0.35) <= 0.1001);
}

// 3. Sealed pack has 0 active bands & does not render; LTR & RTL activation boundaries + sticky wait + impulse overshoot
{
    const ctrl = new RibbonJetController(createDetRng(7));
    ctrl.resetForNewPack(METRICS_DESKTOP, false, false);
    ctrl.step(makeStepInput({ progress: 0 }));
    assert.equal(ctrl.activeBandCount, 0);
    assert.equal(ctrl.shouldRender, false);

    // LTR to 25% (`tipX = 25`): only midX < 25 activate
    ctrl.step(makeStepInput({ progress: 0.25, deltaProgress: 0.25, direction: 1 }));
    assert.ok(ctrl.activeBandCount > 0 && ctrl.activeBandCount < 32);
    for (const band of ctrl.bands) {
        assert.equal(band.active, band.midX < 25);
    }
    const prevCount = ctrl.activeBandCount;

    // Release & wait 3s at same progress: bands stay active and motes keep running
    for (let i = 0; i < 180; i++) {
        ctrl.step(makeStepInput({ progress: 0.25, deltaProgress: 0, direction: 1 }));
    }
    assert.equal(ctrl.activeBandCount, prevCount);
    assert.equal(ctrl.shouldRender, true);
    assert.ok(ctrl.glowAlpha > 0.99);

    // Re-grab tear forward with impulse -> spring growth overshoots > 1 (`bounce = 0.3` + `deltaProgress * 6`)
    ctrl.step(makeStepInput({ progress: 0.55, deltaProgress: 0.30, direction: 1 }));
    const impulsePeakGrowths = [];
    for (let i = 0; i < 15; i++) {
        ctrl.step(makeStepInput({ progress: 0.55, deltaProgress: 0, direction: 1 }));
        impulsePeakGrowths.push(ctrl.bands[0].growth.x);
    }
    assert.ok(Math.max(...impulsePeakGrowths) > 1.0, 'Growth spring with bounce + deltaProgress*6 must overshoot > 1');
    assert.ok(ctrl.bands[0].len > ctrl.bands[0].maxLen * 1.0, 'len preserves spring overshoot above maxLen');

    // RTL reset check
    ctrl.resetForNewPack(METRICS_DESKTOP, false, false);
    ctrl.step(makeStepInput({ progress: 0.30, deltaProgress: 0.30, direction: -1 }));
    const tipX = 100 - 30;
    for (const band of ctrl.bands) {
        assert.equal(band.active, band.midX > tipX);
    }
}

// 4. Resize preserves active state & colors; zero double-impulse on burst zero-step frame
{
    const ctrl = new RibbonJetController(createDetRng(99));
    ctrl.resetForNewPack(METRICS_DESKTOP, false, false);
    ctrl.step(makeStepInput({ progress: 0.5, deltaProgress: 0.5, direction: 1 }));
    const savedColor0 = ctrl.bands[0].colorHex;
    const savedActiveCount = ctrl.activeBandCount;

    ctrl.fitBounds(800, 600, 220, 319, false);
    assert.equal(ctrl.bands[0].colorHex, savedColor0);
    assert.equal(ctrl.activeBandCount, savedActiveCount);

    // Burst frame with dt=0 zero-step (`justBurst: true`, `deltaProgress: 0`) must NOT inject idle impulse or double-advance clock
    const tBefore = ctrl.clockSec;
    ctrl.step(makeStepInput({ dt: 0, stageState: 'open', progress: 1, deltaProgress: 0, justBurst: true }));
    assert.equal(ctrl.clockSec, tBefore);
    assert.equal(ctrl.burstClockRecorded, true);
}

// 5. Post-burst kinematics (`elapsed = 0, 0.35, 0.5, 0.9, 0.92`), anchor freeze/decay, 30/60/120fps determinism
{
    const runAtFps = (fps) => {
        const ctrl = new RibbonJetController(createDetRng(123));
        ctrl.resetForNewPack(METRICS_DESKTOP, false, false);
        // Tear full & trigger burst
        ctrl.step(makeStepInput({ dt: 1 / fps, stageState: 'idle', progress: 0.99, deltaProgress: 0.99, direction: 1 }));
        ctrl.step(makeStepInput({
            dt: 1 / fps,
            stageState: 'open',
            progress: 1,
            deltaProgress: 0,
            justBurst: true,
            packFalling: false,
            packPoseYCss: -24,
            packPoseRzDeg: 9,
            packSqueeze: 0.6,
        }));
        const frozenY = ctrl.frozenAnchor.yCss;
        const snapshots = {};
        const stepMs = 1000 / fps;
        for (let t = stepMs; t <= 1650; t += stepMs) {
            ctrl.step(makeStepInput({
                dt: 1 / fps,
                stageState: 'open',
                progress: 1,
                deltaProgress: 0,
                justBurst: false,
                packFalling: true,
                packPoseXCss: 3,
                packPoseYCss: 500, // pouch dropped off screen -> anchor must stay at frozenY!
                packPoseRzDeg: 25,
                packSqueeze: 1,
            }));
            const elapsed = ctrl.clockSec - ctrl.openedAtSec;
            if (!snapshots.at035 && elapsed >= 0.34) snapshots.at035 = { far: ctrl.farDist, tail: ctrl.tailDist, drained: ctrl.jetDrained };
            if (!snapshots.at050 && elapsed >= 0.50) snapshots.at050 = { far: ctrl.farDist, carry: ctrl.waveCarry, anchorY: ctrl.frozenAnchor.yCss, rz: ctrl.frozenAnchor.rzDeg };
            if (!snapshots.at095 && elapsed >= 0.95) snapshots.at095 = { drained: ctrl.jetDrained, glow: ctrl.glowAlpha };
            if (!snapshots.at120 && elapsed >= 1.20) snapshots.at120 = { shouldRender: ctrl.shouldRender, glow: ctrl.glowAlpha };
            if (!snapshots.at160 && elapsed >= 1.60) snapshots.at160 = { shouldRender: ctrl.shouldRender, glow: ctrl.glowAlpha };
        }
        assert.equal(ctrl.frozenAnchor.frozen, true);
        assert.equal(snapshots.at050.anchorY, frozenY, 'Anchor Y must stay frozen while pouch falls');
        assert.ok(Math.abs(snapshots.at050.rz) < 0.05, 'Frozen anchor rotation decays exponentially (`exp(-dt/0.05)`)');
        assert.equal(snapshots.at035.drained, false);
        assert.equal(snapshots.at095.drained, true);
        assert.ok(snapshots.at120.glow < 0.2 && snapshots.at120.glow < snapshots.at095.glow);
        assert.equal(snapshots.at160.shouldRender, false);
        assert.equal(snapshots.at160.glow, 0);
        return snapshots;
    };

    const s30 = runAtFps(30);
    const s60 = runAtFps(60);
    const s120 = runAtFps(120);
    assert.ok(Math.abs(s30.at050.far - s60.at050.far) < 25);
    assert.ok(Math.abs(s60.at050.far - s120.at050.far) < 15);
}

// 6. Reduced Motion + Reset cleanup
{
    const ctrl = new RibbonJetController(createDetRng(555));
    ctrl.resetForNewPack(METRICS_DESKTOP, true, false);
    assert.equal(ctrl.bands[0].growth.c > 0, true);
    ctrl.step(makeStepInput({ progress: 0.4, deltaProgress: 0.4, reducedMotion: true }));
    assert.equal(ctrl.animT, 0);
    const uBefore = ctrl.motes.map((m) => m.u);
    ctrl.step(makeStepInput({ dt: 0.05, progress: 0.4, deltaProgress: 0, reducedMotion: true }));
    assert.deepEqual(ctrl.motes.map((m) => m.u), uBefore, 'Motes stop advancing under Reduced Motion');

    // Burst hides immediately under Reduced Motion
    ctrl.step(makeStepInput({ stageState: 'open', progress: 1, justBurst: true, reducedMotion: true }));
    assert.equal(ctrl.shouldRender, false);
    assert.equal(ctrl.glowAlpha, 0);

    // Reset restores clean initial state
    ctrl.resetForNewPack(METRICS_DESKTOP, false, false);
    assert.equal(ctrl.jetDrained, false);
    assert.equal(ctrl.frozenAnchor.frozen, false);
    assert.equal(ctrl.activeBandCount, 0);
}

console.log('ribbon-jet.test.mjs: all assertions passed');
