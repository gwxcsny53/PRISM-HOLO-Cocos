/**
 * Pure TypeScript 5-card responsive fan layout ported from
 * `F:\proj\prism-holo-pack\src\main.js:1136-1179`.
 *
 * Supports desktop wide fan, narrow overlapping tight fan (`isTight`),
 * and mobile portrait 2-1-2 layout (`vh > vw * 1.15`).
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import type { CardFanPose } from './CardMotionController';

export const PORTRAIT_ASPECT_THRESHOLD = 1.15;

export interface ComputedFanSlot extends CardFanPose {
    slot: number;
    isPortrait: boolean;
    isTight: boolean;
}

const PORTRAIT_GRID: ReadonlyArray<readonly [number, number, number]> = [
    [-1, -1, -4],
    [1, -1, 4],
    [0, 0, 0],
    [-1, 1, 3],
    [1, 1, -3],
];

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

/**
 * Exact port of `computeFanSlot` (`src/main.js:1136-1179`) for any `slot in [0, total - 1]`.
 */
export function computeFanSlotPose(
    slot: number,
    totalCards: number,
    viewportWidthCss: number,
    viewportHeightCss: number,
    referenceCardWidthCss: number,
): ComputedFanSlot {
    const total = Math.max(1, totalCards);
    const clampedSlot = Math.max(0, Math.min(total - 1, slot));
    const offsetIdx = clampedSlot - (total - 1) / 2;
    const vw = Math.max(120, viewportWidthCss);
    const vh = Math.max(120, viewportHeightCss);
    const baseW = Math.max(24, referenceCardWidthCss);

    if (vh > vw * PORTRAIT_ASPECT_THRESHOLD) {
        const rawTargetW = Math.min((vw - 34) / 2, (vh - 170) / 2.72 / 1.4, baseW);
        const targetW = Math.max(24, rawTargetW);
        const grid = PORTRAIT_GRID[clampedSlot] ?? [0, 0, 0];
        const gx = grid[0];
        const gy = grid[1];
        const grz = grid[2];
        return {
            slot: clampedSlot,
            isPortrait: true,
            isTight: false,
            x: gx * (targetW / 2 + 5),
            y: -12 + gy * targetW * 1.4 * 0.85,
            z: gx || gy ? 0 : 40,
            rx: 0,
            ry: 0,
            rz: grz,
            s: targetW / baseW,
        };
    }

    const s = clamp((vw - 48) / (baseW * (1 + (total - 1) * 1.08)), 0.6, 1);
    const scaledW = baseW * s;
    const denom = Math.max(1, total - 1);
    const idealStep = Math.min(scaledW * 1.08, (vw - 40 - scaledW) / denom);
    const isTight = idealStep < scaledW;
    const halfEnds = (total - 1) / 2;
    const leanRad = (halfEnds * 7 * Math.PI) / 180;
    const perspBoost = 1400 / (1400 - halfEnds * 40);
    const tightMaxStep =
        halfEnds > 0
            ? (vw / 2 - 8 - (scaledW * 0.5 * Math.cos(leanRad) + scaledW * 0.7 * Math.sin(leanRad)) * perspBoost) /
              (halfEnds * perspBoost)
            : idealStep;
    const stepX = isTight ? Math.max(6, Math.min(idealStep, tightMaxStep)) : idealStep;

    return {
        slot: clampedSlot,
        isPortrait: false,
        isTight,
        x: offsetIdx * stepX,
        y: -vh * 0.025 + offsetIdx * offsetIdx * (isTight ? 9 : 5) * s,
        z: isTight ? offsetIdx * 40 : 0,
        rx: 0,
        ry: 0,
        rz: offsetIdx * (isTight ? 7 : 2),
        s,
    };
}

export function computeAllFanSlots(
    totalCards: number,
    viewportWidthCss: number,
    viewportHeightCss: number,
    referenceCardWidthCss: number,
): ComputedFanSlot[] {
    const out: ComputedFanSlot[] = [];
    for (let slot = 0; slot < totalCards; slot++) {
        out.push(computeFanSlotPose(slot, totalCards, viewportWidthCss, viewportHeightCss, referenceCardWidthCss));
    }
    return out;
}
