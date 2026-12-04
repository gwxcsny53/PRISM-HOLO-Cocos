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

const { StageImpactController, solveCubicBezierEaseOut } = await import('../../assets/scripts/core/effects/StageImpactController.ts');

// 1. cubic-bezier(0.22, 1, 0.36, 1) endpoints, monotonicity, and steep initial ease-out
{
    assert.equal(solveCubicBezierEaseOut(0), 0);
    assert.equal(solveCubicBezierEaseOut(1), 1);
    const mid = solveCubicBezierEaseOut(0.5);
    assert.ok(mid > 0.85 && mid < 0.99, `expected steep ease-out at 0.5, got ${mid}`);
    let prev = 0;
    for (let i = 1; i <= 20; i++) {
        const v = solveCubicBezierEaseOut(i / 20);
        assert.ok(v >= prev, `easeOut must be non-decreasing at i=${i}`);
        prev = v;
    }
}

// 2. Ultra impact: 0.26s shake vs 0.44s flare independent durations
{
    const ctrl = new StageImpactController();
    assert.equal(ctrl.trigger('common', false), false);
    assert.equal(ctrl.trigger('holo', false), false);
    assert.equal(ctrl.trigger('ultra', false), true);

    let f = ctrl.step(0);
    assert.equal(f.shakeKind, 'ultra');
    assert.equal(f.flareKind, 'ultra');
    assert.equal(f.shakeXCss, 0);
    assert.equal(f.shakeYCss, 0);
    assert.ok(Math.abs(f.flareOpacity - 0.96) < 1e-4);

    // At ~25% of 0.26s (0.065s), approaches (-4, +3) CSS px
    f = ctrl.step(0.05);
    f = ctrl.step(0.015);
    assert.ok(Math.abs(f.shakeXCss - (-4)) < 0.15, `expected shakeXCss near -4, got ${f.shakeXCss}`);
    assert.ok(Math.abs(f.shakeYCss - 3) < 0.15, `expected shakeYCss near 3, got ${f.shakeYCss}`);

    // Advance past 0.26s shake duration but before 0.44s flare duration (at t = 0.315s)
    for (let i = 0; i < 5; i++) f = ctrl.step(0.05);
    assert.equal(f.shakeActive, false, 'Ultra shake should finish by 0.26s');
    assert.equal(f.shakeXCss, 0);
    assert.equal(f.shakeYCss, 0);
    assert.equal(f.flareActive, true, 'Ultra radial flare must still be active between 0.26s and 0.44s');
    assert.ok(f.flareOpacity > 0 && f.flareOpacity < 0.96);

    // Finish flare past 0.44s
    for (let i = 0; i < 4; i++) f = ctrl.step(0.05);
    assert.equal(f.flareActive, false);
    assert.equal(f.flareOpacity, 0);
}

// 3. Secret impact: 0.38s shake & 0.58s flare + interruption overwrite
{
    const ctrl = new StageImpactController();
    assert.equal(ctrl.trigger('ultra', false), true);
    ctrl.step(0.05);
    ctrl.step(0.05);

    // Interruption replaces Ultra cleanly with Secret from t = 0
    assert.equal(ctrl.trigger('secret', false), true);
    let f = ctrl.getFrame();
    assert.equal(f.shakeKind, 'secret');
    assert.equal(f.flareKind, 'secret');
    assert.equal(f.impactTriggerCount, 2);
    assert.ok(Math.abs(f.flareOpacity - 0.96) < 1e-4);

    // Near 18% of 0.38s (0.0684s): (-7, +5) CSS px
    f = ctrl.step(0.05);
    f = ctrl.step(0.0184);
    assert.ok(Math.abs(f.shakeXCss - (-7)) < 0.25, `expected Secret peak -7, got ${f.shakeXCss}`);
    assert.ok(Math.abs(f.shakeYCss - 5) < 0.25, `expected Secret peak +5, got ${f.shakeYCss}`);

    // Past 0.38s shake, flare still active before 0.58s
    for (let i = 0; i < 7; i++) f = ctrl.step(0.05); // total = 0.4184s
    assert.equal(f.shakeActive, false);
    assert.equal(f.flareActive, true);
    assert.ok(f.flareOpacity > 0);
}

// 4. Reduced Motion zeroes shake immediately and suppresses trigger
{
    const ctrl = new StageImpactController();
    assert.equal(ctrl.trigger('secret', true), false);
    let f = ctrl.getFrame();
    assert.equal(f.shakeXCss, 0);
    assert.equal(f.shakeYCss, 0);
    assert.equal(f.flareOpacity, 0);

    ctrl.trigger('secret', false);
    ctrl.step(0.05);
    ctrl.setReducedMotion(true);
    f = ctrl.getFrame();
    assert.equal(f.shakeActive, false);
    assert.equal(f.shakeXCss, 0);
    assert.equal(f.shakeYCss, 0);
    assert.equal(f.flareOpacity, 0);
}

console.log('stage-impact.test.mjs: ALL PASS');
