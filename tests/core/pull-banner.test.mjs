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

const { ASTRAL_CARD, HELIOS_CARD, MOCHI_CARD } = await import('../../assets/scripts/core/card/CardData.ts');
const { PullBannerController, SPRING_CSS_LUT, sampleSpringCss } = await import('../../assets/scripts/core/effects/PullBannerController.ts');

// 1. SPRING_CSS_LUT 31-sample interpolation & peak overshoot
{
    assert.equal(SPRING_CSS_LUT.length, 31);
    assert.equal(sampleSpringCss(0), 0);
    assert.equal(sampleSpringCss(1), 1);
    const peak = sampleSpringCss(10 / 30);
    assert.ok(Math.abs(peak - 1.205) < 1e-4, `expected peak 1.205, got ${peak}`);
}

// 2. Ultra/Secret/Common card banner semantics + foil suffix + 2.9s / 3.6s auto-hide + 0.42s spring pop
{
    const banner = new PullBannerController();
    assert.equal(banner.showCardPullBanner(MOCHI_CARD, 'prism'), false);
    assert.equal(banner.getFrame().visible, false);

    assert.equal(banner.showCardPullBanner(HELIOS_CARD, 'reverse'), true);
    let f = banner.step(0);
    assert.equal(f.visible, true);
    assert.equal(f.kicker, 'ULTRA RARE HIT');
    assert.equal(f.title, '超稀有金卡 · Helios (逆闪异画)');
    assert.equal(f.scale, 0.84);
    assert.equal(f.offsetYCss, -10);

    // At peak spring (~0.14s inside 0.42s entrance), scale overshoots > 1.0
    for (let i = 0; i < 3; i++) f = banner.step(0.0467);
    assert.ok(f.scale > 1.02, `expected overshoot scale > 1.02, got ${f.scale}`);
    assert.ok(f.offsetYCss > 0, `expected slight positive overshoot Y, got ${f.offsetYCss}`);

    // Latest-wins replacement resets timer & entrance immediately
    assert.equal(banner.showCardPullBanner(ASTRAL_CARD, 'prism'), true);
    f = banner.getFrame();
    assert.equal(f.kicker, 'SECRET RARE DISCOVERED');
    assert.equal(f.title, '秘藏幻彩出货 · Astral (棱镜星尘)');
    assert.equal(f.elapsedSec, 0);
    assert.equal(f.showCount, 2);

    // Survives at 2.85s, hides once >= 2.90s
    for (let i = 0; i < 57; i++) f = banner.step(0.05);
    assert.equal(f.visible, true);
    f = banner.step(0.05);
    f = banner.step(0.01);
    assert.equal(f.visible, false);

    // God Pack banner stays 3.6s (still visible at 3.1s, hidden by 3.65s)
    banner.showGodPackBanner();
    f = banner.getFrame();
    assert.equal(f.kicker, 'GOD PACK TRIGGERED');
    assert.equal(f.title, '欧皇全闪包降临 · 5 张全高罕悬念卡');
    for (let i = 0; i < 62; i++) f = banner.step(0.05); // 3.10s
    assert.equal(f.visible, true);
    for (let i = 0; i < 12; i++) f = banner.step(0.05); // 3.70s
    assert.equal(f.visible, false);
}

// 3. Reduced Motion skips pop transform & keeps full visibility duration
{
    const banner = new PullBannerController();
    banner.setReducedMotion(true);
    banner.showCardPullBanner(ASTRAL_CARD, 'none');
    const f = banner.step(0);
    assert.equal(f.visible, true);
    assert.equal(f.title, '秘藏幻彩出货 · Astral');
    assert.equal(f.opacity, 1);
    assert.equal(f.scale, 1);
    assert.equal(f.offsetYCss, 0);
}

console.log('pull-banner.test.mjs: ALL PASS');
