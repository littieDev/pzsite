# AGENTS.md — 给 AI 协作者的协作说明

本仓库是 **纯静态站**（HTML + CSS + JS，无构建步骤，直接部署仓库根目录到 Surge）。

## 开工前
- 先 `git pull origin main` 拉最新 `main`。
- 每个任务从 `main` 新建分支：`feature/xxx` 或 `fix/xxx`。
- **禁止直接 push main**（已开分支保护）；所有改动走 PR。

## 工作方式
- 小步提交、commit message 写清楚（建议中文）。
- 改完提 PR（`gh pr create`），PR 描述用 `.github/pull_request_template.md` 模板。
- PR 会自动跑 `publish` workflow：`surge --preview` 生成预览链接并评论到 PR。
- 等预览链接出来、确认没问题再请人 review。

## 红线
- **不要提交任何 Token / 密码 / 私钥 / .env**（`.gitignore` 已挡一部分）。
- 不要直接操作线上数据。
- 不要手工往正式站发布（除 workflow 外）；测试部署只用 `surge --preview`。
- 不要修改 `.github/workflows/` 的安全逻辑（除非任务明确要求）。

## 本地预览 / 自测
```bash
python -m http.server 8000   # 打开 http://localhost:8000/
```
- 至少验证：改动页面能打开、无 console error、无 console 异常。
- 移动端 320 / 390 宽度不能出现横向滚动。
- 改动涉及聊天/在线/地图时，注意接口不可达时要有兜底（不显示错误数字）。

## 文案 & 风格
- 中文文案优先（英文为次选 / 可后续补）；保持原有「养老鼠服」风格。
- 保持移动端兼容（320/390 无溢出）。
- 不要删除或重构与任务无关的现有功能。
- 改动 `sw.js` 时递增 `VERSION`；`version.json` 的 `sw` 字段与之一致。
- 涉及数据格式变更要向后兼容并写进 README 或本文件。
