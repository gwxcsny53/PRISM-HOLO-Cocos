/**
 * Pure TypeScript 3D collectible card mesh generator.
 *
 * Local coordinate system:
 * - X: left (-width/2) to right (+width/2)
 * - Y: bottom (-height/2) to top (+height/2)
 * - Z: back (-thickness/2) to front (+thickness/2)
 *
 * UV convention (matches Cocos Creator WebGL `UNPACK_FLIP_Y_WEBGL = false`):
 * - Front (+Z): U 0..1 left-to-right from +Z view, V 0..1 top-to-bottom (`u = (hw + x)/w`)
 * - Back (-Z):  U 0..1 left-to-right when viewed from -Z / rotated 180 deg Y (`u = (hw - x)/w`), so back text is never mirrored
 * - Side:       U 0..1 perimeter wrap, V 0 (front edge) -> 1 (back edge)
 *
 * Strictly matches CSS proportions in `F:\proj\prism-holo-pack\src\styles.css:1078-1105, 1207-1215, 1402-1422`.
 * Zero dependency on `cc`, `DOM`, or `window`.
 */

import {
    DEFAULT_PACK_DIMENSIONS,
    type RawMeshData,
    assertUint16MeshBounds,
} from '../pack/PackGeometry';

export interface CardDimensions {
    /** Card width (`packWidth * 0.84`). */
    width: number;
    /** Card height (`width * 7 / 5`, strict 5:7 aspect ratio). */
    height: number;
    /** Corner radius (`width * 0.052`, 5.2% of width). */
    cornerRadius: number;
    /** Physical card thickness derived from CSS front `+0.6px` to back `-5.2px` (`5.8px / 235.2px * width`). */
    thickness: number;
    /** Number of subdivisions per rounded corner quadrant. */
    cornerSegments: number;
}

const NOMINAL_CARD_WIDTH = DEFAULT_PACK_DIMENSIONS.width * 0.84; // 1.1592
const NOMINAL_PACK_W_PX = 280;
const NOMINAL_CARD_W_PX = NOMINAL_PACK_W_PX * 0.84; // 235.2
const NOMINAL_THICKNESS_PX = 5.8; // +0.6px front to -5.2px back (`styles.css:1104, 1208`)

export const DEFAULT_CARD_DIMENSIONS: CardDimensions = {
    width: NOMINAL_CARD_WIDTH,
    height: (NOMINAL_CARD_WIDTH * 7) / 5, // 1.62288 (exact 5:7)
    cornerRadius: NOMINAL_CARD_WIDTH * 0.052, // 0.0602784
    thickness: NOMINAL_CARD_WIDTH * (NOMINAL_THICKNESS_PX / NOMINAL_CARD_W_PX),
    cornerSegments: 8,
};

export interface CardPerimeterVertex {
    x: number;
    y: number;
    nx: number;
    ny: number;
    arcU: number;
}

export interface CardCharQuadLayout {
    width: number;
    height: number;
    centerX: number;
    centerY: number;
    /** Front face Z offset (`+thickness * 0.5`). */
    frontZ: number;
    /** Settled Z pop-out (`dims.width * 0.14`, `styles.css:1421`). */
    popZ: number;
}

/**
 * Computes the floating character quad layout from CSS percentages (`styles.css:1402-1422`):
 * `left: 11.5%; width: 77%; top: 5.2%; aspect-ratio: 1; settled translateZ(0.14 * W)`.
 */
export function computeCardCharQuadLayout(dims: CardDimensions = DEFAULT_CARD_DIMENSIONS): CardCharQuadLayout {
    const width = dims.width * 0.77;
    const height = width; // aspect-ratio: 1
    const leftEdge = -dims.width * 0.5 + dims.width * 0.115;
    const topEdge = dims.height * 0.5 - dims.height * 0.052;
    return {
        width,
        height,
        centerX: leftEdge + width * 0.5,
        centerY: topEdge - height * 0.5,
        frontZ: dims.thickness * 0.5,
        popZ: dims.width * 0.14,
    };
}

/**
 * Generates unique counter-clockwise perimeter samples around a rounded rectangle
 * centered at `(0, 0)`. `arcU` spans `[0, 1)`.
 */
export function buildRoundedRectPerimeter(
    width: number,
    height: number,
    cornerRadius: number,
    cornerSegments = 8,
): CardPerimeterVertex[] {
    const hw = width * 0.5;
    const hh = height * 0.5;
    const r = Math.max(1e-5, Math.min(cornerRadius, hw * 0.49, hh * 0.49));
    const segs = Math.max(2, Math.round(cornerSegments));
    const ix = hw - r;
    const iy = hh - r;

    const corners: ReadonlyArray<{ cx: number; cy: number; a0: number; a1: number }> = [
        { cx: +ix, cy: +iy, a0: 0, a1: Math.PI * 0.5 }, // Top-Right
        { cx: -ix, cy: +iy, a0: Math.PI * 0.5, a1: Math.PI }, // Top-Left
        { cx: -ix, cy: -iy, a0: Math.PI, a1: Math.PI * 1.5 }, // Bottom-Left
        { cx: +ix, cy: -iy, a0: Math.PI * 1.5, a1: Math.PI * 2 }, // Bottom-Right
    ];

    const raw: Array<{ x: number; y: number; nx: number; ny: number }> = [];
    for (let c = 0; c < corners.length; c++) {
        const corner = corners[c];
        for (let s = 0; s <= segs; s++) {
            const t = s / segs;
            const ang = corner.a0 + (corner.a1 - corner.a0) * t;
            const ca = Math.cos(ang);
            const sa = Math.sin(ang);
            raw.push({
                x: corner.cx + ca * r,
                y: corner.cy + sa * r,
                nx: ca,
                ny: sa,
            });
        }
    }

    const n = raw.length;
    const cumLen = new Array<number>(n);
    let totalLen = 0;
    for (let i = 0; i < n; i++) {
        cumLen[i] = totalLen;
        const curr = raw[i];
        const next = raw[(i + 1) % n];
        totalLen += Math.hypot(next.x - curr.x, next.y - curr.y);
    }

    const invTotal = totalLen > 1e-8 ? 1 / totalLen : 1;
    const out: CardPerimeterVertex[] = new Array<CardPerimeterVertex>(n);
    for (let i = 0; i < n; i++) {
        out[i] = {
            x: raw[i].x,
            y: raw[i].y,
            nx: raw[i].nx,
            ny: raw[i].ny,
            arcU: cumLen[i] * invTotal,
        };
    }
    return out;
}

function buildFlatFaceMesh(dims: CardDimensions, isFront: boolean): RawMeshData {
    const ring = buildRoundedRectPerimeter(dims.width, dims.height, dims.cornerRadius, dims.cornerSegments);
    const n = ring.length;
    const hw = dims.width * 0.5;
    const hh = dims.height * 0.5;
    const halfT = dims.thickness * 0.5;
    const z = isFront ? +halfT : -halfT;
    const nz = isFront ? 1 : -1;

    const positions: number[] = [0, 0, z];
    const normals: number[] = [0, 0, nz];
    const uvs: number[] = [0.5, 0.5];
    const indices: number[] = [];

    for (let i = 0; i < n; i++) {
        const p = ring[i];
        positions.push(p.x, p.y, z);
        normals.push(0, 0, nz);
        const u = isFront ? (hw + p.x) / dims.width : (hw - p.x) / dims.width;
        const v = (hh - p.y) / dims.height;
        uvs.push(u, v);
    }

    for (let i = 0; i < n; i++) {
        const a = 1 + i;
        const b = 1 + ((i + 1) % n);
        if (isFront) {
            indices.push(0, a, b);
        } else {
            indices.push(0, b, a);
        }
    }

    const mesh: RawMeshData = {
        positions,
        normals,
        uvs,
        indices,
        minPos: [-hw, -hh, z - 1e-4],
        maxPos: [+hw, +hh, z + 1e-4],
    };
    assertUint16MeshBounds(mesh.positions.length / 3, mesh.indices, isFront ? 'CardFront' : 'CardBack');
    return mesh;
}

/** Builds the card front rounded-rectangle mesh facing `+Z`. */
export function buildCardFrontMesh(dims: CardDimensions = DEFAULT_CARD_DIMENSIONS): RawMeshData {
    return buildFlatFaceMesh(dims, true);
}

/** Builds the card back rounded-rectangle mesh facing `-Z` with non-mirrored UVs. */
export function buildCardBackMesh(dims: CardDimensions = DEFAULT_CARD_DIMENSIONS): RawMeshData {
    return buildFlatFaceMesh(dims, false);
}

/** Builds the continuous closed side wall mesh with outward normals between front (`+T/2`) and back (`-T/2`). */
export function buildCardSideMesh(dims: CardDimensions = DEFAULT_CARD_DIMENSIONS): RawMeshData {
    const ring = buildRoundedRectPerimeter(dims.width, dims.height, dims.cornerRadius, dims.cornerSegments);
    const n = ring.length;
    const hw = dims.width * 0.5;
    const hh = dims.height * 0.5;
    const halfT = dims.thickness * 0.5;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= n; i++) {
        const p = ring[i % n];
        const u = i === n ? 1.0 : p.arcU;
        // Front edge vertex (2*i)
        positions.push(p.x, p.y, +halfT);
        normals.push(p.nx, p.ny, 0);
        uvs.push(u, 0);
        // Back edge vertex (2*i + 1)
        positions.push(p.x, p.y, -halfT);
        normals.push(p.nx, p.ny, 0);
        uvs.push(u, 1);
    }

    for (let i = 0; i < n; i++) {
        const f0 = 2 * i;
        const b0 = f0 + 1;
        const f1 = f0 + 2;
        const b1 = f0 + 3;
        indices.push(f0, b0, f1);
        indices.push(f1, b0, b1);
    }

    const mesh: RawMeshData = {
        positions,
        normals,
        uvs,
        indices,
        minPos: [-hw, -hh, -halfT],
        maxPos: [+hw, +hh, +halfT],
    };
    assertUint16MeshBounds(mesh.positions.length / 3, mesh.indices, 'CardSide');
    return mesh;
}

/** Builds the independent `+Z`-facing quad mesh for the character cutout layer. */
export function buildCardCharacterQuadMesh(layout: CardCharQuadLayout): RawMeshData {
    const hw = layout.width * 0.5;
    const hh = layout.height * 0.5;
    const mesh: RawMeshData = {
        positions: [
            -hw, +hh, 0, // top-left
            -hw, -hh, 0, // bottom-left
            +hw, -hh, 0, // bottom-right
            +hw, +hh, 0, // top-right
        ],
        normals: [
            0, 0, 1,
            0, 0, 1,
            0, 0, 1,
            0, 0, 1,
        ],
        uvs: [
            0, 0,
            0, 1,
            1, 1,
            1, 0,
        ],
        indices: [0, 1, 2, 0, 2, 3],
        minPos: [-hw, -hh, -0.001],
        maxPos: [+hw, +hh, +0.001],
    };
    assertUint16MeshBounds(mesh.positions.length / 3, mesh.indices, 'CardCharacterQuad');
    return mesh;
}

/** Builds a lightweight `-Z`-facing quad behind the card back for rarity suspense outer glow. */
export function buildCardBackAuraQuadMesh(
    dims: CardDimensions = DEFAULT_CARD_DIMENSIONS,
    scaleX = 1.42,
    scaleY = 1.3,
): RawMeshData {
    const hw = dims.width * scaleX * 0.5;
    const hh = dims.height * scaleY * 0.5;
    const z = -dims.thickness * 0.5 - 0.004;
    const mesh: RawMeshData = {
        positions: [
            -hw, +hh, z,
            +hw, +hh, z,
            +hw, -hh, z,
            -hw, -hh, z,
        ],
        normals: [
            0, 0, -1,
            0, 0, -1,
            0, 0, -1,
            0, 0, -1,
        ],
        uvs: [
            1, 0,
            0, 0,
            0, 1,
            1, 1,
        ],
        indices: [0, 1, 2, 0, 2, 3],
        minPos: [-hw, -hh, z - 0.001],
        maxPos: [+hw, +hh, z + 0.001],
    };
    assertUint16MeshBounds(mesh.positions.length / 3, mesh.indices, 'CardBackAura');
    return mesh;
}
