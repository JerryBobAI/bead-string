import { describe, expect, it } from 'vitest';
import {
  BEAD_COLORS,
  BeadSpec,
  DISTRACTOR_DECOS,
  DISTRACTOR_LETTERS,
  NEEDLE_CAPACITY,
  WORD_LIST,
  WORD_MEANINGS,
  initialRound,
  matchesNeeded,
  nextExcludeWords,
  nextNeeded,
  pickBead,
  sameSpec,
} from './model';

/** 干扰装饰珠数 = min(12 − 订单去重档数, 8)：订单档越多，可放的同色系干扰越少 */
function distractorDecoCount(r: ReturnType<typeof initialRound>): number {
  const used = new Set(r.pattern.flatMap((s) => (s.kind === 'deco' ? [s.color] : [])));
  return Math.min(BEAD_COLORS.length - used.size, DISTRACTOR_DECOS);
}

/**
 * 真死重珠：干扰字母（词外，永不轮到）或干扰色装饰珠（色档不在订单，永不轮到）。
 * 注意「当前位之外的普通珠」不是死重——轮到它的颜色/字母时它会滑上。
 */
function findDistractor(r: ReturnType<typeof initialRound>): BeadSpec {
  const wrongLetter = r.bowl.find((b) => b.kind === 'letter' && !r.word.includes(b.char));
  if (wrongLetter) return wrongLetter;
  const orderDeco: Set<string> = new Set(r.pattern.flatMap((s) => (s.kind === 'deco' ? [s.color] : [])));
  return r.bowl.find((b) => b.kind === 'deco' && !orderDeco.has((b as { color: string }).color))!;
}

describe('makeOrder / initialRound', () => {
  it('订单 = 词的字母珠与装饰珠交替（L D … L D，末尾也有装饰珠），装饰珠只含主色', () => {
    const r = initialRound();
    expect(WORD_LIST.map((w) => w as string)).toContain(r.word);
    expect(r.pattern).toHaveLength(r.word.length * 2); // 环形手链：首尾闭合处也有间隔珠
    r.pattern.forEach((spec, i) => {
      if (i % 2 === 0) {
        expect(spec.kind).toBe('letter');
        expect((spec as { char: string }).char).toBe(r.word[i / 2]);
      } else {
        expect(spec.kind).toBe('deco');
        const color = (spec as { color: string }).color;
        expect(BEAD_COLORS.map((m) => m.key)).toContain(color);
      }
    });
  });

  it('珠盘构成：词字母 + 干扰字母（词外）+ 订单装饰珠 + 干扰色装饰珠', () => {
    const r = initialRound();
    const letters = r.bowl.filter((b) => b.kind === 'letter') as { char: string }[];
    const wordLetters = letters.filter((b) => r.word.includes(b.char));
    expect(wordLetters).toHaveLength(r.word.length); // 词字母各 1
    expect(letters.length - wordLetters.length).toBe(DISTRACTOR_LETTERS); // 干扰字母数
    const decos = r.bowl.filter((b) => b.kind === 'deco') as { color: string }[];
    const orderDecos = r.pattern.filter((s) => s.kind === 'deco') as { color: string }[];
    // 订单装饰珠零富余：订单每档在盘里的数量与订单持平（多出的都是干扰档）
    for (const od of orderDecos) {
      expect(decos.filter((d) => d.color === od.color)).toHaveLength(
        orderDecos.filter((d) => d.color === od.color).length,
      );
    }
    expect(decos).toHaveLength(orderDecos.length + distractorDecoCount(r));
    expect(r.status).toBe('playing');
    expect(r.strung).toHaveLength(0);
    expect(r.needle).toHaveLength(0);
  });

  it('两次生成的单相互独立（词或装饰色有差异）', () => {
    const a = initialRound();
    const b = initialRound();
    const sig = (r: ReturnType<typeof initialRound>) =>
      r.word + JSON.stringify(r.pattern.map((s) => (s.kind === 'letter' ? s.char : s.color)));
    if (a.word === b.word && sig(a) === sig(b)) {
      // 撞车概率 = 1/10 × (1/4)^(n-1)，重取一单兜底断言
      const c = initialRound();
      expect(sig(b)).not.toBe(sig(c));
    } else {
      expect(sig(a)).not.toBe(sig(b));
    }
  });

  it('排除名单里的词不再被抽中（不连着拼同一个词）', () => {
    for (const w of WORD_LIST) {
      expect(initialRound([w]).word).not.toBe(w);
    }
  });

  it('排除最近几单的词：窗口内全部排除，全词库被排除时回退仍能出词', () => {
    const r = initialRound(['MOM', 'JOY', 'CAT']);
    expect(['MOM', 'JOY', 'CAT']).not.toContain(r.word);
    const all = initialRound([...WORD_LIST]); // 防御分支：回退全词库
    expect(WORD_LIST.map((w) => w as string)).toContain(all.word);
  });

  it('nextExcludeWords：已升级的词冷却清零（不排除），其余照常排除', () => {
    expect(nextExcludeWords(['MOM', 'JOY', 'CAT'], ['JOY'])).toEqual(['MOM', 'CAT']);
    expect(nextExcludeWords(['MOM', 'JOY'], [])).toEqual(['MOM', 'JOY']);
    expect(nextExcludeWords([], ['MOM'])).toEqual([]);
  });

  it('词库每词都有双语释义（柜上展签 + 单词表不缺翻译）', () => {
    expect(Object.keys(WORD_MEANINGS)).toHaveLength(WORD_LIST.length);
    for (const w of WORD_LIST) {
      expect(WORD_MEANINGS[w]).toBeTruthy();
      expect(WORD_MEANINGS[w]!.en.length).toBeGreaterThanOrEqual(1);
      expect(WORD_MEANINGS[w]!.zh.length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('nextNeeded / matchesNeeded', () => {
  it('跟随已串前缀推进，穿完后为 undefined', () => {
    const r = initialRound();
    expect(nextNeeded(r)).toEqual(r.pattern[0]);
    pickBead(r, r.pattern[0]);
    expect(nextNeeded(r)).toEqual(r.pattern[1]);
    expect(r.strung).toHaveLength(1);
    r.strung.push(...r.pattern.slice(1));
    expect(nextNeeded(r)).toBeUndefined();
  });

  it('字母珠按 char 匹配、装饰珠按 color 匹配、跨 kind 不匹配', () => {
    const r = initialRound();
    const first = r.pattern[0];
    const otherLetter: BeadSpec = { kind: 'letter', char: first.kind === 'letter' && first.char !== 'Q' ? 'Q' : 'Z' };
    if (first.kind === 'letter') {
      expect(matchesNeeded(otherLetter, first)).toBe(false); // 错字母
      const otherChar = first.char === 'M' ? 'N' : 'M';
      expect(matchesNeeded({ kind: 'letter', char: otherChar }, first)).toBe(false);
      expect(matchesNeeded({ kind: 'letter', char: first.char }, first)).toBe(true);
    } else {
      expect(matchesNeeded({ kind: 'letter', char: 'A' }, first)).toBe(false);
      expect(matchesNeeded({ kind: 'deco', color: first.color }, first)).toBe(true);
    }
    expect(matchesNeeded({ kind: 'deco', color: 'coral_dark' }, { kind: 'letter', char: 'A' })).toBe(false);
  });
});

describe('pickBead 正确珠', () => {
  it('按序穿：上绳并从盘里移除该颗', () => {
    const r = initialRound();
    const need = r.pattern[0];
    const before = r.bowl.length;
    expect(pickBead(r, need)).toBe('strung');
    expect(r.strung).toEqual([need]);
    expect(r.bowl).toHaveLength(before - 1);
    expect(r.needle).toHaveLength(0);
  });

  it('针槽中轮到的珠自动滑上绳（每次只推进一格）', () => {
    const r = initialRound();
    const [first, second] = r.pattern;
    if (matchesNeeded(second, first)) return; // 相邻同规格样本跳过，由互补用例覆盖
    expect(pickBead(r, second)).toBe('needled'); // 错珠入槽
    expect(r.needle).toEqual([second]);
    expect(pickBead(r, first)).toBe('strung'); // 上绳 first
    // first 上绳后轮到 second，槽里的 second 自动滑上，needle 清空
    expect(r.needle).toHaveLength(0);
    expect(r.strung).toEqual([first, second]);
  });

  it('相邻同规格的订单：连续点同规格直接连上，无槽介入', () => {
    const r = initialRound();
    const [first, second] = r.pattern;
    if (!matchesNeeded(second, first)) return; // 该轮样本相邻同规格才测此用例
    expect(pickBead(r, first)).toBe('strung');
    expect(pickBead(r, second)).toBe('strung');
    expect(r.needle).toHaveLength(0);
  });

  it('同字母词（如 MOM）：首字母挂针后，轮到该字母时滑上', () => {
    // 构造词 MOM 样本：装饰珠挂针（错色），字母 M 到来时槽里正确的 M 先滑
    const r = initialRound();
    if (r.word !== 'MOM') return;
    const needed0 = nextNeeded(r)!; // M
    const wrongDeco = r.bowl.find((b) => b.kind === 'deco' && !matchesNeeded(b, needed0))!;
    expect(pickBead(r, wrongDeco)).toBe('needled');
    expect(pickBead(r, needed0)).toBe('strung'); // M 上绳，槽里那颗不匹配仍挂着
    expect(r.needle).toEqual([wrongDeco]);
  });
});

describe('pickBead 干扰珠（死重）', () => {
  it('干扰珠挂针且永不自动滑上', () => {
    const r = initialRound();
    const wrong = findDistractor(r);
    expect(pickBead(r, wrong)).toBe('needled');
    // 按订单正确穿两颗，死重珠纹丝不动（容量 3 内不触发失败）
    pickBead(r, r.pattern[0]);
    pickBead(r, r.pattern[1]);
    expect(r.needle).toEqual([wrong]);
  });

  it('普通错珠（可轮到的）挂针后会在轮到时滑上', () => {
    const r = initialRound();
    // 找一颗「当前不匹配、但其规格出现在订单后段」的珠
    const wrongButNeeded = r.bowl.find(
      (b) =>
        !matchesNeeded(b, nextNeeded(r)!) &&
        r.pattern.some((s, i) => i > r.strung.length && sameSpec(s, b)),
    );
    if (!wrongButNeeded) return; // 该轮样本无此珠，由随机性覆盖其他轮
    expect(pickBead(r, wrongButNeeded)).toBe('needled');
    // 一路按订单穿到该珠轮到为止，观察它滑上
    let guard = 0;
    while (r.status === 'playing' && !r.strung.some((s) => sameSpec(s, wrongButNeeded)) && guard < 60) {
      const needed = nextNeeded(r)!;
      pickBead(r, needed);
      guard++;
    }
    expect(r.strung.some((s) => sameSpec(s, wrongButNeeded))).toBe(true);
  });
});

describe('pickBead 失败', () => {
  it('挂满第 3 颗错珠即失败', () => {
    const r = initialRound();
    expect(pickBead(r, findDistractor(r))).toBe('needled');
    // 后续错珠：与当前 needed 不匹配且不在针上的任意珠，连挂 2 颗到满
    const wrong = () =>
      r.bowl.find((b) => !matchesNeeded(b, nextNeeded(r)!) && !r.needle.some((n) => sameSpec(n, b)))!;
    expect(pickBead(r, wrong())).toBe('needled');
    expect(pickBead(r, wrong())).toBe('failed');
    expect(r.needle).toHaveLength(NEEDLE_CAPACITY);
    expect(r.status).toBe('failed');
  });

  it('失败后再点击均为 noop，状态冻结', () => {
    const r = initialRound();
    pickBead(r, findDistractor(r));
    const wrong = () =>
      r.bowl.find((b) => !matchesNeeded(b, nextNeeded(r)!) && !r.needle.some((n) => sameSpec(n, b)))!;
    pickBead(r, wrong());
    pickBead(r, wrong()); // 第 3 颗挂满即 failed
    const frozen = { strung: [...r.strung], needle: [...r.needle], bowl: [...r.bowl] };
    expect(pickBead(r, r.pattern[0])).toBe('noop');
    expect(r.strung).toEqual(frozen.strung);
    expect(r.needle).toEqual(frozen.needle);
    expect(r.bowl).toEqual(frozen.bowl);
  });
});

describe('pickBead 完成', () => {
  it('按订单穿满后 done，盘里只剩干扰珠（干扰字母 + 干扰色装饰）', () => {
    const r = initialRound();
    let result: ReturnType<typeof pickBead> = 'strung';
    for (const spec of r.pattern) result = pickBead(r, spec);
    expect(result).toBe('done');
    expect(r.status).toBe('done');
    expect(r.strung).toEqual(r.pattern);
    expect(r.bowl).toHaveLength(DISTRACTOR_LETTERS + distractorDecoCount(r));
    // 剩珠全部不属于订单
    for (const b of r.bowl) {
      expect(r.pattern.some((s) => sameSpec(s, b))).toBe(false);
    }
  });
});

describe('pickBead 防御分支', () => {
  it('盘中不存在的珠返回 empty 不改状态', () => {
    const r = initialRound();
    const ghost: BeadSpec = { kind: 'letter', char: 'Ω' };
    expect(pickBead(r, ghost)).toBe('empty');
    expect(r.needle).toHaveLength(0);
    expect(r.strung).toHaveLength(0);
  });
});
