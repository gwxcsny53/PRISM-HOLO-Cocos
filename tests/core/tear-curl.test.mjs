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

const {
    DEFAULT_PACK_DIMENSIONS,
    assertUint16MeshBounds,
} = await import('../../assets/scripts/core/pack/PackGeometry.ts');
const { PackMotionController } = await import('../../assets/scripts/core/pack/PackMotionController.ts');
const {
    computeTearCurlState,
    evalCssHingeChainPoint,
    mat4TransformPoint,
} = await import('../../assets/scripts/core/pack/TearCurlController.ts');
const {
    generateTearLine,
    steerRemainingTear,
} = await import('../../assets/scripts/core/pack/TearGeometry.ts');
const {
    buildTearBodyMeshes,
    buildTearMeshBundle,
    buildTearStripSlice,
} = await import('../../assets/scripts/core/pack/TearMeshBuilder.ts');
const {
    ORIG_PACK_HEIGHT_PX,
    TearSequenceController,
} = await import('../../assets/scripts/core/pack/TearSequenceController.ts');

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

function triangleArea(ax, ay, az, bx, by, bz, cx, cy, cz) {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    return 0.5 * Math.hypot(nx, ny, nz);
}

function totalMeshArea(mesh) {
    let area = 0;
    for (let i = 0; i < mesh.indices.length; i += 3) {
        const i0 = mesh.indices[i] * 3;
        const i1 = mesh.indices[i + 1] * 3;
        const i2 = mesh.indices[i + 2] * 3;
        area += triangleArea(
            mesh.positions[i0], mesh.positions[i0 + 1], mesh.positions[i0 + 2],
            mesh.positions[i1], mesh.positions[i1 + 1], mesh.positions[i1 + 2],
            mesh.positions[i2], mesh.positions[i2 + 1], mesh.positions[i2 + 2],
        );
    }
    return area;
}

function assertFiniteMesh(name, mesh) {
    assert.ok(mesh.positions.length % 3 === 0, `${name} pos len`);
    assert.equal(mesh.positions.length, mesh.normals.length, `${name} norm len`);
    assert.equal((mesh.positions.length / 3) * 2, mesh.uvs.length, `${name} uv len`);
    for (let i = 0; i < mesh.positions.length; i++) {
        assert.ok(Number.isFinite(mesh.positions[i]), `${name} non-finite pos`);
        assert.ok(Number.isFinite(mesh.normals[i]), `${name} non-finite norm`);
    }
    for (let i = 0; i < mesh.uvs.length; i++) {
        assert.ok(Number.isFinite(mesh.uvs[i]), `${name} non-finite uv`);
    }
    assertUint16MeshBounds(mesh.positions.length / 3, mesh.indices, name);
}

const dims = DEFAULT_PACK_DIMENSIONS;

// 1. Curl algorithm coverage: 8/12 slices, LTR/RTL, 0 / tiny / key progresses, boundary continuity
{
    const contour = generateTearLine(mulberry32(101));
    for (const sliceCount of [8, 12]) {
        for (const dir of [1, -1]) {
            const p0 = computeTearCurlState({
                contour, progress: 0, progressVelocity: 0, direction: dir, clockSec: 0, sliceCount, dims,
            });
            assert.equal(p0.slices.length, sliceCount);
            assert.ok(p0.slices.every((s) => !s.visible && !s.locked), 'p=0 must hide and unlock all slices');

            for (const p of [0.005, 0.25, 0.5, 0.75, 0.99, 1.0]) {
                const st = computeTearCurlState({
                    contour, progress: p, progressVelocity: 0.4, direction: dir, clockSec: 1.25, sliceCount, dims,
                });
                const vis = st.slices.filter((s) => s.visible);
                assert.ok(vis.length >= 1, `Expected visible slices for p=${p}, dir=${dir}, N=${sliceCount}`);
                for (const s of vis) {
                    assert.ok(s.frontShade >= 0 && s.frontShade <= 0.5, `frontShade out of range: ${s.frontShade}`);
                    assert.ok(s.backShade >= 0 && s.backShade <= 0.34, `backShade out of range: ${s.backShade}`);
                    assert.ok(s.matrix.every(Number.isFinite), 'non-finite matrix');
                    assert.ok(s.position.every(Number.isFinite), 'non-finite position');
                    assert.ok(s.rotation.every(Number.isFinite), 'non-finite rotation');
                }
                if (p === 1.0) {
                    assert.equal(vis.length, sliceCount);
                    assert.ok(vis.every((s) => s.locked), 'All slices should lock at p=1');
                }
            }
        }
    }

    // Boundary continuity around active-slice switch (`tipX` crossing 50%)
    const justBefore = computeTearCurlState({
        contour, progress: 0.499, progressVelocity: 0, direction: 1, clockSec: 0, sliceCount: 12, dims,
    });
    const justAfter = computeTearCurlState({
        contour, progress: 0.501, progressVelocity: 0, direction: 1, clockSec: 0, sliceCount: 12, dims,
    });
    assert.ok(Math.hypot(justBefore.tipLocalPos[0] - justAfter.tipLocalPos[0], justBefore.tipLocalPos[1] - justAfter.tipLocalPos[1]) < 0.01);
    const tipSliceBefore = justBefore.slices[justBefore.activeSlice];
    const prevTrailing = justAfter.slices[justBefore.activeSlice];
    assert.ok(Math.abs(tipSliceBefore.degY - prevTrailing.degY) < 2.5, 'Trailing slice should stay smooth across boundary');
}

// 2. curlTightness & velocity flutter sensitivity
{
    const cLoose = generateTearLine(mulberry32(7));
    cLoose.curlTightness = 0.7;
    const cTight = generateTearLine(mulberry32(7));
    cTight.curlTightness = 1.38;

    const sLoose = computeTearCurlState({ contour: cLoose, progress: 0.6, progressVelocity: 0, direction: 1, clockSec: 0.3, sliceCount: 12, dims });
    const sTight = computeTearCurlState({ contour: cTight, progress: 0.6, progressVelocity: 0, direction: 1, clockSec: 0.3, sliceCount: 12, dims });
    assert.ok(sTight.curlBaseDeg > sLoose.curlBaseDeg * 1.9);

    const noFlutter = computeTearCurlState({ contour: cTight, progress: 0.6, progressVelocity: 0, direction: 1, clockSec: 0.4, sliceCount: 12, dims });
    const highFlutter = computeTearCurlState({ contour: cTight, progress: 0.6, progressVelocity: 4.0, direction: 1, clockSec: 0.4, sliceCount: 12, dims });
    assert.equal(noFlutter.flutterDeg, 0);
    assert.equal(highFlutter.flutterDeg, 1.6);
    assert.notEqual(noFlutter.slices[0].degY, highFlutter.slices[0].degY);
}

// 3. CSS3D vs Cocos cumulative hinge matrix equivalence + hinge invariance + LTR/RTL curl direction
{
    const contour = generateTearLine(mulberry32(42));
    contour.curlTightness = 1.25;

    for (const dir of [1, -1]) {
        const input = {
            contour,
            progress: 0.72,
            progressVelocity: 1.8,
            direction: dir,
            clockSec: 0.55,
            sliceCount: 12,
            dims,
            motionScale: 1,
        };
        const curlState = computeTearCurlState(input);
        const testPts = [
            [-dims.width * 0.45, dims.height * 0.45, 0],
            [0, dims.height * 0.40, 0.02],
            [dims.width * 0.45, dims.height * 0.42, -0.01],
        ];
        for (const s of curlState.slices) {
            if (!s.visible) continue;
            for (const pt of testPts) {
                const pCocos = mat4TransformPoint(s.matrix, pt);
                const pCssRef = evalCssHingeChainPoint(pt, s.index, input);
                const err = Math.hypot(pCocos[0] - pCssRef[0], pCocos[1] - pCssRef[1], pCocos[2] - pCssRef[2]);
                assert.ok(err < 1e-4, `CSS vs Cocos matrix mismatch (dir=${dir}, slice=${s.index}): err=${err}`);
            }
        }

        // Hinge invariance on active slice: transforming hinge point (hingeX, +H/2, 0) keeps it stationary!
        const activePose = curlState.slices[curlState.activeSlice];
        const hingePt = [activePose.hingeX, dims.height * 0.5, 0];
        const movedHinge = mat4TransformPoint(activePose.matrix, hingePt);
        const hingeErr = Math.hypot(movedHinge[0] - hingePt[0], movedHinge[1] - hingePt[1], movedHinge[2] - hingePt[2]);
        assert.ok(hingeErr < 1e-5, `Active hinge moved unexpectedly: err=${hingeErr}`);

        // Sign & curl direction check: torn outer tip must curl toward viewer (+Z) and slightly up (+Y)
        const outerSliceIdx = dir > 0 ? 0 : 11;
        const outerPtX = dir > 0 ? -dims.width * 0.48 : dims.width * 0.48;
        const outerTransformed = mat4TransformPoint(curlState.slices[outerSliceIdx].matrix, [outerPtX, dims.height * 0.42, 0]);
        assert.ok(outerTransformed[2] > 0.05, `Expected outer torn tip to curl forward (+Z), got z=${outerTransformed[2]}`);
        assert.ok(outerTransformed[1] > dims.height * 0.42, `Expected positive curl lift (+Y), got y=${outerTransformed[1]}`);
    }
}

// 4. Flat slice parity, lining normal flip, Uint16 guard, and in-place contour revision dirty tracking
{
    const contour = generateTearLine(mulberry32(88));
    const revBefore = contour.revision;
    steerRemainingTear(contour, 0.1, 0.3, 1);
    assert.equal(contour.revision, revBefore + 1, 'steerRemainingTear must increment contour.revision');

    const fullBundle = buildTearMeshBundle(contour, 0.75, 1, dims);
    const bodyOnly = buildTearBodyMeshes(contour, 0.75, 1, dims);
    assert.equal(bodyOnly.bodyFront.indices.length, fullBundle.bodyFront.indices.length);
    assert.equal(bodyOnly.bodyBack.indices.length, fullBundle.bodyBack.indices.length);

    let flatFrontArea = 0;
    for (let k = 0; k < 12; k++) {
        const sl = buildTearStripSlice(contour, 0.75, 1, k / 12, (k + 1) / 12, dims);
        assertFiniteMesh(`sl-${k}-front`, sl.front);
        assertFiniteMesh(`sl-${k}-lining`, sl.lining);
        assertFiniteMesh(`sl-${k}-lip`, sl.lip);
        flatFrontArea += totalMeshArea(sl.front);
        // Verify front faces +Z while lining faces -Z when flat
        for (let i = 2; i < sl.front.normals.length; i += 3) {
            assert.ok(sl.front.normals[i] > 0.5);
        }
        for (let i = 2; i < sl.lining.normals.length; i += 3) {
            assert.ok(sl.lining.normals[i] < -0.5);
        }
    }
    const stripArea = totalMeshArea(fullBundle.stripFront);
    assert.ok(Math.abs(flatFrontArea - stripArea) < 1e-3);

    // Adjacent slice seamOverlap=0.0025 covers both boundaries cleanly without NaN
    const overlapSlice = buildTearStripSlice(contour, 0.75, 1, 2 / 12, 3 / 12, dims, { seamOverlap: 0.0025 });
    assert.ok(overlapSlice.front.maxPos[0] - overlapSlice.front.minPos[0] > (dims.width / 12));

    // Uint16 index overflow guard throws cleanly
    assert.throws(() => assertUint16MeshBounds(65537, [0, 1, 2], 'TooManyVerts'), RangeError);
    assert.throws(() => assertUint16MeshBounds(100, [0, 1, 65536], 'TooLargeIndex'), RangeError);
}

// 5. Slice lock progression & rewind unlock state verification
{
    const contour = generateTearLine(mulberry32(99));
    const s30 = computeTearCurlState({ contour, progress: 0.30, progressVelocity: 0, direction: 1, clockSec: 0, sliceCount: 12, dims });
    const s60 = computeTearCurlState({ contour, progress: 0.60, progressVelocity: 0, direction: 1, clockSec: 0, sliceCount: 12, dims });
    const s20 = computeTearCurlState({ contour, progress: 0.20, progressVelocity: 0, direction: 1, clockSec: 0, sliceCount: 12, dims });

    // Slices 0,1,2 are locked at p=0.30 (since 3/12 = 0.25 < 0.30); slice 3 is partial (unlocked)
    assert.equal(s30.slices[2].locked, true);
    assert.equal(s30.slices[3].locked, false);
    // At p=0.60, slice 2 stays identical [2/12, 3/12] and locked; slice 3 becomes locked
    assert.equal(s60.slices[2].loU, s30.slices[2].loU);
    assert.equal(s60.slices[2].hiU, s30.slices[2].hiU);
    assert.equal(s60.slices[3].locked, true);
    // Rewinding back to p=0.20 unlocks slice 2 (since tipU=0.20 < 3/12) and hides slice 3
    assert.equal(s20.slices[2].locked, false);
    assert.equal(s20.slices[3].visible, false);
}

// 6. Fly-off, pack recoil/fall, one-shot callback, reset abort, fps consistency, and reducedMotion
{
    const contour = generateTearLine(mulberry32(12));
    let cbCount = 0;
    const seq = new TearSequenceController(mulberry32(12), () => { cbCount++; });
    const motion = new PackMotionController(mulberry32(12));
    seq.setDirection(1);
    seq.setProgress(0.9, true);
    seq.setPullState(true, 16, -24);
    const preFrame = seq.step(1 / 60, contour, dims, false, false);
    assert.ok(preFrame.stripVisible && preFrame.packVisible);

    // One-shot burst
    assert.equal(seq.triggerFinish(false, 720), true);
    assert.equal(seq.triggerFinish(false, 720), false, 'triggerFinish must fire only once per pack');
    assert.equal(cbCount, 1);

    const initFlight = seq.getFlightState();
    assert.equal(initFlight.vxCss, 245);
    assert.equal(initFlight.vyCss, -1880);
    assert.equal(initFlight.vrzDeg, 520);
    assert.equal(initFlight.vrxDeg, -320);

    motion.enterBurstRecoil(1, dims.height / ORIG_PACK_HEIGHT_PX);
    assert.ok(motion.packPose.y.v < 0, 'Burst recoil should kick pack downward (-Y in Cocos)');

    // Step across 0.2s -> strip flies upward (+Y) and right (+X), pack starts falling after 0.02s
    let st = null;
    for (let i = 0; i < 12; i++) {
        st = seq.step(1 / 60, contour, dims, false, i === 0);
    }
    assert.ok(st.stripPosition[0] > 0.1, `Expected strip +X flight, got ${st.stripPosition[0]}`);
    assert.ok(st.stripPosition[1] > 0.5, `Expected strip +Y upward arc, got ${st.stripPosition[1]}`);
    assert.ok(st.packFallOffsetY < -0.1, `Expected empty pouch fall (-Y), got ${st.packFallOffsetY}`);
    assert.equal(st.isFlying, true);

    // Advance past 1.6s -> strip hides cleanly & bag hides after passing viewport
    for (let i = 0; i < 120; i++) {
        st = seq.step(1 / 60, contour, dims, false, false);
    }
    assert.equal(st.stripVisible, false, 'Strip must hide after 1.6s');
    assert.equal(st.packVisible, false, 'Pack must hide after falling out of viewport');

    // Reset aborts any active flight cleanly
    seq.setProgress(0.5, true);
    seq.triggerFinish(false, 720);
    seq.step(0.1, contour, dims, false, true);
    seq.reset();
    const afterReset = seq.step(1 / 60, contour, dims, false, false);
    assert.equal(afterReset.isFlying, false);
    assert.equal(afterReset.isBurstActive, false);
    assert.equal(afterReset.packVisible, true);
    assert.equal(afterReset.progress, 0);

    // 30 / 60 / 120 fps time-scale consistency over 0.4s
    const simPosAtFps = (fps) => {
        const s = new TearSequenceController(mulberry32(1));
        s.triggerFinish(false, 720);
        const steps = Math.round(0.4 * fps);
        let out;
        for (let i = 0; i < steps; i++) out = s.step(1 / fps, contour, dims, false, i === 0);
        return out;
    };
    const f30 = simPosAtFps(30);
    const f60 = simPosAtFps(60);
    const f120 = simPosAtFps(120);
    assert.ok(Math.abs(f30.stripPosition[0] - f120.stripPosition[0]) < 1e-4);
    assert.ok(Math.abs(f30.stripPosition[1] - f120.stripPosition[1]) < 0.08, 'Strip Y flight must stay close across 30/60/120fps');
    assert.ok(Math.abs(f60.packFallOffsetY - f120.packFallOffsetY) < 0.05);

    // Reduced Motion: immediate hide without flight
    const seqRm = new TearSequenceController(mulberry32(2));
    assert.equal(seqRm.triggerFinish(true, 720), true);
    const rmState = seqRm.step(1 / 60, contour, dims, true, false);
    assert.equal(rmState.isFlying, false);
    assert.equal(rmState.packVisible, false);
    assert.equal(rmState.stripVisible, false);
}

console.log('tear-curl.test.mjs: ALL TESTS PASSED');
