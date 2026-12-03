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
    ASTRAL_CARD,
    EMBER_CARD,
    HELIOS_CARD,
    MOCHI_CARD,
    ORBIT_CARD,
    PRISMIX_CARD,
    RARITY_META,
} = await import('../../assets/scripts/core/card/CardData.ts');
const { DEFAULT_CARD_DIMENSIONS, buildCardBackAuraQuadMesh } = await import('../../assets/scripts/core/card/CardGeometry.ts');
const {
    computeOpticalHoloParamsInto,
    createEmptyPackedHoloUniforms,
    cssCardRotationToQuat,
    mapCssPoseToCocosWorld,
    packHoloUniformsInto,
    resolveCardHoloConfig,
} = await import('../../assets/scripts/core/card/CardHoloData.ts');
const {
    CardMotionController,
    REVEAL_IMPULSE_Y_HIGH,
    REVEAL_IMPULSE_Y_NORMAL,
    REVEAL_IMPULSE_Z_HIGH,
    REVEAL_IMPULSE_Z_NORMAL,
    evaluateSpringCssLut,
} = await import('../../assets/scripts/core/card/CardMotionController.ts');

function approx(a, b, eps = 1e-4, label = '') {
    assert.ok(Math.abs(a - b) <= eps, `${label}: expected ${a} ~= ${b} (eps=${eps})`);
}

function advance(ctrl, totalSec, vp = DEFAULT_VP, stepDt = 0.025) {
    let rem = totalSec;
    let last = null;
    while (rem > 1e-6) {
        const dt = Math.min(stepDt, rem);
        last = ctrl.step(dt, vp);
        rem -= dt;
    }
    return last;
}

const DEFAULT_VP = {
    viewportWidthCss: 1280,
    viewportHeightCss: 720,
    referenceCardWidthCss: 245,
    cardWorldWidth: DEFAULT_CARD_DIMENSIONS.width,
    cameraDistanceZ: 4.1,
    zoomSafeScaleMultiplier: 1,
};

function rotateVecByQuat(q, v) {
    const [qx, qy, qz, qw] = q;
    const [vx, vy, vz] = v;
    const ix = qw * vx + qy * vz - qz * vy;
    const iy = qw * vy + qz * vx - qx * vz;
    const iz = qw * vz + qx * vy - qy * vx;
    const iw = -qx * vx - qy * vy - qz * vz;
    return [
        ix * qw + iw * -qx + iy * -qz - iz * -qy,
        iy * qw + iw * -qy + iz * -qx - ix * -qz,
        iz * qw + iw * -qz + ix * -qy - iy * -qx,
    ];
}

// Explicit CSS rotation chain `rotateZ(rz) rotateX(rx) rotateY(ry)` on Y-down CSS coords converted back to Y-up Cocos
function rotateCssPointMappedToCocos(rzDeg, rxDeg, ryDeg, cocosV) {
    const toRad = Math.PI / 180;
    const az = rzDeg * toRad;
    const ax = rxDeg * toRad;
    const ay = ryDeg * toRad;
    // Reflect Cocos Y-up -> CSS Y-down
    let x = cocosV[0];
    let y = -cocosV[1];
    let z = cocosV[2];
    // 1. Ry(ay): CSS/right-handed around +Y (down): [x*cos + z*sin, y, -x*sin + z*cos] wait:
    // In Three/CSS right-handed (X right, Y down, Z toward viewer): cross(X, Y) = +Z? No! X(right) x Y(down) = INWARD(-Z)!
    // Wait: CSS standard right-handed around +Y(down): thumb down -> +Z rotates toward -X? NO! Look: CSS rotateY(+90deg) brings +Z toward +X (counterclockwise when looking from top / opposite +Y)! Wait: CSS screen coordinates: rotateY(+90deg) uses right-hand rule around +Y(down):
    // In standard CSS Transforms Level 2 matrix3d for rotateY(a): [cos(a), 0, -sin(a), 0, 0, 1, 0, 0, sin(a), 0, cos(a), 0, ...] on column vectors!
    // Apply column-vector Ry(ay): x1 = x*cos(ay) + z*sin(ay), y1 = y, z1 = -x*sin(ay) + z*cos(ay)
    const x1 = x * Math.cos(ay) + z * Math.sin(ay);
    const y1 = y;
    const z1 = -x * Math.sin(ay) + z * Math.cos(ay);
    // Apply column-vector Rx(ax) [1,0,0; 0,cos,-sin; 0,sin,cos]:
    const x2 = x1;
    const y2 = y1 * Math.cos(ax) - z1 * Math.sin(ax);
    const z2 = y1 * Math.sin(ax) + z1 * Math.cos(ax);
    // Apply column-vector Rz(az) [cos,-sin,0; sin,cos,0; 0,0,1]:
    const x3 = x2 * Math.cos(az) - y2 * Math.sin(az);
    const y3 = x2 * Math.sin(az) + y2 * Math.cos(az);
    const z3 = z2;
    // Reflect CSS Y-down -> Cocos Y-up
    return [x3, -y3, z3];
}

// 1. Auto-flip across all 5 rarities x 3 variants & slot delay
{
    const cards = [MOCHI_CARD, EMBER_CARD, ORBIT_CARD, HELIOS_CARD, ASTRAL_CARD];
    const variants = ['none', 'reverse', 'prism'];
    for (const card of cards) {
        for (const variant of variants) {
            const m = new CardMotionController(card);
            m.resetForCard(card, { variant, slotIndex: 2 });
            assert.equal(m.autoFlipScheduled, true, `${card.id}/${variant} scheduled`);
            const expectAuto = card.rarity === 'common' && variant === 'none';
            assert.equal(m.shouldAutoFlip(), expectAuto, `${card.id}/${variant} shouldAutoFlip`);

            // Advance 5 x 50ms = 250ms (just before 110 + 2*85 = 280ms)
            for (let s = 0; s < 5; s++) m.step(0.05, DEFAULT_VP);
            assert.equal(m.revealed, false, `${card.id}/${variant} not revealed before delay`);
            m.step(0.05, DEFAULT_VP);
            assert.equal(m.revealed, expectAuto, `${card.id}/${variant} at 300ms`);
        }
    }

    // Cancelling / resetting cancels scheduled Common auto-flip
    const cancelCtrl = new CardMotionController(MOCHI_CARD);
    cancelCtrl.resetForCard(MOCHI_CARD, { variant: 'none', slotIndex: 0 });
    cancelCtrl.cancelAutoFlip();
    advance(cancelCtrl, 0.5);
    assert.equal(cancelCtrl.revealed, false, 'cancelled auto-flip stays unrevealed');
}

// 2. Flip spring config, impulses, one-shot callback, and 30/60/120fps consistency
{
    let revealEvents = 0;
    const mNormal = new CardMotionController(ORBIT_CARD);
    mNormal.setCallbacks({ onCardRevealed: () => { revealEvents++; } });
    mNormal.resetForCard(ORBIT_CARD, { variant: 'none' });
    assert.equal(mNormal.flip.x, 180);
    assert.equal(mNormal.reveal(), true);
    assert.equal(mNormal.reveal(), false, 'duplicate reveal ignored');
    assert.equal(revealEvents, 1, 'onCardRevealed fires strictly once');
    assert.equal(mNormal.revealed, true, 'revealed=true immediately at start of flip');
    approx(mNormal.pose.z.v, REVEAL_IMPULSE_Z_NORMAL, 1e-4, 'normal z impulse');
    approx(mNormal.pose.y.v, REVEAL_IMPULSE_Y_NORMAL, 1e-4, 'normal y impulse');

    const mHigh = new CardMotionController(ASTRAL_CARD);
    mHigh.resetForCard(ASTRAL_CARD, { variant: 'none' });
    mHigh.reveal();
    approx(mHigh.pose.z.v, REVEAL_IMPULSE_Z_HIGH, 1e-4, 'high z impulse');
    approx(mHigh.pose.y.v, REVEAL_IMPULSE_Y_HIGH, 1e-4, 'high y impulse');
    approx(mHigh.flip.k, (2 * Math.PI / 0.58) ** 2, 1e-2, 'high rarity slower flip k');

    // Frame rate invariance across 30/60/120 fps over exact 0.30s (`9 / 18 / 36` frames)
    const simRates = [30, 60, 120].map((fps) => {
        const ctrl = new CardMotionController(HELIOS_CARD);
        ctrl.reveal();
        let f = null;
        const steps = Math.round(fps * 0.3);
        for (let i = 0; i < steps; i++) f = ctrl.step(1 / fps, DEFAULT_VP);
        return f.flipDeg;
    });
    approx(simRates[0], simRates[1], 1.5, '30fps vs 60fps 240Hz substep consistency');
    approx(simRates[1], simRates[2], 1.0, '60fps vs 120fps 240Hz substep consistency');
}

// 3. CSS <-> Cocos combined 3-axis rotation matrix & perspective mapping parity
{
    const testCombos = [
        [0, 0, 0],
        [-8.5, 16, 198],
        [14.2, -14, 78],
        [5.5, -18, 12],
    ];
    const sampleVerts = [
        [-0.58, 0.81, 0],
        [0.58, -0.81, 0],
        [0, 0.2, 0.176],
    ];
    for (const [rz, rx, ry] of testCombos) {
        const q = cssCardRotationToQuat(rz, rx, ry);
        for (const v of sampleVerts) {
            const actual = rotateVecByQuat(q, v);
            const expected = rotateCssPointMappedToCocos(rz, rx, ry, v);
            for (let c = 0; c < 3; c++) {
                approx(actual[c], expected[c], 1e-5, `rot(${rz},${rx},${ry}) vert(${v.join(',')}) axis ${c}`);
            }
        }
    }

    const mapped = mapCssPoseToCocosWorld(20, -18, 115, 245, 1.1592, 4.1);
    assert.ok(mapped[0] > 0 && mapped[1] > 0 && mapped[2] > 0, 'CSS Y-down negative (-18) maps to Cocos +Y lift');
    approx(4.1 / (4.1 - mapped[2]), 1400 / (1400 - 115), 1e-5, 'perspective scale parity');
}

// 4. Hover tilt signs, hx/hy bounds, idle phase, high-rarity suspense tremor, 180 flip isolation
{
    const orb = new CardMotionController(ORBIT_CARD);
    orb.setSettled({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1 }, 0);
    // Unrevealed: right corner (hx=1, hy=0) => tiltSign=-1 -> ry negative, rx positive
    orb.setPointerHover(true, 1, 0, false);
    for (let i = 0; i < 40; i++) orb.step(1 / 60, DEFAULT_VP);
    let f = orb.step(1 / 60, DEFAULT_VP);
    assert.ok(f.rxDeg > 10, 'top edge hy=0 tilts positive rx');
    assert.ok(f.tiltRyDeg < -10, 'unrevealed right edge tilts negative ry (tiltSign=-1)');
    approx(f.totalRyDeg - f.tiltRyDeg, f.flipDeg, 1e-5, 'totalRy = tiltRy + flip');

    // Revealed: right edge => tiltSign=+1 -> ry positive
    orb.reveal();
    for (let i = 0; i < 60; i++) orb.step(1 / 60, DEFAULT_VP);
    f = orb.step(1 / 60, DEFAULT_VP);
    assert.ok(f.tiltRyDeg > 10, 'revealed right edge tilts positive ry (tiltSign=+1)');
    assert.ok(Math.abs(f.optics.rxDeg - f.rxDeg) < 1e-6, 'optics fed rx directly');
    assert.ok(Math.abs(f.optics.tiltRyDeg - f.tiltRyDeg) < 1e-6, 'optics fed tiltRy without 180 flip');

    // Suspense tremor active only when unrevealed & rank >= 3 & hovered
    const astr = new CardMotionController(ASTRAL_CARD);
    astr.setSettled({}, 0);
    astr.setPointerHover(true, 0.5, 0.5, false);
    let maxAbsRz = 0;
    for (let i = 0; i < 30; i++) {
        const af = astr.step(0.016, DEFAULT_VP);
        maxAbsRz = Math.max(maxAbsRz, Math.abs(af.rzDeg));
    }
    assert.ok(maxAbsRz > 0.2, 'Secret unrevealed hovered triggers rz suspense tremor');
    astr.reveal();
    for (let i = 0; i < 60; i++) astr.step(0.016, DEFAULT_VP);
    const settledRz = Math.abs(astr.step(0.016, DEFAULT_VP).rzDeg);
    assert.ok(settledRz < 0.05, 'Suspense tremor stops after reveal');

    // Idle wave phase depends on cardIdx
    const id0 = new CardMotionController(ORBIT_CARD);
    id0.resetForCard(ORBIT_CARD, { cardIdx: 0 });
    const id1 = new CardMotionController(ORBIT_CARD);
    id1.resetForCard(ORBIT_CARD, { cardIdx: 2 });
    const f0 = id0.step(0.016, DEFAULT_VP);
    const f1 = id1.step(0.016, DEFAULT_VP);
    assert.notEqual(id0.pose.y.to, id1.pose.y.to, 'idlePhase offset preserved via cardIdx');
    void f0; void f1;
}

// 5. Character 90-deg threshold pop-out, blink (including 25% double blink), Joy expression, back aura
{
    const m = new CardMotionController(HELIOS_CARD, () => 0.1); // rng=0.1 triggers 25% double blink
    m.resetForCard(HELIOS_CARD);
    assert.equal(evaluateSpringCssLut(1), 1);
    assert.ok(evaluateSpringCssLut(0.33) > 1.0, 'spring CSS has natural overshoot');

    // Exactly flip = 90 must NOT trigger frontShown
    m.flip.x = 90;
    let f = m.step(0, DEFAULT_VP);
    assert.equal(f.frontShown, false, 'flip === 90 must not show character yet');

    // Step reveal across 90 deg
    m.reveal();
    let seenPopFrame = false;
    for (let i = 0; i < 45; i++) {
        f = m.step(1 / 60, DEFAULT_VP);
        if (f.frontShown && !seenPopFrame) {
            seenPopFrame = true;
            assert.ok(m.flip.x < 90, 'frontShown triggers only after flip < 90');
        }
    }
    assert.equal(seenPopFrame, true);
    assert.ok(f.charOpacity > 0.99 && f.charShadowAlpha > 0.99, 'opacity and ground shadow reach 1');
    approx(f.charPopWorldZOffset, DEFAULT_CARD_DIMENSIONS.width * 0.14, 0.01, 'char pop settles at 0.14 * cardWidth');

    // Wait for blink at ~1.04s (`0.8 + 0.1*(3.2-0.8) = 1.04s`), rng=0.1 => 2 blinks * 0.165s = 0.33s
    let minEyeScaleY = 1;
    for (let i = 0; i < 40; i++) {
        f = m.step(0.02, DEFAULT_VP);
        if (f.expression.isBlinking) minEyeScaleY = Math.min(minEyeScaleY, f.expression.eyeScaleY);
    }
    assert.ok(minEyeScaleY < 0.25, `Blink squishes eyeScaleY near 0.08 (saw ${minEyeScaleY})`);

    // Joy expression when revealed & hovered hides normal eyes
    m.setPointerHover(true, 0.5, 0.5, false);
    for (let i = 0; i < 25; i++) f = m.step(0.016, DEFAULT_VP);
    assert.ok(f.expression.joyOpacity > 0.95 && f.expression.normalOpacity < 0.05, 'Joy visible & normal eyes hidden');
    assert.ok(f.expression.joyScale >= 0.98, 'Joy scales to ~1.0');
    m.setPointerHover(false);
    for (let i = 0; i < 25; i++) f = m.step(0.016, DEFAULT_VP);
    assert.ok(f.expression.joyOpacity < 0.05 && f.expression.normalOpacity > 0.95, 'Leaves hover restores normal expression');

    // Back aura: Common=off, Secret=alternating pink/cyan
    const mc = new CardMotionController(MOCHI_CARD);
    mc.resetForCard(MOCHI_CARD, { variant: 'reverse' });
    assert.equal(mc.step(0.016, DEFAULT_VP).backAura.active, false, 'Common has no back aura');

    const ma = new CardMotionController(ASTRAL_CARD);
    ma.resetForCard(ASTRAL_CARD);
    const fa0 = ma.step(0.001, DEFAULT_VP);
    assert.equal(fa0.backAura.active, true, 'Astral Secret unrevealed has aura');
    const faHalf = advance(ma, 0.75); // 50% of 1.5s cycle => cyan
    assert.ok(faHalf.backAura.pulsePhase > 0.9, 'Secret aura cycles to cyan at 0.75s');
    assert.ok(faHalf.backAura.borderRgb[2] > faHalf.backAura.borderRgb[0], 'Cyan edge dominates at 50%');

    // Reset clears char visibility
    ma.reveal();
    advance(ma, 0.5);
    assert.equal(ma.frontShown, true);
    ma.resetForCard(ASTRAL_CARD);
    const fr = ma.step(0, DEFAULT_VP);
    assert.equal(fr.frontShown, false);
    assert.equal(fr.charOpacity, 0);
}

// 6. Zoom 0.24s guard, reduced motion, zero-alloc uniform reuse & aura mesh bounds
{
    const m = new CardMotionController(PRISMIX_CARD);
    m.resetForCard(PRISMIX_CARD);
    assert.equal(m.handleActivate(), 'revealed', 'First activate reveals');
    assert.equal(m.handleActivate(), 'cooldown', '< 0.24s blocks immediate zoom');
    advance(m, 0.25);
    assert.equal(m.handleActivate(), 'zoomed', '>= 0.24s enters zoom');
    assert.equal(m.handleActivate(), 'unzoomed', 'Second activate exits zoom');

    const mRed = new CardMotionController(MOCHI_CARD);
    mRed.resetForCard(MOCHI_CARD, { variant: 'none', reducedMotion: true });
    assert.equal(mRed.revealed, true, 'Reduced motion Common None flips immediately');
    assert.equal(mRed.flip.x, 0, 'Reduced motion snaps flip angle to 0');
    assert.equal(mRed.frontShown, true);

    const optOut = { rxDeg: 0, tiltRyDeg: 0, nx: 0, ny: 0, px: 50, py: 50, pxNorm: 0.5, pyNorm: 0.5, hyp: 0 };
    const packOut = createEmptyPackedHoloUniforms();
    const oRef = computeOpticalHoloParamsInto(12, -12, optOut);
    const pRef = packHoloUniformsInto(resolveCardHoloConfig('secret', 'prism'), optOut, true, 'composite', packOut);
    assert.strictEqual(oRef, optOut, 'reuses optics object');
    assert.strictEqual(pRef, packOut, 'reuses packed uniform object');
    const auraMesh = buildCardBackAuraQuadMesh(DEFAULT_CARD_DIMENSIONS);
    assert.equal(auraMesh.positions.length / 3, 4);
}

console.log('CARD_MOTION_TESTS_PASSED');
