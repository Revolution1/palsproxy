# A1 指定导入格式与独立设置

日期：2026-11-03。对应 D09 的自动/指定输入格式，以及 D39 的设置表单和相邻操作恢复。该局部主线已有本地验收；允许的请求头和周期刷新仍未实现，D09、A1 和整体 A0–A8 计划保持执行中。

## 用户操作与实际结果

添加 URL 来源时可选择自动识别、URI 节点列表、Base64 URI 列表或 Clash YAML/JSON。默认自动；切换手动类型再返回仍保留所选格式，手动请求不带 URL 格式字段。保存后后台首个同步使用已保存格式，201 仍只表示来源已保存。

来源概览增加“导入设置”，可保存或取消。保存只改变下次同步的设置，不立即抓取，不修改当前节点、上游 URL、最近成功时间或最近实际格式；随后可手动刷新。摘要分别显示“指定格式”和“最近实际识别”，首次成功前后者为未知。指定格式不匹配明确失败，不回退到其他解析器；已有有效节点时保留旧快照，没有成功快照时继续显示尚无有效节点，不声称有旧节点可用。

沿用 shadcn Select、Button、HelpTip 与统一 RHF/版本表单。未保存离开、取消零写入、冲突保留草稿/明确核对和双语保持一致。浏览器验收复现保存成功后立即刷新可能使用旧缓存 revision 的问题：现令相邻刷新/更换上游动作等待来源重新读取，避免保存后紧接着操作产生无谓冲突。该限制包含成功和冲突后的读取，不用延时掩盖竞态。

## 契约、迁移与授权

- 创建 URL 来源的可选 `input_format` 为 auto/clash/uri/base64-uri；省略不补入请求正文，保留既有幂等规范化语义。手动类型不接受该字段。
- `remote.input_format` 是当前指定设置，`remote.format` 是最近成功实际识别值，两者独立。安全响应不增加 URL 或节点凭证。
- 新增 updateSourceImportSettings：`PUT /api/v1/sources/{id}/import-settings`，body `{input_format}`，来源所有者、sources:write 和明确来源范围，If-Match 使用来源 revision。没有幂等回执，结果不确定先读取核对，不能盲目重放。OpenAPI/capabilities/产品 skill 同步。
- 保存设置的同一事务复核当前身份、Key 写 scope/资源、来源类型/状态/版本，增加来源 revision 并取消 queued/running 旧任务，清除任务授权/替换 URL 密文和租约。旧在途结果不能提交，也不能重新写入旧失败状态。暂停刷新时允许编辑，归档/删除或非 URL 来源拒绝。
- 迁移 0039 只为 source_remote 增加受 CHECK 约束的 input_format，默认 auto；已有待同步和成功来源、节点、分享、URL 及预算历史保留。以前迁移的测试在验证历史变更后恢复今日列集合，再使用当前读取器；另有独立 0039 升级测试。
- 解析器保留自动识别的现有行为，包括原有 Base64 包装 YAML 的自动识别；明确指定 Base64 URI 则只接受 URI 列表。各模式继续限制正文/节点数量、不支持的协议/传输/参数、YAML 别名/深度/重复键。错误只返回固定代码，不回显内容。

主要位置：`packages/contracts/src/source-import-settings.ts`、`sources.ts`，`packages/database/migrations/0039_source_import_format.sql`，`packages/subscriptions/src/import.ts`，Worker 来源路由/服务/仓库与 OpenAPI，网页 `features/source-library/import-fields.tsx`、`import-settings.tsx`、`create-model.ts`、`create.tsx`、`detail.tsx`、`sync-status.tsx`。

## 验证证据

- `pnpm check`、`pnpm build` 通过；日志 `/tmp/palsproxy-source-format-final-{check,build}.log`。
- `pnpm test` **240 项通过、零失败、零跳过**，日志 `/tmp/palsproxy-source-format-final-tests.log`。新增 1 项解析格式矩阵和 6 项设置业务/迁移测试。
- 首轮定向 23 项通过，覆盖解析、导入设置、既有远程来源和同步任务，日志 `/tmp/palsproxy-source-format-focused.log`。随后强化“在途更换 URL”的用例，6 项设置测试再次通过，日志 `/tmp/palsproxy-source-format-race-final.log`：验证原有效节点/原 URL 不被旧结果覆盖，任务秘密清除，无孤立快照。完整回归也包含强化后的版本。
- 后端覆盖首次同步全部模式、指定不匹配、默认请求不变、仅设置保存不抓取、失败保留、排队取消、在途替换冲突、所有权/只读 Key/越范围/陈旧版本/暂停/归档/非 URL、非法字段不回显、准备后撤销 scope 整体回滚，以及已有成功/待同步来源的迁移保留。
- 最终 6 项真实 Chrome/隔离 Worker/D1 浏览器通过，日志 `/tmp/palsproxy-source-format-final-browser.log`。包括新格式设置、原创建响应丢失、原换链接恢复、原同步、手动节点与自建来源跳转。新流程为中文 1440×1000、英文 390×844，覆盖类型草稿、保存零抓取、取消零写入、刷新/重载、手机导航未保存保护、外部并发变更后的显式核对，以及保存后立即刷新失败仍保留有效节点；无 pageerror 和页面宽度溢出。
- 截图回到页面顶部后另复验一次新流程，日志 `/tmp/palsproxy-source-format-capture-browser.log`。截图 `/Users/revol/Documents/Codex/2026-10-29/wo/source-import-settings-{zh-CN,en}.png` 已检查；页头、长格式摘要、设置/错误及手机布局均可见，主题和库组件保持 Neutral。

没有新增 Go 变更、人工预览数据变更、提交、推送或部署。仅格式和设置已完成，不能将本记录当作请求头、真实周期调度或完整 A1 的完成证据。
