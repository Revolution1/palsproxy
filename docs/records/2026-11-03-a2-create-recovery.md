# A2 订阅创建响应丢失恢复

## 用户任务与实现

对应 D03。创建请求可能已保存而响应未到达，页面需要让用户继续确认原任务。订阅编辑器在结果未确认时保留原输入并锁定修改，显示“重试同一请求”与取消入口。重试复用原输入和请求键，成功进入已有订阅概览。来源创建和订阅创建共用 lib/api.ts 的 isUnconfirmedMutation，避免各自维护不同的错误分类。

恢复范围为当前页面内。刷新或重新开始后不持久化恢复键，提示用户先到“我的订阅”核对，不能据此宣称跨刷新恢复已经实现。普通服务端字段或权限拒绝不归为结果未确认。

## 验证证据

- pnpm check、pnpm build 成功，pnpm test 共 305 项通过。
- subscription-create-recovery-browser、subscription-create-layout-browser、subscription-inline-source-browser 共三项通过。
- 新浏览器用例使用隔离真实服务，先成功写入再丢弃响应。中英文均验证原字段锁定、取消可用、两次请求输入与幂等键相同、数据库只有一份订阅、版本仍为 1、原默认链接下载成功。
- 日志位于 /tmp/palsproxy-create-recovery-{check,build,tests,browser}.log。本轮重新读取日志并核对测试覆盖。
- 已逐张查看 /Users/revol/Documents/Codex/2026-10-29/wo/subscription-create-unconfirmed-zh-CN.png 与 subscription-create-unconfirmed-en.png。桌面保留侧栏、共享 Logo 与侧摘要，手机纵向布局；提示与取消/重试按钮完整可见，无横向溢出。截图滚动至操作区，用于检查失败反馈，主流程成对视觉比较沿用逐页复核记录。
- 测试使用隔离数据库，未操作人工预览数据库或部署环境。

## 后续范围

D03 本项当前页面恢复已验收。结合逐页复核记录，下一主批进入 A3 的成员公开资料、目录搜索与分组筛选，再完成分组、我的分享、个人安全和活动。A2 的四页签、生成配置与历史依赖 A4，完整协议/客户端及全站证据依赖 A5/A8，整体 A2 和总计划继续保留未完成状态。
