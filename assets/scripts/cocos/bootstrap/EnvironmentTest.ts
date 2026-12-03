import { _decorator, Button, Color, Component, Graphics, Label, Layers, Node, UITransform, Vec3 } from 'cc';

const { ccclass } = _decorator;

/** Small, self-contained Creator environment smoke test. */
@ccclass('EnvironmentTest')
export class EnvironmentTest extends Component {
    private count = 0;
    private cube: Node | null = null;
    private countLabel: Label | null = null;
    private initialRotation = new Vec3();

    start(): void {
        const scene = this.node.scene;
        this.cube = scene?.getChildByName('Cube') ?? null;
        const camera = scene?.getChildByName('Main Camera');
        if (!this.cube || !camera) {
            console.error('EnvironmentTest requires Cube and Main Camera in the scene');
            return;
        }
        this.initialRotation.set(this.cube.eulerAngles);
        camera.setPosition(0, 0, 6);
        camera.setRotationFromEuler(0, 0, 0);
        this.makeLabel('Title', 'PRISM · Environment Test', 220, 32);
        this.countLabel = this.makeLabel('Count', 'Count: 0', -100, 28);
        this.makeButton('Rotate', -100, () => {
            if (!this.cube) return;
            this.count++;
            this.cube.setRotationFromEuler(this.initialRotation.x + this.count * 20, this.initialRotation.y + this.count * 30, this.initialRotation.z);
            this.updateCount();
        });
        this.makeButton('Reset', 100, () => {
            if (!this.cube) return;
            this.count = 0;
            this.cube.setRotationFromEuler(this.initialRotation.x, this.initialRotation.y, this.initialRotation.z);
            this.updateCount();
        });
    }

    private updateCount(): void {
        if (this.countLabel) this.countLabel.string = `Count: ${this.count}`;
    }

    private makeLabel(name: string, text: string, y: number, size: number, parent = this.node): Label {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.parent = parent;
        node.setPosition(0, y, 0);
        node.addComponent(UITransform).setContentSize(500, 52);
        const label = node.addComponent(Label);
        label.string = text;
        label.fontSize = size;
        label.lineHeight = size + 8;
        label.color = Color.WHITE;
        return label;
    }

    private makeButton(name: string, x: number, action: () => void): void {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.parent = this.node;
        node.setPosition(x, -190, 0);
        node.addComponent(UITransform).setContentSize(160, 64);
        const graphics = node.addComponent(Graphics);
        graphics.fillColor = new Color(42, 95, 165, 255);
        graphics.roundRect(-80, -32, 160, 64, 12);
        graphics.fill();
        node.addComponent(Button);
        node.on(Button.EventType.CLICK, action, this);
        this.makeLabel(name + 'Label', name, 0, 24, node);
    }
}
