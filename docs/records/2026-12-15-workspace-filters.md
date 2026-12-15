# 个人空间与管理后台的页签、筛选和帮助

本地 Chrome 使用真实 SPA、隔离 Worker 和本地 D1，成员、来源和服务器均为合成数据。改前为本工作树完成分流方案库引导后的页面。前后使用相同任务和数据构造方法，资源 ID、顺序和时间可能不同。桌面为 1440 × 1000，手机为 390 × 844。没有接入生产或发布环境。

## 视觉复核

| 场景 | 原页面 | 当前页面 | 变化 |
| --- | --- | --- | --- |
| 来源库 | [改前](assets/2026-12-15-workspace-filters/before-sources.png) | [改后](assets/2026-12-15-workspace-filters/after-sources.png) | 归属、类型和状态都是筛选项，和名称搜索放在一起。 |
| 来源筛选无结果 | [改前](assets/2026-12-15-workspace-filters/before-friends.png) | [改后](assets/2026-12-15-workspace-filters/after-friends.png) | 说明当前没有匹配项，可直接清除条件，避免误以为必须添加新来源。 |
| 创建订阅 | [改前](assets/2026-12-15-workspace-filters/before-create.png) | [改后](assets/2026-12-15-workspace-filters/after-create.png) | 复用同一组来源筛选，说明勾选与筛选的区别。 |
| 来源详情 · 手机 | [改前](assets/2026-12-15-workspace-filters/before-src-m.png) | [改后](assets/2026-12-15-workspace-filters/after-src-m.png) | 五个页签全部可见，使用情况和更新记录无需横滑查找。 |
| 代理入口 · 手机 | [改前](assets/2026-12-15-workspace-filters/before-entries-m.png) | [改后](assets/2026-12-15-workspace-filters/after-entries-m.png) | 入口状态下拉框放在入口列表中，说明证书区域不受其影响。 |
| 成员管理 | [改前](assets/2026-12-15-workspace-filters/before-members.png) | [改后](assets/2026-12-15-workspace-filters/after-members.png) | 昵称、分组、角色和状态可同时筛选、一起清除。 |
| 资源治理 | [改前](assets/2026-12-15-workspace-filters/before-resources.png) | [改后](assets/2026-12-15-workspace-filters/after-resources.png) | 区分来源异常和治理状态，搜索后可回到全部资源。 |
| 审计组合筛选 | [改前](assets/2026-12-15-workspace-filters/before-auditFilter.png) | [改后](assets/2026-12-15-workspace-filters/after-auditFilter.png) | 明确区分清除成员、清除所有条件和按操作人 ID 筛选。 |

- 页签切换整块内容，选中项的下划线与内容区相连。列表筛选保留字段名，移动端按两列排布，更多操作随宽度换行。英文四项页签使用两行，见[入口详情](assets/2026-12-15-workspace-filters/entry-m.png)和[自动化任务](assets/2026-12-15-workspace-filters/api-m.png)。
- 桌面实测来源库、创建订阅、用户管理及资源治理的同排输入框和选择框均为 36 px，顶边与底边对齐。订阅和服务器列表另有浏览器断言覆盖桌面 36 px 和手机至少 44 px。手机布局检查使用 Chrome 窄视口，不包含实体机或 Safari。
- 额外查看了账户、站点、注册访问、用量与限制等页面。它们的主体是表单或概览，保留原布局。此次没有改动授权逻辑、业务接口或数据模型。

## 交互复核

- 选择来源后切换到没有匹配项的范围，[已选数仍为 1](assets/2026-12-15-workspace-filters/pick-m.png)。中英文实测清除筛选后原勾选仍然存在。新增和编辑订阅走通，更新后原链接保持不变。保存前的[使用记录与隐私](assets/2026-12-15-workspace-filters/privacy-m.png)可展开、收起。
- 输入 all 时按原文搜索。订阅节点的协议筛选和地址栏解析共用支持的协议清单，补测 VLESS 与无效值回退。输出格式只影响当前卡片的链接，列表搜索及状态筛选不写入订阅。
- 朋友圈成员筛选覆盖刷新、切页签和清除。代理入口覆盖归档后切换列表、详情和返回。API 与自动化按任务显示示例，刷新保留选中任务。公告覆盖发布与撤回。
- 后台按操作人和结果筛选后清除，地址恢复到 /admin/audit。服务器操作记录的时间筛选不改变服务器。查看全部任务同时清除类型、状态和指定任务。

## 验证

浏览器批次覆盖 13 个文件中的 19 项测试。首次 15 项通过。修正审计测试中的同名定位、隐私帮助的点击交互及订阅列表的旧版客户端筛选断言后，4 项均定向复测通过。测试区分打开详情时的只读预览 POST 和实际写入。

`pnpm check`、`pnpm build` 和 `git diff --check` 通过。`pnpm test` 共 998 项，995 项通过，0 项失败，3 项按环境条件跳过。本次完整回归未指定 Playwright 模块、sing-box 和 Mihomo 可执行文件，因此未覆盖自动节点域名的双语与双视口检查、两个官方客户端对生成配置的校验。上述 19 项浏览器用例另行运行。
