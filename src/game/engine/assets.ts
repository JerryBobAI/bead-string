/**
 * 资产层：程序化几何体（装饰珠/字母扁珠/绳环/珠盘/针/软垫），无 GLB 依赖。
 * 装饰珠是基本球体；字母珠为扁圆柱 + canvas 贴字（白底黑字，真实字母珠样）；
 * 绳环为 TubeGeometry 沿闭合 CatmullRom 椭圆（带微波浪，绳子感）。
 * 材质按色缓存；ghost（订单提示）珠独立半透明材质，不可点击。
 */
import * as THREE from 'three';
import { BeadColor, BeadSpec, colorHex } from '../model';

export const BEAD_RADIUS = 0.3;
/** 字母扁珠：半径略大、高度薄（真实字母珠是扁的，字面朝上） */
export const LETTER_RADIUS = 0.36;
export const LETTER_HEIGHT = 0.2;

const beadGeo = new THREE.SphereGeometry(BEAD_RADIUS, 32, 24);
const beadMaterials = new Map<string, THREE.MeshPhysicalMaterial>();

function beadMaterial(hex: string): THREE.MeshPhysicalMaterial {
  let m = beadMaterials.get(hex);
  if (!m) {
    // 树脂珠质感：哑光底色 + 清漆层高光（clearcoat 与 roughness 解耦），
    // 配合 lighting.ts 的 RoomEnvironment 环境反射出珠光
    m = new THREE.MeshPhysicalMaterial({
      color: hex,
      roughness: 0.42,
      metalness: 0.0,
      clearcoat: 0.7,
      clearcoatRoughness: 0.22,
    });
    beadMaterials.set(hex, m);
  }
  return m;
}

/** 装饰珠（珠盘/手链/针挂珠共用）；userData.spec 供 raycast 结算 */
export function createBeadMesh(color: BeadColor, opts?: { ghost?: boolean }): THREE.Mesh {
  const material = opts?.ghost
    ? new THREE.MeshStandardMaterial({
        color: colorHex(color),
        roughness: 0.5,
        transparent: true,
        opacity: 0.3,
      })
    : beadMaterial(colorHex(color));
  const mesh = new THREE.Mesh(beadGeo, material);
  mesh.castShadow = !opts?.ghost;
  mesh.userData.spec = { kind: 'deco', color } satisfies BeadSpec;
  if (opts?.ghost) mesh.userData.baseOpacity = 0.3; // 特写避让淡出的还原基准
  return mesh;
}

// ---------- 字母扁珠 ----------

const letterGeo = new THREE.CylinderGeometry(LETTER_RADIUS, LETTER_RADIUS, LETTER_HEIGHT, 28);
const letterMaterials = new Map<string, THREE.MeshPhysicalMaterial[]>();

/** canvas 画字贴到扁珠顶面（cap UV 以圆心为中心，字居中即可） */
function letterTexture(char: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f7f2e8';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#3a332b';
  ctx.font = 'bold 86px Georgia';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(char, 64, 72);
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

function letterMaterial(char: string): THREE.MeshPhysicalMaterial[] {
  let mats = letterMaterials.get(char);
  if (!mats) {
    const base = {
      roughness: 0.42,
      metalness: 0.0,
      clearcoat: 0.7,
      clearcoatRoughness: 0.22,
    };
    const side = new THREE.MeshPhysicalMaterial({ color: '#f7f2e8', ...base });
    const top = new THREE.MeshPhysicalMaterial({ map: letterTexture(char), ...base });
    mats = [side, top, side]; // cylinder 材质序：[侧面, 顶, 底]
    letterMaterials.set(char, mats);
  }
  return mats;
}

/** 字母珠（珠盘/手链/针挂珠共用）；opts.ghost 用于订单提示位 */
export function createLetterBeadMesh(
  char: string,
  opts?: { ghost?: boolean },
): THREE.Mesh {
  if (opts?.ghost) {
    // ghost 字母珠：透明度足够读出字（前瞻窗口内的字母信息）
    const mat = new THREE.MeshPhysicalMaterial({
      map: letterTexture(char),
      roughness: 0.42,
      transparent: true,
      opacity: 0.5,
    });
    const mesh = new THREE.Mesh(letterGeo, mat);
    mesh.userData.spec = { kind: 'letter', char } satisfies BeadSpec;
    mesh.userData.baseOpacity = 0.5; // 特写避让淡出的还原基准
    return mesh;
  }
  const mesh = new THREE.Mesh(letterGeo, letterMaterial(char));
  mesh.castShadow = true;
  mesh.userData.spec = { kind: 'letter', char } satisfies BeadSpec;
  return mesh;
}

// ---------- 程序化纹理（木纹 / 布纹：canvas 生成，无外部图片依赖） ----------

/** 程序化木纹：底色 + 纵向波动纹理条 + 细噪点（512²，RepeatWrapping 可平铺） */
export function woodTexture(base: string, grain: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  // 纹理条：竖向随机宽度的波动条（二次贝塞尔，模拟木板纤维走向）
  for (let i = 0; i < 34; i++) {
    const x = Math.random() * 512;
    ctx.strokeStyle = grain;
    ctx.globalAlpha = 0.06 + Math.random() * 0.14;
    ctx.lineWidth = 2 + Math.random() * 9;
    ctx.beginPath();
    ctx.moveTo(x, -16);
    for (let y = 64; y <= 512 + 32; y += 64) {
      ctx.quadraticCurveTo(x + (Math.random() - 0.5) * 10, y - 32, x + (Math.random() - 0.5) * 14, y);
    }
    ctx.stroke();
  }
  // 细噪点（木孔质感）
  ctx.globalAlpha = 0.05;
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? grain : '#ffffff';
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 1.5, 1.5);
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** 程序化布纹：底色 + 双向细织线 + 噪点（软垫织物质感） */
export function fabricTexture(base: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  ctx.globalAlpha = 0.05;
  ctx.strokeStyle = '#8a7a5e';
  ctx.lineWidth = 1;
  for (let i = 0; i < 256; i += 3) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? '#f5ecd8' : '#7a6a50';
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 1, 1);
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---------- 柜上展签（中文词义标签） ----------

/** 展签 canvas：圆角米白底牌 + 中文大字（风格贴 UI 状态 chip） */
/** 展签底牌贴图（切语言时 GameEngine.refreshLabels 也要重画，故 export） */
export function labelTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  // 圆角底牌
  ctx.fillStyle = 'rgba(255, 252, 246, 0.92)';
  roundRect(ctx, 4, 4, 248, 88, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90, 60, 30, 0.28)';
  ctx.lineWidth = 4;
  roundRect(ctx, 4, 4, 248, 88, 22);
  ctx.stroke();
  ctx.fillStyle = '#3a332b';
  ctx.font = 'bold 52px "PingFang SC", "Hiragino Sans GB", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 52);
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 柜上展签：链上方漂浮的中文词义牌（Sprite 永远面向镜头）；
 *  目标 scale 存 userData.targetScale，Q 弹出现动画由引擎驱动 */
export function makeLabelSprite(text: string): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: labelTexture(text),
    transparent: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.userData.targetScale = new THREE.Vector3(1.15, 0.43, 1);
  sprite.userData.labelText = text;
  sprite.scale.set(0.01, 0.01, 1); // Q 弹从 0 起
  return sprite;
}

/** 展签光晕：径向渐变暖光（additive 叠加），呼吸/扫光时垫在卡片后面泛光。
 *  SpriteMaterial 没有 emissive，发光感靠这层 additive 光晕 + 卡片 color 乘色双通道 */
export function makeLabelHalo(): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 64, 8, 128, 64, 118);
  grad.addColorStop(0, 'rgba(255, 214, 140, 0.85)');
  grad.addColorStop(0.55, 'rgba(255, 190, 110, 0.28)');
  grad.addColorStop(1, 'rgba(255, 180, 90, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);
  const mat = new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(canvas),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0, // 引擎按呼吸/扫光状态逐帧驱动
  });
  const sprite = new THREE.Sprite(mat);
  sprite.userData.targetScale = new THREE.Vector3(2.3, 1.3, 1);
  sprite.scale.set(2.3, 1.3, 1);
  return sprite;
}

// ---------- 手链绳环 ----------

export type LoopShape = {
  radiusX: number;
  radiusZ: number;
  center: THREE.Vector3;
};

/** 绳环上的点：椭圆 + 微波浪（与 makeLoopShape 的曲线公式一致） */
export function loopPointAt(
  loop: LoopShape,
  index: number,
  total: number,
): THREE.Vector3 {
  const a = (index / total) * Math.PI * 2;
  return new THREE.Vector3(
    loop.center.x + Math.cos(a) * loop.radiusX,
    loop.center.y + Math.sin(a * 2) * 0.06,
    loop.center.z + Math.sin(a) * loop.radiusZ,
  );
}

export function makeLoopShape(
  radiusX: number,
  radiusZ: number,
  center: THREE.Vector3,
): LoopShape {
  return { radiusX, radiusZ, center };
}

export function createStringLoop(loop: LoopShape): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  const N = 48;
  for (let i = 0; i < N; i++) {
    pts.push(loopPointAt(loop, i, N));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true);
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 128, 0.045, 8, true),
    mat('#d9c7a7', { roughness: 0.9 }), // mat 每次 new 新实例：特写淡出可独立动 opacity
  );
  mesh.userData.isStringLoop = true; // 引擎据此从场景取引用（特写避让组）
  return mesh;
}

// ---------- 珠盘 / 针 / 软垫 ----------

export function createTray(): THREE.Group {
  const g = new THREE.Group();
  // 车削轮廓（LatheGeometry 平滑法线）：矮座 → 盘体 → 翻沿 → 内凹盘面，木质托盘精致感
  // 盘面顶 ≈0.34（TRAY_TOP=0.35 的珠子落点基本贴合，避免动引擎常量）
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(2.35, 0),
    new THREE.Vector2(2.5, 0.08),
    new THREE.Vector2(2.42, 0.16),
    new THREE.Vector2(2.28, 0.18),
    new THREE.Vector2(2.34, 0.26),
    new THREE.Vector2(2.46, 0.4),
    new THREE.Vector2(2.4, 0.5),
    new THREE.Vector2(2.3, 0.52),
    new THREE.Vector2(2.24, 0.44),
    new THREE.Vector2(2.18, 0.36),
    new THREE.Vector2(2.1, 0.34),
    new THREE.Vector2(0.001, 0.34),
  ];
  const wood = woodTexture('#c9a06e', '#9a7247');
  wood.repeat.set(3, 1);
  const body = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 48),
    // 独立材质实例（不进 mat 缓存）：特写淡出动画要改 opacity，不能波及其他对象
    new THREE.MeshStandardMaterial({ map: wood, roughness: 0.72, metalness: 0 }),
  );
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  return g;
}

export function createNeedle(): THREE.Group {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 2.4, 12),
    mat('#c9cdd6', { roughness: 0.3, metalness: 0.6 }),
  );
  shaft.position.y = 1.2;
  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.045, 0.3, 12),
    mat('#c9cdd6', { roughness: 0.3, metalness: 0.6 }),
  );
  tip.position.y = 2.55;
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.6, 0.25, 24),
    mat('#e3d3ba'),
  );
  base.position.y = 0.125;
  base.receiveShadow = true;
  g.add(shaft, tip, base);
  return g;
}

/** 软垫：布纹圆垫 + 缝线包边圈（摆在木工作桌中央的穿珠操作垫） */
export function createCushion(): THREE.Group {
  const g = new THREE.Group();
  const tex = fabricTexture('#e9dbc4');
  tex.repeat.set(5, 5);
  const pad = new THREE.Mesh(
    new THREE.CylinderGeometry(6.8, 7.0, 0.16, 64),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 }),
  );
  pad.position.y = 0.08;
  pad.receiveShadow = true;
  // 缝线包边：细环贴着垫面（几何虚线感的替代，低调深米色）
  const stitch = new THREE.Mesh(
    new THREE.TorusGeometry(6.55, 0.035, 6, 128),
    mat('#c9b592', { roughness: 0.95 }),
  );
  stitch.rotation.x = Math.PI / 2;
  stitch.position.y = 0.17;
  g.add(pad, stitch);
  return g;
}

/** 程序化材质 */
export function mat(
  color: string,
  opts?: { roughness?: number; metalness?: number },
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts?.roughness ?? 0.9,
    metalness: opts?.metalness ?? 0,
    flatShading: true,
  });
}

// ---------- 小木屋场景（工作桌 / 木板墙 / 窗 / 手作道具） ----------

/** 实木工作桌：桌板顶面 y=0（所有玩法物件的基准面），桌腿向下 2.2 */
export function createWorkTable(): THREE.Group {
  const g = new THREE.Group();
  const tex = woodTexture('#a9805a', '#7c5a3c');
  tex.repeat.set(3, 2.6);
  const top = new THREE.Mesh(
    new THREE.BoxGeometry(16, 0.55, 14),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, metalness: 0 }),
  );
  top.position.y = -0.275;
  top.castShadow = true;
  top.receiveShadow = true;
  g.add(top);
  const legTex = woodTexture('#96703f', '#6b4c2c');
  legTex.repeat.set(1, 2);
  const legMat = new THREE.MeshStandardMaterial({ map: legTex, roughness: 0.85, metalness: 0 });
  const legGeo = new THREE.BoxGeometry(0.55, 2.2, 0.55);
  for (const [x, z] of [
    [-7.2, -6.2],
    [7.2, -6.2],
    [-7.2, 6.2],
    [7.2, 6.2],
  ]) {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(x, -1.65, z);
    leg.castShadow = false;
    g.add(leg);
  }
  return g;
}

/** 儿童房背景：木板墙推远成真房间（墙距桌沿 7+，桌与墙之间留出可摆道具的
 *  「生活带」——围屏感的根治在距离不在装饰）+ 奶白线脚窗（窗台盆栽 + 短窗帘）
 *  + 彩旗串两段 + 蜡笔涂鸦挂画两幅 + 身高尺 + 横梁串灯（静态氛围件，不参与玩法） */
export function createRoom(): THREE.Group {
  const g = new THREE.Group();
  const wallTex = woodTexture('#93694a', '#6d4c32');
  wallTex.repeat.set(14, 2.8);
  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(60, 14.1, 0.4), // 高 14.1：墙顶 10.05 高于视角俯角上限（polar 1.05）的视线，旋转视角不见墙顶外的背景；墙底埋进地板
    new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9, metalness: 0 }),
  );
  wall.position.set(0, 3.525, -14);
  wall.receiveShadow = true;
  g.add(wall);

  // 左右侧墙：推到 x=±15——成为房间两壁而非桌边挡板（深高墙不投影，防影子盖玩法区）；
  // 前端延伸到 z=+14（与地板前缘齐）：水平摇移视角里墙一直伸出画面，不见墙的端头截面
  const sideTex = woodTexture('#96714f', '#6f5236');
  sideTex.repeat.set(6, 2.8);
  const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.9, metalness: 0 });
  for (const x of [-15, 15]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.4, 14.1, 29), sideMat);
    side.position.set(x, 3.525, -0.5); // z -15 → +14；墙底埋进地板
    g.add(side);
  }

  // 木地板：顶面 y=-2.75 恰好接住桌腿底；大面积可见后提亮到与墙同族（原深棕是「俯视沉底」时代的定色，转角对比生硬）
  const floorTex = woodTexture('#7f5e42', '#5e4430');
  floorTex.repeat.set(12, 8);
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(60, 0.3, 34),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.95, metalness: 0 }),
  );
  floor.position.set(0, -2.9, -3);
  floor.receiveShadow = true;
  g.add(floor);

  // 屋顶横梁（跟后墙走）
  const beamTex = woodTexture('#7a5a3a', '#5a4028');
  beamTex.repeat.set(14, 1);
  const beam = new THREE.Mesh(
    new THREE.BoxGeometry(44, 0.55, 0.65),
    new THREE.MeshStandardMaterial({ map: beamTex, roughness: 0.9, metalness: 0 }),
  );
  beam.position.set(0, 6.6, -13.7);
  beam.castShadow = false;
  g.add(beam);

  // ---- 窗（童趣版）：奶白线脚框 + 渐变暖光板 + 四分格 + 外挑窗台 + 盆栽 + 短窗帘 ----
  // 墙前表面 z=-13.8；框/光板/棂依次向镜头侧排开（光板必须露在框外，否则被框体吞掉）
  const WX = 3.2;
  const WY = 4.0;
  const frameMat = mat('#f2e8d6', { roughness: 0.85 });
  const trimMat = mat('#e3d5bd', { roughness: 0.85 });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(4.3, 3.2, 0.14), frameMat);
  frame.position.set(WX, WY, -13.78);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(3.9, 2.8, 0.18), trimMat);
  trim.position.set(WX, WY, -13.76);
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.5, 2.4),
    new THREE.MeshBasicMaterial({ map: windowGlowTexture() }),
  );
  glow.position.set(WX, WY, -13.72);
  const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.4, 0.14), frameMat);
  mullionV.position.set(WX, WY, -13.68);
  const mullionH = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.12, 0.14), frameMat);
  mullionH.position.set(WX, WY, -13.68);
  // 窗台板：外挑一圈，台上摆盆栽
  const sill = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.18, 0.55), trimMat);
  sill.position.set(WX, WY - 1.69, -13.6);
  sill.castShadow = false;
  const sillPlant = createPlant();
  sillPlant.position.set(WX + 1.35, WY - 1.6, -13.55);
  sillPlant.scale.setScalar(0.8);
  // 短窗帘两片 + 帘杆（暖珊瑚条纹布）
  const rod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 5.8, 12),
    mat('#8a6647', { roughness: 0.7 }),
  );
  rod.rotation.z = Math.PI / 2;
  rod.position.set(WX, WY + 1.85, -13.6);
  const curtainMat = new THREE.MeshStandardMaterial({ map: curtainTexture(), roughness: 0.95 });
  g.add(frame, trim, glow, mullionV, mullionH, sill, sillPlant, rod);
  for (const cx of [WX - 2.6, WX + 2.6]) {
    const curtain = new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.6, 0.14), curtainMat);
    curtain.position.set(cx, WY + 0.5, -13.62);
    curtain.castShadow = false;
    g.add(curtain);
  }

  // 彩旗串：两段下垂弧贴梁横跨墙面（三角旗 5 色循环，材质预建复用）
  const flagColors = ['#e2795e', '#f2c14e', '#7fa8d9', '#8ec9a8', '#f2e8d6'];
  const flagMats = flagColors.map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, side: THREE.DoubleSide }),
  );
  const flagShape = new THREE.Shape();
  flagShape.moveTo(-0.27, 0);
  flagShape.lineTo(0.27, 0);
  flagShape.lineTo(0, -0.72);
  flagShape.closePath();
  const flagGeo = new THREE.ShapeGeometry(flagShape);
  const ropeMat = mat('#8a6647', { roughness: 0.8 });
  const addBunting = (x0: number, x1: number, sag: number) => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x0, 6.28, -13.7),
      new THREE.Vector3((x0 + x1) / 2, 6.28 - sag * 2, -13.7),
      new THREE.Vector3(x1, 6.28, -13.7),
    );
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.022, 6), ropeMat));
    for (let i = 0; i < 9; i++) {
      const t = (i + 0.5) / 9;
      const p = curve.getPoint(t);
      const flag = new THREE.Mesh(flagGeo, flagMats[i % flagMats.length]);
      flag.position.set(p.x, p.y, p.z + 0.02);
      g.add(flag);
    }
  };
  addBunting(-12.5, -1.0, 0.35);
  addBunting(0.6, 12.8, 0.35);

  // 挂画两幅（蜡笔涂鸦风：太阳 / 串珠链——后者呼应穿珠主题）
  const addFrame = (x: number, y: number, w: number, h: number, tex: THREE.CanvasTexture) => {
    const fr = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.1),
      mat('#c8a06a', { roughness: 0.8 }),
    );
    fr.position.set(x, y, -13.76);
    const art = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: tex }),
    );
    art.position.set(x, y, -13.69);
    g.add(fr, art);
  };
  addFrame(-6.2, 4.15, 1.7, 2.1, doodleSunTexture());
  addFrame(9.2, 4.2, 2.1, 1.5, doodleChainTexture());

  // 身高尺贴墙（童趣细节：奶白刻度板 + 顶部小星）
  const ruler = new THREE.Mesh(
    new THREE.PlaneGeometry(0.6, 4.4),
    new THREE.MeshBasicMaterial({ map: rulerTexture() }),
  );
  ruler.position.set(12.2, 3.6, -13.78);
  g.add(ruler);

  // 横梁串灯：暖光小圆点一排（夜灯感）
  const bulbGeo = new THREE.SphereGeometry(0.08, 10, 10);
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffe9b8' });
  for (let i = 0; i < 11; i++) {
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(-8 + i * 1.6, 6.2, -13.6);
    g.add(bulb);
  }
  return g;
}

/** 小盆栽：陶盆 + 三两片叶 + 顶花（窗台/矮柜通用点缀） */
export function createPlant(): THREE.Group {
  const g = new THREE.Group();
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.15, 0.28, 16),
    mat('#c96f5a', { roughness: 0.85 }),
  );
  pot.position.y = 0.14;
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 16), mat('#5a4028'));
  soil.position.y = 0.28;
  g.add(pot, soil);
  const leafGeo = new THREE.ConeGeometry(0.055, 0.42, 6);
  const leafMat = mat('#6f9e5f', { roughness: 0.9 });
  for (const [dx, dy, tilt] of [
    [-0.05, 0.46, 0.5],
    [0.05, 0.48, -0.4],
    [0, 0.5, 0.2],
    [-0.02, 0.44, -0.2],
  ] as const) {
    const leaf = new THREE.Mesh(leafGeo, leafMat);
    leaf.position.set(dx, dy, 0);
    leaf.rotation.z = tilt;
    leaf.castShadow = false;
    g.add(leaf);
  }
  const bloom = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 10, 10),
    mat('#e2795e', { roughness: 0.85 }),
  );
  bloom.position.set(0, 0.58, 0);
  pot.castShadow = false;
  pot.receiveShadow = true;
  g.add(bloom);
  return g;
}

/** 圆形双层地毯（桌边生活带的地面点缀，非 flat 布面感） */
export function createRug(): THREE.Group {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 3.2, 0.05, 48),
    new THREE.MeshStandardMaterial({ color: '#e9dbc4', roughness: 0.95, metalness: 0 }),
  );
  outer.position.y = 0.025;
  const inner = new THREE.Mesh(
    new THREE.CylinderGeometry(2.25, 2.25, 0.05, 48),
    new THREE.MeshStandardMaterial({ color: '#dfb9a0', roughness: 0.95, metalness: 0 }),
  );
  inner.position.y = 0.055;
  outer.receiveShadow = true;
  inner.receiveShadow = true;
  g.add(outer, inner);
  return g;
}

/** 积木散堆：三块彩色立方体错叠 + 一只横放圆柱滚一边（儿童房地面） */
export function createBlocks(): THREE.Group {
  const g = new THREE.Group();
  const s = 0.55;
  const blocks: [number, number, number, number, string][] = [
    [0, s / 2, 0, 0.2, '#d96a5a'],
    [s * 0.5, s / 2 + s, s * 0.1, -0.4, '#f2c14e'],
    [s * 0.9, s / 2, s * 0.5, 0.7, '#7fa8d9'],
  ];
  for (const [x, y, z, ry, c] of blocks) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), mat(c, { roughness: 0.85 }));
    b.position.set(x, y, z);
    b.rotation.y = ry;
    b.castShadow = false;
    b.receiveShadow = true;
    g.add(b);
  }
  const log = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.6, 16),
    mat('#8ec9a8', { roughness: 0.85 }),
  );
  log.rotation.z = Math.PI / 2;
  log.position.set(-0.5, 0.24, 0.35);
  log.castShadow = false;
  g.add(log);
  return g;
}

/** 条纹玩具球（地毯上的童趣点缀） */
export function createBall(): THREE.Mesh {
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.45, 24, 24),
    new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.7, metalness: 0 }),
  );
  ball.castShadow = false;
  return ball;
}

/** 玩具箱：矮木箱 + 箱口探出的两颗大珠（收纳没盖严的生活感） */
export function createToyBox(): THREE.Group {
  const g = new THREE.Group();
  const tex = woodTexture('#b98e5e', '#8a6338');
  tex.repeat.set(2, 1);
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(1.7, 0.95, 1.15),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0 }),
  );
  box.position.y = 0.475;
  box.castShadow = false;
  box.receiveShadow = true;
  g.add(box);
  const beadA = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 16, 16),
    mat('#e2795e', { roughness: 0.7 }),
  );
  beadA.position.set(-0.3, 1.0, 0.15);
  const beadB = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 16, 16),
    mat('#f2c14e', { roughness: 0.7 }),
  );
  beadB.position.set(0.25, 0.98, -0.2);
  beadA.castShadow = false;
  beadB.castShadow = false;
  g.add(beadA, beadB);
  return g;
}

/** 靠墙矮柜：柜体 + 柜面竖书三本 / 小相框 / 小盆栽（生活带陈设） */
export function createLowShelf(): THREE.Group {
  const g = new THREE.Group();
  const tex = woodTexture('#a8815f', '#7c5a3c');
  tex.repeat.set(4, 1);
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(4.2, 1.15, 0.75),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0 }),
  );
  body.position.y = 0.575;
  body.castShadow = false;
  body.receiveShadow = true;
  g.add(body);
  const bookColors = ['#d96a5a', '#7fa8d9', '#8ec9a8'];
  bookColors.forEach((c, i) => {
    const book = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.55, 0.38), mat(c, { roughness: 0.9 }));
    book.position.set(-1.5 + i * 0.2, 1.43, 0.05);
    book.rotation.z = i === 2 ? -0.18 : 0; // 末本斜靠
    book.castShadow = false;
    g.add(book);
  });
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.62, 0.07),
    mat('#f2e8d6', { roughness: 0.85 }),
  );
  frame.position.set(-0.3, 1.46, 0.1);
  frame.rotation.y = 0.25;
  const photo = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.44),
    new THREE.MeshBasicMaterial({ map: doodleChainTexture() }),
  );
  photo.position.set(0, 0, 0.041);
  frame.add(photo);
  g.add(frame);
  const plant = createPlant();
  plant.scale.setScalar(0.85);
  plant.position.set(0.9, 1.15, 0.05);
  g.add(plant);
  return g;
}

// ---- 儿童房 canvas 程序化贴图（窗光渐变 / 窗帘条纹 / 涂鸦挂画 / 身高尺 / 玩具球） ----

/** 窗光板：上亮下暖渐变 + 一团太阳光晕（「窗在发光」的错觉升级版） */
function windowGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#fff6e0');
  grad.addColorStop(0.55, '#ffe2ae');
  grad.addColorStop(1, '#ffc985');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const halo = ctx.createRadialGradient(44, 34, 4, 44, 34, 46);
  halo.addColorStop(0, 'rgba(255,255,240,0.95)');
  halo.addColorStop(1, 'rgba(255,255,240,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 窗帘布：暖珊瑚底 + 奶白竖条纹 */
function curtainTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e08b6d';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#f7e8d2';
  for (const x of [14, 50, 86]) ctx.fillRect(x, 0, 14, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

/** 蜡笔太阳涂鸦（挂画 A）：橙黄圆 + 放射短线 + 绿草基线 */
function doodleSunTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f7efe2';
  ctx.fillRect(0, 0, 128, 160);
  ctx.strokeStyle = '#e8a13c';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(64, 62, 26, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 34, 62 + Math.sin(a) * 34);
    ctx.lineTo(64 + Math.cos(a) * 48, 62 + Math.sin(a) * 48);
    ctx.stroke();
  }
  ctx.strokeStyle = '#8ec9a8';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(10, 128);
  ctx.quadraticCurveTo(64, 116, 118, 128);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 串珠链涂鸦（挂画 B，呼应穿珠主题）：弧线上的彩色圆珠 */
function doodleChainTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f7efe2';
  ctx.fillRect(0, 0, 192, 128);
  ctx.strokeStyle = '#b8a68c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(20, 88);
  ctx.quadraticCurveTo(96, 30, 172, 88);
  ctx.stroke();
  const qx = (t: number) => (1 - t) ** 2 * 20 + 2 * (1 - t) * t * 96 + t ** 2 * 172;
  const qy = (t: number) => (1 - t) ** 2 * 88 + 2 * (1 - t) * t * 30 + t ** 2 * 88;
  const colors = ['#e2795e', '#f2c14e', '#7fa8d9', '#8ec9a8', '#d97fa6'];
  colors.forEach((col, i) => {
    const t = 0.12 + i * 0.19;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(qx(t), qy(t), 11, 0, Math.PI * 2);
    ctx.fill();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 身高尺：奶白刻度板 + 顶部八向小星 */
function rulerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 448;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f2e8d6';
  ctx.fillRect(0, 0, 64, 448);
  ctx.strokeStyle = '#c8a06a';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 60, 444);
  ctx.strokeStyle = '#b8a68c';
  ctx.lineWidth = 3;
  for (let i = 1; i <= 14; i++) {
    const y = 448 - i * 30;
    ctx.beginPath();
    ctx.moveTo(6, y);
    ctx.lineTo(i % 2 === 0 ? 30 : 18, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#f2c14e';
  ctx.lineWidth = 4;
  for (const [dx, dy] of [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
    [-0.7, -0.7],
    [0.7, -0.7],
    [-0.7, 0.7],
    [0.7, 0.7],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(32 + dx * 5, 30 + dy * 5);
    ctx.lineTo(32 + dx * 14, 30 + dy * 14);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 条纹玩具球贴图：珊瑚与奶白相间竖条 */
function ballTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f2e8d6';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#e2795e';
  ctx.fillRect(0, 0, 32, 64);
  ctx.fillRect(64, 0, 32, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 木质线轴（手作道具）：中柱 + 上下凸缘 + 一段缠线 */
export function createSpool(threadColor: string): THREE.Group {
  const g = new THREE.Group();
  const woodMat = mat('#b08855', { roughness: 0.8 });
  const flangeGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.08, 24);
  const top = new THREE.Mesh(flangeGeo, woodMat);
  top.position.y = 0.62;
  const bottom = new THREE.Mesh(flangeGeo, woodMat);
  bottom.position.y = 0.04;
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.56, 16), woodMat);
  core.position.y = 0.32;
  const thread = new THREE.Mesh(
    new THREE.CylinderGeometry(0.27, 0.27, 0.34, 20),
    mat(threadColor, { roughness: 0.9 }),
  );
  thread.position.y = 0.36;
  [top, bottom, core, thread].forEach((m) => {
    m.castShadow = false;
    m.receiveShadow = true;
  });
  g.add(top, bottom, core, thread);
  return g;
}

/** 珠罐（手作道具）：半透明玻璃罐 + 木盖 + 罐底几颗散珠 */
export function createJar(): THREE.Group {
  const g = new THREE.Group();
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.52, 0.58, 0.9, 24, 1, true),
    new THREE.MeshPhysicalMaterial({
      color: '#dfe9e6',
      roughness: 0.15,
      metalness: 0,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    }),
  );
  glass.position.y = 0.45;
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.16, 24), mat('#9a7247'));
  lid.position.y = 0.96;
  lid.castShadow = false;
  glass.castShadow = false;
  const pileGeo = new THREE.SphereGeometry(0.13, 12, 10);
  const pileColors = ['#e2734f', '#e9c46a', '#7fb285', '#6d8fc9'];
  pileColors.forEach((c, i) => {
    const b = new THREE.Mesh(pileGeo, mat(c, { roughness: 0.5 }));
    const a = (i / pileColors.length) * Math.PI * 2;
    b.position.set(Math.cos(a) * 0.2, 0.16, Math.sin(a) * 0.2);
    g.add(b);
  });
  g.add(glass, lid);
  return g;
}
