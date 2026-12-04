/**
 * Pure TypeScript spiral orbit trajectory ported from
 * `F:\proj\prism-holo-pack\src\main.js:1069-1073, 1355-1409`.
 *
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import type { CardFanPose } from './CardMotionController';

export const ORBIT_DURATION_SEC = 1.22;
export const SPREAD_READY_DELAY_AFTER_ORBIT_SEC = 0.22;
export const SPREAD_READY_REDUCED_DELAY_SEC = 0.1;

export interface CardOrbitInitState {
    orbitStartSec: number;
    landAtSec: number;
    startX: number;
    startY: number;
    ejectVy: number;
    startRz: number;
    ringAngleRad: number;
    endAngleRad: number;
}

export interface OrbitPoseResult {
    u: number;
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    rz: number;
    landed: boolean;
}

export function smoothStep(edge0: number, edge1: number, x: number): number {
    const span = edge1 - edge0;
    if (Math.abs(span) < 1e-8) return x >= edge1 ? 1 : 0;
    const raw = (x - edge0) / span;
    const k = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    return k * k * (3 - 2 * k);
}

/**
 * Initializes orbit state at the exact instant `beginCardOrbit` triggers (`main.js:1360-1378`).
 */
export function createOrbitInitState(
    clockSec: number,
    idx: number,
    slot: number,
    totalCards: number,
    currentX: number,
    currentY: number,
    currentVy: number,
    currentRz: number,
): CardOrbitInitState {
    const orbitStartSec = clockSec + idx * 0.03;
    const total = Math.max(1, totalCards);
    const ringAngleRad = (-slot * 2 * Math.PI) / total;
    const endAngleRad = Math.PI / 2 - (slot - (total - 1) / 2) * 0.55;
    return {
        orbitStartSec,
        landAtSec: orbitStartSec + ORBIT_DURATION_SEC,
        startX: currentX,
        startY: currentY,
        ejectVy: currentVy,
        startRz: currentRz,
        ringAngleRad,
        endAngleRad,
    };
}

/**
 * Evaluates exact CSS orbital coordinates (`main.js:1381-1409`) into reusable `out`.
 */
export function stepOrbitPose(
    clockSec: number,
    viewportWidthCss: number,
    viewportHeightCss: number,
    init: CardOrbitInitState,
    fan: CardFanPose,
    out: OrbitPoseResult = { u: 0, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, landed: false },
): OrbitPoseResult {
    const rawU = (clockSec - init.orbitStartSec) / ORBIT_DURATION_SEC;
    const u = rawU < 0 ? 0 : rawU > 1 ? 1 : rawU;
    const easeTurn = 1 - Math.pow(1 - u, 2);
    const blendFan = smoothStep(0.52, 1, u);
    const ringPhase = Math.min(1, u / 0.42) * (Math.PI / 2);
    const ringWeight = Math.sin(ringPhase) * (1 - blendFan);

    const angle = init.endAngleRad + (1 - easeTurn) * (init.ringAngleRad - init.endAngleRad + Math.PI * 2.5);
    const sinA = Math.sin(angle);
    const cosA = Math.cos(angle);
    const radiusX = Math.min(viewportWidthCss * 0.33, 430);
    const elapsed = Math.max(0, clockSec - init.orbitStartSec);
    const decelY = init.startY + (init.ejectVy / 9) * (1 - Math.exp(-9 * elapsed));
    const centerY = decelY + (-viewportHeightCss * 0.025 - decelY) * smoothStep(0, 0.42, u);

    out.u = u;
    out.x = init.startX * (1 - blendFan) + fan.x * blendFan + cosA * radiusX * ringWeight;
    out.y = centerY * (1 - blendFan) + fan.y * blendFan + sinA * radiusX * 0.2 * ringWeight;
    out.z = fan.z * blendFan + sinA * 300 * ringWeight;
    out.rz = init.startRz * (1 - blendFan) + fan.rz * blendFan - cosA * 8 * ringWeight;
    out.ry = -cosA * 26 * ringWeight;
    out.rx = 7 * ringWeight;
    out.landed = u >= 1;
    return out;
}
