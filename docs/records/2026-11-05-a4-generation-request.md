# A4 主动检查与概览状态

概览现在能看到最近生成检查，并发起重新检查。网页和 coding agent 共用 POST /subscriptions/{id}/generation-requests；202 只确认持久请求，不把提交成功当成检查通过。更新记录继续负责完整结果，概览复用同一组件的简明模式。

## 实现

- 0062 添加显式请求时间/修订，扩展并原样迁移已有回执。请求、幂等回执和审计原子提交；需 subscriptions:write 与订阅范围，If-Match、空 JSON 和 Idempotency-Key。OpenAPI 声明 202 和两个必要请求头；读取状态另需 read。
- 每成员每分钟最多 3 个新请求，同键重放只核对回执。当前暂停、修订冲突、范围外及提交前权限撤销均拒绝。活动租约可合并请求；旧修订租约不阻塞新配置。请求不修改配置修订、链接或分发名额。
- waitUntil 优先执行指定订阅的显式请求，不顺带领取其他任务；中断由 Cron 继续。完成后清除请求标志，同键重放不再次排队。执行复用既有专用身份和生成链路。
- 概览与历史复用 SubscriptionGenerations、查询与命令 hooks。进入或提交后最多短时轮询 30 秒，之后可手动刷新。刷新 GET 和重新检查 POST 分开；请求结果未确认时保留原修订及幂等标识重试。
- 新检查期间已有结果标为“上次检查”；暂停、等待和正在检查分别显示。错误读取隐藏旧资料和过期分页。所有用户文案中英同步，保持现成组件与 Neutral。

## 验证

- 10 项前期专项通过：主动请求与自动执行，包括同键回执、权限、限流、并发和源撤权。补充 0062 迁移后完整回归 399 项通过，0 失败/跳过。日志 /tmp/palsproxy-generation-request-target.log、/tmp/palsproxy-generation-request-tests.log。
- 最终检查、构建通过：/tmp/palsproxy-generation-request-check.log、/tmp/palsproxy-generation-request-build.log。
- 两个中英桌面/手机浏览器流程通过，最终日志 /tmp/palsproxy-generation-request-final-browser.log。真实后台执行通过；手机模拟“服务端已提交但响应丢失”，同键重试，审计只出现一次；进入历史与刷新可查看真实结果。
- 重新截取并查看 subscription-check-overview-{zh-CN,en}.png、subscription-check-uncertain-en.png、subscription-check-demo-zh-CN.png。对照后将检查卡移到链接之后、成本之前，简化概览说明，用 flex gap 分隔反馈/状态/操作，状态优先于按钮。沿用双 P、侧栏、页签和卡片布局，不把演示地址或模拟成功带入真实页。

未迁移人工预览数据库，未部署。A4 仍需完整矩阵复核，A5–A8 和此前未关闭项保持完整；不凭本次通过数关闭全计划。
