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
