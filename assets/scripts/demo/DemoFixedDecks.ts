/**
 * Fixed Demo test decks extracted from production runtime (`CardSpreadController.ts`).
 * Used exclusively by `PackOpening.scene` Demo and core regression tests.
 *
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import {
    ASTRAL_CARD,
    EMBER_CARD,
    FACET_CARD,
    HELIOS_CARD,
    MOCHI_CARD,
    NIMBUS_CARD,
    ORBIT_CARD,
    PRISMIX_CARD,
    SPROUT_CARD,
    TIDE_CARD,
    VORTEX_CARD,
    VOXEL_CARD,
} from '../core/card/CardData';
import type { PackCardEntry, PackOpeningData } from '../core/opening/PackOpeningTypes';

export type TestDeckId = 'mixed' | 'foil-variant' | 'all-high-rarity' | 'catalog-a' | 'catalog-b';

export interface DemoPackOpeningData extends PackOpeningData {
    readonly id: TestDeckId;
    readonly themeId: 'prism-blue' | 'solar-gold';
}

const FIXED_MIXED_ENTRIES: readonly PackCardEntry[] = [
    { instanceId: 'mixed_0_astral', cardDefinition: ASTRAL_CARD, foilVariant: 'none' },
    { instanceId: 'mixed_1_helios', cardDefinition: HELIOS_CARD, foilVariant: 'none' },
    { instanceId: 'mixed_2_orbit', cardDefinition: ORBIT_CARD, foilVariant: 'none' },
    { instanceId: 'mixed_3_blaze', cardDefinition: EMBER_CARD, foilVariant: 'none' },
    { instanceId: 'mixed_4_mochi', cardDefinition: MOCHI_CARD, foilVariant: 'none' },
];

const FIXED_FOIL_ENTRIES: readonly PackCardEntry[] = [
    { instanceId: 'foil_0_mochi_none', cardDefinition: MOCHI_CARD, foilVariant: 'none' },
    { instanceId: 'foil_1_mochi_reverse', cardDefinition: MOCHI_CARD, foilVariant: 'reverse' },
    { instanceId: 'foil_2_mochi_prism', cardDefinition: MOCHI_CARD, foilVariant: 'prism' },
    { instanceId: 'foil_3_prismix_none', cardDefinition: PRISMIX_CARD, foilVariant: 'none' },
    { instanceId: 'foil_4_astral_prism', cardDefinition: ASTRAL_CARD, foilVariant: 'prism' },
];

const FIXED_HIGH_RARITY_ENTRIES: readonly PackCardEntry[] = [
    { instanceId: 'high_0_astral_prism', cardDefinition: ASTRAL_CARD, foilVariant: 'prism' },
    { instanceId: 'high_1_prismix_none', cardDefinition: PRISMIX_CARD, foilVariant: 'none' },
    { instanceId: 'high_2_helios_reverse', cardDefinition: HELIOS_CARD, foilVariant: 'reverse' },
    { instanceId: 'high_3_orbit_prism', cardDefinition: ORBIT_CARD, foilVariant: 'prism' },
    { instanceId: 'high_4_orbit_none', cardDefinition: ORBIT_CARD, foilVariant: 'none' },
];

const FIXED_CATALOG_A_ENTRIES: readonly PackCardEntry[] = [
    { instanceId: 'catA_0_voxel_none', cardDefinition: VOXEL_CARD, foilVariant: 'none' },
    { instanceId: 'catA_1_sprout_none', cardDefinition: SPROUT_CARD, foilVariant: 'none' },
    { instanceId: 'catA_2_cloudy_none', cardDefinition: NIMBUS_CARD, foilVariant: 'none' },
    { instanceId: 'catA_3_ripple_reverse', cardDefinition: TIDE_CARD, foilVariant: 'reverse' },
    { instanceId: 'catA_4_nebula_none', cardDefinition: VORTEX_CARD, foilVariant: 'none' },
];

const FIXED_CATALOG_B_ENTRIES: readonly PackCardEntry[] = [
    { instanceId: 'catB_0_amethyst_none', cardDefinition: FACET_CARD, foilVariant: 'none' },
    { instanceId: 'catB_1_ripple_none', cardDefinition: TIDE_CARD, foilVariant: 'none' },
    { instanceId: 'catB_2_voxel_prism', cardDefinition: VOXEL_CARD, foilVariant: 'prism' },
    { instanceId: 'catB_3_mochi_reverse', cardDefinition: MOCHI_CARD, foilVariant: 'reverse' },
    { instanceId: 'catB_4_saturn_none', cardDefinition: ORBIT_CARD, foilVariant: 'none' },
];

export const FIXED_TEST_DECKS: Record<TestDeckId, DemoPackOpeningData> = {
    mixed: {
        id: 'mixed',
        label: '普通混合包 (Astral..Mochi)',
        isGodPack: false,
        themeId: 'prism-blue',
        entries: FIXED_MIXED_ENTRIES,
    },
    'foil-variant': {
        id: 'foil-variant',
        label: '异画测试包 (3×Mochi异画+Ultra/Secret)',
        isGodPack: false,
        themeId: 'solar-gold',
        entries: FIXED_FOIL_ENTRIES,
    },
    'all-high-rarity': {
        id: 'all-high-rarity',
        label: '全高罕测试包 (全手动揭晓)',
        isGodPack: true,
        themeId: 'prism-blue',
        entries: FIXED_HIGH_RARITY_ENTRIES,
    },
    'catalog-a': {
        id: 'catalog-a',
        label: '扩展图鉴包 A (Voxel..Vortex)',
        isGodPack: false,
        themeId: 'prism-blue',
        entries: FIXED_CATALOG_A_ENTRIES,
    },
    'catalog-b': {
        id: 'catalog-b',
        label: '扩展图鉴包 B (Facet/Tide/Voxel/Mochi/Orbit)',
        isGodPack: false,
        themeId: 'solar-gold',
        entries: FIXED_CATALOG_B_ENTRIES,
    },
};

export function getFixedTestDeck(id: TestDeckId): DemoPackOpeningData {
    const deck = FIXED_TEST_DECKS[id];
    if (!deck) {
        throw new Error(`Unknown test deck id: "${String(id)}"`);
    }
    return deck;
}
