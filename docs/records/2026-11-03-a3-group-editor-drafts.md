# A3 分组编辑草稿保护

## 发现与修复

D15 编辑窗口包含独立的名称和成员表单，关闭事件只检查成员表单。仅名称变更时，关闭窗口会直接丢弃名称草稿。

关闭时现在检查两份草稿，复用已有统一未保存确认。继续编辑保留名称和成员选择，明确放弃后关闭，不产生 API 写入。编辑器拆到 `apps/web/src/features/circle/group-editor.tsx`，列表负责卡片和编辑入口。

## 验证

- `pnpm check`、`pnpm build` 通过。
- `apps/worker/test/integration/group-editor-browser.ts` 通过，使用隔离真实 API 和合成 owner，覆盖中文桌面、英文手机，名称单独变更和名称/成员同时变更。
- 检查继续编辑保留草稿、放弃关闭、零 PATCH/PUT 请求，以及服务端名称/名单未改变。
- 截图 `group-editor-draft-zh-CN.png` 与 `group-editor-draft-en.png` 位于 `/Users/revol/Documents/Codex/2026-10-29/wo/`，均已人工检查。复用原有 Logo、Neutral 主题和 AlertDialog。
- 浏览器日志 `/tmp/palsproxy-group-editor-browser.log`，检查与构建日志 `/tmp/palsproxy-group-editor-{check,build}.log`。

## 保留范围

本轮截图是草稿确认状态，未新增演示成对截图。窗口表单留白仍偏大，后续随成员选择与影响预览调整。成员变更/归档的分享影响预览、并发确认和删除流程仍未交付，D15 保持开放。没有数据库迁移，也未操作人工预览数据。

完整 `pnpm test` 回归通过，316 项通过，0 项失败，日志 `/tmp/palsproxy-group-editor-tests.log`。
