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
    MIN_CONFETTI_FORESHORTEN,
    ParticleBatchGeometryBuilder,
    RING_SEGMENTS,
} = await import('../../assets/scripts/core/effects/ParticleBatchGeometry.ts');
const { generateTearLine } = await import('../../assets/scripts/core/pack/TearGeometry.ts');

function createDetRng(seed = 54321) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 0x100000000;
    };
}

const CONTOUR = generateTearLine(createDetRng(55));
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

function assertMeshValid(buf, label) {
    assert.ok(buf.vertexCount <= buf.maxVertices, `${label}: vertexCount overflow`);
    assert.ok(buf.indexCount <= buf.maxIndices, `${label}: indexCount overflow`);
    for (let i = 0; i < buf.vertexCount * 3; i++) {
        assert.ok(Number.isFinite(buf.positions[i]), `${label}: position[${i}] finite`);
    }
    for (let i = 0; i < buf.vertexCount * 2; i++) {
        assert.ok(Number.isFinite(buf.uvs[i]), `${label}: uv[${i}] finite`);
    }
    for (let i = 0; i < buf.vertexCount; i++) {
        const a = buf.colors[i * 4 + 3];
        assert.ok(a >= 0 && a <= 1, `${label}: alpha in [0, 1] (got ${a})`);
    }
    for (let t = 0; t < buf.indexCount; t += 3) {
        const i0 = buf.indices[t];
        const i1 = buf.indices[t + 1];
        const i2 = buf.indices[t + 2];
        assert.ok(i0 < buf.vertexCount && i1 < buf.vertexCount && i2 < buf.vertexCount, `${label}: index bounds`);
        const area2 =
            (buf.positions[i1 * 3] - buf.positions[i0 * 3]) * (buf.positions[i2 * 3 + 1] - buf.positions[i0 * 3 + 1]) -
            (buf.positions[i1 * 3 + 1] - buf.positions[i0 * 3 + 1]) * (buf.positions[i2 * 3] - buf.positions[i0 * 3]);
        assert.ok(Math.abs(area2) > 1e-8, `${label}: degenerate triangle (area2=${area2})`);
    }
}

{
    const ctrl = new OpeningParticleController(createDetRng(88));
    const builder = new ParticleBatchGeometryBuilder(64, 1024, 520);

    ctrl.prepareForNewPack(1, true, false, false);
    ctrl.emitPackBurst(1, true, false, false, CONTOUR, 280, 1280, 640, 220);
    ctrl.emitCardReveal(1, 'c0', 'secret', 'none', 640, 360, 100, false, false);

    // Step enough frames so staggered confetti exits pouch + delayed rings become visible
    for (let i = 0; i < 14; i++) {
        ctrl.step(0.025, POSE, CONTOUR, VP);
    }

    const tel = builder.build(ctrl, { viewportWidthCss: 1280, viewportHeightCss: 720 });
    assert.ok(tel.ringVertices >= RING_SEGMENTS * 2, 'Active shock rings produce smooth 64-seg strips');
    assert.ok(tel.sparkVertices > 0, 'Active sparks produce quad vertices');
    assert.ok(tel.confettiVertices > 0, 'Active visible confetti produce quad vertices');

    // Check all 3 confetti shape encodings (`0, 1, 2` * 10 in position.z) appear
    const shapesSeen = new Set();
    for (let v = 0; v < builder.confettiMesh.vertexCount; v++) {
        const z = builder.confettiMesh.positions[v * 3 + 2];
        shapesSeen.add(Math.floor(z / 10 + 0.01));
    }
    assert.deepEqual([...shapesSeen].sort(), [0, 1, 2], 'Circle(0), RoundRect(1), Star(2) must all render');

    assertMeshValid(builder.ringsMesh, 'ringsMesh');
    assertMeshValid(builder.sparksMesh, 'sparksMesh');
    assertMeshValid(builder.confettiMesh, 'confettiMesh');

    // Verify layer filtering toggles cleanly isolate batches
    const onlyRings = builder.build(ctrl, {
        viewportWidthCss: 1280,
        viewportHeightCss: 720,
        ringsEnabled: true,
        sparksEnabled: false,
        confettiEnabled: false,
    });
    assert.ok(onlyRings.ringVertices > 0);
    assert.equal(onlyRings.sparkVertices, 0);
    assert.equal(onlyRings.confettiVertices, 0);

    // Verify edge-on degenerate foreshortening protection (`abs(foreshorten) < MIN_CONFETTI_FORESHORTEN`)
    const b0 = ctrl.confetti.find((b) => b.active && !b.insidePouch);
    assert.ok(b0);
    b0.rot = b0.rot0 + 90 / 0.7; // cos(90deg) = 0 exactly
    assert.ok(MIN_CONFETTI_FORESHORTEN > 0);
    builder.build(ctrl, { viewportWidthCss: 1280, viewportHeightCss: 720, ringsEnabled: false, sparksEnabled: false, confettiEnabled: true });
    assertMeshValid(builder.confettiMesh, 'confettiMesh_with_edgeon_guard');

    // Full teardown yields empty buffers (`0` vertices/indices)
    ctrl.resetAll();
    const emptyTel = builder.build(ctrl, { viewportWidthCss: 1280, viewportHeightCss: 720 });
    assert.equal(emptyTel.totalVertices, 0);
    assert.equal(emptyTel.totalIndices, 0);
}

console.log('particle-geometry.test.mjs: all assertions passed');
