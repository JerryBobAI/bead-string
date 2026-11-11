/**
 * i18n：UI 文案双语表（en 默认 / zh），纯数据零依赖（规则层与 UI 层都可 import）。
 * 语言偏好单独存 localStorage（与游戏存档解耦，参照 prefs 分离模式）；
 * 默认语言按浏览器环境检测（CrazyGames 要求默认英语：非中文环境一律 en）。
 */

export type Lang = 'en' | 'zh';

export const LANG_KEY = 'bead-string-lang-v1';

/** 首次进入的默认语言：浏览器是中文环境用中文，否则英文（海外平台默认英语） */
export function defaultLang(): Lang {
  try {
    if (localStorage.getItem(LANG_KEY) === 'zh' || localStorage.getItem(LANG_KEY) === 'en') {
      return localStorage.getItem(LANG_KEY) as Lang;
    }
  } catch {
    // 隐私模式读不到就走环境检测
  }
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export function loadLangPref(): Lang {
  return defaultLang();
}

export function saveLangPref(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // 静默容错
  }
}

/** 占位符替换：'{word}' → vars.word（文案模板统一用大括号占位） */
export function tf(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}

/** UI 文案表：key 保持稳定，en 缺一不可（zh 可视需要增补，缺项回退 en） */
export const STRINGS = {
  en: {
    appTitle: '🧶 Word Bracelets',
    howToPlay: 'How to play',
    watchOut: 'Watch out',
    collectMerge: 'Collect & merge',
    helpHow:
      'Spell the word on the order: match letters <b>and</b> colors, tap beads and they fly onto the string; wrong beads hang on the needle and slide on when their turn comes. Only the <b>next 3 beads</b> are shown — remember the rest.',
    helpCare:
      'The needle holds <b>3</b> beads — full means the order fails. The tray mixes off-word letters and <b>same-hue shades</b>; a wrong tap wastes a needle slot.',
    helpMerge:
      'Finished bracelets hang in the cabinet, one after another. Spell a word that\'s already there to <b>merge and level it up</b> — the rope climbs from ivory to gold.',
    start: 'Start stringing',
    resume: 'Continue',
    dragHint: 'Drag to rotate · scroll / pinch to zoom',
    spellWord: 'Spell "{word}"',
    mergeAgain: '✦ Merge again',
    strungCount: 'Strung',
    cabinet: 'Cabinet',
    needleLabel: 'Needle',
    howToPlayTitle: 'How to play',
    settingsTitle: 'Settings',
    language: 'Language / 语言',
    bgm: 'Music',
    sfx: 'Sound',
    on: 'On',
    off: 'Off',
    wordList: 'Word list ({count})',
    wordListHint: 'Dot = rarity of collected · dim = not yet spelled',
    resetProgress: 'Reset progress (clears cabinet)',
    back: 'Back',
    needleFullTitle: '🪡 Needle full',
    needleFullBody: 'Too many wrong beads — this order is void. Steadier next time.',
    tryAgain: 'Try again',
    hangUp: 'Hang it up »',
    // 引擎消息（点珠反馈 / toast）
    msgStrung: 'Strung!',
    msgNeedled: 'Not that one — it goes on the needle',
    msgDone: 'Bracelet done!',
    msgFailed: 'Needle full — order failed',
    msgEmpty: "That bead isn't in the tray",
    msgNewOrder: 'New order started',
    msgShelfAdded: 'The cabinet got a new shelf!',
    msgBasket: 'Cabinet full — this one waits on the side hooks.',
    msgBoxed: 'Picked bracelets now rest in the box.',
    msgSwapped: 'Swapped with the shelf chain.',
    boxTitle: 'Storage box',
    boxPrompt: 'Cabinet and hooks are full — pick bracelet(s) to put away. Boxed ones can no longer level up.',
    boxWhereShelf: 'cabinet',
    boxWhereHook: 'hook',
    boxConfirm: 'Put away »',
    boxCancel: 'Not now',
    boxEmpty: 'The box is empty for now.',
    boxClose: 'Close',
    boxSwapHint: 'Pick a displayed bracelet to swap it with:',
    boxSwap: '⇄',
    msgLegend: '"{word}" is now Legendary!',
    msgMerged: '"{word}" merged → {rarity}!',
  },
  zh: {
    appTitle: '🧶 穿珠手链',
    howToPlay: '怎么玩',
    watchOut: '小心',
    collectMerge: '收藏与合成',
    helpHow:
      '按订单<b>拼一个词</b>：字母对字母、颜色对颜色，点珠盘直接飞上绳；错珠先挂右侧针上，轮到时自动滑上。订单只亮<b>接下来 3 颗</b>，更远的靠记。',
    helpCare:
      '针只能挂 <b>3</b> 颗，挂满即失败。盘里混着词外字母和<b>同色系深浅珠</b>，点错就是白占针位。',
    helpMerge:
      '穿好的手链挂进展示柜，越攒越多。柜上已有的词<b>再拼一次，两条合成一条升级</b>——绳色从米白一路升到鎏金。',
    start: '开始穿珠',
    resume: '继续穿珠',
    dragHint: '拖动旋转视角 · 滚轮 / 双指缩放',
    spellWord: '拼出「{word}」',
    mergeAgain: '✦ 再拼合成',
    strungCount: '已穿',
    cabinet: '展示架',
    needleLabel: '针上',
    howToPlayTitle: '玩法说明',
    settingsTitle: '设置',
    language: 'Language / 语言',
    bgm: '背景音乐',
    sfx: '音效',
    on: '开',
    off: '关',
    wordList: '单词表（{count} 个）',
    wordListHint: '色点 = 柜上收藏珍稀度；暗行 = 还没拼出过',
    resetProgress: '重置进度（清空展示柜）',
    back: '返回',
    needleFullTitle: '🪡 针上挂满了',
    needleFullBody: '错珠挂满了，这单作废。下一单稳一点。',
    tryAgain: '再试一次',
    hangUp: '挂上展示柜 »',
    msgStrung: '穿上了',
    msgNeedled: '不对，先挂在针上',
    msgDone: '手链穿好了！',
    msgFailed: '针上挂满了，本单失败',
    msgEmpty: '盘里没有这颗珠',
    msgNewOrder: '新的一单开始了',
    msgShelfAdded: '展示柜加了一层！',
    msgBasket: '柜子满了，这条先挂在柜边挂钩上。',
    msgBoxed: '选中的手链已收进收纳盒。',
    msgSwapped: '已与展示链对调。',
    boxTitle: '收纳盒',
    boxPrompt: '柜子和挂钩都满了，选几条收进盒子吧。放进盒子的手链不能再升级。',
    boxWhereShelf: '柜上',
    boxWhereHook: '挂钩',
    boxConfirm: '收进盒子 »',
    boxCancel: '先不收',
    boxEmpty: '盒子里还空着。',
    boxClose: '关闭',
    boxSwapHint: '选一条展示链换进盒子：',
    boxSwap: '⇄',
    msgLegend: '「{word}」已达传说级！',
    msgMerged: '「{word}」合成升级 → {rarity}！',
  },
} as const;

export type StringKey = keyof typeof STRINGS.en;

/** 取文案：zh 缺项回退 en */
export function t(lang: Lang, key: StringKey): string {
  return (STRINGS[lang] ?? STRINGS.en)[key] ?? STRINGS.en[key];
}
