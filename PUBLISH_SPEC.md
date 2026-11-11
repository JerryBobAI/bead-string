# bead-string 双平台发布 SPEC(itch.io + CrazyGames)

> 目标游戏:bead-string 穿珠拼词(同色排序 × 穿珠载体,治愈系无失败,源自 Knit Away 验证模式)
> 目标渠道:itch.io、CrazyGames 两平台网页端首发
> 编写日期:2026-11-11。平台要求均取自当日官方文档(与 wildwood-life 版 SPEC 同源),每条标注来源。
>
> **⚠ 平台范围决策(2026-11-11)**:Yandex Games 全局暂缓(中国大陆手机号无法通过 Yandex ID 短信验证,系统性通道问题),本 SPEC 不含 Yandex。仅 itch.io → CrazyGames 两步(见第 6 节)。
>
> **使用方式**:第 1~3 节是项目 AI 要执行的差距清单(按优先级排序,含改法与验收);第 4 节素材清单;第 5 节发布前自测(命令 + 手机真机);第 6 节提交流程;第 7~8 节是平台要求全量参考(排查拒审时查阅)。
>
> 级别定义:**P0** = 不改无法发布/必被拒审;**P1** = 审核质量项,影响过审率;**P2** = 变现阶段再做。

---

## 0. 现状基线(已达标项,不要重复改)

| 项 | 现状 | 满足的平台要求 |
|---|---|---|
| **新手引导** | 「?」书本帮助浮层,3 段式(怎么玩/小心/收藏与合成),360×740 一屏放下 | CrazyGames「第一分钟知道干嘛」✓(比同类项目强,无需新做) |
| 竖屏/窄屏 | `applyAspectFit` 竖屏重定位(GameEngine.ts:244),OrbitControls 三限视角(maxDistance 17/azimuth ±0.5/polar 联动) | CrazyGames 竖屏允许、移动端手势可控 ✓ |
| 触控 | Pointer Events(`interaction.ts:27`) | 三平台移动端基础 ✓ |
| 存档 | localStorage `bead-string-save-v1`,挂柜/合成/开关变化即存,读写静默容错 | 平台「进度保存」行为要求 ✓ |
| 设置面板 | 齿轮入口:背景音乐/音效开关 + 重置进度 + 单词表 | CrazyGames `muteAudio` 精神 ✓ |
| 玩法分级 | 治愈穿珠,无失败压力(针容量 3、失败可重试),无暴力/赌博/政治 | PEGI 12 ✓ |
| 窗口自适应 | resize 监听 + 竖屏 fit | CrazyGames 非 16:9 iframe ✓ |

---

## 1. P0 差距清单(不改无法发布)

### P0-1 UI 英文化(⚠ 含产品决策,先拍板再动手)

**现状**:游戏内文案全中文——「开始穿珠/继续穿珠」(`App.tsx:322`)、「怎么玩」帮助浮层(`App.tsx:298-305`)、「背景音乐/音效/重置进度/返回」设置面板(`App.tsx:383-490`)、「挂上展示柜 »」(`App.tsx:562`)、「单词表」(`App.tsx:410`)、引擎 toast(如「展示柜加了一层!」「合成升级 → 稀有!」)、柜上展签中文释义(COZY = 舒适)。

**要求**:CrazyGames 提交页六条之一「**Default language is English**」;官方要求页:语言必含英语,审核常因缺英语拒审。来源:https://docs.crazygames.com/requirements/gameplay/

**产品决策点**(需用户拍板后项目 AI 才动手):展签中文释义是「学英语」玩法内容,目标画像原本是中国儿童。面向全球平台的两条路:
- **方案 B(推荐)**:UI + toast 全英文化;展签释义改为简单英文注释(COZY = warm and comfortable),「单词学习」主题保留、受众反转为全球英语学习者/儿童家长
- 方案 C:双版本(itch.io 中文版 + CrazyGames 英文版)——构建参数切文案,维护成本高,首发不建议

**改法**(方案 B):
1. `App.tsx` 全部用户可见字符串抽到 `src/game/ui-strings.ts` 常量表(便于日后加语言)
2. 引擎内 toast 文案(engine 侧)同步抽表
3. 帮助浮层 3 段重写为英文(保持简短,360 宽一屏的约束不破坏)
4. `WORD_MEANINGS` 30 条释义改英文短注释

**验收**:全 UI 无中文残留(grep 中文标点与常用汉字抽查);英文文案在 360×740 一屏放下(check:browser 相应断言更新);找非开发者读一遍帮助浮层能复述玩法。

### P0-2 音频转码:WAV → OGG(dist 27MB → 约 5MB)

**现状**:`public/assets/sfx/` 全 WAV 共 24MB——`bgm.wav` 18MB(BGM 循环)+ 7 个短音效 ~4MB;`lighting.ts` 另有 hdri 2.1MB(可保留)。

**要求**:CrazyGames QA 按到达可玩状态计时 **≤20 秒**;移动端首页资格初始下载 ≤20MB(27MB 超限,转码后无忧)。来源:https://docs.crazygames.com/requirements/technical/

**改法**:
```bash
# 本机 ffmpeg 无 libvorbis,内置 vorbis 编码器需 -strict experimental 且放在输出文件前
for f in public/assets/sfx/*.wav; do
  ffmpeg -i "$f" -c:a vorbis -strict experimental -qscale:a 4 "${f%.wav}.ogg" && rm "$f"
done
```
BGM 是循环曲,转码后用 ffmpeg loop crossfade 处理接缝(`asplit+atrim+acrossfade`)或保留音频自带循环点。

**连带代码**(`audio.ts:8-13,143` 扩展名 `.wav` → `.ogg`):与 P0-3 的路径改造一次做完。BGM 走 `new Audio()`(HTMLAudioElement),18MB→~1.5MB 后全量下载可接受;仍建议 BGM 改为 `canplay` 后异步加载,不阻塞首帧。

**验收**:`du -sh dist` ≤ 6MB;check:browser 全绿(音效解码断言同步改扩展名);试听转码后 BGM 循环无爆音接缝。

### P0-3 构建产物改为相对路径(两平台全部卡死项)

**现状**:`vite.config.ts` 未设 `base`,`dist/index.html` 引用 `/assets/index-*.js`(绝对路径);代码内 8 处绝对路径:`lighting.ts:13`(HDRI)、`audio.ts:8-13`(6 SFX)、`audio.ts:143`(BGM)。

**要求**:
- itch.io:项目托管在 HTML CDN 子目录,绝对路径直接 `403`(官方 Common Pitfalls 列第一位)。来源:https://itch.io/docs/creators/html5
- CrazyGames:**必须相对路径**。来源:https://docs.crazygames.com/requirements/technical/

**改法**:
1. `vite.config.ts` 加 `base: './'`
2. 8 处字符串改 `import.meta.env.BASE_URL` 前缀(dev 为 `/`、生产为 `./`,两端成立):
```ts
const BASE = import.meta.env.BASE_URL;
const HDRI_URL = `${BASE}assets/hdri/brown_photostudio_02_1k.hdr`;
this.bgm = new Audio(`${BASE}assets/sfx/bgm.ogg`);
```

**验收**:
```bash
npm run build && grep -c 'src="./assets/' dist/index.html   # 应为 1,且无 src="/assets
npx serve dist -l 4173   # Network 面板全部 200(注意:4173 是本项目验证端口约定)
```
再从子路径访问 `http://localhost:4173/xxx/`(模拟 itch 子目录),游戏可完整加载、音效与 HDRI 正常。

### P0-4 viewport 加 viewport-fit=cover

**现状**:`index.html` viewport 为 `width=device-width, initial-scale=1.0, user-scalable=no`,缺 `viewport-fit=cover`。

**要求**:CrazyGames App 全屏模式需兼容设备安全区。来源:https://docs.crazygames.com/requirements/technical/

**改法**:`<meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no, viewport-fit=cover" />`;右上角齿轮/书本按钮与底部按钮用 `env(safe-area-inset-*)` 避让刘海/Home 横条。

**验收**:DevTools iPhone 模拟全屏,四角按钮不进刘海/横条区域。

---

## 2. P1 差距清单(审核质量项)

### P1-1 防长按/双击系统菜单 CSS(CrazyGames 移动端明确要求)

body 加官方 CSS(来源:https://docs.crazygames.com/requirements/technical/ ):
```css
-webkit-user-select: none; -moz-user-select: none;
-ms-user-select: none; user-select: none;
```
**验收**:移动端长按画布/文字不弹选择菜单与放大镜。

### P1-2 右键菜单核验(OrbitControls 特有风险)

**现状**:OrbitControls 默认右键拖拽 pan;若 canvas 未对 `contextmenu` preventDefault,右键拖拽会弹系统菜单干扰操作(CrazyGames 全屏按钮区尤其明显)。
**验收**:游戏画面右键按下拖动,无系统菜单弹出;若缺,canvas 容器加 `contextmenu` preventDefault。

### P1-3 素材制作(见第 3 节,现为零)

### P1-4 冷加载 20 秒实测(CrazyGames QA 计时标准)

转码后理论 ~5MB 无压力,但需实测:`npx serve dist -l 4173` + DevTools 弱网 Fast 3G + Disable cache,计时到可交互,目标 ≤10s(留一倍余量)。HDRI 2.1MB 若成为瓶颈,可转 JPG 格式或换 512 版本。

### P1-5 真人完整试玩(CrazyGames 提交页原文)

「Someone other than you has tested and played the game start to finish」——找非开发者从打开页面到挂柜合成完整玩一遍,记录卡点。itch.io 上线后用稳定链接做。

---

## 3. P2 差距清单(变现阶段再做)

| 项 | 内容 | 依据 |
|---|---|---|
| P2-1 CrazyGames SDK v3 | `SDK.init()` + `gameplayStart/Stop`;接了才有移动端首页资格(初始 ≤20MB,转码后已满足)与广告 | Basic Launch **可不接 SDK 直提**;Full Launch 强制。来源:https://docs.crazygames.com/sdk/html5-v3/ |
| P2-2 云存档迁移 | Full 阶段 `SDK.data.setItem/getItem`(1MB)替换自有 localStorage | 同上 |

---

## 4. 素材制作清单(一次产出,两平台复用)

| 素材 | 规格 | 用途 | 必需性 |
|---|---|---|---|
| 封面横版 | **1920×1080**(16:9) | CrazyGames 封面 | 必需 |
| 封面竖版 | **800×1200**(2:3) | CrazyGames 封面 | 必需 |
| 封面方形 | **800×800**(1:1) | CrazyGames 封面 | 必需 |
| 预览视频 | 15–20s,≤50MB,1080p,**无声**,横 16:9+竖 2:3 两版,首帧静态封面,禁黑场/鼠标指针/"Play Now" 字样 | CrazyGames | 可选建议 |
| itch.io 封面+截图 | 无硬性尺寸(上传页有推荐值),cover + 4 张截图成型页面 | itch.io | 建议 |

**制作约束**(来源:https://docs.crazygames.com/requirements/game-covers/ ):
- 三张封面**视觉风格必须一致**;禁止边框、标题以外的文字(禁 "New/Play now")、模糊/像素化
- 封面可用 three.js 离屏渲染或游戏内截图后期;从同一场景(建议:特写定格的成品手链 + 柜子虚化背景)出三张保证一致
- 竖版 800×1200 直接用游戏竖屏构图截取,天然契合

---

## 5. 发布前自测(命令 + 手机真机)

### 5.1 一条命令静态自测

```bash
npm run build && npm run check:publish
```

`scripts/check-publish.mjs`(**零依赖,可原样复制到任何 Vite 项目**)自动检查,结果写 `artifacts/publish-qa.json`:

- 根目录 `index.html` 存在(itch 硬性)
- index.html 相对路径、无目录式引用(itch/CrazyGames 硬性)
- `viewport-fit=cover` 在位
- 总体积 ≤50MB(CrazyGames 初始)/ ≤20MB(移动端首页资格)、单文件 ≤200MB、文件数 ≤1000、路径 ≤240 字符
- WAV 残留、大小写冲突同名文件、文件名空格/非 ASCII
- JS bundle 中文残留(英文化验收,警告级人工确认)

### 5.2 手机真机自测

```bash
npm run check:publish -- --serve   # 检查通过后自动起局域网静态服务(端口 4173)并打印手机访问地址
```

手机连**同一 WiFi**,浏览器访问脚本打印的 `http://<电脑IP>:4173`。(iPhone 连不上时关闭「私有无线局域网地址」再试。)

**实测清单**(对应 SPEC 各验收项):
1. 音频:首次点「开始穿珠」后 BGM/音效出声(手势解锁)
2. 竖屏构图:`applyAspectFit` 后珠盘/绳环/展示盘/按钮全部入画
3. 拖珠手感:pointer 拖拽跟手;页面不滚动、不误触缩放
4. 长按:按住画面/文字不弹系统菜单(依赖 P1-1)
5. 视角:OrbitControls 单指旋转正常,三限内不穿帮
6. safe-area:齿轮/书本按钮不被刘海与 Home 横条遮挡(依赖 P0-4)
7. 性能:中端手机拖珠与特写扫光无明显掉帧
8. 加载:弱网冷加载 ≤10 秒

### 5.3 更真实的完整链路测试

itch.io 上传 ZIP 后**不点 Publish**——草稿状态有预览链接,仅自己可见,正好测「点击启动 → 全屏」的真实上线流程;或 Cloudflare Pages(`npx wrangler pages deploy dist`)拿 HTTPS 公网 URL。

---

## 6. 提交顺序与流程

```
P0 全部改完 + 封面三件套
  ↓
① itch.io:ZIP(dist) 上传 → Kind=HTML Game → 勾 Mobile Friendly → 即时上线(当天)
     用稳定链接完成 P1-5 真人试玩 + 收集反馈
  ↓
② CrazyGames:Developer Portal 提交(build + 3 封面 + metadata,描述与操作说明用英文)
     → QA 初审 → Basic Launch(7–21 天,广告关闭,目标 ≥500 plays)
     → 考核(游玩时长/进入转化率/留存)通过 → 决定 Full Launch(届时做 P2)
```

ZIP 打包注意(itch.io 硬性,来源:https://itch.io/docs/creators/html5 ):
- 根目录必须有 `index.html`;≤1000 文件;文件名含路径 ≤240 字符;UTF-8 且**大小写敏感**
- 只支持 ZIP(rar/7z/tar 不支持);单文件 ≤200MB、解压总量 ≤500MB(转码后余量巨大)

---

## 7. CrazyGames 要求全量参考(排查拒审时查)

来源:https://docs.crazygames.com/requirements/intro/ 、/technical/ 、/gameplay/ 、/game-covers/ 、/quality/ 、/ads/ 、SDK:https://docs.crazygames.com/sdk/html5-v3/

**两阶段发布**:Basic Launch(软启动,广告与内购禁用)→ 考核(上线 ≥7 天且 ≥500 plays;按平均游玩时长、进入转化率、留存与全平台对比)→ Full Launch(二次 QA,开广告分成)。Basic 可不接 SDK 直提;接了 SDK 则 `gameplayStart` 必须在到达可玩状态时触发。更新:已上线游戏更新通常当个工作日内处理。

**技术硬性**:初始下载 ≤50MB(接 SDK 后按首个 gameplayStart 前测);移动端首页资格 ≤20MB;总文件 ≤250MB、≤1500 文件;外部资源到达可玩 ≤20 秒;相对路径;Chrome/Edge 必须正常;Chromebook 4GB RAM 流畅;sitelock 若做必须白名单 CrazyGames 所有域名;文本在 devicePixelRatio:1 下可读(关键 iframe 尺寸 907×510、1216×684、1077×606、821×462、800×450、1080×607);**物理在 144/165Hz 表现一致(Three.js 务必 delta-time,勿假设 60fps)**;语言必含英语,多语言按 SDK `systemInfo.locale` 选择;PEGI 12;全屏由平台提供,禁止游戏内自定义全屏按钮;禁交叉推广。

**Full Launch 追加硬性**:SDK 完整集成;新用户直接进玩法(最多 1 次点击);广告只走 SDK 且必须兼容 AdBlock(`hasAdblock()` 检测后只能禁可选功能,不能惩罚用户;`adError` 必须让游戏继续;奖励广告 `adError` 不得发奖、跳过按钮不得隐藏);云存档走 `SDK.data`(1MB,禁自有本地存档);`muteAudio` 设置必须支持。midgame 广告频控平台自动处理(最快每 3 分钟);广告期间游戏必须暂停+静音。

**常见拒审**:Bug/机制损坏;缺英语;不原创;不符合 PEGI 12;面向儿童;Basic 阶段接了 SDK 但广告禁用状态下卡死;广告规范违规;反复提交不合规会被限制资格。

**建议项**(影响推荐流量):集成 ByteBrew 分析可提升曝光;键位避开 `Escape` 与 `Ctrl/Cmd+W`,适配 AZERTY;封面 A/B 测试(Full 后可用);5 万游玩后可申请官方一对一集成支持。

---

## 8. itch.io 要求全量参考

来源:https://itch.io/docs/creators/html5

- 上传方式:ZIP(含根目录 `index.html`)或单 HTML 文件;Kind of game 选 **HTML Game**
- 硬性限制:≤1000 文件;文件名含路径 ≤240 字符;解压总量 ≤500MB;单文件 ≤200MB;文件名 UTF-8、大小写敏感
- Embed options:**Mobile Friendly 必勾**(勾选后移动端自动走「点击全屏启动」模式,不受页面 UI 干扰;不勾会向玩家显示「可能无法运行」警告);Click to play 默认开(保留即可,顺便解锁音频手势);Fullscreen button 可让平台自动生成
- 常见坑:只支持 ZIP;绝对路径 403;大小写不匹配 403;外部资源必须 HTTPS;目录路径(以 `/` 结尾)返回 403 而非 404
- CDN 自动 gzip:`html/js/css/svg/wasm/wav/glb/pck`(GLB 自动压,ogg 不压但本身已压缩)
- 变现:HTML5 游戏只能接受捐赠(donation);付费下载需改 Kind 为 Downloadable
- 无审核、即时上线;引擎自动检测用于浏览页分类
