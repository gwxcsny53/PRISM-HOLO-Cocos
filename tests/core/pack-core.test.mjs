import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier.startsWith('./') && !specifier.endsWith('.ts') && context.parentURL?.includes('/assets/scripts/core/')) {
            return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
    },
});

const { SpringValue, stepSprings } = await import('../../assets/scripts/core/pack/SpringValue.ts');
const { PACK_THEMES, GOD_PACK_THEME, hexToRgb01 } = await import('../../assets/scripts/core/pack/PackThemeData.ts');
const {
    DEFAULT_PACK_DIMENSIONS,
    buildFrontMesh,
    buildBackMesh,
    buildSideGussetMesh,
    getPouchHorizontalBounds,
} = await import('../../assets/scripts/core/pack/PackGeometry.ts');
const { PackMotionController } = await import('../../assets/scripts/core/pack/PackMotionController.ts');

// 1. Purity check: core modules must never reference cc, DOM, or window
const coreDir = path.resolve('assets/scripts/core/pack');
for (const file of fs.readdirSync(coreDir)) {
    if (!file.endsWith('.ts')) continue;
    const rawContent = fs.readFileSync(path.join(coreDir, file), 'utf8');
    const content = rawContent.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.equal(/\bfrom\s+['"]cc['"]/.test(content), false, `${file} must not import cc`);
    assert.equal(/\b(window|document)\b/.test(content), false, `${file} must not reference DOM/window`);
}

// 2. SpringValue convergence, bounce overshoot, NaN guard, and frame-rate stability
{
    const s = new SpringValue(0, 0.7, 0.28);
    s.to = 1;
    let maxVal = 0;
    for (let i = 0; i < 300; i++) {
        stepSprings([s], 1 / 60);
        assert.equal(Number.isFinite(s.x) && Number.isFinite(s.v), true, 'Spring must stay finite');
        if (s.x > maxVal) maxVal = s.x;
    }
    assert.ok(maxVal > 1.02 && maxVal < 1.1, `Expected bounce in (1.02, 1.1) for bounce=0.28, got ${maxVal}`);
    assert.ok(Math.abs(s.x - 1) < 1e-3, `Expected convergence near 1, got ${s.x}`);
    assert.ok(Math.abs(s.v) < 1e-3, `Expected velocity near 0, got ${s.v}`);

    // Frame-rate stability: compare 30fps, 60fps, 120fps over 0.5s
    const simulate = (dt) => {
        const sp = new SpringValue(-200, 0.7, 0.28);
        sp.to = 0;
        const steps = Math.round(0.5 / dt);
        for (let i = 0; i < steps; i++) stepSprings([sp], dt);
        return sp.x;
    };
    const x30 = simulate(1 / 30);
    const x60 = simulate(1 / 60);
    const x120 = simulate(1 / 120);
    assert.ok(Math.abs(x30 - x60) < 0.05, `30fps vs 60fps drift too large: ${x30} vs ${x60}`);
    assert.ok(Math.abs(x60 - x120) < 0.05, `60fps vs 120fps drift too large: ${x60} vs ${x120}`);

    // Large dt clamp check (dt = 0.2s clamped to 0.05s)
    const big = new SpringValue(10, 0.5, 0.2);
    big.to = 0;
    const clamped = stepSprings([big], 0.2);
    assert.equal(clamped, 0.05);
    assert.equal(Number.isFinite(big.x), true);
}

// 3. Theme data parity
assert.equal(PACK_THEMES.length, 6);
assert.deepEqual(
    PACK_THEMES.map((t) => t.code),
    ['CBL-01', 'CRM-02', 'VLT-03', 'EMR-04', 'OBS-05', 'RSE-06'],
);
assert.equal(GOD_PACK_THEME.code, 'OMNI');
const [r, g, b] = hexToRgb01('#1e38dc');
assert.ok(Math.abs(r - 0x1e / 255) < 1e-6 && Math.abs(g - 0x38 / 255) < 1e-6 && Math.abs(b - 0xdc / 255) < 1e-6);

// 4. PackGeometry validation
{
    const dims = DEFAULT_PACK_DIMENSIONS;
    assert.ok(Math.abs(dims.width / dims.height - 0.69) < 1e-6, 'Aspect ratio must be 0.69:1');

    // Notch indent at v=0.114
    const [uL, uR] = getPouchHorizontalBounds(dims.notchV, dims);
    assert.ok(Math.abs(uL - 0.047) < 1e-3 && Math.abs(uR - 0.953) < 1e-3);

    const meshes = [
        ['front', buildFrontMesh(dims)],
        ['back', buildBackMesh(dims)],
        ['sides', buildSideGussetMesh(dims)],
    ];

    for (const [name, mesh] of meshes) {
        const vCount = mesh.positions.length / 3;
        assert.ok(vCount > 100, `${name} should have rich procedural vertices, got ${vCount}`);
        assert.equal(mesh.normals.length, mesh.positions.length);
        assert.equal(mesh.uvs.length, vCount * 2);
        assert.equal(mesh.indices.length % 3, 0);

        for (const val of mesh.positions) assert.ok(Number.isFinite(val), `${name} position finite`);
        for (const val of mesh.normals) assert.ok(Number.isFinite(val), `${name} normal finite`);
        for (const val of mesh.uvs) assert.ok(Number.isFinite(val) && val >= -1e-5 && val <= 1 + 1e-5, `${name} uv in [0,1]: ${val}`);
        for (const idx of mesh.indices) assert.ok(idx >= 0 && idx < vCount, `${name} index in bounds`);
    }

    // Back center fin extends further in -Z than base body
    const back = buildBackMesh(dims);
    assert.ok(back.minPos[2] < -dims.depth * 0.5, 'Back mesh must include raised center fin');

    // GEO-04 helper: compute geometric triangle normal & area
    const triInfo = (mesh, triIdx) => {
        const i0 = mesh.indices[triIdx * 3] * 3;
        const i1 = mesh.indices[triIdx * 3 + 1] * 3;
        const i2 = mesh.indices[triIdx * 3 + 2] * 3;
        const ax = mesh.positions[i0], ay = mesh.positions[i0 + 1], az = mesh.positions[i0 + 2];
        const bx = mesh.positions[i1] - ax, by = mesh.positions[i1 + 1] - ay, bz = mesh.positions[i1 + 2] - az;
        const cx = mesh.positions[i2] - ax, cy = mesh.positions[i2 + 1] - ay, cz = mesh.positions[i2 + 2] - az;
        const nx = by * cz - bz * cy;
        const ny = bz * cx - bx * cz;
        const nz = bx * cy - by * cx;
        const len = Math.hypot(nx, ny, nz);
        const centroid = [
            (mesh.positions[i0] + mesh.positions[i1] + mesh.positions[i2]) / 3,
            (mesh.positions[i0 + 1] + mesh.positions[i1 + 1] + mesh.positions[i2 + 1]) / 3,
            (mesh.positions[i0 + 2] + mesh.positions[i1 + 2] + mesh.positions[i2 + 2]) / 3,
        ];
        return { nx, ny, nz, area: 0.5 * len, centroid };
    };

    const front = buildFrontMesh(dims);
    const sides = buildSideGussetMesh(dims);

    // 4a. Zero-area triangle & winding/outward-normal checks
    for (const [name, mesh] of [['front', front], ['back', back], ['sides', sides]]) {
        const triCount = mesh.indices.length / 3;
        assert.ok(triCount > 0, `${name} must have triangles`);
        for (let t = 0; t < triCount; t++) {
            const info = triInfo(mesh, t);
            assert.ok(info.area > 1e-9, `${name} tri ${t} must not be zero-area (area=${info.area})`);
            if (name === 'front') {
                assert.ok(info.nz > 0, `Front tri ${t} normal must point +Z, got nz=${info.nz}`);
            } else if (name === 'back') {
                const isTopCap = Math.abs(info.centroid[1] - (0.5 - 0.02) * dims.height) < 1e-4 && Math.abs(info.nz) < 1e-6;
                const isBotCap = Math.abs(info.centroid[1] - (0.5 - 0.98) * dims.height) < 1e-4 && Math.abs(info.nz) < 1e-6;
                if (isTopCap) {
                    assert.ok(info.ny > 0, `Back fin top cap must point +Y, got ny=${info.ny}`);
                } else if (isBotCap) {
                    assert.ok(info.ny < 0, `Back fin bottom cap must point -Y, got ny=${info.ny}`);
                } else {
                    assert.ok(info.nz < 0, `Back tri ${t} normal must point -Z, got nz=${info.nz}`);
                }
            } else {
                // Side gussets & top/bottom sawtooth seal caps
                const toothV = ((dims.width / dims.toothCount) * 0.5) / dims.height;
                const topCapMinY = (0.5 - toothV) * dims.height - 1e-5;
                const botCapMaxY = (0.5 - (1 - toothV)) * dims.height + 1e-5;
                if (info.centroid[1] >= topCapMinY) {
                    assert.ok(info.ny > 0, `Top seal cap tri ${t} must point +Y, got ny=${info.ny}`);
                } else if (info.centroid[1] <= botCapMaxY) {
                    assert.ok(info.ny < 0, `Bottom seal cap tri ${t} must point -Y, got ny=${info.ny}`);
                } else if (info.centroid[0] < 0) {
                    assert.ok(info.nx < 0, `Left gusset tri ${t} must point -X, got nx=${info.nx}`);
                } else {
                    assert.ok(info.nx > 0, `Right gusset tri ${t} must point +X, got nx=${info.nx}`);
                }
            }
        }
    }

    // 4b. Front/Back <-> Side boundary seam consistency & Top/Bottom sawtooth seal closure
    const collectVertices = (mesh) => {
        const pts = [];
        for (let i = 0; i < mesh.positions.length; i += 3) {
            pts.push([mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2], mesh.uvs[(i / 3) * 2], mesh.uvs[(i / 3) * 2 + 1]]);
        }
        return pts;
    };
    const hasMatchingPos = (pts, x, y, z) =>
        pts.some((p) => Math.abs(p[0] - x) < 1e-5 && Math.abs(p[1] - y) < 1e-5 && Math.abs(p[2] - z) < 1e-5);

    const frontPts = collectVertices(front);
    const backPts = collectVertices(back);
    const sidePts = collectVertices(sides);
    const toothV = ((dims.width / dims.toothCount) * 0.5) / dims.height;
    const cols = dims.toothCount * 2;
    const rowStride = cols + 1;
    const frontRowCount = frontPts.length / rowStride;

    // Every left/right body edge vertex on Front & Back (between toothV and 1-toothV) must exist on Sides
    for (let r = 0; r < frontRowCount; r++) {
        const fL = frontPts[r * rowStride];
        const fR = frontPts[r * rowStride + cols];
        const bL = backPts[r * rowStride];
        const bR = backPts[r * rowStride + cols];
        if (fL[4] >= toothV - 1e-5 && fL[4] <= 1 - toothV + 1e-5) {
            assert.ok(hasMatchingPos(sidePts, fL[0], fL[1], fL[2]), `Front left seam missing on Sides at v=${fL[4]}`);
            assert.ok(hasMatchingPos(sidePts, fR[0], fR[1], fR[2]), `Front right seam missing on Sides at v=${fR[4]}`);
            assert.ok(hasMatchingPos(sidePts, bL[0], bL[1], bL[2]), `Back left seam missing on Sides at v=${bL[4]}`);
            assert.ok(hasMatchingPos(sidePts, bR[0], bR[1], bR[2]), `Back right seam missing on Sides at v=${bR[4]}`);
        }
    }

    // Top & bottom sawtooth seal closure: every perimeter vertex on Front/Back row 0 & last row exists on Sides
    for (let c = 0; c <= cols; c++) {
        const ft = frontPts[c];
        const bt = backPts[c];
        const fb = frontPts[(frontRowCount - 1) * rowStride + c];
        const bb = backPts[(frontRowCount - 1) * rowStride + c];
        assert.ok(hasMatchingPos(sidePts, ft[0], ft[1], ft[2]), `Top sawtooth front col ${c} missing on Sides`);
        assert.ok(hasMatchingPos(sidePts, bt[0], bt[1], bt[2]), `Top sawtooth back col ${c} missing on Sides`);
        assert.ok(hasMatchingPos(sidePts, fb[0], fb[1], fb[2]), `Bottom sawtooth front col ${c} missing on Sides`);
        assert.ok(hasMatchingPos(sidePts, bb[0], bb[1], bb[2]), `Bottom sawtooth back col ${c} missing on Sides`);
    }

    // 4c. Front/Back UV mirroring at matching physical (x, y)
    for (let i = 0; i < frontPts.length; i++) {
        const fp = frontPts[i];
        const bp = backPts[i];
        assert.ok(Math.abs(fp[0] - bp[0]) < 1e-6 && Math.abs(fp[1] - bp[1]) < 1e-6, 'Grid (x, y) mismatch');
        assert.ok(Math.abs(fp[3] + bp[3] - 1) < 1e-6, `UV U mirror failed: ${fp[3]} + ${bp[3]} != 1`);
        assert.ok(Math.abs(fp[4] - bp[4]) < 1e-6, `UV V mismatch: ${fp[4]} vs ${bp[4]}`);
    }

    // 4d. vRange clipping consistency across Front, Back (including fin), and Sides
    for (const range of [[0.2, 0.8], [0.0, 0.15]]) {
        const [rMin, rMax] = range;
        const yMax = (0.5 - rMin) * dims.height + 1e-5;
        const yMin = (0.5 - rMax) * dims.height - 1e-5;
        for (const [name, m] of [
            ['front-clip', buildFrontMesh(dims, { vRange: range })],
            ['back-clip', buildBackMesh(dims, { vRange: range })],
            ['sides-clip', buildSideGussetMesh(dims, { vRange: range })],
        ]) {
            assert.ok(m.indices.length > 0, `${name} should produce triangles`);
            assert.ok(m.minPos[1] >= yMin && m.maxPos[1] <= yMax, `${name} exceeded Y bounds for vRange=${range}: [${m.minPos[1]}, ${m.maxPos[1]}] vs [${yMin}, ${yMax}]`);
            for (let t = 0; t < m.indices.length / 3; t++) {
                assert.ok(triInfo(m, t).area > 1e-9, `${name} tri ${t} must be non-degenerate`);
            }
            for (let i = 1; i < m.uvs.length; i += 2) {
                assert.ok(m.uvs[i] >= rMin - 1e-5 && m.uvs[i] <= rMax + 1e-5, `${name} uv.v=${m.uvs[i]} outside [${rMin}, ${rMax}]`);
            }
        }
    }
}

// 5. PackMotionController state machine, tilt bounds, shader uniforms, and reduced motion
{
    let seed = 0.25;
    const ctrl = new PackMotionController(() => seed);
    ctrl.triggerIntro(false);
    assert.equal(ctrl.getStageState(), 'enter');

    const neutralPtr = { nx: 0, ny: 0, relX: 0, relY: 0, inside: false };
    for (let i = 0; i < 50; i++) {
        ctrl.update(0.016, neutralPtr, 'interactive', false);
    }
    assert.equal(ctrl.getStageState(), 'enter'); // 800ms < 900ms
    for (let i = 0; i < 10; i++) {
        ctrl.update(0.016, neutralPtr, 'interactive', false);
    }
    assert.equal(ctrl.getStageState(), 'idle'); // > 900ms

    // Max pointer tilt check (right-top corner)
    let state;
    for (let i = 0; i < 180; i++) {
        state = ctrl.update(1 / 60, { nx: 1, ny: -1, relX: 1, relY: -1, inside: true }, 'interactive', false);
    }
    assert.ok(Math.abs(state.eulerDeg[1] - 22) < 0.2, `Expected ry ~ 22, got ${state.eulerDeg[1]}`);
    assert.ok(Math.abs(state.eulerDeg[0] - -16) < 0.2, `Expected rx ~ -16, got ${state.eulerDeg[0]}`);
    assert.ok(state.shader.glintX >= -1.5 && state.shader.glintX <= 3);
    assert.ok(state.shader.glintOpacity >= 0.45 && state.shader.glintOpacity <= 1);
    assert.ok(state.shader.shinePosition >= 20 && state.shader.shinePosition <= 80);
    assert.ok(state.shader.shineOpacity >= 0.5 && state.shader.shineOpacity <= 1);
    assert.ok(state.shader.hueShift >= -22 && state.shader.hueShift <= 22);

    // Pupil UV bounds and pointer-leave recenter check
    const maxPupil = Math.hypot(state.pupilOffset[0], state.pupilOffset[1]);
    assert.ok(maxPupil > 0.035 && maxPupil <= 0.045, `Expected pupil UV magnitude in (0.035, 0.045], got ${maxPupil}`);
    for (let i = 0; i < 120; i++) {
        state = ctrl.update(1 / 60, neutralPtr, 'interactive', false);
    }
    assert.ok(Math.hypot(state.pupilOffset[0], state.pupilOffset[1]) < 1e-3, 'Expected pupil recenter on pointer leave');

    // Continuous 5+ natural blinks verification (2.2..5.4s interval, 165ms duration, 1 -> <=0.12 -> 1)
    let blinkCount = 0;
    let inBlink = false;
    let minEyeScale = 1;
    for (let i = 0; i < 1500; i++) {
        const s = ctrl.update(1 / 60, neutralPtr, 'interactive', false);
        if (s.eyeScaleY < 0.99) {
            inBlink = true;
            if (s.eyeScaleY < minEyeScale) minEyeScale = s.eyeScaleY;
        } else if (inBlink) {
            assert.ok(minEyeScale <= 0.14, `Expected blink closure <= 0.14, got ${minEyeScale}`);
            blinkCount++;
            inBlink = false;
            minEyeScale = 1;
        }
    }
    assert.ok(blinkCount >= 5, `Expected >= 5 natural blinks in 25s, got ${blinkCount}`);

    // Reduced motion immediate settle
    ctrl.triggerIntro(true);
    assert.equal(ctrl.getStageState(), 'idle');
    const rmState = ctrl.update(0.016, { nx: 1, ny: 1, relX: 0.5, relY: 0.5, inside: true }, 'interactive', true);
    assert.equal(rmState.position[0], 0);
    assert.equal(rmState.eyeScaleY, 1);
}

console.log('pack-core.test.mjs: ALL TESTS PASSED');
