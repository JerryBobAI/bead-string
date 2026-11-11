/**
 * 游戏引擎总装配：场景、游戏循环、交互、飞行动画、音效。
 * 规则判定一律调用 model.ts 的纯函数（pickBead 唯一结算入口）；
 * 本文件不写游戏规则的"第二份真相"——动画与音效只是对结算结果的视觉/听觉跟随。
 * 循环纪律：dt 钳制 0.05s，防止切后台回来一次性跳变。
 * 结算即时、动画异步：飞行中的珠不可再点（已移出 pickables），但不阻塞后续点击。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  BeadSpec,
  PickResult,
  Round,
  RoundStatus,
  LOOKAHEAD,
  WORD_EXCLUDE_WINDOW,
  WORD_LIST,
  WORD_MEANINGS,
  RARITIES,
  MAX_RARITY,
  nextExcludeWords,
  colorHex,
  initialRound,
  pickBead,
  sameSpec,
} from '../model';
import { type Lang, t, tf, type StringKey } from '../i18n';
import {
  BEAD_RADIUS,
  LETTER_HEIGHT,
  createBeadMesh,
  createLetterBeadMesh,
  labelTexture,
  loopPointAt,
  makeLabelHalo,
  makeLabelSprite,
} from './assets';
import { clearSave, loadSave, writeSave, type ShelfEntry } from './save';
import { BOX_POS, DISPLAY_PLATE_POS, NEEDLE_SLOTS, TRAY_POS, WorldParts, buildWorld } from './world';
import { LightingSystem } from './lighting';

/** 概览机位（点开始前的待机态）：全屋视角——柜、玩法区、墙面装饰带全部入画，
 *  先看整个房间再飞进工作位，开场有「走进来」的层次感 */
const OVERVIEW_POS = new THREE.Vector3(0, 8.6, 14.2);
const OVERVIEW_TGT = new THREE.Vector3(0, 1.2, 0.2);
/** 玩法机位（点开始后 / 新单复位）：俯视特写——俯角 ~45°、玩法区占满画面、柜在画面上部
 *  （用户图 33 构图，三组候选截图对比选定）；dist 11.1 距离联动 polar 余量 0.065 rad 合规。
 *  applyAspectFit 竖屏、挂柜回位镜头、新单 flyHome 复位共用一个真源 */
const HOME_POS = new THREE.Vector3(0, 9.2, 7.4);
const HOME_TGT = new THREE.Vector3(0, 1.4, -0.5);
import { InteractionSystem } from './interaction';
import { SfxPlayer, SfxName } from './audio';

export type UiSnapshot = {
  /** 随机订单由引擎持有，UI 依赖快照回传（避免 UI 侧二次生成导致订单不一致） */
  word: string;
  pattern: BeadSpec[];
  strungCount: number;
  patternLength: number;
  needle: BeadSpec[];
  status: RoundStatus;
  /** 展示架上已收藏的手链数（作品感） */
  shelfCount: number;
  /** 完成仪式阶段（UI 据此淡入淡出「挂上展示柜」按钮） */
  finale: 'idle' | 'plate' | 'hanging';
  /** 柜上已有手串的词（订单卡据此显示「再拼合成」徽标） */
  shelfWords: string[];
  /** 柜与钩都满 → 挂柜暂缓，UI 弹收纳盒浮层（玩家选链腾位） */
  awaitBoxing: boolean;
  /** 盒内手链数（HUD 入口显示；0 时入口隐藏） */
  boxed: number;
  /** 收纳盒查看浮层是否打开（点桌面收纳盒道具开，关闭钮关） */
  boxOpen: boolean;
  /** 圆盘前缘屏幕坐标（plate 态提供，「挂上展示柜」按钮就近贴着转盘；其余态 null） */
  hangBtnPos: { x: number; y: number } | null;
  /** 音频偏好（设置面板开关状态） */
  audio: { bgm: boolean; sfx: boolean };
};

export type EngineCallbacks = {
  onSnapshot(snapshot: UiSnapshot): void;
  onMessage(message: string): void;
};

type Flight = {
  mesh: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  rotFromX: number;
  rotToX: number;
  t: number;
  dur: number;
  arc: number;
  /** 起飞延迟（秒）：完成仪式的逐珠错峰飞行 */
  delay: number;
};

/** 组补间：完成仪式中链圈整组的位姿/缩放插值（圆盘展示 → 挂上展示架） */

/** Q 弹出现动画：缩放从 0 回弹到 userData.targetScale（柜上展签等） */
type Pop = { obj: THREE.Object3D; t: number };

/** 镜头关键帧：pos/target 依次平滑过渡，hold 为到达后停留秒数 */
type CineFrame = { pos: THREE.Vector3; tgt: THREE.Vector3; dur: number; hold: number };

/** 展示圆盘特写：平铺环为正圆（旋转展示时珠迹与链绳 tube 严格贴合） */
const PLATE_LOOP_A = 0.9;
const PLATE_LOOP_B = 0.9;
/** 挂柜 U 形吊串：底部半圆 + 两垂直腿（链搭横木的真实形态）。
 *  珠距 ≥ 珠径（0.40）保证珠子相切不重叠；垂长由珠数驱动，链长珠多垂得深 */
const U_PITCH = 0.26; // 挂柜珠缩放 0.55 后珠径约 0.22，0.26 相切且留隙
const U_R = 0.28; // 短链最小半宽（U 形紧凑，腿/弧比例均衡）
const U_R_MAX = 0.75; // 长链加深柜位时半宽上限（不越过槽距 1.6）
const SHELF_CAPACITY = 10; // 柜容量（2 层 × 5 档）；满后新链寄存柜边挂钩，绝不覆盖已有收藏
const BASKET_CAPACITY = 8; // 柜边挂钩容量（2 柱 × 前/后 × 2 层）；满后弹收纳盒选链腾位
/** 链绳材质（tube 共用） */
/** 绳材质按珍稀度等级缓存（普通米白 → 稀有湖蓝 → 史诗绛紫 → 传说鎏金） */
const ROPE_MATS = RARITIES.map(
  (r) => new THREE.MeshStandardMaterial({ color: r.ropeHex, roughness: 0.85, metalness: 0 }),
);

/** 圆盘特写自转：恰好 1 整圈（0 → 2π）。首字母「在画面左侧」由 plateRingPos 的 π 基准
 *  相位保证（摊开时首字母已在左侧，转一整圈回到原位停稳）——圈数 = 1，转速从容；
 *  停稳后触发真实光源扫光 */
const PLATE_SPIN_SPEED = 1.7;
const PLATE_SPIN_END = Math.PI * 2;
/** 扫光时长：光从环左缘扫到右缘（广告打光式的顺滑一掠） */
const PLATE_SWEEP_DUR = 1.6;

const TRAY_TOP = 0.35;
const FLY_DUR = 0.45;
/** 点珠结果 → 文案 key（文案在 i18n.STRINGS，跟随当前语言） */
const RESULT_KEY: Record<PickResult, StringKey | ''> = {
  strung: 'msgStrung',
  needled: 'msgNeedled',
  done: 'msgDone',
  failed: 'msgFailed',
  empty: 'msgEmpty',
  noop: '',
};
const RESULT_SFX: Partial<Record<PickResult, SfxName>> = {
  needled: 'needle',
  done: 'twist',
  failed: 'failed',
};

/** 针槽差集：prev 有而 cur 没有的珠（= 从针上滑走的珠，按 sameSpec 对齐） */
function needleRemoved(prev: BeadSpec[], cur: BeadSpec[]): BeadSpec[] {
  const rest = [...cur];
  const removed: BeadSpec[] = [];
  for (const s of prev) {
    const i = rest.findIndex((t) => sameSpec(s, t));
    if (i === -1) removed.push(s);
    else rest.splice(i, 1);
  }
  return removed;
}

export class GameEngine {
  round: Round = initialRound();
  /** 最近几单的词（换词排除窗口，见 model.WORD_EXCLUDE_WINDOW） */
  private recentWords: string[] = [this.round.word];
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private clock = new THREE.Clock();
  private frame = 0;

  private world!: WorldParts;
  private lighting!: LightingSystem;
  private interaction!: InteractionSystem;
  private sfx = new SfxPlayer();

  private bowlMeshes: THREE.Mesh[] = [];
  private strungMeshes: THREE.Mesh[] = [];
  private needleMeshes: THREE.Mesh[] = [];
  private ghostMeshes: THREE.Mesh[] = [];
  private flights: Flight[] = [];
  /** Q 弹出现动画（柜上展签）：easeOutBack 回弹到目标缩放 */
  private pops: Pop[] = [];
  /** 到位强调动画（挂柜展签「叮」一拍）：scale 放大 18% 再回弹，物件全程可见 */
  private pulses: Pop[] = [];
  /** 特写展签呼吸计时（连续累计不重置：重置会造成相位跳变） */
  private labelBreathT = 0;
  /** 挂柜飞行中的展签（终幕归档进收藏单元，与 hangTube 同路径） */
  private hangLabel: THREE.Sprite | null = null;
  /** 圆盘特写态的展签（镜头定格后浮现，挂柜时收走——柜上另挂新签） */
  private plateLabel: THREE.Sprite | null = null;
  /** 展签呼吸光晕（additive 暖光垫在卡片后）：特写态呼吸驱动，挂柜时跟随展签衰减退场 */
  private plateHalo: THREE.Sprite | null = null;
  private haloFadeT = -1; // ≥0 表示光晕退场衰减进行中（秒）
  /** 特写扫光：自转停稳后真实点光从左到右掠过珠面（一次性）；light 为移动特效灯。
   *  灯是动画对象（随扫光 add/remove），静态光照仍由 lighting.ts 单一写入 */
  private plateSweep: { t: number } | null = null;
  private plateSweepDone = false;
  private sweepLight: THREE.PointLight | null = null;
  /** 扫光期间珠子的克隆材质（emissive 独立驱动「被灯点亮」；结束后还原并释放。
   *  珠材质按色共享缓存，直接改 emissive 会波及柜上/针上的同色珠） */
  private sweepClones: { mesh: THREE.Mesh; orig: THREE.Material | THREE.Material[] }[] = [];
  /** 待编珠盘淡出/淡入（特写定格时避让画面，新单开始时恢复）：dir 1=淡出 -1=淡入 */
  private loopFade: { t: number; dir: 1 | -1 } | null = null;
  /** 展示架上已挂的手链（reset 不清理——作品要留下来）；userData.word 标记词供同名合成 */
  private shelfMeshes: THREE.Group[] = [];
  private shelfCount = 0;
  /** 柜满溢出的寄存链（挂柜边立柱挂钩，硬底线：任何已有收藏不覆盖不丢失） */
  private basketMeshes: THREE.Group[] = [];
  /** 收纳盒里的链（钩满后玩家选入；盒内不渲染，且不参与同名合成——无法升级） */
  private boxed: ShelfEntry[] = [];
  /** 钩也挂满 → 挂柜按钮暂缓，等玩家在收纳盒浮层里选链腾位（UI 订阅快照弹浮层） */
  private awaitBoxing = false;
  /** 收纳盒查看浮层（点桌面收纳盒道具开合；盒内链只读展示，不参与合成） */
  private boxOpen = false;
  /** 挂柜动画正在用的档号（hangShowcase 定，finishFinale 归档时写进 userData.slot） */
  private hangSlotNo = 0;
  /** 本次挂柜是否走寄存挂钩（hangShowcase 定，展签落点/归档分支共用） */
  private hangUseBasket = false;
  /** 本次挂柜用的钩号（hangShowcase 定，finishFinale 归档时写进 userData.hook） */
  private hangHookNo = 0;
  /** 本次挂柜若为同名合成，指向柜上旧链（hangShowcase 定，finishFinale 消费后就地换血） */
  private mergePrev?: THREE.Group;
  /** 词 → 柜上该词手串的珍稀度等级（RARITIES 下标；同名 2 合 1 升级） */
  private shelfRarity = new Map<string, number>();
  /** 短特效（合并闪光等）：scale/opacity 随时间衰减后移除 */
  private fxAnims: { mesh: THREE.Mesh; t: number; dur: number; s0: number; s1: number }[] = [];
  /** 挂柜按钮的屏幕锚点（plate 态镜头定格后投影一次；离开 plate 清空） */
  private plateBtnPos: { x: number; y: number } | null = null;
  /** 竖屏 applyAspectFit 的拉远基准机位：待机用概览位，进玩法后切玩法位（enterPlay 切换） */
  private camBase: THREE.Vector3 = OVERVIEW_POS;
  /** 完成仪式状态：idle 无；plate 链在圆盘悬浮展示（等玩家确认）；hanging 链正挂向展示柜 */
  private finale: 'idle' | 'plate' | 'hanging' = 'idle';
  /** 仪式中的珠串（挂柜完成后与链绳一起并入 shelfMeshes 收藏单元） */
  private finaleBeads: { mesh: THREE.Mesh; phase: number }[] = [];
  private plateTube: THREE.Mesh | null = null;
  private hangTube: THREE.Mesh | null = null;
  private cine: {
    frames: CineFrame[];
    i: number;
    t: number;
    holdT: number;
    fromPos: THREE.Vector3;
    fromTgt: THREE.Vector3;
  } | null = null;
  private finaleTimers: number[] = [];
  private floatT = 0;
  private plateSpin = 0;

  constructor(
    private container: HTMLElement,
    private callbacks: EngineCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(
      50,
      container.clientWidth / container.clientHeight,
      0.1,
      100,
    );
    this.camera.position.copy(OVERVIEW_POS); // 待机停在全屋概览，点开始飞进玩法特写（enterPlay）

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(OVERVIEW_TGT);
    // 视野限定：治愈系固定机位 + 小范围摇移，视线始终留在房间内——
    // 拉远/转侧会看到侧墙变「隔板」+ 墙外虚无（用户：「跟网吧一样的隔间」）
    this.controls.minDistance = 7;
    this.controls.maxDistance = 17; // 拉远上限≈概览机位（dist 15.8，本来就是合法视角）；墙顶封闭由每帧距离联动 polar 兜底
    this.controls.minPolarAngle = 0.15; // 占位：每帧按距离联动重算（update 循环里），近距离允许近乎正俯视桌面
    this.controls.maxPolarAngle = 1.35;
    this.controls.minAzimuthAngle = -0.5; // 水平摇移 ±28.6°：转不到墙的侧面，墙延伸出画面
    this.controls.maxAzimuthAngle = 0.5;
    this.controls.enablePan = false;
    this.controls.update();
    this.applyAspectFit(); // 竖屏重定位 + 放宽上限（在 controls 就绪后调用，宽高比变化走 onResize 同一入口）

    this.world = buildWorld(this.scene);
    this.initLoopFade();
    this.lighting = new LightingSystem(this.scene, this.renderer);
    this.interaction = new InteractionSystem(this.camera, this.renderer.domElement, {
      onBeadPicked: (mesh) => this.settle(mesh),
    });
    // 收纳盒道具注册为常驻可点物（不随每单清场）：点击打开盒查看盒内手链
    this.world.boxGroup.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.userData.prop = 'box';
        this.interaction.propPickables.push(o);
      }
    });

    // 存档恢复：柜上收藏、换词窗口、音频偏好（刷新后手链还在）
    const saved = loadSave();
    if (saved) {
      this.recentWords = saved.recentWords.slice();
      for (const e of saved.shelf) this.shelfRarity.set(e.word, e.lv);
      // 寄存链等级也入册，但不覆盖柜上同名（柜为真相源；寄存词不参与合成判定）
      for (const e of saved.basket ?? []) if (!this.shelfRarity.has(e.word)) this.shelfRarity.set(e.word, e.lv);
      // 盒内链等级同样入册（单词表可见），但不覆盖展示链（盒内词不参与合成判定）
      for (const e of saved.boxed ?? []) if (!this.shelfRarity.has(e.word)) this.shelfRarity.set(e.word, e.lv);
      this.round = initialRound(nextExcludeWords(this.recentWords, this.upgradedWords()));
      this.recentWords.push(this.round.word);
      if (this.recentWords.length > WORD_EXCLUDE_WINDOW) this.recentWords.shift();
      this.sfx.setBgmMuted(!saved.audio.bgm);
      this.sfx.setSfxMuted(!saved.audio.sfx);
    }

    this.buildRoundVisuals();
    if (saved) {
      saved.shelf.forEach((e, i) => this.buildShelfEntry(e, i));
      (saved.basket ?? []).forEach((e, i) => this.buildBasketEntry(e, i)); // 柜满寄存链照常重建
      this.boxed = (saved.boxed ?? []).slice(); // 盒内链只恢复数据（不渲染）
      this.shelfCount = saved.shelf.length;
      if (this.shelfCount >= 5) this.world.setSecondShelfBar(true); // 存档已满一层 → 第二层横木显形
    }

    window.addEventListener('resize', this.onResize);
    void this.sfx.preload();
    this.pushSnapshot();
  }

  start(): void {
    this.frame = requestAnimationFrame(this.animate);
  }

  /** 点开始穿珠：从全屋概览飞进玩法特写（cine 禁操作 ~1.3s）；已在玩法位附近幂等跳过 */
  enterPlay(): void {
    this.camBase = HOME_POS; // 竖屏拉远基准切到玩法位（resize 后不再回概览）
    if (this.camera.position.distanceTo(HOME_POS) < 0.3 && this.controls.target.distanceTo(HOME_TGT) < 0.3) return;
    this.startCine([{ pos: HOME_POS.clone(), tgt: HOME_TGT.clone(), dur: 1.3, hold: 0 }]);
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    window.removeEventListener('resize', this.onResize);
    this.interaction.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ---------- 玩家操作入口（UI 调用） ----------

  /** 重开新单：清理全部动态珠，重建（展示架 shelfMeshes 保留——作品收藏）；forceWord 仅供验证钩子 */
  reset(forceWord?: string): void {
    this.flyHome(); // 新单从默认构图开始：玩家拖走的机位平滑飞回（已在 home 时幂等跳过）
    this.flights = [];
    this.clearFinaleTimers();
    this.disposeHalo(); // 特写中重置：光晕幂等清掉
    this.restoreSweepClones(); // 特写/扫光中重置：克隆材质还原（幂等，无克隆时空转）
    // 新单开始：特写时淡出的绳环淡入恢复（已满透明度时 updateLoopFade 幂等跳过）
    this.loopFade = { t: 0, dir: -1 };
    for (const m of [...this.bowlMeshes, ...this.strungMeshes, ...this.needleMeshes, ...this.ghostMeshes]) {
      this.scene.remove(m);
    }
    this.bowlMeshes = [];
    this.strungMeshes = [];
    this.needleMeshes = [];
    this.ghostMeshes = [];
    this.interaction.pickables = [];
    // 换词排除：最近几单都排除；已合成升级过的词（等级 ≥1）冷却清零，可立即再拼追下一级
    this.round = initialRound(nextExcludeWords(this.recentWords, this.upgradedWords()), forceWord);
    this.recentWords.push(this.round.word);
    if (this.recentWords.length > WORD_EXCLUDE_WINDOW) this.recentWords.shift();
    this.buildRoundVisuals();
    this.callbacks.onMessage(t(this.lang, 'msgNewOrder'));
    this.pushSnapshot();
  }

  /** 验证/自动化入口：与点击走同一套结算（结算纪律） */
  debugPick(spec: BeadSpec): PickResult {
    const mesh = this.bowlMeshes.find((m) => sameSpec(m.userData.spec as BeadSpec, spec));
    if (!mesh) return pickBead(this.round, spec); // 盘珠已尽，仍走规则结算兜底
    return this.settle(mesh);
  }

  /** 验证钩子：重开一单指定词的订单（绕过排除名单，供合成路径自动化验证） */
  debugStartWord(word: string): void {
    this.reset(word);
  }

  // ---------- 存档（v0.7：刷新后柜上收藏还在） ----------

  /** 按存档条目重建一条柜上收藏（珠序列 + 该等级绳色的 U 形链管） */
  private buildShelfEntry(e: ShelfEntry, index: number): void {
    const g = this.buildShelfGroup(e, index);
    this.scene.add(g);
    this.shelfMeshes.push(g);
  }

  /** 柜上收藏单元重建体（buildShelfEntry 与盒链换出共用；不入列不挂场景） */
  private buildShelfGroup(e: ShelfEntry, slotNo: number): THREE.Group {
    const slot = this.world.shelfSlot(slotNo);
    const top = this.shelfHangTop(slot);
    const pts = this.uArcPoints(e.specs.length, top);
    const g = new THREE.Group();
    e.specs.forEach((spec, i) => {
      const mesh = spec.kind === 'letter' ? createLetterBeadMesh(spec.char) : createBeadMesh(spec.color);
      mesh.scale.setScalar(0.55);
      if (spec.kind === 'letter') mesh.rotation.x = Math.PI / 2; // 挂柜态立起（与仪式终态一致）
      mesh.position.copy(pts[i]);
      mesh.userData.spec = spec;
      g.add(mesh);
    });
    g.add(this.makeDropTube(top, e.lv));
    g.add(this.addShelfLabel(slot, e.word)); // 存档恢复补展签（Q 弹重播一次，无妨）
    g.userData.word = e.word;
    g.userData.slot = slotNo;
    return g;
  }

  /** 按存档条目重建一条柜边寄存链（钩位 U 形，与挂柜管线同源） */
  private buildBasketEntry(e: ShelfEntry, index: number): void {
    const g = this.buildBasketGroup(e, index);
    this.scene.add(g);
    this.basketMeshes.push(g);
  }

  /** 寄存链重建体（buildBasketEntry 与盒链换出共用；不入列不挂场景） */
  private buildBasketGroup(e: ShelfEntry, hookNo: number): THREE.Group {
    const slot = this.world.basketHookSlot(hookNo);
    const pts = this.uArcPoints(e.specs.length, slot);
    const g = new THREE.Group();
    e.specs.forEach((spec, i) => {
      const mesh = spec.kind === 'letter' ? createLetterBeadMesh(spec.char) : createBeadMesh(spec.color);
      mesh.scale.setScalar(0.55);
      if (spec.kind === 'letter') mesh.rotation.x = Math.PI / 2;
      mesh.position.copy(pts[i]);
      mesh.userData.spec = spec;
      g.add(mesh);
    });
    g.add(this.makeDropTube(slot, e.lv));
    g.add(this.addShelfLabel(slot, e.word, this.basketLabelPos(slot)));
    g.userData.word = e.word;
    g.userData.basket = true;
    g.userData.hook = hookNo;
    return g;
  }

  /** 落盘：柜上收藏（词/等级/珠序列）+ 柜满寄存链 + 换词窗口 + 音频偏好 */
  private saveNow(): void {
    const entryOf = (g: THREE.Group) => {
      const word = g.userData.word as string;
      return {
        word,
        lv: this.shelfRarity.get(word) ?? 0,
        specs: g.children.filter((c) => c.userData.spec).map((c) => c.userData.spec as BeadSpec),
      };
    };
    writeSave({
      shelf: this.shelfMeshes.map(entryOf),
      basket: this.basketMeshes.map(entryOf),
      boxed: this.boxed.slice(),
      recentWords: this.recentWords,
      audio: { bgm: !this.sfx.bgmMuted, sfx: !this.sfx.sfxMuted },
    });
  }

  /** 音频偏好（设置面板调用）：切静音并落盘 */
  setBgmMuted(v: boolean): void {
    this.sfx.setBgmMuted(v);
    this.saveNow();
    this.pushSnapshot();
  }

  setSfxMuted(v: boolean): void {
    this.sfx.setSfxMuted(v);
    this.saveNow();
    this.pushSnapshot();
  }

  /** 重置进度：清存档 + 清柜 + 重开新单（设置面板调用） */
  resetProgress(): void {
    clearSave();
    for (const g of this.shelfMeshes) this.scene.remove(g);
    this.shelfMeshes = [];
    for (const g of this.basketMeshes) this.scene.remove(g); // 柜边寄存链一并清
    this.basketMeshes = [];
    this.boxed = []; // 收纳盒一并清
    this.awaitBoxing = false;
    this.boxOpen = false;
    this.mergePrev = undefined;
    this.shelfRarity.clear();
    this.shelfCount = 0;
    this.recentWords = [];
    // 挂柜动画中重置的残留挂件（展签/链绳在 scene 顶层，不在 shelfMeshes 里）
    if (this.hangLabel) {
      this.scene.remove(this.hangLabel);
      this.hangLabel = null;
    }
    if (this.hangTube) {
      this.scene.remove(this.hangTube);
      this.hangTube = null;
    }
    if (this.plateLabel) {
      this.scene.remove(this.plateLabel);
      this.plateLabel = null;
    }
    if (this.sweepLight) {
      this.scene.remove(this.sweepLight);
      this.sweepLight.dispose();
      this.sweepLight = null;
      this.plateSweep = null;
    }
    this.world.setSecondShelfBar(false); // 第二层横木同步复位（第一层不满不显示）
    this.reset();
  }

  // ---------- 收纳盒（柜+钩都满后，玩家选链腾位） ----------

  /** 收纳浮层候选：柜上与钩上的展示链（key 定位收哪条；盒内链不进清单） */
  boxingList(): { key: string; word: string; lv: number; where: 'shelf' | 'hook' }[] {
    return [
      ...this.shelfMeshes.map((g, i) => ({
        key: `shelf:${i}`,
        word: g.userData.word as string,
        lv: this.shelfRarity.get(g.userData.word as string) ?? 0,
        where: 'shelf' as const,
      })),
      ...this.basketMeshes.map((g, i) => ({
        key: `hook:${i}`,
        word: g.userData.word as string,
        lv: this.shelfRarity.get(g.userData.word as string) ?? 0,
        where: 'hook' as const,
      })),
    ];
  }

  /** 取消收纳：关浮层回到 done 态（挂柜按钮仍在，玩家可换词或再点挂柜） */
  cancelBoxing(): void {
    this.awaitBoxing = false;
    this.pushSnapshot();
  }

  /** 点桌面收纳盒道具：打开查看浮层（盒内链只读展示，不参与合成） */
  openBox(): void {
    if (this.awaitBoxing) return; // 腾位浮层优先，两层不叠
    this.boxOpen = true;
    this.pushSnapshot();
  }

  /** 关闭收纳盒查看浮层 */
  closeBox(): void {
    this.boxOpen = false;
    this.pushSnapshot();
  }

  /** 盒内手链清单（查看浮层用；key 仅作 React key） */
  boxedList(): { key: string; word: string; lv: number }[] {
    return this.boxed.map((e, i) => ({ key: String(i), word: e.word, lv: e.lv }));
  }

  /** 确认收纳：选中的展示链飞进收纳盒（盒内不渲染、不参与合成——无法升级），
   *  腾出的位交给重入的 hangShowcase 给新链用 */
  confirmBoxing(keys: string[]): void {
    if (!this.awaitBoxing || keys.length === 0) return;
    const shelfIdx = keys
      .filter((k) => k.startsWith('shelf:'))
      .map((k) => Number(k.slice(6)))
      .sort((a, b) => b - a); // 倒序 splice 防索引位移
    const hookIdx = keys
      .filter((k) => k.startsWith('hook:'))
      .map((k) => Number(k.slice(5)))
      .sort((a, b) => b - a);
    for (const i of shelfIdx) {
      const g = this.shelfMeshes[i];
      if (!g) continue;
      this.collectToBox(g);
      this.shelfMeshes.splice(i, 1);
      this.shelfCount--;
    }
    if (shelfIdx.length > 0) this.world.setSecondShelfBar(this.shelfCount >= 6);
    for (const i of hookIdx) {
      const g = this.basketMeshes[i];
      if (!g) continue;
      this.collectToBox(g);
      this.basketMeshes.splice(i, 1);
    }
    this.callbacks.onMessage(t(this.lang, 'msgBoxed'));
    this.saveNow();
    this.awaitBoxing = false;
    this.pushSnapshot();
    this.hangShowcase(); // 重入：腾出的位给新链（柜空档或空钩）
  }

  /** 展示链收进盒（数据入列 + 飞入动画 + 清理）；盒内不渲染、不参与合成 */
  private collectToBox(g: THREE.Group): void {
    const word = g.userData.word as string;
    this.boxed.push({
      word,
      lv: this.shelfRarity.get(word) ?? 0,
      specs: g.children.filter((c) => c.userData.spec).map((c) => c.userData.spec as BeadSpec),
    });
    // 链飞进盒口、缩没（盒内不渲染）；独立定时器与挂柜流程解耦
    this.fly(g, BOX_POS.clone().add(new THREE.Vector3(0, 0.25, 0)), 0.4, undefined, 0.7);
    window.setTimeout(() => {
      this.scene.remove(g);
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
    }, 800);
  }

  /** 盒内第 i 条与展示链对调：盒内链回展位（重新参与合成=可再升级），展示链进盒。
   *  原位替换数组槽位——数组序与 slot 序的一致性不破，腾位/计数都不动。
   *  动画对称：对侧链飞进盒的同时，出盒链从盒口飞到自己的展位 */
  swapBoxed(boxIndex: number, targetKey: string): void {
    const entry = this.boxed[boxIndex];
    if (!entry) return;
    const flyFromBox = (g: THREE.Group) => {
      this.scene.add(g);
      // children 布的是世界坐标（组位于原点）：先整体平移到盒口，再飞回零位落座
      const center = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
      g.position.copy(BOX_POS).sub(center);
      this.fly(g, new THREE.Vector3(0, 0, 0), 0.5, undefined, 0.7, 0.15);
    };
    if (targetKey.startsWith('shelf:')) {
      const j = Number(targetKey.slice(6));
      const old = this.shelfMeshes[j];
      if (!old) return;
      this.collectToBox(old);
      const g = this.buildShelfGroup(entry, old.userData.slot as number);
      flyFromBox(g);
      this.shelfMeshes[j] = g;
    } else if (targetKey.startsWith('hook:')) {
      const k = Number(targetKey.slice(5));
      const old = this.basketMeshes[k];
      if (!old) return;
      this.collectToBox(old);
      const g = this.buildBasketGroup(entry, old.userData.hook as number);
      flyFromBox(g);
      this.basketMeshes[k] = g;
    } else return;
    this.boxed.splice(boxIndex, 1);
    this.callbacks.onMessage(t(this.lang, 'msgSwapped'));
    this.saveNow();
    this.pushSnapshot();
  }

  /** 供浏览器验证脚本使用的调试句柄 */
  debugState(): {
    strung: number;
    needle: number;
    status: RoundStatus;
    shelf: number;
    basket: number;
    boxed: number;
    awaitBoxing: boolean;
    boxOpen: boolean;
    labels: number;
    word: string;
    rarities: Record<string, number>;
  } {
    return {
      strung: this.round.strung.length,
      needle: this.round.needle.length,
      word: this.round.word,
      rarities: Object.fromEntries(this.shelfRarity),
      status: this.round.status,
      shelf: this.shelfMeshes.length,
      basket: this.basketMeshes.length,
      boxed: this.boxed.length,
      awaitBoxing: this.awaitBoxing,
      boxOpen: this.boxOpen,
      labels: this.shelfMeshes.filter((g) => g.children.some((c) => c instanceof THREE.Sprite)).length,
    };
  }

  /** 收纳盒盒口的屏幕投影（浏览器验证脚本用：真实鼠标点击坐标；视口外/背后为 null） */
  debugBoxScreen(): { x: number; y: number } | null {
    const v = BOX_POS.clone().add(new THREE.Vector3(0, 0.28, 0)).project(this.camera);
    if (v.z > 1) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { x: ((v.x + 1) / 2) * rect.width, y: ((1 - v.y) / 2) * rect.height };
  }

  /** 当前语言（UI 层构造后 setLang 同步；toast/消息/展签全部跟随） */
  private lang: Lang = 'en';

  /** 切语言：消息与 toast 即时生效，已生成的展签贴图全部重建 */
  setLang(lang: Lang): void {
    if (lang === this.lang) return;
    this.lang = lang;
    this.refreshLabels();
  }

  /** 展签文本：词义按当前语言（en=简短英文释义 / zh=中文），未知词回退词本身 */
  private labelTextFor(word: string): string {
    return WORD_MEANINGS[word]?.[this.lang] ?? word;
  }

  /** 切语言后重建全部展签贴图（柜上 + 特写）：canvas 重画、旧贴图释放（userData.word 是重建依据） */
  private refreshLabels(): void {
    const swap = (sprite: THREE.Sprite) => {
      const word = sprite.userData.word as string | undefined;
      if (!word) return;
      const mat = sprite.material as THREE.SpriteMaterial;
      mat.map?.dispose();
      mat.map = labelTexture(this.labelTextFor(word));
      mat.needsUpdate = true;
    };
    for (const g of [...this.shelfMeshes, ...this.basketMeshes]) {
      for (const c of g.children) {
        if (c instanceof THREE.Sprite) swap(c);
      }
    }
    if (this.plateLabel) swap(this.plateLabel);
  }

  /** 单词表（设置面板）：词 + 当前语言释义 + 柜上珍稀度（null = 尚未拼出过） */
  getWordbook(): { word: string; meaning: string; lv: number | null }[] {
    return WORD_LIST.map((w) => ({
      word: w,
      meaning: WORD_MEANINGS[w]?.[this.lang] ?? '',
      lv: this.shelfRarity.get(w) ?? null,
    }));
  }

  /** BGM 控制（UI 转发；音频纪律：播放统一走 SfxPlayer） */
  startBgm(): void {
    this.sfx.startBgm();
  }

  toggleBgm(): boolean {
    return this.sfx.toggleBgm();
  }

  // ---------- 完成仪式：圆盘特写（等玩家确认）→ 挂上展示柜 → 镜头拉远 → 新单 ----------

  /** 特写避让组透明化准备：绳环是独立材质实例，只开 transparent 开关
   *  （ghost 珠的 transparent 与还原基准在 assets 创建处已就位） */
  private initLoopFade(): void {
    const loopMesh = this.scene.children.find((o) => o.userData.isStringLoop) as THREE.Mesh | undefined;
    if (loopMesh) {
      (loopMesh.material as THREE.MeshStandardMaterial).transparent = true;
    }
  }

  /** 特写避让组统一淡出/淡入（绳环 + ghost 订单珠——玩法区预览不该在特写里抢镜；
   *  珠盘保留：装散珠的大圆盘是房间的一部分，特写里不该凭空消失（用户明确）。
   *  淡出时同时收掉投影，影子不会悬空穿帮 */
  private applyLoopFade(v: number): void {
    // 绳环 + ghost 订单珠按透明度隐去（独立材质；ghost 回落各自的基准半透明）
    const loopMesh = this.scene.children.find((o) => o.userData.isStringLoop) as THREE.Mesh | undefined;
    if (loopMesh) {
      (loopMesh.material as THREE.MeshStandardMaterial).opacity = v;
      loopMesh.castShadow = v > 0.5;
    }
    for (const g of this.ghostMeshes) {
      (g.material as THREE.MeshStandardMaterial).opacity = (g.userData.baseOpacity as number) * v;
    }
  }

  /** 扫光克隆材质还原（扫光自然结束或特写被提前打断时调用；共享缓存材质绝不 dispose） */
  private restoreSweepClones(): void {
    for (const { mesh, orig } of this.sweepClones) {
      const clones = mesh.material as THREE.Material | THREE.Material[];
      mesh.material = orig;
      if (Array.isArray(clones)) clones.forEach((m) => m.dispose());
      else clones.dispose();
    }
    this.sweepClones = [];
  }

  /** 特写珠盘淡出推进（0.4s，双向复用） */
  private updateLoopFade(dt: number): void {
    if (!this.loopFade) return;
    const f = this.loopFade;
    f.t = Math.min(f.t + dt / 0.4, 1);
    const e = f.t * f.t * (3 - 2 * f.t); // smoothstep
    const v = f.dir === 1 ? 1 - e : e;
    this.applyLoopFade(v);
    if (f.t >= 1) this.loopFade = null;
  }

  /**
   * done 后自动播放的第一幕：链逐珠飞上展示圆盘，摊开成平铺环悬浮旋转，
   * 链绳（tube）随后显现，镜头推近长驻特写——玩家看够了点「挂上展示柜」再继续。
   */
  private beginFinale(): void {
    if (this.finale !== 'idle' || this.strungMeshes.length === 0) return;
    // 飞行中的上绳珠强制落位（编入仪式必须捕获最终位置，不能是半空中间态）
    for (const f of this.flights) {
      if (this.strungMeshes.includes(f.mesh as THREE.Mesh)) {
        f.mesh.position.copy(f.to);
        f.mesh.rotation.x = f.rotToX;
        f.t = 1;
      }
    }
    this.flights = this.flights.filter((f) => f.t < 1);

    this.finaleBeads = this.strungMeshes.map((mesh, i) => {
      return { mesh, phase: (i / this.strungMeshes.length) * Math.PI * 2 };
    });
    this.strungMeshes = [];
    this.finale = 'plate';
    this.controls.enabled = false;
    // 特写镜头里玩法区绳环+ghost 会入镜抢焦点：淡出避让（珠盘保留不淡出；新单 reset 时淡入恢复）
    this.loopFade = { t: 0, dir: 1 };
    // 新一单特写：自转相位与扫光状态归零（上一单已停在 PLATE_SPIN_END）
    this.plateSpin = 0;
    this.plateSweep = null;
    this.plateSweepDone = false;
    if (this.sweepLight) {
      this.scene.remove(this.sweepLight);
      this.sweepLight.dispose();
      this.sweepLight = null;
    }
    this.disposeHalo(); // 上一单光晕若因中途换词残留，幂等清掉
    this.restoreSweepClones(); // 上一单扫光若被打断，珠材质还原（幂等）

    // 逐珠错峰飞到圆盘上方的平铺环位（正圆摊开）；字母珠放倒字面朝上，特写俯视可读
    const n = this.finaleBeads.length;
    this.finaleBeads.forEach(({ mesh }, i) => {
      const target = this.plateRingPos(i, n, 0);
      mesh.scale.setScalar(0.45);
      const isLetter = (mesh.userData.spec as BeadSpec | undefined)?.kind === 'letter';
      this.fly(mesh, target, 0.55, isLetter ? 0 : undefined, 0.75, i * 0.05);
    });
    // 链绳：珠子落位后显现（穿过整串的 tube）
    this.finaleTimers.push(
      window.setTimeout(() => {
        if (this.finale !== 'plate') return;
        this.plateTube = this.makeLoopTube(PLATE_LOOP_A, PLATE_LOOP_B, this.currentLevel(this.round.word));
        this.plateTube.position.copy(this.plateCenter());
        this.scene.add(this.plateTube);
      }, 750 + n * 50),
    );

    // 镜头长驻特写（hold 拉满，等玩家点「挂上展示柜」驱动下一幕）；近俯视对准圆盘，避开前景珠盘
    this.startCine([
      { pos: DISPLAY_PLATE_POS.clone().add(new THREE.Vector3(0, 3.0, 2.4)), tgt: DISPLAY_PLATE_POS.clone().add(new THREE.Vector3(0, 0.4, 0)), dur: 0.9, hold: 999 },
    ]);
    // 镜头定格后投影圆盘前缘，按钮贴到转盘旁（近手原则）；
    // 同一时刻中文展签 Q 弹浮现（拼完这个词的复盘时刻，词义配对在这看）
    this.finaleTimers.push(
      window.setTimeout(() => {
        if (this.finale !== 'plate') return;
        this.plateBtnPos = this.projectPlateEdge();
        this.plateLabel = makeLabelSprite(this.labelTextFor(this.round.word));
        this.plateLabel.userData.word = this.round.word; // 切语言时贴图重建的依据
        // 高挂链环上方：不与圆盘沿/珠子重叠（用户截图指出压环）
        this.plateLabel.position.set(DISPLAY_PLATE_POS.x, DISPLAY_PLATE_POS.y + 1.85, DISPLAY_PLATE_POS.z);
        this.scene.add(this.plateLabel);
        this.popIn(this.plateLabel);
        // 呼吸光晕与展签同刻出现（垫在卡片后，Z 略靠后让卡片压住光晕中心）
        this.plateHalo = makeLabelHalo();
        this.plateHalo.position.set(DISPLAY_PLATE_POS.x, DISPLAY_PLATE_POS.y + 1.85, DISPLAY_PLATE_POS.z - 0.05);
        this.scene.add(this.plateHalo);
        this.haloFadeT = -1;
        this.pushSnapshot();
      }, 950),
    );
  }

  /**
   * 第二幕（玩家点「挂上展示柜」触发）：珠子逐颗流向挂位，受重力排成水滴串
   * （顶部挂钩、底部圆润下垂），链绳重新显现穿过珠串，镜头跟到柜前看新链，
   * 再拉远看全展示柜，随后终幕归档开新单。
   */
  hangShowcase(): void {
    if (this.finale !== 'plate') return;
    // 同名合成先判定：就地占旧链档位，不需要新空位（也绕过下面的满柜拦截）
    this.mergePrev = this.shelfMeshes.find((m) => m.userData.word === this.round.word);
    // 柜与钩都满 → 暂缓挂柜，弹收纳盒浮层让玩家选链腾位（确认后重入本方法）
    if (!this.mergePrev && this.nextFreeSlot() >= SHELF_CAPACITY && this.basketMeshes.length >= BASKET_CAPACITY) {
      this.awaitBoxing = true;
      this.pushSnapshot();
      return;
    }
    this.clearFinaleTimers();
    this.finale = 'hanging';
    this.plateBtnPos = null;
    this.pushSnapshot(); // 通知 UI 淡出「挂上展示柜」按钮
    this.sfx.play('hang'); // 挂上木架的木质声

    // 圆盘摊开环的残绳清理。特写展签不在这里删——下方转化分支把它收编为
    // hangLabel 飞向柜上挂位（此前先删后建的旧实现让飞行分支永走 else，
    // 新签 popIn 秒现，用户看到的就是「直接在那边」）
    if (this.plateTube) {
      this.scene.remove(this.plateTube);
      this.plateTube = null;
    }
    if (this.sweepLight) {
      this.scene.remove(this.sweepLight);
      this.sweepLight.dispose();
      this.sweepLight = null;
      this.plateSweep = null;
    }
    this.restoreSweepClones(); // 扫光进行中直接挂柜：珠材质还原，别带 emissive 残留进挂柜镜头

    const n = this.finaleBeads.length;
    const slotNo = this.nextFreeSlot(); // 数量≠档位：收纳腾位后档位可能断档，取最小空档
    // 就地合成：新链落旧链档位（柜不空格）；旧链绳/展签先退场，避免与新链同位叠色闪面
    if (this.mergePrev) {
      const oldG = this.mergePrev;
      const oldTube = oldG.children.find((c) => !c.userData.spec && !(c instanceof THREE.Sprite));
      const oldLabel = oldG.children.find((c) => c instanceof THREE.Sprite);
      if (oldTube) oldG.remove(oldTube);
      if (oldLabel) oldG.remove(oldLabel);
    }
    this.hangSlotNo = this.mergePrev ? (this.mergePrev.userData.slot as number) : slotNo;
    const useBasket = !this.mergePrev && slotNo >= SHELF_CAPACITY;
    this.hangUseBasket = useBasket;
    this.hangHookNo = this.nextFreeHook();
    const slot = useBasket ? this.world.basketHookSlot(this.hangHookNo) : this.world.shelfSlot(this.hangSlotNo);
    const top = useBasket ? slot.clone() : this.shelfHangTop(slot); // 挂钩位链直接从钩环垂下
    if (useBasket) this.callbacks.onMessage(t(this.lang, 'msgBasket'));
    // 中文展签随珠飞向柜上展签位（特写态的「茶」移位过去，不瞬移不重挂）。
    // 展签是仪式收尾的最后一笔：珠串错峰先飞，展签随后高弧线飘上挂位、
    // 到位 pulse 一拍（挂稳的「叮」）——慢半拍的低存在感就是「直接在那边」的病根
    if (this.plateLabel) {
      const label = this.plateLabel;
      this.hangLabel = label;
      this.plateLabel = null;
      (label.material as THREE.SpriteMaterial).opacity = 1; // 特写呼吸停在这里，别把半透明带上柜
      (label.material as THREE.SpriteMaterial).color.setRGB(1, 1, 1); // 扫光中途挂柜：暖金残留一并还原
      if (this.plateHalo) this.haloFadeT = 0; // 光晕跟展签飞一段、途中熄灭（柜上是安静的白卡片）
      this.fly(label, this.labelAt(slot), 1.3, undefined, 0.85, 0.55);
      this.finaleTimers.push(
        window.setTimeout(() => {
          if (this.finale === 'hanging') this.pulse(label);
        }, 1450),
      );
    } else {
      this.hangLabel = this.addShelfLabel(slot, this.round.word, this.labelAt(slot));
      this.scene.add(this.hangLabel);
    }
    // 第一层挂满 → 第二根横木显形（自动加一层，最多 2 层）
    if (this.shelfCount === 5) {
      this.world.setSecondShelfBar(true);
      this.callbacks.onMessage(t(this.lang, 'msgShelfAdded'));
    }
    const dropPts = this.uArcPoints(n, top);
    // 柜上已有同名 → 这条链挂上去就是升级版，链绳直接用新等级的绳色
    const mergeLv = this.mergeTargetLevel(this.round.word);
    this.finaleBeads.forEach(({ mesh }, i) => {
      mesh.scale.setScalar(0.55);
      // 特写态字母珠是放倒的（俯视可读），挂柜飞行中转回立起（与存档恢复路径一致）
      const isLetter = (mesh.userData.spec as BeadSpec | undefined)?.kind === 'letter';
      this.fly(mesh, dropPts[i], 0.6, isLetter ? Math.PI / 2 : undefined, 0.8, i * 0.06);
    });
    // 链绳搭上横木穿过珠串（等珠子就位后显现）
    this.finaleTimers.push(
      window.setTimeout(() => {
        if (this.finale !== 'hanging') return;
        this.hangTube = this.makeDropTube(top, mergeLv);
        this.scene.add(this.hangTube);
      }, 800 + n * 60),
    );


    // 镜头：柜前看新链（定格久一点让人看够）→ 拉远回默认机位（与 home 同源，落位后 flyHome 幂等跳过）
    this.startCine([
      { pos: top.clone().add(new THREE.Vector3(0, 0.35, 2.5)), tgt: top.clone().add(new THREE.Vector3(0, -0.55, 0)), dur: 0.85, hold: 1.7 },
      { pos: HOME_POS.clone(), tgt: HOME_TGT.clone(), dur: 1.1, hold: 0.5 },
    ]);
    // 终幕：镜头回位后归档收藏、开新单（0.85+1.7+1.1+0.5 ≈ 4.15s 后）
    this.finaleTimers.push(window.setTimeout(() => this.finishFinale(), 4200));
  }

  /** 仪式终幕：链绳/珠子归档为展示柜收藏单元（永不清），同名手串就地合成升级（新链占旧档），否则开新单 */
  private finishFinale(): void {
    if (this.finale !== 'hanging') return;
    this.clearFinaleTimers();
    this.disposeHalo(); // 常态此时已退场完毕；防御性兜底
    const word = this.round.word;
    const prev = this.mergePrev; // hangShowcase 定的旧链；有它 = 本次是就地合成
    this.mergePrev = undefined;
    const g = new THREE.Group();
    for (const { mesh } of this.finaleBeads) g.attach(mesh);
    if (this.hangTube) g.add(this.hangTube);
    this.hangTube = null;
    if (this.hangLabel) g.attach(this.hangLabel); // 展签归档（attach 保世界坐标，永随收藏单元）
    this.hangLabel = null;
    this.finaleBeads = [];
    // 先判定等级再归档：合成时旧链还在册（newG 尚未入列），等级 = 旧 +1 才正确
    const lv = this.mergeTargetLevel(word);
    g.userData.word = word;
    g.userData.slot = this.hangSlotNo; // 档位占用记录：nextFreeSlot 按它找空档
    this.scene.add(g);
    if (this.hangUseBasket) {
      // 柜满寄存：不进柜、不占柜计数（合成链就地占旧档，不会落到这里）
      g.userData.basket = true;
      g.userData.hook = this.hangHookNo;
      this.basketMeshes.push(g);
    } else if (prev) {
      // 就地合成：不 push 不 ++，档位由 mergeInto 里 shelfMeshes[idx]=newG 原位换血
    } else {
      this.shelfMeshes.push(g);
      this.shelfCount++;
    }
    this.shelfRarity.set(word, lv);
    this.finale = 'idle';
    this.endCine();
    this.reset();
    // 合成动画必须在 reset 后编排：reset 会清空 flights 与仪式定时器，不能被它吞掉
    if (prev) this.mergeInto(prev, g, word, lv);
    this.saveNow(); // 归档/合成的终态已同步落定，一次落盘覆盖两种情况
  }

  // ---------- 同名合成升级 ----------

  /** 词在柜上的当前珍稀度等级（未入册 = 0 普通） */
  private currentLevel(word: string): number {
    return this.shelfRarity.get(word) ?? 0;
  }

  /** 该词挂柜后的珍稀度等级：柜上无同名 = 当前等级；有同名 = 旧等级 +1（满级封顶） */
  private mergeTargetLevel(word: string): number {
    return this.shelfMeshes.some((m) => m.userData.word === word)
      ? Math.min(this.currentLevel(word) + 1, MAX_RARITY)
      : 0;
  }

  /** 已合成升级过的词（等级 ≥1）——换词冷却清零，可立即再拼追下一级 */
  private upgradedWords(): string[] {
    return [...this.shelfRarity].filter(([, lv]) => lv >= 1).map(([w]) => w);
  }

  /**
   * 就地合成：新链已在旧链档位落位（珠心重合，旧珠垫在新珠底下）。
   * 数据层先同步换血——shelfMeshes 原位替换、计数与档位占用都不变（柜不空格）——
   * 再让旧珠错峰上浮退场，全部升离后闪光 + 升级琶音 + toast 收尾。
   */
  private mergeInto(oldG: THREE.Group, newG: THREE.Group, word: string, lv: number): void {
    const idx = this.shelfMeshes.indexOf(oldG);
    if (idx !== -1) this.shelfMeshes[idx] = newG; // 原位替换：旧档位直接继承给升级链
    newG.userData.slot = oldG.userData.slot as number;
    // 旧珠错峰上浮退场（新珠同位垫底，读作珠串「换新」一瞬）；旧绳/展签已在 hangShowcase 移除
    const oldBeads = oldG.children.filter((c) => c.userData.spec) as THREE.Mesh[];
    oldBeads.forEach((m, i) =>
      this.fly(m, m.position.clone().add(new THREE.Vector3(0, 1.5, 0)), 0.3, undefined, 0.55, i * 0.04),
    );
    // 注意：不能入 finaleTimers——finishFinale 末尾的 reset() 会清空它，把合成动画删掉；
    // 独立定时器与仪式状态机解耦，动画期间也不受新单开局影响
    const total = oldBeads.length * 0.04 + 0.55;
    window.setTimeout(() => {
      this.scene.remove(oldG);
      oldBeads.forEach((m) => m.removeFromParent());
      // 合并闪光在新链中心绽放
      const center = new THREE.Box3().setFromObject(newG).getCenter(new THREE.Vector3());
      this.spawnFlash(center, RARITIES[lv].ropeHex);
      this.sfx.playMerge();
      this.callbacks.onMessage(
        lv >= MAX_RARITY
          ? tf(t(this.lang, 'msgLegend'), { word })
          : tf(t(this.lang, 'msgMerged'), { word, rarity: RARITIES[lv].name[this.lang] }),
      );
      this.pushSnapshot();
    }, total * 1000);
  }

  /** 合并闪光：短暂放大的发光球，opacity 衰减后自动移除（updateFx 推进） */
  private spawnFlash(at: THREE.Vector3, color: string): void {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 24, 16),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }),
    );
    mesh.position.copy(at);
    this.scene.add(mesh);
    this.fxAnims.push({ mesh, t: 0, dur: 0.55, s0: 0.3, s1: 2.4 });
  }

  private updateFx(dt: number): void {
    for (let i = this.fxAnims.length - 1; i >= 0; i--) {
      const f = this.fxAnims[i];
      f.t = Math.min(f.t + dt / f.dur, 1);
      const e = f.t * f.t * (3 - 2 * f.t);
      f.mesh.scale.setScalar(f.s0 + (f.s1 - f.s0) * e);
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - e);
      if (f.t >= 1) {
        this.scene.remove(f.mesh);
        f.mesh.geometry.dispose();
        (f.mesh.material as THREE.Material).dispose();
        this.fxAnims.splice(i, 1);
      }
    }
  }

  /** 圆盘特写环位（i 号珠在旋转相位 spin 下的位置，贴盘面摊开）。
   *  π 基准相位：摊开时首字母珠就落在画面左侧（a=π → x 最小），词序沿上半环
   *  向右展开——自转一整圈回到这里停稳，从左到右正好读单词 */
  private plateRingPos(i: number, n: number, spin: number): THREE.Vector3 {
    const a = Math.PI + (i / n) * Math.PI * 2 + spin;
    const c = this.plateCenter();
    return new THREE.Vector3(
      c.x + Math.cos(a) * PLATE_LOOP_A,
      c.y,
      c.z + Math.sin(a) * PLATE_LOOP_B,
    );
  }

  /** 珠环中心高度：盘面（y≈0.22）+ 珠半径，链环贴着底座摊开 */
  private plateCenter(): THREE.Vector3 {
    return DISPLAY_PLATE_POS.clone().add(new THREE.Vector3(0, 0.42, 0));
  }

  /** 特写扫光推进：点光沿环从左缘掠到右缘（珠面高光随灯流动），灯附近的珠弹亮，扫完灯撤、珠归位 */
  private updatePlateSweep(dt: number): void {
    if (!this.plateSweep || !this.sweepLight) return;
    const s = this.plateSweep;
    s.t = Math.min(s.t + dt / PLATE_SWEEP_DUR, 1);
    const e = s.t * s.t * (3 - 2 * s.t); // smoothstep：起步加速收尾减速
    const c = this.plateCenter();
    this.sweepLight.position.set(c.x - 1.6 + e * 3.2, c.y + 0.25, c.z + 0.15);
    const n = this.finaleBeads.length;
    this.finaleBeads.forEach(({ mesh }, i) => {
      const base = this.plateRingPos(i, n, this.plateSpin);
      const bx = base.x;
      const d = Math.abs(bx - this.sweepLight!.position.x) / 0.9; // 灯照半径内的珠弹亮（宽波包：邻珠一起渐亮）
      const peak = Math.max(1 - d, 0);
      const wave = Math.sin(peak * Math.PI);
      mesh.scale.setScalar(0.45 * (1 + 0.15 * wave));
      // 「被拨动」的手感：光到之处珠子沿链切向被轻轻推一下再回弹（涟漪跟着灯走）
      const a = Math.PI + (i / n) * Math.PI * 2 + this.plateSpin;
      const tangent = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)); // 环切向（顺自转方向）
      mesh.position.copy(base).addScaledVector(tangent, 0.09 * wave);
      // 「被灯扫过」的点亮感：emissive 波包随灯到珠的距离起伏（克隆材质，互不波及）。
      // 装饰珠是单材质、字母珠是材质数组（side/top/side），统一适配；
      // 峰值亮度压低：保留珠本色的「透亮」，过强会白成一团
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        (m as THREE.MeshStandardMaterial).emissive.set('#fff3cf');
        (m as THREE.MeshStandardMaterial).emissiveIntensity = wave * 0.8;
      }
    });
    if (s.t >= 1) {
      this.finaleBeads.forEach(({ mesh }, i) => {
        mesh.scale.setScalar(0.45);
        mesh.position.copy(this.plateRingPos(i, this.finaleBeads.length, this.plateSpin)); // 拨动位移归零
      });
      this.restoreSweepClones();
      this.scene.remove(this.sweepLight);
      this.sweepLight.dispose();
      this.sweepLight = null;
      this.plateSweep = null;
      this.plateSweepDone = true;
    }
  }

  /**
   * 挂柜几何：链搭横木的 U 形（底部半圆 R + 两腿 leg），总弧长 = 珠数×珠距。
   * 长链先加深 leg，超出上限后加宽 R（柜位不越槽距）。
   */
  private uShape(n: number): { R: number; leg: number } {
    const L = n * U_PITCH;
    const R = Math.min(U_R_MAX, Math.max(U_R, (L - 2.4) / Math.PI));
    const leg = Math.max((L - Math.PI * R) / 2, 0.12);
    return { R, leg };
  }

  /** 珠串沿 U 形等弧长取点（s 从左腿顶出发：左腿 → 底弧 → 右腿） */
  private uArcPoints(n: number, top: THREE.Vector3): THREE.Vector3[] {
    const { R, leg } = this.uShape(n);
    const L = n * U_PITCH;
    const at = (s: number): THREE.Vector3 => {
      if (s < leg) return new THREE.Vector3(top.x - R, top.y - s, top.z);
      if (s < leg + Math.PI * R) {
        const t = (s - leg) / R;
        return new THREE.Vector3(top.x - Math.cos(t) * R, top.y - leg - Math.sin(t) * R, top.z);
      }
      const s2 = s - leg - Math.PI * R; // 右腿：从底弧末端（y = top.y − leg）向上回到横木下沿
      return new THREE.Vector3(top.x + R, top.y - leg + s2, top.z);
    };
    return Array.from({ length: n }, (_, i) => at(((i + 0.5) / n) * L));
  }

  /** 下一个未占用档位：同名合成会腾掉中间档（shelfCount 只是数量），按占用记录取最小空档；
   *  返回值 ≥ SHELF_CAPACITY 即柜满（调用方转柜边挂钩寄存） */
  private nextFreeSlot(): number {
    const used = new Set(this.shelfMeshes.map((m) => m.userData.slot as number));
    let n = 0;
    while (used.has(n) && n < SHELF_CAPACITY) n++;
    return n;
  }

  /** 下一个未占用钩位（同 nextFreeSlot 的占用集合思路——收链腾位后钩位也会断档） */
  private nextFreeHook(): number {
    const used = new Set(this.basketMeshes.map((m) => m.userData.hook as number));
    let n = 0;
    while (used.has(n) && n < BASKET_CAPACITY) n++;
    return n;
  }

  private shelfHangTop(slot: THREE.Vector3): THREE.Vector3 {
    return new THREE.Vector3(slot.x, slot.y + 0.69, slot.z); // 所在层横木下沿（层中心 +0.69）
  }

  /** 平铺环链绳：以原点为中心生成，mesh.position 决定圆心（旋转展示时只转 mesh） */
  private makeLoopTube(a: number, b: number, lv: number): THREE.Mesh {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k < 40; k++) {
      const t = (k / 40) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(t) * a, 0, Math.sin(t) * b));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    return new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 0.032, 8, true), ROPE_MATS[lv]);
  }

  /** U 形链绳：两腿 + 底弧 + 松弛跨过横木顶的搭杆段（世界坐标，挂在 group 里永存） */
  private makeDropTube(top: THREE.Vector3, lv: number): THREE.Mesh {
    const { R, leg } = this.uShape(this.finaleBeads.length);
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 8; k++) pts.push(new THREE.Vector3(R, -k * (leg / 8), 0)); // 右腿：顶→底
    for (let k = 1; k < 16; k++) {
      const t = (k / 16) * Math.PI;
      pts.push(new THREE.Vector3(-Math.cos(t) * R, -leg - Math.sin(t) * R, 0)); // 底弧：右→左
    }
    for (let k = 8; k >= 0; k--) pts.push(new THREE.Vector3(-R, -k * (leg / 8), 0)); // 左腿：底→顶
    for (let k = 1; k < 8; k++) {
      const t = (k / 8) * Math.PI;
      pts.push(new THREE.Vector3(-Math.cos(t) * R, Math.sin(t) * 0.16, 0)); // 搭杆跨段：松弛过杆顶
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 100, 0.03, 8, true), ROPE_MATS[lv]);
    mesh.position.copy(top);
    return mesh;
  }

  private clearFinaleTimers(): void {
    for (const t of this.finaleTimers) window.clearTimeout(t);
    this.finaleTimers = [];
  }

  /** 镜头编排：依次平滑过帧，期间禁手动视角 */
  private startCine(frames: CineFrame[]): void {
    this.cine = {
      frames,
      i: 0,
      t: 0,
      holdT: 0,
      fromPos: this.camera.position.clone(),
      fromTgt: this.controls.target.clone(),
    };
    this.controls.enabled = false;
  }

  private updateCine(dt: number): void {
    if (!this.cine) return;
    const c = this.cine;
    const f = c.frames[c.i];
    if (!f) {
      this.endCine();
      return;
    }
    // hold 段：到达后的定格停留
    if (c.holdT > 0) {
      c.holdT -= dt;
      return;
    }
    c.t += dt;
    const e0 = Math.min(c.t / f.dur, 1);
    const e = e0 * e0 * (3 - 2 * e0);
    this.camera.position.lerpVectors(c.fromPos, f.pos, e);
    this.controls.target.lerpVectors(c.fromTgt, f.tgt, e);
    // cine 关键帧（特写距离 <7、看柜方位出界）不落 controls 限制内，update() 的 clamp 会夹坏镜头——手动 lookAt
    this.camera.lookAt(this.controls.target);
    if (e0 >= 1) {
      c.i++;
      c.t = 0;
      c.holdT = f.hold;
      if (c.i >= c.frames.length) {
        this.endCine();
        return;
      }
      c.fromPos.copy(this.camera.position);
      c.fromTgt.copy(this.controls.target);
    }
  }

  private endCine(): void {
    this.cine = null;
    // 仪式未结束（特写等玩家确认）保持禁用；终幕 finishFinale 恢复
    if (this.finale === 'idle') this.controls.enabled = true;
  }

  /** 视角复位：新单开始时把玩家拖走的机位平滑飞回默认构图（cine 禁操作 ~1.1s）。
   *  已在 home 附近（<0.3）时跳过——挂柜回位镜头刚落好位，不再二次移动 */
  private flyHome(): void {
    if (this.camera.position.distanceTo(HOME_POS) < 0.3 && this.controls.target.distanceTo(HOME_TGT) < 0.3) return;
    this.startCine([{ pos: HOME_POS.clone(), tgt: HOME_TGT.clone(), dur: 1.1, hold: 0 }]);
  }

  // ---------- 结算（唯一入口，点击与 debugPick 共用） ----------

  private settle(mesh: THREE.Object3D): PickResult {
    // 道具点击先于珠结算路由（收纳盒：打开查看浮层）
    if (mesh.userData.prop === 'box') {
      this.openBox();
      return 'noop';
    }
    const spec = mesh.userData.spec as BeadSpec;
    const prevStrungLen = this.round.strung.length;
    const prevNeedle = [...this.round.needle];
    const result = pickBead(this.round, spec);
    if (result === 'noop' || result === 'empty') {
      const key = RESULT_KEY[result];
      if (key) this.callbacks.onMessage(t(this.lang, key));
      return result;
    }

    // 拿珠瞬间的反馈音（先于结算音，构成「拿起→落下」的声音层次）
    this.sfx.play('pick');

    // 被点珠立即退出可点击集合，防连点双结算
    this.interaction.pickables = this.interaction.pickables.filter((p) => p !== mesh);
    const bowlIdx = this.bowlMeshes.indexOf(mesh as THREE.Mesh);
    if (bowlIdx !== -1) this.bowlMeshes.splice(bowlIdx, 1);

    if (result === 'needled') {
      const slot = NEEDLE_SLOTS[this.round.needle.length - 1];
      this.fly(mesh, slot, 0.35);
      this.needleMeshes.push(mesh as THREE.Mesh);
    } else {
      // strung / done：被点珠上绳（字母珠飞行中立起），针槽中轮到的珠依次滑上
      this.hideGhost(prevStrungLen);
      const isLetter = spec.kind === 'letter';
      this.fly(mesh, this.strungTarget(prevStrungLen), 0.8, isLetter ? Math.PI / 2 : undefined);
      this.strungMeshes[prevStrungLen] = mesh as THREE.Mesh;
      this.sfx.playScaleStep(prevStrungLen); // 木琴上行：每一颗都是旋律的一步

      const removed = needleRemoved(prevNeedle, this.round.needle);
      removed.forEach((s, i) => {
        const mi = this.needleMeshes.findIndex((m) => sameSpec(m.userData.spec as BeadSpec, s));
        if (mi === -1) return;
        const m = this.needleMeshes[mi];
        this.needleMeshes.splice(mi, 1);
        const target = prevStrungLen + 1 + i;
        this.hideGhost(target);
        this.fly(m, this.strungTarget(target), 0.8, s.kind === 'letter' ? Math.PI / 2 : undefined);
        this.strungMeshes[target] = m;
        this.sfx.play('string'); // 槽珠滑上绳的摩擦声
      });
      this.restackNeedle();
    }

    const sfx = RESULT_SFX[result];
    if (sfx) this.sfx.play(sfx);
    if (result === 'done') this.beginFinale(); // 作品仪式：圆盘特写 → 挂柜 → 拉远
    const doneKey = RESULT_KEY[result];
    this.callbacks.onMessage(doneKey ? t(this.lang, doneKey) : '');
    this.refreshGhosts();
    this.pushSnapshot();
    return result;
  }

  // ---------- 视觉构建 ----------

  private buildRoundVisuals(): void {
    // 订单 ghost 珠：展示订单与进度（前瞻窗口外的信息隐藏，见 refreshGhosts）
    this.round.pattern.forEach((spec, i) => {
      const g =
        spec.kind === 'letter'
          ? createLetterBeadMesh(spec.char, { ghost: true })
          : createBeadMesh(spec.color, { ghost: true });
      g.position.copy(this.strungTarget(i));
      this.scene.add(g);
      this.ghostMeshes.push(g);
    });
    this.refreshGhosts();

    // 珠盘珠：字母珠与装饰珠全混排散布（含干扰），固定伪随机保证验证稳定。
    // 真实珠盘质感：珠子大体单层平铺（拒绝采样留缝），放不下的少数珠相切
    // 靠在第一层珠顶上（扒开上层找下层）；叠层珠不再作支撑——最多 2 层，不悬空叠塔。
    let seed = 42;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const mixed: BeadSpec[] = [...this.round.bowl];
    for (let i = mixed.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
    }
    const radiusOf = (spec: BeadSpec) => (spec.kind === 'letter' ? 0.36 : BEAD_RADIUS);
    const dist3 = (a: THREE.Vector3, b: THREE.Vector3) => a.distanceTo(b);
    const placed: { pos: THREE.Vector3; base: boolean; r: number }[] = [];
    for (const spec of mixed) {
      const isLetter = spec.kind === 'letter';
      const mesh = spec.kind === 'letter' ? createLetterBeadMesh(spec.char) : createBeadMesh(spec.color);
      const restY = isLetter ? LETTER_HEIGHT / 2 : BEAD_RADIUS;
      let pos: THREE.Vector3 | null = null;
      let gap = 0.02;
      // 平铺：拒绝采样；盘满时间隙打折挤一挤（散落感优先于严格留缝）
      for (let round = 0; round < 3 && !pos; round++, gap *= 0.55) {
        for (let attempt = 0; attempt < 60 && !pos; attempt++) {
          const a = rand() * Math.PI * 2;
          const r = Math.sqrt(rand()) * 1.9; // 均匀盘面分布
          const yJit = isLetter ? (rand() - 0.5) * 0.02 : (rand() - 0.5) * 0.06;
          const cand = new THREE.Vector3(
            TRAY_POS.x + Math.cos(a) * r,
            TRAY_TOP + restY + yJit,
            TRAY_POS.z + Math.sin(a) * r * 0.9,
          );
          const need = radiusOf(spec) * 2 + gap;
          if (placed.every((q) => dist3(cand, q.pos) >= need)) pos = cand;
        }
      }
      // 平铺不下 → 相切靠上第一层珠顶（按两珠实际半径算相切，不悬空）
      const bases = placed.filter((q) => q.base);
      for (let attempt = 0; attempt < 24 && !pos && bases.length > 0; attempt++) {
        const support = bases[Math.floor(rand() * bases.length)];
        const off = rand() * Math.PI * 2;
        const h = 0.16 + rand() * 0.14; // 水平偏移：像自然滚落靠在一起
        const touch = support.r + radiusOf(spec) - 0.01;
        const cand = new THREE.Vector3(
          support.pos.x + Math.cos(off) * h,
          support.pos.y + Math.sqrt(touch * touch - h * h),
          support.pos.z + Math.sin(off) * h,
        );
        if (placed.every((q) => dist3(cand, q.pos) >= support.r + radiusOf(spec) - 0.02)) pos = cand;
      }
      if (!pos) continue; // 理论兜底：极小概率撒不下则本帧少一颗
      mesh.position.copy(pos);
      placed.push({ pos, base: pos.y < TRAY_TOP + 0.5, r: radiusOf(spec) }); // 第二层不再当支撑
      this.scene.add(mesh);
      this.bowlMeshes.push(mesh);
      this.interaction.pickables.push(mesh);
    }
  }

  private strungTarget(index: number): THREE.Vector3 {
    return loopPointAt(this.world.loop, index, this.round.pattern.length);
  }

  private hideGhost(index: number): void {
    const ghost = this.ghostMeshes[index];
    if (ghost) ghost.visible = false;
  }

  /**
   * 前瞻窗口（LOOKAHEAD）：已穿位隐藏；接下来 N 位亮真色；更远的显示为未知灰珠。
   * 颜色信息只经此一处渲染（UI 订单条同规则），防玩家从 ghost 读到整条订单。
   */
  private refreshGhosts(): void {
    this.ghostMeshes.forEach((g, i) => {
      if (i < this.round.strung.length) {
        g.visible = false;
        return;
      }
      const spec = this.round.pattern[i];
      const inWindow = i < this.round.strung.length + LOOKAHEAD;
      const mat = g.material as THREE.MeshPhysicalMaterial & { userData: { map?: THREE.Texture | null } };
      if (spec.kind === 'letter') {
        // 字母珠 ghost：窗口内亮出字母；窗外隐藏字面（未知灰珠）
        if (inWindow) {
          if (!mat.map && mat.userData.map) mat.map = mat.userData.map;
        } else if (mat.map) {
          mat.userData.map = mat.map;
          mat.map = null;
        }
        mat.color.set(inWindow ? '#ffffff' : '#cfc8ba');
        mat.opacity = inWindow ? 0.5 : 0.25;
        mat.needsUpdate = true;
      } else {
        mat.color.set(inWindow ? colorHex(spec.color) : '#cfc8ba');
        mat.opacity = inWindow ? 0.3 : 0.25;
      }
      g.visible = true;
    });
  }

  /** 针上剩余挂珠重排到前段挂点（滑走后补位） */
  private restackNeedle(): void {
    this.needleMeshes.forEach((m, i) => {
      const target = NEEDLE_SLOTS[i];
      const flying = this.flights.some((f) => f.mesh === m);
      if (!flying && m.position.distanceToSquared(target) > 0.0001) {
        this.fly(m, target, 0.15, 0.3);
      }
    });
  }

  // ---------- 飞行动画 ----------

  private fly(mesh: THREE.Object3D, to: THREE.Vector3, arc: number, rotToX?: number, dur = FLY_DUR, delay = 0): void {
    this.flights.push({
      mesh,
      from: mesh.position.clone(),
      to: to.clone(),
      rotFromX: mesh.rotation.x,
      rotToX: rotToX ?? mesh.rotation.x,
      t: -delay / dur, // 负 t 为起飞等待期
      dur,
      arc,
      delay,
    });
  }

  private updateFlights(dt: number): void {
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i];
      if (f.t < 0) {
        // 延迟等待期：保持原地（圆盘悬浮微澜由展示态驱动，此处不动）
        f.t = Math.min(f.t + dt / f.dur, 1);
        if (f.t < 0) continue;
      }
      f.t = Math.min(f.t + dt / f.dur, 1);
      const e = f.t * f.t * (3 - 2 * f.t); // smoothstep
      f.mesh.position.lerpVectors(f.from, f.to, e);
      f.mesh.position.y += Math.sin(Math.PI * e) * f.arc;
      f.mesh.rotation.x = f.rotFromX + (f.rotToX - f.rotFromX) * e; // 字母珠上绳立起
      if (f.t >= 1) {
        f.mesh.position.copy(f.to);
        this.flights.splice(i, 1);
      }
    }
  }

  // ---------- 柜上展签（中文词义，顺便学英语） ----------

  /** 展签挂位：链挂点所在层横木的上沿偏前（Sprite 面向镜头，浮在链上方）。
   *  z 前移 0.6：与横木前表面（slot.z+0.25）拉开 0.35 余量——贴太近（0.1）时
   *  低角度仰视下 billboard 底部像素后倾，深度余量耗尽，横木会穿到卡片前面 */
  private labelPos(slot: THREE.Vector3): THREE.Vector3 {
    return new THREE.Vector3(slot.x, slot.y + 0.95, slot.z + 0.6);
  }

  /** 展签落点分发：柜挂位走横木上方，寄存挂钩位走钩侧（后位钩展签放链后，别飘进横木区） */
  private labelAt(slot: THREE.Vector3): THREE.Vector3 {
    return this.hangUseBasket ? this.basketLabelPos(slot) : this.labelPos(slot);
  }

  /** 寄存链展签位：前位钩放链前侧、后位钩放链后侧（绕开横木与邻链） */
  private basketLabelPos(slot: THREE.Vector3): THREE.Vector3 {
    const front = slot.z > -5.4;
    return new THREE.Vector3(slot.x, slot.y + 0.85, slot.z + (front ? 0.35 : -0.55));
  }

  /** 生成展签并播放 Q 弹出现动画（挂柜镜头定格新链时弹出 = 学习时刻）；
   *  word 显式传入：存档恢复时当前订单已是新词，不能读 this.round.word */
  private addShelfLabel(slot: THREE.Vector3, word: string, at?: THREE.Vector3): THREE.Sprite {
    const label = makeLabelSprite(this.labelTextFor(word));
    label.userData.word = word; // 切语言时贴图重建的依据
    label.position.copy(at ?? this.labelPos(slot));
    this.popIn(label);
    return label;
  }

  /** Q 弹出现：缩放 0 → 目标值，easeOutBack 过冲回弹 */
  private popIn(obj: THREE.Object3D): void {
    obj.scale.set(0.01, 0.01, 1);
    this.pops.push({ obj, t: 0 });
  }

  /** 到位强调：scale 沿正弦包络放大 18% 再回落（挂稳的「叮」，与 popIn 区分：物件全程可见） */
  private pulse(obj: THREE.Object3D): void {
    this.pulses.push({ obj, t: 0 });
  }

  /** 展签光晕幂等清理（重置/归档/退场共用：贴图与材质一起释放） */
  private disposeHalo(): void {
    if (!this.plateHalo) return;
    this.scene.remove(this.plateHalo);
    const hm = this.plateHalo.material as THREE.SpriteMaterial;
    hm.map?.dispose();
    hm.dispose();
    this.plateHalo = null;
    this.haloFadeT = -1;
  }

  private updatePulses(dt: number): void {
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.t = Math.min(p.t + dt / 0.4, 1);
      const tgt = p.obj.userData.targetScale as THREE.Vector3;
      const k = 1 + 0.18 * Math.sin(Math.PI * p.t);
      p.obj.scale.set(tgt.x * k, tgt.y * k, tgt.z);
      if (p.t >= 1) {
        p.obj.scale.copy(tgt);
        this.pulses.splice(i, 1);
      }
    }
  }

  private updatePops(dt: number): void {
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      p.t = Math.min(p.t + dt / 0.55, 1);
      // easeOutBack：先冲过头再回弹（Q 弹手感）
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const x = p.t - 1;
      const e = 1 + c3 * x * x * x + c1 * x * x;
      const tgt = p.obj.userData.targetScale as THREE.Vector3;
      p.obj.scale.set(tgt.x * e, tgt.y * e, tgt.z);
      if (p.t >= 1) {
        p.obj.scale.copy(tgt);
        this.pops.splice(i, 1);
      }
    }
  }

  // ---------- 主循环 ----------

  private animate = () => {
    this.frame = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.updateFlights(dt);
    this.updatePops(dt);
    this.updatePulses(dt);
    this.updateFx(dt);
    this.updateLoopFade(dt);
    this.updateCine(dt);
    // 圆盘展示阶段：珠串绕环自转一圈后停稳（停在适合从左到右读词的相位）→ 扫光一遍
    if (this.finale === 'plate' && this.finaleBeads.length > 0 && this.flights.length === 0) {
      this.floatT += dt;
      if (this.plateSpin < PLATE_SPIN_END) {
        this.plateSpin = Math.min(this.plateSpin + dt * PLATE_SPIN_SPEED, PLATE_SPIN_END);
        const n = this.finaleBeads.length;
        this.finaleBeads.forEach(({ mesh }, i) => {
          mesh.position.copy(this.plateRingPos(i, n, this.plateSpin));
          // 字母珠不再随机自转：字面朝向统一，停稳后从左到右可读单词
        });
        if (this.plateTube) this.plateTube.rotation.y = -this.plateSpin;
      } else if (!this.plateSweep && !this.plateSweepDone) {
        // 停稳：真实点光从环左缘开始扫（广告打光——光到之处珠子依次点亮）。
        // 灯几乎贴环平面：盘面法线朝上接不到漫反射，不会把盘照成白斑；
        // 珠面的「点亮」由克隆材质的 emissive 波包独立驱动（俯视相机也能看见）
        this.plateSweep = { t: 0 };
        this.sweepLight = new THREE.PointLight('#ffe2b0', 3.5, 3.2, 2);
        this.sweepLight.position.set(this.plateCenter().x - 1.6, this.plateCenter().y + 0.25, this.plateCenter().z + 0.15);
        this.scene.add(this.sweepLight);
        for (const { mesh } of this.finaleBeads) {
          const orig = mesh.material as THREE.Material | THREE.Material[];
          mesh.material = Array.isArray(orig) ? orig.map((m) => m.clone()) : orig.clone();
          this.sweepClones.push({ mesh, orig });
        }
      }
      this.updatePlateSweep(dt);
      // 中文展签呼吸光效（特写定格常驻）：opacity 缓缓起伏（卡片像在轻轻呼吸）；
      // 扫光进行中同步染上暖金——与珠子 emissive 波包同一节奏，扫光仪式成套。
      // SpriteMaterial 无 emissive，用 color 乘色 + additive 光晕双通道实现「发光感」
      if (this.plateLabel) {
        const mat = this.plateLabel.material as THREE.SpriteMaterial;
        this.labelBreathT += dt;
        const breath = Math.cos(this.labelBreathT * 2.2); // 从 1.0 起落，不与 popIn 出现瞬间脱节
        mat.opacity = 0.91 + 0.09 * breath;
        const gold = this.plateSweep ? Math.sin(Math.min(this.plateSweep.t, 1) * Math.PI) : 0; // 扫光中段最暖
        mat.color.setRGB(1, 1 - 0.13 * gold, 1 - 0.3 * gold); // 白 → 暖金方向
        if (this.plateHalo) {
          const hm = this.plateHalo.material as THREE.SpriteMaterial;
          this.plateHalo.position.x = this.plateLabel.position.x; // 光晕贴卡片（特写展签不动，主要为扫光染金同步）
          hm.opacity = 0.16 + 0.1 * breath + gold * 0.5; // 常态微光呼吸，扫光时向暖金泛光冲一记
          const hs = 1 + 0.06 * breath + gold * 0.12;
          this.plateHalo.scale.set(2.3 * hs, 1.3 * hs, 1);
        }
      }
    }
    // 光晕退场：挂柜后跟展签飞一小段、0.9s 内熄灭移除（柜上安静）
    if (this.plateHalo && this.haloFadeT >= 0) {
      this.haloFadeT += dt;
      const k = 1 - Math.min(this.haloFadeT / 0.9, 1);
      if (k <= 0 || !this.hangLabel) {
        this.disposeHalo();
      } else {
        this.plateHalo.position.lerp(this.hangLabel.position, Math.min(dt * 6, 1));
        (this.plateHalo.material as THREE.SpriteMaterial).opacity = 0.26 * k;
      }
    }
    this.lighting.update(dt);
    // 俯视上限随距离联动：近距离（看桌面）允许近乎正俯视，远距离封在墙顶之下——
    // 相机高度 ≤ 9.7（墙顶 10.05）时画面全被房间内部填满，视线永远出不了房间。
    // 纯 minPolarAngle 定值会两头堵死：拉远了能翻出墙顶，放开了近距离俯不了桌面
    const cosMax = Math.min(1, (9.7 - this.controls.target.y) / this.camera.position.distanceTo(this.controls.target));
    this.controls.minPolarAngle = Math.max(0.15, Math.acos(cosMax));
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private onResize = () => {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w === 0 || h === 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.applyAspectFit();
  };

  /** 竖屏视野窄：按宽高比拉远相机，保证绳环与针都入画；
   *  拉远后超出横屏 maxDistance，需同步放宽，否则主循环一旦 update() 会被 clamp 回来破坏构图 */
  private applyAspectFit(): void {
    if (this.camera.aspect >= 1) {
      this.controls.maxDistance = 17; // 拉远上限≈概览机位 dist 15.8（与构造同一上限，改值两处同步）
      return;
    }
    const factor = 1 + (1 - this.camera.aspect) * 1.1;
    this.camera.position.copy(this.camBase).multiplyScalar(factor);
    this.controls.maxDistance = this.camera.position.distanceTo(this.controls.target) + 1.5;
  }

  private pushSnapshot(): void {
    this.callbacks.onSnapshot({
      word: this.round.word,
      pattern: [...this.round.pattern],
      strungCount: this.round.strung.length,
      patternLength: this.round.pattern.length,
      needle: [...this.round.needle],
      status: this.round.status,
      shelfCount: this.shelfCount,
      finale: this.finale,
      shelfWords: [...this.shelfRarity.keys()],
      awaitBoxing: this.awaitBoxing,
      boxed: this.boxed.length,
      boxOpen: this.boxOpen,
      hangBtnPos: this.finale === 'plate' ? this.plateBtnPos : null,
      audio: { bgm: !this.sfx.bgmMuted, sfx: !this.sfx.sfxMuted },
    });
  }

  /** 圆盘前下缘的屏幕投影（「挂上展示柜」按钮就近锚点，近手原则贴着转盘） */
  private projectPlateEdge(): { x: number; y: number } | null {
    const v = DISPLAY_PLATE_POS.clone().add(new THREE.Vector3(0, 0.02, 1.35)).project(this.camera);
    if (v.z > 1) return null;
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    };
  }
}
