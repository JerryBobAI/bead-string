/**
 * 光照系统：木屋窗边暖光（低色温主光从窗的方向斜入）+ polyhaven HDRI 环境反射（IBL）。
 * 太阳/环境光/环境贴图/背景/雾每帧只有一个写入者（单一写入者纪律沿用 wildwood 经验）。
 * 环境贴图是珠子「珠光感」的关键：clearcoat 高光需要环境可反射，否则只有一个太阳硬点。
 * HDRI（brown_photostudio_02，CC0）异步加载，到达前用 RoomEnvironment 兜底——秒开不等待；
 * 加载失败保持兜底，页面不炸。场景几何（墙/窗/桌）由 world.ts 搭建，这里只管光与背景。
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const SKY = '#e2c9a2';
const HDRI_URL = `${import.meta.env.BASE_URL}assets/hdri/brown_photostudio_02_1k.hdr`;

export class LightingSystem {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    // 木屋氛围：低色温暖光从窗的方向（后上方）斜入，环境反光带木色
    this.hemi = new THREE.HemisphereLight('#ffe9c9', '#8f7355', 0.5);
    this.sun = new THREE.DirectionalLight('#ffd9a8', 1.3);
    this.sun.position.set(2.5, 12, -4.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024); // 2048 在 headless 软渲染下会把每帧拖到 Playwright 点击超时
    this.sun.shadow.camera.left = -14;
    this.sun.shadow.camera.right = 14;
    this.sun.shadow.camera.top = 14;
    this.sun.shadow.camera.bottom = -14;

    scene.add(this.hemi, this.sun);
    scene.background = new THREE.Color(SKY);
    scene.fog = new THREE.Fog(SKY, 30, 55); // 雾拉近：墙角融进暖调，房间感更整

    const pmrem = new THREE.PMREMGenerator(renderer);
    // 兜底：程序化环境先行，页面即刻有反射
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.6; // 治愈调性：反射存在但不抢柔光

    // 真实 HDRI 到达后替换（暖棕工作室：大面积柔光箱，珠面高光成片）
    new RGBELoader().load(
      HDRI_URL,
      (hdr) => {
        const env = pmrem.fromEquirectangular(hdr).texture;
        scene.environment = env;
        pmrem.dispose();
        hdr.dispose();
      },
      undefined,
      () => {
        pmrem.dispose(); // 加载失败：保留 RoomEnvironment 兜底
      },
    );
  }

  /** 每帧唯一入口：目标值恒定，保留 dt 以便日后加氛围动画 */
  update(_dt: number): void {
    // 恒定光照，无逐帧写入
  }
}
