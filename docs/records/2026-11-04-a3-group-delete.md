# A3 分组删除与分享撤回

## 设计依据与交付

对应 D15、页面规格的分组创建/编辑/删除及“删除组不删成员”。演示有管理分组入口，但没有实现删除确认，因此删除交互以页面规格和现有分享影响预览为依据。

管理者从分组卡片点击删除，先查看可见关联分享的权限变化，明确确认后执行。取消不写入。移除的是组内关系，成员账号、来源及订阅保留。仅分享到该组的来源转为仅自己；多个组的来源保留其他组和批准。删除不可恢复，归档仍可恢复。

## 实现与工程边界

- groupChangeProposalSchema 为既有更新提案与 action=delete 提案的联合；正式删除必须提供 preview_token。操作类型参与签名，归档预览不能用于删除。
- 删除复用 GroupChangeService、分页预览 hook 和 GroupChangeConfirm；没有新增一套影响计算或弹窗实现。
- CircleService 统一角色和资源授权，CircleRepository 在同一事务执行最终快照保护、版本核验、来源引用清理、批准/名单/组删除与审计。
- 来源分享 JSON 与 visibility 同步，最后一个组移除后符合私有来源契约。提升来源版本，使旧构建和正在进行的操作重新校验。
- 已不存在的组经过当前授权核验后 DELETE 成功，处理服务端成功但响应丢失。网络失败时保留原确认供重试；409 要求重新预览。
- 共享契约、OpenAPI、双语文案、API workflow 与圈子说明同步。无需数据迁移。

## 验证证据

- pnpm check 与 pnpm build 通过。完整回归321项通过，0失败，日志 /tmp/palsproxy-group-delete-all.log。全量运行启动后新增的两个回归随 group-delete.test.ts 三项定向测试另行通过。
- group-delete.test.ts 三项定向验证通过。覆盖普通成员拒绝、Key 缺权限、受限 Key 删除及撤权、归档组、过期确认、事务前竞态回滚、多组并集、来源和成员保留、批准清理、重复删除仅一次审计，以及旧订阅条件下载拒绝返回凭证。
- group-delete-browser.ts、group-create-browser.ts、group-editor-browser.ts 三项通过，中英文桌面/手机验证删除预览、取消和丢响应重试，并回归创建与编辑。
- group-roster-pairs-browser.ts 通过，重新采集桌面与手机的演示/真实卡片、创建和编辑截图。
- 日志位于 /tmp/palsproxy-group-delete-{focused,browser,pairs,build}.log。

## 页面检查

截图目录 /Users/revol/Documents/Codex/2026-10-29/wo。

- 已检查 group-pair-{demo,live}-{desktop,mobile}.png，包含最新删除入口。侧栏 Logo、Neutral 配色与边框沿用共享组件。手机操作区按两行自然换行，无横向溢出。
- 已检查 group-delete-zh-CN.png 与 group-delete-retry-en.png。确认动作使用 destructive，取消保持 outline。英文手机失败态中说明、来源卡片、错误反馈和操作仍可完整看到。
- 卡片真实名单和有效人数比演示更详细；当前管理操作也比演示多。全页密度与管理入口组织仍需在 D15 完整复核中判断，不能据本轮删除流程关闭全页。

本轮在隔离测试数据库验证，手工预览实例未应用业务删除。整体计划继续，下一步完整复核 D15 并继续其他 A3 范围。
