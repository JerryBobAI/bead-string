/**
 * 静态世界：软垫桌面、珠盘、针架、手链绳环——固定布局，保证验证稳定。
 * 珠盘/针的挂点坐标集中导出，供引擎做飞行动画与结算定位。
 */
import * as THREE from 'three';
import { NEEDLE_CAPACITY } from '../model';
import {
  LoopShape,
  createBall,
  createBlocks,
  createCushion,
  createJar,
  createLowShelf,
  createNeedle,
  createRoom,
  createRug,
  createSpool,
  createStringLoop,
  createToyBox,
  createTray,
  createWorkTable,
  makeLoopShape,
  woodTexture,
} from './assets';

/** 手链绳环：悬浮在软垫上方（z 整体偏 -：home 全景里玩法区在画面中略靠下，
 *  绳环+两盘上移让构图重心居中；与柜 -5.4 的投影间距截图验证不重叠） */
export const LOOP_CENTER = new THREE.Vector3(0, 1.6, -1.8);
export const LOOP_RX = 3.1;
export const LOOP_RZ = 1.4;

/** 珠盘：前景靠近玩家（z 反复校过：太靠下时俯视特写里散珠贴画面底缘，要掉出去的感觉） */
export const TRAY_POS = new THREE.Vector3(0, 0, 1.8);

/** 针架：右侧立针，错珠挂在针杆上 */
export const NEEDLE_POS = new THREE.Vector3(4.6, 0, 1.6);
/** 针上挂点（与 NEEDLE_CAPACITY 对齐），由低到高 */
export const NEEDLE_SLOTS: THREE.Vector3[] = Array.from(
  { length: NEEDLE_CAPACITY },
  (_, i) => new THREE.Vector3(NEEDLE_POS.x, 0.72 + i * 0.5, NEEDLE_POS.z),
);

export type WorldParts = {
  loop: LoopShape;
  /** 待编珠盘（特写定格时淡出避让，新单开始时淡入恢复） */
  tray: THREE.Group;
  /** 展示架挂位：第 n 条手链的落点（世界坐标；n≥5 自动上第二层） */
  shelfSlot(n: number): THREE.Vector3;
  /** 柜边挂钩寄存位：柜满 10 条后的溢出挂点（世界坐标，容量 8） */
  basketHookSlot(n: number): THREE.Vector3;
  /** 收纳盒道具组（引擎注册点击：打开盒查看盒内手链） */
  boxGroup: THREE.Group;
  /** 第二层显隐同步（横木 + 立柱上段一起显隐；第一层满 5 条才显示） */
  setSecondShelfBar(visible: boolean): void;
};

/** 展示圆盘：穿完的手链先飞到这里悬浮旋转，特写定格（完成仪式第一幕） */
export const DISPLAY_PLATE_POS = new THREE.Vector3(-3.4, 0.14, -0.4);

/** 带木纹的标准材质（场景件专用，不进珠材质缓存） */
function woodMat(base: string, grain: string, rx = 2, ry = 1): THREE.MeshStandardMaterial {
  const tex = woodTexture(base, grain);
  tex.repeat.set(rx, ry);
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, metalness: 0 });
}

/** 车削木质展示盘：矮座 → 盘体 → 翻沿 → 内凹盘面（盘面顶 ≈0.22，plateCenter 基准不变） */
function createDisplayPlate(): THREE.Group {
  const g = new THREE.Group();
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(1.58, 0),
    new THREE.Vector2(1.66, 0.05),
    new THREE.Vector2(1.6, 0.1),
    new THREE.Vector2(1.34, 0.12),
    new THREE.Vector2(1.3, 0.14),
    new THREE.Vector2(1.44, 0.18),
    new THREE.Vector2(1.52, 0.26),
    new THREE.Vector2(1.48, 0.34),
    new THREE.Vector2(1.4, 0.36),
    new THREE.Vector2(1.34, 0.34),
    new THREE.Vector2(1.28, 0.28),
    new THREE.Vector2(1.18, 0.24),
    new THREE.Vector2(1.0, 0.225),
    new THREE.Vector2(0.001, 0.22),
  ];
  const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 48), woodMat('#c29a68', '#946c42', 3, 1));
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  return g;
}

/** 展示架：绳环后方高处的横木柜，穿完的手链缩小挂上去（作品收藏）。
 *  单层形态是「n」（短立柱 + 一根横木）；挂满 5 条加层时立柱上段与第二根
 *  横木一起显形，长成「N 叠 N」的两层柜。最多 2 层 × 5 档 = 10 条，
 *  满了溢出到柜边挂钩寄存（不覆盖任何已有收藏）。 */
function createShelf(): { group: THREE.Group; secondBar: THREE.Mesh; legTops: THREE.Mesh[] } {
  const g = new THREE.Group();
  const bar = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.22, 0.5), woodMat('#b98e5e', '#8a6338', 6, 1));
  bar.position.y = 2.8;
  bar.castShadow = true;
  bar.receiveShadow = true;
  const secondBar = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.22, 0.5), woodMat('#b98e5e', '#8a6338', 6, 1));
  secondBar.position.y = 4.3; // 层距 1.5：第二层链底（≈2.75）不压第一层挂环（2.69）
  secondBar.visible = false;
  secondBar.castShadow = true;
  secondBar.receiveShadow = true;
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.8, 0.4), woodMat('#a67c4e', '#7a5730', 1, 3));
  legL.position.set(-4.4, 1.4, 0); // 下段立柱：0 → 2.8（顶到第一根横木）
  legL.castShadow = true;
  const legTopL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.5, 0.4), woodMat('#a67c4e', '#7a5730', 1, 2));
  legTopL.position.set(-4.4, 3.55, 0); // 上段立柱：2.8 → 4.3（加层时才显形）
  legTopL.visible = false;
  legTopL.castShadow = true;
  const legR = legL.clone();
  legR.position.x = 4.4;
  const legTopR = legTopL.clone();
  legTopR.position.x = 4.4;
  g.add(bar, secondBar, legL, legR, legTopL, legTopR);
  // 柜边挂钩（柜满寄存位的小五金，常显）：左右立柱 × 前/后侧面 × 上下 2 层 = 8 位。
  // 圆环面法线朝 ±z（链 U 形从前/后侧垂下），位置与 basketHookSlot 一一对应。
  const hookMat = woodMat('#8a6338', '#6d4a28', 1, 1);
  for (const sx of [-1, 1]) {
    for (const fz of [-0.5, 0.5]) {
      for (const tier of [0, 1]) {
        const hook = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.024, 10, 20), hookMat);
        hook.position.set(sx * 4.4, 2.2 - tier * 0.58, fz);
        hook.castShadow = true;
        g.add(hook);
      }
    }
  }
  return { group: g, secondBar, legTops: [legTopL, legTopR] };
}

/** 收纳盒：柜边挂钩也挂满后，玩家选中的手链收进来（盒内链不渲染、不可再升级）。
 *  开口木盒（外壁 + 内腔 + 底），盒位坐标导出给引擎做飞入动画 + 点击打开查看。
 *  摆柜右柱外侧垫外桌面（6.4,0.16,−5.2，r≈8.25）：收纳盒是功能入口，必须落在
 *  home 全景可见带（距视线中心 24.2°<25° 垂直半角），且不入玩法特写画面
 *  （水平偏 54°>35° 半角）——上一版 (5.7,−4.6) 在特写里卡着绳环圆盘边缘（用户反馈
 *  「卡着大圆盘」），再上一版桌前角在 home 投影出视口（用户「点不开」） */
export const BOX_POS = new THREE.Vector3(6.4, 0.16, -5.2);

function createBox(): THREE.Group {
  const g = new THREE.Group();
  const wall = woodMat('#a97e52', '#7d5a34', 2, 1);
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.32, 0.8), wall);
  box.position.y = 0.16;
  box.castShadow = true;
  box.receiveShadow = true;
  // 内腔暗色内衬（视觉上是「放进去」的容器语义）
  const inner = new THREE.Mesh(
    new THREE.BoxGeometry(0.94, 0.02, 0.64),
    new THREE.MeshStandardMaterial({ color: '#6d4a28', roughness: 0.9 }),
  );
  inner.position.y = 0.3;
  g.add(box, inner);
  return g;
}

export function buildWorld(scene: THREE.Scene): WorldParts {
  // 木屋场景：背景木板墙 + 暖光窗 + 横梁（最远层，先加）
  scene.add(createRoom());
  // 实木工作桌：桌板顶面 y=0，一切玩法物件都摆在桌上
  scene.add(createWorkTable());
  // 穿珠操作布垫（桌中央）
  scene.add(createCushion());

  const tray = createTray();
  tray.position.copy(TRAY_POS);
  scene.add(tray);

  const needle = createNeedle();
  needle.position.copy(NEEDLE_POS);
  scene.add(needle);

  const loop = makeLoopShape(LOOP_RX, LOOP_RZ, LOOP_CENTER);
  scene.add(createStringLoop(loop));

  const shelf = createShelf();
  shelf.group.position.set(0, 0, -5.4); // 远离绳环（z −0.6），俯视投影不与要穿的串重叠
  scene.add(shelf.group);

  const plate = createDisplayPlate();
  plate.position.copy(DISPLAY_PLATE_POS);
  scene.add(plate);

  // 手作道具点缀（桌面上：右后角两轴线 + 珠盘右侧一罐散珠「补给罐」，不抢玩法区焦点、
  // 不入特写镜头（特写朝 -z 看，罐在 +z 前景侧）
  const spoolA = createSpool('#c96f5a');
  spoolA.position.set(6.9, 0, -3.1);
  const spoolB = createSpool('#6d8fc9');
  spoolB.position.set(7.7, 0, -2.2);
  spoolB.rotation.y = 0.6;
  const jar = createJar();
  jar.position.set(5.8, 0, 4.4); // 垫外纯桌面（r≈7.3 > 垫底 7.0），不压缝线包边
  const box = createBox();
  box.position.copy(BOX_POS); // 珠罐旁的收纳盒（柜满兜底容器的桌面语义位）
  scene.add(spoolA, spoolB, jar, box);

  // 儿童房生活带（桌与墙之间的地面道具，y 基准 = 地板顶 -2.75）。摆位受相机水平
  // 视野（半角 ≈35°）约束：道具须落在桌侧后方（|方位角| < 35°）才入画——
  // 桌毯左后、积木右后、玩具箱更靠右后角、矮柜贴后墙
  const rug = createRug();
  rug.position.set(-10.7, -2.75, -3); // 毯边距桌沿 0.5，不入桌底
  const ball = createBall();
  ball.position.set(-10.4, -2.75 + 0.45, -2.4); // 毯内右前；特写背景里完整可见（陈设道具入镜是房间感的一部分，非穿帮）
  const blocks = createBlocks();
  blocks.position.set(10.5, -2.75, -4.2);
  blocks.rotation.y = 0.5;
  const toyBox = createToyBox();
  toyBox.position.set(13.2, -2.75, -7.5);
  toyBox.rotation.y = 0.4;
  const lowShelf = createLowShelf();
  lowShelf.position.set(-5.5, -2.75, -13.1); // 贴后墙，柜面摆件位于挂画 A 下方
  scene.add(rug, ball, blocks, toyBox, lowShelf);

  return {
    loop,
    tray,
    boxGroup: box,
    shelfSlot(n: number): THREE.Vector3 {
      // 挂链水滴形宽约 1.1、高约 1.4，槽距 1.6 排 5 档（±3.2 全在横木 9.0 宽内）；
      // 第 6 条起上第二层（层距 1.5）；满 10 条由引擎转柜边挂钩寄存，不再循环复用
      const row = Math.min(Math.floor(n / 5), 1);
      return new THREE.Vector3(-3.2 + (n % 5) * 1.6, 2.0 + row * 1.5, -5.4);
    },
    /** 柜边挂钩寄存位（与 createShelf 的挂钩圆环一一对应）：
     *  右/左柱 × 前/后侧 × 上下 2 层 = 8 位；挂点 z 偏 ±0.5 让链垂在横木
     *  z 范围（−5.65~−5.15）之外不擦横木；挂点 y≥1.62，链底（≈1.4 高）不穿桌面 */
    basketHookSlot(n: number): THREE.Vector3 {
      const side = n % 2; // 0 右柱 1 左柱
      const face = Math.floor(n / 2) % 2; // 0 前 1 后
      const tier = Math.floor(n / 4); // 0 上 1 下（容量 8，超出前应提示）
      return new THREE.Vector3(
        (side === 0 ? 1 : -1) * 4.4,
        2.2 - tier * 0.58,
        -5.4 + (face === 0 ? 0.5 : -0.5),
      );
    },
    setSecondShelfBar(visible: boolean): void {
      shelf.secondBar.visible = visible;
      shelf.legTops.forEach((m) => (m.visible = visible)); // 立柱上段随第二层一起显隐
    },
  };
}
