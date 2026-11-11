// 布局目验:iPad 横屏死亡卡(图片弹性填充+按钮贴底+SVG 图标)截图
import { chromium, devices } from 'playwright';

const browser = await chromium.launch();
const ctx = await browser.newContext({
  ...devices['iPad (gen 7)'],
  viewport: { width: 1280, height: 810 }, // 横屏:竖屏会触发 die-daily 的旋转引导遮罩
  locale: 'en-US',
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE:', m.type(), m.text()); });
await page.goto('http://localhost:4180/', { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
console.log('BODY HTML:', await page.evaluate(() => document.body.innerHTML.slice(0, 600)));
await page.screenshot({ path: '/tmp/die-initial.png' });

// 设置面板选关 THE GAP → 全油门扎尖刺
await page.evaluate(() => {
  document.querySelector('div[title="Settings"]')
    ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
});
await page.waitForTimeout(400);
await page.selectOption('select', '2');
await page.waitForTimeout(800);
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(2500);
await page.keyboard.up('ArrowRight'); // 松油门让车滑行掉进 gap 坠落死(全油门会飞过 gap 直接 CLEAR)
await page.waitForSelector('img[title="Click to save crash PNG"]', { timeout: 25000 }).catch(() => {});
await page.waitForTimeout(1200);
await page.screenshot({ path: '/tmp/die-card-ipad.png' });
console.log('截图完成 /tmp/die-card-ipad.png');

await ctx.close();
await browser.close();
