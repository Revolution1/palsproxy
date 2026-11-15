# A3 分组影响完整列表与跨页一致性

## 完整用户任务

管理者可继续加载全部可见关联来源，在同一份预览中检查授权影响后确认。当前页数和授权内总数分别展示，加载失败保留已读内容，重试同一游标。

## 实现与边界

- 预览接口接受 `cursor`，响应增加 `next_cursor`。每页最多 50 条，排序按来源 ID。后续页携带相同提案及首份 token。
- 服务端校验完整快照及游标归属。缺 token 或无效游标拒绝，提案或快照变化返回 409。最后一页来源变化同样会阻止首份预览提交。
- 前端 `use-group-change-preview` 复用 TanStack Query 无限分页，按当前身份隔离查询，后续页失败只重试该页。状态过期明确重启第一页，清空旧页，确认在加载、错误和过期时禁用。
- 预览发现组版本冲突会刷新组查询。取消后重新打开可读取最新组版本，编辑草稿继续使用既有冲突恢复，避免陷在旧版本。
- ScrollArea 使用已有 Radix 原语，独立于外层窗口滚动并可用键盘操作。缩短手机列表高度后，英文过期提示与操作按钮可同时呈现。长来源名称允许任意位置换行。
- 预览状态文案明确标记“保存后”，避免把提议归档误认为操作已经执行。Logo、Neutral 主题及基础组件继续复用。

前端允许用户在当前已加载内容基础上决定是否确认，同时明确已加载数和总数。完整来源列表可继续加载，接口没有总量截断。可见性仍按调用者授权过滤，隐藏来源继续不披露。

## 验证

`group-change-pagination.test.ts` 使用正式领域服务创建 52 个来源，验证 50+2 无遗漏/重复、相同 token、无效游标、缺 token、提案变更、末页状态变化、原确认失效和重新预览。受限 Key 与会话得到相同的授权内效果，不能混用不同授权上下文的 token。公开 OpenAPI 包含游标参数。

`group-impact-pages-browser.ts` 覆盖中文桌面和英文手机，键盘滚动、后续页断网重试、完整 52 条、组版本变化后的取消重开、来源变化后的整份预览重启，以及最终归档。最初测试使用了不存在的“重试/Retry”定位，已改为页面实际的“重新检查/Check again”并重跑通过。

同时回归单页影响、编辑草稿、仅改名和演示对照流程。截图目录 `/Users/revol/Documents/Codex/2026-10-29/wo/`。

- `group-impact-pages-{zh-CN,en}.png` 和 `group-impact-pages-stale-{zh-CN,en}.png` 展示完整列表与过期状态。
- `group-impact-{zh-CN,en}.png` 和 `group-impact-stale-{zh-CN,en}.png` 检查单页影响与取消/重试。
- `group-editor-pair-{demo,live}-{desktop,mobile}.png` 继续对照演示与真实布局。

## 后续范围

D15 保持开放，继续删除组不删成员、删除影响确认与创建流程，以及多角色完整复核。没有新迁移，未修改人工预览数据。大规模数据的 CPU/查询预算仍随 A7/A8 全站范围验证，本次没有以 52 条夹具宣称无限规模的性能结果。

检查、构建和320项完整回归通过，四项浏览器流程通过。日志 `/tmp/palsproxy-group-pages-check-final.log`、`/tmp/palsproxy-group-pages-build-final.log`、`/tmp/palsproxy-group-pages-tests-final.log` 和 `/tmp/palsproxy-group-pages-browser-complete.log`。最终文案和稳定滚动位置的截图补验记录在 `/tmp/palsproxy-group-pages-screenshots-final.log`。

十二张最终列表、影响与演示对照截图已检查，手机确认按钮及过期恢复入口完整可见。
