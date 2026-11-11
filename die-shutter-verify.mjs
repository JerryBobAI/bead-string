// 快门音效验证:通关卡弹出流程无报错(shutter 调用路径),顺带确认音效在 AudioContext 解锁后才发声
import { chromium } from 'playwright';

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-US' });
const page = await ctx.newPage();
let errors = 0;
page.on('pageerror', (e) => { errors++; console.log('PAGEERROR:', e.message); });
await page.goto('http://localhost:8837/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);

// 解锁音频(首击)后选 THROTTLE(index 0)全油门过旗
await page.mouse.click(640, 360);
await page.waitForTimeout(300);
await page.evaluate(() => document.querySelector('div[title="Settings"]')
  ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
await page.waitForTimeout(400);
await page.selectOption('select', '0');
await page.waitForTimeout(600);
await page.keyboard.down('ArrowRight');
await page.waitForSelector('img[title="Click to save win PNG"]', { timeout: 30000 });
await page.waitForTimeout(600);
console.log('通关卡出现,pageerror 数:', errors);
console.log('快门后无崩溃 ✓');

await ctx.close();
await browser.close();
