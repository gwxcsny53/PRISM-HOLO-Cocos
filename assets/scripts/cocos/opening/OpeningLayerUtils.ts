import type { Node } from 'cc';

export function setLayerRecursive(node: Node, layer: number): void {
    node.layer = layer;
    const children = node.children;
    for (let i = 0; i < children.length; i++) {
        setLayerRecursive(children[i], layer);
    }
}
