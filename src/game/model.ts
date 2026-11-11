/**
 * 规则层：全部纯函数，禁止 import three / react。
 * v0.5 字母珠玩法：订单 = 拼词（字母珠）+ 间隔装饰珠（M·红·O·黄·M）。
 * 珠盘混着干扰字母（词外随机）与近色干扰装饰珠——认字母 + 认底色双重搜索。
 * 穿得上挂不上、槽满失败、完成判定——都在这里判定并可单元测试。
 * 引擎（engine/）只负责把这里确定的状态画出来，并把 PickResult 映射成文案与音效。
 */

/**
 * 装饰珠色系：4 色相（珊瑚红/湖蓝/草绿/鹅黄）× 3 档深浅 = 12 变体。
 * 无后缀键为中档经典治愈色；订单随机挑档，同色相其余档进珠盘当近色干扰——
 * 认色相之外还要分辨明度（浅珊瑚 vs 中珊瑚 vs 深珊瑚），认真看才不挂错。
 */
export type BeadColor =
  | 'coral' | 'lake' | 'grass' | 'amber'
  | 'coral_light' | 'coral_dark'
  | 'lake_light' | 'lake_dark'
  | 'grass_light' | 'grass_dark'
  | 'amber_light' | 'amber_dark';

export const MAIN_COLORS: { key: BeadColor; hex: string; name: string }[] = [
  { key: 'coral', hex: '#e8636f', name: 'coral' },
  { key: 'lake', hex: '#5aa7d6', name: 'lake blue' },
  { key: 'grass', hex: '#6dbf6d', name: 'grass green' },
  { key: 'amber', hex: '#e8b34b', name: 'amber' },
];

export const SHADE_COLORS: { key: BeadColor; hex: string; name: string }[] = [
  { key: 'coral_light', hex: '#f2949b', name: 'light coral' },
  { key: 'coral_dark', hex: '#b04350', name: 'dark coral' },
  { key: 'lake_light', hex: '#8cc4e8', name: 'light lake blue' },
  { key: 'lake_dark', hex: '#2e6ea0', name: 'dark lake blue' },
  { key: 'grass_light', hex: '#9dd49d', name: 'light grass green' },
  { key: 'grass_dark', hex: '#3f8a4b', name: 'dark grass green' },
  { key: 'amber_light', hex: '#f2cf7d', name: 'light amber' },
  { key: 'amber_dark', hex: '#b58520', name: 'dark amber' },
];

export const BEAD_COLORS = [...MAIN_COLORS, ...SHADE_COLORS];

/** 订单装饰珠随机挑一档：12 变体均匀分布（同色相 3 档都可能被点到） */
export function pickDecoColor(): BeadColor {
  return BEAD_COLORS[Math.floor(Math.random() * BEAD_COLORS.length)].key;
}

export function colorHex(color: BeadColor): string {
  return BEAD_COLORS.find((b) => b.key === color)?.hex ?? '#cccccc';
}

/** 订单词库：3-5 字母常见词（穿出的是「能送人的词」），30 词降低短期重复感 */
export const WORD_LIST = [
  'MOM', 'JOY', 'CAT', 'SUN', 'DOG', 'BEE', 'SKY', 'SEA', 'HUG', 'TEA',
  'LOVE', 'WISH', 'KIND', 'COZY', 'WARM', 'GLOW', 'MOON', 'HOPE', 'CALM', 'DEAR',
  'STAR', 'LUCKY', 'DREAM', 'HONEY', 'SMILE', 'SHINE', 'MAGIC', 'ANGEL', 'HAPPY', 'SWEET',
] as const;

/** 词义映射（柜上展签 + 设置面板单词表）：拼完一条链顺带记住词义；en/zh 双语（展签跟随当前语言） */
export const WORD_MEANINGS: Record<string, { en: string; zh: string }> = {
  MOM: { en: 'your mother', zh: '妈妈' }, JOY: { en: 'feeling great', zh: '欢乐' },
  CAT: { en: 'a meowing pet', zh: '小猫' }, SUN: { en: 'daytime star', zh: '太阳' },
  DOG: { en: 'a loyal pet', zh: '小狗' }, BEE: { en: 'honey maker', zh: '蜜蜂' },
  SKY: { en: 'up above', zh: '天空' }, SEA: { en: 'big water', zh: '大海' },
  HUG: { en: 'arms around', zh: '拥抱' }, TEA: { en: 'warm drink', zh: '茶' },
  LOVE: { en: 'strong affection', zh: '爱' }, WISH: { en: 'hope for', zh: '心愿' },
  KIND: { en: 'nice to others', zh: '善良' }, COZY: { en: 'warm & snug', zh: '舒适' },
  WARM: { en: 'not cold', zh: '温暖' }, GLOW: { en: 'soft light', zh: '发光' },
  MOON: { en: 'night light', zh: '月亮' }, HOPE: { en: 'looking forward', zh: '希望' },
  CALM: { en: 'peaceful', zh: '平静' }, DEAR: { en: 'beloved', zh: '亲爱的' },
  STAR: { en: 'twinkling light', zh: '星星' }, LUCKY: { en: 'having luck', zh: '幸运' },
  DREAM: { en: 'while you sleep', zh: '梦想' }, HONEY: { en: 'sweet syrup', zh: '甜心' },
  SMILE: { en: 'happy face', zh: '微笑' }, SHINE: { en: 'give off light', zh: '闪耀' },
  MAGIC: { en: 'wizardry', zh: '魔法' }, ANGEL: { en: 'wings & halo', zh: '天使' },
  HAPPY: { en: 'feeling good', zh: '快乐' }, SWEET: { en: 'sugary taste', zh: '甜蜜' },
};

/**
 * 手串珍稀度：同名手串 2 合 1 升一级，绳色代表级别。
 * 普通（米白，现状）→ 稀有（湖蓝）→ 史诗（绛紫）→ 传说（鎏金，满级）。
 */
export const RARITIES: { key: string; name: { en: string; zh: string }; ropeHex: string }[] = [
  { key: 'plain', name: { en: 'Plain', zh: '普通' }, ropeHex: '#f2ead8' },
  { key: 'rare', name: { en: 'Rare', zh: '稀有' }, ropeHex: '#5aa7d6' },
  { key: 'epic', name: { en: 'Epic', zh: '史诗' }, ropeHex: '#9b6bb3' },
  { key: 'legend', name: { en: 'Legendary', zh: '传说' }, ropeHex: '#d4a017' },
];
export const MAX_RARITY = RARITIES.length - 1;

/**
 * 换词排除名单：最近几单的词都排除；
 * 已合成升级过的词（等级 ≥ 1）冷却清零——想升下一级可以立刻追着再拼。
 */
export function nextExcludeWords(recentWords: string[], upgradedWords: string[]): string[] {
  return recentWords.filter((w) => !upgradedWords.includes(w));
}

/** 珠盘干扰字母数（词外随机，认字母搜索成本） */
export const DISTRACTOR_LETTERS = 8;
/** 干扰装饰珠数：从「订单没用到的色档」池里随机取（同色相 3 档齐现，认明度搜索成本） */
export const DISTRACTOR_DECOS = 8;
/** 针尾临时槽容量：挂满第 3 颗错珠才失败（色系 12 变体后误判率升高，放宽容错） */
export const NEEDLE_CAPACITY = 3;
/** 订单前瞻窗口：只亮出接下来 N 颗，更远的显示为未知灰珠（记忆/规划成本） */
export const LOOKAHEAD = 3;

/**
 * 珠的规格：字母珠（白底黑字扁珠）或装饰珠（彩色圆珠）。
 * 是「点击结算」的身份单位——raycast / debugPick 都以 spec 对上盘里的珠。
 */
export type BeadSpec =
  | { kind: 'letter'; char: string }
  | { kind: 'deco'; color: BeadColor };

export function sameSpec(a: BeadSpec, b: BeadSpec): boolean {
  if (a.kind === 'letter' && b.kind === 'letter') return a.char === b.char;
  if (a.kind === 'deco' && b.kind === 'deco') return a.color === b.color;
  return false;
}

export type RoundStatus = 'playing' | 'done' | 'failed';

export type Round = {
  /** 本单拼的词 */
  word: string;
  /** 完整订单序列：字母珠与装饰珠交替（L D L D … L） */
  pattern: BeadSpec[];
  /** 已穿上手链的前缀 */
  strung: BeadSpec[];
  /** 针尾临时槽（点错的珠挂在这里） */
  needle: BeadSpec[];
  /** 珠盘剩余珠（实例数组，点掉一颗移除一颗） */
  bowl: BeadSpec[];
  status: RoundStatus;
};

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** 换词排除窗口：最近 N 单的词都不再抽（词库 10 词，保证至少隔 2 单才可能重复） */
export const WORD_EXCLUDE_WINDOW = 3;

/** 指定词的订单模式（字母珠与装饰珠交替；makeOrder 与验证钩子共用） */
export function makeOrderOf(word: string): BeadSpec[] {
  const pattern: BeadSpec[] = [];
  for (let i = 0; i < word.length; i++) {
    pattern.push({ kind: 'letter', char: word[i] });
    // 每个字母后都有装饰珠（含末尾）——手链是环形佩戴物，首尾闭合处也要有间隔珠
    pattern.push({ kind: 'deco', color: pickDecoColor() });
  }
  return pattern;
}

/** 随机一单：随机选词（排除最近 N 单的词，避免短期内重复），装饰珠颜色随机主色 */
export function makeOrder(exclude: string[] = []): { word: string; pattern: BeadSpec[] } {
  const pool = WORD_LIST.filter((w) => !exclude.includes(w));
  // 防御：排除名单覆盖全词库时回退全词库（当前窗口 3 < 词库 30，不会触发）
  const word = pool[(Math.random() * pool.length) | 0] ?? WORD_LIST[(Math.random() * WORD_LIST.length) | 0];
  return { word, pattern: makeOrderOf(word) };
}

export function initialRound(exclude: string[] = [], forceWord?: string): Round {
  const { word, pattern } = forceWord ? { word: forceWord, pattern: makeOrderOf(forceWord) } : makeOrder(exclude);
  // 珠盘：词字母各 1 + 干扰字母（词外随机）；订单装饰珠零富余 + 近色干扰各 N
  const bowl: BeadSpec[] = [];
  for (const ch of word) bowl.push({ kind: 'letter', char: ch });
  let guard = 0;
  let added = 0;
  while (added < DISTRACTOR_LETTERS && guard < 200) {
    const ch = LETTERS[Math.floor(Math.random() * 26)];
    if (!word.includes(ch)) {
      bowl.push({ kind: 'letter', char: ch });
      added++;
    }
    guard++;
  }
  for (const item of pattern) {
    if (item.kind === 'deco') bowl.push({ kind: 'deco', color: item.color });
  }
  // 近色干扰：池 = 订单没用到的全部色档（同一色相的浅/中/深齐现，明度分辨成本）
  const usedDeco = new Set(
    pattern.flatMap((s) => (s.kind === 'deco' ? [s.color] : [])),
  );
  const decoPool = BEAD_COLORS.map((b) => b.key).filter((k) => !usedDeco.has(k));
  for (let i = decoPool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [decoPool[i], decoPool[j]] = [decoPool[j], decoPool[i]];
  }
  for (const color of decoPool.slice(0, DISTRACTOR_DECOS)) bowl.push({ kind: 'deco', color });
  return { word, pattern, strung: [], needle: [], bowl, status: 'playing' };
}

/** 当前需要穿的珠；done 后返回 undefined */
export function nextNeeded(round: Round): BeadSpec | undefined {
  return round.pattern[round.strung.length];
}

/** spec 是否满足当前订单位（字母比字母、装饰比颜色；干扰色永不匹配） */
export function matchesNeeded(spec: BeadSpec, needed: BeadSpec): boolean {
  if (spec.kind === 'letter' && needed.kind === 'letter') return spec.char === needed.char;
  if (spec.kind === 'deco' && needed.kind === 'deco') return spec.color === needed.color;
  return false;
}

export type PickResult =
  | 'strung' // 对上订单直接上绳
  | 'needled' // 错珠挂上针尾
  | 'done' // 最后一颗上绳，手链完成
  | 'failed' // 针尾挂满，本单失败
  | 'empty' // 盘中无此珠（防御分支）
  | 'noop'; // 本单已结束，点击无效

/**
 * 穿珠结算：点击珠盘选珠的唯一入口（鼠标、触屏、将来的自动化共用）。
 * mutate round，返回结果枚举供引擎映射文案与音效。
 */
export function pickBead(round: Round, spec: BeadSpec): PickResult {
  if (round.status !== 'playing') return 'noop';
  const idx = round.bowl.findIndex((b) => sameSpec(b, spec));
  if (idx === -1) return 'empty';
  round.bowl.splice(idx, 1);

  const needed = nextNeeded(round);
  if (needed && matchesNeeded(spec, needed)) {
    round.strung.push(spec);
    autoStringFromNeedle(round);
    if (round.strung.length >= round.pattern.length) {
      round.status = 'done';
      return 'done';
    }
    return 'strung';
  }

  round.needle.push(spec);
  if (round.needle.length >= NEEDLE_CAPACITY) {
    round.status = 'failed';
    return 'failed';
  }
  return 'needled';
}

/** 上绳后检查针槽：轮到色的珠依次自动滑上绳（可能连续多颗） */
function autoStringFromNeedle(round: Round): void {
  for (let guard = 0; guard < round.needle.length + 1; guard++) {
    const need = nextNeeded(round);
    if (!need) return;
    const idx = round.needle.findIndex((s) => matchesNeeded(s, need));
    if (idx === -1) return;
    const [s] = round.needle.splice(idx, 1);
    round.strung.push(s);
  }
}
