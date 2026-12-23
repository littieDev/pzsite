# pzsite — 养老鼠服官网

《僵尸毁灭工程》「养老鼠服」玩家自建官网（纯静态站，托管于 Surge）。

- 正式站：https://pzsite.surge.sh
- 镜像/开发预览：https://pzsite-open.surge.sh

## 目录结构

- `index.html` 首页；`live.html` 实时在线/活点地图；`terminal.html` 鼠服终端；`feed.html` 朋友圈；`shop.html` 商店；`stocks.html` 股市；`guides.html` 攻略；`music.html` 鼠服 MIDI 库；`mobile-app.html` / `ios-app.html` 安装页；`404.html`
- `pz-*.js` / `pz-*.css` 站点脚本与样式（`pz-main.js`、`pz-apple.css`、`pz-terminal.js`、`pz-chat.js`、`pz-server-map.js`、`pz-presence.js`、`pz-live-push.js` 等）
- `assets/`、`qr-open.png`、`og-cover.png` 等静态资源
- `sw.js` Service Worker；`manifest.json` PWA 清单；`version.json` 版本号
- 无构建步骤（纯静态，直接部署根目录）

## 本地预览

任选其一（在仓库根目录执行）：

```bash
python -m http.server 8000
# 或
npx serve .
```

然后浏览器打开 http://localhost:8000/ 。
（直接双击 index.html 可能受限，建议用本地 HTTP 服务。）

## 部署

- 合并到 `main` → GitHub Actions 自动运行 `publish` workflow → `npx surge@latest . pzsite.surge.sh` 发布正式站。
- PR（同仓库分支）→ 自动 `surge --preview` 生成预览并评论到 PR。
- 需要的仓库 Secret：`SURGE_TOKEN`（GitHub → Settings → Secrets and variables → Actions）。
- 手工部署（仅限紧急情况）：`SURGE_TOKEN=... npx surge . pzsite.surge.sh`。

## 协作流程（给所有协作者）

1. 先 `git pull` 最新 `main`。
2. 从 `main` 新建分支：`feature/xxx` 或 `fix/xxx`。
3. 小步提交、写清 commit message。
4. push 分支并用 `gh pr create` 提 PR（PR 描述按模板写：改了哪些文件 / 怎么验证 / 截图或预览链接）。
5. 等 Actions 的 `publish`（PR 预览）成功，把预览链接贴到 PR。
6. 至少一人 review 后合并到 `main`；**禁止直接 push main**。

## 注意

- 不要提交任何 Token / 密码 / 私钥。
- 不要直接改线上数据。
- 文案以中文为主，保持移动端（320/390 宽）兼容，改动后自测控制台 0 error。
