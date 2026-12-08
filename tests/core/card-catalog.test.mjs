import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

registerHooks({
    resolve(specifier, context, nextResolve) {
        if ((specifier.startsWith('./') || specifier.startsWith('../')) && !specifier.endsWith('.ts') && context.parentURL?.includes('/assets/scripts/')) {
            return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
    },
});

const {
    CARD_POOL,
    FOIL_VARIANT_LABELS,
    RARITY_META,
    REPRESENTATIVE_CARDS,
    getCardById,
    isCharacterRigActive,
    isFullArtCard,
    resolveFullArtResourcePath,
} = await import('../../assets/scripts/core/card/CardData.ts');
const {
    CARD_RARITIES,
    FOIL_VARIANTS,
    assertValidCardCatalog,
    createCardInstanceId,
    findCardById,
    findCardBySerial,
    getAllCards,
    getAllDisplayCombinations,
    getCardsByRarity,
    makeDisplayCombinationKey,
    normalizeFoilVariant,
    requireCardById,
    validateCardCatalog,
    validateCardDefinition,
} = await import('../../assets/scripts/core/card/CardCatalog.ts');
const { resolveCardHoloConfig } = await import('../../assets/scripts/core/card/CardHoloData.ts');
const { CardMotionController } = await import('../../assets/scripts/core/card/CardMotionController.ts');
const { CardSpreadController } = await import('../../assets/scripts/core/card/CardSpreadController.ts');
const { FIXED_TEST_DECKS, getFixedTestDeck } = await import('../../assets/scripts/demo/DemoFixedDecks.ts');

const snapshotPath = path.resolve('local/reference/s3.1/original-catalog-snapshot.json');
const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));

// 1. Complete 12-card catalog order, IDs, serials, and rarity distribution (4/3/2/2/1)
{
    assertValidCardCatalog();
    assert.equal(CARD_POOL.length, 12);
    assert.equal(getAllCards(), CARD_POOL);
    assert.equal(Object.isFrozen(CARD_POOL), true);
    assert.equal(Object.isFrozen(REPRESENTATIVE_CARDS), true);

    assert.deepEqual(
        CARD_POOL.map((c) => c.id),
        ['mochi', 'voxel', 'sprout', 'cloudy', 'blaze', 'ripple', 'amethyst', 'saturn', 'nebula', 'prismix', 'helios', 'astral'],
    );
    assert.deepEqual(
        CARD_POOL.map((c) => c.name),
        ['Mochi', 'Voxel', 'Sprout', 'Nimbus', 'Ember', 'Tide', 'Facet', 'Orbit', 'Vortex', 'Prismix', 'Helios', 'Astral'],
    );
    assert.equal(getCardsByRarity('common').length, 4);
    assert.equal(getCardsByRarity('rare').length, 3);
    assert.equal(getCardsByRarity('holo').length, 2);
    assert.equal(getCardsByRarity('ultra').length, 2);
    assert.equal(getCardsByRarity('secret').length, 1);

    // ID vs display name non-confusion
    assert.equal(requireCardById('cloudy').name, 'Nimbus');
    assert.equal(requireCardById('blaze').name, 'Ember');
    assert.equal(requireCardById('ripple').name, 'Tide');
    assert.equal(requireCardById('amethyst').name, 'Facet');
    assert.equal(requireCardById('saturn').name, 'Orbit');
    assert.equal(requireCardById('nebula').name, 'Vortex');
}

// 2. Field-by-field parity against independent read-only original snapshot
{
    assert.deepEqual(RARITY_META, snapshot.RARITY_META);
    assert.equal(CARD_POOL.length, snapshot.CARD_POOL.length);

    for (let i = 0; i < snapshot.CARD_POOL.length; i++) {
        const orig = snapshot.CARD_POOL[i];
        const card = CARD_POOL[i];
        assert.equal(card.id, orig.id, `index ${i} id`);
        assert.equal(card.name, orig.name, `${orig.id} name`);
        assert.equal(card.tag, orig.tag, `${orig.id} tag`);
        assert.equal(card.trait, orig.trait, `${orig.id} trait`);
        assert.equal(card.serial, orig.serial, `${orig.id} serial`);
        assert.equal(card.rarity, orig.rarity, `${orig.id} rarity`);
        assert.equal(card.rarityMark, orig.rarityMark, `${orig.id} rarityMark`);
        assert.equal(card.rarityLabel, orig.rarityLabel, `${orig.id} rarityLabel`);
        assert.equal(card.frameBg, orig.frameBg, `${orig.id} frameBg`);
        assert.equal(card.plaqueBg, orig.plaqueBg, `${orig.id} plaqueBg`);
        assert.equal(card.edgeColor, orig.edgeColor, `${orig.id} edgeColor`);
        assert.equal(card.textColor, orig.textColor, `${orig.id} textColor`);
        assert.equal(card.windowBg, orig.windowBg, `${orig.id} windowBg`);

        assert.equal(card.character.image, orig.character.image, `${orig.id} character.image`);
        assert.equal(card.character.rigged, orig.character.rigged, `${orig.id} character.rigged`);
        assert.deepEqual(card.character.eyeLeft, orig.character.eyeLeft, `${orig.id} eyeLeft`);
        assert.deepEqual(card.character.eyeRight, orig.character.eyeRight, `${orig.id} eyeRight`);
        assert.deepEqual(card.character.mouth, orig.character.mouth, `${orig.id} mouth`);

        const expectedResourcePath =
            orig.id === 'prismix' ? 'textures/mascot/texture' : `textures/cards/${orig.id}/texture`;
        assert.equal(card.character.resourcePath, expectedResourcePath, `${orig.id} resourcePath`);
    }
}

// 3. Strict lookup, invalid input rejection, and Prismix mascot reuse
{
    assert.equal(findCardById('nonexistent'), undefined);
    assert.throws(() => requireCardById('nonexistent'));
    assert.throws(() => getCardById('nonexistent'));
    assert.throws(() => requireCardById('nimbus'));
    assert.equal(findCardBySerial('004/012')?.id, 'cloudy');
    assert.equal(findCardBySerial('999/012'), undefined);
    assert.throws(() => getCardsByRarity('mythic'));

    const prismix = requireCardById('prismix');
    assert.equal(prismix.character.resourcePath, 'textures/mascot/texture');
    assert.equal(prismix.character.image, 'assets/characters/mascot.png');
}

// 4. Foil variants, 36 display combinations, 15 holo cascades, and auto-flip rules
{
    assert.deepEqual(FOIL_VARIANTS, ['none', 'reverse', 'prism']);
    assert.equal(normalizeFoilVariant(null), 'none');
    assert.equal(normalizeFoilVariant(undefined), 'none');
    assert.equal(normalizeFoilVariant('reverse'), 'reverse');
    assert.equal(normalizeFoilVariant('prism'), 'prism');
    assert.throws(() => normalizeFoilVariant('holo-invalid'));
    assert.equal(FOIL_VARIANT_LABELS.none, '');
    assert.equal(FOIL_VARIANT_LABELS.reverse, '逆闪异画');
    assert.equal(FOIL_VARIANT_LABELS.prism, '棱镜星尘');

    const combos = getAllDisplayCombinations();
    assert.equal(combos.length, 36);
    const keys = new Set(combos.map((c) => c.key));
    assert.equal(keys.size, 36);
    assert.equal(makeDisplayCombinationKey('cloudy', null), 'cloudy:none');

    // Verify all 15 rarity x variant holo configurations resolve cleanly
    for (const r of CARD_RARITIES) {
        for (const v of FOIL_VARIANTS) {
            const cfg = resolveCardHoloConfig(r, v);
            assert.ok(Number.isFinite(cfg.opacityBase) && cfg.opacityBase >= 0);
            assert.ok(Number.isFinite(cfg.opacityHyp) && cfg.opacityHyp >= 0);
            assert.ok(Number.isFinite(cfg.brightness) && cfg.brightness > 0);
        }
    }

    // Common None auto-flips; Common Reverse/Prism and all non-Common remain manual reveal
    const motion = new CardMotionController(requireCardById('voxel'));
    motion.resetForCard(requireCardById('voxel'), { variant: 'none', settled: true });
    assert.equal(motion.shouldAutoFlip(), true);

    motion.resetForCard(requireCardById('voxel'), { variant: 'reverse', settled: true });
    assert.equal(motion.shouldAutoFlip(), false);

    motion.resetForCard(requireCardById('voxel'), { variant: 'prism', settled: true });
    assert.equal(motion.shouldAutoFlip(), false);

    motion.resetForCard(requireCardById('ripple'), { variant: 'none', settled: true });
    assert.equal(motion.shouldAutoFlip(), false);
}

// 5. Validation edge cases: unrigged, missing rig on rigged=true, full-art paths, bad serials
{
    const base = requireCardById('voxel');
    const unrigged = {
        ...base,
        character: { resourcePath: base.character.resourcePath, image: base.character.image, rigged: false },
    };
    assert.equal(isCharacterRigActive(unrigged), false);
    assert.deepEqual(validateCardDefinition(unrigged, 1, 12), []);

    const badRigged = {
        ...base,
        character: { resourcePath: base.character.resourcePath, image: base.character.image, rigged: true },
    };
    assert.ok(validateCardDefinition(badRigged, 1, 12).length > 0);

    const fullArtMetaOnly = { ...base, fullArtImage: 'assets/custom/demo-card.png' };
    assert.equal(isFullArtCard(fullArtMetaOnly), true);
    assert.equal(resolveFullArtResourcePath(fullArtMetaOnly), 'textures/custom/demo-card/texture');

    const fullArtExplicit = {
        ...base,
        fullArtImage: 'assets/custom/demo-card.png',
        fullArtResourcePath: 'textures/test/explicit-full/texture',
    };
    assert.equal(resolveFullArtResourcePath(fullArtExplicit), 'textures/test/explicit-full/texture');
    assert.equal(isFullArtCard(base), false);
    assert.equal(resolveFullArtResourcePath(base), null);

    const dupIdPool = [...CARD_POOL.slice(0, 11), { ...CARD_POOL[0], serial: '012/012' }];
    assert.equal(validateCardCatalog(dupIdPool).valid, false);
}

// 6. Runtime instanceId uniqueness & new catalog-a / catalog-b fixed test decks
{
    const id1 = createCardInstanceId('pack1', 0, 'mochi', 'none');
    const id2 = createCardInstanceId('pack1', 1, 'mochi', 'none');
    assert.notEqual(id1, id2);

    const catA = getFixedTestDeck('catalog-a');
    const catB = getFixedTestDeck('catalog-b');
    assert.equal(catA.entries.length, 5);
    assert.equal(catB.entries.length, 5);
    assert.equal(catA.isGodPack, false);
    assert.equal(catB.isGodPack, false);

    const coveredNewIds = new Set([...catA.entries, ...catB.entries].map((e) => e.cardDefinition.id));
    for (const newId of ['voxel', 'sprout', 'cloudy', 'ripple', 'amethyst', 'nebula']) {
        assert.ok(coveredNewIds.has(newId), `catalog-a/b covers ${newId}`);
    }

    const allInstanceIds = Object.values(FIXED_TEST_DECKS).flatMap((d) => d.entries.map((e) => e.instanceId));
    assert.equal(new Set(allInstanceIds).size, allInstanceIds.length, 'all fixed deck instanceIds unique');
    assert.equal(FIXED_TEST_DECKS['all-high-rarity'].isGodPack, true);
    assert.throws(() => getFixedTestDeck('unknown-deck'));

    const spread = new CardSpreadController(catA, () => 0.5);
    assert.equal(spread.getDeck().id, 'catalog-a');
}

console.log('card-catalog.test.mjs: ALL PASS');
