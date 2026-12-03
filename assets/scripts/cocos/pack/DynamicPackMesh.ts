import { Material, Mesh, MeshRenderer, Node, Vec3, primitives, utils } from 'cc';
import { type RawMeshData, UINT16_MAX_INDEX, assertUint16MeshBounds } from '../../core/pack/PackGeometry';

/**
 * Reusable pre-allocated dynamic Mesh wrapper backed by Cocos Creator 3.8.8's
 * `utils.MeshUtils.createDynamicMesh` and `Mesh.updateSubMesh(0, ...)`.
 *
 * - Never recreates `Node` or `MeshRenderer` on progress changes.
 * - Pre-allocates typed arrays (`Float32Array` / `Uint16Array`) to avoid GC churn.
 * - Automatically grows GPU capacity (2x) only if incoming geometry exceeds initial capacity.
 * - Toggles `node.active = false` cleanly when `raw.indices.length === 0`.
 */
export class DynamicPackMesh {
    public readonly node: Node;
    public readonly renderer: MeshRenderer;

    private mesh: Mesh;
    private maxVertices: number;
    private maxIndices: number;

    private posBuffer: Float32Array;
    private normBuffer: Float32Array;
    private uvBuffer: Float32Array;
    private idxBuffer: Uint16Array;

    private readonly minPos = new Vec3();
    private readonly maxPos = new Vec3();

    private currentVertexCount = 0;
    private currentIndexCount = 0;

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

        this.maxVertices = Math.max(16, initialMaxVertices);
        this.maxIndices = Math.max(32, initialMaxIndices);
        this.posBuffer = new Float32Array(this.maxVertices * 3);
        this.normBuffer = new Float32Array(this.maxVertices * 3);
        this.uvBuffer = new Float32Array(this.maxVertices * 2);
        this.idxBuffer = new Uint16Array(this.maxIndices);

        this.mesh = this.allocateMesh();
        this.renderer.mesh = this.mesh;
        this.renderer.setSharedMaterial(material, 0);
        this.node.active = false;
    }

    public update(raw: RawMeshData): void {
        const idxCount = raw.indices.length;
        const vertCount = raw.positions.length / 3;

        if (idxCount === 0 || vertCount === 0) {
            this.currentVertexCount = 0;
            this.currentIndexCount = 0;
            this.node.active = false;
            return;
        }

        assertUint16MeshBounds(vertCount, raw.indices, this.node.name);

        if (vertCount > this.maxVertices || idxCount > this.maxIndices) {
            while (this.maxVertices < vertCount) this.maxVertices *= 2;
            if (this.maxVertices > UINT16_MAX_INDEX + 1) {
                this.maxVertices = UINT16_MAX_INDEX + 1;
            }
            while (this.maxIndices < idxCount) this.maxIndices *= 2;
            this.posBuffer = new Float32Array(this.maxVertices * 3);
            this.normBuffer = new Float32Array(this.maxVertices * 3);
            this.uvBuffer = new Float32Array(this.maxVertices * 2);
            this.idxBuffer = new Uint16Array(this.maxIndices);
            const oldMesh = this.mesh;
            this.mesh = this.allocateMesh();
            this.renderer.mesh = this.mesh;
            oldMesh.destroy();
        }

        this.posBuffer.set(raw.positions);
        this.normBuffer.set(raw.normals);
        this.uvBuffer.set(raw.uvs);
        this.idxBuffer.set(raw.indices);

        this.minPos.set(raw.minPos[0], raw.minPos[1], raw.minPos[2]);
        this.maxPos.set(raw.maxPos[0], raw.maxPos[1], raw.maxPos[2]);

        const geom: primitives.IDynamicGeometry = {
            positions: this.posBuffer.subarray(0, vertCount * 3),
            normals: this.normBuffer.subarray(0, vertCount * 3),
            uvs: this.uvBuffer.subarray(0, vertCount * 2),
            indices16: this.idxBuffer.subarray(0, idxCount),
            minPos: this.minPos,
            maxPos: this.maxPos,
        };

        this.mesh.updateSubMesh(0, geom);
        this.renderer.onGeometryChanged();
        this.currentVertexCount = vertCount;
        this.currentIndexCount = idxCount;
        this.node.active = true;
    }

    public getVertexCount(): number {
        return this.currentVertexCount;
    }

    public getIndexCount(): number {
        return this.currentIndexCount;
    }

    public getCapacity(): { maxVertices: number; maxIndices: number } {
        return { maxVertices: this.maxVertices, maxIndices: this.maxIndices };
    }

    public destroy(): void {
        this.mesh.destroy();
        this.node.destroy();
    }

    private allocateMesh(): Mesh {
        // Initialize with 1 placeholder triangle so all vertex attributes & 16-bit indexView are created at max capacity
        this.posBuffer[0] = 0;
        this.posBuffer[1] = 0;
        this.posBuffer[2] = 0;
        this.posBuffer[3] = 0.001;
        this.posBuffer[4] = 0;
        this.posBuffer[5] = 0;
        this.posBuffer[6] = 0;
        this.posBuffer[7] = 0.001;
        this.posBuffer[8] = 0;
        this.normBuffer[2] = 1;
        this.normBuffer[5] = 1;
        this.normBuffer[8] = 1;
        this.idxBuffer[0] = 0;
        this.idxBuffer[1] = 1;
        this.idxBuffer[2] = 2;

        const initGeom: primitives.IDynamicGeometry = {
            positions: this.posBuffer.subarray(0, 9),
            normals: this.normBuffer.subarray(0, 9),
            uvs: this.uvBuffer.subarray(0, 6),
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
