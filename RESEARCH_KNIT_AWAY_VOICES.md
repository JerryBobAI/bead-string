# Knit Away - Yarn 3D 用户声音调研（2026-11-11）

> 目的：为 bead-string 的难度递进与变现设计提供真实用户证据。配套设计规格见 `ITERATION_SPEC.md`。
> 样本：App Store（US 区）50 条评价 = 最近 25 条（2026-08~10）+ 最有帮助 25 条；Google Play 搜索品类扫描 19 条。
> 方法：Monid API（serpapi/google/flights 无关；litescrape /app-store/search + /app-store/reviews、/google-play/apps）+ Reddit 全站搜索。总成本 < $0.01。
> 局限：GP 评价抓取当前全线失效（litescrape 503 / anyapi 空 / dataforseo null，Play 页面改服务端渲染）；Reddit 讨论稀疏（休闲手游受众在商店留评）。样本偏 iOS、偏英语区、偏愿意写评价的极端满意/不满用户。

## 1. 星级分布

- 最近 25 条：★1×10、★2×2、★3×4、★5×9（低星 64%）；
- **最有帮助榜 25 条：★1×7、★2×7、★3×6、★4×1、★5×4（≤3 星占 80%）**——榜单排序加权后负面主导，说明不满是系统性体验问题（变现与更新），不是个例。

## 2. 正面信号（★5 在夸什么）

| 信号 | 原文证据 |
|---|---|
| 手感与色彩是留存理由 | 「This game still has the fun **vibrating feature** and the pretty colors and everything」 |
| 品类最佳但底线极低 | 「the **most reasonable** version of yarn sorting/knitting games」；「I deleted another app after 10 levels because the difficulty and ad experience was awful. This game is much more relaxing」 |
| 前期体验驱动付费意愿 | 「After **40+ levels** I decided to pay for Ad-Free」 |
| 治愈系纪律（不催不逼） | 「There was no timer and you could watch ads to refresh when you got stuck」 |

## 3. 痛点榜（按火力强度排）

1. **广告信任崩塌（低星 60%+，第一毒瘤）**：买量宣称「无广告」实际第 6 关开始满屏广告（「Pants on fire!」「zero stars」）；付费去广告后广告仍在（「paid for no ads but still getting ads???”——riпoff）；奖励广告冻结/超长不发光（「ad is very long and then FREEZES and I get no reward」）；儿童游戏出现色情广告（家长盛怒型差评）。
2. **付费墙双输设计**：level 18 就「made impossible on purpose」逼看广告；piggy bank 扣 2000 金币（「hold 2,000 of my coins hostage」）；定价离谱（「waste of $10」）；**付费后体验反而变差**——买去广告后「看广告换道具」的求助通道也没了。
3. **更新毁留存（churn 主动力）**：更新移除「看广告续命」→ 第 284 关老玩家从爱转恨；「out of date」强制迁移新包。
4. **触控精度**：手机屏精细选择误触（「a slip of the finger or fat finger」）。
5. **同质化与期望落差**：「the same as all the other knit games」；买量逼真成品图 vs 游戏内卡通图不符。
6. 客服失联（丢 token 无回应，「This clown group will not answer emails」）。

## 4. 竞争格局（2026-11-11 Google Play 品类扫描）

搜「Knit Away」返回 19 条全是高仿/同类：Yarn Away!（CSCMobi）、Knit Out（Rollic）、Wool Sort: Knit Away、Cozy Ropes（SayGames）、Yarn Fever、Wool Puzzle 3D 等。**iOS 原版未上 GP，安卓已被围剿**——品类进入 clone 期，速度窗口在收窄。

## 5. 对 bead-string 的红线清单

1. 买量素材承诺什么，游戏内就给什么（期望落差是差评温床）；
2. 付费去广告必须真去广告；付费后不能移除任何已有能力（求助通道只加不减）；
3. 奖励型广告必须可靠发放（冻结/不发货 = 差评）；
4. 不做 piggy bank 类 dark pattern；
5. 逼氪墙不得早于用户自然付费拐点（Knit Away 数据：40+ 关）——难度递进只加搜索负荷，不收紧惩罚（详见 ITERATION_SPEC §1.1）；
6. 触控交互做命中容错（穿珠选珠的「点按」要留误触余量）；
7. 更新纪律：永不移除用户已依赖的路径，只加不改。
