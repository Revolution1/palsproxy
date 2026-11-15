# A3 分组页面整体复核

## 基线与结果

依据 D15、page-specifications.md 的朋友圈分组及演示 /#/circle?tab=groups。当前分组页的本地用户主流程已有实现与验证；后台复用、跨站角色/慢网及其他 A8 矩阵继续由对应批次验收。

| 定稿任务 | 当前实现与证据 |
| --- | --- |
| 查看名称、成员摘要与完整名单 | 卡片显示有效人数及三人头像摘要，查看成员进入真实成员筛选；名单分页及归档组管理者读取见分组名单记录 |
| 普通成员查看 | 当前浏览器验证普通成员能查看组及名单，页面隐藏创建、编辑、管理操作，归档组不出现在普通成员列表；API 权限负例由完整回归覆盖 |
| 创建 | 独立弹窗，名称校验、取消保护、失败重试及成功刷新；创建记录与本轮浏览器回归 |
| 改名与编辑名单 | 单一草稿，一次提交，名单变更前预览；过期版本保护及取消恢复，见原子编辑与影响记录，本轮浏览器回归 |
| 分享影响 | 计算当前授权并集及排除，不将新增组员自动批准；超过50来源可翻页，变更拒绝混合快照；本轮影响分页浏览器回归 |
| 删除 | 删除确认清理组关系和批准，成员/来源保留，多组授权保留，旧订阅下载撤权；删除记录及本轮完整回归/浏览器 |
| 归档与恢复 | 保留可恢复停用，与永久删除文案区分；本轮成对截图流程回归归档及查看名单 |
| 分享来源到组 | 复用来源分享编辑器与服务端授权；source-sharing/source/group-change 系列完整回归继续覆盖，分组页不复制分享配置 |

关联记录包括 2026-11-03-a3-group-roster.md、2026-11-03-a3-group-atomic-edit.md、2026-11-03-a3-group-change-impact.md、2026-11-03-a3-group-impact-pagination.md、2026-11-03-a3-group-create-dialog.md 与 2026-11-04-a3-group-delete.md。

## 本轮修正

1. 创建按钮回到页头操作区域，增加既有 lucide Plus 图标，保留统一 Neutral 样式。
2. 卡片保留查看成员和编辑，归档/恢复及删除放进 shadcn DropdownMenu。手机操作恢复一行，删除使用 destructive 菜单项并仍须影响确认。
3. 菜单按钮的无障碍名称包含组名。浏览器验证键盘 Enter 打开、Escape 返回触发按钮，以及菜单到删除确认的真实操作。
4. 分页复用 useSearchUpdate，以 group_cursor 保留于 URL，保留其他目录参数。刷新后仍在当前页，返回第一页只移除分组游标。
5. 删除后当前页为空时明确提示返回第一页；不将后续页为空描述为全站没有分组。无分页时省去空分页容器。

## 视觉与业务验收

本轮截图目录 /Users/revol/Documents/Codex/2026-10-29/wo。

已逐张检查 group-pair-{demo,live}-{desktop,mobile}.png 和 group-menu-en.png。桌面1440×1000、手机390×844。真实卡片保留实际有效人数和头像名单，相较演示信息较多；菜单收起后手机操作区保持紧凑，分隔线、按钮间隔和卡片间距一致。两边复用相同 Logo 与 Neutral 主题。演示固定排列，真实列表按稳定游标ID排列，因此两组次序允许不同。

本轮还重新采集创建/编辑弹窗对照，浏览器通过其打开、关闭及归档流程。弹窗主要布局由此前逐张检查记录覆盖。

- group-review-browser.ts 覆盖51组后续页、刷新、键盘菜单、删除末页最后一组、返回首页、普通成员入口及归档隐藏；最终复用 URL hook 后单独重跑通过。
- group-delete-browser.ts、group-impact-pages-browser.ts 通过。
- group-roster-pairs-browser.ts、group-create-browser.ts、group-editor-browser.ts 通过。
- pnpm check、pnpm build 通过；pnpm test 完整323项通过，0失败，日志 /tmp/palsproxy-group-review-test.log。
- 浏览器日志 /tmp/palsproxy-group-review-{browser,pairs,final}.log；构建日志 /tmp/palsproxy-group-review-build.log。

## 后续入口

继续 D16 我的分享。当前 directory.tsx 内 MyShares 仍只展示范围、节点数及使用/来源入口，缺少定稿中的来源级绑定人数、最近分发、限制状态、成本摘要和直接停止分享。下一批应提取独立页面模块，复用来源统计与分享确认逻辑，避免为列表逐条串行获取或复制权限规则。
