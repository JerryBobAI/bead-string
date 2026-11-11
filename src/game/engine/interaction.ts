/**
 * 交互系统：Raycaster 点珠。
 * - 只检测珠盘珠（引擎维护的可点击 mesh 列表）
 * - 左键拖动是旋转视角，位移小于阈值才视为点击（CLICK_SLOP 沿用模板）
 * - 无模式状态机：穿珠只有「点珠」一种动作
 */
import * as THREE from 'three';

type InteractionCallbacks = {
  onBeadPicked(mesh: THREE.Object3D): void;
};

const CLICK_SLOP = 6; // 像素；小于该位移视为点击而非拖动

export class InteractionSystem {
  /** 可点击的珠盘珠；引擎每次增删珠后同步此数组 */
  pickables: THREE.Object3D[] = [];
  /** 常驻可点道具（收纳盒等）：不随每单清场（reset 会整体重置 pickables） */
  propPickables: THREE.Object3D[] = [];

  private ray = new THREE.Raycaster();
  private downPos = { x: 0, y: 0 };

  constructor(
    private camera: THREE.Camera,
    private dom: HTMLElement,
    private callbacks: InteractionCallbacks,
  ) {
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointerup', this.onPointerUp);
  }

  private onPointerDown = (event: PointerEvent) => {
    this.downPos = { x: event.clientX, y: event.clientY };
  };

  private onPointerUp = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const dx = event.clientX - this.downPos.x;
    const dy = event.clientY - this.downPos.y;
    if (Math.hypot(dx, dy) > CLICK_SLOP) return; // 拖动镜头，不是点击
    const rect = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.ray.setFromCamera(ndc, this.camera);
    const hits = this.ray.intersectObjects([...this.propPickables, ...this.pickables], false);
    if (hits.length === 0) return;
    this.callbacks.onBeadPicked(hits[0].object);
  };

  dispose(): void {
    this.dom.removeEventListener('pointerdown', this.onPointerDown);
    this.dom.removeEventListener('pointerup', this.onPointerUp);
  }
}
