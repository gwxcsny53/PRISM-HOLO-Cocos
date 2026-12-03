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

const {
    DEFAULT_PACK_DIMENSIONS,
    buildFrontMesh,
    buildBackMesh,
    getPouchHorizontalBounds,
    getToothV,
} = await import('../../assets/scripts/core/pack/PackGeometry.ts');
const {
    TEAR_SEGMENTS,
    TEAR_VERTEX_COUNT,
    TEAR_MIN_Y,
    TEAR_MAX_Y,
    generateTearLine,
    tearYAt,
    steerRemainingTear,
    cloneTearContour,
} = await import('../../assets/scripts/core/pack/TearGeometry.ts');
const {
    buildTearMeshBundle,
    buildTearStripSlice,
} = await import('../../assets/scripts/core/pack/TearMeshBuilder.ts');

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

function triStats(mesh, triIdx) {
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
    return { nx, ny, nz, area: 0.5 * len };
}

function totalArea(mesh) {
    let sum = 0;
    const count = mesh.indices.length / 3;
    for (let t = 0; t < count; t++) {
        sum += triStats(mesh, t).area;
    }
    return sum;
}

// 1. Purity check
for (const file of ['TearGeometry.ts', 'TearMeshBuilder.ts']) {
    const raw = fs.readFileSync(path.resolve('assets/scripts/core/pack', file), 'utf8');
    const stripped = raw.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.equal(/\bfrom\s+['"]cc['"]/.test(stripped), false, `${file} must not import cc`);
    assert.equal(/\b(window|document)\b/.test(stripped), false, `${file} must not reference DOM/window`);
}

// 2. Algorithm tests (generateTearLine, tearYAt, steerRemainingTear)
{
    const c1 = generateTearLine(mulberry32(101));
    const c2 = generateTearLine(mulberry32(101));
    assert.deepEqual(c1, c2, 'Deterministic RNG must reproduce identical contour');
    assert.ok(c1.curlTightness >= 0.7 && c1.curlTightness <= 1.38);
    assert.equal(c1.vertices.length, TEAR_VERTEX_COUNT);
    assert.equal(c1.vertices[0].xPercent, 0);
    assert.equal(c1.vertices[TEAR_SEGMENTS].xPercent, 100);

    for (let i = 0; i < TEAR_VERTEX_COUNT; i++) {
        const v = c1.vertices[i];
        if (i > 0) {
            assert.ok(v.xPercent > c1.vertices[i - 1].xPercent, `xPercent must strictly increase at ${i}`);
        }
        assert.ok(v.bendOffset === 0);
        const expectedY = Math.min(TEAR_MAX_Y, Math.max(TEAR_MIN_Y, v.baseY)) + v.microTooth;
        assert.ok(Math.abs(v.yPercent - expectedY) < 1e-12);
        assert.ok(
            (v.lipWidth >= 0.36 && v.lipWidth <= 1.08) || (v.lipWidth >= 1.2 && v.lipWidth <= 2.05),
            `Unexpected lipWidth=${v.lipWidth}`,
        );
    }

    // Verify final yPercent is NOT re-clamped to [8.0, 19.5] when microTooth pushes past bounds
    const cSteerMax = cloneTearContour(c1);
    steerRemainingTear(cSteerMax, 0.5, 0.0, 1);
    const tail = cSteerMax.vertices[TEAR_SEGMENTS];
    assert.ok(Math.abs(tail.yPercent - (TEAR_MAX_Y + tail.microTooth)) < 1e-12);

    // Verify tearYAt uses uniform index interpolation
    assert.ok(Math.abs(tearYAt(c1, 0) - c1.vertices[0].yPercent) < 1e-12);
    assert.ok(Math.abs(tearYAt(c1, 100) - c1.vertices[TEAR_SEGMENTS].yPercent) < 1e-12);
    const midIdx = 24;
    const expectedMid = 0.5 * (c1.vertices[midIdx].yPercent + c1.vertices[midIdx + 1].yPercent);
    assert.ok(Math.abs(tearYAt(c1, ((midIdx + 0.5) / TEAR_SEGMENTS) * 100) - expectedMid) < 1e-12);

    // Verify steerRemainingTear preserves pivot and passed vertices in both LTR & RTL
    for (const dir of [1, -1]) {
        const progress = 0.42;
        const pivotIdx = Math.round((dir > 0 ? progress : 1 - progress) * TEAR_SEGMENTS);
        const cSteer = cloneTearContour(c1);
        const before = cloneTearContour(c1);
        steerRemainingTear(cSteer, 0.18, progress, dir);

        for (let i = 0; i <= TEAR_SEGMENTS; i++) {
            const passedOrPivot = dir > 0 ? i <= pivotIdx : i >= pivotIdx;
            if (passedOrPivot) {
                assert.equal(cSteer.vertices[i].bendOffset, before.vertices[i].bendOffset, `Passed vertex ${i} mutated (dir=${dir})`);
                assert.equal(cSteer.vertices[i].yPercent, before.vertices[i].yPercent);
            } else {
                const dist = (Math.abs(i - pivotIdx) * 100) / TEAR_SEGMENTS;
                assert.ok(Math.abs(cSteer.vertices[i].bendOffset - 0.18 * dist) < 1e-9);
            }
        }
    }
}

// 3. Geometry tests across directions, progresses, seeds, extremes, and boundary cases
const dims = DEFAULT_PACK_DIMENSIONS;
const sealedFront = buildFrontMesh(dims);
const sealedBack = buildBackMesh(dims);
const sealedFrontArea = totalArea(sealedFront);
const sealedBackArea = totalArea(sealedBack);

const seeds = [7, 42, 999];
const progresses = [0, 0.01, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99, 1.0, 24 / 96, 50 / 96];
const steers = [0, -0.35, 0.35];

function validateMeshBasics(name, mesh, expectedNormalZ = 0) {
    const vCount = mesh.positions.length / 3;
    assert.equal(mesh.normals.length, mesh.positions.length, `${name} normals len`);
    assert.equal(mesh.uvs.length, vCount * 2, `${name} uvs len`);
    assert.equal(mesh.indices.length % 3, 0, `${name} indices % 3`);

    for (const val of mesh.positions) assert.ok(Number.isFinite(val), `${name} pos finite`);
    for (const val of mesh.normals) assert.ok(Number.isFinite(val), `${name} norm finite`);
    for (let i = 0; i < mesh.uvs.length; i++) {
        const uv = mesh.uvs[i];
        assert.ok(Number.isFinite(uv) && uv >= -1e-5 && uv <= 1 + 1e-5, `${name} uv in [0,1]: ${uv}`);
    }
    for (const idx of mesh.indices) assert.ok(idx >= 0 && idx < vCount, `${name} idx in bounds`);

    const triCount = mesh.indices.length / 3;
    for (let t = 0; t < triCount; t++) {
        const st = triStats(mesh, t);
        assert.ok(st.area > 1e-10, `${name} tri ${t} non-degenerate (area=${st.area})`);
        if (expectedNormalZ > 0) assert.ok(st.nz > 0, `${name} tri ${t} must face +Z, nz=${st.nz}`);
        if (expectedNormalZ < 0) assert.ok(st.nz < 0, `${name} tri ${t} must face -Z, nz=${st.nz}`);
    }
}

for (const seed of seeds) {
    for (const dir of [1, -1]) {
        for (const steer of steers) {
            for (const p of progresses) {
                const contour = generateTearLine(mulberry32(seed));
                if (steer !== 0) {
                    steerRemainingTear(contour, steer, Math.min(0.3, p), dir);
                }
                const bundle = buildTearMeshBundle(contour, p, dir, dims);

                validateMeshBasics('bodyFront', bundle.bodyFront, 1);
                validateMeshBasics('bodyBack', bundle.bodyBack);
                validateMeshBasics('bodySides', bundle.bodySides);
                validateMeshBasics('stripFront', bundle.stripFront, 1);
                validateMeshBasics('stripLining', bundle.stripLining, -1);
                validateMeshBasics('stripBack', bundle.stripBack);
                validateMeshBasics('stripSides', bundle.stripSides);
                validateMeshBasics('bodyLipFront', bundle.bodyLipFront, 1);
                validateMeshBasics('bodyLipBack', bundle.bodyLipBack, -1);
                validateMeshBasics('stripLipFront', bundle.stripLipFront, 1);

                // Area conservation: BodyFront + StripFront == SealedFront
                const sumFrontArea = totalArea(bundle.bodyFront) + totalArea(bundle.stripFront);
                assert.ok(
                    Math.abs(sumFrontArea - sealedFrontArea) < 2e-3,
                    `Front area mismatch (seed=${seed}, dir=${dir}, p=${p}, steer=${steer}): ${sumFrontArea} vs ${sealedFrontArea}`,
                );

                // Area conservation on Back (+ Back Center Fin): BodyBack + StripBack ≈ SealedBack
                const sumBackArea = totalArea(bundle.bodyBack) + totalArea(bundle.stripBack);
                assert.ok(
                    Math.abs(sumBackArea - sealedBackArea) < 4e-3,
                    `Back area mismatch (seed=${seed}, dir=${dir}, p=${p}, steer=${steer}): ${sumBackArea} vs ${sealedBackArea}`,
                );

                if (p === 0) {
                    assert.equal(bundle.stripFront.indices.length, 0);
                    assert.equal(bundle.bodyLipFront.indices.length, 0);
                } else {
                    const tipU = dir > 0 ? p : 1 - p;
                    // Check lip never crosses tipU into untorn region (mapped to physical X at vertex v)
                    if (p < 0.99 && bundle.bodyLipFront.positions.length > 0) {
                        for (let i = 0; i < bundle.bodyLipFront.positions.length; i += 3) {
                            const lx = bundle.bodyLipFront.positions[i];
                            const lv = bundle.bodyLipFront.uvs[(i / 3) * 2 + 1];
                            const [uL, uR] = getPouchHorizontalBounds(lv, dims);
                            const tipXAtV = ((uL + (uR - uL) * tipU) - 0.5) * dims.width;
                            if (dir > 0) {
                                assert.ok(lx <= tipXAtV + 1e-4, `LTR lip leaked past tipXAtV=${tipXAtV}: lx=${lx}`);
                            } else {
                                assert.ok(lx >= tipXAtV - 1e-4, `RTL lip leaked past tipXAtV=${tipXAtV}: lx=${lx}`);
                            }
                        }
                    }

                    // Original UV preservation: bottom corners must stay at V ≈ 1 - toothV..1
                    assert.ok(bundle.bodyFront.minPos[1] <= -dims.height * 0.5 + 1e-4);
                }
            }
        }
    }
}

// 4. Shared cut-boundary vertex match between BodyFront and StripFront at p = 0.5
{
    const contour = generateTearLine(mulberry32(77));
    for (const dir of [1, -1]) {
        const bundle = buildTearMeshBundle(contour, 0.5, dir, dims);
        const stripVerts = [];
        for (let i = 0; i < bundle.stripFront.positions.length; i += 3) {
            stripVerts.push([
                bundle.stripFront.positions[i],
                bundle.stripFront.positions[i + 1],
                bundle.stripFront.positions[i + 2],
                bundle.stripFront.uvs[(i / 3) * 2],
                bundle.stripFront.uvs[(i / 3) * 2 + 1],
            ]);
        }
        // Every vertex on bodyFront with v in [0.07, 0.22] and inside torn half must match stripFront or lie below cut
        const bodyVerts = [];
        for (let i = 0; i < bundle.bodyFront.positions.length; i += 3) {
            bodyVerts.push([
                bundle.bodyFront.positions[i],
                bundle.bodyFront.positions[i + 1],
                bundle.bodyFront.positions[i + 2],
                bundle.bodyFront.uvs[(i / 3) * 2],
                bundle.bodyFront.uvs[(i / 3) * 2 + 1],
            ]);
        }
        let sharedCount = 0;
        for (const bv of bodyVerts) {
            if (stripVerts.some((sv) =>
                Math.abs(sv[0] - bv[0]) < 1e-5 &&
                Math.abs(sv[1] - bv[1]) < 1e-5 &&
                Math.abs(sv[2] - bv[2]) < 1e-5 &&
                Math.abs(sv[3] - bv[3]) < 1e-5 &&
                Math.abs(sv[4] - bv[4]) < 1e-5
            )) {
                sharedCount++;
            }
        }
        assert.ok(sharedCount >= 40, `Expected >= 40 shared cut vertices (pos + UV) between Body & Strip, got ${sharedCount}`);

        // TGE-05: Side gusset clipping check (LTR clips left side only; RTL clips right side only)
        let bodyLeftMaxY = -Infinity;
        let bodyRightMaxY = -Infinity;
        for (let i = 0; i < bundle.bodySides.positions.length; i += 3) {
            const x = bundle.bodySides.positions[i];
            const y = bundle.bodySides.positions[i + 1];
            if (x < -0.5 && y > bodyLeftMaxY) bodyLeftMaxY = y;
            if (x > 0.5 && y > bodyRightMaxY) bodyRightMaxY = y;
        }
        const intactTopY = (0.5 - getToothV(dims)) * dims.height;
        if (dir > 0) {
            assert.ok(bodyLeftMaxY < intactTopY - 0.1, `LTR should clip left side wall, got bodyLeftMaxY=${bodyLeftMaxY}`);
            assert.ok(Math.abs(bodyRightMaxY - intactTopY) < 0.03, `LTR should leave right side wall intact`);
        } else {
            assert.ok(bodyRightMaxY < intactTopY - 0.1, `RTL should clip right side wall, got bodyRightMaxY=${bodyRightMaxY}`);
            assert.ok(Math.abs(bodyLeftMaxY - intactTopY) < 0.03, `RTL should leave left side wall intact`);
        }
    }
}

// 5. Slice builder check for S2.2.2 (12 slices sum back to full strip area)
{
    const contour = generateTearLine(mulberry32(55));
    const full = buildTearMeshBundle(contour, 0.75, 1, dims);
    let sliceAreaSum = 0;
    for (let k = 0; k < 12; k++) {
        const sl = buildTearStripSlice(contour, 0.75, 1, k / 12, (k + 1) / 12, dims);
        validateMeshBasics(`slice-${k}-front`, sl.front, 1);
        validateMeshBasics(`slice-${k}-lip`, sl.lip, 1);
        sliceAreaSum += totalArea(sl.front);
    }
    const fullStripArea = totalArea(full.stripFront);
    assert.ok(Math.abs(sliceAreaSum - fullStripArea) < 1e-3, `12 slices area ${sliceAreaSum} != full strip ${fullStripArea}`);
}

console.log('tear-geometry.test.mjs: ALL TESTS PASSED');
