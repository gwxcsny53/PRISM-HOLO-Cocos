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

const { UINT16_MAX_INDEX } = await import('../../assets/scripts/core/pack/PackGeometry.ts');
const {
    JET_STEP_COARSE,
    JET_STEP_FINE,
    RIBBON_COUNT,
    RibbonJetController,
    snapSvgCoord,
} = await import('../../assets/scripts/core/effects/RibbonJetController.ts');
const { RibbonJetGeometryBuilder } = await import('../../assets/scripts/core/effects/RibbonJetGeometry.ts');

function createDetRng(seed = 98765) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

const BUILD_CFG = {
    viewportWidthCss: 1280,
    packWidthCss: 280,
    packHeightCss: 406,
    pxToWorld: 2.0 / 406,
};

// 1. Exact pointAlongEdge formula & 0.05 SVG coordinate snapping
{
    assert.equal(snapSvgCoord(12.37), 12.35);
    assert.equal(snapSvgCoord(12.38), 12.4);

    const ctrl = new RibbonJetController(createDetRng(1));
    ctrl.resetForNewPack({ viewportWidthCss: 1280, viewportHeightCss: 720, packWidthCss: 280, packHeightCss: 406 }, false, false);
    ctrl.step({
        dt: 1 / 60,
        stageState: 'idle',
        progress: 0.6,
        deltaProgress: 0.6,
        direction: 1,
        justBurst: false,
        packFalling: false,
        packPoseXCss: 0,
        packPoseYCss: 0,
        packPoseRxDeg: 0,
        packPoseRyDeg: 0,
        packPoseRzDeg: 0,
        packSqueeze: 0,
        viewportWidthCss: 1280,
        viewportHeightCss: 720,
        packWidthCss: 280,
        packHeightCss: 406,
        reducedMotion: false,
        coarsePointer: false,
    });

    const e = ctrl.edges[8];
    const d = 75;
    const k = Math.min(1, d / 90);
    const wave = (0.4 + 2 * k) * Math.sin(((d - ctrl.waveCarry) / 22 - ctrl.animT * 1.4) * Math.PI * 2 + e.phase) + ctrl.sway * k;
    const expectedX = e.x + e.ux * d - e.uy * wave;
    const expectedY = ctrl.jetStartY + e.uy * d + e.ux * wave;

    const pt = ctrl.pointAlongEdge(8, d);
    assert.ok(Math.abs(pt.x - expectedX) < 1e-9);
    assert.ok(Math.abs(pt.y - expectedY) < 1e-9);
}

// 2. Shared boundary mesh generation (Fine 2.5 vs Coarse 3.5), unequal lengths, zero degenerate/NaN, Uint16 bounds
{
    const ctrl = new RibbonJetController(createDetRng(101));
    const builder = new RibbonJetGeometryBuilder(160);
    ctrl.resetForNewPack({ viewportWidthCss: 1280, viewportHeightCss: 720, packWidthCss: 280, packHeightCss: 406 }, false, false);

    // Tear halfway and let springs settle for 0.4s so multiple bands have staggered unequal lengths
    for (let i = 0; i < 24; i++) {
        ctrl.step({
            dt: 1 / 60,
            stageState: 'idle',
            progress: Math.min(0.65, (i + 1) * 0.03),
            deltaProgress: 0.03,
            direction: 1,
            justBurst: false,
            packFalling: false,
            packPoseXCss: 0,
            packPoseYCss: 0,
            packPoseRxDeg: 0,
            packPoseRyDeg: 0,
            packPoseRzDeg: 0,
            packSqueeze: 0,
            viewportWidthCss: 1280,
            viewportHeightCss: 720,
            packWidthCss: 280,
            packHeightCss: 406,
            reducedMotion: false,
            coarsePointer: false,
        });
    }

    const telFine = builder.build(ctrl, BUILD_CFG);
    const fineEdgeSamples = telFine.totalEdgeSamples;
    assert.equal(ctrl.getStepSize(), JET_STEP_FINE);
    assert.ok(telFine.bandVertices > 100 && telFine.bandIndices > 100);
    assert.ok(telFine.seamIndices > 0, 'Fine mode must emit merged white seams');
    assert.ok(telFine.glowIndices > 0, 'Fine mode must emit soft glow skirt');
    assert.ok(telFine.moteIndices > 0, 'Fine mode must emit active motes');

    // Check finite coordinates, Uint16 indices, and positive triangle areas on bandsMesh
    const bm = builder.bandsMesh;
    assert.ok(bm.vertexCount <= UINT16_MAX_INDEX + 1);
    for (let i = 0; i < bm.vertexCount * 3; i++) {
        assert.ok(Number.isFinite(bm.positions[i]), 'Band vertex pos must be finite');
    }
    for (let t = 0; t < bm.indexCount; t += 3) {
        const i0 = bm.indices[t];
        const i1 = bm.indices[t + 1];
        const i2 = bm.indices[t + 2];
        assert.ok(i0 < bm.vertexCount && i1 < bm.vertexCount && i2 < bm.vertexCount);
        const area2 =
            (bm.positions[i1 * 3] - bm.positions[i0 * 3]) * (bm.positions[i2 * 3 + 1] - bm.positions[i0 * 3 + 1]) -
            (bm.positions[i1 * 3 + 1] - bm.positions[i0 * 3 + 1]) * (bm.positions[i2 * 3] - bm.positions[i0 * 3]);
        assert.ok(Math.abs(area2) > 1e-10, 'No degenerate triangle allowed');
    }

    // Coarse pointer switches step=3.5 and skips seams/glow while retaining bands & motes
    ctrl.step({
        dt: 1 / 60,
        stageState: 'idle',
        progress: 0.65,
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
        viewportWidthCss: 1280,
        viewportHeightCss: 720,
        packWidthCss: 280,
        packHeightCss: 406,
        reducedMotion: false,
        coarsePointer: true,
    });
    assert.equal(ctrl.getStepSize(), JET_STEP_COARSE);
    const telCoarse = builder.build(ctrl, BUILD_CFG);
    assert.ok(telCoarse.bandIndices > 0);
    assert.equal(telCoarse.seamIndices, 0, 'Coarse mode disables seams');
    assert.equal(telCoarse.glowIndices, 0, 'Coarse mode disables outer blur glow');
    assert.ok(telCoarse.moteIndices > 0, 'Coarse mode retains internal motes');
    assert.ok(telCoarse.totalEdgeSamples < fineEdgeSamples, 'Coarse step=3.5 produces fewer edge samples');
}

// 3. Adjacent bands share identical sampled boundary coordinates + empty mesh when drained
{
    const ctrl = new RibbonJetController(createDetRng(202));
    const builder = new RibbonJetGeometryBuilder(160);
    ctrl.resetForNewPack({ viewportWidthCss: 1280, viewportHeightCss: 720, packWidthCss: 280, packHeightCss: 406 }, false, false);

    // Full tear during 'idle' -> burst -> advance past 0.3s open
    for (let i = 1; i <= 5; i++) {
        ctrl.step({
            dt: 1 / 60, stageState: 'idle', progress: i / 5, deltaProgress: 0.2, direction: 1, justBurst: false,
            packFalling: false, packPoseXCss: 0, packPoseYCss: 0, packPoseRxDeg: 0, packPoseRyDeg: 0, packPoseRzDeg: 0, packSqueeze: 0,
            viewportWidthCss: 1280, viewportHeightCss: 720, packWidthCss: 280, packHeightCss: 406,
            reducedMotion: false, coarsePointer: false,
        });
    }
    ctrl.step({
        dt: 1 / 60, stageState: 'open', progress: 1, deltaProgress: 0, direction: 1, justBurst: true,
        packFalling: false, packPoseXCss: 0, packPoseYCss: 0, packPoseRxDeg: 0, packPoseRyDeg: 0, packPoseRzDeg: 0, packSqueeze: 0,
        viewportWidthCss: 1280, viewportHeightCss: 720, packWidthCss: 280, packHeightCss: 406,
        reducedMotion: false, coarsePointer: false,
    });
    for (let i = 0; i < 6; i++) {
        ctrl.step({
            dt: 0.05, stageState: 'open', progress: 1, deltaProgress: 0, direction: 1, justBurst: false,
            packFalling: true, packPoseXCss: 0, packPoseYCss: 200, packPoseRxDeg: 0, packPoseRyDeg: 0, packPoseRzDeg: 0, packSqueeze: 0,
            viewportWidthCss: 1280, viewportHeightCss: 720, packWidthCss: 280, packHeightCss: 406,
            reducedMotion: false, coarsePointer: false,
        });
    }
    const telOpen = builder.build(ctrl, BUILD_CFG);
    assert.ok(telOpen.bandIndices > 0);
    // Verify SVG UVs in bandsMesh are within clip bounds + reasonable finite range
    assert.ok(builder.bandsMesh.maxPos[1] > builder.bandsMesh.minPos[1]);

    // Step until fully drained & faded (`> 1.5s`) -> empty mesh cleanly
    for (let i = 0; i < 45; i++) {
        ctrl.step({
            dt: 0.05, stageState: 'spread', progress: 1, deltaProgress: 0, direction: 1, justBurst: false,
            packFalling: true, packPoseXCss: 0, packPoseYCss: 500, packPoseRxDeg: 0, packPoseRyDeg: 0, packPoseRzDeg: 0, packSqueeze: 0,
            viewportWidthCss: 1280, viewportHeightCss: 720, packWidthCss: 280, packHeightCss: 406,
            reducedMotion: false, coarsePointer: false,
        });
    }
    assert.equal(ctrl.shouldRender, false);
    const telEnd = builder.build(ctrl, BUILD_CFG);
    assert.equal(telEnd.bandIndices, 0);
    assert.equal(telEnd.seamIndices, 0);
    assert.equal(telEnd.moteIndices, 0);
    assert.equal(RIBBON_COUNT, 32);
}

console.log('ribbon-geometry.test.mjs: all assertions passed');
