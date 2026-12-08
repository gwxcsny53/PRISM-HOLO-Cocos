/**
 * Pure TypeScript validation, theme resolution, and immutable snapshot builder
 * for `PackOpeningRequest`.
 *
 * Zero dependency on `cc`, `DOM`, `window`, or Demo fixtures.
 */

import {
    createCardInstanceId,
    findCardById,
    normalizeFoilVariant,
    validateCardDefinition,
} from '../card/CardCatalog';
import {
    type CardDefinition,
    type CardFoilVariant,
    type LinearGradientSpec,
    type RadialGradientSpec,
    type StarfieldPatternSpec,
    type WindowLayerSpec,
} from '../card/CardData';
import { PACK_THEMES, type PackTheme } from '../pack/PackThemeData';
import type {
    CardDefinitionProvider,
    OpeningCardSnapshot,
    OpeningError,
    PackCardEntry,
    PackOpeningData,
    PackOpeningRequest,
} from './PackOpeningTypes';

export const REQUIRED_OPENING_CARD_COUNT = 5;

export const DEFAULT_CARD_CATALOG_PROVIDER: CardDefinitionProvider = {
    findCardById(id: string): CardDefinition | undefined {
        return findCardById(id);
    },
};

export interface ThemeResolution {
    readonly ok: true;
    readonly themeIndex: number;
    readonly themeCode: string;
}

export interface ThemeResolutionError {
    readonly ok: false;
    readonly message: string;
}

/**
 * Resolves a theme code, theme name, or legacy S2/S3.1 alias (`prism-blue` / `solar-gold`)
 * against the supplied per-instance `themeCatalog` (default `PACK_THEMES`).
 */
export function resolvePackTheme(
    themeId?: string,
    themeCatalog: readonly PackTheme[] = PACK_THEMES,
    defaultThemeId?: string,
): ThemeResolution | ThemeResolutionError {
    const catalog = themeCatalog.length > 0 ? themeCatalog : PACK_THEMES;
    if (themeId === undefined) {
        if (defaultThemeId !== undefined) {
            return resolvePackTheme(defaultThemeId, catalog);
        }
        const vltIdx = catalog.findIndex((t) => t.code.toUpperCase() === 'VLT-03');
        const idx = vltIdx >= 0 ? vltIdx : Math.min(2, catalog.length - 1);
        return { ok: true, themeIndex: idx, themeCode: catalog[idx].code };
    }
    if (typeof themeId !== 'string') {
        return { ok: false, message: `Invalid themeId type: ${typeof themeId}` };
    }
    const trimmed = themeId.trim();
    if (!trimmed) {
        return { ok: false, message: 'themeId must not be an empty string when provided' };
    }

    // Legacy compatibility aliases preserving exact S2/S3.1 visual mapping (`PackOpeningController.ts:1163`)
    let lookupTarget = trimmed;
    if (trimmed === 'prism-blue') {
        lookupTarget = 'VLT-03';
    } else if (trimmed === 'solar-gold') {
        lookupTarget = 'CRM-02';
    }

    const upper = lookupTarget.toUpperCase();
    for (let i = 0; i < catalog.length; i++) {
        const t = catalog[i];
        if (t.code.toUpperCase() === upper || t.name.toUpperCase() === upper) {
            return { ok: true, themeIndex: i, themeCode: t.code };
        }
    }

    const validCodes = catalog.map((t) => t.code).join(', ');
    return {
        ok: false,
        message: `Unknown pack themeId "${trimmed}". Expected one of ${validCodes}, prism-blue, solar-gold.`,
    };
}

function cloneLinearGradient(g: LinearGradientSpec): LinearGradientSpec {
    return {
        angleDeg: g.angleDeg,
        stops: g.stops.map((s) => ({ offset: s.offset, color: s.color })),
    };
}

function cloneRadialGradient(g: RadialGradientSpec): RadialGradientSpec {
    return {
        centerXRatio: g.centerXRatio,
        centerYRatio: g.centerYRatio,
        radiusXRatio: g.radiusXRatio,
        radiusYRatio: g.radiusYRatio,
        stops: g.stops.map((s) => ({ offset: s.offset, color: s.color })),
    };
}

function cloneStarfieldPattern(p: StarfieldPatternSpec): StarfieldPatternSpec {
    return {
        tileSizeRefPx: p.tileSizeRefPx,
        offsetXRefPx: p.offsetXRefPx,
        offsetYRefPx: p.offsetYRefPx,
        dotRadiusRefPx: p.dotRadiusRefPx,
        fadeRadiusRefPx: p.fadeRadiusRefPx,
        color: p.color,
    };
}

function cloneWindowLayer(layer: WindowLayerSpec): WindowLayerSpec {
    if (layer.kind === 'linear') {
        return { kind: 'linear', gradient: cloneLinearGradient(layer.gradient) };
    }
    if (layer.kind === 'radial') {
        return { kind: 'radial', gradient: cloneRadialGradient(layer.gradient) };
    }
    if (layer.kind === 'starfield') {
        return { kind: 'starfield', pattern: cloneStarfieldPattern(layer.pattern) };
    }
    return {
        kind: 'tiled-linear',
        tile: {
            tileWidthRefPx: layer.tile.tileWidthRefPx,
            tileHeightRefPx: layer.tile.tileHeightRefPx,
            offsetXRefPx: layer.tile.offsetXRefPx,
            offsetYRefPx: layer.tile.offsetYRefPx,
            gradient: cloneLinearGradient(layer.tile.gradient),
        },
    };
}

/**
 * Creates a deep-cloned runtime snapshot of a plain `CardDefinition` so later mutations
 * by the host to its source objects cannot corrupt an in-progress or cached opening.
 * Never freezes host objects or Cocos Assets.
 */
export function cloneCardDefinitionSnapshot(card: CardDefinition): CardDefinition {
    return {
        id: card.id,
        name: card.name,
        tag: card.tag,
        trait: card.trait,
        serial: card.serial,
        rarity: card.rarity,
        rarityMark: card.rarityMark,
        rarityLabel: card.rarityLabel,
        frameBg: card.frameBg,
        plaqueBg: card.plaqueBg,
        edgeColor: card.edgeColor,
        textColor: card.textColor,
        windowBg: card.windowBg,
        frameGradient: cloneLinearGradient(card.frameGradient),
        plaqueGradient: cloneLinearGradient(card.plaqueGradient),
        windowLinearGradient: cloneLinearGradient(card.windowLinearGradient),
        windowRadialLayers: card.windowRadialLayers.map(cloneRadialGradient),
        windowStarPatterns: card.windowStarPatterns
            ? card.windowStarPatterns.map(cloneStarfieldPattern)
            : undefined,
        windowLayers: card.windowLayers ? card.windowLayers.map(cloneWindowLayer) : undefined,
        hasGoldInnerFrame: card.hasGoldInnerFrame,
        character: {
            resourcePath: card.character.resourcePath,
            image: card.character.image,
            rigged: card.character.rigged,
            eyeLeft: card.character.eyeLeft ? { ...card.character.eyeLeft } : undefined,
            eyeRight: card.character.eyeRight ? { ...card.character.eyeRight } : undefined,
            mouth: card.character.mouth ? { ...card.character.mouth } : undefined,
        },
        fullArtImage: card.fullArtImage,
        fullArtResourcePath: card.fullArtResourcePath,
    };
}

export interface ValidateRequestSuccess {
    readonly ok: true;
    readonly data: PackOpeningData;
    readonly cards: readonly OpeningCardSnapshot[];
    readonly themeIndex: number;
    readonly themeCode: string;
}

export interface ValidateRequestFailure {
    readonly ok: false;
    readonly error: OpeningError;
}

export type ValidateRequestResult = ValidateRequestSuccess | ValidateRequestFailure;

function makeInvalidError(
    message: string,
    sessionId: string,
    packId: string | undefined,
    details: readonly string[],
): ValidateRequestFailure {
    return {
        ok: false,
        error: {
            code: 'INVALID_REQUEST',
            phase: 'validate',
            message,
            sessionId,
            packId,
            details,
        },
    };
}

/**
 * Strictly validates a host `PackOpeningRequest`, looks up every card from `catalog`
 * (without falling back to Mochi), preserves exact input order (`slot = 4 - inputIndex`),
 * enforces unique runtime `instanceId`s, and builds an isolated snapshot.
 */
export function validateAndBuildPackOpeningData(
    request: PackOpeningRequest,
    options: {
        catalog?: CardDefinitionProvider;
        sessionId: string;
        themes?: readonly PackTheme[];
        defaultThemeId?: string;
    },
): ValidateRequestResult {
    const sessionId = options.sessionId;
    const catalog = options.catalog ?? DEFAULT_CARD_CATALOG_PROVIDER;

    if (!request || typeof request !== 'object') {
        return makeInvalidError('PackOpeningRequest must be a non-null object', sessionId, undefined, [
            'request must be an object',
        ]);
    }

    const errors: string[] = [];
    const packId = typeof request.packId === 'string' ? request.packId.trim() : '';
    if (!packId) {
        errors.push('packId must be a non-empty string');
    }

    const themeRes = resolvePackTheme(request.themeId, options.themes, options.defaultThemeId);
    if (!themeRes.ok) {
        errors.push(themeRes.message);
    }

    if (!Array.isArray(request.cards)) {
        errors.push('cards must be an array of 5 items');
    } else if (request.cards.length !== REQUIRED_OPENING_CARD_COUNT) {
        errors.push(`cards must contain exactly ${REQUIRED_OPENING_CARD_COUNT} items, got ${request.cards.length}`);
    }

    if (errors.length > 0 || !themeRes.ok) {
        return makeInvalidError(errors[0] ?? 'Invalid pack opening request', sessionId, packId || undefined, errors);
    }

    const entries: PackCardEntry[] = [];
    const snapshots: OpeningCardSnapshot[] = [];
    const seenInstanceIds = new Set<string>();

    for (let i = 0; i < request.cards.length; i++) {
        const input = request.cards[i];
        if (!input || typeof input !== 'object') {
            errors.push(`cards[${i}] must be an object`);
            continue;
        }

        const rawId = typeof input.cardId === 'string' ? input.cardId.trim() : '';
        if (!rawId) {
            errors.push(`cards[${i}].cardId must be a non-empty string`);
            continue;
        }

        let variant: CardFoilVariant = 'none';
        try {
            variant = normalizeFoilVariant(input.variant);
        } catch (err) {
            errors.push(`cards[${i}].variant: ${(err as Error).message}`);
            continue;
        }

        const foundDef = catalog.findCardById(rawId);
        if (!foundDef) {
            errors.push(`cards[${i}]: unknown cardId "${rawId}"`);
            continue;
        }

        const defErrors = validateCardDefinition(foundDef);
        if (defErrors.length > 0) {
            for (const de of defErrors) {
                errors.push(`cards[${i}]: ${de}`);
            }
            continue;
        }

        let instanceId: string;
        if (input.instanceId !== undefined) {
            if (typeof input.instanceId !== 'string' || input.instanceId.trim().length === 0) {
                errors.push(`cards[${i}].instanceId must be a non-empty string when provided`);
                continue;
            }
            instanceId = input.instanceId.trim();
        } else {
            instanceId = createCardInstanceId(sessionId, i, foundDef.id, variant);
        }

        if (seenInstanceIds.has(instanceId)) {
            errors.push(`cards[${i}]: duplicate instanceId "${instanceId}"`);
            continue;
        }
        seenInstanceIds.add(instanceId);

        const defCopy = cloneCardDefinitionSnapshot(foundDef);
        const slot = 4 - i;

        entries.push({
            instanceId,
            cardDefinition: defCopy,
            foilVariant: variant,
        });
        snapshots.push({
            instanceId,
            cardId: defCopy.id,
            variant,
            rarity: defCopy.rarity,
            name: defCopy.name,
            serial: defCopy.serial,
            inputIndex: i,
            slot,
        });
    }

    if (errors.length > 0) {
        return makeInvalidError(errors[0], sessionId, packId, errors);
    }

    const label =
        typeof request.label === 'string' && request.label.trim().length > 0
            ? request.label.trim()
            : packId;

    const data: PackOpeningData = {
        id: packId,
        label,
        isGodPack: Boolean(request.isGodPack),
        themeId: themeRes.themeCode,
        themeIndex: themeRes.themeIndex,
        playAwakening: Boolean(request.playAwakening),
        entries,
    };

    return {
        ok: true,
        data,
        cards: snapshots,
        themeIndex: themeRes.themeIndex,
        themeCode: themeRes.themeCode,
    };
}

/** Returns true iff all cards in the pack have `holo`, `ultra`, or `secret` rarity. */
export function areAllEntriesHighRarity(entries: readonly PackCardEntry[]): boolean {
    if (entries.length === 0) return false;
    for (let i = 0; i < entries.length; i++) {
        const r = entries[i].cardDefinition.rarity;
        if (r !== 'holo' && r !== 'ultra' && r !== 'secret') {
            return false;
        }
    }
    return true;
}
