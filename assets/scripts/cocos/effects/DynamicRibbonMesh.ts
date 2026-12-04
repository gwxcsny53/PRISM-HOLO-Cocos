import { Material, Mesh, MeshRenderer, Node, Vec3, primitives, utils } from 'cc';
import type { RibbonMeshBuffer } from '../../core/effects/RibbonJetGeometry';
import { UINT16_MAX_INDEX, assertUint16MeshBounds } from '../../core/pack/PackGeometry';

/**
 * Pre-allocated Cocos 3.8.8 dynamic mesh adapter for Ribbon geometry (`positions`, `uvs`, `colors`, `indices16`).
 * Separate from `DynamicPackMesh` so pack meshes remain untouched while supporting vertex colors without
 * per-frame heap churn.
 */
export class DynamicRibbonMesh {
    public readonly node: Node;
    public readonly renderer: MeshRenderer;

    private mesh: Mesh;
    private maxVertices: number;
    private maxIndices: number;

    private posBuffer: Float32Array;
    private uvBuffer: Float32Array;
    private colorBuffer: Float32Array;
    private idxBuffer: Uint16Array;

    private readonly minPos = new Vec3();
    private readonly maxPos = new Vec3();

    private currentVertexCount = 0;
    private currentIndexCount = 0;
    private uploadCount = 0;

    constructor(
        parent: Node,
        name: string,
        material: Material,
        initialMaxVertices: number,
        initialMaxIndices: number,
    ) {
        this.node = new Node(name);
        this.node.parent = parent;
        this.renderer = this.node.addComponent(MeshRenderer);
        this.renderer.shadowCastingMode = 0;
        this.renderer.receiveShadow = 0;

        this.maxVertices = Math.max(16, Math.min(UINT16_MAX_INDEX + 1, initialMaxVertices));
        this.maxIndices = Math.max(32, initialMaxIndices);
        this.posBuffer = new Float32Array(this.maxVertices * 3);
        this.uvBuffer = new Float32Array(this.maxVertices * 2);
        this.colorBuffer = new Float32Array(this.maxVertices * 4);
        this.idxBuffer = new Uint16Array(this.maxIndices);

        this.mesh = this.allocateMesh();
        this.renderer.mesh = this.mesh;
        this.renderer.setSharedMaterial(material, 0);
        this.node.active = false;
    }

    public updateFromBuffer(buf: RibbonMeshBuffer): void {
        const vertCount = buf.vertexCount;
        const idxCount = buf.indexCount;
        if (vertCount === 0 || idxCount === 0) {
            this.hide();
            return;
        }

        const safeIdxSlice = buf.indices.subarray(0, idxCount);
        assertUint16MeshBounds(vertCount, safeIdxSlice, this.node.name);

        if (vertCount > this.maxVertices || idxCount > this.maxIndices) {
            while (this.maxVertices < vertCount) this.maxVertices *= 2;
            if (this.maxVertices > UINT16_MAX_INDEX + 1) {
                this.maxVertices = UINT16_MAX_INDEX + 1;
            }
            while (this.maxIndices < idxCount) this.maxIndices *= 2;

            this.posBuffer = new Float32Array(this.maxVertices * 3);
            this.uvBuffer = new Float32Array(this.maxVertices * 2);
            this.colorBuffer = new Float32Array(this.maxVertices * 4);
            this.idxBuffer = new Uint16Array(this.maxIndices);

            const oldMesh = this.mesh;
            this.mesh = this.allocateMesh();
            this.renderer.mesh = this.mesh;
            oldMesh.destroy();
        }

        this.posBuffer.set(buf.positions.subarray(0, vertCount * 3));
        this.uvBuffer.set(buf.uvs.subarray(0, vertCount * 2));
        this.colorBuffer.set(buf.colors.subarray(0, vertCount * 4));
        this.idxBuffer.set(safeIdxSlice);

        this.minPos.set(buf.minPos[0], buf.minPos[1], buf.minPos[2]);
        this.maxPos.set(buf.maxPos[0], buf.maxPos[1], buf.maxPos[2]);

        const geom: primitives.IDynamicGeometry = {
            positions: this.posBuffer.subarray(0, vertCount * 3),
            uvs: this.uvBuffer.subarray(0, vertCount * 2),
            colors: this.colorBuffer.subarray(0, vertCount * 4),
            indices16: this.idxBuffer.subarray(0, idxCount),
            minPos: this.minPos,
            maxPos: this.maxPos,
        };

        this.mesh.updateSubMesh(0, geom);
        this.renderer.onGeometryChanged();
        this.currentVertexCount = vertCount;
        this.currentIndexCount = idxCount;
        this.uploadCount++;
        if (!this.node.active) {
            this.node.active = true;
        }
    }

    public hide(): void {
        this.currentVertexCount = 0;
        this.currentIndexCount = 0;
        if (this.node.active) {
            this.node.active = false;
        }
    }

    public getVertexCount(): number {
        return this.currentVertexCount;
    }

    public getIndexCount(): number {
        return this.currentIndexCount;
    }

    public getUploadCount(): number {
        return this.uploadCount;
    }

    public destroy(): void {
        this.mesh.destroy();
        if (this.node.isValid) {
            this.node.destroy();
        }
    }

    private allocateMesh(): Mesh {
        this.posBuffer[0] = 0;
        this.posBuffer[1] = 0;
        this.posBuffer[2] = 0;
        this.posBuffer[3] = 0.001;
        this.posBuffer[4] = 0;
        this.posBuffer[5] = 0;
        this.posBuffer[6] = 0;
        this.posBuffer[7] = 0.001;
        this.posBuffer[8] = 0;
        this.colorBuffer[0] = 1;
        this.colorBuffer[1] = 1;
        this.colorBuffer[2] = 1;
        this.colorBuffer[3] = 1;
        this.colorBuffer[4] = 1;
        this.colorBuffer[5] = 1;
        this.colorBuffer[6] = 1;
        this.colorBuffer[7] = 1;
        this.colorBuffer[8] = 1;
        this.colorBuffer[9] = 1;
        this.colorBuffer[10] = 1;
        this.colorBuffer[11] = 1;
        this.idxBuffer[0] = 0;
        this.idxBuffer[1] = 1;
        this.idxBuffer[2] = 2;

        const initGeom: primitives.IDynamicGeometry = {
            positions: this.posBuffer.subarray(0, 9),
            uvs: this.uvBuffer.subarray(0, 6),
            colors: this.colorBuffer.subarray(0, 12),
            indices16: this.idxBuffer.subarray(0, 3),
            minPos: new Vec3(-1, -1, -0.2),
            maxPos: new Vec3(1, 1, 0.2),
        };
        return utils.MeshUtils.createDynamicMesh(0, initGeom, undefined, {
            maxSubMeshes: 1,
            maxSubMeshVertices: this.maxVertices,
            maxSubMeshIndices: this.maxIndices,
        });
    }
}
