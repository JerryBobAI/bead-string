// 齿轮显隐验证:死亡卡打开时藏右上角设置齿轮,重开后恢复
import { chromium } from 'playwright';

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-US' });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
await page.goto('http://localhost:8837/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);

const gearDisplay = () => page.evaluate(() => document.querySelector('div[title="Settings"]')?.style.display ?? 'MISSING');

console.log('初始齿轮 display:', await gearDisplay()); // 期望 flex

// 选关 THE GAP(齿轮 dispatch pointerdown → 面板 select)
await page.evaluate(() => document.querySelector('div[title="Settings"]')
  ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
await page.waitForTimeout(400);
await page.selectOption('select', '2');
await page.waitForTimeout(600);

// 半程油门让车滑进 gap 坠落死
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(2500);
await page.keyboard.up('ArrowRight');
await page.waitForSelector('img[title="Click to save crash PNG"]', { timeout: 25000 });
await page.waitForTimeout(500);
console.log('死亡卡打开时齿轮 display:', await gearDisplay()); // 期望 none

// RESTART 收卡 → 齿轮恢复
await page.evaluate(() => {
  const btns = [...document.querySelectorAll('div')].filter((d) => d.textContent === 'RESTART');
  btns[0]?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
});
await page.waitForTimeout(600);
console.log('RESTART 后齿轮 display:', await gearDisplay()); // 期望 flex

await ctx.close();
await browser.close();
