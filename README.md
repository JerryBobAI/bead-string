# 穿珠手链 Bead String

给单词拼写做的实体手感实验：同色装饰珠归类分辨、字母珠按词穿链，穿好的单词手链挂进小木屋展示柜，中文展签 Q 弹浮现——COZY = 舒适。

在线玩：[onemac.fun/study/bead-string/](https://onemac.fun/study/bead-string/) ｜ 档案页：[onemac.fun/works/bead-string/](https://onemac.fun/works/bead-string/)

![穿珠手链首页，木屋工作台与首次玩法说明](docs/screenshots/home.jpg)

<details>
<summary>从珠盘里挑出字母，拼出 SWEET</summary>

![从珠盘里挑出字母，拼出 SWEET](docs/screenshots/play.jpg)

</details>

## 本地运行

React 18 + three.js + Vite：

```bash
npm install
npm run dev          # 开发
npm run build        # 产物 → dist/
npm run test         # 单元测试
npm run check:browser / check:publish  # 浏览器与发布校验
```

## 结构

```
index.html           入口（Vite）
src/                 三层分离：引擎 / UI / 存档
public/              静态资源
dist/                构建产物（进 one-mac）
*-verify.mjs         die/layout/shutter 视觉校验脚本
30 词词库,进度 localStorage 只存数据不存渲染,柜视觉由存档全量重建
```

## 部署（onemac.fun）

one-mac 的 `public/bead-string/` 取 `dist/` 构建产物，由其 `scripts/sync-sites.sh bead-string` 自动 build + 同步。

GitHub 仓库用途：源码备份（JerryBobAI/bead-string，private）。
