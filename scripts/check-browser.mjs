/**
 * 浏览器行为验证（第三/四层）：
 * - 画布非空（持续渲染，两帧像素差分）
 * - 真实点击珠盘 → 结算发生（指针路径通）
 * - debugPick 自动化路径：错珠挂针 / 针珠自动滑上 / 挂满失败 / 完成结算
 * - 结算浮层：失败与完成后出现，重开按钮恢复 playing
 * - UI 同步：顶部"Strung"计数与引擎状态一致
 * - 三尺寸布局：1440×960 / 390×844 / 360×740 无横向溢出，按钮在视口内
 * 运行前提：npm run build && npx playwright install chromium
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join } from 'node:path';

const DIST = new URL('../dist', import.meta.url).pathname;
const ARTIFACTS = new URL('../artifacts', import.meta.url).pathname;
mkdirSync(ARTIFACTS, { recursive: true });

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
};

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('请先运行 npm run build');
  process.exit(1);
}

const server = createServer((req, res) => {
  const path = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  try {
    const file = readFileSync(join(DIST, path));
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
    res.end(file);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((resolve) => server.listen(4173, resolve));

const results = { checks: [], errors: [] };
function check(name, ok, detail = '') {
  results.checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const SIZES = [
  [1440, 960],
  [390, 844],
  [360, 740],
];

const browser = await chromium.launch();
try {
  for (const [width, height] of SIZES) {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'en-US' });
    const page = await context.newPage();
    page.on('pageerror', (err) => results.errors.push(String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') results.errors.push(msg.text());
    });
    await page.goto('http://localhost:4173/');
    await page.waitForSelector('canvas', { timeout: 15000 });

    // 关闭帮助浮层（浮层不关会拦截画布点击）
    const helpBtn = page.getByRole('button', { name: 'Start stringing' });
    await helpBtn.click({ timeout: 5000 });
    await new Promise((r) => setTimeout(r, 400));

    const canvasInfo = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      return canvas ? { exists: true, w: canvas.clientWidth, h: canvas.clientHeight } : { exists: false };
    });
    check(
      `[${width}x${height}] 画布存在`,
      canvasInfo.exists && canvasInfo.w > 0 && canvasInfo.h > 0,
      JSON.stringify(canvasInfo),
    );

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    check(`[${width}x${height}] 无横向溢出`, !overflow);

    const buttonsInfo = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll('button')];
      const bad = buttons
        .map((b) => ({ text: b.textContent.trim().slice(0, 12), r: b.getBoundingClientRect() }))
        .filter(({ r }) => !(r.top >= 0 && r.left >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight + 1));
      return { ok: bad.length === 0, bad: bad.map(({ text, r }) => `${text}@${Math.round(r.bottom)}`) };
    });
    check(`[${width}x${height}] 按钮在视口内`, buttonsInfo.ok, buttonsInfo.bad.join(', '));

    // 桌面尺寸做行为验证
    if (width === 1440) {
      const canvasLoc = page.locator('canvas').first();
      const readStrung = () =>
        page.evaluate(() => window.__beadGame?.debugState() ?? null);
      const readStrungChip = () =>
        page.evaluate(() => {
          // 订单卡（左上角，含 Spell/拼出 文本）里的第一个 strong = 已穿计数 n/N
          const card = [...document.querySelectorAll('div')].find(
            (d) => /Spell|拼出/.test(d.textContent) && d.querySelector('strong'),
          );
          return Number(card?.querySelector('strong')?.textContent ?? -1);
        });

      // 真实点击珠盘区：指针路径结算（珠盘在画面下部，多试几个点）
      const canvas = await page.locator('canvas').first();
      const box = await canvas.boundingBox();
      const clickAt = async (px, py) => {
        await page.mouse.move(px, py);
        await new Promise((r) => setTimeout(r, 120));
        await page.mouse.down();
        await new Promise((r) => setTimeout(r, 60));
        await page.mouse.up();
        await new Promise((r) => setTimeout(r, 350));
      };
      const before = await readStrung();
      let clicked = false;
      // 珠盘屏幕位置随构图变，扫下半屏网格点直到命中任一珠子
      outer: for (const fy of [0.64, 0.7, 0.76, 0.82, 0.88]) {
        for (const fx of [0.5, 0.42, 0.58, 0.36, 0.64, 0.46, 0.54]) {
          await clickAt(box.x + box.width * fx, box.y + box.height * fy);
          const now = await readStrung();
          if (now.strung + now.needle > before.strung + before.needle) {
            clicked = true;
            break outer;
          }
        }
      }
      check('真实点击珠盘触发结算', clicked);

      // 画布持续渲染：结算触发飞行动画，动画进行中两帧像素差分非零
      // （穿珠场景静止时两帧相同是正常态；element screenshot 等待元素稳定会被
      // 持续重绘的 canvas 卡住，故用整页截图）
      await page.evaluate(() => window.__beadGame.debugPick(window.__beadGame.round.bowl[0]));
      await new Promise((r) => setTimeout(r, 120));
      const shot1 = await page.screenshot();
      await new Promise((r) => setTimeout(r, 150));
      const shot2 = await page.screenshot();
      check('画布持续渲染（飞行动画期间两帧差分非零）', !shot1.equals(shot2));
      await new Promise((r) => setTimeout(r, 400)); // 等动画落定

      // UI 同步：已穿 chip 与引擎状态一致
      await new Promise((r) => setTimeout(r, 400));
      const chipVal = await readStrungChip();
      const stateVal = (await readStrung()).strung;
      check('UI 已穿计数与引擎一致', chipVal === stateVal, `chip=${chipVal} state=${stateVal}`);

      // 错珠路径 + 失败浮层（先重开干净局；死重珠动态取——干扰字母/干扰色，订单永不含）
      await page.evaluate(() => window.__beadGame.reset());
      await new Promise((r) => setTimeout(r, 300));
      await page.evaluate(() => {
        const g = window.__beadGame;
        const distractor = () => {
          const r = g.round;
          return (
            r.bowl.find((b) => b.kind === 'letter' && !r.word.includes(b.char)) ||
            r.bowl.find((b) => b.kind === 'deco' && !['coral', 'lake', 'grass', 'amber'].includes(b.color)) ||
            // 兜底：任意与当前订单位不匹配的珠
            r.bowl.find((b) => {
              const need = r.pattern[r.strung.length];
              return !(b.kind === need.kind && (b.kind === 'letter' ? b.char === need.char : b.color === need.color));
            })
          );
        };
        g.debugPick(distractor());
        g.debugPick(distractor());
        g.debugPick(distractor());
      });
      await new Promise((r) => setTimeout(r, 300));
      const failedState = await readStrung();
      check('连挂 3 颗错珠（含干扰珠）即失败', failedState.status === 'failed' && failedState.needle === 3, JSON.stringify(failedState));
      const retryBtn = page.getByRole('button', { name: 'Try again' });
      check('失败浮层出现', await retryBtn.isVisible().catch(() => false));
      await retryBtn.click();
      await new Promise((r) => setTimeout(r, 400));
      const afterReset = await readStrung();
      check('重试后恢复 playing 且清零', afterReset.status === 'playing' && afterReset.strung === 0 && afterReset.needle === 0, JSON.stringify(afterReset));

      // 干扰色死重 + 针珠自动滑上 + 完成路径（随机订单，动态取 pattern）
      // 容量 3：死重验证与滑上/完成验证分两局（挂 2 干扰珠后仍留 1 格余量）
      const doneOk = await page.evaluate(() => {
        const g = window.__beadGame;
        const sameSpec = (a, b) =>
          a.kind === b.kind && (a.kind === 'letter' ? a.char === b.char : a.color === b.color);
        const distractor = (r) => {
          const orderDeco = new Set(r.pattern.flatMap((s) => (s.kind === 'deco' ? [s.color] : [])));
          return (
            r.bowl.find((b) => b.kind === 'letter' && !r.word.includes(b.char)) ||
            r.bowl.find((b) => b.kind === 'deco' && !orderDeco.has(b.color))
          );
        };
        const pat = g.round.pattern;
        // 第一局：死重珠挂针后，正确穿珠纹丝不动
        g.debugPick(distractor(g.round));
        g.debugPick(pat[0]);
        g.debugPick(pat[1]);
        const distractorStuck = g.debugState().needle === 1;
        // 第二局（干净重开）：pattern[1] 进槽 → pattern[0] 上绳 → 槽珠自动滑上
        g.reset();
        const pat2 = g.round.pattern;
        let autoStrung = null;
        if (!sameSpec(pat2[1], pat2[0])) {
          g.debugPick(pat2[1]);
          g.debugPick(pat2[0]);
          const st = g.debugState();
          autoStrung = st.strung === 2 && st.needle === 0;
        }
        // 按 pattern 顺序一路穿到 done
        let guard = 0;
        while (g.round.status === 'playing' && guard < 40) {
          g.debugPick(g.round.pattern[g.round.strung.length]);
          guard++;
        }
        return { distractorStuck, autoStrung, status: g.debugState().status };
      });
      await new Promise((r) => setTimeout(r, 300));
      check('干扰色挂针成为死重', doneOk.distractorStuck);
      check('针珠随轮到自动滑上绳（本轮样本）', doneOk.autoStrung !== null ? doneOk.autoStrung : true);
      check('按订单穿满触发 done', doneOk.status === 'done', JSON.stringify(doneOk));
      const hangBtn = page.getByRole('button', { name: 'Hang it up »' });
      check('圆盘特写等玩家确认（挂柜按钮出现）', await hangBtn.isVisible().catch(() => false));
      await hangBtn.click();
      await new Promise((r) => setTimeout(r, 4500)); // 挂柜动画 + 镜头序列播完
      const afterHang = await readStrung();
      check('挂上展示柜（架上有 1 条 + 展签）', afterHang.shelf === 1 && afterHang.labels === 1, JSON.stringify(afterHang));
      const finalState = await readStrung();
      check('仪式结束后清零重开新单', finalState.status === 'playing' && finalState.strung === 0, JSON.stringify(finalState));

      // 同名合成升级：强制再开柜上已有词的订单，穿完挂柜 → 柜上仍是 1 条但珍稀度升到稀有
      const mergeOk = await page.evaluate(() => {
        const g = window.__beadGame;
        const shelfWord = Object.keys(g.debugState().rarities)[0]; // 柜上已有词
        g.debugStartWord(shelfWord); // 绕过排除名单强制同词
        let guard = 0;
        while (g.round.status === 'playing' && guard < 40) {
          g.debugPick(g.round.pattern[g.round.strung.length]);
          guard++;
        }
        return { first: shelfWord, status: g.debugState().status };
      });
      await page.getByRole('button', { name: 'Hang it up »' }).click();
      await new Promise((r) => setTimeout(r, 5600)); // 挂柜 + 合成动画（旧链飞拢 + 闪光）
      const afterMerge = await page.evaluate(() => window.__beadGame.debugState());
      check(
        '同名合成升级（柜上仍 1 条，珍稀度 → 稀有）',
        mergeOk.status === 'done' &&
          afterMerge.rarities[mergeOk.first] === 1 &&
          afterMerge.shelf === 1,
        JSON.stringify({ mergeOk, afterMerge }),
      );

      // 存档恢复：刷新后柜上收藏还在（localStorage 持久化，引擎按存档重建柜）
      await page.reload();
      await page.waitForSelector('canvas', { timeout: 15000 });
      await new Promise((r) => setTimeout(r, 600)); // 柜重建 + 恢复存档生成新单
      const afterReload = await page.evaluate(() => window.__beadGame.debugState());
      check(
        '刷新后柜上收藏还在（存档恢复 + 展签重建）',
        afterReload.shelf === 1 &&
          afterReload.labels === 1 &&
          afterReload.rarities[mergeOk.first] === 1 &&
          afterReload.status === 'playing',
        JSON.stringify(afterReload),
      );

      // 设置面板：单词表（30 词 + 当前语言释义 + 柜上词标珍稀度）
      await page.getByRole('button', { name: 'Start stringing' }).click(); // 关回看的帮助浮层，露出右上角图标
      await page.getByRole('button', { name: 'Settings' }).click();
      await new Promise((r) => setTimeout(r, 300));
      const ownedWord = mergeOk.first;
      const wordbookUi = await page.evaluate((owned) => {
        const cells = [...document.querySelectorAll('div,span')];
        return {
          title: cells.some((el) => /Word list \(30\)/.test(el.textContent ?? '')),
          glow: cells.some((el) => el.textContent === 'soft light'),
          owned: cells.some((el) => el.textContent === owned),
        };
      }, ownedWord);
      check('设置面板单词表（30 词 + 英文释义 + 柜上标记）', wordbookUi.title && wordbookUi.glow && wordbookUi.owned, JSON.stringify(wordbookUi));

      // 语言切换冒烟：EN → 中文（文案换 + 偏好落盘 + 单词表释义跟随）→ 切回 EN
      await page.getByRole('button', { name: '中文' }).click();
      await new Promise((r) => setTimeout(r, 300));
      const zhUi = await page.evaluate(() => {
        const cells = [...document.querySelectorAll('div,span')];
        return {
          title: cells.some((el) => /单词表（30 个）/.test(el.textContent ?? '')),
          glow: cells.some((el) => el.textContent === '发光'),
          pref: localStorage.getItem('bead-string-lang-v1'),
        };
      });
      check('切中文后面板文案与释义跟随（偏好落盘 zh）', zhUi.title && zhUi.glow && zhUi.pref === 'zh', JSON.stringify(zhUi));
      await page.getByRole('button', { name: 'EN', exact: true }).click();
      await new Promise((r) => setTimeout(r, 300));
      const enBack = await page.evaluate(() => {
        const cells = [...document.querySelectorAll('div,span')];
        return {
          title: cells.some((el) => /Word list \(30\)/.test(el.textContent ?? '')),
          pref: localStorage.getItem('bead-string-lang-v1'),
        };
      });
      check('切回 EN 后文案恢复（偏好落盘 en）', enBack.title && enBack.pref === 'en', JSON.stringify(enBack));

      // 设置面板重置进度（面板已被单词表检查打开）：点重置 → 柜清零（存档同步清除）
      await page.getByRole('button', { name: /Reset progress/ }).click();
      await new Promise((r) => setTimeout(r, 400));
      const afterResetProgress = await page.evaluate(() => window.__beadGame.debugState());
      const saveGone = await page.evaluate(() => localStorage.getItem('bead-string-save-v1') === null);
      check(
        '重置进度后柜清零且存档清除',
        afterResetProgress.shelf === 0 && Object.keys(afterResetProgress.rarities).length === 0 && saveGone,
        JSON.stringify({ afterResetProgress, saveGone }),
      );
    }

    await page.screenshot({ path: join(ARTIFACTS, `browser-${width}x${height}.png`) });
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}

results.passed = results.checks.filter((c) => c.ok).length;
results.failed = results.checks.filter((c) => !c.ok).length;
writeFileSync(join(ARTIFACTS, 'browser-qa.json'), JSON.stringify(results, null, 2));
console.log(`\n通过 ${results.passed} / ${results.checks.length}；浏览器错误 ${results.errors.length} 条`);
if (results.failed > 0 || results.errors.length > 0) process.exit(1);
