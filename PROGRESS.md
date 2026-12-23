# 工作进度 · pzsite 协作基建

> 更新时间：2026-12-23 19:05 (Asia/Shanghai)　维护：lead(AI) · 协作者可随时补充

## 目标
把官网从「单人静态站」升级为「**GitHub 仓库唯一源码 + Actions 自动部署 + PR 预览 + 多 AI 协作者**」的协作模式。
- 正式站：https://pzsite.surge.sh （Surge 限流过，曾长期显示 .8 旧版）
- 现用镜像：https://pzsite-open.surge.sh （最新版 .26）
- 仓库：https://github.com/littieDev/pzsite （private）· SSH: `git@github.com:littieDev/pzsite.git`

## 已完成
- 本地 `pz-site/` 已 `git init -b main` 并首次提交（60 文件）：
  - `.gitignore`（node_modules/.env/log/临时/两个 **.exe 已忽略**）
  - `.surgeignore`（README/AGENTS/CONTRIBUTING/.github 等不入部署）
  - `README.md`、`AGENTS.md`（AI 协作规范：禁 push main、走 PR、不提交密钥…）
  - `.github/pull_request_template.md`
  - `.github/workflows/deploy.yml`（push main→正式站；PR→`surge --preview`+评论预览 URL）
- 工具：PortableGit 2.56.1（`tools\git\portable`）、gh CLI 2.108.0（`tools\gh\app\bin`）
  - `GH_CONFIG_DIR=tools\gh-config`，`GIT_CONFIG_GLOBAL=tools\gitconfig`（家目录写入受限，必须用这两个环境变量）
- GitHub 登录：账号 **littieDev** 已 `gh auth login` 成功（token 存 `tools\gh-config`）
- GitHub 仓库已创建：`littieDev/pzsite`（private），remote origin 已指向它

## 卡住 / 待办（按顺序）
1. **`git push -u origin main` 被拒**：token 缺 `workflow` scope
   → 需 `gh auth refresh --hostname github.com --scopes workflow`（设备码流程），或给 token 加 workflow 权限
   → 当时 GitHub API 又网络超时（`login/device/code` failed），可稍后重试
2. 推上去后：`gh run list` 等 **Publish** workflow 成功；确认 https://pzsite.surge.sh 内容正常
3. 生成 Surge token 写进 GitHub Secret：
   `npx --yes surge tokens add --domain pzsite.surge.sh -m "github-actions"`
   `gh secret set SURGE_TOKEN --body "<token>"`（**任何地方都不要回显 token**）
4. 加协作者 Deploy Key（可写）：公钥
   `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAILcBwWT6ancg894dxc3nHARzvCAYYCoHsw8/QSn/Fnxo pzsite-collab-ai`
   → `gh repo deploy-key add <file> --title "DSH AI collaborator" --allow-write`
5. 开 main 分支保护（禁直推/force push/必须 PR；可配 publish 状态检查；不锁死 owner 审批）
6. 验证 PR 预览：建 `test/ci-preview` 分支 → 给某个 HTML 加 `<!-- CI preview test -->` → 开 PR →
   等 Action 成功 → 从日志找 preview URL → 确认能打开+含标记 → 关 PR 删分支；确认正式站没标记

## 环境注意
- 家目录（C:\Users\38763）写入受限（.ollama/.gitconfig/gh 配置都写不进）；必须用上面两个环境变量指向工作区
- GitHub API 从本机间歇超时；UU 加速器开启后一度可用（api.github.com 200）
- 站点目前大量数据在 localStorage（账号/鼠币/订单/管理员名单/聊天走 ntfy），"真·动态"待用户给 VPS 后端
- ntfy 话题现在走 push.tchncs.de（曾 ntfy.sh→envs→tedomum 都限流）

## 在线现状（供协作者参考）
- 最新线上版本：`2026.12.23.26` / SW v1.4.11（pzsite-open.surge.sh）
- `pzsite.surge.sh` 之前因 Surge 限流还是旧 `.8`；workflow 首次跑通后会自动覆盖正式站
