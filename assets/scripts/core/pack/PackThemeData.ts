/**
 * Booster pack branding text, 6 theme palettes, God Pack palette, and mascot rig
 * coordinates extracted from `src/cards-config.js:9-44`.
 *
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

export interface PackBrandConfig {
    logo: string;
    seriesCode: string;
    tearHint: string;
    footerLeft: string;
    footerRight: string;
    microSpec: string;
    backHeadline: string;
    backSpec: string;
}

export interface PackTheme {
    name: string;
    code: string;
    color: string;
    highlight: string;
    shadow: string;
}

export interface MascotRigConfig {
    imagePath: string;
    eyeLeft: { x: number; y: number; size: number };
    eyeRight: { x: number; y: number; size: number };
    mouth: { x: number; y: number; width: number };
    sweat: { x: number; y: number; width: number };
}

export const PACK_BRAND: PackBrandConfig = {
    logo: 'PRISM',
    seriesCode: 'ARCHIVE · S01',
    tearHint: '◀ TEAR SEAL ⟶',
    footerLeft: 'SERIES 01 // ARCHIVE',
    footerRight: '5 FOIL CARDS',
    microSpec: 'METALLIZED EDITION · HOLO GUARANTEED',
    backHeadline: '12 Archival Sprites\nHolo Foil or Higher Guaranteed',
    backSpec: 'AUTHENTIC MYLAR FOIL PACK · LOT 2026-S01',
};

/** Neutral presentation copy for host-integrated component mode (no unverified pull guarantees). */
export const HOST_PACK_BRAND: PackBrandConfig = {
    logo: 'PRISM',
    seriesCode: 'SERIES · 01',
    tearHint: '◀ TEAR SEAL ⟶',
    footerLeft: 'PRISM ARCHIVE',
    footerRight: '5 CARDS',
    microSpec: 'METALLIZED EDITION · COLLECTIBLE PACK',
    backHeadline: 'Archival Foil Edition\nCollectible Card Pack',
    backSpec: 'AUTHENTIC MYLAR FOIL PACK',
};

export const PACK_THEMES: readonly PackTheme[] = [
    { name: 'COBALT', code: 'CBL-01', color: '#1e38dc', highlight: '#7ba2ff', shadow: '#081042' },
    { name: 'CRIMSON', code: 'CRM-02', color: '#cc292b', highlight: '#ff8566', shadow: '#3d070c' },
    { name: 'VIOLET', code: 'VLT-03', color: '#5928db', highlight: '#b594ff', shadow: '#180742' },
    { name: 'EMERALD', code: 'EMR-04', color: '#0b7d5e', highlight: '#63ebb9', shadow: '#04291f' },
    { name: 'OBSIDIAN', code: 'OBS-05', color: '#1d2336', highlight: '#8a9bc4', shadow: '#070912' },
    { name: 'ROSE', code: 'RSE-06', color: '#c42b74', highlight: '#ff91c7', shadow: '#3d0823' },
];

/** Visual palette for the black-gold iridescent God Pack mode (`styles.css:615-624`). */
export const GOD_PACK_THEME: PackTheme = {
    name: 'GOD PACK',
    code: 'OMNI',
    color: '#1c172e',
    highlight: '#ffd466',
    shadow: '#0b0914',
};

export const MASCOT_RIG_CONFIG: MascotRigConfig = {
    imagePath: 'textures/mascot',
    eyeLeft: { x: 37.5, y: 45.5, size: 7.4 },
    eyeRight: { x: 54.5, y: 44.5, size: 7.4 },
    mouth: { x: 46.2, y: 52.5, width: 7.2 },
    sweat: { x: 63.0, y: 34.0, width: 6.2 },
};

export function hexToRgb01(hex: string): [number, number, number] {
    const clean = hex.startsWith('#') ? hex.slice(1) : hex;
    if (clean.length !== 6) {
        return [1, 1, 1];
    }
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return [r, g, b];
}
