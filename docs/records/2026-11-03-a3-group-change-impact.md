# A3 分组分享影响与确认

## 交付范围

成员变更、归档和恢复共用只读预览与确认窗口。仅改名直接保存。分组列表、编辑器复用 `group-change-confirm.tsx`，使用现有 TanStack Query、shadcn Modal/Button、HelpTip、头像及 Neutral 样式。演示即时勾选改为保存前检查并确认，草稿在取消后保留。

契约在 `packages/contracts/src/group-change.ts`，HTTP 入口调用独立 `GroupChangeService`，快照和最终事务守卫位于 `GroupChangeRepository`。来源读取复用 `sourceReadAccess`，组更新继续使用原领域服务和原子事务。OpenAPI 与 agent 工作流已同步。

## 业务口径

- 加入/移出名单按有效公开成员展示。
- 来源只包含当前操作者可见、关联此组的分组分享，不泄漏隐藏来源的名称、ID或数量。
- 当前及提议名单按所有有效组批准的并集计算，成员排除优先；来源所有者不计入变化人数。
- 新成员没有批准时仍等待贡献者批准；保留批准的重新入组可恢复访问。其他组的批准可保留访问。
- 页面以统计口径 tooltip 解释恢复、失去、仍有访问和待批准；计数不代表在线或实际分发。
- Key 需要 groups:manage、members:read 与目标组范围。sources:read 和来源范围控制汇总；缺少时明确无法读取。
- token 绑定身份、提案、版本和快照。签名复核后仍在最终写事务内检查快照，过期或并发变化不产生部分写入。预览不批准新的来源受众。

## 测试与截图

`group-change.test.ts` 覆盖真实 Worker 路由、单组/多组并集、排除、待批准、隐藏来源、Key 范围、重新入组、篡改提案、批准变化、归档，以及校验后至提交前的状态竞争和回滚。

三项浏览器流程覆盖编辑器、影响预览与原演示对照，验证取消保留草稿、断网恢复、过期确认被拒绝、刷新预览、保存后实际授权、归档组查询和仅改名兼容。

截图目录 `/Users/revol/Documents/Codex/2026-10-29/wo/`。

- `group-impact-{zh-CN,en}.png` 和 `group-impact-stale-{zh-CN,en}.png` 展示中英文桌面/手机影响确认与过期恢复。
- `group-editor-pair-{demo,live}-{desktop,mobile}.png` 对照演示与真实编辑器。统一 Logo、Neutral 主题与成熟组件，保留真实产品的名称、取消、保存与影响步骤。
- 影响窗口没有对应的可运行演示实现，以页面规格的“成员变动展示分享影响”作为行为基线。

## 当前边界与后续

D15 继续开放。当前影响详情最多 50 个可见来源，完整列表浏览仍需补齐；隐藏来源继续按隐私规则不展示。删除组不删成员、删除影响确认、创建流程仍需交付。旧 PATCH/名单 PUT 保持兼容，新网页及 agent 指引使用 token 确认；不能把预览支持描述成所有 API 写入强制要求 token。

快照保守包含圈内成员和分组状态，可能因其他成员/组变化要求重新预览。响应丢失会刷新列表以核对服务端实际状态，不自动重放。没有新迁移，未修改人工预览数据。

最终检查、构建、319 项完整回归及三项浏览器通过。上述八张最终截图已检查。日志 `/tmp/palsproxy-group-impact-check-final.log`、`/tmp/palsproxy-group-impact-build-final.log`、`/tmp/palsproxy-group-impact-tests-final.log` 和 `/tmp/palsproxy-group-impact-browser-final.log`。
