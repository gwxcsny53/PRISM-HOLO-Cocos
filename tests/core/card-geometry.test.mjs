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
    CARD_BACK_COPY,
    MOCHI_CARD,
    RARITY_META,
} = await import('../../assets/scripts/core/card/CardData.ts');
const {
    DEFAULT_CARD_DIMENSIONS,
    buildCardBackMesh,
    buildCardCharacterQuadMesh,
    buildCardFrontMesh,
    buildCardSideMesh,
    buildRoundedRectPerimeter,
    computeCardCharQuadLayout,
} = await import('../../assets/scripts/core/card/CardGeometry.ts');
const { DEFAULT_PACK_DIMENSIONS } = await import('../../assets/scripts/core/pack/PackGeometry.ts');

function verifyMeshIntegrity(mesh, name) {
    assert.ok(mesh.positions.length > 0 && mesh.positions.length % 3 === 0, `${name}: valid positions`);
    assert.equal(mesh.normals.length, mesh.positions.length, `${name}: normals match positions`);
    const vertCount = mesh.positions.length / 3;
    assert.equal(mesh.uvs.length, vertCount * 2, `${name}: UVs match vertices`);
    assert.ok(vertCount <= 65536, `${name}: Uint16 vertex count guard`);
    assert.ok(mesh.indices.length > 0 && mesh.indices.length % 3 === 0, `${name}: valid indices`);

    for (let i = 0; i < mesh.positions.length; i++) {
        assert.ok(Number.isFinite(mesh.positions[i]), `${name}: finite pos`);
        assert.ok(Number.isFinite(mesh.normals[i]), `${name}: finite normal`);
    }
    for (let i = 0; i < mesh.uvs.length; i++) {
        assert.ok(Number.isFinite(mesh.uvs[i]), `${name}: finite uv`);
        assert.ok(mesh.uvs[i] >= -1e-6 && mesh.uvs[i] <= 1 + 1e-6, `${name}: UV within [0,1]`);
    }

    for (let t = 0; t < mesh.indices.length; t += 3) {
        const ia = mesh.indices[t];
        const ib = mesh.indices[t + 1];
        const ic = mesh.indices[t + 2];
        assert.ok(ia >= 0 && ia < vertCount && ia <= 65535);
        assert.ok(ib >= 0 && ib < vertCount && ib <= 65535);
        assert.ok(ic >= 0 && ic < vertCount && ic <= 65535);
        assert.ok(ia !== ib && ib !== ic && ia !== ic, `${name}: distinct triangle indices`);

        const ax = mesh.positions[ia * 3], ay = mesh.positions[ia * 3 + 1], az = mesh.positions[ia * 3 + 2];
        const bx = mesh.positions[ib * 3], by = mesh.positions[ib * 3 + 1], bz = mesh.positions[ib * 3 + 2];
        const cx = mesh.positions[ic * 3], cy = mesh.positions[ic * 3 + 1], cz = mesh.positions[ic * 3 + 2];

        const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
        const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;
        const area2 = Math.hypot(nx, ny, nz);
        assert.ok(area2 > 1e-8, `${name}: non-degenerate triangle area (${area2})`);
    }
}

// 1. CardData & Mochi contract
{
    assert.equal(MOCHI_CARD.id, 'mochi');
    assert.equal(MOCHI_CARD.name, 'Mochi');
    assert.equal(MOCHI_CARD.tag, 'SPARK');
    assert.equal(MOCHI_CARD.trait, '初生暖焰 · Ember Puff');
    assert.equal(MOCHI_CARD.serial, '001/012');
    assert.equal(MOCHI_CARD.rarity, 'common');
    assert.equal(MOCHI_CARD.rarityMark, '◆');
    assert.equal(MOCHI_CARD.rarityLabel, 'COMMON');
    assert.equal(MOCHI_CARD.edgeColor, '#8c6d5e');
    assert.equal(MOCHI_CARD.textColor, '#231712');
    assert.equal(RARITY_META.common.rank, 1);
    assert.equal(RARITY_META.secret.rank, 5);
    assert.equal(CARD_BACK_COPY.topLabel, 'ARCHIVE · S01');
    assert.equal(CARD_BACK_COPY.bottomLabel, 'PRISM COLLECTIBLE');
}

// 2. Dimensions, 5:7 aspect, 84% pack width, 5.2% corner radius, thickness, char quad popZ
{
    const d = DEFAULT_CARD_DIMENSIONS;
    assert.ok(Math.abs(d.width / DEFAULT_PACK_DIMENSIONS.width - 0.84) < 1e-9, 'Width is 84% of pack width');
    assert.ok(Math.abs(d.width / d.height - 5 / 7) < 1e-9, 'Strict 5:7 aspect ratio');
    assert.ok(Math.abs(d.cornerRadius / d.width - 0.052) < 1e-9, 'Corner radius is 5.2% of width');
    assert.ok(d.thickness > 0.02 && d.thickness < 0.04, 'Reasonable physical card thickness');

    const charLayout = computeCardCharQuadLayout(d);
    assert.ok(Math.abs(charLayout.width - d.width * 0.77) < 1e-9);
    assert.equal(charLayout.width, charLayout.height);
    assert.ok(Math.abs(charLayout.centerX) < 1e-9, '11.5% + 77% + 11.5% is centered horizontally');
    assert.ok(Math.abs(charLayout.popZ - d.width * 0.14) < 1e-9, 'Settled Z pop-out is 14% of width');
}

// 3. Rounded perimeter containment & corner rounding check
{
    const d = DEFAULT_CARD_DIMENSIONS;
    const ring = buildRoundedRectPerimeter(d.width, d.height, d.cornerRadius, d.cornerSegments);
    assert.equal(ring.length, 4 * (d.cornerSegments + 1));
    const hw = d.width * 0.5;
    const hh = d.height * 0.5;
    const r = d.cornerRadius;
    for (const p of ring) {
        assert.ok(Math.abs(p.x) <= hw + 1e-9 && Math.abs(p.y) <= hh + 1e-9);
        assert.ok(Math.abs(Math.hypot(p.nx, p.ny) - 1) < 1e-6);
        if (Math.abs(p.x) > hw - r && Math.abs(p.y) > hh - r) {
            const dx = Math.abs(p.x) - (hw - r);
            const dy = Math.abs(p.y) - (hh - r);
            assert.ok(Math.abs(Math.hypot(dx, dy) - r) < 1e-6, 'Corner point lies on circular fillet');
        }
    }
}

// 4. Front/Back normals, winding, non-mirrored back UV, and closed side wall
{
    const d = DEFAULT_CARD_DIMENSIONS;
    const front = buildCardFrontMesh(d);
    const back = buildCardBackMesh(d);
    const side = buildCardSideMesh(d);
    const charQuad = buildCardCharacterQuadMesh(computeCardCharQuadLayout(d));

    verifyMeshIntegrity(front, 'Front');
    verifyMeshIntegrity(back, 'Back');
    verifyMeshIntegrity(side, 'Side');
    verifyMeshIntegrity(charQuad, 'CharQuad');

    // Front normal +Z & CCW winding +Z
    for (let t = 0; t < front.indices.length; t += 3) {
        const ia = front.indices[t] * 3, ib = front.indices[t + 1] * 3, ic = front.indices[t + 2] * 3;
        const nz = (front.positions[ib] - front.positions[ia]) * (front.positions[ic + 1] - front.positions[ia + 1]) -
                   (front.positions[ib + 1] - front.positions[ia + 1]) * (front.positions[ic] - front.positions[ia]);
        assert.ok(nz > 0, 'Front triangle winding points +Z');
    }

    // Back normal -Z & CW from +Z (CCW when viewed from -Z), plus non-mirrored UV check
    for (let t = 0; t < back.indices.length; t += 3) {
        const ia = back.indices[t] * 3, ib = back.indices[t + 1] * 3, ic = back.indices[t + 2] * 3;
        const nz = (back.positions[ib] - back.positions[ia]) * (back.positions[ic + 1] - back.positions[ia + 1]) -
                   (back.positions[ib + 1] - back.positions[ia + 1]) * (back.positions[ic] - back.positions[ia]);
        assert.ok(nz < 0, 'Back triangle winding points -Z');
    }

    // Front & Back UV symmetry: uFront + uBack = 1 at same local X, vFront = vBack -> non-mirrored after 180deg Y rotation
    const ringCount = 4 * (d.cornerSegments + 1);
    for (let i = 1; i <= ringCount; i++) {
        assert.ok(Math.abs(front.positions[i * 3] - back.positions[i * 3]) < 1e-9);
        assert.ok(Math.abs(front.uvs[i * 2] + back.uvs[i * 2] - 1) < 1e-6, 'uFront + uBack = 1');
        assert.ok(Math.abs(front.uvs[i * 2 + 1] - back.uvs[i * 2 + 1]) < 1e-6, 'vFront = vBack');
    }

    // Side seam closed and all triangle geometric normals match outward vertex normals
    const lastBase = ringCount * 2;
    assert.ok(Math.hypot(
        side.positions[0] - side.positions[lastBase * 3],
        side.positions[1] - side.positions[lastBase * 3 + 1],
        side.positions[2] - side.positions[lastBase * 3 + 2],
    ) < 1e-9, 'Side loop wraps cleanly to start');
    assert.equal(side.uvs[lastBase * 2], 1.0);

    for (let t = 0; t < side.indices.length; t += 3) {
        const ia = side.indices[t], ib = side.indices[t + 1], ic = side.indices[t + 2];
        const ax = side.positions[ia * 3], ay = side.positions[ia * 3 + 1], az = side.positions[ia * 3 + 2];
        const bx = side.positions[ib * 3], by = side.positions[ib * 3 + 1], bz = side.positions[ib * 3 + 2];
        const cx = side.positions[ic * 3], cy = side.positions[ic * 3 + 1], cz = side.positions[ic * 3 + 2];
        const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
        const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
        const gx = e1y * e2z - e1z * e2y;
        const gy = e1z * e2x - e1x * e2z;
        const gz = e1x * e2y - e1y * e2x;
        const vnx = side.normals[ia * 3], vny = side.normals[ia * 3 + 1];
        assert.ok(gx * vnx + gy * vny > 0, 'Side triangle winding faces outward');
    }
}

console.log('card-geometry.test.mjs: ALL TESTS PASSED');
