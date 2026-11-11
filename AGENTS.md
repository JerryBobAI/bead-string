# 项目规则

- 项目：穿珠手链（bead-string），浏览器单人 3D 治愈系穿珠解谜原型。验证假设：同色归类排序 × 实体载体手感。
- `PROJECT_STATUS.md` 是项目状态唯一事实源：每轮迭代后更新"做了什么 / 验证了什么 / 边界在哪"。
- 分层纪律：
  - `src/game/model.ts` 规则层，纯函数，**禁止 import three / react**；
  - `src/game/engine/` 引擎层，Three.js 渲染 + 游戏循环，不写规则的第二份真相；
  - `src/App.tsx` UI 层，只订阅引擎快照、调用引擎公共方法，不直接操作 Three 对象。
- 数据与渲染分离：游戏状态存普通对象（`Round`），引擎维护 mesh 数组映射；序列化只存数据（v0.7 `save.ts`：柜上收藏 + 换词窗口 + 音频偏好落 localStorage，柜视觉由引擎按存档重建）。
- 资产纪律：穿珠原型全部程序化几何体（球体/圆柱/Tube），无 GLB 依赖；`public/assets/kenney/` 遗留自模板暂不使用，材质按色缓存、实例不共享可变材质。
- 光照纪律：太阳/环境光/背景/雾只允许 `lighting.ts` 写入（单一写入者）。
- 结算纪律：鼠标/触屏点击（interaction raycast）与自动化（`debugPick`）必须走同一套结算——引擎 `settle()`，规则在 `model.ts` 的 `pickBead`。
- 每轮修改后必须依次运行：`npm test`、`npm run build`；涉及交互、布局或视觉的修改，再运行 `npm run check:browser`。
- 验证证据（QA 结果 JSON、截图）落盘 `artifacts/`；没有跑过的验证不得在 PROJECT_STATUS.md 里声称已通过。
