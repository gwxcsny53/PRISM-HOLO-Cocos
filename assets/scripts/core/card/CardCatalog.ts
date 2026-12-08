/**
 * Authoritative card catalog queries, display-combination indexing, runtime instance ID helpers,
 * and structural/rig validation. All indexes are derived once from `CARD_POOL` in `CardData.ts`.
 *
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import {
    CARD_POOL,
    type CardDefinition,
    type CardFoilVariant,
    type CardRarity,
    type LinearGradientSpec,
    type RadialGradientSpec,
    type StarfieldPatternSpec,
    type WindowLayerSpec,
    isFullArtCard,
} from './CardData';

export { CARD_POOL };

export const CARD_RARITIES: readonly CardRarity[] = Object.freeze([
    'common',
    'rare',
    'holo',
    'ultra',
    'secret',
]);

export const FOIL_VARIANTS: readonly CardFoilVariant[] = Object.freeze([
    'none',
    'reverse',
    'prism',
]);

export const EXPECTED_RARITY_MARKS: Readonly<Record<CardRarity, { mark: string; label: string }>> = Object.freeze({
    common: { mark: '◆', label: 'COMMON' },
    rare: { mark: '◆◆', label: 'RARE' },
    holo: { mark: '◆◆◆', label: 'HOLO RARE' },
    ultra: { mark: '★★★', label: 'ULTRA RARE' },
    secret: { mark: '✦✦✦', label: 'SECRET RARE' },
});

export interface CardDisplayCombination {
    readonly key: string;
    readonly card: CardDefinition;
    readonly variant: CardFoilVariant;
}

export interface CardCatalogValidationResult {
    readonly valid: boolean;
    readonly errors: readonly string[];
}

const CARD_BY_ID: ReadonlyMap<string, CardDefinition> = new Map(CARD_POOL.map((c) => [c.id, c]));
const CARD_BY_SERIAL: ReadonlyMap<string, CardDefinition> = new Map(CARD_POOL.map((c) => [c.serial, c]));
const CARDS_BY_RARITY: Readonly<Record<CardRarity, readonly CardDefinition[]>> = Object.freeze({
    common: Object.freeze(CARD_POOL.filter((c) => c.rarity === 'common')),
    rare: Object.freeze(CARD_POOL.filter((c) => c.rarity === 'rare')),
    holo: Object.freeze(CARD_POOL.filter((c) => c.rarity === 'holo')),
    ultra: Object.freeze(CARD_POOL.filter((c) => c.rarity === 'ultra')),
    secret: Object.freeze(CARD_POOL.filter((c) => c.rarity === 'secret')),
});

const ALL_DISPLAY_COMBINATIONS: readonly CardDisplayCombination[] = Object.freeze(
    CARD_POOL.flatMap((card) =>
        FOIL_VARIANTS.map((variant) =>
            Object.freeze({
                key: makeDisplayCombinationKey(card.id, variant),
                card,
                variant,
            }),
        ),
    ),
);

/** Normalizes original `null`/`undefined` foil variant to `'none'`; rejects invalid variants. */
export function normalizeFoilVariant(raw: CardFoilVariant | string | null | undefined): CardFoilVariant {
    if (raw === null || raw === undefined || raw === '') {
        return 'none';
    }
    if (raw === 'none' || raw === 'reverse' || raw === 'prism') {
        return raw;
    }
    throw new Error(`Invalid foil variant: "${String(raw)}"`);
}

export function getAllCards(): readonly CardDefinition[] {
    return CARD_POOL;
}

export function findCardById(id: string): CardDefinition | undefined {
    return CARD_BY_ID.get(id);
}

export function requireCardById(id: string): CardDefinition {
    const card = CARD_BY_ID.get(id);
    if (!card) {
        throw new Error(`Card id not found in CARD_POOL: "${id}"`);
    }
    return card;
}

export function findCardBySerial(serial: string): CardDefinition | undefined {
    return CARD_BY_SERIAL.get(serial);
}

export function getCardsByRarity(rarity: CardRarity): readonly CardDefinition[] {
    const list = CARDS_BY_RARITY[rarity];
    if (!list) {
        throw new Error(`Invalid rarity: "${String(rarity)}"`);
    }
    return list;
}

/** Display/cache index key (`cardId:variant`); does not define collection/NEW persistence keys. */
export function makeDisplayCombinationKey(cardId: string, variant: CardFoilVariant): string {
    return `${cardId}:${normalizeFoilVariant(variant)}`;
}

export function getAllDisplayCombinations(): readonly CardDisplayCombination[] {
    return ALL_DISPLAY_COMBINATIONS;
}

export function createCardInstanceId(
    prefix: string,
    index: number,
    cardId: string,
    variant: CardFoilVariant,
): string {
    const safePrefix = prefix.trim() || 'card';
    return `${safePrefix}_${index}_${cardId}_${normalizeFoilVariant(variant)}`;
}

function validateStops(label: string, stops: readonly { offset: number; color: string }[], errors: string[]): void {
    if (!Array.isArray(stops) || stops.length === 0) {
        errors.push(`${label}: gradient stops must be non-empty`);
        return;
    }
    let prevOffset = -Infinity;
    for (let i = 0; i < stops.length; i++) {
        const st = stops[i];
        if (!Number.isFinite(st.offset) || st.offset < 0 || st.offset > 1) {
            errors.push(`${label}: stop[${i}] offset out of [0,1]: ${st.offset}`);
        }
        if (st.offset < prevOffset) {
            errors.push(`${label}: stop[${i}] offset ${st.offset} < previous ${prevOffset}`);
        }
        prevOffset = st.offset;
        if (typeof st.color !== 'string' || st.color.trim().length === 0) {
            errors.push(`${label}: stop[${i}] color must be non-empty`);
        }
    }
}

function validateLinearGradient(label: string, grad: LinearGradientSpec, errors: string[]): void {
    if (!grad || !Number.isFinite(grad.angleDeg)) {
        errors.push(`${label}: angleDeg must be finite`);
        return;
    }
    validateStops(label, grad.stops, errors);
}

function validateRadialGradient(label: string, grad: RadialGradientSpec, errors: string[]): void {
    if (!grad) {
        errors.push(`${label}: missing radial gradient`);
        return;
    }
    if (!Number.isFinite(grad.centerXRatio) || !Number.isFinite(grad.centerYRatio)) {
        errors.push(`${label}: radial center must be finite`);
    }
    if (!Number.isFinite(grad.radiusXRatio) || grad.radiusXRatio <= 0 || !Number.isFinite(grad.radiusYRatio) || grad.radiusYRatio <= 0) {
        errors.push(`${label}: radial radii must be finite and > 0`);
    }
    validateStops(label, grad.stops, errors);
}

function validateStarPattern(label: string, pat: StarfieldPatternSpec, errors: string[]): void {
    if (!Number.isFinite(pat.tileSizeRefPx) || pat.tileSizeRefPx <= 0) {
        errors.push(`${label}: tileSizeRefPx must be finite and > 0`);
    }
    if (!Number.isFinite(pat.offsetXRefPx) || !Number.isFinite(pat.offsetYRefPx)) {
        errors.push(`${label}: offsets must be finite`);
    }
    if (!Number.isFinite(pat.dotRadiusRefPx) || pat.dotRadiusRefPx <= 0) {
        errors.push(`${label}: dotRadiusRefPx must be finite and > 0`);
    }
    if (!Number.isFinite(pat.fadeRadiusRefPx) || pat.fadeRadiusRefPx < pat.dotRadiusRefPx) {
        errors.push(`${label}: fadeRadiusRefPx must be >= dotRadiusRefPx`);
    }
    if (typeof pat.color !== 'string' || pat.color.trim().length === 0) {
        errors.push(`${label}: color must be non-empty`);
    }
}

function validateWindowLayer(label: string, layer: WindowLayerSpec, errors: string[]): void {
    if (layer.kind === 'linear') {
        validateLinearGradient(`${label}.linear`, layer.gradient, errors);
    } else if (layer.kind === 'radial') {
        validateRadialGradient(`${label}.radial`, layer.gradient, errors);
    } else if (layer.kind === 'starfield') {
        validateStarPattern(`${label}.starfield`, layer.pattern, errors);
    } else if (layer.kind === 'tiled-linear') {
        if (!Number.isFinite(layer.tile.tileWidthRefPx) || layer.tile.tileWidthRefPx <= 0) {
            errors.push(`${label}.tiled-linear: tileWidthRefPx must be > 0`);
        }
        if (!Number.isFinite(layer.tile.tileHeightRefPx) || layer.tile.tileHeightRefPx <= 0) {
            errors.push(`${label}.tiled-linear: tileHeightRefPx must be > 0`);
        }
        if (!Number.isFinite(layer.tile.offsetXRefPx) || !Number.isFinite(layer.tile.offsetYRefPx)) {
            errors.push(`${label}.tiled-linear: offsets must be finite`);
        }
        validateLinearGradient(`${label}.tiled-linear.gradient`, layer.tile.gradient, errors);
    } else {
        errors.push(`${label}: unknown window layer kind`);
    }
}

function validatePercentPoint(label: string, x: number, y: number, span: number, errors: string[]): void {
    if (!Number.isFinite(x) || x < 0 || x > 100) {
        errors.push(`${label}: x out of [0,100]: ${x}`);
    }
    if (!Number.isFinite(y) || y < 0 || y > 100) {
        errors.push(`${label}: y out of [0,100]: ${y}`);
    }
    if (!Number.isFinite(span) || span <= 0 || span > 100) {
        errors.push(`${label}: size/width out of (0,100]: ${span}`);
    }
}

export function validateCardDefinition(
    card: CardDefinition,
    expectedIndex?: number,
    expectedTotal?: number,
): readonly string[] {
    const errors: string[] = [];
    const prefix = `card[${card?.id ?? '?'}]`;

    if (!card || typeof card.id !== 'string' || card.id.trim().length === 0) {
        return [`${prefix}: missing non-empty id`];
    }

    const reqText: Array<[string, string]> = [
        ['name', card.name],
        ['tag', card.tag],
        ['trait', card.trait],
        ['serial', card.serial],
        ['rarityMark', card.rarityMark],
        ['rarityLabel', card.rarityLabel],
        ['frameBg', card.frameBg],
        ['plaqueBg', card.plaqueBg],
        ['edgeColor', card.edgeColor],
        ['textColor', card.textColor],
        ['windowBg', card.windowBg],
    ];
    for (const [field, val] of reqText) {
        if (typeof val !== 'string' || val.trim().length === 0) {
            errors.push(`${prefix}: ${field} must be non-empty`);
        }
    }

    if (!CARD_RARITIES.includes(card.rarity)) {
        errors.push(`${prefix}: invalid rarity "${String(card.rarity)}"`);
    } else {
        const expectedMeta = EXPECTED_RARITY_MARKS[card.rarity];
        if (card.rarityMark !== expectedMeta.mark) {
            errors.push(`${prefix}: rarityMark "${card.rarityMark}" !== expected "${expectedMeta.mark}"`);
        }
        if (card.rarityLabel !== expectedMeta.label) {
            errors.push(`${prefix}: rarityLabel "${card.rarityLabel}" !== expected "${expectedMeta.label}"`);
        }
    }

    if (expectedIndex !== undefined && expectedTotal !== undefined) {
        const expectedSerial = `${String(expectedIndex + 1).padStart(3, '0')}/${String(expectedTotal).padStart(3, '0')}`;
        if (card.serial !== expectedSerial) {
            errors.push(`${prefix}: serial "${card.serial}" !== expected "${expectedSerial}"`);
        }
    }

    validateLinearGradient(`${prefix}.frameGradient`, card.frameGradient, errors);
    validateLinearGradient(`${prefix}.plaqueGradient`, card.plaqueGradient, errors);
    validateLinearGradient(`${prefix}.windowLinearGradient`, card.windowLinearGradient, errors);
    card.windowRadialLayers.forEach((rad, i) =>
        validateRadialGradient(`${prefix}.windowRadialLayers[${i}]`, rad, errors),
    );
    card.windowStarPatterns?.forEach((pat, i) =>
        validateStarPattern(`${prefix}.windowStarPatterns[${i}]`, pat, errors),
    );
    card.windowLayers?.forEach((layer, i) =>
        validateWindowLayer(`${prefix}.windowLayers[${i}]`, layer, errors),
    );

    if (!card.character) {
        errors.push(`${prefix}: missing character configuration`);
    } else {
        if (!isFullArtCard(card)) {
            if (typeof card.character.resourcePath !== 'string' || card.character.resourcePath.trim().length === 0) {
                errors.push(`${prefix}.character: resourcePath must be non-empty`);
            }
            if (typeof card.character.image !== 'string' || card.character.image.trim().length === 0) {
                errors.push(`${prefix}.character: image must be non-empty`);
            }
        }
        if (card.character.rigged) {
            if (!card.character.eyeLeft || !card.character.eyeRight || !card.character.mouth) {
                errors.push(`${prefix}.character: rigged=true requires eyeLeft, eyeRight, and mouth`);
            } else {
                validatePercentPoint(
                    `${prefix}.character.eyeLeft`,
                    card.character.eyeLeft.x,
                    card.character.eyeLeft.y,
                    card.character.eyeLeft.size,
                    errors,
                );
                validatePercentPoint(
                    `${prefix}.character.eyeRight`,
                    card.character.eyeRight.x,
                    card.character.eyeRight.y,
                    card.character.eyeRight.size,
                    errors,
                );
                validatePercentPoint(
                    `${prefix}.character.mouth`,
                    card.character.mouth.x,
                    card.character.mouth.y,
                    card.character.mouth.width,
                    errors,
                );
            }
        } else {
            if (card.character.eyeLeft) {
                validatePercentPoint(
                    `${prefix}.character.eyeLeft`,
                    card.character.eyeLeft.x,
                    card.character.eyeLeft.y,
                    card.character.eyeLeft.size,
                    errors,
                );
            }
            if (card.character.eyeRight) {
                validatePercentPoint(
                    `${prefix}.character.eyeRight`,
                    card.character.eyeRight.x,
                    card.character.eyeRight.y,
                    card.character.eyeRight.size,
                    errors,
                );
            }
            if (card.character.mouth) {
                validatePercentPoint(
                    `${prefix}.character.mouth`,
                    card.character.mouth.x,
                    card.character.mouth.y,
                    card.character.mouth.width,
                    errors,
                );
            }
        }
    }

    return errors;
}

/** Validates an entire card catalog (defaults to authoritative `CARD_POOL`). */
export function validateCardCatalog(pool: readonly CardDefinition[] = CARD_POOL): CardCatalogValidationResult {
    const errors: string[] = [];
    const seenIds = new Set<string>();
    const seenSerials = new Set<string>();

    if (pool.length === 0) {
        errors.push('catalog: pool must not be empty');
    }

    for (let i = 0; i < pool.length; i++) {
        const card = pool[i];
        if (seenIds.has(card.id)) {
            errors.push(`catalog: duplicate card id "${card.id}"`);
        }
        seenIds.add(card.id);

        if (seenSerials.has(card.serial)) {
            errors.push(`catalog: duplicate serial "${card.serial}"`);
        }
        seenSerials.add(card.serial);

        errors.push(...validateCardDefinition(card, i, pool.length));
    }

    return {
        valid: errors.length === 0,
        errors,
    };
}

export function assertValidCardCatalog(pool: readonly CardDefinition[] = CARD_POOL): void {
    const result = validateCardCatalog(pool);
    if (!result.valid) {
        throw new Error(`Card catalog validation failed:\n${result.errors.join('\n')}`);
    }
}
