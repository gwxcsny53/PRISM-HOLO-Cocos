import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (
            (specifier.startsWith('./') || specifier.startsWith('../')) &&
            !specifier.endsWith('.ts') &&
            context.parentURL?.includes('/assets/scripts/')
        ) {
            return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
    },
});

const { MOCHI_CARD, ASTRAL_CARD } = await import('../../assets/scripts/core/card/CardData.ts');
const { CardSpreadController } = await import('../../assets/scripts/core/card/CardSpreadController.ts');
const { PullBannerController } = await import('../../assets/scripts/core/effects/PullBannerController.ts');
const { HOST_PACK_BRAND, PACK_BRAND } = await import('../../assets/scripts/core/pack/PackThemeData.ts');
const {
    areAllEntriesHighRarity,
    resolvePackTheme,
    validateAndBuildPackOpeningData,
} = await import('../../assets/scripts/core/opening/PackOpeningRequest.ts');

// 1. Valid 5-card request, exact order & slot = 4 - inputIndex, duplicate cards, and same packId replay
{
    const req1 = {
        packId: 'host-pack-001',
        themeId: 'CBL-01',
        cards: [
            { cardId: 'mochi' },
            { cardId: 'mochi' },
            { cardId: 'voxel', variant: 'reverse' },
            { cardId: 'helios', variant: 'prism' },
            { cardId: 'astral' },
        ],
    };
    const r1 = validateAndBuildPackOpeningData(req1, { sessionId: 'sess_1' });
    assert.equal(r1.ok, true);
    assert.equal(r1.themeIndex, 0);
    assert.equal(r1.themeCode, 'CBL-01');
    assert.equal(r1.data.entries.length, 5);
    assert.deepEqual(
        r1.cards.map((c) => [c.cardId, c.variant, c.inputIndex, c.slot]),
        [
            ['mochi', 'none', 0, 4],
            ['mochi', 'none', 1, 3],
            ['voxel', 'reverse', 2, 2],
            ['helios', 'prism', 3, 1],
            ['astral', 'none', 4, 0],
        ],
    );
    // Duplicate mochi cards must have distinct runtime instanceIds
    assert.notEqual(r1.cards[0].instanceId, r1.cards[1].instanceId);
    assert.equal(new Set(r1.cards.map((c) => c.instanceId)).size, 5);

    // Same packId replayed in sess_2 gets fresh non-colliding instanceIds
    const r2 = validateAndBuildPackOpeningData(req1, { sessionId: 'sess_2' });
    assert.equal(r2.ok, true);
    assert.notEqual(r1.cards[0].instanceId, r2.cards[0].instanceId);
}

// 2. Host-provided instanceIds, duplicate rejection, length errors, unknown ID (NO Mochi fallback!), invalid variant/theme
{
    // Unknown ID must fail with INVALID_REQUEST and NOT fall back to Mochi
    const badId = validateAndBuildPackOpeningData(
        {
            packId: 'bad-id',
            cards: [
                { cardId: 'does_not_exist' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
            ],
        },
        { sessionId: 's_err' },
    );
    assert.equal(badId.ok, false);
    assert.equal(badId.error.code, 'INVALID_REQUEST');
    assert.ok(badId.error.details.some((d) => d.includes('does_not_exist')));

    // Empty packId
    const emptyPack = validateAndBuildPackOpeningData(
        { packId: '   ', cards: [{ cardId: 'mochi' }, { cardId: 'mochi' }, { cardId: 'mochi' }, { cardId: 'mochi' }, { cardId: 'mochi' }] },
        { sessionId: 's_err' },
    );
    assert.equal(emptyPack.ok, false);

    // Wrong length (4 or 6)
    const len4 = validateAndBuildPackOpeningData(
        { packId: 'len4', cards: [{ cardId: 'mochi' }, { cardId: 'mochi' }, { cardId: 'mochi' }, { cardId: 'mochi' }] },
        { sessionId: 's_err' },
    );
    assert.equal(len4.ok, false);

    // Duplicate explicit instanceIds rejected
    const dupInst = validateAndBuildPackOpeningData(
        {
            packId: 'dup-inst',
            cards: [
                { cardId: 'mochi', instanceId: 'same' },
                { cardId: 'voxel', instanceId: 'same' },
                { cardId: 'blaze', instanceId: 'c2' },
                { cardId: 'helios', instanceId: 'c3' },
                { cardId: 'astral', instanceId: 'c4' },
            ],
        },
        { sessionId: 's_err' },
    );
    assert.equal(dupInst.ok, false);
    assert.ok(dupInst.error.details.some((d) => d.includes('duplicate instanceId')));

    // Invalid variant & invalid theme
    const badVar = validateAndBuildPackOpeningData(
        {
            packId: 'bad-var',
            cards: [
                { cardId: 'mochi', variant: 'holo-gold' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
            ],
        },
        { sessionId: 's_err' },
    );
    assert.equal(badVar.ok, false);

    const badTheme = validateAndBuildPackOpeningData(
        {
            packId: 'bad-theme',
            themeId: 'NEON-99',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
            ],
        },
        { sessionId: 's_err' },
    );
    assert.equal(badTheme.ok, false);
}

// 3. Theme mapping + legacy aliases (`prism-blue` -> index 2, `solar-gold` -> index 1)
{
    assert.equal(resolvePackTheme(undefined).themeIndex, 2);
    assert.equal(resolvePackTheme('CBL-01').themeIndex, 0);
    assert.equal(resolvePackTheme('CRM-02').themeIndex, 1);
    assert.equal(resolvePackTheme('VLT-03').themeIndex, 2);
    assert.equal(resolvePackTheme('EMR-04').themeIndex, 3);
    assert.equal(resolvePackTheme('OBS-05').themeIndex, 4);
    assert.equal(resolvePackTheme('RSE-06').themeIndex, 5);
    assert.equal(resolvePackTheme('prism-blue').themeIndex, 2);
    assert.equal(resolvePackTheme('solar-gold').themeIndex, 1);
    assert.equal(resolvePackTheme('bad-theme').ok, false);
}

// 4. Custom 1-card provider (NOT restricted to 12 cards or 4/3/2/2/1), invalid definition rejection, and snapshot immutability
{
    const customCard = {
        ...MOCHI_CARD,
        id: 'custom-one',
        name: 'Solaris',
        serial: '001/001',
        rarity: 'ultra',
        rarityMark: '★★★',
        rarityLabel: 'ULTRA RARE',
        character: { resourcePath: 'textures/custom/solaris/texture', image: 'custom/solaris.png', rigged: false },
    };
    const singleCatalog = {
        findCardById(id) {
            return id === 'custom-one' ? customCard : undefined;
        },
    };
    const hostCardsInput = [
        { cardId: 'custom-one', variant: 'prism' },
        { cardId: 'custom-one', variant: 'none' },
        { cardId: 'custom-one', variant: 'reverse' },
        { cardId: 'custom-one', variant: 'none' },
        { cardId: 'custom-one', variant: 'none' },
    ];
    const okRes = validateAndBuildPackOpeningData(
        { packId: 'custom-pack', cards: hostCardsInput, isGodPack: true, playAwakening: true },
        { catalog: singleCatalog, sessionId: 's_custom' },
    );
    assert.equal(okRes.ok, true);
    assert.equal(okRes.data.isGodPack, true);
    assert.equal(okRes.data.playAwakening, true);

    // Host mutating its source objects AFTER snapshot creation must not pollute snapshot or freeze host objects
    assert.equal(Object.isFrozen(customCard), false);
    assert.equal(Object.isFrozen(hostCardsInput), false);
    customCard.name = 'MutatedByHost';
    hostCardsInput[0].cardId = 'other';
    assert.equal(okRes.data.entries[0].cardDefinition.name, 'Solaris');
    assert.equal(okRes.data.entries[0].cardDefinition.id, 'custom-one');

    // Invalid custom CardDefinition (missing rigged eyes) must fail
    const badDefCatalog = {
        findCardById() {
            return { ...MOCHI_CARD, character: { resourcePath: 'x', image: 'x', rigged: true } };
        },
    };
    const badDefRes = validateAndBuildPackOpeningData(
        {
            packId: 'bad-def',
            cards: [
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
            ],
        },
        { catalog: badDefCatalog, sessionId: 's_bad_def' },
    );
    assert.equal(badDefRes.ok, false);
}

// 5. God Pack / neutral branding / CardSpreadController requires explicit deck
{
    assert.throws(() => new CardSpreadController(undefined));
    assert.throws(() => new CardSpreadController({ id: 'x', label: 'x', isGodPack: false, themeId: 'CBL-01', entries: [] }));

    // Mixed God Pack must not claim 5-all-high-rarity on PullBanner
    const mixedGod = validateAndBuildPackOpeningData(
        {
            packId: 'mixed-god',
            isGodPack: true,
            cards: [
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'mochi' },
                { cardId: 'astral' },
            ],
        },
        { sessionId: 's_god' },
    );
    assert.equal(mixedGod.ok, true);
    assert.equal(areAllEntriesHighRarity(mixedGod.data.entries), false);
    // Input cards remain unaltered
    assert.equal(mixedGod.data.entries[0].cardDefinition.id, 'mochi');
    assert.equal(mixedGod.data.entries[4].cardDefinition.id, ASTRAL_CARD.id);

    const banner = new PullBannerController();
    banner.showGodPackBanner(false);
    assert.equal(banner.getFrame().title.includes('5 张全高罕'), false);
    banner.showGodPackBanner(true);
    assert.equal(banner.getFrame().title.includes('5 张全高罕'), true);

    assert.equal(HOST_PACK_BRAND.microSpec.includes('GUARANTEED'), false);
    assert.equal(HOST_PACK_BRAND.backHeadline.includes('Guaranteed'), false);
    assert.equal(PACK_BRAND.microSpec.includes('GUARANTEED'), true);
}

// 6. Static dependency graph audit: production core & production component must NOT import demo / TestDeckId / localStorage
{
    const prodDirs = ['assets/scripts/core'];
    for (const dir of prodDirs) {
        const files = fs.readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith('.ts'));
        for (const rel of files) {
            const full = path.join(dir, String(rel));
            const raw = fs.readFileSync(full, 'utf8');
            const code = raw
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/\/\/.*$/gm, '')
                .replace(/'[^'\\]*(?:\\.[^'\\]*)*'|"[^"\\]*(?:\\.[^"\\]*)*"|`[^`\\]*(?:\\.[^`\\]*)*`/g, '');
            assert.equal(/\bfrom\s+['"]cc['"]/.test(raw), false, `${full} must not import cc`);
            assert.equal(
                /\bwindow\b|\bdocument\b|\blocalStorage\b/.test(code),
                false,
                `${full} must not reference DOM/window/localStorage`,
            );
            assert.equal(/DemoFixedDecks|DemoLuckStrategy|FIXED_TEST_DECKS|TestDeckId/.test(code), false, `${full} must not reference Demo fixtures`);
        }
    }

    const prodCocosFiles = [
        'assets/scripts/cocos/opening/PrismPackOpeningComponent.ts',
        'assets/scripts/cocos/opening/OpeningAssetProvider.ts',
        'assets/scripts/cocos/opening/OpeningInputAdapter.ts',
    ];
    for (const file of prodCocosFiles) {
        const raw = fs.readFileSync(file, 'utf8');
        const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        assert.equal(/DemoFixedDecks|DemoLuckStrategy|FIXED_TEST_DECKS|TestDeckId|__PRISM_OPENING_DEBUG__|localStorage/.test(code), false, `${file} must not reference Demo/Debug/localStorage`);
    }
}

console.log('opening-request.test.mjs: ALL PASS');
