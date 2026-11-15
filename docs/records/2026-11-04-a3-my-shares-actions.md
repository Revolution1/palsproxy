# A3 我的分享操作与成本摘要

## 范围

对应 D16、page-specifications.md 的我的分享与资源月度记录要求。当前完成来源级操作、成本摘要和页面模块拆分。绑定人数、最近分发及账户名额的列表汇总仍待实现，D16 保持进行中。

## 已实现

- 我的分享提取为 features/circle/my-shares.tsx，目录页面只负责页签组合。
- 每个来源显示分享范围、记录成本与每月流量、节点数量及暂停分发状态，提供使用情况、分享设置、整源停止分享和来源详情入口。
- 成本摘要提取到 ResourceRecordSummary，来源库卡片复用。沿用 Intl 数字格式和真实记录值，未知显示横线，tooltip 说明记录含义。去掉表单标签带单位造成的重复GB，移除旧段落样式带来的大块留白。
- 整源停止分享扩展既有 StopSourceSharing，复用当前来源读取、分享影响预览、SharingReview 和正式 PUT。整源操作设置 private 并清空组批准，逐人操作继续添加显式排除。两者均保留成本、节点与其他设置。
- 停止前展示当前受影响成员，取消或失败不改变授权。冲突要求重新预览；成功后刷新我的分享列表。原订阅保留，下载按当前授权失败或裁剪。
- 分享设置链接进入现有来源编辑器，使用详情复用 SourceUsage。停止向单个成员分享继续在使用详情操作。
- shares_cursor 使用统一 URL 状态模块，后续页为空时提示返回第一页。

## 验证

- pnpm check、pnpm build 通过。
- pnpm test 完整323项通过，0失败，日志 /tmp/palsproxy-my-shares-test.log。
- my-shares-browser.ts 中英文通过，检查真实记录、取消、写入网络失败、重试、成功转私有、列表移除、节点/记录保留及旧订阅条件下载撤权。
- source-sharing-browser.ts 回归逐人停止、设置与冲突恢复通过。
- source-cards-browser.ts 回归复用摘要后的来源库操作通过。
- 最终浏览器日志 /tmp/palsproxy-my-shares-browser-final.log 与 /tmp/palsproxy-my-shares-cards.log；构建日志 /tmp/palsproxy-my-shares-build.log。

## 截图检查与剩余差异

截图目录 /Users/revol/Documents/Codex/2026-10-29/wo。

检查 my-shares-pair-{demo,live}-{desktop,mobile}.png 四张同角色/同尺寸中文对照，另检查 my-shares-stop-retry-en.png。真实截图来源名称与演示相同；演示有两个模拟接收者、未知成本，真实夹具有实际订阅接收者和60 USD/150 GB记录，数据不同已明确保留。

Logo 与 Neutral 主题保持一致。真实卡片标题、范围、记录和页脚分层，手机动作自然换行。首轮截图发现整源停止说明复用了逐人排除文案，已修正为转私有与清理组批准并重新验证。

演示卡片内直接显示成员列表，真实页面目前仍通过使用情况查看。下一步补来源级汇总与名额状态，再审查成员明细应如何在列表中展开，避免同一屏堆叠大量表格或逐来源请求。不得据本轮操作完成将统计或成员明细差异划出 D16。

服务端 SourceUsageReader 已有全量统计、权限保护和账户观测，但当前 API 按单来源返回。后续批量读取需复用相同统计口径，减少页面请求数量，同时检查每个来源所有权、Key范围和最终事务状态。最新分发时间必须取全量记录，不能从成员第一页推算。
